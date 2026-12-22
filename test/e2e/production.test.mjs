import test from 'node:test';
import assert from 'node:assert/strict';
import { createTenant } from './tenant.mjs';

// The distribution link installs the production environment with no DriftSignal variables.
test('A production installation reviews, saves and isolates a draft without configuration', async () => {
  const tenant = await createTenant('dispatch', { environmentType: 'PRODUCTION' });
  const { scenario, title, records, usage, models, searches } = tenant;
  assert.equal(Object.keys(process.env).some(name => name.startsWith('DRIFTSIGNAL_') && name !== 'DRIFTSIGNAL_BROWSER'), false);

  for (const actor of [undefined, '   ']) {
    const refused = await tenant.invoke(actor, 'startInvestigation', { issueKey: scenario.key, reviewOnly: true });
    assert.equal(refused.ok, false);
  }
  assert.equal(models.length, 0);
  assert.equal(searches.length, 0);

  const started = await tenant.invoke('A', 'startInvestigation', { issueKey: scenario.key, reviewOnly: true });
  assert.equal(started.ok, true);
  assert.equal(started.data.engine, 'ASSISTED');
  assert.ok(models.includes('propose_discovery'));
  assert.ok(searches.length > 0);
  assert.ok(searches.every(cql => !cql.includes(' AND space = ')));
  const doc = started.data.documents.find(item => item.title === title);
  assert.ok(doc);
  assert.equal(doc.reviewable, true);
  assert.equal(doc.reviewModel, true);
  assert.equal(doc.reviewVerification, true);
  assert.equal(typeof doc.reviewSelection, 'string');

  const viewed = {
    issueKey: scenario.key, jiraUpdated: started.data.jiraUpdated, pageId: doc.pageId,
    pageVersion: doc.contentEvidence.pageVersion, reviewSelection: doc.reviewSelection,
  };
  const suggestion = await tenant.invoke('A', 'suggestReviewDraft', { viewed });
  assert.equal(suggestion.ok, true);
  assert.equal(suggestion.data.draft.before, scenario.before);
  assert.equal(suggestion.data.draft.after, scenario.after);
  // Nothing is recorded before the explicit approval, apart from the installation key.
  assert.equal(records.size, 0);
  assert.ok(tenant.secrets.has('driftsignal:review-seal:v1:secret'));
  assert.ok(!usage.has('driftsignal:review-seal:v1'));

  const saved = await tenant.invoke('A', 'saveReviewDraft', {
    viewed, confirmation: suggestion.data.confirmation, draft: suggestion.data.draft,
  });
  assert.equal(saved.ok, true);
  assert.equal(records.size, 1);
  const loaded = await tenant.invoke('A', 'loadReviewDraft', { viewed });
  assert.deepEqual(loaded.data.draft, suggestion.data.draft);

  // Another user cannot reuse A's sealed selection, and cannot read the guide.
  const reused = await tenant.invoke('B', 'loadReviewDraft', { viewed });
  assert.equal(reused.ok, false);
  const other = await tenant.invoke('B', 'startInvestigation', { issueKey: scenario.key, reviewOnly: true });
  assert.equal(other.ok, true);
  assert.equal(other.data.documents.some(item => item.pageId === doc.pageId), false);
  assert.equal(records.size, 1);

  // Reopening the panel reuses A's model answers without spending the budget.
  assert.deepEqual(models.filter(name => name === 'review_instruction'), ['review_instruction']);
  const counter = [...usage.keys()].find(key => /^driftsignal:model-calls:[^:]+$/u.test(key));
  const spent = usage.get(counter);
  const calls = models.length;
  const reopened = await tenant.invoke('A', 'startInvestigation', { issueKey: scenario.key, reviewOnly: true });
  const again = reopened.data.documents.find(item => item.title === title);
  const resuggested = await tenant.invoke('A', 'suggestReviewDraft', {
    viewed: { ...viewed, jiraUpdated: reopened.data.jiraUpdated, reviewSelection: again.reviewSelection },
  });
  assert.deepEqual(resuggested.data.draft, suggestion.data.draft);
  assert.equal(models.length, calls);
  assert.equal(usage.get(counter), spent);

  // With the budget spent, an uncached suggestion reports the limit and discovery still answers.
  process.env.DRIFTSIGNAL_DAILY_MODEL_CALLS = String(spent);
  for (const key of [...usage.keys()]) if (key.startsWith('driftsignal:model-cache:')) usage.delete(key);
  const limited = await tenant.invoke('A', 'suggestReviewDraft', { viewed });
  assert.equal(limited.ok, true);
  assert.equal(limited.data.unavailable, true);
  assert.equal(limited.data.reason, 'daily_limit');
  const unassisted = await tenant.invoke('A', 'startInvestigation', { issueKey: scenario.key, reviewOnly: true });
  assert.equal(unassisted.ok, true);
  assert.equal(models.length, calls);
  assert.equal(usage.get(counter), spent);
  delete process.env.DRIFTSIGNAL_DAILY_MODEL_CALLS;
});
