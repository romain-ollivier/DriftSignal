import { profileJiraChange } from '../discovery/change-profiler.mjs';
import { isPassageMetadata, isPreservationStatement, literalPattern, passageRole, passageTerms } from '../evidence/investigation-passages.mjs';
import { catalogueOperationScopes, explicitOperationalDeclarations, operationalScopes } from '../evidence/operational-impact.mjs';
import { readPublishedBlocks } from '../evidence/published-page.mjs';

const scopeKey = value => value?.trim().replace(/^the\s+/iu, '').normalize('NFC').toLowerCase();
const protectedRoles = new Set(['recovery', 'rollback']);
const changeRoles = new Set(['old', 'new', 'current']);
const inactiveLabel = /\b(?:archiv(?:e[ds]?|ées?)|histor(?:y|ical|ique)|draft|brouillon|training|exercise|simulation|obsol[eè]tes?)\b/iu;
const inactivePrefix = /^(?:example|exemple|training|simulation|exercise|exercice|historical|formerly|obsolete|obsolète|previously)\b/iu;
const recoveryPrefix = /^(?:(?:for|in|during|en cas de|pour la|pour le)\s+)?(?:manual recovery|recovery|fallback|on failure|failure|reprise|échec|secours)\b/iu;
const otherEnvironment = /\b(?:staging|qa|recette|sandbox|development|développement|pr[eé][- ]?prod(?:uction)?|test(?: environment)?)\b/iu;
const scopePrefix = /^(?:(?:for|in|pour|en) )?([^,.:;]{1,90})[:,]/iu;
const explicitScope = /^(?:scope|p[ée]rim[èe]tre)\s*:\s*(.+?)\.?$|^only the ([\p{L}\p{N}_-]+) (?:site|region|group)\b|^seul(?:e)? (?:le site|la r[ée]gion|le groupe) ([\p{L}\p{N}_-]+)\b/iu;
const scopeType = /^(?:region|région|site|cohort|groupe?|périmètre)\s+/iu;
const environmentScope = /^(?:prod(?:uction)?|staging|qa|recette|sandbox|development|développement|test)$/iu;
const exclusionBefore = /\b(?:except(?: for)?|excluding|outside(?: of)?|other than|not(?: for| in)?|hors|sauf|sans)(?: (?:the|le|la|les|site|region|région|groupe))*\s*$/iu;
const exclusionAfter = /^\s+(?:is |est )?(?:excluded|exclu(?:e|s|es)?)\b/iu;
const instructionKinds = new Set(['paragraph', 'list_item', 'table_cell']);

function passageCitation({ text, role, section, path }) {
  return { role, quote: text, section, path };
}

function activePassages(body, blocks, title, environment) {
  const active = readPublishedBlocks(body, { includeContext: true, requireActiveText: true });
  const identity = ({ path, text, section }) => JSON.stringify([path, text, section]);
  const visible = new Set(active.blocks.map(identity));
  return blocks.filter(block => instructionKinds.has(block.kind) && !block.table?.isHeader &&
    !isPassageMetadata(block.text) && visible.has(identity(block))).flatMap(block => {
    const { text, section, table } = block;
    const classified = passageRole(block);
    const role = !protectedRoles.has(classified) && classified !== 'historical' && recoveryPrefix.test(text)
      ? 'recovery' : classified;
    const labels = [title, ...section, table?.rowLabel, table?.columnHeader].filter(Boolean).join(' ');
    if (role === 'historical' || inactiveLabel.test(labels) || inactivePrefix.test(text)) return [];
    const outsideEnvironment = environment === 'production' &&
      otherEnvironment.test(labels + ' ' + (text.match(scopePrefix)?.[1] ?? ''));
    return [{ ...block, role, outsideEnvironment }];
  });
}

function matchingTerms(text, passage) {
  const words = new Set(passageTerms(text));
  return [...new Set(passageTerms(passage))].filter(word => words.has(word)).length;
}

function passageMatchesScope({ text, section, table }, scope) {
  const pattern = new RegExp(literalPattern(scopeKey(scope).replace(scopeType, '')).source, 'giu');
  let found = false;
  for (const field of [text, ...section, table?.rowLabel, table?.columnHeader].filter(Boolean)) {
    for (const match of field.matchAll(pattern)) {
      if (exclusionBefore.test(field.slice(0, match.index)) ||
          exclusionAfter.test(field.slice(match.index + match[0].length))) return false;
      found = true;
    }
  }
  return found;
}

function explicitScopes(jiraLines) {
  return [...new Set([...jiraLines].flatMap(line => {
    const match = line.match(explicitScope);
    const value = match?.slice(1).find(Boolean)?.trim().replace(scopeType, '');
    return value && !environmentScope.test(value) ? [scopeKey(value)] : [];
  }))];
}

