import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectCatalogue } from '../src/discovery/catalogue-link.mjs';
import { explicitOperationalDeclarations } from '../src/evidence/operational-impact.mjs';
import { profileJiraChange } from '../src/discovery/change-profiler.mjs';
import { planDiscoveryQueries } from '../src/discovery/query-planner.mjs';
import { runInvestigation } from '../src/investigation/run-investigation.mjs';
import { catalogueSnapshot } from '../src/review/catalogue-proof.mjs';
import { createReview } from '../src/review/engine.mjs';
import { fixedReviewConfig } from './helpers/fixed-review-config.mjs';

const site = 'https://fixture.atlassian.net';
const service = 'cedar-reception';
const project = fixedReviewConfig({ environmentType: 'STAGING', installationAri: { installationId: 'installation' } }, {
  DRIFTSIGNAL_TRIAL_PROJECT: 'STAGING',
  DRIFTSIGNAL_TRIAL_SECRET: Buffer.alloc(32, 31).toString('base64url'),
});

function impact({ scope, name, verb, previous, next, guideId, catalogueId }) {
  const prefix = 'For the ' + scope + ', ' + verb + ' ';
  const guide = {
    id: guideId, title: name + ' operating guide', status: 'current', version: { number: 1 },
    body: { storage: { value: '<h2>Normal operations</h2><p>' + prefix + previous + '.</p>' } },
  };
  const catalogue = {
    id: catalogueId, type: 'page', title: name + ' catalogue', status: 'current', version: { number: 1 },
    body: { storage: { value: '<p>Service: ' + service + '</p><h2>Downstream consumers</h2><p>For the ' +
      scope + ', use <a href="/wiki/pages/' + guideId + '">' + guide.title + '</a>.</p>' } },
  };
  return { guide, catalogue, change: {
    jiraQuote: prefix + next + ' instead of ' + previous + '.',
    before: prefix + previous + '.', after: prefix + next + '.',
  } };
}

function fixture() {
  const first = impact({
    scope: 'Rouen crate handoff', name: 'Crate receipt', verb: 'record the crate in',
    previous: 'the Bronze register', next: 'the Copper register', guideId: '42', catalogueId: '53',
  });
  const second = impact({
    scope: 'Rennes parcel handoff', name: 'Parcel receipt', verb: 'log the parcel in',
    previous: 'the Birch ledger', next: 'the Aspen ledger', guideId: '43', catalogueId: '54',
  });
  const headers = ['Service: ' + service, 'Environment: production', 'Deployment status: Deployed to production'];
  const issue = {
    key: 'STAGING-7', self: site + '/rest/api/3/issue/700',
    fields: {
      summary: 'Rouen crate handoff and Rennes parcel handoff', updated: '2026-11-28T06:00:00Z',
      description: [...headers, first.change.jiraQuote, second.change.jiraQuote].join('\n'),
    },
  };
  return { first, second, issue };
}

async function investigate({ first, second, issue }, {
  hits = [first.catalogue, second.catalogue], pages = [first.guide, second.guide, ...hits],
  readBudget = 10, denied = new Set(), readCatalogueAdf,
} = {}) {
  const reads = [];
  const profile = profileJiraChange(issue);
  const plan = planDiscoveryQueries(profile, { maxCqlQueries: 4 });
  const result = await runInvestigation({
    issue, profile, plan, narrative: { status: 'ready', declarations: [] },
    options: { now: () => 0, inspectCatalogue, readBudget },
    gateway: {
      async searchConfluence() { return { siteId: site, results: hits, hasMore: false }; },
      async readPage(id) {
        reads.push(id);
        if (denied.has(id)) throw new Error('Permission denied');
        const page = pages.find(page => page.id === id);
        if (!page) throw new Error('Page not found');
        return page;
      },
      readCatalogueAdf,
    },
  });
  return { ...result, reads };
}

test('independent catalogue relations resolve both guides with one shared read budget', async () => {
  const input = fixture();
  const { first, second } = input;
  for (const hits of [[second.catalogue, first.catalogue], [first.catalogue, first.guide, second.catalogue, second.guide]]) {
    const { report, reads } = await investigate(input, { hits });
    const links = new Map(report.documents.filter(doc => doc.via).map(doc => [doc.pageId, doc.via.pageId]));
    assert.deepEqual(links, new Map([['42', '53'], ['43', '54']]));
    assert.equal(new Set(reads).size, 4);
    assert.equal(reads.length, 4);
    assert.equal(report.coverage.partial, false);
  }
  const limited = await investigate(input, { readBudget: 3 });
  assert.deepEqual(limited.reads, ['53', '54', '42']);
  assert.equal(limited.report.documents.some(doc => doc.pageId === '42' && doc.via?.pageId === '53'), true);
  assert.equal(limited.report.documents.some(doc => doc.pageId === '43'), false);
  assert.equal(limited.report.coverage.partial, true);
  assert.equal(limited.report.coverage.catalogueIncomplete, true);

  const distractors = Array.from({ length: 8 }, (_, index) => ({ ...first.guide,
    id: String(60 + index), title: 'Unrelated result ' + index }));
  const crowded = await investigate(input, { hits: [first.catalogue, second.catalogue, ...distractors] });
  assert.equal(crowded.reads.length, 10);
  assert.equal(crowded.report.documents.filter(doc => doc.via).length, 2);
  assert.equal(crowded.report.coverage.readBudgetTruncated, true);
});

