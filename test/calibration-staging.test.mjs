import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { planStagingImport, verifyStagingCorpus } from '../scripts/calibration-staging.mjs';

const corpus = JSON.parse(readFileSync(new URL('../fixtures/lot-a/corpus.json', import.meta.url), 'utf8'));
const target = {
  site: 'https://staging-fixture.atlassian.net',
  projectKey: 'DSSTG',
  issueTypeId: '10001',
  spaceKey: 'DSSTG',
  spaceId: '6001',
};
const updated = '2026-11-24T10:00:00.000+0000';
const restricted = 'clearing-private-guide';

function fixture() {
  const first = planStagingImport(corpus, target);
  const mapping = first.mapping;
  const tickets = new Map();
  const pages = new Map();
  for (const { logicalId, body } of first.tickets) {
    const key = target.projectKey + '-' + (tickets.size + 1);
    mapping.tickets[logicalId] = key;
    tickets.set(key, { key, fields: { ...body.fields, updated, status: { id: '10' }, components: [] } });
  }
  function publish({ logicalId, body }) {
    const id = String(6101 + pages.size);
    mapping.pages[logicalId] = id;
    pages.set(id, { ...body, id, version: { number: 1 }, body: { storage: { value: body.body.value } } });
  }
  first.pages.forEach(publish);
  planStagingImport(corpus, mapping).pages.forEach(publish);

  const result = data => ({ status: 200, data });
  function get(profile, route) {
    const request = new URL(route, target.site);
    if (request.pathname === '/rest/api/3/myself') return result({ accountId: 'operator-fixture-' + profile, active: true });
    if (request.pathname === '/wiki/api/v2/spaces/' + target.spaceId) {
      return result({ id: target.spaceId, key: target.spaceKey, status: 'current' });
    }
    const key = request.pathname.split('/').at(-1);
    if (request.pathname.startsWith('/rest/api/3/issue/')) return result(tickets.get(key));
    if (request.pathname.startsWith('/wiki/api/v2/pages/')) {
      return profile === 'B' && key === mapping.pages[restricted] ? { status: 404 } : result(pages.get(key));
    }
    assert.equal(request.pathname, '/wiki/rest/api/search');
    const cql = request.searchParams.get('cql');
    const [id, term] = [cql.match(/id = (\d+)$/)[1], cql.match(/text ~ "([^"]+)"/)[1]];
    assert.ok(pages.get(id).body.storage.value.includes(term));
    const visible = profile !== 'B' || id !== mapping.pages[restricted];
    return result({
      _links: { base: target.site + '/wiki' }, results: visible ? [{ content: { id } }] : [],
    });
  }
  return { mapping, get, tickets, pages };
}

test('The import plan can resume from recorded IDs and creates Agate only after its linked guide is mapped', () => {
  const initial = planStagingImport(corpus, target);
  assert.equal(initial.tickets.length, 12);
  assert.equal(initial.pages.length, 39);
  assert.deepEqual(initial.waitingForLinks, ['agate-catalogue']);
  const payload = initial.tickets[0];
  assert.equal(payload.method, 'POST');
  assert.equal(payload.body.fields.project.key, target.projectKey);
  assert.equal(payload.body.fields.description.type, 'doc');
  assert.deepEqual(initial.access.find(rule => rule.page === restricted).readProfiles, ['A']);

  const next = planStagingImport(corpus, {
    ...initial.mapping, tickets: { 'endpoint-retired': 'DSSTG-15' }, pages: { 'agate-dependent-guide': '2222' },
  });
  assert.equal(next.tickets.length, 11);
  assert.equal(next.pages.length, 39);
  assert.deepEqual(next.waitingForLinks, []);
  const catalogue = next.pages.find(page => page.logicalId === 'agate-catalogue');
  assert.equal(catalogue.body.spaceId, target.spaceId);
  assert.match(catalogue.body.body.value, /<a href="\/wiki\/pages\/2222">Rapprochement de fin de journée<\/a>/);
  assert.doesNotMatch(JSON.stringify(next), /publishedVariants|batch-eu-partial|annotations|reviewStatus/);
  const finished = planStagingImport(corpus, fixture().mapping);
  assert.deepEqual([finished.tickets, finished.pages, finished.waitingForLinks], [[], [], []]);
});

test('The staging mapping excludes the historical corpus, duplicate IDs and out-of-project keys', () => {
  for (const changes of [
    { projectKey: 'DSBENCH' },
    { spaceKey: 'DSBMK' },
    { site: 'https://fixture.example.org' },
    { corpusRevision: 'other' },
    { sourceSha256: 'other' },
    { tickets: { 'endpoint-retired': 'OTHER-1' } },
    { pages: { unknown: '5001' } },
    { pages: { 'agate-catalogue': '5001', 'agate-dependent-guide': '5001' } },
  ]) {
    assert.throws(() => planStagingImport(corpus, { ...target, ...changes }));
  }
});

