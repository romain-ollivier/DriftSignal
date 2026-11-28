import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { readFileSync } from 'node:fs';
import { mock } from 'node:test';

export const origin = 'https://fixture.atlassian.net';
const corpus = JSON.parse(readFileSync(new URL('../../fixtures/lot-a/corpus.json', import.meta.url)));
const ticket = corpus.tickets.find(item => item.id === 'batch-indirect');
const page = id => corpus.pages.find(item => item.id === id);
const catalogue = page('agate-catalogue');
const guide = page('agate-dependent-guide');
export const title = guide.title;
export const before = 'Compare the exported totals at 18:10 UTC.';
export const after = 'Compare the exported totals after Snapshot Finalized.';
export const preserved = 'Attach the exported file ID to the balancing ticket.';
const recommendation = { jiraQuote: ticket.description.at(-1), before, after };
const account = new AsyncLocalStorage();

export async function createTenant() {
  // This process only imports src/index.js after substituting the external SDKs.
  for (const key of Object.keys(process.env)) if (key.startsWith('DRIFTSIGNAL_') && key !== 'DRIFTSIGNAL_BROWSER') delete process.env[key];
  Object.assign(process.env, {
    DRIFTSIGNAL_DISCOVERY_MODEL: 'fixture', DRIFTSIGNAL_TRIAL_MODEL: 'fixture',
    DRIFTSIGNAL_TRIAL_PROJECT: 'TRIAL', DRIFTSIGNAL_TRIAL_SEARCH_SPACE: 'DEMO',
    DRIFTSIGNAL_TRIAL_SECRET: Buffer.alloc(32, 17).toString('base64url'),
  });
  const records = new Map();
  const searches = [];
  const models = [];
  let version = 1;
  let body = guide.body;
  let delivery;
  let modelDecision = 'replace';
  const ticketId = '101';
  const issue = { id: ticketId, self: origin + '/rest/api/3/issue/' + ticketId, key: 'TRIAL-7',
    fields: { summary: ticket.summary, description: { version: 1, type: 'doc',
      content: ticket.description.map(text => ({ type: 'paragraph', content: [{ type: 'text', text }] })) }, updated: '2026-11-01T12:00:00Z' } };
  function catalogueBody(id) {
    return catalogue.body.replace(title, '<a href="/wiki/pages/' + id + '">' + title + '</a>');
  }
  const transport = {
    async requestJira(path) {
      assert.equal(new URL(path, origin).pathname, '/rest/api/3/issue/TRIAL-7');
      return Response.json(issue);
    },
    async requestConfluence(path) {
      const url = new URL(path, origin);
      if (url.pathname === '/wiki/rest/api/search') {
        const cql = url.searchParams.get('cql');
        searches.push(cql);
        const match = /^type=page AND text ~ "(agate-sweep|ledger handoff)"(?: AND space = "(DEMO)")?$/.exec(cql);
        const ids = !match ? [] : match[2] ? ['51'] : ['51', '61'];
        return Response.json({ _links: { base: origin }, results: ids.map(id => ({ content: { id, title: catalogue.title } })) });
      }
      const id = url.pathname.match(/^\/wiki\/api\/v2\/pages\/(51|52|61|62)$/)?.[1];
      assert.ok(id);
      if (id === '52' && account.getStore() === 'B') return new Response(null, { status: 403 });
      const isGuide = id.endsWith('2');
      return Response.json({ id, title: isGuide ? title : catalogue.title, status: 'current', type: 'page',
        _links: { base: origin }, version: { number: isGuide ? version : 1 },
        body: { storage: { value: isGuide ? body : catalogueBody(id === '51' ? '52' : '62') } } });
    },
  };
  mock.module('@forge/api', { defaultExport: { asUser: () => transport }, namedExports: {
    getAppContext: () => ({ environmentType: 'STAGING', installationAri: { installationId: 'fixture-installation' } }),
    route: (parts, ...values) => parts.reduce((s, part, i) => s + (i ? encodeURIComponent(values[i - 1]) : '') + part, ''),
  } });
  mock.module('@forge/kvs', { namedExports: { kvs: {
    get: async key => records.get(key),
    async set(key, value, options) {
      assert.equal(options.keyPolicy, 'FAIL_IF_EXISTS');
      if (records.has(key)) throw new Error('Duplicate record');
      records.set(key, structuredClone(value));
    },
  } } });
  mock.module('@forge/realtime', { namedExports: {
    signRealtimeToken: async () => ({ token: 'fixture-token' }),
    publishGlobal: async (channel, event) => { delivery = { channel, event }; return { eventId: 'fixture-event' }; },
  } });
  mock.module('@forge/llm', { namedExports: { chat: async request => {
    const name = request.tool_choice.function.name;
    const evidence = JSON.parse(request.messages.at(-1).content);
    models.push(name);
    let args;
    if (name === 'propose_discovery') {
      const excerpt = evidence.excerpts.find(item => item.quote.includes('Snapshot Finalized'));
      args = { schemaVersion: 1, declarations: [excerpt], terms: [{ line: excerpt.line, text: 'ledger handoff', kind: 'alias' }] };
    } else {
      assert.equal(name, 'review_instruction');
      assert.equal(evidence.catalogue.service, 'agate-sweep');
      assert.ok(evidence.confluence.includes(preserved));
      args = modelDecision === 'replace' ? { decision: 'replace', ...recommendation } : { decision: 'abstain' };
    }
    return { choices: [{ finish_reason: 'tool_use', message: { role: 'assistant',
      tool_calls: [{ type: 'function', function: { name, arguments: args } }] } }] };
  } } });
  const { handler, rovoTrialEvidence, rovoTrialDraft } = await import('../../src/index.js');
  return {
    records, models, searches,
    invoke: (actor, functionKey, payload) => account.run(actor, () => handler(
      { call: { functionKey, payload }, context: {} }, { principal: { accountId: actor } })),
    async rovo(actor, agent) {
      const reference = agent.prompt.split('Reference: ').at(-1);
      return account.run(actor, async () => {
        const evidence = await rovoTrialEvidence({ reference }, { accountId: actor });
        assert.ok(evidence.confluence.includes(before));
        delivery = undefined;
        const result = await rovoTrialDraft({ reference, ...recommendation }, { accountId: actor });
        assert.equal(result.ok, true);
        assert.ok(delivery);
        return delivery;
      });
    },
    setDecision(value) { modelDecision = value; },
    publish(replacement, retainEvidence) {
      body = guide.body.replace(before, replacement);
      if (!retainEvidence) body = body.replace('<p>' + preserved + '</p>', '');
      version++;
    },
  };
}
