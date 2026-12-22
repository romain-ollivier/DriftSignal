import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { readFileSync } from 'node:fs';
import { mock } from 'node:test';

export const origin = 'https://fixture.atlassian.net';
const corpus = JSON.parse(readFileSync(new URL('../fixtures/lot-a-corpus.json', import.meta.url)));
const cases = {
  agate: {
    ticketId: 'batch-indirect', guideId: 'agate-dependent-guide', key: 'TRIAL-7', viaCatalogue: true,
    before: 'Compare the exported totals at 18:10 UTC.',
    after: 'Compare the exported totals after Snapshot Finalized.',
    preserved: 'Attach the exported file ID to the balancing ticket.',
    alias: 'ledger handoff',
  },
  dispatch: {
    ticketId: 'endpoint-retired', guideId: 'dispatch-runbook', key: 'TRIAL-1',
    before: 'Send dispatch label requests to /dispatch/v1/labels.',
    after: 'Send dispatch label requests to /dispatch/v2/labels.',
    preserved: 'Use /dispatch/v1/labels only in the isolated reversal drill.',
    alias: 'carrier labels',
  },
  restart: {
    ticketId: 'recovery-drain', guideId: 'order-restart-guide', key: 'TRIAL-9',
    before: 'Restart the worker immediately.',
    after: 'Stop intake and wait for the queue depth to reach zero before restarting the worker.',
    preserved: 'Check the queue depth.',
    alias: 'replay worker',
  },
};
const account = new AsyncLocalStorage();

