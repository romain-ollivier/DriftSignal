import test from 'node:test';
import assert from 'node:assert/strict';
import { profileJiraChange } from '../src/discovery/change-profiler.mjs';
import { createB1Gateway } from '../src/discovery/confluence-gateway.mjs';
import { planDiscoveryQueries } from '../src/discovery/query-planner.mjs';
import { runInvestigation } from '../src/investigation/run-investigation.mjs';

const site = 'https://demo.atlassian.net';
const link = site + '/wiki/spaces/OPS/pages/9012/Guide';
const issue = {
  id: '25000', key: 'OPS-42', self: site + '/rest/api/3/issue/25000',
  fields: { summary: 'Recovery reference', description: link },
};
const readablePage = {
  id: '9012', status: 'current', title: 'Production recovery guide', version: { number: 3 },
  _links: { base: site + '/wiki' }, body: { storage: { value: '<p>Check the queue before restart.</p>' } },
};

async function investigate(ticket, {
  searchResult = { _links: { base: site + '/wiki' }, results: [] }, page = readablePage,
} = {}) {
  const reads = [];
  const searches = [];
  const profile = profileJiraChange(ticket);
  const plan = planDiscoveryQueries(profile);
  const gateway = createB1Gateway({
    issue: ticket,
    async search(cql) {
      searches.push(cql);
      return typeof searchResult === 'function' ? searchResult(cql) : searchResult;
    },
    async readPage(id) {
      reads.push(id);
      if (page instanceof Error) throw page;
      return page;
    },
  });
  const { report } = await runInvestigation({ issue: ticket, profile, plan, gateway, options: { now: () => 0 } });
  return { reads, searches, report };
}

test('Jira-only direct links read a current same-site page without a CQL call', async () => {
  const doc = node => ({ type: 'doc', version: 1, content: [node] });
  const paragraph = node => ({ type: 'paragraph', content: [node] });
  const card = type => ({ type, attrs: { url: link } });
  const descriptions = [
    link,
    doc(paragraph({ type: 'text', text: 'Guide', marks: [{ type: 'link', attrs: { href: link } }] })),
    doc(paragraph(card('inlineCard'))),
    doc(card('blockCard')),
    doc(card('embedCard')),
  ];
  for (const description of descriptions) {
    const { reads, searches, report } = await investigate({ ...issue, fields: { ...issue.fields, description } });
    assert.deepEqual(searches, []);
    assert.deepEqual(reads, ['9012']);
    assert.equal(report.status, 'COMPLETE_WITHIN_BUDGET');
    assert.equal(report.coverage.searchIncomplete, false);
    assert.deepEqual(report.documents.map(({ pageId, url, sourceFamilies, contentEvidence }) =>
      ({ pageId, url, sourceFamilies, version: contentEvidence.pageVersion })), [{
      pageId: '9012', url: site + '/wiki/pages/viewpage.action?pageId=9012', sourceFamilies: ['direct_link'], version: 3,
    }]);
  }
});

test('A link with no verified origin stays unresolved and is absent from the public report', async () => {
  for (const ticket of [
    { ...issue, self: undefined },
    { ...issue, self: site + '/rest/api/3/issue/25001' },
    { ...issue, self: 'https://example.invalid/rest/api/3/issue/25000' },
    { ...issue, fields: { ...issue.fields, description: link.replace('demo.atlassian.net', 'other.atlassian.net') } },
  ]) {
    const { reads, searches, report } = await investigate(ticket);
    assert.deepEqual(searches, []);
    assert.deepEqual(reads, []);
    assert.equal(report.status, 'PARTIAL');
    assert.equal(report.coverage.searchIncomplete, true);
    assert.deepEqual(report.documents, []);
    assert.doesNotMatch(JSON.stringify(report), /9012|other\.atlassian\.net|Production recovery guide/);
  }
});

test('CQL can verify the site when Jira metadata is absent, while conflicting sites stop page reads', async () => {
  const withSearch = { ...issue, fields: { ...issue.fields, description: 'Service: recovery-worker\n' + link } };
  const fallback = await investigate({ ...withSearch, self: undefined });
  assert.equal(fallback.searches.length, 1);
  assert.deepEqual(fallback.reads, ['9012']);
  assert.equal(fallback.report.coverage.searchIncomplete, false);

  for (const page of [readablePage, { ...readablePage, _links: undefined }]) {
    const guarded = await investigate(withSearch, { page, searchResult: {
      _links: { base: 'https://other.atlassian.net/wiki' }, results: [{ id: '7788', title: 'Other tenant content' }],
    } });
    assert.equal(guarded.searches.length, 1);
    assert.deepEqual(guarded.reads, []);
    assert.equal(guarded.report.status, 'PARTIAL');
    assert.equal(guarded.report.coverage.searchIncomplete, true);
    assert.deepEqual(guarded.report.documents, []);
    assert.doesNotMatch(JSON.stringify(guarded.report), /9012|7788|other\.atlassian\.net|Other tenant content/);
  }
  const withThreeQueries = { ...withSearch, fields: { ...withSearch.fields,
    description: 'Old endpoint: /api/v1/orders\nNew endpoint: /api/v2/orders\n' + withSearch.fields.description,
  } };
  const responses = [site, 'https://other.atlassian.net', site].map((origin, index) => ({
    _links: { base: origin + '/wiki' }, results: [{ id: String(7700 + index) }],
  }));
  const afterConflict = await investigate(withThreeQueries, { searchResult: () => responses.shift() });
  assert.equal(afterConflict.searches.length, 3);
  assert.deepEqual(afterConflict.reads, []);
  assert.equal(afterConflict.report.status, 'PARTIAL');
  assert.deepEqual(afterConflict.report.documents, []);
});

test('A direct page requires a permitted read and a matching identity, current state and tenant', async () => {
  for (const page of [
    new Error('Permission denied: Production recovery guide'),
    { ...readablePage, id: '1938' },
    { ...readablePage, status: 'draft' },
    { ...readablePage, _links: { base: 'https://other.atlassian.net/wiki' } },
  ]) {
    const { reads, report } = await investigate(issue, { page });
    assert.deepEqual(reads, ['9012']);
    assert.equal(report.status, 'PARTIAL');
    assert.equal(report.coverage.someReadsFailed, true);
    assert.deepEqual(report.documents, []);
    assert.doesNotMatch(JSON.stringify(report), /9012|1938|Production recovery guide|Check the queue|other\.atlassian\.net/);
  }
});
