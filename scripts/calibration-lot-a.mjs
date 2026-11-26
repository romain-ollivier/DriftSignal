import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { htmlToPlainText } from '../src/core.mjs';
import { profileJiraChange } from '../src/discovery/change-profiler.mjs';
import { planDiscoveryQueries } from '../src/discovery/query-planner.mjs';
import { runB1Retrieval } from '../src/discovery/retrieval-b1.mjs';
import { toPublicB1Retrieval } from '../src/discovery/public-retrieval-b1.mjs';
import { hasDeclaredBatchStart, matchesBatchCheckRequest } from '../src/evidence/batch-completion.mjs';
import { createPassageReader } from '../src/evidence/investigation-passages.mjs';
import { jiraDescriptionForEvidence } from '../src/investigation/adf-source-guards.mjs';

const corpusPath = new URL('../fixtures/lot-a/corpus.json', import.meta.url);
const annotationsPath = new URL('../test/fixtures/lot-a-annotations.json', import.meta.url);
const profiles = ['A', 'B'];
const budget = { maxCqlCalls: 4, searchLimit: 20, readBudget: 10 };
const siteId = 'lot-a-calibration';
const passagePriority = {
  endpoint: 4, utc_time: 3, batch_check: 2, shared_words: 1,
};
const rankingRequests = new Map([
  ['batch-start', 'Which procedure should I follow to check the export files?'],
]);

function issueFields(ticket) {
  return {
    summary: ticket.summary,
    description: {
      type: 'doc',
      version: 1,
      content: ticket.description.map(line => ({
        type: 'paragraph',
        content: [{ type: 'text', text: line }],
      })),
    },
  };
}

export function importBundle(corpus) {
  return {
    corpusRevision: corpus.revision,
    tickets: corpus.tickets.map(ticket => ({ logicalId: ticket.id, fields: issueFields(ticket) })),
    pages: corpus.pages.map(page => ({
      logicalId: page.id,
      title: page.title,
      status: 'current',
      body: { representation: 'storage', value: page.body },
    })),
    links: corpus.links,
    acl: corpus.pages.map(page => ({
      page: page.id,
      readProfiles: page.readProfiles ?? profiles,
    })),
    publishedVariants: corpus.publishedVariants,
  };
}

function mockGateway(visiblePages, searchOrder) {
  // A substring search over visible source text is a local baseline for logical
  // coverage. Confluence indexing and live permissions are checked separately.
  return {
    async searchConfluence(intent, { limit }) {
      const needle = intent.searchText.toLowerCase();
      const matches = visiblePages.filter(page => page.searchable.includes(needle));
      if (searchOrder === 'reversed') matches.reverse();
      // Vary the position within each query while leaving fixture IDs stable.
      if (searchOrder === 'rotated' && matches.length > 1) matches.unshift(matches.pop());
      return {
        siteId,
        results: matches.slice(0, limit).map(page => ({ id: page.pageId, title: page.title })),
        hasMore: matches.length > limit,
      };
    },
    async readPage(pageId, sourceSiteId) {
      const page = visiblePages.find(candidate => candidate.pageId === pageId);
      if (!page || sourceSiteId !== siteId) throw new Error('Source unavailable.');
      return {
        id: page.pageId,
        title: page.title,
        status: 'current',
        version: { number: 1 },
        body: { storage: { value: page.body } },
      };
    },
  };
}

function explicitService(profile) {
  const services = profile.signals.filter(signal => signal.family === 'service_identity');
  return services.length === 1 ? services[0].normalizedValue : null;
}

function requestedBatchCheck(passages, page, service, request) {
  if (!service) return null;
  const check = passages.find(passage => matchesBatchCheckRequest(passage, request));
  if (!check) return null;

  const description = htmlToPlainText(page.body.storage.value);
  const pageProfile = profileJiraChange({ fields: { description } });
  const conflictingEnvironment = pageProfile.signals.some(signal =>
    signal.family === 'environment' && signal.normalizedValue !== 'production');
  return explicitService(pageProfile) === service && !conflictingEnvironment ? check : null;
}

