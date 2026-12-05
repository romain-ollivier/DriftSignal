import { profileJiraChange } from '../discovery/change-profiler.mjs';
import { literalPattern, passageRole } from '../evidence/investigation-passages.mjs';
import { catalogueOperationScopes, explicitOperationalDeclarations, operationalScopes } from '../evidence/operational-impact.mjs';

const scopeKey = value => value?.trim().replace(/^the\s+/iu, '').normalize('NFC').toLowerCase();
const protectedRoles = new Set(['recovery', 'rollback']);
const changeRoles = new Set(['old', 'new', 'current']);

export function captureReviewAnalysis(narrative) {
  if (!narrative?.declarations?.length) return [];
  const quotes = new Map(narrative.declarations.map(({ line, quote }) => [line, quote]));
  if (!narrative.impacts?.length) {
    return narrative.declarations.slice(0, 4).map(({ quote }) => ({ jiraQuote: quote }));
  }
  return narrative.impacts.slice(0, 3).flatMap(({ kind, line, instruction, scope }) => {
    const jiraQuote = quotes.get(line);
    if (!jiraQuote) return [];
    return [{
      kind, jiraQuote,
      ...(instruction ? { instruction: instruction.text } : {}),
      ...(scope ? { scope: scope.text } : {}),
    }];
  });
}

export function reviewImpact(issue, { jira, blocks, catalogueProof, analysis = [] }) {
  const { context: { environment, deploymentState, uncertainties }, signals } = profileJiraChange(issue);
  const jiraLines = new Set(jira.split('\n'));
  const { description, summary } = issue.fields ?? {};
  const declared = explicitOperationalDeclarations(description);
  const operation = catalogueProof?.operationScope;
  const catalogueScope = operation && catalogueProof.references === 1 && catalogueProof.sectionPath?.length === 1
    ? catalogueOperationScopes(catalogueProof, operationalScopes(description, summary))[0] : undefined;
  const scope = scopeKey(catalogueScope);
  const changes = declared.filter(change => jiraLines.has(change.quote) &&
    (scope ? scopeKey(change.scope) === scope : declared.length === 1));
  const operationalQuotes = new Set(changes.map(change => change.quote));
  const technicalChanges = signals.filter(({ role, rawValue, source }) =>
    changeRoles.has(role) && source.field === 'description' && jiraLines.has(source.quote) &&
    source.quote.includes(rawValue) && (declared.length < 2 || operationalQuotes.has(source.quote)));
  const passages = blocks.filter(block => block.kind !== 'heading').map(block => ({
    role: passageRole(block), quote: block.text,
  }));
  const candidates = analysis.filter(impact => jiraLines.has(impact.jiraQuote) &&
    [impact.instruction, impact.scope].every(value => !value || literalPattern(value).test(jira)));
  const scoped = candidates.filter(impact => {
    if (scope && declared.length) return operationalQuotes.has(impact.jiraQuote);
    if (scope) return scopeKey(impact.scope) === scope;
    if (!impact.instruction) return false;
    const instruction = literalPattern(impact.instruction);
    return passages.some(({ role, quote }) => role !== 'historical' &&
      (impact.kind === 'exception' ? protectedRoles.has(role) : !protectedRoles.has(role)) &&
      instruction.test(quote));
  });
  const guideAnchors = [...changes.map(change => scopeKey(change.scope)),
    ...scoped.flatMap(impact => impact.instruction ? [impact.instruction] : [])]
    .filter(Boolean).map(anchor => literalPattern(anchor));
  const candidatePassages = passages.filter(({ role, quote }) =>
    role !== 'historical' && !protectedRoles.has(role) && guideAnchors.some(anchor => anchor.test(quote))).slice(0, 4);
  return {
    environment, deploymentState, uncertainties,
    ...(catalogueScope ? { catalogueOperation: catalogueScope } : {}),
    declaredChanges: changes.map(({ quote, scope, old, next }) => ({
      jiraQuote: quote, scope, previousValue: old, requestedInstruction: next,
    })),
    technicalChanges: technicalChanges.map(({ role, rawValue, source }) => ({
      role, value: rawValue, jiraQuote: source.quote,
    })),
    discoveryHypotheses: scoped,
    candidatePassages,
    unassignedAnalysis: scope ? [] : candidates.filter(impact => !scoped.includes(impact)),
    preserve: passages.filter(({ role }) => protectedRoles.has(role)),
  };
}
