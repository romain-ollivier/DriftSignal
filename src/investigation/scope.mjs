import { validIssueKey } from '../core.mjs';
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
