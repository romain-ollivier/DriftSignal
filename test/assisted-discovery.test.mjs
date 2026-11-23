import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { htmlToPlainText } from '../src/core.mjs';
import { importBundle } from '../scripts/calibration-lot-a.mjs';
import { profileJiraChange } from '../src/discovery/change-profiler.mjs';
import { planDiscoveryQueries } from '../src/discovery/query-planner.mjs';
import { runB1Retrieval } from '../src/discovery/retrieval-b1.mjs';
import { addNarrativeQueries, profileNarrative } from '../src/discovery/narrative-profile.mjs';
import { createNarrativeProposer } from '../src/discovery/narrative-forge.mjs';
import { findCatalogueLink } from '../src/discovery/catalogue-link.mjs';
import { authorizeInvestigationPage } from '../src/investigation/authorize-investigation-page.mjs';
import { evidenceFromReadablePage, toPublicInvestigation } from '../src/investigation/public-investigation.mjs';

const corpus = JSON.parse(readFileSync(new URL('../fixtures/lot-a/corpus.json', import.meta.url)));
const bundle = importBundle(corpus);
const siteId = 'https://fixture.atlassian.net';
const empty = { schemaVersion: 1, declarations: [], terms: [] };
const emptyProposal = async () => empty;

function stagingFixtures({ denied = [], linkedOrigin = siteId } = {}) {
  const pages = new Map(corpus.pages.map((page, index) => [page.id, {
    logicalId: page.id, id: String(9000 + index), title: page.title,
    status: 'current', version: { number: index + 1 },
    body: { storage: { value: page.body } },
  }]));
  for (const link of bundle.links) {
    const source = pages.get(link.from);
    const target = pages.get(link.to);
    const url = linkedOrigin + '/wiki/spaces/FIX/pages/' + target.id;
    source.body.storage.value = source.body.storage.value.replace(link.label, '<a href="' + url + '">' + link.label + '</a>');
  }
  const calls = { queries: [], reads: [] };
  return {
    pages, calls,
    async searchConfluence(intent, { limit }) {
      calls.queries.push(intent.searchText);
      const term = intent.searchText.toLowerCase();
      const hits = [...pages.values()].filter(page =>
        (page.title + ' ' + htmlToPlainText(page.body.storage.value)).toLowerCase().includes(term));
      return { siteId, results: hits.slice(0, limit), hasMore: hits.length > limit };
    },
    async readPage(id, origin) {
      calls.reads.push(id);
      const page = [...pages.values()].find(candidate => candidate.id === id);
      assert.equal(origin, siteId);
      if (!page || denied.includes(page.logicalId)) throw new Error('Page unavailable.');
      return page;
    },
  };
}

function fixtureIssue(name) {
  const index = bundle.tickets.findIndex(ticket => ticket.logicalId === name);
  return { id: String(9000 + index), key: 'DSSTG-' + (index + 1), fields: {
    ...bundle.tickets[index].fields, updated: '2026-11-24T00:00:00Z',
  } };
}

async function investigate(issue, gateway, propose, budget = {}) {
  const profile = profileJiraChange(issue);
  const base = planDiscoveryQueries(profile, { maxCqlQueries: 4, maxDirectLinks: 2 });
  const narrative = propose ? await profileNarrative(issue, propose) : null;
  const plan = narrative ? addNarrativeQueries(base, narrative) : base;
  const evidence = new Map();
  const retrieval = await runB1Retrieval(plan, { ...gateway, async readPage(pageId, origin) {
    const page = await gateway.readPage(pageId, origin);
    const verified = await authorizeInvestigationPage({ page, pageId, siteId: origin, scoped: false });
    evidence.set(pageId, { ...verified, ...evidenceFromReadablePage(page, profile, narrative) });
    return page;
  } }, { now: () => 0, ...budget, ...(narrative ? { findRelatedPage: findCatalogueLink } : {}) });
  return toPublicInvestigation({ profile, issue, plan, retrieval, authorizedPageEvidence: evidence, narrative });
}

