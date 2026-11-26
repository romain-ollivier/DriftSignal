import test from 'node:test';
import assert from 'node:assert/strict';
import { catalogueReceiptConfig, catalogueSearchSummary } from '../src/a01/catalogue-receipt.mjs';
import { profileJiraChange } from '../src/discovery/change-profiler.mjs';
import { planDiscoveryQueries } from '../src/discovery/query-planner.mjs';
import { runInvestigation } from '../src/investigation/run-investigation.mjs';

const siteId = 'https://fixture.atlassian.net';
const issue = { key: 'DSSTG-99', fields: { description:
  'Service: pine-exports\nEnvironment: production\nThe team verifies the inventory receipts.' } };
const profile = profileJiraChange(issue);
const setup = { environmentType: 'STAGING', cloudId: 'fixture-cloud', issueKey: issue.key, issue, profile, env: {
  DRIFTSIGNAL_CATALOGUE_RECEIPT_CLOUD_ID: 'fixture-cloud',
  DRIFTSIGNAL_CATALOGUE_RECEIPT_ISSUE: issue.key,
  DRIFTSIGNAL_CATALOGUE_RECEIPT_CHECK: 'Verify the inventory receipts.',
} };

test('the catalogue receipt requires the configured staging cloud and canonical issue', () => {
  assert.ok(catalogueReceiptConfig(setup));
  for (const mismatch of [{ environmentType: 'PRODUCTION' }, { environmentType: 'DEVELOPMENT' },
    { cloudId: 'different-cloud' }, { issueKey: 'DSSTG-98' }, { issue: { key: 'DSSTG-98' } },
    { scoped: true }, { env: {} }]) {
    assert.equal(catalogueReceiptConfig({ ...setup, ...mismatch }), null);
  }
});

async function replay(access, enabled = true) {
  const receipt = enabled ? catalogueReceiptConfig(setup) : null;
  const plan = planDiscoveryQueries(profile, { maxDirectLinks: 0 });
  const calls = [];
  const ordinary = Array.from({ length: 10 }, (_, n) => ({ id: String(7000 + n), title: 'Ops reference ' + n }));
  const quotes = 'The inventory receipts are verified per shipment.';
  const guide = { id: '7999', title: 'Confidential Pine Handbook' };
  const gateway = {
    async searchConfluence() { return { siteId, results: access === 'empty' ? [] : ordinary }; },
    async readPage(id, origin) {
      assert.equal(origin, siteId);
      calls.push(id);
      if (id === guide.id && access !== 'A') throw new Error(access === 'denied' ? '403 private' : '404 missing');
      const body = id === guide.id ? '<h2>Receipt check</h2><p>' + quotes + '</p>'
        : '<p>Service: pine-exports</p>' + (id === '7002' ?
          '<p>Consult <a href="/wiki/pages/7999">Confidential Pine Handbook</a> to verify the inventory receipts.</p>' : '');
      return { ...(id === guide.id ? guide : ordinary.find(page => page.id === id)),
        status: 'current', version: { number: 7 }, body: { storage: { value: body } } };
    },
  };
  const { report, retrieval } = await runInvestigation({ issue, profile, plan, gateway, receipt,
    options: { readBudget: 10, ...(receipt && { findRelatedPages: receipt.findRelatedPages }) } });
  return { report, calls, quotes, retrieval, plan, receipt };
}

test('the receipt displays the verified tenth read at rank one and gives B the same full result for 403 and 404', async () => {
  const { report, calls, quotes } = await replay('A');
  assert.equal(calls.length, 10);
  assert.equal(calls[9], '7999');
  const [lead] = report.documents;
  assert.equal(lead.pageId, '7999');
  assert.deepEqual(lead.receiptCitation, { quote: quotes, section: ['Receipt check'], readSlot: 10 });
  assert.equal(lead.contentEvidence.pageVersion, 7);
  assert.equal(lead.via.pageId, '7002');

  const denied = await replay('denied');
  const absent = await replay('absent');
  assert.deepEqual(denied.report, absent.report);
  assert.deepEqual(denied.calls, calls);
  assert.deepEqual(denied.report.catalogueReceipt, { attempts: 10, failedReads: 1, lastAttemptFailed: true });
  assert.doesNotMatch(JSON.stringify(denied.report), /7999|Confidential Pine Handbook|per shipment|403|404/);

  const control = await replay('A', false);
  assert.equal(control.report.catalogueReceipt, undefined);
  assert.equal(control.calls[9], '7009');
  assert.deepEqual(control.report.documents.map(doc => doc.pageId), control.calls);
});

test('the diagnostic separates received and retained candidates and identifies a complete empty search', async () => {
  const cql = 'type=page AND text ~ "pine-exports"';
  const run = await replay('A');
  const trace = [{ cql, limit: 20, httpStatus: 200, received: 10 }];
  const summary = catalogueSearchSummary({ ...run, trace });
  assert.deepEqual(summary, {
    receiptEnabled: true, planStatus: 'READY', plannedQueries: 1, searches: trace, normalizedHits: 10,
    ordinaryCandidates: 10, ordinaryRetained: 9, totalRetained: 10, readAttempts: 10, failedReads: 0,
  });
  assert.doesNotMatch(JSON.stringify(summary), /7002|7999|Confidential Pine Handbook/);

  const empty = await replay('empty');
  const emptyTrace = [{ cql, limit: 20, httpStatus: 200, received: 0 }];
  assert.equal(empty.report.status, 'COMPLETE_WITHIN_BUDGET');
  assert.deepEqual(catalogueSearchSummary({ ...empty, trace: emptyTrace }), {
    receiptEnabled: true, planStatus: 'READY', plannedQueries: 1, searches: emptyTrace, normalizedHits: 0,
    ordinaryCandidates: 0, ordinaryRetained: 0, totalRetained: 0, readAttempts: 0, failedReads: 0,
  });
});
