import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { htmlToPlainText } from '../src/core.mjs';
import { findCatalogueLink } from '../src/discovery/catalogue-link.mjs';
import { profileJiraChange } from '../src/discovery/change-profiler.mjs';
import { resolveDirectPage } from '../src/discovery/confluence-cql.mjs';
import { addNarrativeQueries, profileNarrative } from '../src/discovery/narrative-profile.mjs';
import { planDiscoveryQueries } from '../src/discovery/query-planner.mjs';
import { runInvestigation } from '../src/investigation/run-investigation.mjs';
import { importBundle } from './calibration-lot-a.mjs';

const profiles = ['A', 'B'];
const siteId = 'https://fixture.atlassian.net';
const budget = { maxCqlCalls: 4, searchLimit: 20, readBudget: 10, maxDirectLinks: 2 };
const variants = [
  { name: 'b1' },
  { name: 'structured_passages', passages: true },
  { name: 'catalogue_hop', passages: true, catalogue: true },
  { name: 'narrative_replay', passages: true, catalogue: true, replay: true },
];
const emptyNarrative = { status: 'no_verified_proposals', declarations: [], terms: [] };

function makePages(bundle) {
  const pages = new Map(bundle.pages.map((page, index) => [page.logicalId, {
    id: String(61001 + index), title: page.title, status: page.status, version: { number: 1 },
    body: { storage: { value: page.body.value } },
  }]));
  for (const { from, to, label } of bundle.links) {
    const source = pages.get(from);
    const target = pages.get(to);
    if (!target || !source?.body.storage.value.includes(label)) throw new Error('Invalid calibration catalogue link.');
    source.body.storage.value = source.body.storage.value.replace(label,
      () => '<a href="/wiki/pages/' + target.id + '">' + label + '</a>');
  }
  return pages;
}

function localGateway(pages) {
  let searched = false;
  const searchable = [...pages.values()].map(page => ({
    id: page.id, title: page.title,
    text: (page.title + '\n' + htmlToPlainText(page.body.storage.value)).toLowerCase(),
  }));
  return {
    async searchConfluence(intent, { limit }) {
      searched = true;
      const matches = searchable.filter(page => page.text.includes(intent.searchText.toLowerCase()));
      return { siteId, hasMore: matches.length > limit,
        results: matches.slice(0, limit).map(({ id, title }) => ({ id, title })) };
    },
    async resolveDirectLink(url) {
      return searched ? resolveDirectPage(url, siteId) : null;
    },
    async readPage(id, origin) {
      const page = pages.get(id);
      if (!page || origin !== siteId) throw new Error('Source unavailable.');
      return page;
    },
  };
}

function replaySuggestion({ excerpts }) {
  // Replay one authored model response from Jira wording only. No target
  // page, expected quote, access matrix, or annotation enters this function.
  const path = '/archive/v3/receipts';
  const source = excerpts.find(item => item.quote.includes(path));
  return {
    schemaVersion: 1,
    declarations: source ? [source] : [],
    terms: source ? [{ kind: 'literal', line: source.line, text: path }] : [],
  };
}

function scoreTarget({ target, targetId, catalogueId, visible, report, retrieval }) {
  if (!visible.has(targetId)) return {
    outcome: 'outside-profile', pageRead: null, passageRank: null, sectionMatch: null, cataloguePath: null,
  };
  const document = report.documents.find(doc => doc.pageId === targetId);
  const presented = report.documents.flatMap(({ pageId, contentEvidence }) =>
    (contentEvidence.passages ?? [{ quote: contentEvidence.quote }])
      .filter(({ quote }) => quote).map(passage => ({ ...passage, pageId })));
  const index = presented.findIndex(passage => passage.pageId === targetId && passage.quote === target.quote &&
    (!passage.section || passage.section.includes(target.section)));
  const candidate = retrieval.candidates.find(page => page.pageId === targetId);
  let outcome;
  if (index >= 0) outcome = index < 3 ? 'top-three' : 'below-top-three';
  else if (document) outcome = 'passage-not-shown';
  else if (candidate && !candidate.selectionRank) outcome = 'outside-read-budget';
  else if (candidate) outcome = candidate.readStatus === 'fetched' ? 'unusable-body' : 'page-read-failed';
  else if (report.documents.some(doc => doc.pageId === catalogueId)) outcome = 'catalogue-only';
  else outcome = retrieval.coverage.cqlCallsAttempted || retrieval.coverage.directLinksAttempted
    ? 'page-not-found' : 'no-query';
  return {
    outcome, pageRead: Boolean(document), passageRank: index >= 0 ? index + 1 : null,
    sectionMatch: presented[index]?.section?.includes(target.section) ?? null,
    cataloguePath: catalogueId ? document?.via?.pageId === catalogueId : null,
  };
}

