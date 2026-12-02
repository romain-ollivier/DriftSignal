import { profileJiraChange } from '../discovery/change-profiler.mjs';

const SERVICE = /^Service(?: id| name)?\s*:\s*([a-z0-9][a-z0-9._:-]{2,63})$/iu;
const NOMINAL = /^(?:exploitation nominale|normal operations)$/iu;
const DEPLOYED = /^deployed (?:to|in) production[.]?$/iu;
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

function declaredSetting(jira) {
  const { context, signals } = profileJiraChange({ fields: { description: jira } });
  const services = signals.filter(signal => signal.family === 'service_identity');
  const deployments = signals.filter(signal => signal.family === 'deployment_state');
  if (context.environment !== 'production' || context.deploymentState !== 'deployed' || context.uncertainties.length ||
      services.length !== 1 || deployments.length !== 1 || !DEPLOYED.test(deployments[0].rawValue)) return null;

  const lines = jira.split(/\r?\n/u).map(line => line.trim()).filter(Boolean);
  const candidates = lines.flatMap(line => SETTINGS.flatMap(setting => {
    const match = line.match(setting.declaration);
    return match ? [{ setting, match: match.groups, quote: line }] : [];
  }));
  if (candidates.length !== 1) return null;
  const [candidate] = candidates;
  const otherLines = lines.filter(line => line !== candidate.quote &&
    !/^(?:service(?: id| name)?|environment|env|deployment status)\s*:/iu.test(line));
  if (otherLines.length) return null;
  return { ...candidate, service: services[0].normalizedValue };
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
  const declared = declaredSetting(jira);
  if (!declared || !draft.jiraQuote?.includes(declared.quote)) return null;
  const instruction = instructionFor(declared, draft.before);
  return instruction && !instruction.aligned && draft.after === instruction.replacement ? declared.setting.family : null;
}

export function assessScopedSetting(jira, blocks) {
  const declared = declaredSetting(jira);
  if (!declared) return null;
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

  return { family: declared.setting.family, blocks: [current, retained],
    ...instructionFor(declared, current.text) };
}
