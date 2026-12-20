import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { htmlToPlainText } from '../src/core.mjs';
import { importBundle } from './helpers/lot-a.mjs';
import { profileJiraChange } from '../src/discovery/change-profiler.mjs';
import { planDiscoveryQueries } from '../src/discovery/query-planner.mjs';
import { addNarrativeQueries, profileNarrative } from '../src/discovery/narrative-profile.mjs';
import { createNarrativeProposer } from '../src/discovery/narrative-forge.mjs';
import { inspectCatalogue } from '../src/discovery/catalogue-link.mjs';
import { attachCatalogueAdf } from '../src/discovery/confluence-gateway.mjs';
import { verifiedCatalogueProof } from '../src/review/catalogue-proof.mjs';
import { runInvestigation } from '../src/investigation/run-investigation.mjs';
import { createPassageReader } from '../src/evidence/investigation-passages.mjs';
import { automaticReviews } from '../src/investigation/automatic-review.mjs';

const corpus = JSON.parse(readFileSync(new URL('./fixtures/lot-a-corpus.json', import.meta.url)));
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
  const { report } = await runInvestigation({
    issue, profile, plan, gateway, narrative,
    options: { now: () => 0, ...budget, ...(narrative ? { inspectCatalogue } : {}) },
  });
  return report;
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
    section: 'Downstream consumers', quote: 'The ledger team validates totals using the guide Ledger balancing checks.',
  });
  assert.equal(found.contentEvidence.pageVersion, target.version.number);
  assert.equal(found.contentEvidence.quote, 'Compare the exported totals at 18:10 UTC.');
  assert.equal(found.contentEvidence.passages[0].role, 'control');
  assert.deepEqual(found.contentEvidence.passages[0].section, ['Ledger operator checks']);
});

test('Batch discovery keeps the control and its separate recovery instruction under the published version', async () => {
  const issue = fixtureIssue('batch-eu');
  const tenant = stagingFixtures();
  const guide = tenant.pages.get('settlement-eu-guide');
  guide.body.storage.value = '<h2>Historical notes</h2><p>Previously, reconcile at 02:15 UTC.</p>' +
    guide.body.storage.value;
  const ordinary = await investigate(issue, tenant);
  assert.equal(ordinary.documents.find(doc => doc.pageId === guide.id).contentEvidence.passages, undefined);
  const report = await investigate(issue, tenant, emptyProposal);
  const evidence = report.documents.find(doc => doc.pageId === guide.id).contentEvidence;
  assert.equal(evidence.pageVersion, guide.version.number);
  assert.deepEqual(evidence.passages.map(({ role, section, quote }) => [role, section[0], quote]), [
    ['control', 'Normal operations', 'Reconcile at 02:15 UTC.'],
    ['recovery', 'Manual recovery', 'Retain the 02:15 UTC check.'],
    ['historical', 'Historical notes', 'Previously, reconcile at 02:15 UTC.'],
  ]);
  assert.ok(evidence.passages[2].position < evidence.passages[0].position);
  assert.deepEqual(evidence.passageCoverage, { gaps: [], limited: false });

  const start = await investigate(fixtureIssue('batch-start'), tenant, emptyProposal);
  const archive = tenant.pages.get('settlement-archive-guide');
  const startPassages = start.documents.find(doc => doc.pageId === archive.id).contentEvidence.passages;
  assert.deepEqual(startPassages.map(({ matchedBy, quote }) => [matchedBy, quote]), [
    ['batch_check', 'Verify the export files at 02:45 UTC.'],
    ['shared_words', 'Check the exporter status and record the last completed batch ID.'],
  ]);
});

