import { requestedCheckTask } from './a01-batch-control.mjs';
import { findRequestedCatalogueLinks } from './a01-catalogue.mjs';
import { rankA01 } from './rank-a01.mjs';

export function isCatalogueReceiptTarget({ environmentType, cloudId, issueKey, issue, scoped, env }) {
  return environmentType === 'STAGING' && !scoped && Boolean(cloudId) &&
    cloudId === env.DRIFTSIGNAL_CATALOGUE_RECEIPT_CLOUD_ID &&
    issueKey === env.DRIFTSIGNAL_CATALOGUE_RECEIPT_ISSUE && issue?.key === issueKey;
}

export function catalogueReceiptConfig(target) {
  const { profile, env } = target;
  if (!isCatalogueReceiptTarget(target) ||
      profile.context.environment !== 'production') return null;
  const text = env.DRIFTSIGNAL_CATALOGUE_RECEIPT_CHECK?.trim();
  const task = requestedCheckTask(text);
  const services = new Set(profile.signals.filter(signal => signal.family === 'service_identity')
    .map(signal => signal.normalizedValue));
  if (!task || services.size !== 1) return null;
  const [service] = services;
  return {
    request: { kind: 'batch_check', text },
    findRelatedPages: (page, candidate) => findRequestedCatalogueLinks(page, candidate, {
      service, environment: profile.context.environment, task,
    }),
    service,
  };
}

export function catalogueSearchSummary({ trace, plan, retrieval, receipt }) {
  const ordinary = retrieval.candidates.filter(candidate => candidate.paths.some(path => path.kind === 'cql'));
  return {
    receiptEnabled: Boolean(receipt),
    planStatus: plan.status,
    plannedQueries: plan.queries.length,
    searches: trace,
    normalizedHits: retrieval.coverage.rawHits,
    ordinaryCandidates: ordinary.length,
    ordinaryRetained: ordinary.filter(candidate => candidate.selectionRank !== null).length,
    totalRetained: retrieval.coverage.selectedForRead,
    readAttempts: retrieval.coverage.fetchedPages + retrieval.coverage.failedReads,
    failedReads: retrieval.coverage.failedReads,
  };
}

export function applyCatalogueReceipt({ report, retrieval, pages, issue, profile, receipt }) {
  // Use only report-authorized documents and verified catalogue provenance.
  const documents = new Map(report.documents.map(doc => [doc.pageId, doc]));
  const [ranked] = rankA01({ issue, profile, requests: [receipt.request],
    documents: report.documents.filter(doc => pages.has(doc.pageId)).map(doc => ({
      pageId: doc.pageId, page: pages.get(doc.pageId),
      via: doc.via && { ...doc.via, service: receipt.service },
    })) });
  const { fetchedPages, failedReads } = retrieval.coverage;
  const attempts = fetchedPages + failedReads;
  const last = retrieval.candidates.find(candidate => candidate.selectionRank === attempts);
  const ordered = ranked.documents.map(({ pageId, passage, priority }) => {
    const doc = documents.get(pageId);
    documents.delete(pageId);
    return priority > 0 && passage ? {
      ...doc,
      receiptCitation: { quote: passage.quote, section: passage.section,
        readSlot: retrieval.candidates.find(candidate => candidate.pageId === pageId)?.selectionRank ?? null },
    } : doc;
  });
  return {
    ...report,
    catalogueReceipt: { attempts, failedReads, lastAttemptFailed: last?.readStatus === 'failed' },
    documents: [...ordered, ...documents.values()],
  };
}
