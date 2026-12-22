// Runs the Tarnley Freight acceptance data through the real resolvers and review engine.
// The Atlassian site is simulated: Confluence search is a text match over the pages the
// account may read, and the model returns the expected proposal for the page it is shown,
// so the engine's own checks decide every outcome. Build the data first with
// `python3 data/tarnley/assemble.py`.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { readFileSync } from 'node:fs';
import { automaticReviews } from '../../src/investigation/automatic-review.mjs';

const origin = 'https://tarnley.atlassian.net';
const corpus = JSON.parse(readFileSync(new URL('../../data/tarnley/build/corpus.json', import.meta.url)));
const account = new AsyncLocalStorage();

// Stable numeric identities, as Confluence and Jira would assign them.
const pageNumber = new Map(corpus.pages.map((page, index) => [page.id, String(70001 + index)]));
const pageById = new Map(corpus.pages.map(page => [pageNumber.get(page.id), page]));
const issueId = new Map(corpus.tickets.map((ticket, index) => [ticket.key, String(30001 + index)]));
// Confluence identifies spaces by number in page responses and by key in links and URLs.
const spaceId = new Map([...new Set(corpus.pages.map(page => page.space))].map((key, index) => [key, String(65001 + index)]));

const canReadPage = (actor, page) => !page.restricted || actor === 'finance';
const canReadIssue = (actor, ticket) => actor !== 'restricted' &&
  (ticket.project !== 'FIN' || actor === 'finance');

// Catalogue links are stored as native Confluence page links, as on a real site.
function storage(page) {
  return page.body.replace(/<a href="\{\{page:([\w-]+)\}\}">([^<]+)<\/a>/gu, (_, id, title) =>
    `<ac:link><ri:page ri:space-key="${corpus.pages.find(item => item.id === id).space}" ri:content-title="${title}" ` +
    `ri:version-at-save="1" /><ac:plain-text-link-body><![CDATA[${title}]]></ac:plain-text-link-body></ac:link>`);
}

// The same body in Atlassian Document Format, where a page link is a link mark to the page URL.
function adf(page) {
  const inline = html => html.split(/(<a href="\{\{page:[\w-]+\}\}">[^<]+<\/a>)/u).filter(Boolean).map(part => {
    const link = /<a href="\{\{page:([\w-]+)\}\}">([^<]+)<\/a>/u.exec(part);
    if (!link) return { type: 'text', text: part.replace(/<[^>]+>/gu, '') };
    const target = corpus.pages.find(item => item.id === link[1]);
    return { type: 'text', text: link[2], marks: [{ type: 'link', attrs: {
      href: `${origin}/wiki/spaces/${target.space}/pages/${pageNumber.get(target.id)}` } }] };
  }).filter(node => node.text);
  const content = [...page.body.matchAll(/<(p|h2|h3|li|td|th)>(.*?)<\/\1>/gu)].map(([, tag, html]) => tag.startsWith('h')
    ? { type: 'heading', attrs: { level: Number(tag[1]) }, content: inline(html) }
    : { type: 'paragraph', content: inline(html) });
  return JSON.stringify({ type: 'doc', version: 1, content });
}

function plainText(html) {
  return html.replace(/<[^>]+>/gu, ' ').replace(/&nbsp;/gu, ' ').replace(/\s+/gu, ' ').toLowerCase();
}

// Jira stores a description as one paragraph per line when typed with Enter, and as one paragraph
// with hard breaks after a CSV import or Shift+Enter. Every scenario runs with both.
let descriptionStyle = 'paragraphs';
const adfDescription = lines => descriptionStyle === 'paragraphs'
  ? lines.map(text => ({ type: 'paragraph', content: [{ type: 'text', text }] }))
  : [{ type: 'paragraph', content: lines.flatMap((text, i) => i ? [{ type: 'hardBreak' }, { type: 'text', text }] : [{ type: 'text', text }]) }];

function issueJson(ticket) {
  const id = issueId.get(ticket.key);
  const lines = ticket.description ?? [];
  return {
    id, key: ticket.key, self: origin + '/rest/api/3/issue/' + id,
    fields: {
      summary: ticket.summary,
      description: { version: 1, type: 'doc', content: adfDescription(lines) },
      status: { name: ticket.status }, components: (ticket.components ?? []).map(name => ({ name })),
      updated: (ticket.resolved ?? ticket.created) + 'T12:00:00.000+0000',
    },
  };
}

function pageJson(id, page, format) {
  return {
    id, title: page.title, status: 'current', type: 'page', spaceId: spaceId.get(page.space),
    _links: { base: origin }, version: { number: Math.max(1, page.versions?.length ?? 1) },
    body: format === 'atlas_doc_format'
      ? { atlas_doc_format: { value: adf(page), representation: 'atlas_doc_format' } }
      : { storage: { value: storage(page), representation: 'storage' } },
  };
}

