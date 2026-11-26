import { normalizeEvidenceText } from '../src/evidence/published-page.mjs';

const CHECK = /^(?<action>check(?:s|ed)?|verif(?:y|ies|ied)|validat(?:e|es|ed)|contr[oô]l(?:e|er|ent|[ée]es?)|vérifi(?:e|er|ent|[ée]es?)|valid(?:e|er|ent|[ée]es?)|compar(?:e|es|er|ent|ed|[ée]es?)|reconcil(?:e|es|ed)|rapproch(?:e|er|ent|[ée]es?))(?=\s|$)/iu;
const UNSCOPED = /\b(?:staging|sandbox|training|simulation|simulator|test environment|rehearsal|formation|recette|simulateur|atelier|historique|historical|archive[s]?|example|exemple|manual recovery|reprise manuelle|replay|rediffusion|rollback|instead|never|not|no longer|pending|if|si|may|might|ne plus|pas|pourrait|devrait)\b/iu;
const ARTICLES = /^(?:the|les?|la|des|du)\s+/iu;

function actionKind(verb) {
  if (/^compar/iu.test(verb)) return 'compare';
  if (/^(?:reconcil|rapproch)/iu.test(verb)) return 'reconcile';
  return 'verify';
}

function subject(text) {
  return normalizeEvidenceText(text).toLowerCase().replace(ARTICLES, '').replace(/[.!?]$/u, '');
}

export function requestedCheckTask(text) {
  if (typeof text !== 'string') return null;
  const match = text.trim().match(CHECK);
  const target = match && subject(text.trim().slice(match[0].length));
  return target ? { action: actionKind(match.groups.action), target } : null;
}

export function nominalCheckScope(text) {
  return !UNSCOPED.test(text);
}

export function preliminaryCheckCondition(quote) {
  const label = quote.match(/^(?:after|apr[eè]s)\s+([^,]+),/iu)?.[1] ??
    quote.match(/\b(?:after|apr[eè]s)\s+(.+)$/iu)?.[1] ??
    quote.match(/\b(?:wait for|attendre)\s+(.+?)\s+(?:before|avant de)\b/iu)?.[1];
  return /\b(?:opening|opened|preview|first pass|ouverture|aperçu|premier passage)\b/iu.test(label ?? '');
}

export function passiveCheckTask(quote) {
  if (!nominalCheckScope(quote)) return null;
  const match = quote.match(/^(.+?)\s+(?:is|are|est|sont|must be|doivent être)\s+(.+)$/iu);
  const verb = match?.[2].match(CHECK)?.groups.action;
  const target = match && subject(match[1]);
  return target && verb && /(?:ed|[ée]es?|[ée]s?)$/iu.test(verb)
    ? { action: actionKind(verb), target } : null;
}

export function passiveCheckMatches(quote, request) {
  const wanted = requestedCheckTask(request);
  const check = passiveCheckTask(quote);
  return Boolean(wanted && check?.action === wanted.action && check.target === wanted.target);
}

export function citedCheckStatement(lines, request) {
  const wanted = requestedCheckTask(request);
  if (!wanted) return null;
  return lines.find(line => line.split(/(?<=[.!?])\s+/u).some(statement => {
    if (!nominalCheckScope(statement) || statement.endsWith('?')) return false;
    if (passiveCheckMatches(statement, request)) return true;
    const suffix = statement.toLowerCase().replace(/[.!]$/u, '');
    // A declarative sentence can name its actor before the check verb.
    const words = suffix.split(/\s+/u);
    return words.some((word, index) => {
      const match = word.match(CHECK);
      return match && actionKind(match.groups.action) === wanted.action &&
        subject(words.slice(index + 1).join(' ')) === wanted.target;
    });
  })) ?? null;
}
