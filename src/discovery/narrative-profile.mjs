import { jiraDescriptionForEvidence } from '../investigation/adf-source-guards.mjs';
import { sourceQuote } from '../evidence/source-quotes.mjs';
import { profileJiraChange } from './change-profiler.mjs';
import { cqlFromIntent } from './confluence-cql.mjs';

const MAX_EXCERPTS = 16;
const MAX_EXCERPT_LENGTH = 380;
const MAX_INPUT_LENGTH = 4200;
const MAX_DECLARATIONS = 4;
const MAX_TERMS = 4;
const MAX_IMPACTS = 3;
const HEADER_FAMILIES = new Set(['service_identity', 'environment', 'endpoint', 'domain']);
const DEPLOYMENT_HEADER = /^deployment\s+status\s*:\s*deployed(?:\s+(?:to|in)\s+(?:production|prod|staging|development|qa|test))?[.!]?$/i;

function jiraExcerpts(issue, profile) {
  const headers = new Set(profile?.signals.filter(({ family, rawValue, source }) =>
    source?.field === 'description' && (
      (HEADER_FAMILIES.has(family) && source.quote.slice(source.quote.indexOf(':') + 1).trim() === rawValue) ||
      (family === 'deployment_state' && DEPLOYMENT_HEADER.test(source.quote))
    )).map(signal => signal.source.quote));
  const lines = jiraDescriptionForEvidence(issue).split('\n')
    .map((text, index) => ({ line: index + 1, quote: text.trim() }))
    .filter(({ quote }) => quote && quote.length <= MAX_EXCERPT_LENGTH);
  // Reserve the input budget for change details before adding structured headers.
  lines.sort((a, b) => Number(headers.has(a.quote)) - Number(headers.has(b.quote)));
  const excerpts = [];
  let length = 0;
  for (const excerpt of lines) {
    const { quote } = excerpt;
    if (length + quote.length > MAX_INPUT_LENGTH || excerpts.length === MAX_EXCERPTS) break;
    excerpts.push(excerpt);
    length += quote.length;
  }
  excerpts.sort((a, b) => a.line - b.line);
  return { excerpts, changeLines: profile ? excerpts.filter(item => !headers.has(item.quote)).map(item => item.line) : [] };
}

function verifiedPhrase(item, excerpts) {
  const source = excerpts.get(item?.line);
  if (!source || typeof item.text !== 'string') return null;
  const phrase = item.text.trim();
  if (phrase.length < 2 || phrase.length > 120) return null;
  const text = sourceQuote(source.quote, phrase);
  if (!text) return null;
  const words = value => (value.toLowerCase().match(/[\p{L}\p{M}\p{N}._:/-]+/gu) ?? [])
    .map(word => word.replace(/[.:]+$/u, ''));
  // Prevent a phrase from being grounded on a fragment of a different identifier.
  const literal = words(text);
  const line = words(source.quote);
  return literal.length && line.some((_, index) =>
    literal.every((word, offset) => line[index + offset] === word))
    ? { text, line: source.line } : null;
}

function validateImpacts(items, declarations, changeLines) {
  const impacts = [];
  for (const item of items.slice(0, MAX_IMPACTS)) {
    const source = declarations.get(item?.line);
    if (!source || (changeLines.size && !changeLines.has(item.line)) || !['nominal', 'exception'].includes(item.kind) ||
        !Array.isArray(item.searchTerms)) continue;
    const instruction = verifiedPhrase(item.instruction, declarations);
    const scope = verifiedPhrase(item.scope, declarations);
    if ((item.instruction != null && !instruction) || (item.scope != null && !scope)) continue;
    const terms = new Set();
    for (const value of item.searchTerms.slice(0, 3)) {
      if (typeof value !== 'string') continue;
      const text = value.trim().normalize('NFC').toLowerCase().replace(/\s+/gu, ' ');
      if (text.length >= 4 && text.length <= 80 && /^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N} -]*$/u.test(text)) {
        terms.add(text);
      }
    }
    if (!terms.size) continue;
    impacts.push({ kind: item.kind, line: source.line, instruction, scope, terms: [...terms] });
  }
  return impacts;
}

function proposalRejection(proposal, planImpacts) {
  if (!proposal || typeof proposal !== 'object' || Array.isArray(proposal)) return 'missing_proposal';
  if (proposal.schemaVersion !== 1 &&
      !(planImpacts && (proposal.schemaVersion === undefined || proposal.schemaVersion === '1'))) return 'schema_version';
  if (!Array.isArray(proposal.declarations)) return 'declarations_type';
  if (!planImpacts && proposal.declarations.length > MAX_DECLARATIONS) return 'declarations_limit';
  if ((!planImpacts || proposal.terms !== undefined) && !Array.isArray(proposal.terms)) return 'terms_type';
  if (!planImpacts && proposal.terms.length > MAX_TERMS) return 'terms_limit';
  if (planImpacts && (proposal.impacts !== undefined || proposal.terms === undefined) &&
      !Array.isArray(proposal.impacts)) return 'impacts_type';
  return null;
}