// Real search ranks by text relevance, not by what DriftSignal needs. Replay the ranking the
// production site returned where it was recorded; elsewhere put the scenario pages last.
const recorded = JSON.parse(readFileSync(new URL('../../data/tarnley/search-ranking.json', import.meta.url))).rankings;
const searchRank = (page, term) => recorded[term]
  ? (recorded[term].includes(page.title) ? recorded[term].indexOf(page.title) : recorded[term].length + (page.scenario ? 1 : 0))
  : (page.scenario ? 1 : 0);

const transport = {
  async requestJira(path) {
    const key = new URL(path, origin).pathname.match(/^\/rest\/api\/3\/issue\/([A-Z]+-\d+)$/u)?.[1];
    const ticket = corpus.tickets.find(item => item.key === key);
    if (!ticket || !canReadIssue(account.getStore(), ticket)) return new Response(null, { status: 404 });
    return Response.json(issueJson(ticket));
  },
  async requestConfluence(path) {
    const url = new URL(path, origin);
    const actor = account.getStore();
    if (url.pathname === '/wiki/rest/api/search') {
      const term = /^type=page AND text ~ "([^"]+)"$/u.exec(url.searchParams.get('cql') ?? '')?.[1]?.toLowerCase();
      const limit = Number(url.searchParams.get('limit') ?? 20);
      const hits = !term ? [] : [...pageById].filter(([, page]) => canReadPage(actor, page) &&
        plainText(page.title + ' ' + page.body).includes(term)).sort(([, a], [, b]) => searchRank(a, term) - searchRank(b, term));
      // Like Confluence, each hit carries a highlighted excerpt around the matched text.
      const excerpt = page => {
        const text = plainText(page.body).trim();
        const at = Math.max(0, text.indexOf(term));
        return text.slice(Math.max(0, at - 120), at).trimStart() + '@@@hl@@@' + text.slice(at, at + term.length) +
          '@@@endhl@@@' + text.slice(at + term.length, at + term.length + 180).trimEnd();
      };
      return Response.json({ _links: { base: origin }, results: hits.slice(0, limit)
        .map(([id, page]) => ({ content: { id, type: 'page', title: page.title }, excerpt: excerpt(page) })), totalSize: hits.length,
      start: 0, size: Math.min(hits.length, limit) });
    }
    const id = url.pathname.match(/^\/wiki\/api\/v2\/pages\/(\d+)$/u)?.[1];
    const page = pageById.get(id);
    if (!page) return new Response(null, { status: 404 });
    if (!canReadPage(actor, page)) return new Response(null, { status: 403 });
    return Response.json(pageJson(id, page, url.searchParams.get('body-format')));
  },
};

// The model proposes the expected correction for the page it is shown, or abstains.
const proposals = corpus.scenarios.flatMap(scenario => Object.values(scenario.proposals));
async function chat(request) {
  const name = request.tool_choice.function.name;
  const evidence = JSON.parse(request.messages.at(-1).content);
  let args;
  if (name === 'propose_discovery') {
    const headers = /^(?:service|environment|deployment status|old endpoint|new endpoint)\s*:/iu;
    args = { schemaVersion: 1, declarations: evidence.excerpts.filter(item => !headers.test(item.quote)).slice(0, 4)
      .map(({ line, quote }) => ({ line, quote })), terms: [] };
  } else {
    assert.equal(name, 'review_instruction');
    const match = proposals.find(item => String(evidence.confluence ?? '').includes(item.before) &&
      String(evidence.jira ?? '').includes(item.jiraQuote));
    // model_after replays a wording the production model chose instead of the expected one.
    args = match ? { decision: 'replace', jiraQuote: match.jiraQuote, before: match.before,
      after: match.model_after ?? match.after } : { decision: 'abstain' };
  }
  return { choices: [{ finish_reason: 'tool_use', message: { role: 'assistant',
    tool_calls: [{ type: 'function', function: { name, arguments: args } }] } }] };
}

for (const key of Object.keys(process.env)) if (key.startsWith('DRIFTSIGNAL_')) delete process.env[key];
process.env.DRIFTSIGNAL_DAILY_MODEL_CALLS = '10000';
const records = new Map();
mock.module('@forge/api', { defaultExport: { asUser: () => transport }, namedExports: {
  getAppContext: () => ({ environmentType: 'PRODUCTION', installationAri: { installationId: 'tarnley-installation' } }),
  route: (parts, ...values) => parts.reduce((s, part, i) => s + (i ? encodeURIComponent(values[i - 1]) : '') + part, ''),
} });
mock.module('@forge/kvs', { namedExports: { kvs: {
  getSecret: async key => records.get(key),
  async setSecret(key, value, options) {
    assert.equal(options.keyPolicy, 'FAIL_IF_EXISTS');
    if (records.has(key)) throw new Error('Duplicate secret');
    records.set(key, value);
  },
  get: async key => structuredClone(records.get(key)),
  async set(key, value, options) {
    if (options?.keyPolicy === 'FAIL_IF_EXISTS' && records.has(key)) throw new Error('Duplicate record');
    records.set(key, structuredClone(value));
  },
} } });
mock.module('@forge/realtime', { namedExports: {
  signRealtimeToken: async () => ({ token: 'tarnley-token' }),
  publishGlobal: async () => ({ eventId: 'tarnley-event' }),
} });
mock.module('@forge/llm', { namedExports: { chat } });
const { handler } = await import('../../src/index.js');

