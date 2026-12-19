import { validIssueKey, validPageId } from './core.mjs';

// One record per Confluence page: the latest publication a reviewer confirmed.
// It names the Jira issue, so readers see the issue key only when they can
// open the issue themselves.
export const pageVerificationKey = pageId => 'review:page:v1:' + pageId;

export function pageVerificationRecord({ issueKey, pageId, pageVersion }, confirmedAt) {
  if (!validIssueKey(issueKey) || !validPageId(pageId) || !Number.isSafeInteger(pageVersion) || pageVersion < 1 ||
      !Number.isSafeInteger(confirmedAt)) return null;
  return { schemaVersion: 1, issueKey, pageVersion, confirmedAt };
}

/** Keeps the record for the newest verified page version. */
export async function recordPageVerification(storage, published, confirmedAt) {
  const record = pageVerificationRecord(published, confirmedAt);
  if (!record) return;
  const key = pageVerificationKey(published.pageId);
  const current = await storage.get(key);
  if (current?.schemaVersion === 1 && current.pageVersion > record.pageVersion) return;
  await storage.set(key, record);
}

const formatDate = time => new Date(time).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

/**
 * What a reader of the page may learn about its verification. `canReadIssue`
 * and `currentVersion` are checked with the reader's own permissions.
 */
export async function pageVerificationView({ pageId, storage, currentVersion, canReadIssue }) {
  if (!validPageId(pageId)) return { verified: false };
  const record = await storage.get(pageVerificationKey(pageId));
  if (record?.schemaVersion !== 1 || !validIssueKey(record.issueKey)) return { verified: false };
  const [version, visible] = await Promise.all([currentVersion(pageId), canReadIssue(record.issueKey)]);
  return {
    verified: true,
    ...(visible ? { issueKey: record.issueKey } : {}),
    verifiedVersion: record.pageVersion,
    confirmedAt: record.confirmedAt,
    current: Number.isSafeInteger(version) && version === record.pageVersion,
  };
}

export function bylineProperties(view) {
  if (!view.verified) {
    return { title: 'DriftSignal', tooltip: 'No runbook change has been verified on this page yet.' };
  }
  const change = view.issueKey ? ' for ' + view.issueKey : '';
  const when = formatDate(view.confirmedAt);
  if (!view.current) {
    return {
      title: 'Verified on v' + view.verifiedVersion,
      tooltip: 'DriftSignal verified version ' + view.verifiedVersion + change + ' on ' + when + '. The page has changed since.',
    };
  }
  return {
    title: 'Verified' + (view.issueKey ? ' · ' + view.issueKey : ''),
    tooltip: 'DriftSignal verified this version' + change + ' on ' + when + '.',
  };
}
