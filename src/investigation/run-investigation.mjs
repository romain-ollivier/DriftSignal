import { parseChange } from '../core.mjs';
import { jiraDescriptionForEvidence } from './adf-source-guards.mjs';
import { runB1Retrieval } from '../discovery/retrieval-b1.mjs';
import { createPassageReader } from '../evidence/investigation-passages.mjs';
import { operationalScopes } from '../evidence/operational-impact.mjs';
import { authorizeInvestigationPage } from './authorize-investigation-page.mjs';
import { evidenceFromReadablePage, toPublicInvestigation } from './public-investigation.mjs';

export async function runInvestigation({ issue, profile, plan, gateway, narrative, options }) {
  const readEvidence = narrative ? createPassageReader(issue, profile, narrative)
    : page => evidenceFromReadablePage(page, profile);
  const authorizedPageEvidence = new Map();
  const retrieval = await runB1Retrieval(plan, {
    ...gateway,
    async readPage(pageId, siteId) {
      const page = await gateway.readPage(pageId, siteId);
      const verified = authorizeInvestigationPage({ page, pageId, siteId });
      authorizedPageEvidence.set(String(pageId), { ...readEvidence(page), ...verified });
      return page;
    },
  }, options?.inspectCatalogue ? {
    ...options, catalogueService: parseChange(jiraDescriptionForEvidence(issue)).serviceId,
    catalogueOperations: narrative ? operationalScopes(issue.fields?.description, issue.fields?.summary) : [],
  } : options);

  const report = toPublicInvestigation({ profile, issue, plan, retrieval, authorizedPageEvidence, narrative });
  // Only report is safe to send to the browser. Retrieval contains internal search diagnostics.
  return { report, retrieval };
}