function rankByPassageEvidence(documents, fetchedPages, issue, profile, request) {
  const readPassages = createPassageReader(issue, profile, { terms: [] });
  const service = typeof request === 'string' && profile.context.environment === 'production' &&
    hasDeclaredBatchStart(jiraDescriptionForEvidence(issue)) ? explicitService(profile) : null;
  return documents.map(({ pageId }) => {
    const page = fetchedPages.get(pageId);
    const { passages, pageVersion } = readPassages(page);
    const lead = passages[0] ?? null;
    const requestedCheck = pageVersion && page.id === pageId
      ? requestedBatchCheck(passages, page, service, request) : null;
    return { pageId, pageVersion, lead, match: lead?.matchedBy ?? 'none', requestedCheck };
  }).sort((a, b) => (passagePriority[b.match] ?? 0) - (passagePriority[a.match] ?? 0));
}

export async function runCalibration(corpus, annotations, {
  compareRanking = false, reverseSearchOrder = false,
  searchOrder = reverseSearchOrder ? 'reversed' : 'fixture', requests = rankingRequests,
} = {}) {
  const pages = new Map(corpus.pages.map((page, index) => [page.id, {
    ...page,
    pageId: String(61001 + index),
    searchable: [page.title, htmlToPlainText(page.body)].join('\n').toLowerCase(),
  }]));
  const logicalIds = new Map([...pages.values()].map(page => [page.pageId, page.id]));
  const rows = [];
  for (const profile of profiles) {
    const visiblePages = [...pages.values()].filter(page => (page.readProfiles ?? profiles).includes(profile));
    const visibleIds = new Set(visiblePages.map(page => page.pageId));
    const gateway = mockGateway(visiblePages, searchOrder);
    for (const [index, ticket] of corpus.tickets.entries()) {
      const issue = { key: 'DSCAL-' + (index + 1), fields: issueFields(ticket) };
      const change = profileJiraChange(issue);
      const plan = planDiscoveryQueries(change, {
        maxCqlQueries: budget.maxCqlCalls,
        maxDirectLinks: 0,
      });
      const fetchedPages = new Map();
      const calibrationGateway = compareRanking ? {
        ...gateway,
        async readPage(pageId, sourceSiteId) {
          const page = await gateway.readPage(pageId, sourceSiteId);
          fetchedPages.set(pageId, page);
          return page;
        },
      } : gateway;
      const report = await runB1Retrieval(plan, calibrationGateway, { ...budget, now: () => 0 });
      const publicReport = toPublicB1Retrieval(report);
      const readIds = new Set(publicReport.documents.map(document => document.pageId));
      if ([...readIds].some(pageId => !visibleIds.has(pageId))) {
        throw new Error('The retrieval projection returned an unreadable page.');
      }
      const ranked = compareRanking
        ? rankByPassageEvidence(publicReport.documents, fetchedPages, issue, change, requests.get(ticket.id))
        : null;
      const byRequest = ranked?.toSorted((a, b) =>
        Number(Boolean(b.requestedCheck)) - Number(Boolean(a.requestedCheck)));

      // The scorer reads the annotations after retrieval and projection.
      const annotation = annotations.cases.find(entry => entry.ticket === ticket.id);
      const targetId = pages.get(annotation.target.page).pageId;
      const catalogueId = annotation.via ? pages.get(annotation.via).pageId : null;
      let outcome = 'target-missed';
      if (!visibleIds.has(targetId)) outcome = 'outside-profile';
      else if (readIds.has(targetId)) outcome = 'target-read';
      else if (!report.coverage.cqlCallsAttempted) outcome = 'no-query';
      else if (readIds.has(catalogueId)) outcome = 'catalogue-only';
      const row = {
        profile, ticket: ticket.id, outcome,
        queries: report.coverage.cqlCallsAttempted,
        readablePages: readIds.size,
      };
      if (ranked) {
        row.readsAttempted = report.coverage.fetchedPages + report.coverage.failedReads;
        row.baselineRank = publicReport.documents.findIndex(page => page.pageId === targetId) + 1 || null;
        row.evidenceRank = ranked.findIndex(page => page.pageId === targetId) + 1 || null;
        row.requestRank = byRequest.findIndex(page => page.pageId === targetId) + 1 || null;
        row.firstEvidenceMatch = ranked[0]?.match ?? null;
        row.rankedDocuments = byRequest.map(({ pageId, pageVersion, lead, requestedCheck }) => ({
          page: logicalIds.get(pageId), pageVersion, passage: requestedCheck ?? lead,
          requestedCheck: Boolean(requestedCheck),
        }));
      }
      rows.push(row);
    }
  }
  return rows;
}

