import test from 'node:test';
import assert from 'node:assert/strict';
import { profileJiraChange } from '../src/discovery/change-profiler.mjs';
import { planDiscoveryQueries } from '../src/discovery/query-planner.mjs';
import { addNarrativeQueries, profileNarrative } from '../src/discovery/narrative-profile.mjs';
import { createNarrativeProposer } from '../src/discovery/narrative-forge.mjs';
import { cqlFromIntent, normalizeCqlResponse } from '../src/discovery/confluence-cql.mjs';
import { runInvestigation } from '../src/investigation/run-investigation.mjs';
import { rankForRead } from '../src/discovery/read-priority.mjs';
import { sourceQuote } from '../src/evidence/source-quotes.mjs';

const siteId = 'https://fixture.atlassian.net';
const issue = { key: 'FIX-9', fields: { description: [
  'Service: atlas-export',
  'Environment: production',
  'Old endpoint: /entries/v1',
  'New endpoint: /entries/v2',
  'Retire route V1 from normal traffic in EU.',
].join('\n') } };
const profile = profileJiraChange(issue);
const base = planDiscoveryQueries(profile, { maxCqlQueries: 4 });

test('apostrophe-only grounding restores the source and refuses ambiguous or reconstructed quotes', async () => {
  assert.equal(sourceQuote('At the East agency’s desk, keep the archive.', "East agency's desk"), 'East agency’s desk');
  assert.equal(sourceQuote("At the East agency's desk", 'East agency’s desk'), "East agency's desk");
  assert.equal(sourceQuote('agency’s desk, agency’s desk', "agency's desk"), null);
  assert.equal(sourceQuote('The East agency’s desk stays open. Exception. Keep the archive.', "The East agency's desk stays open. Keep the archive."), null);
  assert.equal(sourceQuote('Command ‘enable’', "Command 'enable'"), null);

  const text = 'For the East desk, wait for the agency’s audit receipt.';
  const jira = { ...issue, fields: { description: 'Service: mast-export\n' + text } };
  const result = await profileNarrative(jira, async () => ({
    declarations: [{ line: 2, quote: text.replaceAll('’', "'") }],
    impacts: [{ kind: 'nominal', line: 2, instruction: { line: 2, text: "wait for the agency's audit receipt" }, searchTerms: ['audit receipt'] }],
  }), { planImpacts: true });
  assert.deepEqual(result.declarations, [{ line: 2, quote: text }]);
  assert.deepEqual(result.impacts[0].instruction, { line: 2, text: 'wait for the agency’s audit receipt' });
});

test('the model proposes distinct search hypotheses from intact Jira lines within the query cap', async () => {
  const model = createNarrativeProposer({ model: 'fixture', planImpacts: true, async chat(request) {
    const schema = request.tools[0].function.parameters;
    assert.deepEqual(schema.required, ['declarations', 'impacts']);
    assert.deepEqual(Object.keys(schema.properties), ['declarations', 'impacts']);
    const { excerpts, changeLines } = JSON.parse(request.messages[1].content);
    assert.deepEqual(changeLines, [5]);
    const proposal = {
      declarations: [excerpts[2], excerpts[4]],
      impacts: [
        { kind: 'nominal', line: 5, instruction: { line: 3, text: '/entries/v1' },
          scope: { line: 5, text: 'EU' }, searchTerms: ['normal procedure'] },
        { kind: 'exception', line: 5, searchTerms: ['rollback guide'] },
        { kind: 'nominal', line: 5, scope: { line: 5, text: 'US' }, searchTerms: ['fiction'] },
      ],
    };
    return { choices: [{ message: { tool_calls: [{ function: {
      name: request.tool_choice.function.name, arguments: JSON.stringify(proposal),
    } }] } }] };
  } });
  const narrative = await profileNarrative(issue, model, { planImpacts: true });
  const plan = addNarrativeQueries(base, narrative);
  assert.deepEqual(narrative.impacts.map(impact => [impact.kind, impact.scope?.text]), [
    ['nominal', 'EU'], ['exception', undefined],
  ]);
  assert.equal(narrative.declarations.at(-1).quote, 'Retire route V1 from normal traffic in EU.');
  assert.deepEqual(plan.queries.map(query => query.searchText),
    ['atlas-export', '/entries/v1', 'normal procedure', 'rollback guide']);
  assert.equal(plan.coverage.omittedStructuredQueries, 1);
  assert.equal(cqlFromIntent(plan.queries[2]), 'type=page AND text ~ "normal procedure"');
});

