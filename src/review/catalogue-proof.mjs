import { createHash } from 'node:crypto';
import { parseChange, validPageId } from '../core.mjs';
import { catalogueLinkMatchesTarget, findCatalogueLink } from '../discovery/catalogue-link.mjs';
import { trustedConfluenceOrigin } from '../discovery/confluence-cql.mjs';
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

export function verifiedCatalogueOrigin(current, catalogue) {
  const confluenceOrigins = [current.page._links?.base, catalogue?._links?.base]
    .filter(base => base != null).map(trustedConfluenceOrigin);
  if (confluenceOrigins.some(origin => !origin)) return null;
  const jiraOrigin = trustedConfluenceOrigin(current.issue.self);
  const origins = new Set(confluenceOrigins);
  if (jiraOrigin) origins.add(jiraOrigin);
  return origins.size === 1 ? origins.values().next().value : null;
}

export function verifiedCatalogueProof(current, catalogue, catalogueId) {
  const siteId = verifiedCatalogueOrigin(current, catalogue);
  if (!siteId || typeof catalogue?.body?.storage?.value !== 'string'
      || (catalogue.type != null && catalogue.type !== 'page')) return null;
  const link = findCatalogueLink(catalogue, { siteId, pageId: catalogueId, includeContext: true });
  if (link?.pageId !== current.source.pageId || !catalogueLinkMatchesTarget(link, current.page)) return null;
  const jiraService = parseChange(jiraDescriptionForEvidence(current.issue)).serviceId;
  if (!jiraService || jiraService !== link.serviceId) return null;
  const snapshot = catalogueSnapshot({
    pageId: catalogueId, pageVersion: link.sourceVersion, section: link.section, quote: link.quote, url: siteId,
  });
  return snapshot ? {
    snapshot, service: jiraService, title: catalogue.title,
    section: link.section, sectionPath: link.sectionPath, references: link.references, quote: link.quote,
    ...(link.operationScope ? { operationScope: link.operationScope } : {}),
  } : null;
}
