import test from 'node:test';
import assert from 'node:assert/strict';
import { wordDiff } from '../static/app/src/word-diff.mjs';

const join = runs => runs.map(run => run.text).join('');
const changed = runs => runs.filter(run => run.changed).map(run => run.text);

test('A changed path segment is marked on its own', () => {
  const before = 'Send label lookups to /orders/v1/lookup.';
  const after = 'Send label lookups to /orders/v2/lookup.';
  const diff = wordDiff(before, after);
  assert.equal(join(diff.before), before);
  assert.equal(join(diff.after), after);
  assert.deepEqual(changed(diff.before), ['v1']);
  assert.deepEqual(changed(diff.after), ['v2']);
});

test('Inserted and removed words keep both sides intact', () => {
  const before = 'Compare the batch totals at 21:10 UTC.';
  const after = 'Compare the batch totals after Export Validated.';
  const diff = wordDiff(before, after);
  assert.equal(join(diff.before), before);
  assert.equal(join(diff.after), after);
  assert.deepEqual(changed(diff.before), ['at 21:10 UTC']);
  assert.deepEqual(changed(diff.after), ['after Export Validated']);
});

test('Identical, empty and very long texts are handled', () => {
  assert.deepEqual(changed(wordDiff('Same text.', 'Same text.').after), []);
  assert.deepEqual(wordDiff('', 'New step.').after, [{ text: 'New step.', changed: true }]);
  const long = 'word '.repeat(500);
  const diff = wordDiff(long, long + 'more');
  assert.equal(join(diff.after), long + 'more');
});
