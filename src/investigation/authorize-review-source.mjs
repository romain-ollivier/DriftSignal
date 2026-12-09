import { validIssueKey, validPageId } from '../core.mjs';

/**
 * Fresh source authorization, independent of a stale browser discovery list.
 * All injected calls MUST be performed as the invoking Atlassian user.
 * The browser supplies only issueKey and pageId, never versions or actor.
 */
export async function readAuthorizedReviewSources({
  issueKey, pageId, readIssue, readPage,
}) {
  if (!validIssueKey(issueKey) || !validPageId(pageId)) {
    throw new Error('Invalid Jira or Confluence source reference.');
  }
  const issue = await readIssue(issueKey);
  if (issue?.key !== issueKey || typeof issue?.fields?.updated !== 'string') {
    throw new Error('Authenticated Jira version is unavailable.');
  }
  const page = await readPage(String(pageId));
  if (!page || String(page.id) !== String(pageId) ||
      !Number.isSafeInteger(page?.version?.number) || page.version.number <= 0 ||
      typeof page?.body?.storage?.value !== 'string' ||
      !page.body.storage.value.trim() ||
      page.status !== 'current') {
    throw new Error('Current readable Confluence page/version is required.');
  }

  return {
    source: {
      issueKey,
      pageId: String(pageId),
      jiraUpdated: issue.fields.updated,
      pageVersion: page.version.number,
    },
    issue,
    page,
  };
}

export async function authorizeReviewSource(options) {
  return (await readAuthorizedReviewSources(options)).source;
}