test('Two accounts can certify the same sources with separate page counts and repeatable hashes', async () => {
  const { mapping, get, pages } = fixture();
  const catalogue = pages.get(mapping.pages['agate-catalogue']);
  const original = catalogue.body.storage.value;
  const receipt = await verifyStagingCorpus(corpus, mapping, get);
  assert.equal(receipt.sourceSha256, mapping.sourceSha256);
  assert.equal(Object.keys(receipt.profiles.A.tickets).length, 12);
  assert.equal(Object.keys(receipt.profiles.B.tickets).length, 12);
  assert.equal(Object.keys(receipt.profiles.A.pages).length, 40);
  assert.equal(Object.keys(receipt.profiles.B.pages).length, 39);
  assert.equal(receipt.profiles.B.deniedPages, 1);
  assert.equal(receipt.profiles.A.cqlWitnesses, 4);
  assert.equal(receipt.profiles.B.cqlWitnesses, 4);
  assert.notEqual(receipt.profiles.A.operator, receipt.profiles.B.operator);
  assert.ok(!JSON.stringify(receipt.profiles.B).includes(restricted));
  assert.ok(!JSON.stringify(receipt).includes('operator-fixture'));
  catalogue.body.storage.value = original.replace('/wiki/pages/', target.site + '/wiki/pages/')
    .replace('<h2>', '\n<h2 local-id="editor-fixture">');
  const again = await verifyStagingCorpus(corpus, mapping, get);
  assert.equal(again.snapshotSha256, receipt.snapshotSha256);
});

test('Preflight stops on incomplete mapping or two credentials identifying the same account', async () => {
  const { mapping, get } = fixture();
  await assert.rejects(verifyStagingCorpus(corpus, { ...mapping, pages: {} }, () => assert.fail('called API before validating mapping')),
    /Missing, invalid or duplicate ID/);
  await assert.rejects(verifyStagingCorpus(corpus, mapping, (_, path) => get('A', path)),
    /must be distinct/);
});

test('Confluence table and list wrappers preserve the receipt but changing an operational cell does not', async () => {
  const { mapping, get, pages } = fixture();
  const table = pages.get(mapping.pages['billing-clock-guide']).body.storage;
  const list = pages.get(mapping.pages['order-restart-guide']).body.storage;
  const before = await verifyStagingCorpus(corpus, mapping, get);
  table.value = table.value.replace('<tbody><tr>', '<thead><tr data-local-id="row-id">')
    .replace('</tr><tr>', '</tr></thead><tbody><tr>')
    .replace(/<(td|th)>([^<]+)<\/\1>/g, '<$1><p data-local-id="cell-id">$2</p></$1>');
  list.value = list.value.replace(/<li>([^<]+)<\/li>/g, '<li><p>$1</p></li>');
  assert.equal((await verifyStagingCorpus(corpus, mapping, get)).snapshotSha256, before.snapshotSha256);
  table.value = table.value.replace('Paris production', 'Singapore production');
  await assert.rejects(verifyStagingCorpus(corpus, mapping, get), /Confluence content differs for billing-clock-guide/);
});

test('Preflight refuses readable restricted pages, uncertain access failures and missing CQL witnesses', async () => {
  const { mapping, get, pages } = fixture();
  const privateId = mapping.pages[restricted];
  const privatePage = '/wiki/api/v2/pages/' + privateId + '?body-format=storage';
  const privateReads = [
    { status: 200, data: pages.get(privateId) }, { status: 429 }, { status: 401 },
  ];
  for (const response of privateReads) {
    await assert.rejects(verifyStagingCorpus(corpus, mapping, (profile, path) =>
      profile === 'B' && path === privatePage ? response : get(profile, path)),
    /expected a Confluence access refusal/);
  }
  for (const profile of ['A', 'B']) {
    await assert.rejects(verifyStagingCorpus(corpus, mapping, (actor, path) => {
      if (actor !== profile || !path.startsWith('/wiki/rest/api/search')) return get(actor, path);
      const cql = new URL(path, target.site).searchParams.get('cql');
      if (!cql.endsWith('id = ' + privateId)) return get(actor, path);
      return { status: 200, data: { _links: { base: target.site },
        results: profile === 'A' ? [] : [{ content: { id: privateId } }] } };
    }), /CQL witness does not match/);
  }
});

test('Preflight refuses a modified runbook or catalogue link and a version change between accounts', async () => {
  const { mapping, get, pages } = fixture();
  const catalogue = pages.get(mapping.pages['agate-catalogue']);
  const original = catalogue.body.storage.value;
  catalogue.body.storage.value = original.replace('href="/wiki/pages/' + mapping.pages['agate-dependent-guide'],
    'href="/wiki/pages/' + mapping.pages['dispatch-runbook']);
  await assert.rejects(verifyStagingCorpus(corpus, mapping, get), /catalogue link cannot be followed/);
  catalogue.body.storage.value = original;

  const guideId = mapping.pages['settlement-eu-guide'];
  const guide = pages.get(guideId);
  const originalGuide = guide.body.storage.value;
  guide.body.storage.value = originalGuide.replace('02:15 UTC', '04:00 UTC');
  await assert.rejects(verifyStagingCorpus(corpus, mapping, get), /Confluence content differs for settlement-eu-guide/);
  guide.body.storage.value = originalGuide;
  await assert.rejects(verifyStagingCorpus(corpus, mapping, (profile, path) =>
    profile === 'B' && path === '/wiki/api/v2/pages/' + guideId + '?body-format=storage'
      ? { status: 200, data: { ...guide, version: { number: 2 } } }
      : get(profile, path)),
  /versions changed between the two profiles/);
});
