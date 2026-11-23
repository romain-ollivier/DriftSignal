import { jiraDescriptionForEvidence } from '../investigation/adf-source-guards.mjs';
import { cqlFromIntent } from './confluence-cql.mjs';

const MAX_EXCERPTS = 16;
const MAX_EXCERPT_LENGTH = 380;
const MAX_INPUT_LENGTH = 4200;
const MAX_DECLARATIONS = 4;
const MAX_TERMS = 4;

function jiraExcerpts(issue) {
  const excerpts = [];
  let length = 0;
  for (const [index, line] of jiraDescriptionForEvidence(issue).split('\n').entries()) {
    const quote = line.trim();
    if (!quote || quote.length > MAX_EXCERPT_LENGTH) continue;
    if (length + quote.length > MAX_INPUT_LENGTH || excerpts.length === MAX_EXCERPTS) break;
    excerpts.push({ line: index + 1, quote });
    length += quote.length;
  }
  return excerpts;
}

export async function profileNarrative(issue, propose) {
  const excerpts = jiraExcerpts(issue);
  const empty = { declarations: [], terms: [] };
  if (!excerpts.length) return { status: 'no_excerpts', ...empty };

  let proposal;
  try {
    proposal = await propose({ schemaVersion: 1, excerpts });
  } catch {
    return { status: 'unavailable', ...empty };
  }
  if (proposal?.schemaVersion !== 1 || !Array.isArray(proposal.declarations)
      || proposal.declarations.length > MAX_DECLARATIONS || !Array.isArray(proposal.terms)
      || proposal.terms.length > MAX_TERMS) return { status: 'invalid_response', ...empty };

  const byLine = new Map(excerpts.map(excerpt => [excerpt.line, excerpt]));
  const declarations = new Map();
  for (const item of proposal.declarations) {
    const source = byLine.get(item?.line);
    // Keep the complete source line so a qualifier or negation stays visible.
    if (source && item.quote === source.quote) declarations.set(source.line, source);
  }

  const terms = [];
  for (const item of proposal.terms) {
    const source = declarations.get(item?.line);
    if (!source || typeof item.text !== 'string' || !['literal', 'alias'].includes(item.kind)) continue;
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
  return { status, declarations: [...declarations.values()], terms };
}

export function addNarrativeQueries(plan, narrative) {
  const queries = plan.queries.map(query => ({
    ...query, families: [...query.families], origins: [...query.origins],
  }));
  const byText = new Map(queries.map(query => [query.searchText.toLowerCase(), query]));
  let omitted = 0;
  for (const term of narrative.terms) {
    let query = byText.get(term.text);
    if (!query) {
      if (queries.length >= plan.budget.maxCqlQueries) {
        omitted++;
        continue;
      }
      query = {
        id: 'q' + (queries.length + 1),
        strategy: 'confluence_cql',
        mode: term.mode,
        searchText: term.text,
        families: [],
        origins: [],
        priority: queries.length + 1,
      };
      queries.push(query);
      byText.set(term.text, query);
    }
    const family = term.kind === 'alias' ? 'narrative_alias' : 'narrative_literal';
    if (!query.families.includes(family)) query.families.push(family);
    if (!query.origins.some(origin => origin.family === family && origin.line === term.line)) {
      query.origins.push({ family, field: 'description', line: term.line });
    }
  }
  return {
    ...plan,
    status: queries.length ? 'READY' : plan.status,
    queries,
    budget: { ...plan.budget, plannedCqlQueries: queries.length },
    coverage: { ...plan.coverage, omittedNarrativeTerms: omitted },
  };
}