test('Assisted discovery locates a batch check in its table and a restart instruction in its ordered list', async () => {
  const tenant = stagingFixtures();
  const billing = await investigate(fixtureIssue('batch-local-clock'), tenant, emptyProposal);
  const guide = tenant.pages.get('billing-clock-guide');
  const check = billing.documents.find(doc => doc.pageId === guide.id).contentEvidence.passages[0];
  assert.equal(check.quote, 'Check the export at 06:15 UTC every day.');
  assert.equal(check.role, 'control');
  assert.equal(check.kind, 'table_cell');
  assert.deepEqual(check.section, ['Paris']);
  assert.deepEqual(check.table, { row: 2, column: 2, columnHeader: 'Check', rowLabel: 'Paris production' });
  assert.match(check.path, /\/tr\[\d+\]\/td\[\d+\]\/$/);

  const restart = await investigate(fixtureIssue('recovery-drain'), tenant, emptyProposal);
  const procedure = tenant.pages.get('order-restart-guide');
  const step = restart.documents.find(doc => doc.pageId === procedure.id).contentEvidence.passages[0];
  assert.equal(step.quote, 'Restart the worker immediately.');
  assert.equal(step.role, 'recovery');
  assert.equal(step.kind, 'list_item');
  assert.match(step.path, /\/ol\[\d+\]\/li\[\d+\]\/$/);
});

test('An old route in active instructions and rollback outranks history, with bounded command and note evidence', async () => {
  const tenant = stagingFixtures();
  const guide = tenant.pages.get('dispatch-runbook');
  const route = '/dispatch/v1/labels';
  const command = 'send-label   --route ' + route + '\n  --method POST';
  guide.body.storage.value =
    '<h2>Historical notes</h2><p>Previously, use ' + route + '.</p>' +
    '<h2>Normal operations</h2><pre>' + command + '</pre><aside><p>Check label requests to ' + route + '.</p></aside>' +
    '<p>Send labels to ' + route + '.</p><p>Update the ' + route + ' descriptor.</p>' +
    '<p>Send the new test to ' + route + '-next.</p>' +
    '<h2>Reversal drill</h2><p>Use ' + route + ' only in the isolated reversal drill.</p>';
  const report = await investigate(fixtureIssue('endpoint-retired'), tenant, emptyProposal);
  const { passages, passageCoverage } = report.documents.find(doc => doc.pageId === guide.id).contentEvidence;
  assert.equal(passages.length, 4);
  assert.equal(passageCoverage.limited, true);
  assert.equal(passages[0].role === 'nominal' || passages[0].role === 'control', true);
  assert.equal(passages[1].role, 'rollback');
  assert.equal(passages.find(item => item.kind === 'code')?.quote, command);
  assert.ok(passages.some(item => item.kind === 'note'));
  assert.ok(passages.every(item => item.matchedBy === 'endpoint'));
  assert.ok(passages.every(item => item.quote.length <= 260 && !item.quote.includes('-next')));
});

