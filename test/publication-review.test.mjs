import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readPublishedBlocks } from '../src/evidence/published-page.mjs';
import { preparePublicationReview, reviewPublishedReplacement } from '../src/evidence/publication-review.mjs';

const createPublicationBaseline = (...args) => preparePublicationReview(...args)?.baseline ?? null;

const corpus = JSON.parse(readFileSync(new URL('./fixtures/lot-a-corpus.json', import.meta.url)));
const page = id => corpus.pages.find(item => item.id === id).body;
const ticket = id => corpus.tickets.find(item => item.id === id).description.join('\n');
const published = id => corpus.publishedVariants.find(item => item.id === id).body;
const batch = {
  before: 'Reconcile at 02:15 UTC.',
  after: 'For production Europe, reconcile after the Settlement Closed signal.',
};
const exception = 'Retain the 02:15 UTC check.';

function batchBaseline() {
  const baseline = createPublicationBaseline(page('settlement-eu-guide'), batch, ticket('batch-eu'));
  assert.ok(baseline);
  return baseline;
}

test('Storage markup preserves visible sentences, section hierarchy and table and list positions', () => {
  const { blocks, gaps } = readPublishedBlocks(
    '<h1>Europe</h1><h2>Daily checklist</h2><table><tr><td><p>Reconcile at <b>02:15</b>&nbsp;UTC.</p></td></tr></table>' +
    '<ol><li><p>Compare the totals.</p><p>Record the batch ID.</p></li></ol>',
  );
  assert.deepEqual(gaps, []);
  assert.deepEqual(blocks.slice(2).map(({ kind, section, text }) => ({ kind, section, text })), [
    { kind: 'table_cell', section: ['Europe', 'Daily checklist'], text: batch.before },
    { kind: 'list_item', section: ['Europe', 'Daily checklist'], text: 'Compare the totals.' },
    { kind: 'list_item', section: ['Europe', 'Daily checklist'], text: 'Record the batch ID.' },
  ]);
  assert.match(blocks[2].path, /table\[\d+\]\/tbody\[\d+\]\/tr\[\d+\]\/td\[\d+\]/);
  assert.notEqual(blocks[3].path, blocks[4].path);
});

test('Batch publication catches a moved or reworded clock and finds a complete correction with recovery intact', () => {
  const baseline = batchBaseline();
  assert.equal(baseline.exceptions.length, 1);
  const partial = published('batch-eu-partial');
  const complete = published('batch-eu-complete');
  const reworded = 'Perform production reconciliation at 2 h 15 UTC.';
  for (const [body, expected] of [
    [partial, batch.before],
    [partial.replace('<td>' + batch.before + '</td>', '<td>' + reworded + '</td>'), reworded],
    [complete.replace('<h2>Manual recovery</h2>', '<ul><li>' + reworded + '</li></ul><h2>Manual recovery</h2>'), reworded],
  ]) {
    const result = reviewPublishedReplacement(body, batch, baseline);
    assert.equal(result.status, 'still_active');
    assert.equal(result.activeInstructions, 1);
    assert.equal(result.missingExceptions, 0);
    assert.deepEqual(result.findings[0].section, ['Daily checklist']);
    assert.equal(result.findings[0].quote, expected);
  }
  const ready = reviewPublishedReplacement(complete, batch, baseline);
  assert.equal(ready.status, 'ready_for_human_confirmation');
  assert.equal(ready.activeInstructions, 0);
  assert.equal(ready.missingExceptions, 0);
  assert.equal(ready.replacement.quote, batch.after);
  assert.equal(ready.preservedExceptions[0].quote, exception);
});

