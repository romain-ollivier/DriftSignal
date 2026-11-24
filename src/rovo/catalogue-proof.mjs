import { createHash } from 'node:crypto';
import { parseChange, parseRunbook, validPageId } from '../core.mjs';
import { findCatalogueLink } from '../discovery/catalogue-link.mjs';
import { trustedConfluenceOrigin } from '../discovery/confluence-cql.mjs';
import { readPublishedBlocks } from '../evidence/published-page.mjs';
import { jiraDescriptionForEvidence } from '../investigation/adf-source-guards.mjs';

/** Build a precondition from a relation already read with the operator's permissions. */
export function catalogueSnapshot({ pageId, pageVersion, section, quote, url } = {}) {
  const origin = trustedConfluenceOrigin(url);
  if (!origin || typeof pageId !== 'string' || !validPageId(pageId)
      || !Number.isSafeInteger(pageVersion) || pageVersion < 1
      || typeof quote !== 'string' || !quote.trim() || quote.length > 260
      || (section !== null && (typeof section !== 'string' || section.length > 160))) return null;
  const digest = createHash('sha256').update(JSON.stringify([origin, section, quote])).digest('hex');
  return { pageId, pageVersion, digest };
}

export function verifiedCatalogueProof(current, catalogue, catalogueId) {
  // These origins come from product API metadata returned by authenticated GETs.
  const origins = new Set([current.issue.self, current.page._links?.base, catalogue?._links?.base]
    .map(trustedConfluenceOrigin).filter(Boolean));
  if (origins.size !== 1 || typeof catalogue?.body?.storage?.value !== 'string'
      || (catalogue.type != null && catalogue.type !== 'page')) return null;
  const [siteId] = origins;
  const link = findCatalogueLink(catalogue, { siteId, pageId: catalogueId });
  if (link?.pageId !== current.source.pageId) return null;
  const jiraService = parseChange(jiraDescriptionForEvidence(current.issue)).serviceId;
  const catalogueText = readPublishedBlocks(catalogue.body.storage.value).blocks.map(block => block.text).join('\n');
  if (!jiraService || jiraService !== parseRunbook(catalogueText).serviceId) return null;
  const snapshot = catalogueSnapshot({
    pageId: catalogueId, pageVersion: link.sourceVersion, section: link.section, quote: link.quote, url: siteId,
  });
  return snapshot ? { snapshot, service: jiraService, section: link.section, quote: link.quote } : null;
}