export async function createTenant(caseName, { environmentType = 'STAGING' } = {}) {
  const scenario = cases[caseName];
  const { before, after, preserved, alias, viaCatalogue } = scenario;
  const ticket = corpus.tickets.find(item => item.id === scenario.ticketId);
  const guide = corpus.pages.find(item => item.id === scenario.guideId);
  const catalogue = corpus.pages.find(item => item.id === 'agate-catalogue');
  const title = guide.title;
  const jiraQuote = viaCatalogue ? ticket.description.at(-1) : ticket.description.at(-1).split('. ')[0] + '.';
  const recommendation = { jiraQuote, before, after };
  // This process only imports src/index.js after substituting the external SDKs.
  for (const key of Object.keys(process.env)) if (key.startsWith('DRIFTSIGNAL_') && key !== 'DRIFTSIGNAL_BROWSER') delete process.env[key];
  // Every environment runs without DriftSignal variables, as the distribution link installs it.
  const records = new Map();
  // Model cache entries, daily counters and the installation key, kept apart from review decisions.
  const usage = new Map();
  const secrets = new Map();
  // Page verifications shown to Confluence readers, overwritten by newer versions.
  const pages = new Map();
  const searches = [];
  const models = [];
  let version = 1;
  let body = guide.body;
  let delivery;
  let modelDecision = 'replace';
  let secondGuide = false;
  let secondCatalogue = false;
  const ticketId = '101';
  const issue = { id: ticketId, self: origin + '/rest/api/3/issue/' + ticketId, key: scenario.key,
    fields: { summary: ticket.summary, description: { version: 1, type: 'doc',
      content: ticket.description.map(text => ({ type: 'paragraph', content: [{ type: 'text', text }] })) }, updated: '2026-11-01T12:00:00Z' } };
  function catalogueBody(id) {
    return catalogue.body.replace(title, '<a href="/wiki/pages/' + id + '">' + title + '</a>');
  }
  const transport = {
    async requestJira(path) {
      assert.equal(new URL(path, origin).pathname, '/rest/api/3/issue/' + scenario.key);
      return Response.json(issue);
    },
    async requestConfluence(path) {
      const url = new URL(path, origin);
      if (url.pathname === '/wiki/rest/api/search') {
        const cql = url.searchParams.get('cql');
        searches.push(cql);
        const match = /^type=page AND text ~ "([^"]+)"$/.exec(cql);
        // Ordinary guides are indexed by the Jira service. The Agate guide is reachable only by its catalogue.
        const service = ticket.description[0].slice('Service: '.length);
        const indexed = match && [service, alias].includes(match[1]);
        const ids = !indexed ? [] : !viaCatalogue ? secondGuide ? ['52', '54'] : ['52'] : secondCatalogue ? ['51', '61'] : ['51'];
        return Response.json({ _links: { base: origin }, results: ids.map(id =>
          ({ content: { id, title: viaCatalogue ? catalogue.title : title } })) });
      }
      const id = url.pathname.match(/^\/wiki\/api\/v2\/pages\/(51|52|54|61|62)$/)?.[1];
      assert.ok(id);
      if (id === '54') {
        if (account.getStore() === 'B') return new Response(null, { status: 403 });
        return Response.json({ id, title: 'Second dispatch guide', status: 'current', type: 'page',
          _links: { base: origin }, version: { number: 1 }, body: { storage: { value: guide.body } } });
      }
      if (id === '52' && account.getStore() === 'B') return new Response(null, { status: 403 });
      const isGuide = id.endsWith('2');
      return Response.json({ id, title: isGuide ? title : catalogue.title, status: 'current', type: 'page',
        _links: { base: origin }, version: { number: isGuide ? version : 1 },
        body: { storage: { value: isGuide ? body : catalogueBody(id === '51' ? '52' : '62') } } });
    },
  };
  mock.module('@forge/api', { defaultExport: { asUser: () => transport }, namedExports: {
    getAppContext: () => ({ environmentType, installationAri: { installationId: 'fixture-installation' } }),
    route: (parts, ...values) => parts.reduce((s, part, i) => s + (i ? encodeURIComponent(values[i - 1]) : '') + part, ''),
  } });
  mock.module('@forge/kvs', { namedExports: { kvs: {
    getSecret: async key => secrets.get(key),
    async setSecret(key, value, options) {
      assert.equal(options.keyPolicy, 'FAIL_IF_EXISTS');
      if (secrets.has(key)) throw new Error('Duplicate secret');
      secrets.set(key, value);
    },
    get: async key => (key.startsWith('review:page:') ? pages
      : key.startsWith('driftsignal:model-') || key.startsWith('driftsignal:review-seal:') ? usage : records).get(key),
    async set(key, value, options) {
      if (key.startsWith('review:page:')) {
        assert.equal(options, undefined);
        pages.set(key, structuredClone(value));
        return;
      }
      if (key.startsWith('driftsignal:model-')) {
        const slot = /^driftsignal:model-calls:[^:]+:[0-9]+$/u.test(key);
        assert.equal(options.keyPolicy, slot ? 'FAIL_IF_EXISTS' : undefined);
        if (slot && usage.has(key)) throw new Error('Duplicate reservation');
        assert.equal(options.ttl.unit, 'DAYS');
        usage.set(key, structuredClone(value));
        return;
      }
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
      const excerpt = evidence.excerpts.find(item => item.quote.includes(jiraQuote));
      args = { schemaVersion: 1, declarations: [excerpt], terms: [{ line: excerpt.line, text: alias, kind: 'alias' }] };
    } else {
      assert.equal(name, 'review_instruction');
      if (viaCatalogue) assert.equal(evidence.catalogue.service, 'agate-sweep');
      else assert.equal(evidence.catalogue, undefined);
      assert.ok(evidence.jira.includes(jiraQuote));
      assert.ok(evidence.confluence.includes(before));
      assert.ok(evidence.confluence.includes(preserved));
      args = modelDecision === 'replace' ? { decision: 'replace', ...recommendation } : { decision: 'abstain' };
    }
    return { choices: [{ finish_reason: 'tool_use', message: { role: 'assistant',
      tool_calls: [{ type: 'function', function: { name, arguments: args } }] } }] };
  } } });
  const { handler, reviewEvidence, reviewDraft, bylineDetails } = await import('../../src/index.js');
  return {
    scenario, title, records, usage, secrets, pages, models, searches,
    byline: (actor, pageId) => account.run(actor, () => bylineDetails(
      { extension: { type: 'confluence:contentBylineItem', content: { id: pageId, type: 'page' } } },
      { principal: { accountId: actor } })),
    invoke: (actor, functionKey, payload) => account.run(actor, () => handler(
      { call: { functionKey, payload }, context: {} }, { principal: { accountId: actor } })),
    async rovo(actor, agent) {
      const reference = agent.prompt.split('Reference: ').at(-1);
      return account.run(actor, async () => {
        const evidence = await reviewEvidence({ reference }, { accountId: actor });
        assert.ok(evidence.confluence.includes(before));
        delivery = undefined;
        const result = await reviewDraft({ reference, ...recommendation }, { accountId: actor });
        assert.equal(result.ok, true);
        assert.ok(delivery);
        return delivery;
      });
    },
    setDecision(value) { modelDecision = value; },
    setDescription(description, summary = issue.fields.summary) {
      issue.fields.summary = summary;
      issue.fields.description = { version: 1, type: 'doc',
        content: description.map(text => ({ type: 'paragraph', content: [{ type: 'text', text }] })) };
    },
    enableSecondGuide() { secondGuide = true; },
    setSecondCatalogue(value) { secondCatalogue = value; },
    publish(replacement, retainEvidence) {
      body = guide.body.replace(before, replacement);
      if (!retainEvidence) body = body.replace(preserved, '');
      version++;
    },
  };
}
