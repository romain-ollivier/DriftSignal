import { validPageId } from '../core.mjs';
import { cqlFromIntent, normalizeCqlResponse, resolveDirectPage, trustedConfluenceOrigin } from './confluence-cql.mjs';

function jiraIssueOrigin(issue) {
  if (!validPageId(issue?.id)) return null;
  try {
    const self = new URL(issue.self);
    const id = self.pathname.match(/^\/rest\/api\/[23]\/issue\/([1-9][0-9]*)$/)?.[1];
    return id === String(issue.id) ? trustedConfluenceOrigin(self) : null;
  } catch {
    return null;
  }
}

export function requireCurrentConfluencePageOrigin(page, pageId, siteId) {
  const origin = trustedConfluenceOrigin(siteId);
  const responseBase = page?._links?.base;
  if (!origin || !validPageId(pageId) || String(page?.id ?? '') !== String(pageId) ||
      page.status !== 'current' || (page.type != null && page.type !== 'page') ||
      (responseBase != null && trustedConfluenceOrigin(responseBase) !== origin)) {
    throw new Error('Confluence page identity, status or origin could not be verified.');
  }
  return origin;
}

/** The issue and both callbacks come from product API requests made as the invoking user. */
export function createB1Gateway({ issue, search, readPage, readCatalogueAdf }) {
  let verifiedOrigin = jiraIssueOrigin(issue);
  let originConflict = false;
  return {
    async searchConfluence(intent, { limit }) {
      const parsed = normalizeCqlResponse(await search(cqlFromIntent(intent), { limit }), limit);
      if (verifiedOrigin && verifiedOrigin !== parsed.siteId) {
        originConflict = true;
        throw new Error('Confluence tenant changed during discovery.');
      }
      verifiedOrigin = parsed.siteId;
      return parsed;
    },
    async resolveDirectLink(url) {
      return resolveDirectPage(url, originConflict ? null : verifiedOrigin);
    },
    ...(readCatalogueAdf ? { async readCatalogueAdf(page, siteId) {
      if (originConflict || verifiedOrigin !== siteId) throw new Error('Unverified page origin.');
      requireCurrentConfluencePageOrigin(page, page.id, siteId);
      return attachCatalogueAdf(page, await readCatalogueAdf(String(page.id)), siteId);
    } } : {}),
    async readPage(id, siteId) {
      if (originConflict || !verifiedOrigin || siteId !== verifiedOrigin || !validPageId(id)) {
        throw new Error('Unverified page origin.');
      }
      const page = await readPage(id);
      requireCurrentConfluencePageOrigin(page, id, siteId);
      return page;
    },
  };
}

/** Pair two authorized reads of the same current, published Confluence page. */
export function attachCatalogueAdf(page, alternate, siteId) {
  requireCurrentConfluencePageOrigin(page, page.id, siteId);
  requireCurrentConfluencePageOrigin(alternate, page.id, siteId);
  const version = page.version?.number;
  if (!Number.isSafeInteger(version) || version < 1 || version !== alternate.version?.number ||
      page.title !== alternate.title || String(page.spaceId ?? '') !== String(alternate.spaceId ?? '') ||
      typeof alternate.body?.atlas_doc_format?.value !== 'string') {
    throw new Error('The published catalogue changed or its link representation is unavailable.');
  }
  return { ...page, body: { ...page.body, atlas_doc_format: alternate.body.atlas_doc_format } };
}
