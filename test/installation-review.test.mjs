import test from 'node:test';
import assert from 'node:assert/strict';
import { INSTALLATION_KEY_RECORD, loadInstallationKey } from '../src/rovo/installation-key.mjs';
import { resolveReviewConfig } from '../src/rovo/review-config.mjs';
import { DEFAULT_REVIEW_MODEL, configuredModel } from '../src/review-models.mjs';
import {
  createRovoTrial, installationReviewConfig, isProjectMode, trialConfig, TrialSourceUnavailable,
} from '../src/rovo/trial.mjs';

const production = { environmentType: 'PRODUCTION', installationAri: { installationId: 'judge-site' } };
const staging = { environmentType: 'STAGING', installationAri: { installationId: 'staging-installation' } };
const secret = Buffer.alloc(32, 23).toString('base64url');
const key = Buffer.alloc(32, 41);

function memoryStorage({ loseCreateResponse = false } = {}) {
  const records = new Map();
  return {
    records,
    async get(name) { return records.get(name); },
    async putNew(name, value) {
      if (records.has(name)) throw new Error('Duplicate record');
      records.set(name, value);
      if (loseCreateResponse) throw new Error('The write response was lost.');
    },
  };
}

test('An installation creates one review key on first use and keeps it', async () => {
  const storage = memoryStorage();
  let draws = 0;
  const random = size => { draws++; return Buffer.alloc(size, draws); };
  const first = await loadInstallationKey(storage, { random });
  const again = await loadInstallationKey(storage, { random });
  assert.equal(first.length, 32);
  assert.deepEqual(again, first);
  assert.equal(draws, 1);
  assert.equal(storage.records.size, 1);
  assert.equal(typeof storage.records.get(INSTALLATION_KEY_RECORD), 'string');

  const lost = memoryStorage({ loseCreateResponse: true });
  assert.equal((await loadInstallationKey(lost, { random })).length, 32);
});

test('Concurrent first uses keep the key that won the create-only write', async () => {
  const storage = memoryStorage();
  const winner = Buffer.alloc(32, 7).toString('base64url');
  const racing = {
    get: storage.get,
    async putNew(name, value) {
      await storage.putNew(name, winner);
      return storage.putNew(name, value);
    },
  };
  const loaded = await loadInstallationKey(racing, { random: size => Buffer.alloc(size, 9) });
  assert.equal(loaded.toString('base64url'), winner);
});

test('A corrupted installation key fails closed', async () => {
  for (const value of ['short', 42, { key: secret }, secret.slice(0, -1) + '!']) {
    const storage = memoryStorage();
    storage.records.set(INSTALLATION_KEY_RECORD, value);
    await assert.rejects(loadInstallationKey(storage));
    assert.equal(storage.records.get(INSTALLATION_KEY_RECORD), value);
  }
});

test('Production installations review every project without environment variables', async () => {
  const loaded = [];
  const loadKey = async installation => { loaded.push(installation); return key; };
  const config = await resolveReviewConfig({ appContext: production, env: {}, loadKey });
  assert.deepEqual(config, { allProjects: true, key, installation: 'judge-site', mode: 'draft' });
  assert.equal(isProjectMode(config), true);
  assert.deepEqual(loaded, ['judge-site']);

  // Staging trial variables do not narrow or disable a production installation.
  const ignored = await resolveReviewConfig({
    appContext: production, env: { DRIFTSIGNAL_TRIAL_PROJECT: 'DSSTG', DRIFTSIGNAL_TRIAL_SECRET: secret }, loadKey,
  });
  assert.equal(ignored.allProjects, true);

  assert.equal(await resolveReviewConfig({ appContext: production, env: { DRIFTSIGNAL_REVIEW: 'off' }, loadKey }), null);
  assert.equal(await resolveReviewConfig({ appContext: { environmentType: 'PRODUCTION' }, env: {}, loadKey }), null);
  assert.equal(installationReviewConfig(production, {}, Buffer.alloc(16)), null);
  assert.equal(installationReviewConfig(production, {}, 'not-a-key'), null);
});

test('A configured staging trial keeps its fixed scope and an invalid one fails closed', async () => {
  const loadKey = async () => assert.fail('A staging trial uses its configured secret.');
  const env = { DRIFTSIGNAL_TRIAL_PROJECT: 'DSSTG', DRIFTSIGNAL_TRIAL_SECRET: secret };
  const staged = await resolveReviewConfig({ appContext: staging, env, loadKey });
  assert.deepEqual(staged, trialConfig(staging, env));
  assert.equal(staged.projectKey, 'DSSTG');
  assert.equal(staged.allProjects, undefined);
  for (const invalid of [{ ...env, DRIFTSIGNAL_TRIAL_SECRET: 'short' }, { DRIFTSIGNAL_TRIAL_PROJECT: 'DSSTG' },
    { ...env, DRIFTSIGNAL_TRIAL_PROJECT: 'DSBENCH' }]) {
    assert.equal(await resolveReviewConfig({ appContext: staging, env: invalid, loadKey }), null);
  }
  // A staging installation without trial variables behaves like production.
  const plain = await resolveReviewConfig({ appContext: staging, env: {}, loadKey: async () => key });
  assert.equal(plain.allProjects, true);
});

