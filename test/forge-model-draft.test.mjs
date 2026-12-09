import test from 'node:test';
import assert from 'node:assert/strict';
import { createNarrativeProposer } from '../src/discovery/narrative-forge.mjs';
import { proposeModelDraft } from '../src/review/model-draft.mjs';

const excerpts = { jira: 'Jira statement.', confluence: 'Published instruction.' };
const replacement = { jiraQuote: excerpts.jira, before: excerpts.confluence, after: 'Revised instruction.' };
const call = args => ({ type: 'function', function: { name: 'review_instruction', arguments: args } });
const response = (calls, finish_reason = 'tool_use') => ({ choices: [{ finish_reason, message: { role: 'assistant', tool_calls: calls } }] });

test('Forge structured draft requests decode a single finished tool call and abstention', async () => {
  for (const encode of [value => value, JSON.stringify]) {
    for (const decision of ['replace', 'abstain']) {
      const result = await proposeModelDraft(excerpts, { model: 'fixture-model', chat: async request => {
        assert.equal(request.model, 'fixture-model');
        assert.deepEqual(JSON.parse(request.messages[1].content), excerpts);
        assert.equal(request.tools.length, 1);
        assert.equal(request.tool_choice.function.name, request.tools[0].function.name);
        return response([call(encode(decision === 'replace' ? { decision, ...replacement } : { decision }))]);
      } });
      assert.deepEqual(result, decision === 'replace' ? replacement : null);
    }
  }
});

test('Partial, multiple, malformed and oversized tool outputs and timeout stay unavailable', async () => {
  const c = call({ decision: 'replace', ...replacement });
  for (const bad of [response([c], 'max_tokens'), response([c, c]), response([]),
    response([call({ decision: 'abstain', after: 'extra' })]),
    response([call({ decision: 'replace', ...replacement, after: 'x'.repeat(701) })]),
    response([call('{broken')]), response([call('[]')]),
    response([call(JSON.stringify({ decision: 'abstain' }) + ' '.repeat(16_384))])]) {
    await assert.rejects(proposeModelDraft(excerpts, { model: 'fixture', chat: async () => bad }));
  }
  await assert.rejects(proposeModelDraft(excerpts, {
    model: 'fixture', chat: () => new Promise(() => {}), timeoutMs: 5,
  }), /timed out/);
});

test('Narrative discovery decodes Forge JSON arguments and rejects malformed text', async () => {
  const proposal = { schemaVersion: 1, declarations: [], terms: [] };
  for (const [args, expected] of [[JSON.stringify(proposal), proposal], ['{broken', null]]) {
    const propose = createNarrativeProposer({ model: 'fixture', chat: async () =>
      response([{ type: 'function', function: { name: 'propose_discovery', arguments: args } }]) });
    assert.deepEqual(await propose({ excerpts: [] }), expected);
  }
});