test('natively represented links each use one representation read within the shared budget', async () => {
  const input = fixture();
  const { first, second } = input;
  for (const { guide, catalogue } of [first, second]) {
    guide.spaceId = catalogue.spaceId = '19';
    catalogue.body.storage.value = catalogue.body.storage.value
      .replace('<p>For ', '<p local-id="relation">For ')
      .replace('<a href="/wiki/pages/' + guide.id + '">' + guide.title + '</a>',
        '<ac:link><ri:page ri:content-title="' + guide.title + '" /><ac:link-body>' + guide.title + '</ac:link-body></ac:link>');
  }
  const extraReads = [];
  async function readCatalogueAdf(page) {
    extraReads.push(page.id);
    const guide = page.id === first.catalogue.id ? first.guide : second.guide;
    const scope = page.id === first.catalogue.id ? 'Rouen crate handoff' : 'Rennes parcel handoff';
    return { ...page, body: { ...page.body, atlas_doc_format: { value: JSON.stringify({
      type: 'doc', version: 1, content: [{ type: 'paragraph', attrs: { localId: 'relation' }, content: [
        { type: 'text', text: 'For the ' + scope + ', use ' },
        { type: 'text', text: guide.title, marks: [{ type: 'link', attrs: { href: site + '/wiki/pages/' + guide.id } }] },
        { type: 'text', text: '.' },
      ] }],
    }) } } };
  }
  const received = await investigate(input, { readBudget: 6, readCatalogueAdf });
  assert.deepEqual(received.reads, ['53', '54', '42', '43']);
  assert.deepEqual(extraReads, ['53', '54']);
  assert.equal(received.report.documents.filter(doc => doc.via).length, 2);
  extraReads.length = 0;
  const limited = await investigate(input, { readBudget: 5, readCatalogueAdf });
  assert.equal(limited.reads.length + extraReads.length, 5);
  assert.equal(limited.report.documents.filter(doc => doc.via).length, 1);
  assert.equal(limited.report.coverage.partial, true);
});

test('competing destinations block their operation and an unavailable target leaves no identity', async () => {
  const input = fixture();
  const { first, second } = input;
  const conflict = {
    ...first.catalogue, id: '55', title: 'Alternative crate catalogue',
    body: { storage: { value: first.catalogue.body.storage.value.replace('/wiki/pages/42', '/wiki/pages/44') } },
  };
  const ambiguous = await investigate(input, { hits: [conflict, second.catalogue, first.catalogue] });
  assert.equal(ambiguous.reads.includes('42') || ambiguous.reads.includes('44'), false);
  assert.equal(ambiguous.report.coverage.catalogueAmbiguous, true);
  assert.equal(ambiguous.report.documents.find(doc => doc.pageId === '43')?.via?.pageId, '54');

  const denied = await investigate(input, { denied: new Set(['43']) });
  const absent = await investigate(input, { pages: [first.catalogue, second.catalogue, first.guide] });
  assert.deepEqual(denied.report, absent.report);
  assert.doesNotMatch(JSON.stringify(denied.report), /Parcel receipt operating guide|\/pages\/43/u);
  assert.equal(denied.report.documents.filter(doc => doc.via).length, 1);
  assert.equal(denied.report.coverage.partial, true);
});