test('A grounded model suggestion reaches the narrative endpoint guide and preserves uncertainty', async () => {
  const issue = fixtureIssue('endpoint-narrative');
  const baseline = stagingFixtures();
  const control = await investigate(issue, baseline);
  assert.equal(control.planStatus, 'INSUFFICIENT_SEARCH_SIGNALS');
  assert.deepEqual(baseline.calls.queries, []);
  const tenant = stagingFixtures();
  const proposer = createNarrativeProposer({ model: 'fixture-model', async chat(request) {
    assert.equal(request.model, 'fixture-model');
    assert.equal(request.tools.length, 1);
    assert.equal(request.max_completion_tokens, 650);
    const { excerpts } = JSON.parse(request.messages[1].content);
    const source = excerpts.find(item => item.quote.includes('during the overlap'));
    return { choices: [{ message: { tool_calls: [{ function: {
      name: request.tool_choice.function.name,
      arguments: { schemaVersion: 1, declarations: [source], terms: [
        { kind: 'literal', line: source.line, text: '/archive/v3/receipts' },
        { kind: 'alias', line: source.line, text: 'partner receipts' },
      ] },
    } }] } }] };
  } });
  const report = await investigate(issue, tenant, proposer);
  const page = tenant.pages.get('archive-partner-guide');
  const result = report.documents.find(doc => doc.pageId === page.id);
  assert.deepEqual(tenant.calls.queries, ['/archive/v3/receipts', 'partner receipts']);
  assert.equal(tenant.calls.reads.filter(id => id === page.id).length, 1);
  assert.equal(result.contentEvidence.quote, 'Send partner receipts to /archive/v3/receipts.');
  assert.deepEqual(result.sourceFamilies, ['narrative_literal', 'narrative_alias']);
  assert.match(report.jiraEvidence.find(item => item.family === 'narrative').quote, /whether the old route.*during the overlap/);
  assert.equal(result.reviewStatus, 'NOT_ASSESSED');
});

test('A single authorised catalogue hop reaches Agate and shows both published versions', async () => {
  const issue = fixtureIssue('batch-indirect');
  const tenant = stagingFixtures();
  const catalogue = tenant.pages.get('agate-catalogue');
  const target = tenant.pages.get('agate-dependent-guide');
  const baseline = await investigate(issue, tenant);
  assert.ok(baseline.documents.some(doc => doc.pageId === catalogue.id));
  assert.ok(!baseline.documents.some(doc => doc.pageId === target.id));
  tenant.calls.reads.length = 0;
  tenant.calls.queries.length = 0;

  const report = await investigate(issue, tenant, emptyProposal);
  const found = report.documents.find(doc => doc.pageId === target.id);
  assert.ok(found);
  assert.deepEqual(tenant.calls.queries, ['agate-sweep']);
  assert.equal(tenant.calls.reads.filter(id => id === target.id).length, 1);
  assert.deepEqual(found.via, {
    pageId: catalogue.id, pageVersion: catalogue.version.number, title: catalogue.title,
    url: siteId + '/wiki/pages/viewpage.action?pageId=' + catalogue.id,
    section: 'Downstream consumers', quote: 'The ledger team validates totals using the guide Rapprochement de fin de journée.',
  });
  assert.equal(found.contentEvidence.pageVersion, target.version.number);
  assert.equal(found.contentEvidence.quote, 'Compare the exported totals at 18:10 UTC.');
});

test('Assisted discovery hides an unreadable destination and declines foreign or unpublished sources', async () => {
  const issue = fixtureIssue('batch-indirect');
  for (const options of [
    { denied: ['agate-dependent-guide'] },
    { linkedOrigin: 'https://other.atlassian.net' },
    { denied: ['agate-catalogue'] },
    { unpublished: true },
    { unpublishedTarget: true },
  ]) {
    const tenant = stagingFixtures(options);
    const target = tenant.pages.get('agate-dependent-guide');
    if (options.unpublished) tenant.pages.get('agate-catalogue').status = 'draft';
    if (options.unpublishedTarget) target.status = 'draft';
    const report = await investigate(issue, tenant, emptyProposal);
    assert.equal(tenant.calls.reads.includes(target.id),
      Boolean(options.denied?.includes(target.logicalId) || options.unpublishedTarget));
    assert.ok(!report.documents.some(doc => doc.pageId === target.id || doc.via));
    assert.ok(!JSON.stringify(report).includes(target.title));
    assert.ok(!JSON.stringify(report).includes('pageId=' + target.id));
  }
  const tenant = stagingFixtures();
  const catalogue = tenant.pages.get('agate-catalogue');
  const target = tenant.pages.get('agate-dependent-guide');
  catalogue.body.storage.value = catalogue.body.storage.value.replace('Downstream consumers',
    'Downstream consumers <a href="/wiki/pages/6000000">Unverified heading label</a>');
  const report = await investigate(issue, tenant, emptyProposal);
  assert.equal(report.documents.find(doc => doc.pageId === target.id).via.section, null);
  assert.ok(!JSON.stringify(report).includes('Unverified heading label'));
});

