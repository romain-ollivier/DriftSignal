import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { importBundle } from '../scripts/calibration-lot-a.mjs';
import {
  createRovoTrial, isTrialTarget, trialActor, trialConfig, TrialQuestionOnly, TrialSourceUnavailable,
} from '../src/rovo/trial.mjs';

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
const calibration = JSON.parse(readFileSync(new URL('../fixtures/lot-a/corpus.json', import.meta.url)));

function setup({
  description = input.jiraQuote + '\nIn manual recovery, retain the 02:15 UTC check.',
  pageBody = '<h2>Normal operations</h2><p>' + input.before + '</p>',
} = {}) {
  const records = new Map();
  const calls = { reads: [], gets: [], creates: [], events: [], signatures: [] };
  let time = 100000;
  let accessible = true;
  let version = viewed.pageVersion;
  let updated = viewed.jiraUpdated;
  let body = pageBody;
  let jiraDescription = description;
  const trial = createRovoTrial({
    async readSources(issueKey, pageId) {
      calls.reads.push([issueKey, pageId]);
      if (!accessible) throw new Error('Permission denied');
      return {
        source: { ...viewed, jiraUpdated: updated, pageVersion: version },
        issue: { fields: { description: jiraDescription } },
        page: { id: pageId, status: 'current', version: { number: version }, body: { storage: { value: body } } },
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
    setUpdated: value => { updated = value; },
    setDescription: value => { jiraDescription = value; },
    publish: value => { body = value; version++; },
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
  assert.equal(trialConfig(app, { ...env, DRIFTSIGNAL_TRIAL_MODE: 'other' }), null);
  assert.equal(trialActor({ principal: { accountId: 'account-a' } }), 'account-a');
  assert.throws(() => trialActor({ accountType: 'anonymous', accountId: 'account-a' }));
  assert.throws(() => trialActor({ accountId: 'account-a', principal: { accountId: 'account-b' } }));
});

test('Opening, reading and preparing deliver a scoped event without storing a draft', async () => {
  const fixture = setup();
  const { trial, calls, records } = fixture;
  const { started, draft, proposal } = await prepare(fixture);
  const evidence = await trial.readEvidence(config, 'account-a', started.reference);
  assert.equal(evidence.mode, 'draft');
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

test('The staged batch-start fixture returns evidence for a chat question without creating a proposal', async () => {
  const bundle = importBundle(calibration);
  const ticket = bundle.tickets.find(item => item.logicalId === 'batch-start');
  const page = bundle.pages.find(item => item.logicalId === 'settlement-archive-guide');
  const { trial, calls, records } = setup({ description: ticket.fields.description, pageBody: page.body.value });
  const questionConfig = trialConfig(app, { ...env, DRIFTSIGNAL_TRIAL_MODE: 'question' });
  const opened = await trial.start(questionConfig, 'account-a', viewed);
  assert.deepEqual(Object.keys(opened), ['mode', 'reference']);
  assert.equal(opened.mode, 'question');
  const evidence = await trial.readEvidence(questionConfig, 'account-a', opened.reference);
  assert.equal(evidence.mode, 'question');
  const jiraQuote = 'The batch now starts at 04:00 UTC. The completion signal and expected duration are still being confirmed.';
  const before = 'Verify the export files at 02:45 UTC.';
  assert.ok(evidence.jira.includes(jiraQuote));
  assert.ok(evidence.confluence.includes(before));
  const unsupported = { reference: opened.reference, jiraQuote, before, after: 'Verify the export files at 04:30 UTC.' };
  await assert.rejects(trial.prepare(questionConfig, 'account-a', unsupported), TrialQuestionOnly);
  await assert.rejects(trial.prepare(config, 'account-a', unsupported), /reference expired or unavailable/);
  await assert.rejects(trial.recheck(questionConfig, 'account-a', viewed), TrialQuestionOnly);
  assert.equal(await trial.load(questionConfig, 'account-a', viewed), null);
  assert.deepEqual([calls.signatures, calls.events, calls.creates, calls.gets], [[], [], [], []]);
  assert.equal(records.size, 0);
});

test('Rovo withholds unverified Jira page references and their labels from evidence and citations', async () => {
  const label = 'Restricted treasury material';
  const context = 'Unverified downstream page: ';
  const rawLink = 'Other private guide /wiki/spaces/SECRET/pages/99904';
  const recovery = 'In manual recovery, retain the 02:15 UTC check.';
  const textNode = value => ({ type: 'text', text: value });
  const paragraph = (...content) => ({ type: 'paragraph', content });
  const description = { type: 'doc', version: 1, content: [
    paragraph(textNode(input.jiraQuote)),
    { type: 'bulletList', content: [{ type: 'listItem', content: [
      paragraph(textNode(context), {
        ...textNode(label),
        marks: [{ type: 'link', attrs: { href: 'https://example.atlassian.net/wiki/spaces/SECRET/pages/99903' } }],
      }),
      paragraph(textNode(recovery)),
    ] }] },
    paragraph(textNode(rawLink)),
  ] };
  for (const inputDescription of [description, [input.jiraQuote, recovery, rawLink].join('\n')]) {
    const { trial, calls } = setup({ description: inputDescription });
    const { reference } = await trial.start(config, 'account-a', viewed);
    const evidence = await trial.readEvidence(config, 'account-a', reference);
    assert.equal(evidence.jira, [input.jiraQuote, recovery].join('\n'));
    await assert.rejects(trial.prepare(config, 'account-a', { ...input, reference, jiraQuote: label }));
    await assert.rejects(trial.prepare(config, 'account-a', { ...input, reference, jiraQuote: rawLink }));
    await trial.prepare(config, 'account-a', { ...input, reference });
    assert.equal(calls.events.length, 1);
  }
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

test('Rechecking a published batch uses the signed-off draft for the old version, with no new writes', async () => {
  const body = calibration.pages.find(item => item.id === 'settlement-eu-guide').body;
  const ticket = calibration.tickets.find(item => item.id === 'batch-eu').description.join('\n');
  const variant = id => calibration.publishedVariants.find(item => item.id === id).body;
  const fixture = setup({ description: ticket, pageBody: body });
  const { trial, calls, records } = fixture;
  const proposal = { ...input, after: 'For production Europe, reconcile after the Settlement Closed signal.' };
  const { confirmation, draft } = await prepare(fixture, proposal);
  assert.equal((await trial.recheck(config, 'account-a', viewed)).status, 'draft_unavailable');
  const publicDraft = await trial.save(config, 'account-a', viewed, confirmation, draft);
  assert.deepEqual(Object.keys(publicDraft), ['source', 'draft', 'expiresAt']);
  assert.equal((await trial.recheck(config, 'account-a', viewed)).status, 'awaiting_publication');
  const before = structuredClone(records);

  fixture.publish(variant('batch-eu-partial'));
  const partial = await trial.recheck(config, 'account-a', viewed);
  assert.equal(partial.status, 'still_active');
  assert.deepEqual(partial.findings[0].section, ['Daily checklist']);
  assert.equal(partial.reviewedVersion, 7);
  assert.equal(partial.publishedVersion, 8);

  fixture.publish(variant('batch-eu-complete'));
  const reopened = { ...viewed, pageVersion: 9 };
  assert.equal((await trial.recheck(config, 'account-a', reopened)).status, 'draft_unavailable');
  const complete = await trial.recheck(config, 'account-a', reopened, 7);
  assert.equal(complete.status, 'ready_for_human_confirmation');
  assert.equal(complete.publishedVersion, 9);
  assert.equal((await trial.recheck(config, 'account-b', reopened, 7)).status, 'draft_unavailable');
  await assert.rejects(trial.recheck(config, 'account-a', reopened, 10));
  assert.deepEqual(records, before);
  assert.equal(calls.creates.length, 1);
});

test('Recheck reauthorizes sources before looking up a draft and fails when Jira has changed', async () => {
  const fixture = setup();
  const { trial, calls } = fixture;
  const { confirmation, draft } = await prepare(fixture);
  await trial.save(config, 'account-a', viewed, confirmation, draft);
  fixture.publish('<h2>Normal operations</h2><p>' + draft.after + '</p>');
  fixture.setAccess(false);
  await assert.rejects(trial.recheck(config, 'account-a', viewed), TrialSourceUnavailable);
  fixture.setAccess(true);
  fixture.setUpdated('2026-11-23T00:10:00Z');
  await assert.rejects(trial.recheck(config, 'account-a', viewed), TrialSourceUnavailable);
  assert.equal(calls.gets.length, 0);
  fixture.setUpdated(viewed.jiraUpdated);
  fixture.setDescription('A separate reconciliation task is under review.');
  await assert.rejects(trial.recheck(config, 'account-a', viewed), TrialSourceUnavailable);
  assert.equal(calls.creates.length, 1);
});

test('A draft saved before verification support remains readable and asks for a new baseline', async () => {
  const fixture = setup();
  const { trial, records, calls } = fixture;
  const { confirmation, draft } = await prepare(fixture);
  const original = await trial.save(config, 'account-a', viewed, confirmation, draft);
  records.set(calls.creates[0], original);
  assert.deepEqual(await trial.load(config, 'account-a', viewed), original);
  fixture.publish('<h2>Normal operations</h2><p>' + draft.after + '</p>');
  const result = await trial.recheck(config, 'account-a', viewed);
  assert.equal(result.status, 'insufficient_evidence');
  assert.deepEqual(result.reasons, ['baseline_unavailable']);
  assert.equal(calls.creates.length, 1);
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
  await assert.rejects(trial.save(config, 'account-a', viewed, confirmation, draft), TrialSourceUnavailable);
  await assert.rejects(trial.load(config, 'account-a', viewed), TrialSourceUnavailable);
  fixture.setAccess(true);
  fixture.setVersion(8);
  await assert.rejects(trial.prepare(config, 'account-a', { reference: started.reference, ...input }), TrialSourceUnavailable);
  await assert.rejects(trial.save(config, 'account-a', viewed, confirmation, draft), TrialSourceUnavailable);
  assert.equal(records.size, 0);
  assert.equal(calls.creates.length, 0);
  assert.equal(calls.gets.length, 0);
  assert.equal(calls.events.length, 1);
});

test('Version and access refusals preserve the original KVS record and leave any new key empty', async () => {
  const laterJira = '2026-11-23T00:10:00Z';
  for (const change of ['Jira', 'Confluence', 'access']) {
    const fixture = setup();
    const { trial, calls, records } = fixture;
    const initial = await prepare(fixture);
    const saved = await trial.save(config, 'account-a', viewed, initial.confirmation, initial.draft);
    assert.deepEqual(await trial.load(config, 'account-a', viewed), saved);
    const [oldKey] = calls.creates;
    assert.equal(calls.gets.at(-1), oldKey);
    const before = structuredClone(records);
    const alternate = await prepare(fixture, { ...input, after: 'Wait for Settlement Closed in production Europe.' });
    const current = { ...viewed };
    if (change === 'Jira') {
      current.jiraUpdated = laterJira;
      fixture.setUpdated(laterJira);
    } else if (change === 'Confluence') {
      current.pageVersion++;
      fixture.setVersion(current.pageVersion);
    } else {
      fixture.setAccess(false);
    }
    await assert.rejects(trial.save(config, 'account-a', viewed, alternate.confirmation, alternate.draft), TrialSourceUnavailable);
    if (change === 'access') {
      await assert.rejects(trial.load(config, 'account-a', viewed), TrialSourceUnavailable);
    } else {
      await assert.rejects(trial.save(config, 'account-a', current, alternate.confirmation, alternate.draft));
      assert.equal(await trial.load(config, 'account-a', current), null);
      const newKey = calls.gets.at(-1);
      assert.notEqual(newKey, oldKey);
      assert.equal(records.has(newKey), false);
    }
    assert.deepEqual(calls.creates, [oldKey]);
    assert.deepEqual(records, before);
  }
});

test('Concurrent confirmations of distinct proposals leave exactly the winning displayed draft', async () => {
  const fixture = setup();
  const { trial, records } = fixture;
  const first = await prepare(fixture);
  const alternate = await prepare(fixture, { ...input, after: 'Wait for Settlement Closed in production Europe.' });
  const results = await Promise.allSettled([first, alternate].map(({ confirmation, draft }) =>
    trial.save(config, 'account-a', viewed, confirmation, draft)));
  const winner = results.findIndex(result => result.status === 'fulfilled');
  assert.deepEqual(results.map(result => result.status).sort(), ['fulfilled', 'rejected']);
  assert.notEqual(first.started.channel, alternate.started.channel);
  assert.equal(records.size, 1);
  assert.deepEqual((await trial.load(config, 'account-a', viewed)).draft, [first.draft, alternate.draft][winner]);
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