export async function profileNarrative(issue, propose, { planImpacts = false, profile } = {}) {
  const { excerpts, changeLines } = jiraExcerpts(issue, planImpacts ? profile ?? profileJiraChange(issue) : null);
  const empty = { declarations: [], terms: [] };
  if (!excerpts.length) return { status: 'no_excerpts', ...empty };

  let proposal;
  try {
    proposal = await propose({ schemaVersion: 1, excerpts, ...(planImpacts ? { changeLines } : {}) });
  } catch {
    return { status: 'unavailable', ...empty };
  }
  const rejection = proposalRejection(proposal, planImpacts);
  if (rejection) return { status: 'invalid_response', ...empty,
    ...(planImpacts ? { rejection } : {}) };

  const byLine = new Map(excerpts.map(excerpt => [excerpt.line, excerpt]));
  const declarations = new Map();
  const contextual = new Set(changeLines);
  const proposedDeclarations = planImpacts ? [...proposal.declarations].sort((a, b) =>
    Number(contextual.has(b?.line)) - Number(contextual.has(a?.line))) : proposal.declarations;
  for (const item of proposedDeclarations.slice(0, MAX_DECLARATIONS)) {
    const source = byLine.get(item?.line);
    // Keep the complete source line so a qualifier or negation stays visible.
    if (source && sourceQuote(source.quote, item.quote) === source.quote) declarations.set(source.line, source);
  }

  const terms = [];
  for (const item of (proposal.terms ?? []).slice(0, MAX_TERMS)) {
    const source = declarations.get(item?.line);
    if (!source || (contextual.size && !contextual.has(item.line)) ||
        typeof item.text !== 'string' || !['literal', 'alias'].includes(item.kind)) continue;
    const text = item.text.trim().toLowerCase();
    if (text.length < 4 || text.length > 80) continue;
    const mode = text.startsWith('/') ? 'path' : text.includes(' ') ? 'phrase' : 'term';
    if (item.kind === 'literal' && !source.quote.toLowerCase().includes(text)) continue;
    if (item.kind === 'alias' && !/^[a-z0-9][a-z0-9 -]+$/.test(text)) continue;
    try {
      cqlFromIntent({ strategy: 'confluence_cql', mode, searchText: text });
    } catch {
      continue;
    }
    terms.push({ text, kind: item.kind, mode, line: source.line });
  }
  const status = declarations.size || terms.length ? 'ready' : 'no_verified_proposals';
  const verifiedDeclarations = [...declarations.values()];
  if (planImpacts) verifiedDeclarations.sort((a, b) => a.line - b.line);
  return { status, declarations: verifiedDeclarations, terms,
    ...(planImpacts ? { changeLineCount: changeLines.length,
      impacts: validateImpacts(proposal.impacts ?? [], declarations, contextual) } : {}) };
}

export function addNarrativeQueries(plan, narrative) {
  const base = plan.queries.map(query => ({
    ...query, families: [...query.families], origins: [...query.origins],
  }));
  const impacts = narrative.impacts ?? [];
  const queries = impacts.length ? [] : base;
  const byText = new Map(base.map(query => [query.searchText.toLowerCase(), query]));
  if (impacts.length) {
    const service = base.find(query => query.families.includes('service_identity'));
    const technical = base.find(query => query.families.some(family =>
      ['endpoint_old', 'domain_old'].includes(family)));
    for (const query of new Set([service, technical].filter(Boolean))) queries.push(query);
  }
  // Give each distinct impact its first query before considering alternates.
  const impactTerms = [0, 1, 2].flatMap(index => impacts.flatMap(impact => {
    const text = impact.terms[index];
    return text ? [{ text, kind: 'alias', mode: text.includes(' ') ? 'phrase' : 'term',
      line: impact.line }] : [];
  }));
  let omitted = 0;
  function addTerm(term) {
    let query = byText.get(term.text);
    if (!queries.includes(query) && queries.length >= plan.budget.maxCqlQueries) {
      omitted++;
      return;
    }
    if (!query) {
      query = {
        strategy: 'confluence_cql',
        mode: term.mode,
        searchText: term.text,
        families: [],
        origins: [],
      };
      byText.set(term.text, query);
    }
    if (!queries.includes(query)) {
      if (!impacts.length) Object.assign(query, { id: 'q' + (queries.length + 1), priority: queries.length + 1 });
      queries.push(query);
    }
    const family = term.kind === 'alias' ? 'narrative_alias' : 'narrative_literal';
    if (!query.families.includes(family)) query.families.push(family);
    if (!query.origins.some(origin => origin.family === family && origin.line === term.line)) {
      query.origins.push({ family, field: 'description', line: term.line });
    }
  }
  for (const term of impactTerms) addTerm(term);
  const omittedStructuredQueries = base.filter(query => !queries.includes(query));
  for (const query of omittedStructuredQueries) {
    if (queries.length < plan.budget.maxCqlQueries) queries.push(query);
  }
  for (const term of narrative.terms) addTerm(term);
  return {
    ...plan,
    status: queries.length ? 'READY' : plan.status,
    queries: impacts.length ? queries.map((query, index) => ({
      ...query, id: 'q' + (index + 1), priority: index + 1,
    })) : queries,
    budget: { ...plan.budget, plannedCqlQueries: queries.length },
    coverage: { ...plan.coverage, omittedNarrativeTerms: omitted,
      ...(impacts.length ? { omittedStructuredQueries: base.filter(query => !queries.includes(query)).length } : {}) },
  };
}