const invoke = (actor, functionKey, payload) => account.run(actor, () => handler(
  { call: { functionKey, payload }, context: {} }, { principal: { accountId: actor } }));

async function cardStatus(actor, viewed) {
  const call = async name => {
    const response = await invoke(actor, name, { viewed });
    if (!response?.ok) throw new Error(name + ': ' + (response?.message ?? 'failed'));
    return response.data;
  };
  if (await call('loadReviewPublicationConfirmation')) return { status: 'published' };
  const alignment = await call('checkReviewAlignment');
  if (!alignment.question) return { status: 'up_to_date' };
  if (await call('loadReviewDraft')) return { status: 'saved' };
  const result = await call('suggestReviewDraft');
  if (result.draft) return { status: 'needs_update', draft: result.draft };
  if (result.question) return { status: 'needs_evidence', question: result.question };
  return { status: 'unavailable', reason: result.reason };
}

/** What the Jira panel would show this account for the change. */
async function check(actor, key) {
  const response = await invoke(actor, 'startInvestigation', { issueKey: key, reviewOnly: true });
  if (!response?.ok) return { error: response?.message ?? 'failed', cards: new Map() };
  const report = response.data;
  const eligible = report.documents.filter(doc => doc.reviewable && doc.reviewModel && doc.reviewVerification);
  const cards = new Map();
  for (const doc of automaticReviews(report, eligible)) {
    const page = pageById.get(doc.pageId);
    const viewed = { issueKey: report.issueKey, jiraUpdated: report.jiraUpdated, pageId: doc.pageId,
      pageVersion: doc.contentEvidence?.pageVersion, catalogue: doc.reviewCatalogue, reviewSelection: doc.reviewSelection };
    try {
      cards.set(page.id, await cardStatus(actor, viewed));
    } catch (error) {
      cards.set(page.id, { status: 'error', reason: error.message });
    }
  }
  return { report, cards, found: report.documents.map(doc => pageById.get(doc.pageId)?.id) };
}

const ticketOutcome = { deployment_confirmation_needed: decision => decision?.action === 'ask',
  no_documentation_update: decision => decision?.action === 'none' };

const summary = [];
test.after(() => console.log('\nTarnley acceptance\n' + summary.join('\n')));

for (const style of ['paragraphs', 'line breaks']) for (const scenario of corpus.scenarios) {
  test(`${scenario.id} ${scenario.name} (description in ${style})`, { timeout: 120_000 }, async () => {
    descriptionStyle = style;
    for (const [actor, expected] of Object.entries(scenario.expected)) {
      const result = await check(actor, scenario.ticket);
      const shown = [...result.cards].map(([id, card]) => id + '=' + card.status +
        (card.question || card.reason ? ' (' + (card.question ?? card.reason) + ')' : '')).join(', ') || 'no card';
      summary.push(`${scenario.id} ${actor} [${style}]: ${result.error ?? shown}` +
        (result.report?.ticketDecision ? ` [ticket: ${result.report.ticketDecision.code}]` : '') +
        (process.env.TARNLEY_DEBUG && result.report ? ' coverage=' + JSON.stringify(result.report.coverage) : '') +
        ` | found: ${(result.found ?? []).join(', ') || 'none'}`);
      assert.equal(result.error, undefined, 'the investigation failed');
      for (const [target, outcome] of Object.entries(expected)) {
        if (target === 'ticket') {
          assert.ok(ticketOutcome[outcome](result.report.ticketDecision), `ticket decision for ${actor}`);
        } else if (target === 'coverage' || target === 'leaks') {
          const hidden = corpus.pages.filter(page => page.restricted);
          const text = JSON.stringify(result.report);
          for (const page of hidden) {
            assert.ok(!text.includes(page.title) && !text.includes('"' + pageNumber.get(page.id) + '"'),
              `${page.id} must not reach the ${actor} account`);
          }
        } else if (target === 'decoys') {
          for (const [id, card] of result.cards) {
            if (corpus.pages.find(page => page.id === id)?.role === 'decoy') assert.notEqual(card.status, 'needs_update', id);
          }
        } else if (outcome === 'no_proposal') {
          assert.notEqual(result.cards.get(target)?.status, 'needs_update', target);
        } else {
          const card = result.cards.get(target);
          assert.equal(card?.status, outcome, `${target} for ${actor}`);
          if (outcome === 'needs_update') {
            const proposal = scenario.proposals[target];
            assert.equal(card.draft.before, proposal.before);
            assert.equal(card.draft.after, proposal.after);
          }
        }
      }
      for (const [id, card] of result.cards) {
        const page = corpus.pages.find(item => item.id === id);
        if (page.role === 'decoy') assert.notEqual(card.status, 'needs_update', `decoy ${id} was proposed`);
      }
    }
  });
}