test('The catalogue uses one reserved read and its own links cannot trigger a second hop', async () => {
  const issue = fixtureIssue('batch-indirect');
  const tenant = stagingFixtures();
  const catalogue = tenant.pages.get('agate-catalogue');
  const target = tenant.pages.get('agate-dependent-guide');
  const ordinary = tenant.pages.get('settlement-archive-guide');
  const other = tenant.pages.get('settlement-eu-guide');
  target.title = 'Downstream catalogue';
  target.body.storage.value += '<p>Next guide <a href="/wiki/pages/' + other.id + '">Other</a>.</p>';
  tenant.searchConfluence = async () => ({ siteId, results: [catalogue, ordinary, other] });
  await investigate(issue, tenant, emptyProposal, { readBudget: 2 });
  assert.deepEqual(tenant.calls.reads, [catalogue.id, target.id]);

  tenant.calls.reads.length = 0;
  tenant.searchConfluence = async () => ({ siteId, results: [catalogue, target, ordinary] });
  const alsoSearchHit = await investigate(issue, tenant, emptyProposal, { readBudget: 3 });
  assert.deepEqual(tenant.calls.reads, [catalogue.id, target.id, ordinary.id]);
  assert.equal(alsoSearchHit.documents.find(doc => doc.pageId === target.id).via.pageId, catalogue.id);

  tenant.calls.reads.length = 0;
  tenant.searchConfluence = async () => ({ siteId, results: [catalogue, ordinary, other] });
  catalogue.body.storage.value = catalogue.body.storage.value.replace('/wiki/spaces/FIX/pages/', '/wiki/x/');
  await investigate(issue, tenant, emptyProposal, { readBudget: 2 });
  assert.deepEqual(tenant.calls.reads, [catalogue.id, ordinary.id]);
});

test('Unverified model citations are discarded and Jira links are withheld from the prompt', async () => {
  const jira = { fields: { description:
    'Deployment is not confirmed for production.\nProtected name: https://fixture.atlassian.net/wiki/pages/777',
  } };
  const narrative = await profileNarrative(jira, async ({ excerpts }) => {
    assert.deepEqual(excerpts, [{ line: 1, quote: 'Deployment is not confirmed for production.' }]);
    return { schemaVersion: 1, declarations: [{ line: 1, quote: 'Deployment is confirmed for production.' }],
      terms: [{ line: 1, kind: 'alias', text: 'unverified service' }] };
  });
  assert.deepEqual(narrative, { status: 'no_verified_proposals', declarations: [], terms: [] });
  const issue = fixtureIssue('batch-indirect');
  const tenant = stagingFixtures();
  const report = await investigate(issue, tenant, async () => { throw new Error('Model refused.'); });
  assert.equal(report.narrativeStatus, 'unavailable');
  assert.deepEqual(tenant.calls.queries, ['agate-sweep']);
});

test('Duplicate model terms keep one search and distinct terms respect the remaining CQL budget', () => {
  const plan = planDiscoveryQueries(profileJiraChange(fixtureIssue('batch-indirect')), { maxCqlQueries: 2 });
  const extended = addNarrativeQueries(plan, { terms: [
    { line: 1, text: 'agate-sweep', mode: 'term', kind: 'literal' },
    { line: 2, text: 'ledger totals', mode: 'phrase', kind: 'alias' },
    { line: 3, text: 'ledger totals', mode: 'phrase', kind: 'alias' },
    { line: 3, text: 'archive totals', mode: 'phrase', kind: 'alias' },
  ] });
  assert.deepEqual(extended.queries.map(query => query.searchText), ['agate-sweep', 'ledger totals']);
  assert.equal(extended.queries[1].origins.length, 2);
  assert.equal(extended.coverage.omittedNarrativeTerms, 1);
  assert.deepEqual(plan.queries[0].families, ['service_identity']);
});
