import test from 'node:test';
import assert from 'node:assert/strict';
import { createTenant } from './tenant.mjs';

// The distribution link installs the production environment with no DriftSignal variables.
test('A production installation reviews, saves and isolates a draft without configuration', async () => {
  const tenant = await createTenant('dispatch', { environmentType: 'PRODUCTION' });
  const { scenario, title, records, models, searches } = tenant;
  assert.equal(Object.keys(process.env).some(name => name.startsWith('DRIFTSIGNAL_TRIAL_')), false);

  const started = await tenant.invoke('A', 'startInvestigation', { issueKey: scenario.key, reviewOnly: true });
  assert.equal(started.ok, true);
  assert.equal(started.data.engine, 'ASSISTED');
  assert.ok(models.includes('propose_discovery'));
  assert.ok(searches.length > 0);
  assert.ok(searches.every(cql => !cql.includes(' AND space = ')));
  const doc = started.data.documents.find(item => item.title === title);
  assert.ok(doc);
  assert.equal(doc.rovoTrial, true);
  assert.equal(doc.rovoTrialModel, true);
  assert.equal(doc.rovoTrialVerification, true);
  assert.equal(typeof doc.rovoTrialSelection, 'string');

  const viewed = {
    issueKey: scenario.key, jiraUpdated: started.data.jiraUpdated, pageId: doc.pageId,
    pageVersion: doc.contentEvidence.pageVersion, trialSelection: doc.rovoTrialSelection,
  };
  const suggestion = await tenant.invoke('A', 'suggestRovoTrialDraft', { viewed });
  assert.equal(suggestion.ok, true);
  assert.equal(suggestion.data.draft.before, scenario.before);
  assert.equal(suggestion.data.draft.after, scenario.after);
  // Only the installation key exists before the explicit approval.
  assert.deepEqual([...records.keys()], ['driftsignal:review-seal:v1']);

  const saved = await tenant.invoke('A', 'saveRovoTrialDraft', {
    viewed, confirmation: suggestion.data.confirmation, draft: suggestion.data.draft,
  });
  assert.equal(saved.ok, true);
  assert.equal(records.size, 2);
  const loaded = await tenant.invoke('A', 'loadRovoTrialDraft', { viewed });
  assert.deepEqual(loaded.data.draft, suggestion.data.draft);

  // Another user cannot reuse A's sealed selection, and cannot read the guide.
  const reused = await tenant.invoke('B', 'loadRovoTrialDraft', { viewed });
  assert.equal(reused.ok, false);
  const other = await tenant.invoke('B', 'startInvestigation', { issueKey: scenario.key, reviewOnly: true });
  assert.equal(other.ok, true);
  assert.equal(other.data.documents.some(item => item.pageId === doc.pageId), false);
  assert.equal(records.size, 2);
});
