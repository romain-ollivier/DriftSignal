import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStagingIntelligence } from '../src/benchmark/intelligence-staging.mjs';

const app = { environmentType: 'STAGING', installationAri: { installationId: 'staging-installation' }, appVersion: '2.1.0' };
const context = { accountId: 'permitted-reviewer', extension: { issue: { key: 'DSSTG-22' } } };
const env = {
  DRIFTSIGNAL_INTELLIGENCE_INSTALLATION: 'staging-installation',
  DRIFTSIGNAL_INTELLIGENCE_ACTOR: 'permitted-reviewer',
  DRIFTSIGNAL_INTELLIGENCE_COMMIT: 'b'.repeat(40),
  DRIFTSIGNAL_INTELLIGENCE_DISCOVERY_MODEL: 'discovery-model',
  DRIFTSIGNAL_INTELLIGENCE_REVIEW_MODEL: 'decision-model',
};
const chat = async () => assert.fail('The model must not be called');
const status = { phase: 'status' };

test('capture status is scoped to a configured staging installation, reviewer and Jira panel', async () => {
  const run = createStagingIntelligence({ getAppContext: () => app, env, chat });
  const enabled = await run({ payload: status, context });
  assert.equal(enabled.ok, true);
  assert.equal(enabled.metadata.appVersion, '2.1.0');
  assert.equal(enabled.metadata.candidateSha, 'b'.repeat(40));
  assert.ok(!JSON.stringify(enabled).includes('permitted-reviewer'));
  assert.ok(!JSON.stringify(enabled).includes('staging-installation'));
  for (const denied of [
    { ...context, accountId: 'other-actor' },
    { ...context, principal: { accountId: 'other-actor' } },
    { ...context, accountType: 'anonymous' },
    { ...context, accountId: undefined, principal: { accountId: 'permitted-reviewer' } },
    { ...context, extension: { issue: { key: 'DSSTG-7' } } },
    undefined,
  ]) assert.deepEqual(await run({ payload: status, context: denied }), { ok: false });

  for (const appContext of [{ ...app, environmentType: 'PRODUCTION' }, { ...app, installationAri: { installationId: 'other-installation' } }]) {
    const other = createStagingIntelligence({ getAppContext: () => appContext, env, chat });
    assert.deepEqual(await other({ payload: status, context }), { ok: false });
  }
  const disabled = createStagingIntelligence({ getAppContext: () => app, env: {}, chat });
  assert.deepEqual(await disabled({ payload: status, context }), { ok: false });
});

test('the source digest rejects altered corpus, additional tickets and private annotations before model invocation', async () => {
  const run = createStagingIntelligence({ getAppContext: () => app, env, chat });
  for (const phase of ['discovery', 'decision']) {
    for (const corpus of [undefined, JSON.stringify({ tickets: [{ id: 'BLIND-1' }] }), 'x'.repeat(85_001)]) {
      assert.deepEqual(await run({ payload: { phase, corpus, id: 'BLIND-1', role: 'A' }, context }), { ok: false });
    }
  }
});
