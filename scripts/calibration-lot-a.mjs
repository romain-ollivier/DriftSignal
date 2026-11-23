import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { htmlToPlainText } from '../src/core.mjs';
import { profileJiraChange } from '../src/discovery/change-profiler.mjs';
import { planDiscoveryQueries } from '../src/discovery/query-planner.mjs';
import { runB1Retrieval } from '../src/discovery/retrieval-b1.mjs';
import { toPublicB1Retrieval } from '../src/discovery/public-retrieval-b1.mjs';

const corpusPath = new URL('../fixtures/lot-a/corpus.json', import.meta.url);
const annotationsPath = new URL('../test/fixtures/lot-a-annotations.json', import.meta.url);
const profiles = ['A', 'B'];
const budget = { maxCqlCalls: 4, searchLimit: 20, readBudget: 10 };
const siteId = 'lot-a-calibration';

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

function mockGateway(visiblePages) {
  // A substring search over visible source text is a local baseline for logical
  // coverage. Confluence indexing and live permissions are checked separately.
  return {
    async searchConfluence(intent, { limit }) {
      const needle = intent.searchText.toLowerCase();
      const matches = visiblePages.filter(page => page.searchable.includes(needle));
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

export async function runCalibration(corpus, annotations) {
  const pages = new Map(corpus.pages.map((page, index) => [page.id, {
    ...page,
    pageId: String(61001 + index),
    searchable: [page.title, htmlToPlainText(page.body)].join('\n').toLowerCase(),
  }]));
  const rows = [];
  for (const profile of profiles) {
    const visiblePages = [...pages.values()].filter(page => (page.readProfiles ?? profiles).includes(profile));
    const visibleIds = new Set(visiblePages.map(page => page.pageId));
    const gateway = mockGateway(visiblePages);
    for (const [index, ticket] of corpus.tickets.entries()) {
      const issue = { key: 'DSCAL-' + (index + 1), fields: issueFields(ticket) };
      const plan = planDiscoveryQueries(profileJiraChange(issue), {
        maxCqlQueries: budget.maxCqlCalls,
        maxDirectLinks: 0,
      });
      const report = await runB1Retrieval(plan, gateway, { ...budget, now: () => 0 });
      const publicReport = toPublicB1Retrieval(report);
      const readIds = new Set(publicReport.documents.map(document => document.pageId));
      if ([...readIds].some(pageId => !visibleIds.has(pageId))) {
        throw new Error('The retrieval projection returned an unreadable page.');
      }

      // The scorer reads the annotations after retrieval and projection.
      const annotation = annotations.cases.find(entry => entry.ticket === ticket.id);
      const targetId = pages.get(annotation.target.page).pageId;
      const catalogueId = annotation.via ? pages.get(annotation.via).pageId : null;
      let outcome = 'target-missed';
      if (!visibleIds.has(targetId)) outcome = 'outside-profile';
      else if (readIds.has(targetId)) outcome = 'target-read';
      else if (!report.coverage.cqlCallsAttempted) outcome = 'no-query';
      else if (readIds.has(catalogueId)) outcome = 'catalogue-only';
      rows.push({
        profile, ticket: ticket.id, outcome,
        queries: report.coverage.cqlCallsAttempted,
        readablePages: readIds.size,
      });
    }
  }
  return rows;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const corpus = JSON.parse(readFileSync(corpusPath, 'utf8'));
  if (process.argv.length === 3 && process.argv[2] === '--export') {
    console.log(JSON.stringify(importBundle(corpus), null, 2));
  } else if (process.argv.length === 2) {
    const annotations = JSON.parse(readFileSync(annotationsPath, 'utf8'));
    const rows = await runCalibration(corpus, annotations);
    console.log('Lot A calibration | B1 synthetic substring search | ' + corpus.revision);
    for (const profile of profiles) {
      const accessible = rows.filter(row => row.profile === profile && row.outcome !== 'outside-profile');
      const read = accessible.filter(row => row.outcome === 'target-read');
      console.log(profile + ' | readable target pages: ' + read.length + '/' + accessible.length);
    }
    console.table(rows);
  } else {
    process.stderr.write('Usage: node scripts/calibration-lot-a.mjs [--export]\n');
    process.exitCode = 1;
  }
}