test('A changed exception, wrong target section or newly timed instruction needs review', () => {
  const baseline = batchBaseline();
  const complete = published('batch-eu-complete');
  const checks = [
    [complete.replace(exception, 'Use a manual recovery check when needed.'), 'exception_unverified'],
    [complete.replace('Normal operations', 'Historical instructions'), 'replacement_unverified'],
    [complete.replace('Record the ID of the completed settlement batch.', 'Reconcile at 03:00 UTC.'), 'unreviewed_value'],
    [complete.replace('Record the ID of the completed settlement batch.', 'Previously, we reconciled at 02:15 UTC.'), 'unresolved_legacy_reference'],
  ];
  for (const [body, reason] of checks) {
    const result = reviewPublishedReplacement(body, batch, baseline);
    assert.equal(result.status, 'insufficient_evidence');
    assert.ok(result.reasons.includes(reason), reason);
  }
});

test('Linked and included content limits coverage and stays out of reported excerpts', () => {
  const baseline = batchBaseline();
  const body = published('batch-eu-complete') +
    '<ac:structured-macro ac:name="include"><ac:parameter><ri:page ri:content-title="Private handbook" /></ac:parameter></ac:structured-macro>' +
    '<p>See <a href="/wiki/pages/441235">Private appendix</a>.</p>' +
    '<h2>https://example.atlassian.net/wiki/pages/441236</h2><p>Reconcile at 02:15 UTC.</p>';
  const result = reviewPublishedReplacement(body, batch, baseline);
  assert.equal(result.status, 'still_active');
  assert.ok(result.reasons.includes('embedded_content'));
  assert.ok(result.reasons.includes('linked_content'));
  assert.doesNotMatch(JSON.stringify(result), /Private handbook|Private appendix|441235|441236/);
  assert.equal(reviewPublishedReplacement(body.replace('<p>Reconcile at 02:15 UTC.</p>', ''), batch, baseline).status,
    'insufficient_evidence');
  assert.deepEqual(readPublishedBlocks('a'.repeat(256 * 1024 + 1)).gaps, ['body_too_large']);
});

test('Endpoint replacement requires the original reversal clause and rejects a surviving active route', () => {
  const original = page('dispatch-runbook');
  const draft = { before: 'Send dispatch label requests to /dispatch/v1/labels.',
    after: 'Send dispatch label requests to /dispatch/v2/labels.' };
  const baseline = createPublicationBaseline(original, draft, ticket('endpoint-retired'));
  assert.ok(baseline);
  const revised = original.replace(draft.before, draft.after);
  assert.equal(reviewPublishedReplacement(revised, draft, baseline).status, 'ready_for_human_confirmation');
  const extraActive = revised.replace('<h2>Reversal drill</h2>',
    '<h2>Operational checks</h2><ul><li>Send requests to /dispatch/v1/labels.</li></ul><h2>Reversal drill</h2>');
  const result = reviewPublishedReplacement(extraActive, draft, baseline);
  assert.equal(result.status, 'still_active');
  assert.equal(result.findings[0].section[0], 'Operational checks');
  const removed = revised.replace('Use /dispatch/v1/labels only in the isolated reversal drill.', '');
  assert.equal(reviewPublishedReplacement(removed, draft, baseline).missingExceptions, 1);
});

test('Ambiguous targets and unsupported or unclear exceptions cannot form a verification baseline', () => {
  const original = page('settlement-eu-guide');
  const duplicate = original.replace('<h2>Manual recovery</h2>', '<p>' + batch.before + '</p><h2>Manual recovery</h2>');
  assert.equal(createPublicationBaseline(duplicate, batch, ticket('batch-eu')), null);
  assert.equal(createPublicationBaseline(original, batch, 'The recovery clock is pending confirmation.'), null);
  assert.equal(createPublicationBaseline(original,
    { before: batch.before, after: 'Reconcile at 2:15 UTC.' }, ticket('batch-eu')), null);
  assert.equal(createPublicationBaseline(original,
    { before: batch.before, after: 'Reconcile at 04:30 UTC.' }, ticket('batch-eu')), null);
  assert.equal(createPublicationBaseline(page('dispatch-runbook'), {
    before: 'Send dispatch label requests to /dispatch/v1/labels.',
    after: 'Send dispatch label requests to /dispatch/v7/labels.',
  }, ticket('endpoint-retired')), null);
});