test('scope proof and approval are specific to each guide and survive independent publication', async () => {
  const input = fixture();
  const { first, second, issue } = input;
  const { report } = await investigate(input);
  const guides = new Map([first.guide, second.guide].map(page => [page.id, page]));
  const catalogues = new Map([first.catalogue, second.catalogue].map(page => [page.id, page]));
  const records = new Map();
  const engine = createReview({
    async readSources(issueKey, pageId) {
      const page = guides.get(pageId);
      return { source: { issueKey, pageId, jiraUpdated: issue.fields.updated, pageVersion: page.version.number }, issue, page };
    },
    async readCatalogue(id) { return catalogues.get(id); },
    storage: {
      async get(key) { return records.get(key); },
      async putNew(key, record) {
        assert.ok(!records.has(key));
        records.set(key, record);
      },
      async putNewResolution(key, record) {
        assert.ok(!records.has(key));
        records.set(key, record);
      },
    },
  });
  const cases = [];
  for (const item of [first, second]) {
    const doc = report.documents.find(doc => doc.pageId === item.guide.id);
    const current = { issueKey: issue.key, pageId: item.guide.id, pageVersion: 1,
      jiraUpdated: issue.fields.updated, catalogue: catalogueSnapshot(doc.via) };
    const source = { ...current, reviewSelection: engine.issueSelection(project, 'account-a', current) };
    const config = engine.configForPanel(project, 'account-a', source);
    const preview = await engine.suggest(config, 'account-a', source, async () => item.change);
    assert.equal(preview.draft?.after, item.change.after);
    cases.push({ item, source, config, preview });
  }
  assert.equal(records.size, 0);
  const [a, b] = cases;
  const wrongScope = await engine.suggest(b.config, 'account-a', b.source, async () => a.item.change);
  assert.ok(wrongScope.question);
  await assert.rejects(engine.save(b.config, 'account-a', b.source, a.preview.confirmation, a.preview.draft), /source is stale/u);
  await engine.save(a.config, 'account-a', a.source, a.preview.confirmation, a.preview.draft);
  assert.equal(await engine.load(b.config, 'account-a', b.source), null);
  await engine.save(b.config, 'account-a', b.source, b.preview.confirmation, b.preview.draft);
  assert.equal(await engine.load(b.config, 'account-b', b.source), null);
  const guide = a.item.guide;
  guides.set(guide.id, { ...guide, version: { number: 2 }, body: { storage: {
    value: guide.body.storage.value.replace(a.item.change.before, a.item.change.after),
  } } });
  const publication = await engine.recheck(a.config, 'account-a', a.source);
  assert.equal(publication.status, 'ready_for_human_confirmation');
  assert.equal((await engine.recheck(b.config, 'account-a', b.source)).status, 'awaiting_publication');
  assert.equal((await engine.confirmPublication(a.config, 'account-a', a.source, publication.verificationToken)).status,
    'resolved_verified');
  const published = { ...a.source, pageVersion: 2 };
  assert.equal((await engine.loadPublicationConfirmation(a.config, 'account-a', published)).status, 'resolved_verified');
  first.catalogue.body.storage.value = first.catalogue.body.storage.value.replace('For the Rouen crate handoff, use',
    '<span style="text-decoration:line-through">For the Rouen crate handoff, use</span>');
  assert.equal(await engine.loadPublicationConfirmation(a.config, 'account-a', published), null);
  assert.equal((await engine.recheck(a.config, 'account-a', a.source)).status, 'confirmation_stale');
});

test('duplicate scoped changes and unlabelled links cannot establish independent provenance', async () => {
  const input = fixture();
  input.first.catalogue.body.storage.value = input.first.catalogue.body.storage.value.replace('For the Rouen crate handoff, use', 'Use');
  const generic = await investigate(input);
  assert.equal(generic.report.documents.some(doc => doc.pageId === '42'), false);
  assert.equal(generic.report.documents.find(doc => doc.pageId === '43')?.via?.pageId, '54');
  assert.equal(generic.report.coverage.partial, true);
  input.issue.fields.description += '\n' + input.first.change.jiraQuote.replace('Copper', 'Green');
  const conflict = await investigate(input);
  assert.equal(conflict.report.documents.some(doc => doc.via), false);
  assert.equal(conflict.report.coverage.catalogueAmbiguous, true);
});

test('scope mentions outside a visible affirmative relation do not authorize a hop', async () => {
  const input = fixture();
  const { first } = input;
  const link = '<a href="/wiki/pages/42">' + first.guide.title + '</a>';
  const header = '<p>Service: ' + service + '</p><h2>Downstream consumers</h2>';
  for (const text of [
    'Use ' + link + ' for every operation except the Rouen crate handoff.',
    'Rouen crate handoff is covered separately. Use ' + link + ' for another flow.',
    '<span style="text-decoration: line-through">For the Rouen crate handoff, use </span>' + link + '.',
    'For the Rouen crate handoff, use ' + link + ' when the secondary system is unavailable.',
  ]) {
    first.catalogue.body.storage.value = header + '<p>' + text + '</p>';
    const result = await investigate(input);
    assert.equal(result.reads.includes('42'), false, text);
    assert.equal(result.report.documents.find(doc => doc.pageId === '43')?.via?.pageId, '54');
    assert.equal(result.report.coverage.partial, true);
  }
  first.catalogue.body.storage.value = '<p style="text-decoration:line-through">Service: ' + service +
    '</p><h2>Downstream consumers</h2><p>For the Rouen crate handoff, use ' + link + '.</p>';
  assert.equal((await investigate(input)).reads.includes('42'), false);
});

test('Handoff declarations separated by hard breaks read as separate lines', () => {
  const lines = ['Service: pick-pack', 'Environment: production', 'Deployment status: Deployed to production',
    'For the Lille returns handoff, record the return in the Ash ledger instead of the Birch ledger.'];
  const asParagraphs = { type: 'doc', version: 1, content: lines.map(text => ({ type: 'paragraph', content: [{ type: 'text', text }] })) };
  const asBreaks = { type: 'doc', version: 1, content: [{ type: 'paragraph',
    content: lines.flatMap((text, i) => i ? [{ type: 'hardBreak' }, { type: 'text', text }] : [{ type: 'text', text }]) }] };
  assert.deepEqual(explicitOperationalDeclarations(asBreaks), explicitOperationalDeclarations(asParagraphs));
  assert.equal(explicitOperationalDeclarations(asBreaks).length, 1);
});
