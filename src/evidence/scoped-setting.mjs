import { readPublishedBlocks } from './published-page.mjs';

const SERVICE = /^Service(?: id| name)?\s*:\s*([a-z0-9][a-z0-9._:-]{2,63})$/iu;
const NOMINAL = /^normal operations$/iu;
const DEPLOYED = /^Deployment status\s*:\s*deployed (?:to|in) production[.]?$/iu;
const PRODUCTION = /^(?:Environment|Env)\s*:\s*prod(?:uction)?[.]?$/iu;
const NON_CURRENT_TITLE = /(?:^|[^\p{L}\p{N}])(?:archives?|archived|historical|history|obsolete|retired|withdrawn|deprecated|draft)(?=$|[^\p{L}\p{N}])/iu;
const NON_NOMINAL_TITLE = /(?:^|[^\p{L}\p{N}])(?:staging|sandbox|qa|development|pre[- ]?prod(?:uction)?|non[- ]prod(?:uction)?|tests?|simulation|rollback)(?=$|[^\p{L}\p{N}])/iu;
const FORMATTING_MARKS = new Set(['strong', 'em', 'underline']);
const SETTINGS = [
  {
    family: 'configuration',
    declaration: /^Switch the (?<scope>[\p{L}-]+) cache to the (?<value>[A-Za-z0-9_-]+) profile\.$/iu,
    instructions: [/^Use the (?<value>[A-Za-z0-9_-]+) profile for (?<scope>[\p{L}-]+)\.$/diu],
    retained: /^Keep the [A-Za-z0-9_-]+ profile for the other regions\.$/iu,
  },
  {
    family: 'network',
    declaration: /^The (?<scope>[\p{L}\p{N}-]+) site (?:has )?switched (?:in production )?to the (?:new )?(?<value>[\p{L}\p{N}_-]+) (?<resource>gateway|relay)\.$/iu,
    instructions: [
      /^For the (?<scope>[\p{L}\p{N}-]+) site, use the (?<value>[\p{L}\p{N}_-]+) (?<resource>gateway|relay)\.$/diu,
      /^Use the (?<value>[\p{L}\p{N}_-]+) (?<resource>gateway|relay) at the (?<scope>[\p{L}\p{N}-]+) site\.$/diu,
    ],
    retained: /^(?:The (?<otherSite>[\p{L}\p{N}-]+) site continues to use [\p{L}\p{N}_-]+|Keep the [\p{L}\p{N}_-]+ (?<resource>gateway|relay) at the (?<site>[\p{L}\p{N}-]+) site)\.$/iu,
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
