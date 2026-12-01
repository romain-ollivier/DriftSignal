import { validIssueKey, validPageId } from '../core.mjs';
import { isBenchmarkIssueKey, LIVE_BENCHMARK } from '../benchmark/live-scope.mjs';

/**
 * Decide the search scope from the Jira issue returned by an asUser read,
 * never from the client-controlled key alone. Aliases/mismatched projects
 * fail closed; no fallback to an unscoped scan for DSBENCH issue keys.
 */
export function investigationScope(requestedKey, issue) {
  const canonicalKey = issue?.key;
  if (!validIssueKey(requestedKey) || !validIssueKey(canonicalKey) ||
      requestedKey !== canonicalKey) {
    throw new Error('Jira issue identity was not canonically verified.');
  }
  const projectKey = canonicalKey.slice(0,canonicalKey.lastIndexOf('-'));
  if (projectKey === LIVE_BENCHMARK.projectKey) {
    if (!isBenchmarkIssueKey(canonicalKey)) {
      throw new Error('Unregistered controlled benchmark issue.');
    }
    return true;
  }
  return false;
}

/** Optional search-space filter for the configured assisted staging trial. */
export function trialSearchSpace({ assisted, issueKey, env }) {
  if (!assisted || env.DRIFTSIGNAL_TRIAL_SEARCH_SPACE === undefined) return null;
  const project = env.DRIFTSIGNAL_TRIAL_PROJECT;
  const matches = project === undefined ? issueKey === env.DRIFTSIGNAL_TRIAL_ISSUE
    : issueKey.slice(0, issueKey.lastIndexOf('-')) === project;
  if (!matches) return null;
  const space = env.DRIFTSIGNAL_TRIAL_SEARCH_SPACE;
  if (!/^[A-Z][A-Z0-9]{0,254}$/u.test(space)) throw new Error('Invalid trial search space.');
  return space;
}

const volumeSpaceKeys = Array.from({ length: 24 }, (_, index) =>
  'DSVOL' + String(index + 1).padStart(2, '0'));

export function isVolumeIssue(issueKey) {
  return validIssueKey(issueKey) && issueKey.startsWith('DSVOL-');
}

export async function readDiagnosticIssue(issueKey, readIssue) {
  if (isVolumeIssue(issueKey)) throw new Error('Use the scoped investigation on this ticket.');
  const issue = await readIssue(issueKey);
  if (isVolumeIssue(issue?.key)) throw new Error('Use the scoped investigation on this ticket.');
  return issue;
}

/** The dedicated campaign cannot fall back to site-wide search. */
export function volumeInvestigationScope({ issueKey, appContext, env }) {
  if (!isVolumeIssue(issueKey)) return null;
  const installation = appContext?.installationAri?.installationId;
  if (appContext?.environmentType !== 'STAGING' || env.DRIFTSIGNAL_TRIAL_PROJECT !== 'DSVOL' ||
      !installation || installation !== env.DRIFTSIGNAL_VOLUME_INSTALLATION_ID) {
    throw new Error('Volume campaign is not enabled in this Forge environment.');
  }
  const ids = env.DRIFTSIGNAL_VOLUME_SPACE_IDS?.split(',') ?? [];
  if (ids.length !== volumeSpaceKeys.length || new Set(ids).size !== ids.length ||
      !ids.every(id => validPageId(id))) {
    throw new Error('Invalid volume campaign Confluence space IDs.');
  }
  const allowedIds = new Set(ids);
  const spaceFilter = 'space IN (' + volumeSpaceKeys.map(key => '"' + key + '"').join(', ') + ')';
  return {
    searchCql: base => '(' + base + ') AND ' + spaceFilter,
    checkPage(page) {
      if (!allowedIds.has(String(page?.spaceId ?? ''))) {
        throw new Error('Confluence page is outside the volume campaign.');
      }
      return page;
    },
  };
}
