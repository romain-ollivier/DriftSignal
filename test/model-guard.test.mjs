import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_DAILY_MODEL_CALLS, MODEL_CACHE_DAYS, MODEL_CACHE_PREFIX, MODEL_CALLS_PREFIX,
  ModelBudgetExceeded, createModelGuard, dailyModelLimit,
} from '../src/model-guard.mjs';

function memory() {
  const records = new Map();
  const writes = [];
  return {
    records, writes,
    async get(key) { return records.get(key); },
    async set(key, value, days) {
      writes.push({ key, days });
      records.set(key, structuredClone(value));
    },
  };
}

function model() {
  const requests = [];
  return {
    requests,
    chat: async request => {
      requests.push(request);
      return { choices: [{ message: { content: 'answer ' + requests.length } }], usage: { input_tokens: 120, output_tokens: 30 } };
    },
  };
}

const request = content => ({ model: 'claude-sonnet-4-6', messages: [{ role: 'user', content }] });
const day = Date.UTC(2026, 11, 9, 10);

test('A repeated request from the same user is served from the cache without spending the budget', async () => {
  const storage = memory();
  const llm = model();
  const logs = [];
  const guard = createModelGuard({ storage, limit: 5, now: () => day, log: entry => logs.push(entry) });
  const chat = guard.wrap(llm.chat, { actor: 'account-a', purpose: 'suggestion' });
  const first = await chat(request('same evidence'));
  const second = await chat(request('same evidence'));
  assert.deepEqual(second, first);
  assert.equal(llm.requests.length, 1);
  assert.equal(storage.records.get(MODEL_CALLS_PREFIX + '2026-12-09'), 1);
  assert.deepEqual(logs, [
    { purpose: 'suggestion', cached: false, inputTokens: 120, outputTokens: 30 },
    { purpose: 'suggestion', cached: true, inputTokens: 0, outputTokens: 0 },
  ]);
  const cacheWrite = storage.writes.find(write => write.key.startsWith(MODEL_CACHE_PREFIX));
  assert.equal(cacheWrite.days, MODEL_CACHE_DAYS);
  // Keys never carry the actor or the request text.
  for (const key of storage.records.keys()) assert.doesNotMatch(key, /account-a|evidence/);
});

test('Changed evidence, another user or another model is a new call', async () => {
  const storage = memory();
  const llm = model();
  const guard = createModelGuard({ storage, limit: 10, now: () => day });
  await guard.wrap(llm.chat, { actor: 'account-a', purpose: 'suggestion' })(request('guide v1'));
  await guard.wrap(llm.chat, { actor: 'account-a', purpose: 'suggestion' })(request('guide v2'));
  await guard.wrap(llm.chat, { actor: 'account-b', purpose: 'suggestion' })(request('guide v1'));
  await guard.wrap(llm.chat, { actor: 'account-a', purpose: 'suggestion' })({ ...request('guide v1'), model: 'claude-opus-4-6' });
  assert.equal(llm.requests.length, 4);
  assert.equal(storage.records.get(MODEL_CALLS_PREFIX + '2026-12-09'), 4);
});

test('The daily budget stops new calls, resets the next UTC day and never blocks cached answers', async () => {
  const storage = memory();
  const llm = model();
  let time = day;
  const logs = [];
  const guard = createModelGuard({ storage, limit: 2, now: () => time, log: entry => logs.push(entry) });
  const chat = guard.wrap(llm.chat, { actor: 'account-a', purpose: 'discovery' });
  await chat(request('one'));
  await chat(request('two'));
  await assert.rejects(chat(request('three')), ModelBudgetExceeded);
  assert.equal(llm.requests.length, 2);
  assert.deepEqual(logs.at(-1), { purpose: 'discovery', cached: false, limited: true });
  assert.equal((await chat(request('one'))).choices[0].message.content, 'answer 1');
  time = day + 24 * 60 * 60 * 1000;
  await chat(request('three'));
  assert.equal(llm.requests.length, 3);
  assert.equal(storage.records.get(MODEL_CALLS_PREFIX + '2026-12-10'), 1);

  const off = createModelGuard({ storage: memory(), limit: 0, now: () => day });
  await assert.rejects(off.wrap(llm.chat, { actor: 'account-a', purpose: 'model_check', cache: false })(request('x')),
    ModelBudgetExceeded);
});

test('Failures are not cached and an uncached check always calls the model', async () => {
  const storage = memory();
  let calls = 0;
  const flaky = async () => {
    calls++;
    if (calls === 1) throw new Error('Model request timed out.');
    return { choices: [{ message: { content: 'ok' } }] };
  };
  const guard = createModelGuard({ storage, limit: 10, now: () => day });
  const chat = guard.wrap(flaky, { actor: 'account-a', purpose: 'suggestion' });
  await assert.rejects(chat(request('evidence')));
  await chat(request('evidence'));
  await chat(request('evidence'));
  assert.equal(calls, 2);

  const check = guard.wrap(flaky, { actor: 'account-a', purpose: 'model_check', cache: false });
  await check(request('ping'));
  await check(request('ping'));
  assert.equal(calls, 4);
  assert.equal([...storage.records.keys()].filter(key => key.startsWith(MODEL_CACHE_PREFIX)).length, 1);
});

test('Cache read and write failures fall back to a model call', async () => {
  const llm = model();
  const storage = memory();
  const broken = {
    get: async key => {
      if (key.startsWith(MODEL_CACHE_PREFIX)) throw new Error('Storage unavailable');
      return storage.get(key);
    },
    set: async (key, value, days) => {
      if (key.startsWith(MODEL_CACHE_PREFIX)) throw new Error('Storage unavailable');
      return storage.set(key, value, days);
    },
  };
  const chat = createModelGuard({ storage: broken, limit: 10, now: () => day })
    .wrap(llm.chat, { actor: 'account-a', purpose: 'suggestion' });
  await chat(request('evidence'));
  await chat(request('evidence'));
  assert.equal(llm.requests.length, 2);
});

test('The daily limit setting accepts whole numbers only and a model call needs an actor', () => {
  assert.equal(dailyModelLimit(undefined), DEFAULT_DAILY_MODEL_CALLS);
  assert.equal(dailyModelLimit(' 50 '), 50);
  assert.equal(dailyModelLimit('0'), 0);
  for (const invalid of ['-1', '2.5', 'many', '']) assert.equal(dailyModelLimit(invalid), DEFAULT_DAILY_MODEL_CALLS);
  const guard = createModelGuard({ storage: memory() });
  assert.throws(() => guard.wrap(async () => ({}), { actor: '', purpose: 'suggestion' }));
});

test('An explicit retry asks the model again, counts against the budget and refreshes the cache', async () => {
  const storage = memory();
  const llm = model();
  const guard = createModelGuard({ storage, limit: 3, now: () => day });
  const automatic = guard.wrap(llm.chat, { actor: 'account-a', purpose: 'suggestion' });
  const retry = guard.wrap(llm.chat, { actor: 'account-a', purpose: 'suggestion', refresh: true });
  assert.equal((await automatic(request('evidence'))).choices[0].message.content, 'answer 1');
  assert.equal((await retry(request('evidence'))).choices[0].message.content, 'answer 2');
  assert.equal((await automatic(request('evidence'))).choices[0].message.content, 'answer 2');
  assert.equal(storage.records.get(MODEL_CALLS_PREFIX + '2026-12-09'), 2);
  await retry(request('evidence'));
  await assert.rejects(retry(request('evidence')), ModelBudgetExceeded);
  assert.equal((await automatic(request('evidence'))).choices[0].message.content, 'answer 3');
});
