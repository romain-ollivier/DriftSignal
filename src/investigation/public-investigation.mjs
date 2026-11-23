import { htmlToPlainText } from '../core.mjs';
import { toPublicB1Retrieval } from '../discovery/public-retrieval-b1.mjs';
import { containsUnverifiedPageReference, linkedAdfBlocks } from './adf-source-guards.mjs';
import { trustedConfluenceOrigin } from '../discovery/confluence-cql.mjs';

const MAX_EXCERPT = 260;
const EXPOSED_FAMILIES = new Set([
  'service_identity', 'endpoint', 'domain', 'component',
  'environment', 'deployment_state', 'explicit_link',
]);

/** Short source slice from a readable Confluence page; never a conflict verdict. */
function excerptAround(line, needle) {
  if (!line) return null;
  const position = needle ? line.toLowerCase().indexOf(needle.toLowerCase()) : -1;
  if (line.length <= MAX_EXCERPT) return line;
  const start = position < 0 ? 0 : Math.max(0, position - 65);
  return line.slice(start, start + MAX_EXCERPT);
}

export function evidenceFromReadablePage(page, profile, narrative = null) {
  const body = page?.body?.storage?.value;
  if (typeof body !== 'string' || !body.trim()) return null;
  const excerpts = narrative
    ? [...body.slice(0, 64000).matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)]
      .map(match => match[1])
      .filter(value => !/<a\b|<ac:link\b|<ri:page\b/i.test(value))
    : [body];
  const lines = excerpts.flatMap(excerpt => htmlToPlainText(excerpt).split('\n'))
    .map(value => value.trim())
    .filter(value => value && (!narrative || !containsUnverifiedPageReference(value)))
    .slice(0, 250);
  const anchors = (profile?.signals ?? [])
    .filter(signal => signal.family === 'endpoint' && signal.generic !== true)
    .map(signal => String(signal.normalizedValue ?? '').trim())
    .filter(value => value.length >= 4 && value.length <= 128);
  let line = null;
  let match = null;
  const proposalTerms = narrative?.terms.filter(term => term.kind === 'literal').map(term => term.text) ?? [];
  for (const anchor of [...anchors, ...proposalTerms]) {
    line = lines.find(candidate => candidate.toLowerCase().includes(anchor.toLowerCase()));
    if (line) { match = anchor; break; }
  }
  if (!line) line = lines[0] ?? null;
  const n = page?.version?.number;
  const quoteType = match
    ? anchors.includes(match) ? 'literal_endpoint_mention' : 'literal_search_mention'
    : line ? 'page_preview_only' : 'none';
  return {
    pageVersion: Number.isSafeInteger(n) && n > 0 ? n : null,
    quote: excerptAround(line, match),
    quoteType,
  };
}


// Search-hit links are untrusted. Rebuild only a canonical page link whose
// page ID exactly matches the page already fetched as the invoking user.
function authorizedPageUrl(origin, pageId) {
  const trusted = trustedConfluenceOrigin(origin);
  if (!trusted || !/^[0-9]{1,32}$/.test(String(pageId))) return null;
  // The origin comes only from the successful asUser CQL gateway,
  // never the search-hit URL or a client-supplied page link.
  return trusted + '/wiki/pages/viewpage.action?pageId=' + encodeURIComponent(pageId);
}

function publicJiraEvidence(profile, issue) {
  const linkedBlocks = linkedAdfBlocks(issue);
  return (profile?.signals ?? [])
    .filter(signal => EXPOSED_FAMILIES.has(signal.family))
    .slice(0, 25)
    .map(signal => {
      // Show the literal deployment declaration so its scope and qualifiers
      // are available to the reviewer.
      const value = String(signal.family === 'deployment_state'
        ? (signal.rawValue ?? '')
        : (signal.normalizedValue ?? '')).slice(0, 150);
      const rawQuote = String(signal.source?.quote ?? '');
      const mixedAdfLink = linkedBlocks.has(signal.source?.path);
      const linkMention = signal.family === 'explicit_link' ||
        containsUnverifiedPageReference(value) || containsUnverifiedPageReference(rawQuote);
      // The legacy profiler can truncate long quotes. Do not claim the
      // resulting excerpt proves an endpoint if it omits the literal value.
      const quoteContainsValue = rawQuote.toLowerCase().includes(
        String(signal.rawValue ?? value).toLowerCase(),
      ) || rawQuote.toLowerCase().includes(value.toLowerCase());
      return {
        family: signal.family,
        role: signal.role ?? 'unknown',
        value: linkMention ? 'Confluence link mentioned in Jira (target not verified)' : value,
        extraction: signal.extraction ?? 'explicit',
        field: signal.source?.field ?? null,
        path: signal.source?.path ?? null,
        quote: !linkMention && !mixedAdfLink && quoteContainsValue ? rawQuote.slice(0, 240) : null,
      };
    });
}