test('surplus model suggestions stay bounded and an altered Jira quote cannot ground a search', async () => {
  const narrative = await profileNarrative(issue, async ({ excerpts }) => ({
    schemaVersion: '1',
    declarations: [excerpts[4], excerpts[0], excerpts[1], excerpts[2], excerpts[3]],
    impacts: [
      { kind: 'nominal', line: 5, searchTerms: ['normal traffic', 'normal operations', 'old lane', 'surplus term'] },
      { kind: 'exception', line: 5, searchTerms: ['rollback'] },
      { kind: 'nominal', line: 4, searchTerms: ['out of bounds declaration'] },
      { kind: 'exception', line: 5, searchTerms: ['out of bounds impact'] },
    ],
  }), { planImpacts: true });
  assert.equal(narrative.status, 'ready');
  assert.equal(narrative.declarations.length, 4);
  assert.deepEqual(narrative.impacts.map(impact => impact.terms),
    [['normal traffic', 'normal operations', 'old lane'], ['rollback']]);

  const invented = await profileNarrative(issue, async () => ({
    declarations: [{ line: 5, quote: 'Retire route V1 from all traffic.' }],
    impacts: [{ kind: 'nominal', line: 5, searchTerms: ['invented term'] }],
  }), { planImpacts: true });
  assert.equal(invented.status, 'no_verified_proposals');
  assert.deepEqual(addNarrativeQueries(base, invented).queries, base.queries);
});

test('an unavailable model keeps the structured plan', async () => {
  const narrative = await profileNarrative(issue, async () => { throw new Error('Unavailable'); }, { planImpacts: true });
  assert.equal(narrative.status, 'unavailable');
  assert.deepEqual(addNarrativeQueries(base, narrative).queries, base.queries);
});

test('structured headers cannot take impact query slots when Jira describes the change', async () => {
  const narrative = await profileNarrative(issue, async ({ excerpts, changeLines }) => ({
    declarations: excerpts,
    impacts: [
      { kind: 'nominal', line: 1, searchTerms: ['atlas-export operating guide'] },
      { kind: 'exception', line: changeLines[0], searchTerms: ['rollback'] },
    ],
    terms: [{ line: 2, kind: 'alias', text: 'ordinary production' }],
  }), { planImpacts: true });
  assert.equal(narrative.changeLineCount, 1);
  assert.equal(narrative.declarations.some(source => source.line === 5), true);
  assert.deepEqual(narrative.impacts.map(impact => impact.line), [5]);
  assert.deepEqual(addNarrativeQueries(base, narrative).queries.map(query => query.searchText),
    ['atlas-export', '/entries/v1', 'rollback', '/entries/v2']);

  const headerOnly = { ...issue, fields: { description: 'Service: atlas-export\nEnvironment: production' } };
  const fallback = await profileNarrative(headerOnly, async ({ excerpts, changeLines }) => {
    assert.deepEqual(changeLines, []);
    return { declarations: [excerpts[0]], impacts: [
      { kind: 'nominal', line: 1, searchTerms: ['exports runbook'] },
    ] };
  }, { planImpacts: true });
  assert.equal(fallback.impacts.length, 1);
});

test('model diagnostics distinguish timeout, request and response failures without recording model text', async () => {
  const diagnostics = [];
  async function run(chat, timeoutMs = 1000) {
    const propose = createNarrativeProposer({ model: 'fixture', chat, timeoutMs, planImpacts: true,
      onDiagnostic: details => diagnostics.push(details) });
    return profileNarrative(issue, propose, { planImpacts: true });
  }
  const timeout = await run(() => new Promise(() => {}), 1);
  const failure = await run(async () => { throw Object.assign(new Error('private provider text'), { status: 429 }); });
  const argumentsError = await run(async () => ({ choices: [{ finish_reason: 'length', message: { tool_calls: [
    { function: { name: 'propose_discovery', arguments: 'private invalid argument' } },
  ] } }] }));
  const schemaError = await run(async () => ({ choices: [{ finish_reason: 'tool_use', message: { tool_calls: [
    { function: { name: 'propose_discovery', arguments: '{"private":"unexpected model content"}' } },
  ] } }] }));
  assert.deepEqual([timeout.status, failure.status, argumentsError.status, schemaError.status],
    ['unavailable', 'unavailable', 'invalid_response', 'invalid_response']);
  assert.deepEqual(diagnostics.map(({ phase }) => phase), ['timeout', 'request', 'arguments', 'decoded']);
  assert.equal(diagnostics[1].status, 429);
  assert.equal(diagnostics[2].finish, 'length');
  assert.equal(argumentsError.rejection, 'missing_proposal');
  assert.equal(schemaError.rejection, 'declarations_type');
  assert.doesNotMatch(JSON.stringify(diagnostics), /private|unexpected|DSVOL|FIX-9/);
});