test('Structure reports partial coverage without repeating hidden, linked or embedded labels', async () => {
  const tenant = stagingFixtures();
  const guide = tenant.pages.get('billing-clock-guide');
  const instruction = 'Check the export at 06:15 UTC every day.';
  guide.body.storage.value = '<p>Service: carrier-billing</p><h2>Paris</h2>' +
    '<p>Check the export using a private runbook. <a href="/wiki/pages/999383">Open</a> Private link context.</p>' +
    '<table><tr><th>Scope</th><th><a href="/wiki/pages/999381">Private column name</a></th></tr>' +
    '<tr><td><a href="/wiki/pages/999382">Private row name</a></td><td>' + instruction + '</td></tr></table>' +
    '<h2 hidden>Private heading</h2><p hidden>Private hidden control.</p>' +
    '<ac:structured-macro ac:name="include"><ri:page ri:content-title="Private included guide"></ri:page></ac:structured-macro>';
  const first = await investigate(fixtureIssue('batch-local-clock'), tenant, emptyProposal);
  const evidence = first.documents.find(doc => doc.pageId === guide.id).contentEvidence;
  assert.deepEqual(evidence.passages[0].table, { row: 2, column: 2 });
  assert.deepEqual(evidence.passageCoverage.gaps.sort(), ['embedded_content', 'hidden_content', 'linked_content']);
  assert.doesNotMatch(JSON.stringify(first), /private (?:column|row|heading|hidden|included|runbook|link context)|99938[123]/i);
  guide.body.storage.value = guide.body.storage.value
    .replace('<th>Scope</th>', '<th colspan="2">Scope</th>');
  const merged = await investigate(fixtureIssue('batch-local-clock'), tenant, emptyProposal);
  const mergedEvidence = merged.documents.find(doc => doc.pageId === guide.id).contentEvidence;
  assert.equal(mergedEvidence.passages[0].quote, instruction);
  assert.equal(mergedEvidence.passages[0].table, undefined);
  assert.ok(mergedEvidence.passageCoverage.gaps.includes('table_context'));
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

test('competing catalogue destinations leave the reserved read ordinary in either search order', async () => {
  const issue = fixtureIssue('batch-indirect');
  for (const reverse of [false, true]) {
    const tenant = stagingFixtures();
    const first = tenant.pages.get('agate-catalogue');
    const guide = tenant.pages.get('agate-dependent-guide');
    const second = { ...first, id: '97144', body: { storage: { value:
      first.body.storage.value.replace('/pages/' + guide.id, '/pages/97145').replace(guide.title, 'Private guide legend') } } };
    tenant.pages.set('other-catalogue', second);
    const witness = tenant.pages.get('settlement-archive-guide');
    const hits = reverse ? [second, first, witness] : [first, second, witness];
    tenant.searchConfluence = async () => ({ siteId, results: hits });
    const report = await investigate(issue, tenant, emptyProposal, { readBudget: 3 });
    assert.deepEqual(tenant.calls.reads, hits.map(page => page.id));
    assert.equal(report.coverage.catalogueAmbiguous, true);
    assert.ok(report.documents.every(doc => !doc.via));
    assert.doesNotMatch(JSON.stringify(report), /97145|Private guide legend/);
  }
});

test('distinct destinations on one catalogue require clarification and duplicate links agree', async () => {
  const issue = fixtureIssue('batch-indirect');
  for (const different of [true, false]) {
    const tenant = stagingFixtures();
    const catalogue = tenant.pages.get('agate-catalogue');
    const guide = tenant.pages.get('agate-dependent-guide');
    const dest = different ? '97146' : guide.id;
    catalogue.body.storage.value += `<p>Second source <a href="/wiki/pages/${dest}">Other entry</a>.</p>`;
    tenant.searchConfluence = async () => ({ siteId, results: [catalogue] });
    const report = await investigate(issue, tenant, emptyProposal);
    assert.deepEqual(tenant.calls.reads, different ? [catalogue.id] : [catalogue.id, guide.id]);
    assert.equal(Boolean(report.coverage.catalogueAmbiguous), different);
    assert.equal(report.documents.some(doc => doc.via?.pageId === catalogue.id), !different);
    assert.doesNotMatch(JSON.stringify(report), /97146|Other entry/);
  }
});

test('the last ordinary read participates in deciding the guide and its provenance', async () => {
  for (const fullCap of [false, true]) {
    for (const reverse of [false, true]) {
      const tenant = stagingFixtures();
      const first = tenant.pages.get('agate-catalogue');
      const guide = tenant.pages.get('agate-dependent-guide');
      const second = { ...first, id: '98234', body: { storage: { value:
        first.body.storage.value.replace('/pages/' + guide.id, '/pages/98235') } } };
      tenant.pages.set('second', second);
      const [a, b] = reverse ? [second, first] : [first, second];
      const ordinary = [...tenant.pages.values()].filter(p => ![a, b, guide].includes(p) && !p.title.includes('catalogue')).slice(0, 8);
      const hits = fullCap ? [...ordinary, a, b] : [a, guide, b];
      tenant.searchConfluence = async () => ({ siteId, results: hits });
      const report = await investigate(fixtureIssue('batch-indirect'), tenant, emptyProposal, { readBudget: hits.length });
      assert.deepEqual(tenant.calls.reads, hits.map(page => page.id));
      assert.ok(report.coverage.catalogueAmbiguous);
      assert.ok(report.documents.every(doc => !doc.via));
    }
  }
});

test('agreement on a guide uses the catalogue that corroborates the Jira service', async () => {
  const tenant = stagingFixtures();
  const first = tenant.pages.get('agate-catalogue');
  const guide = tenant.pages.get('agate-dependent-guide');
  const copy = { ...first, id: '98236', body: structuredClone(first.body) };
  first.body.storage.value = first.body.storage.value.replace('Service: agate-sweep', 'Service: other-queue');
  tenant.pages.set('current-copy', copy);
  tenant.searchConfluence = async () => ({ siteId, results: [first, copy] });
  const report = await investigate(fixtureIssue('batch-indirect'), tenant, emptyProposal);
  assert.equal(report.documents.find(d => d.pageId === guide.id).via.pageId, copy.id);
});

test('a catalogue cycle stays unresolved while two catalogues that agree give stable provenance', async () => {
  const issue = fixtureIssue('batch-indirect');
  for (const cycle of [false, true]) {
    for (const reverse of [false, true]) {
      const tenant = stagingFixtures();
      const first = tenant.pages.get('agate-catalogue');
      const guide = tenant.pages.get('agate-dependent-guide');
      const second = { ...first, id: '99832', body: { storage: { value: first.body.storage.value } } };
      if (cycle) {
        first.body.storage.value = first.body.storage.value.replace('/pages/' + guide.id, '/pages/' + second.id);
        second.body.storage.value = second.body.storage.value.replace('/pages/' + guide.id, '/pages/' + first.id);
      }
      tenant.pages.set('second-source', second);
      tenant.searchConfluence = async () => ({ siteId, results: reverse ? [second, first] : [first, second] });
      const report = await investigate(issue, tenant, emptyProposal);
      assert.equal(Boolean(report.coverage.catalogueAmbiguous), cycle);
      assert.equal(tenant.calls.reads.length, cycle ? 2 : 3);
      const indirect = report.documents.filter(doc => doc.via);
      assert.deepEqual(indirect.map(doc => [doc.pageId, doc.via.pageId]), cycle ? [] : [[guide.id, first.id]]);
    }
  }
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

test('A prose downstream relation can identify the service and yield the same fresh catalogue proof', async () => {
  const tenant = stagingFixtures();
  const issue = {
    ...fixtureIssue('batch-indirect'), self: siteId + '/rest/api/3/issue/100',
    fields: { ...fixtureIssue('batch-indirect').fields, description: 'Service: atlas-cycle\nEnvironment: production' },
  };
  const catalogue = tenant.pages.get('agate-catalogue');
  const guide = tenant.pages.get('agate-dependent-guide');
  catalogue.title = 'Batch catalogue';
  guide.title = 'Reconciliation guide';
  const paragraph = '<p>The atlas-cycle service uses the <a href="/wiki/pages/' + guide.id +
    '">Reconciliation guide</a> to reconcile the accounts.</p>';
  const body = '<h2>Downstream checks</h2>' + paragraph;
  catalogue.body.storage.value = body;
  tenant.searchConfluence = async () => ({ siteId, results: [catalogue] });
  const report = await investigate(issue, tenant, emptyProposal, { readBudget: 2 });
  assert.deepEqual(tenant.calls.reads, [catalogue.id, guide.id]);
  const citation = report.documents.find(doc => doc.pageId === guide.id).via;
  assert.equal(citation.quote, 'The atlas-cycle service uses the Reconciliation guide to reconcile the accounts.');
  assert.equal(citation.section, 'Downstream checks');

  const reread = { issue, page: guide, source: { pageId: guide.id } };
  assert.equal(verifiedCatalogueProof(reread, catalogue, catalogue.id)?.service, 'atlas-cycle');
  for (const variant of [
    '<h1>History</h1>' + body,
    body.replace('to reconcile', 'only in QA to reconcile'),
    body.replace('to reconcile', 'to train operators to reconcile'),
    '<p>Service: other-cycle</p>' + body,
    body + paragraph.replace('atlas-cycle', 'other-cycle'),
  ]) {
    catalogue.body.storage.value = variant;
    assert.equal(verifiedCatalogueProof(reread, catalogue, catalogue.id), null);
  }
});

test('generic catalogue titles outside the ordinary budget do not veto a service-backed hop', async () => {
  const tenant = stagingFixtures();
  const catalogue = tenant.pages.get('agate-catalogue');
  const guide = tenant.pages.get('agate-dependent-guide');
  const ordinary = tenant.pages.get('settlement-archive-guide');
  const registry = { ...ordinary, id: '98293', title: 'Daily control registry' };
  tenant.pages.set('registry', registry);
  tenant.searchConfluence = async () => ({ siteId, results: [catalogue, ordinary, registry] });
  const report = await investigate(fixtureIssue('batch-indirect'), tenant, emptyProposal, { readBudget: 2 });
  assert.deepEqual(tenant.calls.reads, [catalogue.id, guide.id]);
  assert.equal(report.documents.find(doc => doc.pageId === guide.id)?.via?.pageId, catalogue.id);
  assert.equal(report.coverage.readBudgetTruncated, true);

  registry.title = catalogue.title;
  tenant.calls.reads.length = 0;
  const unresolved = await investigate(fixtureIssue('batch-indirect'), tenant, emptyProposal, { readBudget: 2 });
  assert.deepEqual(tenant.calls.reads, [catalogue.id, ordinary.id]);
  assert.equal(unresolved.coverage.catalogueIncomplete, true);
  assert.ok(unresolved.documents.every(doc => !doc.via));
});

test('the last read can follow a service-backed link when the ordinary hit is an exercise catalogue', async () => {
  const tenant = stagingFixtures();
  const catalogue = tenant.pages.get('agate-catalogue');
  const guide = tenant.pages.get('agate-dependent-guide');
  const witness = tenant.pages.get('settlement-archive-guide');
  witness.title = 'Agate exercise catalogue';
  tenant.searchConfluence = async () => ({ siteId, results: [catalogue, witness] });
  const report = await investigate(fixtureIssue('batch-indirect'), tenant, emptyProposal, { readBudget: 2 });
  assert.deepEqual(tenant.calls.reads, [catalogue.id, guide.id]);
  assert.equal(report.documents.find(doc => doc.pageId === guide.id)?.via?.pageId, catalogue.id);

  catalogue.body.storage.value = catalogue.body.storage.value.replace('Service: agate-sweep', 'Service: other-sweep');
  tenant.calls.reads.length = 0;
  await investigate(fixtureIssue('batch-indirect'), tenant, emptyProposal, { readBudget: 2 });
  assert.deepEqual(tenant.calls.reads, [catalogue.id, witness.id]);
});

test('an active registry in the last ordinary slot can contradict a catalogue, even if its title differs', async () => {
  for (const blocked of [false, true]) {
    const tenant = stagingFixtures({ denied: blocked ? ['competing-catalogue'] : [] });
    const catalogue = tenant.pages.get('agate-catalogue');
    const guide = tenant.pages.get('agate-dependent-guide');
    const competing = { ...catalogue, id: '98294', logicalId: 'competing-catalogue',
      title: 'Agate control registry', body: { storage: { value:
        catalogue.body.storage.value.replace('/pages/' + guide.id, '/pages/98295') } } };
    tenant.pages.set(competing.logicalId, competing);
    tenant.searchConfluence = async () => ({ siteId, results: [catalogue, guide, competing] });
    const report = await investigate(fixtureIssue('batch-indirect'), tenant, emptyProposal, { readBudget: 3 });
    assert.deepEqual(tenant.calls.reads, [catalogue.id, guide.id, competing.id]);
    assert.equal(Boolean(report.coverage.catalogueIncomplete), blocked);
    assert.equal(Boolean(report.coverage.catalogueAmbiguous), !blocked);
    assert.ok(report.documents.every(doc => !doc.via));
    assert.doesNotMatch(JSON.stringify(report), /98295/);
    if (blocked) assert.doesNotMatch(JSON.stringify(report), /98294|Agate control registry/);
  }
});

test('native Confluence catalogue links use the matching published ADF and stay within the read budget', async () => {
  const issue = fixtureIssue('batch-indirect');
  const tenant = stagingFixtures();
  const catalogue = tenant.pages.get('agate-catalogue');
  const guide = tenant.pages.get('agate-dependent-guide');
  const ordinary = tenant.pages.get('settlement-archive-guide');
  catalogue.spaceId = guide.spaceId = '123';
  const linkLabel = 'Operator guide';
  const prefix = 'The ledger team follows ';
  const localId = 'published-link-paragraph';
  catalogue.body.storage.value = '<p>Service: agate-sweep</p><h2>Downstream consumers</h2>' +
    '<p local-id="' + localId + '">' + prefix + '<ac:link><ri:page ri:content-title="' + guide.title +
    '" ri:version-at-save="1" /><ac:link-body>' + linkLabel + '</ac:link-body></ac:link>.</p>';
  const ref = { ...catalogue, body: { atlas_doc_format: { value: JSON.stringify({ type: 'doc', version: 1, content: [
    { type: 'paragraph', attrs: { localId }, content: [
      { type: 'text', text: prefix },
      { type: 'text', text: linkLabel, marks: [{ type: 'link', attrs: { href: siteId + '/wiki/pages/' + guide.id } }] },
      { type: 'text', text: '.' },
    ] },
  ] }) } } };
  const calls = tenant.calls.reads;
  tenant.searchConfluence = async () => ({ siteId, results: [catalogue, ordinary] });
  tenant.readCatalogueAdf = async (page, context) => {
    assert.equal(page.id, catalogue.id);
    assert.equal(context, siteId);
    calls.push('adf');
    return attachCatalogueAdf(page, ref, context);
  };

  const report = await investigate(issue, tenant, emptyProposal, { readBudget: 3 });
  assert.deepEqual(calls, [catalogue.id, 'adf', guide.id]);
  const via = report.documents.find(doc => doc.pageId === guide.id).via;
  assert.equal(via.pageId, catalogue.id);
  assert.equal(via.quote, prefix + linkLabel + '.');
  assert.equal(via.section, 'Downstream consumers');

  calls.length = 0;
  const exhausted = await investigate(issue, tenant, emptyProposal, { readBudget: 2 });
  assert.deepEqual(calls, [catalogue.id, 'adf']);
  assert.equal(exhausted.coverage.catalogueIncomplete, true);
  assert.ok(exhausted.documents.every(doc => !doc.via && doc.pageId !== guide.id));

  // The source representation is checked again even if CQL already found the target.
  calls.length = 0;
  tenant.searchConfluence = async () => ({ siteId, results: [guide, catalogue, ordinary] });
  const independentlyFound = await investigate(issue, tenant, emptyProposal, { readBudget: 3 });
  assert.deepEqual(calls, [guide.id, catalogue.id, 'adf']);
  assert.deepEqual(independentlyFound.documents.find(doc => doc.pageId === guide.id).via, via);

  const current = { issue: { ...issue, self: siteId }, page: guide, source: { pageId: guide.id } };
  assert.equal(verifiedCatalogueProof(current, attachCatalogueAdf(catalogue, ref, siteId), catalogue.id)?.quote, via.quote);
  for (const other of [
    { ...ref, id: ordinary.id },
    { ...ref, version: { number: catalogue.version.number + 1 } },
    { ...ref, status: 'draft' },
    { ...ref, _links: { base: 'https://elsewhere.atlassian.net' } },
  ]) assert.throws(() => attachCatalogueAdf(catalogue, other, siteId));

  for (const modified of [
    ref.body.atlas_doc_format.value.replace(localId, 'different-paragraph'),
    ref.body.atlas_doc_format.value.replace(linkLabel, 'Different link text'),
    ref.body.atlas_doc_format.value.replace(siteId, 'https://elsewhere.atlassian.net'),
  ]) {
    const alternate = { ...ref, body: { atlas_doc_format: { value: modified } } };
    assert.equal(verifiedCatalogueProof(current, attachCatalogueAdf(catalogue, alternate, siteId), catalogue.id), null);
  }

  for (const contradicted of [
    { ...guide, title: 'Another published guide' },
    { ...guide, spaceId: '124' },
  ]) {
    assert.equal(verifiedCatalogueProof({ ...current, page: contradicted },
      attachCatalogueAdf(catalogue, ref, siteId), catalogue.id), null);
  }
  for (const attr of ['ri:space-key="OTHER"', 'ri:content-id="' + ordinary.id + '"']) {
    const contradicted = { ...catalogue, body: { storage: {
      value: catalogue.body.storage.value.replace('ri:version-at-save="1"', attr),
    } } };
    assert.equal(verifiedCatalogueProof(current, attachCatalogueAdf(contradicted, ref, siteId), catalogue.id), null);
  }

  const competingLink = { ...catalogue, body: { storage: { value: catalogue.body.storage.value +
    '<p>See <a href="/wiki/pages/' + ordinary.id + '">a second guide</a>.</p>' } } };
  const foreignRef = { ...ref, body: { atlas_doc_format: {
    value: ref.body.atlas_doc_format.value.replace(siteId, 'https://elsewhere.atlassian.net'),
  } } };
  const foreign = inspectCatalogue(attachCatalogueAdf(competingLink, foreignRef, siteId), {
    siteId, pageId: catalogue.id,
  });
  assert.equal(foreign.incomplete, true);
  assert.equal(foreign.nativeLinksUnverified, true);

  tenant.searchConfluence = async () => ({ siteId, results: [catalogue, ordinary] });
  const read = tenant.readPage;
  tenant.readPage = async (id, origin) => {
    if (id === guide.id) { calls.push(id); throw new Error('Page unavailable.'); }
    return read(id, origin);
  };
  calls.length = 0;
  const restricted = await investigate(issue, tenant, emptyProposal, { readBudget: 3 });
  assert.deepEqual(calls, [catalogue.id, 'adf', guide.id]);
  assert.ok(restricted.coverage.someReadsFailed);
  assert.equal(restricted.documents.some(doc => doc.via || doc.pageId === guide.id), false);
  assert.doesNotMatch(JSON.stringify(restricted), /Operator guide/u);
});

test('native links written through the API resolve across spaces by their unique paragraph text', async () => {
  const issue = fixtureIssue('batch-indirect');
  const tenant = stagingFixtures();
  const catalogue = tenant.pages.get('agate-catalogue');
  const guide = tenant.pages.get('agate-dependent-guide');
  const ordinary = tenant.pages.get('settlement-archive-guide');
  catalogue.spaceId = '123';
  guide.spaceId = '456';
  const linkLabel = 'Operator guide';
  const prefix = 'The ledger team follows ';
  // No local IDs, as on pages created through the REST API, and a link into another space.
  catalogue.body.storage.value = '<p>Service: agate-sweep</p><h2>Downstream consumers</h2>' +
    '<p>' + prefix + '<ac:link><ri:page ri:space-key="OPS" ri:content-title="' + guide.title +
    '" ri:version-at-save="1" /><ac:plain-text-link-body><![CDATA[' + linkLabel + ']]></ac:plain-text-link-body></ac:link>.</p>';
  const adf = href => ({ ...catalogue, body: { atlas_doc_format: { value: JSON.stringify({ type: 'doc', version: 1, content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Service: agate-sweep' }] },
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Downstream consumers' }] },
    { type: 'paragraph', content: [
      { type: 'text', text: prefix },
      { type: 'text', text: linkLabel, marks: [{ type: 'link', attrs: { href } }] },
      { type: 'text', text: '.' },
    ] },
  ] }) } } });
  const sameSpace = adf(siteId + '/wiki/spaces/OPS/pages/' + guide.id);
  tenant.searchConfluence = async () => ({ siteId, results: [catalogue, ordinary] });
  tenant.readCatalogueAdf = async (page, context) => attachCatalogueAdf(page, sameSpace, context);

  const report = await investigate(issue, tenant, emptyProposal, { readBudget: 3 });
  const via = report.documents.find(doc => doc.pageId === guide.id)?.via;
  assert.equal(via?.pageId, catalogue.id);
  assert.equal(via.quote, prefix + linkLabel + '.');
  const current = { issue: { ...issue, self: siteId }, page: guide, source: { pageId: guide.id } };
  assert.equal(verifiedCatalogueProof(current, attachCatalogueAdf(catalogue, sameSpace, siteId), catalogue.id)?.quote, via.quote);

  // The URL must point into the named space, and the target must carry the linked title.
  const otherSpace = adf(siteId + '/wiki/spaces/OTHER/pages/' + guide.id);
  assert.equal(verifiedCatalogueProof(current, attachCatalogueAdf(catalogue, otherSpace, siteId), catalogue.id), null);
  assert.equal(verifiedCatalogueProof({ ...current, page: { ...guide, title: 'Another published guide' } },
    attachCatalogueAdf(catalogue, sameSpace, siteId), catalogue.id), null);
  // Two paragraphs with the same text cannot be told apart without local IDs.
  const doubled = { ...sameSpace, body: { atlas_doc_format: { value: JSON.stringify({
    ...JSON.parse(sameSpace.body.atlas_doc_format.value),
    content: [...JSON.parse(sameSpace.body.atlas_doc_format.value).content,
      JSON.parse(sameSpace.body.atlas_doc_format.value).content[2]],
  }) } } };
  assert.equal(verifiedCatalogueProof(current, attachCatalogueAdf(catalogue, doubled, siteId), catalogue.id), null);
});