function changePassages(passages, { changes, technicalChanges, hypotheses, jiraLines, withinTicketScope, scopedOperationOnly }) {
  const eligible = passages.filter(({ role, outsideEnvironment }) => !protectedRoles.has(role) && !outsideEnvironment);
  const matches = new Map();
  function add(passage, jiraExcerpt, matchedBy, score) {
    if ((matches.get(passage)?.score ?? 0) < score) matches.set(passage, { jiraExcerpt, matchedBy, score });
  }
  for (const passage of eligible) {
    const { text } = passage;
    for (const change of changes) {
      if (passageMatchesScope(passage, change.scope) &&
          literalPattern(change.old).test(text)) add(passage, change.quote, 'previous_value_and_scope', 100);
    }
    if (scopedOperationOnly || !withinTicketScope(passage)) continue;
    for (const { kind, instruction, scope, jiraQuote } of hypotheses) {
      if (kind === 'nominal' && instruction && literalPattern(instruction).test(text) &&
        (!scope || environmentScope.test(scope) || passageMatchesScope(passage, scope))) {
        add(passage, jiraQuote, 'literal_instruction', 80);
      }
    }
  }
  if (!scopedOperationOnly) {
    const inScope = eligible.filter(withinTicketScope);
    for (const { role, rawValue, source } of technicalChanges) {
      if (role === 'new') continue;
      const pattern = literalPattern(rawValue, rawValue.startsWith('/'));
      const candidates = inScope.filter(({ text }) => pattern.test(text));
      if (candidates.length === 1) add(candidates[0], source.quote, 'technical_value', role === 'old' ? 90 : 85);
    }
    const lexicalCandidates = inScope.filter(({ text }) => !isPreservationStatement(text));
    for (const jiraQuote of jiraLines) {
      if (isPassageMetadata(jiraQuote)) continue;
      for (const statement of jiraQuote.split(/(?<=[.!?])\s+/u)) {
        if (isPreservationStatement(statement)) continue;
        const scopes = hypotheses.filter(impact => impact.kind === 'nominal' && impact.jiraQuote === jiraQuote && impact.instruction &&
          literalPattern(impact.instruction).test(statement) && impact.scope && !environmentScope.test(impact.scope))
          .map(impact => impact.scope);
        const ranked = lexicalCandidates.filter(passage => scopes.every(value => passageMatchesScope(passage, value)))
          .map(passage => ({ passage, shared: matchingTerms(statement, passage.text) }))
          .filter(({ shared }) => shared >= 2).sort((a, b) => b.shared - a.shared);
        const [first, second] = ranked;
        // A tie leaves the Jira statement unassigned. Shared words are an investigative hint.
        if (first && first.shared > (second?.shared ?? 0)) add(first.passage, jiraQuote, 'shared_terms', Math.min(first.shared, 9));
      }
    }
  }
  return [...matches].sort(([, a], [, b]) => b.score - a.score);
}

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

export function reviewImpact(issue, { jira, body, blocks, title, pageVersion, catalogueProof, analysis = [] }) {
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
  const passages = activePassages(body, blocks, title, environment);
  const ticketScopes = explicitScopes(jiraLines);
  const withinTicketScope = passage => ticketScopes.length === 0 ||
    (ticketScopes.length === 1 && passageMatchesScope(passage, ticketScopes[0]));
  const candidates = analysis.filter(impact => jiraLines.has(impact.jiraQuote) &&
    [impact.instruction, impact.scope].every(value => !value || literalPattern(value).test(jira)));
  const scoped = candidates.filter(impact => {
    if (scope && declared.length) return operationalQuotes.has(impact.jiraQuote);
    if (scope) return scopeKey(impact.scope) === scope;
    if (!impact.instruction) return false;
    const instruction = literalPattern(impact.instruction);
    return passages.some(passage => !passage.outsideEnvironment && withinTicketScope(passage) &&
      (impact.kind === 'exception' ? protectedRoles.has(passage.role) : !protectedRoles.has(passage.role)) &&
      (!impact.scope || environmentScope.test(impact.scope) || passageMatchesScope(passage, impact.scope)) &&
      instruction.test(passage.text));
  });
  const matches = changePassages(passages, {
    changes, technicalChanges, hypotheses: candidates, jiraLines, withinTicketScope, scopedOperationOnly: declared.length > 0,
  });
  const byPassage = new Set(matches.map(([passage]) => passage));
  const [lead] = matches;
  const exactTarget = matches.length === 1 && lead[1].matchedBy !== 'shared_terms' ? lead[0] : undefined;
  const preserve = passages.filter(passage => {
    if (byPassage.has(passage)) return false;
    if (protectedRoles.has(passage.role) || passage.outsideEnvironment || isPreservationStatement(passage.text)) return true;
    // Keep neighbouring instructions in the same section when one exact target stands apart.
    return exactTarget && exactTarget.section.length > 0 && !exactTarget.table && !passage.table &&
      exactTarget.section.length === passage.section.length &&
      exactTarget.section.every((heading, index) => heading === passage.section[index]);
  });
  return {
    environment, deploymentState, uncertainties,
    ...(Number.isSafeInteger(pageVersion) ? { pageVersion } : {}),
    ...(catalogueScope ? { catalogueOperation: catalogueScope } : {}),
    declaredChanges: changes.map(({ quote, scope, old, next }) => ({
      jiraQuote: quote, scope, previousValue: old, requestedInstruction: next,
    })),
    technicalChanges: technicalChanges.map(({ role, rawValue, source }) => ({
      role, value: rawValue, jiraQuote: source.quote,
    })),
    discoveryHypotheses: scoped,
    candidatePassages: matches.slice(0, 4).map(([passage, { jiraExcerpt, matchedBy }]) => ({
      ...passageCitation(passage), jiraExcerpt, matchedBy,
      ...(matchedBy === 'shared_terms' ? { hypothesis: true } : {}),
    })),
    unassignedAnalysis: scope ? [] : candidates.filter(impact => !scoped.includes(impact)),
    preserve: preserve.map(passageCitation),
  };
}
