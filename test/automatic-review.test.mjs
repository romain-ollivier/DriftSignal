import test from 'node:test';
import assert from 'node:assert/strict';
import { automaticReviews } from '../src/investigation/automatic-review.mjs';

const doc = (pageId, passage) => ({ pageId, contentEvidence: { serviceMatch: true, passages: [passage] } });
const catalogue = doc('catalogue', { role: 'unknown', section: ['Services'], matchedBy: 'service' });

test('A normal recovery procedure stays selected beside another matching page', () => {
  const runbook = doc('runbook', { role: 'recovery', section: ['Normal recovery'], matchedBy: 'service' });
  assert.deepEqual(automaticReviews({}, [runbook, catalogue]).map(item => item.pageId), ['runbook']);
});

test('A fallback recovery section is not selected automatically', () => {
  const fallback = doc('fallback', { role: 'recovery', section: ['Emergency recovery'], matchedBy: 'service' });
  assert.deepEqual(automaticReviews({}, [fallback, catalogue]), []);
});

test('A normal recovery passage found only through page context is not selected', () => {
  const runbook = doc('runbook', { role: 'recovery', section: ['Normal recovery'], matchedBy: 'page_context' });
  assert.deepEqual(automaticReviews({}, [runbook, catalogue]), []);
});
