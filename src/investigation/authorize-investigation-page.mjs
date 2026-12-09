import { requireCurrentConfluencePageOrigin } from '../discovery/confluence-gateway.mjs';

/**
 * Verify that the page read as the invoking user is the current page on the
 * same site as its search hit. A CQL hit may have moved after search time.
 */
export function authorizeInvestigationPage({ page, pageId, siteId }) {
  const origin = requireCurrentConfluencePageOrigin(page, pageId, siteId);
  return {
    pageTitle: typeof page.title === 'string' ? page.title : null,
    siteOrigin: origin,
  };
}
