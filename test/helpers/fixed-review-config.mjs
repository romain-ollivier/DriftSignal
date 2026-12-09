import { validIssueKey, validPageId } from '../../src/core.mjs';

/**
 * Test-only configurations for the review engine: a fixed issue and page, or
 * a single project. Production installations always use the installation-wide
 * configuration from src/review/review-config.mjs.
 */
export function fixedReviewConfig(appContext, env) {
  const projectKey = env.DRIFTSIGNAL_TRIAL_PROJECT;
  const issueKey = env.DRIFTSIGNAL_TRIAL_ISSUE;
  const pageId = env.DRIFTSIGNAL_TRIAL_PAGE;
  const cataloguePageId = env.DRIFTSIGNAL_TRIAL_CATALOGUE_PAGE || null;
  const secret = env.DRIFTSIGNAL_TRIAL_SECRET;
  const mode = env.DRIFTSIGNAL_TRIAL_MODE ?? 'draft';
  const installation = appContext?.installationAri?.installationId;
  if (appContext?.environmentType !== 'STAGING' || !installation
      || typeof secret !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(secret)
      || (mode !== 'draft' && mode !== 'question')) return null;
  const key = Buffer.from(secret, 'base64url');
  if (key.length !== 32 || key.toString('base64url') !== secret) return null;
  if (projectKey !== undefined) {
    if (typeof projectKey !== 'string' || !validIssueKey(projectKey + '-1') || projectKey === 'DSBENCH') return null;
    return { projectKey, key, installation, mode };
  }
  if (!validIssueKey(issueKey) || issueKey.startsWith('DSBENCH-') || !validPageId(pageId) ||
      (cataloguePageId !== null && (!validPageId(cataloguePageId) || cataloguePageId === pageId))) return null;
  return { issueKey, pageId, cataloguePageId, key, installation, mode };
}
