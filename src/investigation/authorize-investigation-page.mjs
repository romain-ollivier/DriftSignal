import { LIVE_BENCHMARK } from '../benchmark/live-scope.mjs';
import { requireCurrentConfluencePageOrigin } from '../discovery/confluence-gateway.mjs';

/**
 * Verify the current asUser page and applicable benchmark scope.
 * A CQL hit may have moved after search time.
 */
export async function authorizeInvestigationPage({
  page, pageId, siteId, scoped, readAncestors,
}) {
  const origin = requireCurrentConfluencePageOrigin(page, pageId, siteId);
  if (scoped) {
    if (String(page.spaceId ?? '') !== LIVE_BENCHMARK.confluenceSpaceId ||
        String(pageId) === LIVE_BENCHMARK.corpusAncestorId) {
      throw new Error('Confluence page moved outside controlled corpus.');
    }
    const ancestry = await readAncestors(String(pageId));
    if (!Array.isArray(ancestry?.results) || ancestry.results.length >= 100 ||
        ancestry.next) {
      throw new Error('Incomplete current Confluence ancestry.');
    }
    if (!ancestry.results.some(ancestor =>
      String(ancestor?.id) === LIVE_BENCHMARK.corpusAncestorId &&
      ancestor?.type === 'page')) {
      throw new Error('Controlled Confluence page root not verified.');
    }
  }
  return {
    pageTitle: typeof page.title === 'string' ? page.title : null,
    siteOrigin: origin,
  };
}
