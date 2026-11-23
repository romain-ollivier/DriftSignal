import test from 'node:test';
import assert from 'node:assert/strict';
import { createRovoTrial, isTrialTarget, trialActor, trialConfig, TrialSourceUnavailable } from '../src/rovo/trial.mjs';

const viewed = {
  issueKey: 'STAGING-1', pageId: '42', jiraUpdated: '2026-11-23T00:00:00Z', pageVersion: 7,
};
const input = {
  jiraQuote: 'In production Europe, reconcile after the Settlement Closed signal.',
  before: 'Reconcile at 02:15 UTC.',
  after: 'For production Europe, reconcile after Settlement Closed.',
};
const app = { environmentType: 'STAGING', installationAri: { installationId: 'staging-installation' } };
const env = {
  DRIFTSIGNAL_TRIAL_ISSUE: viewed.issueKey,
  DRIFTSIGNAL_TRIAL_PAGE: viewed.pageId,
  DRIFTSIGNAL_TRIAL_SECRET: Buffer.alloc(32, 23).toString('base64url'),
};
const config = trialConfig(app, env);

function setup() {
  const records = new Map();
  const calls = { reads: [], gets: [], creates: [], events: [], signatures: [] };
  let time = 100000;
  let accessible = true;
  let version = viewed.pageVersion;
  const trial = createRovoTrial({
    async readSources(issueKey, pageId) {
      calls.reads.push([issueKey, pageId]);
      if (!accessible) throw new Error('Permission denied');
      return {
        source: { ...viewed, pageVersion: version },
        issue: { fields: { description: input.jiraQuote + '\nIn manual recovery, retain the 02:15 UTC check.' } },
        page: { body: { storage: { value: '<h2>Normal operations</h2><p>' + input.before + '</p>' } } },
      };
    },
    storage: {
      async get(key) {
        calls.gets.push(key);
        return records.get(key);
      },
      async putNew(key, record) {
        calls.creates.push(key);
        if (records.has(key)) throw new Error('The draft already exists.');
        records.set(key, record);
      },
    },
    async signChannel(channel, claims, permission) {
      calls.signatures.push({ channel, claims, permission });
      return permission + '-token';
    },
    async publish(channel, event, token) {
      calls.events.push({ channel, event, token });
    },
    now: () => time,
  });
  return {
    trial, calls, records,
    setAccess: value => { accessible = value; },
    setVersion: value => { version = value; },
    advance: ms => { time += ms; },
  };
}

async function prepare(fixture, recommendation = input) {
  const { trial, calls } = fixture;
  const started = await trial.start(config, 'account-a', viewed);
  await trial.prepare(config, 'account-a', { reference: started.reference, ...recommendation });
  const proposal = calls.events.at(-1).event.proposal;
  const preview = await trial.preview(config, 'account-a', viewed, proposal);
  return { started, proposal, ...preview };
}

test('Rovo trial is restricted to staging, an explicit synthetic pair and a trusted actor', () => {
  assert.equal(isTrialTarget(config, viewed), true);
  assert.equal(isTrialTarget(config, { ...viewed, pageId: '43' }), false);
  assert.equal(trialConfig({ ...app, environmentType: 'PRODUCTION' }, env), null);
  assert.equal(trialConfig(app, { ...env, DRIFTSIGNAL_TRIAL_ISSUE: 'DSBENCH-6' }), null);
  assert.equal(trialConfig(app, { ...env, DRIFTSIGNAL_TRIAL_SECRET: '' }), null);
  assert.equal(trialActor({ principal: { accountId: 'account-a' } }), 'account-a');
  assert.throws(() => trialActor({ accountType: 'anonymous', accountId: 'account-a' }));
  assert.throws(() => trialActor({ accountId: 'account-a', principal: { accountId: 'account-b' } }));
});

