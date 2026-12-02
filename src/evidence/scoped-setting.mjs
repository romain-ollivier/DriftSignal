import { readPublishedBlocks } from './published-page.mjs';

const SERVICE = /^Service(?: id| name)?\s*:\s*([a-z0-9][a-z0-9._:-]{2,63})$/iu;
const NOMINAL = /^(?:exploitation nominale|normal operations)$/iu;
const DEPLOYED = /^Deployment status\s*:\s*deployed (?:to|in) production[.]?$/iu;
const PRODUCTION = /^(?:Environment|Env)\s*:\s*prod(?:uction)?[.]?$/iu;
const NON_CURRENT_TITLE = /(?:^|[^\p{L}\p{N}])(?:archives?|archived|historical|history|historique|obsol[eè]te|retired|withdrawn|deprecated|draft|brouillon|retirée?)(?=$|[^\p{L}\p{N}])/iu;
const NON_NOMINAL_TITLE = /(?:^|[^\p{L}\p{N}])(?:staging|sandbox|qa|recette|development|développement|pr[eé][- ]?prod(?:uction)?|non[- ]prod(?:uction)?|tests?|simulation|rollback|retour[ -]arri[eè]re)(?=$|[^\p{L}\p{N}])/iu;
const FORMATTING_MARKS = new Set(['strong', 'em', 'underline']);
const SETTINGS = [
  {
    family: 'configuration',
    declaration: /^Basculer le cache du périmètre (?<scope>[\p{L}-]+) sur le profil (?<value>[A-Za-z0-9_-]+)\.$/iu,
    instructions: [/^Utiliser le profil (?<value>[A-Za-z0-9_-]+) pour la (?<scope>[\p{L}-]+)\.$/diu],
    retained: /^Conserver le profil [A-Za-z0-9_-]+ pour les autres régions\.$/iu,
  },
  {
    family: 'network',
    declaration: /^Le site (?<scope>[\p{L}\p{N}-]+) a basculé (?:en production )?sur (?:la (?:nouvelle )?|le (?:nouveau )?)(?<resource>passerelle|relais) (?<value>[\p{L}\p{N}_-]+)\.$/iu,
    instructions: [
      /^Pour le site (?<scope>[\p{L}\p{N}-]+), utiliser (?:la |le )(?<resource>passerelle|relais) (?<value>[\p{L}\p{N}_-]+)\.$/diu,
      /^Utiliser (?:la |le )(?<resource>passerelle|relais) (?<value>[\p{L}\p{N}_-]+) au site (?<scope>[\p{L}\p{N}-]+)\.$/diu,
    ],
    retained: /^(?:Le site (?<otherSite>[\p{L}\p{N}-]+) continue d’utiliser [\p{L}\p{N}_-]+|Maintenir (?:la |le )(?<resource>passerelle|relais) [\p{L}\p{N}_-]+ sur le site (?<site>[\p{L}\p{N}-]+))\.$/iu,
  },
];

const lower = value => value?.toLowerCase();

export function hasScopedJiraFormat(description) {
  if (typeof description === 'string') return true;
  return description?.type === 'doc' && Array.isArray(description.content) && description.content.every(block =>
    block?.type === 'paragraph' && Array.isArray(block.content ?? []) && (block.content ?? []).every(inline =>
      inline?.type === 'hardBreak' || (inline?.type === 'text' && typeof inline.text === 'string' &&
        Array.isArray(inline.marks ?? []) && (inline.marks ?? []).every(mark => FORMATTING_MARKS.has(mark?.type)))));
}

export function scopedSettingDeclaration(jira) {
  const lines = jira.split(/\r?\n/u).map(line => line.trim()).filter(Boolean);
  const services = lines.map(line => line.match(SERVICE)).filter(Boolean);
  const deployments = lines.filter(line => DEPLOYED.test(line));
  const environments = lines.filter(line => PRODUCTION.test(line));
  if (services.length !== 1 || deployments.length !== 1 || environments.length > 1) return null;
  const changes = lines.filter(line => !SERVICE.test(line) && !DEPLOYED.test(line) && !PRODUCTION.test(line));
  if (changes.length !== 1) return null;
  const [quote] = changes;
  for (const setting of SETTINGS) {
    const match = quote.match(setting.declaration);
    if (match) return { setting, match: match.groups, quote, service: lower(services[0][1]) };
  }
  return null;
}

function instructionFor(declared, text) {
  const match = declared.setting.instructions.map(pattern => text.match(pattern)).find(Boolean);
  if (!match || lower(match.groups.scope) !== lower(declared.match.scope) ||
      lower(match.groups.resource) !== lower(declared.match.resource)) return null;
  const [start, end] = match.indices.groups.value;
  return { replacement: text.slice(0, start) + declared.match.value + text.slice(end),
    aligned: match.groups.value === declared.match.value };
}

export function scopedSettingReplacementFamily(draft, jira) {
  const declared = scopedSettingDeclaration(jira);
  if (!declared || !draft.jiraQuote?.includes(declared.quote)) return null;
  const instruction = instructionFor(declared, draft.before);
  return instruction && !instruction.aligned && draft.after === instruction.replacement ? declared.setting.family : null;
}

export function assessScopedSetting(jira, storage, { description, title } = {}) {
  const declared = scopedSettingDeclaration(jira);
  if (!declared || !hasScopedJiraFormat(description) || NON_CURRENT_TITLE.test(title ?? '') ||
      NON_NOMINAL_TITLE.test(title ?? '')) return null;
  const { blocks, gaps } = readPublishedBlocks(storage, { includeContext: true, requireActiveText: true });
  const headings = blocks.filter(block => block.kind === 'heading');
  if (gaps.length || headings.length !== 1 || !NOMINAL.test(headings[0].text)) return null;
  const content = blocks.filter(block => block.kind !== 'heading');
  const services = content.filter(block => block.kind === 'paragraph' && !block.table && SERVICE.test(block.text));
  if (services.length !== 1 || lower(services[0].text.match(SERVICE)[1]) !== declared.service ||
      (services[0].section.length && !NOMINAL.test(services[0].section.join(' / ')))) return null;

  const instructions = content.filter(block => block !== services[0]);
  if (instructions.length !== 2 || !instructions.every(block => block.kind === 'paragraph' &&
      !block.table && block.section.length === 1 && NOMINAL.test(block.section[0])) ||
      instructions[0].section[0] !== instructions[1].section[0]) return null;

  const current = instructions.find(block => instructionFor(declared, block.text));
  if (!current) return null;
  const retained = instructions.find(block => block !== current);
  const retainedMatch = retained.text.match(declared.setting.retained);
  if (!retainedMatch) return null;
  if (declared.setting.family === 'network') {
    const { otherSite, site, resource } = retainedMatch.groups;
    if (lower(otherSite ?? site) === lower(declared.match.scope) ||
        (resource && lower(resource) !== lower(declared.match.resource))) return null;
  }

  return { family: declared.setting.family, jiraQuote: declared.quote, blocks: [current, retained],
    ...instructionFor(declared, current.text) };
}
