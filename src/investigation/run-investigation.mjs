import { parseChange } from '../core.mjs';
import { jiraDescriptionForEvidence } from './adf-source-guards.mjs';
import { runB1Retrieval } from '../discovery/retrieval-b1.mjs';
import { createPassageReader } from '../evidence/investigation-passages.mjs';
import { operationalScopes } from '../evidence/operational-impact.mjs';
import { authorizeInvestigationPage } from './authorize-investigation-page.mjs';
import { evidenceFromReadablePage, toPublicInvestigation } from './public-investigation.mjs';
import { applyCatalogueReceipt } from '../a01/catalogue-receipt.mjs';

export async function runInvestigation({ issue, profile, plan, gateway, scoped = false, narrative, readAncestors, options, receipt }) {
  const readEvidence = receipt ? page => ({ pageVersion: page.version.number })
    : narrative ? createPassageReader(issue, profile, narrative)
    : page => evidenceFromReadablePage(page, profile);
  const authorizedPageEvidence = new Map();
  const pages = receipt ? new Map() : null;
  const retrieval = await runB1Retrieval(plan, {
    ...gateway,
    async readPage(pageId, siteId) {
      const page = await gateway.readPage(pageId, siteId);
      const verified = await authorizeInvestigationPage({ page, pageId, siteId, scoped, readAncestors });
      if (receipt) {
        if (!Number.isSafeInteger(page.version?.number) || page.version.number < 1) throw new Error('Published version unavailable.');
        pages.set(String(pageId), page);
      }
      authorizedPageEvidence.set(String(pageId), { ...readEvidence(page), ...verified });
      return page;
    },
  }, options?.inspectCatalogue ? {
    ...options, catalogueService: parseChange(jiraDescriptionForEvidence(issue)).serviceId,
    catalogueOperations: narrative && !scoped ? operationalScopes(issue.fields?.description, issue.fields?.summary) : [],
  } : options);

  const report = toPublicInvestigation({ profile, issue, plan, retrieval, authorizedPageEvidence, scoped, narrative, receipt });
  // Only report is safe to send to the browser. Retrieval contains internal search diagnostics.
  return { report: receipt ? applyCatalogueReceipt({ report, retrieval, pages, issue, profile, receipt }) : report, retrieval };
}
