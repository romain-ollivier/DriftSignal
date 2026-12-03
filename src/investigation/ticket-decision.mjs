import { adfToText } from '../core.mjs';
import { profileJiraChange } from '../discovery/change-profiler.mjs';
import { containsUnverifiedPageReference, jiraDescriptionForEvidence } from './adf-source-guards.mjs';

const contextHeader = /^(?:service(?: id| name)?|environment|env|deployment status)\s*:/iu;
const liveHeader = /^deployment status\s*:\s*(?:(?:already|fully|successfully)\s+)?deployed(?:\s+(?:to|in|on)\s+(?:production|prod|staging|development|dev|test|qa))?(?:\s+after (?:a|the) smoke test)?[.!]?$/iu;
const headerFamilies = new Set(['service_identity', 'environment', 'deployment_state']);
const noImpact = /^(?:documentation impact|impact documentaire)\s*:\s*(?:none|aucun)[.!]?$/iu;
const displaySummary = /^(?:(?:corriger|modifier|renommer) (?:le libellé|l'intitulé|le titre) du tableau (?:de bord|d'inventaire)|(?:rename|change) the (?:inventory dashboard|dashboard) title)[.!]?$/iu;
const titleOnly = /^(?:l'intitulé du tableau (?:d'inventaire|de bord) change|only the (?:inventory dashboard|dashboard) title changes)$/iu;
const unchangedOperations = /^(?:les opérations, paramètres, contrôles et procédures de secours gardent leur état actuel|operations, settings, checks and recovery procedures remain unchanged)$/iu;

function isPlainParagraph(block) {
  return block?.type === 'paragraph' && (block.content ?? []).every(node => node?.type === 'text' &&
    typeof node.text === 'string' && (node.marks ?? []).every(mark => ['strong', 'em'].includes(mark?.type)));
}

function plainDescription(description) {
  if (typeof description === 'string') return description;
  if (description?.type !== 'doc' || !Array.isArray(description.content) || !description.content.every(isPlainParagraph)) return null;
  return adfToText(description);
}

function declaredNoImpact(issue, profile) {
  const plain = plainDescription(issue?.fields?.description);
  const rawSummary = issue?.fields?.summary;
  if (rawSummary != null && typeof rawSummary !== 'string') return null;
  const summary = rawSummary?.trim().replaceAll('’', "'");
  if (!plain || (summary && !displaySummary.test(summary) && !noImpact.test(summary)) ||
      containsUnverifiedPageReference(plain) || profile.context.uncertainties.length ||
      profile.signals.some(signal => ['endpoint', 'domain', 'explicit_link'].includes(signal.family))) return null;
  const lines = plain.split(/\r?\n/u).map(line => line.trim()).filter(Boolean);
  // Only discard headers consisting entirely of known routing or deployment metadata.
  const knownHeaders = new Set(profile.signals.filter(signal => headerFamilies.has(signal.family) &&
    signal.normalizedValue !== 'unknown' && signal.source.field === 'description' &&
    (signal.family !== 'deployment_state' || liveHeader.test(signal.source.quote))).map(signal => signal.source.quote));
  if (lines.some(line => contextHeader.test(line) && !knownHeaders.has(line))) return null;
  const statements = lines.filter(line => !contextHeader.test(line));
  if (statements.length === 1 && noImpact.test(statements[0])) return statements;
  if (statements.length === 0 || statements.length > 2 || statements.some(line => line.length > 300)) return null;
  const sentences = statements.flatMap(line => line.split(/(?<=\.)\s+/u).map(sentence => sentence.replace(/[.]$/u, '').replaceAll('’', "'")));
  return sentences.length === 2 && titleOnly.test(sentences[0]) && unchangedOperations.test(sentences[1]) ? statements : null;
}

function pendingDeployment(issue, profile) {
  const description = issue?.fields?.description;
  const lines = jiraDescriptionForEvidence(issue).split(/\r?\n/u).map(line => line.trim()).filter(Boolean);
  const rolloutSignals = profile.signals.filter(signal => {
    const { field, path, quote } = signal.source;
    if (!['environment', 'deployment_state'].includes(signal.family) || field !== 'description' || !lines.includes(quote)) return false;
    if (typeof description === 'string') return true;
    const match = /^description\.content\[(\d+)\]$/u.exec(path);
    return match && isPlainParagraph(description?.content?.[Number(match[1])]);
  });
  const deploymentSignals = rolloutSignals.filter(signal => signal.family === 'deployment_state');
  if (!deploymentSignals.length) return null;
  const verifiedDescription = rolloutSignals.map(signal => signal.source.quote).join('\n');
  const { context } = profileJiraChange({ fields: { description: verifiedDescription } });
  const hold = deploymentSignals.find(signal => !liveHeader.test(signal.source.quote));
  const changes = lines.filter(line => !contextHeader.test(line));
  const productionMismatch = context.environment !== 'unknown' && context.environment !== 'production' &&
    changes.some(line => /\b(?:production|prod)\b/iu.test(line));
  if (!hold && !context.uncertainties.length && !productionMismatch) return null;
  const environment = productionMismatch ? 'production' : context.environment;
  const where = environment === 'unknown' ? 'in the intended environment' : `in ${environment}`;
  const statusQuotes = [...new Set([hold, ...deploymentSignals, ...rolloutSignals].filter(Boolean).map(signal => signal.source.quote))].slice(0, 4);
  const changeQuotes = changes.filter(line => line.length <= 360).slice(0, 3);
  return {
    action: 'ask', code: context.deploymentState === 'planned' ? 'deployment_planned' : 'deployment_unconfirmed',
    question: `Which deployment record confirms that this change is now live ${where}, when it took effect, and which of the operations and scopes declared in Jira it covers?`,
    jiraQuotes: [...statusQuotes, ...changeQuotes],
  };
}

export function ticketDecision(issue, profile = profileJiraChange(issue)) {
  const deployment = pendingDeployment(issue, profile);
  if (deployment) return deployment;
  const absence = declaredNoImpact(issue, profile);
  return absence ? { action: 'none', code: 'declared_no_impact', jiraQuotes: absence } : null;
}
