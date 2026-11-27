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
import { rankA01 } from '../src/a01/rank-a01.mjs';
import { expectedBatchRound, requestedCheckTask } from '../src/a01/a01-batch-control.mjs';
import { findRequestedCatalogueLinks } from '../src/a01/a01-catalogue.mjs';

const corpusPath = new URL('../fixtures/lot-a/corpus.json', import.meta.url);
const annotationsPath = new URL('../test/fixtures/lot-a-annotations.json', import.meta.url);
const profiles = ['A', 'B'];
const budget = { maxCqlCalls: 4, searchLimit: 20, readBudget: 10 };
const siteId = 'https://fixture.atlassian.net';
const passagePriority = {
  endpoint: 4, utc_time: 3, batch_check: 2, shared_words: 1,
};
const rankingRequests = new Map([
  ['batch-start', 'Which procedure should I follow to check the export files?'],
]);
const applicabilityRequests = new Map([
  ['batch-start', [{ kind: 'batch_check', text: rankingRequests.get('batch-start') }]],
  ['endpoint-retired', [{ kind: 'production' }]],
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
        version: { number: page.version ?? 1 },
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

function readableSnapshot(documents, fetchedPages, retrieval, service) {
  const snapshot = new Map(documents.map(({ pageId }) => {
    const page = fetchedPages.get(pageId);
    if (page?.id !== pageId || page.status !== 'current' ||
        !Number.isSafeInteger(page.version?.number) || page.version.number < 1) {
      throw new Error('The calibration read has no verified page identity or published version.');
    }
    return [pageId, { pageId, page }];
  }));
  if (!service) return snapshot;
  for (const candidate of retrieval.candidates) {
    const entry = snapshot.get(candidate.pageId);
    if (!entry) continue;
    const path = candidate.paths.find(item => item.kind === 'catalogue_link');
    const source = path && snapshot.get(path.sourcePageId);
    if (!source || source.page.version.number !== path.sourceVersion) continue;
    entry.via = { pageId: source.pageId, pageVersion: path.sourceVersion, section: path.section, quote: path.quote, service };
  }
  return snapshot;
}

function rankByPassageEvidence(snapshot, issue, profile, request) {
  const readPassages = createPassageReader(issue, profile, { terms: [] });
  const service = typeof request === 'string' && profile.context.environment === 'production' &&
    hasDeclaredBatchStart(jiraDescriptionForEvidence(issue)) ? explicitService(profile) : null;
  return [...snapshot.values()].map(({ pageId, page }) => {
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
  operatorRequests = applicabilityRequests, catalogue = false,
} = {}) {
  const pages = new Map(corpus.pages.map((page, index) => [page.id, {
    ...page,
    pageId: String(61001 + index),
    searchable: [page.title, htmlToPlainText(page.body)].join('\n').toLowerCase(),
  }]));
  if (catalogue) {
    for (const { from, to, label } of corpus.links) {
      const source = pages.get(from);
      const target = pages.get(to);
      if (!target || !source?.body.includes(label)) throw new Error('Invalid calibration catalogue link.');
      source.body = source.body.replace(label, () => `<a href="/wiki/pages/${target.pageId}">${label}</a>`);
    }
  }
  const logicalIds = new Map([...pages.values()].map(page => [page.pageId, page.id]));
  const rows = [];
  for (const profile of profiles) {
    const visiblePages = [...pages.values()].filter(page => (page.readProfiles ?? profiles).includes(profile));
    const visibleIds = new Set(visiblePages.map(page => page.pageId));
    const gateway = mockGateway(visiblePages, searchOrder);
    for (const [index, ticket] of corpus.tickets.entries()) {
      const issue = { key: 'DSCAL-' + (index + 1), fields: issueFields(ticket) };
      const change = profileJiraChange(issue);
      const ticketRequests = operatorRequests.get(ticket.id) ?? [];
      const checks = ticketRequests.filter(request => request.kind === 'batch_check');
      const task = checks.length === 1 ? requestedCheckTask(checks[0].text) : null;
      const service = catalogue && task ? explicitService(change) : null;
      const expectedRound = service ? expectedBatchRound(jiraDescriptionForEvidence(issue)) : null;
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
      const report = await runB1Retrieval(plan, calibrationGateway, {
        ...budget, now: () => 0, ...(service ? {
          findRelatedPages: (page, candidate) => findRequestedCatalogueLinks(page, candidate, {
            service, environment: change.context.environment, task, calibration: true, expectedRound,
          }),
        } : {}),
      });
      const publicReport = toPublicB1Retrieval(report, plan);
      const readIds = new Set(publicReport.documents.map(document => document.pageId));
      if ([...readIds].some(pageId => !visibleIds.has(pageId))) {
        throw new Error('The retrieval projection returned an unreadable page.');
      }
      const snapshot = compareRanking ? readableSnapshot(publicReport.documents, fetchedPages, report, service) : null;
      const ranked = snapshot ? rankByPassageEvidence(snapshot, issue, change, requests.get(ticket.id)) : null;
      const byRequest = ranked?.toSorted((a, b) =>
        Number(Boolean(b.requestedCheck)) - Number(Boolean(a.requestedCheck)));
      const applicability = byRequest ? rankA01({
        issue, profile: change, requests: ticketRequests, calibration: true,
        documents: byRequest.map(({ pageId, lead }) => ({ ...snapshot.get(pageId), lead })),
      }) : [];

      const row = {
        profile, ticket: ticket.id,
        queries: report.coverage.cqlCallsAttempted,
        readablePages: readIds.size,
      };
      // Blind evaluation replays without annotations. The calibration scorer reads them after projection.
      let targetId;
      if (annotations) {
        const annotation = annotations.cases.find(entry => entry.ticket === ticket.id);
        targetId = pages.get(annotation.target.page).pageId;
        const catalogueId = annotation.via ? pages.get(annotation.via).pageId : null;
        row.outcome = 'target-missed';
        if (!visibleIds.has(targetId)) row.outcome = 'outside-profile';
        else if (readIds.has(targetId)) row.outcome = 'target-read';
        else if (!report.coverage.cqlCallsAttempted) row.outcome = 'no-query';
        else if (readIds.has(catalogueId)) row.outcome = 'catalogue-only';
      }
      if (ranked) {
        row.readsAttempted = report.coverage.fetchedPages + report.coverage.failedReads;
        row.maxHitsPerQuery = Math.max(0, ...report.requests.map(request => request.rawHits ?? 0));
        if (annotations) {
          row.baselineRank = publicReport.documents.findIndex(page => page.pageId === targetId) + 1 || null;
          row.evidenceRank = ranked.findIndex(page => page.pageId === targetId) + 1 || null;
          row.requestRank = byRequest.findIndex(page => page.pageId === targetId) + 1 || null;
        } else {
          row.primaryPassages = ranked.map(({ pageId, pageVersion, lead, requestedCheck }) => ({
            pageId, page: logicalIds.get(pageId), pageVersion, passage: lead, requestedPassage: requestedCheck ?? lead,
          }));
        }
        row.firstEvidenceMatch = ranked[0]?.match ?? null;
        row.readSnapshot = [...snapshot.values()].map(({ pageId, page }) => ({ pageId, pageVersion: page.version.number }));
        row.coverage = publicReport.coverage;
        row.documentOrders = {
          merge: [...snapshot.keys()], evidence: ranked.map(page => page.pageId), request: byRequest.map(page => page.pageId),
        };
        row.rankedDocuments = byRequest.map(({ pageId, pageVersion, lead, requestedCheck }) => ({
          page: logicalIds.get(pageId), pageVersion, passage: requestedCheck ?? lead,
          requestedCheck: Boolean(requestedCheck),
        }));
        row.applicability = applicability.map(result => ({
          ...result,
          ...(annotations ? { targetRank: result.documents.findIndex(doc => doc.pageId === targetId) + 1 || null } : {}),
          documents: result.documents.map(doc => ({ ...doc, page: logicalIds.get(doc.pageId) })),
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
  console.table(witnesses.map(({ profile, ticket, queries, readsAttempted, baselineRank, evidenceRank, requestRank, applicability }) =>
    ({ profile, ticket, queries, readsAttempted, baselineRank, evidenceRank, requestRank, applicabilityRank: applicability[0]?.targetRank })));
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
      for (const row of rows.filter(row => row.profile === 'A')) {
        const selected = row.applicability[0]?.documents[0];
        if (!selected?.condition) continue;
        const { page, pageVersion, passage, condition, jiraQuotes, exceptions } = selected;
        console.log(`Applicability evidence | ${page} v${pageVersion} | ${condition.service} / ${condition.environment} | ${passage.section.join(' / ')} | ${passage.quote}`);
        console.log(`Jira evidence | ${jiraQuotes.join(' | ')}`);
        for (const exception of exceptions) {
          console.log(`Exception | ${exception.section.join(' / ')} | ${exception.quote}`);
        }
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
