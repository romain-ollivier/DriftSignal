import test from 'node:test';
import assert from 'node:assert/strict';
import { coverageNotice } from '../static/app/src/coverage.mjs';

test('Failed searches, failed reads and unfollowed catalogues are reported as gaps', () => {
  assert.equal(coverageNotice({ partial: true }), 'gap');
  assert.equal(coverageNotice({ someReadsFailed: true, readBudgetTruncated: true }), 'gap');
  assert.equal(coverageNotice({ catalogueIncomplete: true }), 'gap');
});

test('The check own search and read limits are not reported as a permission gap', () => {
  assert.equal(coverageNotice({ searchIncomplete: true }), 'limit');
  assert.equal(coverageNotice({ readBudgetTruncated: true }), 'limit');
  assert.equal(coverageNotice({ usableDocuments: 1 }), null);
  assert.equal(coverageNotice(undefined), null);
});