/**
 * Browser response built ONLY from read-authorized, usable B1 candidates.
 * The evidence map is populated after successful asUser reads.
 * Never provide raw candidate identities or bodies in the UI.
 */
export function toPublicInvestigation({ profile, issue, plan, retrieval, authorizedPageEvidence, scoped, narrative }) {
  const safe = toPublicB1Retrieval(retrieval);
  const evidence = authorizedPageEvidence ?? new Map();
  const readableDocs = safe.documents.filter(doc => evidence.has(doc.pageId));
  const jiraEvidence = publicJiraEvidence(profile, issue);
  const catalogueLinks = new Map();
  if (narrative && !scoped) {
    for (const declaration of narrative.declarations) {
      jiraEvidence.push({
        family: 'narrative', role: 'declaration', value: 'Selected Jira declaration',
        extraction: 'model_selected', field: 'description',
        path: 'excerpt line ' + declaration.line, quote: declaration.quote,
      });
    }
    const readableIds = new Set(readableDocs.map(doc => doc.pageId));
    for (const candidate of retrieval.candidates) {
      if (!readableIds.has(candidate.pageId)) continue;
      const link = candidate.paths?.find(path => path.kind === 'catalogue_link');
      if (!link || !readableIds.has(link.sourcePageId)) continue;
      const source = evidence.get(link.sourcePageId);
      const target = evidence.get(candidate.pageId);
      if (!target.pageVersion || source.pageVersion !== link.sourceVersion
          || source.siteOrigin !== target.siteOrigin) continue;
      catalogueLinks.set(candidate.pageId, {
        pageId: link.sourcePageId, pageVersion: source.pageVersion, title: source.pageTitle,
        url: authorizedPageUrl(source.siteOrigin, link.sourcePageId),
        section: link.section, quote: link.quote,
      });
    }
  }
  return {
    schemaVersion: '1.0',
    mode: 'READ_ONLY_INVESTIGATION',
    engine: narrative && !scoped ? 'ASSISTED' : 'B1',
    ...(narrative && !scoped ? { narrativeStatus: narrative.status } : {}),
    issueKey: safe.issueKey,
    jiraUpdated: profile?.sourceUpdated ?? null,
    inputQuality: profile?.dataQuality?.level ?? 'insufficient',
    planStatus: plan?.status ?? 'INSUFFICIENT_SEARCH_SIGNALS',
    scope: scoped ? 'CONTROLLED_DSBMK_CORPUS' : 'STANDARD_USER_SEARCH',
    status: safe.status,
    coverage: {
      ...safe.coverage,
      ...(narrative && plan.coverage?.omittedNarrativeTerms
        ? { searchIncomplete: true } : {}),
      usableDocuments: readableDocs.length,
    },
    jiraEvidence,
    jiraUncertainties: profile?.context?.uncertainties ?? [],
    documents: readableDocs.map(doc => {
      const verified = evidence.get(doc.pageId);
      return {
        ...doc,
        ...(catalogueLinks.has(doc.pageId) ? { via: catalogueLinks.get(doc.pageId) } : {}),
        title: verified.pageTitle ?? null,
        url: authorizedPageUrl(verified.siteOrigin, doc.pageId),
        contentEvidence: {
          pageVersion: verified.pageVersion ?? null,
          quote: verified.quote ?? null,
          quoteType: verified.quoteType ?? 'none',
        },
        reviewStatus: 'NOT_ASSESSED',
      };
    }),
    note: 'These documents were read with your Atlassian permissions. Review each source excerpt in context. Use the private review section to record a decision.',
  };
}