function summarizeRanking(rows) {
  for (const profile of profiles) {
    const readableTargets = rows.filter(row => row.profile === profile && row.outcome === 'target-read');
    for (const measure of ['baselineRank', 'evidenceRank']) {
      const ranks = readableTargets.map(row => row[measure]);
      const topOne = ranks.filter(rank => rank === 1).length;
      const topThree = ranks.filter(rank => rank <= 3).length;
      const mrr = ranks.length
        ? (ranks.reduce((sum, rank) => sum + 1 / rank, 0) / ranks.length).toFixed(3)
        : 'n/a';
      console.log(`${profile} | ${measure} | top 1 ${topOne}/${ranks.length} | top 3 ${topThree}/${ranks.length} | MRR ${mrr}`);
    }
  }
  const witnesses = rows.filter(row => rankingRequests.has(row.ticket) || row.ticket === 'endpoint-retired');
  console.table(witnesses.map(({ profile, ticket, queries, readsAttempted, baselineRank, evidenceRank, requestRank }) =>
    ({ profile, ticket, queries, readsAttempted, baselineRank, evidenceRank, requestRank })));
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const corpus = JSON.parse(readFileSync(corpusPath, 'utf8'));
  if (process.argv.length === 3 && process.argv[2] === '--export') {
    console.log(JSON.stringify(importBundle(corpus), null, 2));
  } else if (process.argv.length === 2 || (process.argv.length === 3 && process.argv[2] === '--compare-ranking')) {
    const compareRanking = process.argv[2] === '--compare-ranking';
    const annotations = JSON.parse(readFileSync(annotationsPath, 'utf8'));
    const rows = await runCalibration(corpus, annotations, { compareRanking });
    console.log('Lot A calibration | B1 synthetic substring search | ' + corpus.revision);
    for (const profile of profiles) {
      const accessible = rows.filter(row => row.profile === profile && row.outcome !== 'outside-profile');
      const read = accessible.filter(row => row.outcome === 'target-read');
      console.log(profile + ' | readable target pages: ' + read.length + '/' + accessible.length);
    }
    if (compareRanking) {
      const batch = rows.find(row => row.profile === 'A' && row.ticket === 'batch-start');
      const lead = batch?.rankedDocuments[0];
      if (lead?.requestedCheck) {
        console.log(`Operator request | ${rankingRequests.get(batch.ticket)}`);
        console.log(`Leading procedure | ${lead.page} v${lead.pageVersion} | ${lead.passage.section.join(' / ')} | ${lead.passage.quote}`);
      }
      console.log('Document ranking | fixture search order');
      summarizeRanking(rows);
      for (const searchOrder of ['reversed', 'rotated']) {
        const comparison = await runCalibration(corpus, annotations, { compareRanking, searchOrder });
        console.log(`Document ranking | ${searchOrder} fixture search order`);
        summarizeRanking(comparison);
      }
    } else {
      console.table(rows);
    }
  } else {
    process.stderr.write('Usage: node scripts/calibration-lot-a.mjs [--export | --compare-ranking]\n');
    process.exitCode = 1;
  }
}
