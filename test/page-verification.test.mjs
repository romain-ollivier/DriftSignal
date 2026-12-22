import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bylineProperties, pageVerificationKey, pageVerificationView, recordPageVerification,
} from '../src/page-verification.mjs';

function memory() {
  const values = new Map();
  return { values, get: async key => values.get(key), set: async (key, value) => { values.set(key, value); } };
}

const published = { issueKey: 'OPS-42', pageId: '52', pageVersion: 3 };
const at = Date.UTC(2026, 11, 14, 10);

test('Only the newest verified version of a page is kept', async () => {
  const storage = memory();
  await recordPageVerification(storage, published, at);
  await recordPageVerification(storage, { ...published, pageVersion: 2 }, at + 1);
  assert.deepEqual(storage.values.get(pageVerificationKey('52')),
    { schemaVersion: 1, issueKey: 'OPS-42', pageVersion: 3, confirmedAt: at });
  await recordPageVerification(storage, { ...published, issueKey: 'not a key' }, at);
  assert.equal(storage.values.size, 1);
});

test('A reader sees the issue key only when they can open the issue', async () => {
  const storage = memory();
  await recordPageVerification(storage, published, at);
  const view = canReadIssue => pageVerificationView({ pageId: '52', storage, currentVersion: async () => 3,
    canReadIssue: async key => { assert.equal(key, 'OPS-42'); return canReadIssue; } });
  assert.deepEqual(bylineProperties(await view(true)),
    { title: 'Verified · OPS-42', tooltip: 'DriftSignal verified this version for OPS-42 on Dec 14, 2026.' });
  const hidden = await view(false);
  assert.equal(hidden.issueKey, undefined);
  assert.deepEqual(bylineProperties(hidden),
    { title: 'Verified', tooltip: 'DriftSignal verified this version on Dec 14, 2026.' });
});

test('A page edited after verification or never verified says so', async () => {
  const storage = memory();
  const empty = await pageVerificationView({ pageId: '52', storage, currentVersion: async () => 1, canReadIssue: async () => true });
  assert.equal(bylineProperties(empty).title, 'DriftSignal');
  await recordPageVerification(storage, published, at);
  const changed = await pageVerificationView({ pageId: '52', storage, currentVersion: async () => 4, canReadIssue: async () => true });
  assert.equal(changed.current, false);
  assert.equal(bylineProperties(changed).title, 'Verified on v3');
  assert.match(bylineProperties(changed).tooltip, /changed since/);
  assert.deepEqual(await pageVerificationView({ pageId: '../52', storage }), { verified: false });
});

test('Verification metadata requires a readable page before any record or Jira lookup', async () => {
  const storage = memory();
  await recordPageVerification(storage, published, at);
  let lookups = 0;
  for (const pageId of ['52', 52, ['52'], {}, false]) {
    for (const version of [null, 0, '3', undefined]) {
      const result = await pageVerificationView({ pageId,
        storage: { get: async key => { lookups++; return storage.get(key); } },
        currentVersion: async () => version,
        canReadIssue: async () => { lookups++; return true; } });
      assert.deepEqual(result, { verified: false });
    }
  }
  assert.equal(lookups, 0);
});

test('A readable page remains verified if Jira access cannot be established', async () => {
  const storage = memory();
  await recordPageVerification(storage, published, at);
  for (const canReadIssue of [async () => { throw new Error('Jira unavailable'); }, async () => 'true']) {
    const view = await pageVerificationView({ pageId: '52', storage, currentVersion: async () => 3, canReadIssue });
    assert.equal(view.verified, true);
    assert.ok(!('issueKey' in view));
    assert.equal(bylineProperties(view).title, 'Verified');
  }
});

test('An impossible version or invalid record cannot produce a verification', async () => {
  const storage = memory();
  const key = pageVerificationKey('52');
  for (const [pageVersion, confirmedAt] of [[4, at], [0, at], [3, -1], [3, 'yesterday']]) {
    storage.values.set(key, { schemaVersion: 1, issueKey: 'OPS-42', pageVersion, confirmedAt });
    const result = await pageVerificationView({ pageId: '52', storage, currentVersion: async () => 3,
      canReadIssue: async () => true });
    assert.deepEqual(result, { verified: false });
  }
});