test('numbered copies share early slots while distinct operational titles remain selectable', () => {
  const copies = Array.from({ length: 12 }, (_, index) => ({
    title: 'atlas-export – Operator guide EU-' + (4200 + index),
  }));
  const otherRegion = { title: 'atlas-export – Operator guide US-4200' };
  const neutralTitle = { title: 'atlas-export – Entry checks' };
  const candidates = [...copies, otherRegion, neutralTitle];
  const excerpts = new Map(candidates.map(candidate => [candidate, ['Use /entries/v1.']]));
  assert.deepEqual(rankForRead(candidates, excerpts, { profile }),
    [...copies.slice(0, 2), otherRegion, neutralTitle, ...copies.slice(2)]);
  assert.deepEqual(rankForRead(copies, excerpts, { profile }), copies);
});

test('ranking inspects deep hits, reserves room for distinct guides and withholds search excerpts', async () => {
  const narrative = await profileNarrative(issue, async ({ excerpts }) => ({
    schemaVersion: 1, declarations: [excerpts[2], excerpts[4]], terms: [], impacts: [
      { kind: 'nominal', line: 5, instruction: { line: 3, text: '/entries/v1' },
        scope: { line: 5, text: 'EU' }, searchTerms: ['normal traffic'] },
      { kind: 'exception', line: 5, searchTerms: ['rollback'] },
    ],
  }), { planImpacts: true });
  const hits = Array.from({ length: 50 }, (_, index) => ({
    content: { id: String(index + 1), title: 'Network journal ' + index },
    excerpt: '<b>atlas-export-canary</b> uses /entries/v1 on QA.',
  }));
  hits[47] = { content: { id: '48', title: 'Regional recovery' },
    excerpt: 'Rollback for atlas-export. <b>Waiver</b> active for EU.' };
  hits[48] = { content: { id: '49', title: 'Entry checks' },
    excerpt: '@@@hl@@@atlas-export@@@endhl@@@: use /entries/v1. Normal traffic.' };
  hits[49] = { content: { id: '50', title: 'Guide atlas-export' },
    excerpt: 'Normal traffic in staging only. Use /entries/v1.' };
  const attempts = [];
  const { report, retrieval } = await runInvestigation({
    issue, profile, plan: addNarrativeQueries(base, narrative), narrative,
    options: { maxCqlCalls: 4, searchLimit: 50, readBudget: 10,
      readPriority: { profile, impacts: narrative.impacts } },
    gateway: {
      async searchConfluence(_query, { limit }) {
        return normalizeCqlResponse({ _links: { base: siteId }, results: hits }, limit);
      },
      async readPage(id) {
        attempts.push(id);
        if (id === '48') throw new Error('Source unavailable');
        return { id, status: 'current', version: { number: 3 },
          body: { storage: { value: '<p>Use /entries/v1 for atlas-export.</p>' } } };
      },
    },
  });
  assert.equal(retrieval.coverage.uniqueCandidates, 50);
  assert.equal(retrieval.coverage.cqlCallsAttempted, 4);
  assert.equal(attempts.length, 10);
  assert.deepEqual(attempts.slice(0, 2), ['49', '48']);
  const allowed = report.documents.find(document => document.pageId === '49');
  assert.equal(allowed?.contentEvidence.pageVersion, 3);
  assert.equal(allowed?.contentEvidence.passages[0].quote, 'Use /entries/v1 for atlas-export.');
  assert.equal(report.documents.some(document => document.pageId === '48'), false);
  assert.doesNotMatch(JSON.stringify({ report, retrieval }), /Waiver|@@@hl@@@|Regional recovery/);
});
