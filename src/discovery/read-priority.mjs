import { htmlToPlainText } from '../core.mjs';

const GUIDE = /\b(?:runbook|handbook|guide|procedure|procédure|consigne|manuel|checklist)\b/u;
const HISTORY = /\b(?:changelog|archive|historique|journal|postmortem|release notes)\b/u;
const EXCEPTION = /\b(?:rollback|failback|recovery|reprise|secours|retour arrière|exception)\b/u;
const ENVIRONMENT = /\b(?:production|prod|staging|recette|development|dev|qa|test)\b/gu;
const ENVIRONMENT_ALIASES = { prod: 'production', recette: 'staging', dev: 'development', qa: 'test' };
const TITLE_REFERENCE = /(\s+[\p{L}]{2,})-\d{4,}$|\s+\d{4,}$/u;

function normalized(text) {
  return text.toLowerCase().normalize('NFC').replace(/\s+/gu, ' ').trim();
}

function contains(text, term) {
  if (!term) return false;
  const escaped = normalized(term).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Keep exact, complete identifiers distinct, including hyphenated names and paths.
  return new RegExp('(?:^|[^\\p{L}\\p{N}._:/-])' + escaped +
    '(?![\\p{L}\\p{N}_/-]|[.:][\\p{L}\\p{N}])', 'u').test(text);
}

export function rankForRead(candidates, excerpts, { profile, impacts = [] }) {
  const services = profile.signals.filter(signal => signal.family === 'service_identity');
  const technical = profile.signals.filter(signal =>
    ['endpoint', 'host'].includes(signal.family) && !signal.generic && ['old', 'unknown'].includes(signal.role));
  const expectedEnvironment = profile.context.environment;
  const scored = candidates.map((candidate, index) => {
    const title = normalized(candidate.title ?? '');
    const sections = [title, ...(excerpts.get(candidate) ?? []).map(value =>
      normalized(htmlToPlainText(value.replace(/@@@(?:end)?hl@@@/gi, ''))))];
    const has = term => sections.some(section => contains(section, term));
    const sameService = services.some(signal => has(signal.normalizedValue));
    const sameTechnical = technical.some(signal => has(signal.normalizedValue));
    const instruction = GUIDE.test(title);
    const historical = HISTORY.test(title);
    const environment = new Set(sections.flatMap(section =>
      [...section.matchAll(ENVIRONMENT)].map(([value]) => ENVIRONMENT_ALIASES[value] ?? value)));
    const compatible = environment.has(expectedEnvironment);
    const incompatible = expectedEnvironment !== 'unknown' && environment.size > 0 && !compatible;
    const exception = sections.some(section => EXCEPTION.test(section));
    const matches = new Set();
    let impactScore = 0;
    for (const [impactIndex, impact] of impacts.entries()) {
      const matchesWording = impact.terms.some(has);
      const relevant = has(impact.instruction?.text) || matchesWording;
      const scopeMatch = has(impact.scope?.text);
      const roleMatch = impact.kind === 'exception' ? exception : !exception;
      if (!relevant) continue;
      impactScore = Math.max(impactScore, 3 + Number(scopeMatch) * 2 + Number(roleMatch) * 2);
      if (matchesWording && roleMatch && !historical && !incompatible) matches.add(impactIndex);
    }
    const score = Number(sameService) * 8 + Number(sameTechnical) * 5 +
      Number(sameService && sameTechnical) * 3 + Number(instruction) * 2 - Number(historical) * 3 +
      Number(compatible) - Number(incompatible) * 3 + impactScore;
    return { candidate, score, matches, index, titlePattern: title.replace(TITLE_REFERENCE, '$1') };
  });
  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  // Give distinct impact hypotheses an early slot when there is matching evidence.
  // A title alone cannot satisfy this step unless it also matches the impact wording.
  const represented = new Set();
  const first = new Set();
  for (const item of scored) {
    if (![...item.matches].some(index => !represented.has(index))) continue;
    first.add(item);
    for (const index of item.matches) represented.add(index);
  }
  // Give distinct title patterns a chance after two candidates from one
  // pattern. Keep deferred pages in order to fill any remaining read slots.
  const patternCounts = new Map();
  const distinct = [...first];
  const deferred = [];
  for (const item of [...first, ...scored.filter(item => !first.has(item))]) {
    const count = patternCounts.get(item.titlePattern) ?? 0;
    if (item.titlePattern) patternCounts.set(item.titlePattern, count + 1);
    if (first.has(item)) continue;
    if (item.titlePattern && count >= 2) deferred.push(item);
    else distinct.push(item);
  }
  return [...distinct, ...deferred].map(item => item.candidate);
}
