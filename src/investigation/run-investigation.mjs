import { runB1Retrieval } from '../discovery/retrieval-b1.mjs';
import { createPassageReader } from '../evidence/investigation-passages.mjs';
import { authorizeInvestigationPage } from './authorize-investigation-page.mjs';
import { evidenceFromReadablePage, toPublicInvestigation } from './public-investigation.mjs';

export async function runInvestigation({ issue, profile, plan, gateway, scoped = false, narrative, readAncestors, options }) {
  const readEvidence = narrative ? createPassageReader(issue, profile, narrative)
    : page => evidenceFromReadablePage(page, profile);
  const authorizedPageEvidence = new Map();
  const retrieval = await runB1Retrieval(plan, {
    ...gateway,
    async readPage(pageId, siteId) {
      const page = await gateway.readPage(pageId, siteId);
      const verified = await authorizeInvestigationPage({ page, pageId, siteId, scoped, readAncestors });
      authorizedPageEvidence.set(String(pageId), { ...readEvidence(page), ...verified });
      return page;
    },
  }, options);

  const report = toPublicInvestigation({ profile, issue, plan, retrieval, authorizedPageEvidence, scoped, narrative });
  // Only report is safe to send to the browser. Retrieval contains internal search diagnostics.
  return { report, retrieval };
}