export async function runPassageCalibration(corpus, annotations) {
  if (annotations.corpusRevision !== corpus.revision) throw new Error('Calibration revisions do not match.');
  const bundle = importBundle(corpus);
  const pages = makePages(bundle);
  const cases = [];
  for (const persona of profiles) {
    const visible = new Map(bundle.acl.filter(entry => entry.readProfiles.includes(persona))
      .map(entry => pages.get(entry.page)).map(page => [page.id, page]));
    for (const [index, ticket] of bundle.tickets.entries()) {
      const issue = { key: 'DSCAL-' + (index + 1), fields: ticket.fields };
      const profile = profileJiraChange(issue);
      const basePlan = planDiscoveryQueries(profile, {
        maxCqlQueries: budget.maxCqlCalls, maxDirectLinks: budget.maxDirectLinks,
      });
      for (const { name: variant, passages, catalogue, replay } of variants) {
        const narrative = replay ? await profileNarrative(issue, replaySuggestion) : passages ? emptyNarrative : null;
        const plan = replay ? addNarrativeQueries(basePlan, narrative) : basePlan;
        const { report, retrieval } = await runInvestigation({
          issue, profile, plan, gateway: localGateway(visible), narrative,
          options: { ...budget, now: () => 0, ...(catalogue ? { findRelatedPage: findCatalogueLink } : {}) },
        });
        if (report.documents.some(doc => !visible.has(doc.pageId) || (doc.via && !visible.has(doc.via.pageId)))) {
          throw new Error('The investigation showed an unreadable calibration page.');
        }

        const annotation = annotations.cases.find(entry => entry.ticket === ticket.logicalId);
        const { target, via } = annotation;
        const score = scoreTarget({ target, targetId: pages.get(target.page).id,
          catalogueId: pages.get(via)?.id, visible, report, retrieval });
        const { cqlCallsAttempted, directLinksAttempted, fetchedPages, failedReads } = retrieval.coverage;
        cases.push({
          variant, persona, ticket: ticket.logicalId, family: corpus.tickets[index].family, ...score,
          cqlCalls: cqlCallsAttempted, directLinks: directLinksAttempted, reads: fetchedPages + failedReads,
        });
      }
    }
  }

  const summary = variants.flatMap(({ name: variant }) => profiles.map(persona => {
    const rows = cases.filter(row => row.variant === variant && row.persona === persona);
    return {
      variant, persona,
      readableTargets: rows.filter(row => row.outcome !== 'outside-profile').length,
      pagesFound: rows.filter(row => row.pageRead).length,
      first: rows.filter(row => row.passageRank === 1).length,
      topThree: rows.filter(row => row.outcome === 'top-three').length,
      passagesShown: rows.filter(row => row.passageRank !== null).length,
      cqlCalls: rows.reduce((total, row) => total + row.cqlCalls, 0),
      reads: rows.reduce((total, row) => total + row.reads, 0),
    };
  }));
  return {
    corpusRevision: corpus.revision, annotationRevision: annotations.revision,
    search: 'local_substring', narrative: 'scripted_jira_citation', budget, summary, cases,
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const flag = process.argv[2];
  if (process.argv.length > 3 || (flag && flag !== '--json')) {
    process.stderr.write('Usage: node scripts/calibration-lot-b.mjs [--json]\n');
    process.exitCode = 1;
  } else {
    const corpus = JSON.parse(readFileSync(new URL('../fixtures/lot-a/corpus.json', import.meta.url), 'utf8'));
    const annotations = JSON.parse(readFileSync(new URL('../test/fixtures/lot-a-annotations.json', import.meta.url), 'utf8'));
    const report = await runPassageCalibration(corpus, annotations);
    if (flag === '--json') console.log(JSON.stringify(report, null, 2));
    else {
      console.log('Lot B passage calibration | ' + report.corpusRevision + ' | local search and scripted model response');
      console.table(report.summary);
    }
  }
}