test('Review models default to a model supported through the judging period', () => {
  assert.equal(configuredModel(undefined), DEFAULT_REVIEW_MODEL);
  assert.equal(configuredModel(' claude-opus-4-8 '), 'claude-opus-4-8');
  assert.equal(configuredModel('off'), null);
  assert.equal(configuredModel('  '), null);
});

const jiraQuote = 'In production Europe, reconcile after the Settlement Closed signal.';
const before = 'Reconcile at 02:15 UTC.';
const after = 'For production Europe, reconcile after Settlement Closed.';
const viewed = { issueKey: 'OPS-12', pageId: '42', jiraUpdated: '2026-12-08T00:00:00Z', pageVersion: 3 };

function reviewFixture() {
  const records = new Map();
  const events = [];
  let version = viewed.pageVersion;
  let body = '<p>Service: settlement</p><h2>Normal operations</h2><p>' + before + '</p>';
  const trial = createRovoTrial({
    async readSources(issueKey, pageId) {
      return {
        source: { ...viewed, issueKey, pageId, pageVersion: version },
        issue: { self: 'https://judge.atlassian.net/rest/api/3/issue/1', fields: { description: 'Service: settlement\n' + jiraQuote } },
        page: { id: pageId, title: 'Settlement runbook', status: 'current', version: { number: version }, body: { storage: { value: body } } },
      };
    },
    async readCatalogue() { assert.fail('No catalogue in this case.'); },
    storage: {
      async get(name) { return records.get(name); },
      async putNew(name, record) {
        if (records.has(name)) throw new Error('Duplicate record');
        records.set(name, record);
      },
      async putNewResolution(name, record) {
        if (records.has(name)) throw new Error('Duplicate record');
        records.set(name, record);
      },
    },
    async signChannel(channel, claims, permission) { return permission + '-token'; },
    async publish(channel, event) { events.push(event); },
    now: () => 1000,
  });
  return {
    trial, records, events,
    publish(next) { body = next; version++; },
    body: () => body,
  };
}

test('An installation-wide review selects any project, then approves and verifies a publication', async () => {
  const config = installationReviewConfig(production, {}, key);
  const { trial, records, events, publish, body } = reviewFixture();
  const actor = 'account-a';
  for (const outside of ['DSBENCH-6', 'not-a-key']) {
    assert.throws(() => trial.issueSelection(config, actor, { ...viewed, issueKey: outside }), TrialSourceUnavailable);
  }
  const selection = { ...viewed, trialSelection: trial.issueSelection(config, actor, viewed) };
  const settings = trial.configForPanel(config, actor, selection);
  assert.equal(settings.issueKey, 'OPS-12');
  assert.throws(() => trial.configForPanel(config, 'account-b', selection), TrialSourceUnavailable);
  assert.throws(() => trial.configForPanel({ ...config, installation: 'other-site' }, actor, selection), TrialSourceUnavailable);

  // A selection sealed for every project cannot open a single-project review, even with the same key.
  const project = { projectKey: 'OPS', key, installation: config.installation, mode: 'draft' };
  assert.throws(() => trial.configForPanel(project, actor, selection), TrialSourceUnavailable);
  const projectSelection = { ...viewed, trialSelection: trial.issueSelection(project, actor, viewed) };
  assert.throws(() => trial.configForPanel(config, actor, projectSelection), TrialSourceUnavailable);

  const { reference } = await trial.start(settings, actor, selection);
  await trial.prepare(config, actor, { reference, jiraQuote, before, after });
  const preview = await trial.preview(settings, actor, selection, events.at(-1).proposal);
  assert.deepEqual(preview.draft, { jiraQuote, before, after });
  assert.equal(records.size, 0);
  await trial.save(settings, actor, selection, preview.confirmation, preview.draft);
  assert.equal(records.size, 1);
  assert.deepEqual((await trial.load(settings, actor, selection)).draft, preview.draft);
  assert.equal(await trial.load(settings, 'account-b', selection), null);

  publish(body().replace(before, after));
  const published = { ...viewed, pageVersion: viewed.pageVersion + 1 };
  const current = { ...published, trialSelection: trial.issueSelection(config, actor, published) };
  const verifying = trial.configForPanel(config, actor, current);
  const result = await trial.recheck(verifying, actor, current, viewed.pageVersion);
  assert.equal(result.status, 'ready_for_human_confirmation');
  const confirmed = await trial.confirmPublication(verifying, actor, current, result.verificationToken);
  assert.equal(confirmed.status, 'resolved_verified');
  assert.equal((await trial.loadPublicationConfirmation(verifying, actor, current)).status, 'resolved_verified');
});