test('Opening, reading and preparing deliver a scoped event without storing a draft', async () => {
  const fixture = setup();
  const { trial, calls, records } = fixture;
  const { started, draft, proposal } = await prepare(fixture);
  const evidence = await trial.readEvidence(config, 'account-a', started.reference);
  assert.match(evidence.jira, /Settlement Closed/);
  assert.match(evidence.confluence, /Reconcile at 02:15 UTC/);
  assert.deepEqual(draft, input);
  assert.deepEqual(calls.signatures.map(entry => [entry.channel, entry.claims.actor, entry.permission]), [
    [started.channel, 'account-a', 'subscribe'], [started.channel, 'account-a', 'publish'],
  ]);
  assert.deepEqual(calls.signatures[0].claims, calls.signatures[1].claims);
  assert.deepEqual(calls.events, [{ channel: started.channel, event: { proposal }, token: 'publish-token' }]);
  assert.equal(calls.reads.length, 4);
  assert.equal(calls.creates.length, 0);
  assert.equal(records.size, 0);
  assert.equal(await trial.load(config, 'account-a', viewed), null);
});

test('Only the exact reviewed proposal can be saved and replay returns the same record', async () => {
  const fixture = setup();
  const { trial, records } = fixture;
  const { proposal, confirmation, draft } = await prepare(fixture);
  await assert.rejects(trial.save(config, 'account-a', viewed, proposal, draft));
  await assert.rejects(trial.save(config, 'account-a', viewed, confirmation, { ...draft, after: 'Different draft.' }));
  assert.equal(records.size, 0);
  const [first, second] = await Promise.all([
    trial.save(config, 'account-a', viewed, confirmation, draft),
    trial.save(config, 'account-a', viewed, confirmation, draft),
  ]);
  assert.deepEqual(first, second);
  assert.equal(records.size, 1);
  assert.deepEqual(await trial.load(config, 'account-a', viewed), first);
  assert.equal(await trial.load(config, 'account-b', viewed), null);
  const alternative = await prepare(fixture, { ...input, after: 'Wait for Settlement Closed in production Europe.' });
  await assert.rejects(trial.save(config, 'account-a', viewed, alternative.confirmation, alternative.draft));
  assert.deepEqual((await trial.load(config, 'account-a', viewed)).draft, input);
  fixture.advance(86400000);
  assert.equal(await trial.load(config, 'account-a', viewed), null);
});

test('Unverified quotes and inaccessible or stale evidence prevent delivery and storage', async () => {
  const fixture = setup();
  const { trial, calls, records } = fixture;
  const { started, proposal, confirmation, draft } = await prepare(fixture);
  await assert.rejects(trial.prepare(config, 'account-a', {
    reference: started.reference, ...input, jiraQuote: 'An unsupported citation.',
  }));
  fixture.setAccess(false);
  await assert.rejects(trial.readEvidence(config, 'account-a', started.reference), TrialSourceUnavailable);
  await assert.rejects(trial.preview(config, 'account-a', viewed, proposal), TrialSourceUnavailable);
  await assert.rejects(trial.load(config, 'account-a', viewed), TrialSourceUnavailable);
  fixture.setAccess(true);
  fixture.setVersion(8);
  await assert.rejects(trial.prepare(config, 'account-a', { reference: started.reference, ...input }), TrialSourceUnavailable);
  await assert.rejects(trial.save(config, 'account-a', viewed, confirmation, draft), TrialSourceUnavailable);
  assert.equal(records.size, 0);
  assert.equal(calls.gets.length, 0);
  assert.equal(calls.events.length, 1);
});

test('Reference and draft expire and remain bound to the actor and installation', async () => {
  const fixture = setup();
  const { trial, calls } = fixture;
  const { started, proposal, confirmation, draft } = await prepare(fixture);
  await assert.rejects(trial.readEvidence(config, 'account-b', started.reference));
  await assert.rejects(trial.readEvidence({ ...config, installation: 'other' }, 'account-a', started.reference));
  await assert.rejects(trial.preview(config, 'account-b', viewed, proposal));
  const changed = (proposal[0] === 'A' ? 'B' : 'A') + proposal.slice(1);
  await assert.rejects(trial.preview(config, 'account-a', viewed, changed));
  fixture.advance(600000);
  await assert.rejects(trial.readEvidence(config, 'account-a', started.reference));
  await assert.rejects(trial.save(config, 'account-a', viewed, confirmation, draft));
  assert.equal(calls.creates.length, 0);
});
