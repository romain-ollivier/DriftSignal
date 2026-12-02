import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateIntelligence } from '../scripts/benchmark-intelligence.mjs';
import { replayIntelligenceRetrieval } from '../scripts/replay-intelligence-retrieval.mjs';

const origin = 'https://fixture.atlassian.net';
const budget = { queryLimit: 4, readLimit: 10, hitLimit: 50, directLinkLimit: 2 };
const corpusSha256 = 'a'.repeat(64);

const jiraQuote = 'Wait for the ledger snapshot before comparison.';
const issue = { key: 'TRIAL-12', self: origin + '/rest/api/3/issue/120',
  fields: { description: 'Service: transport-ledger\n' + jiraQuote, updated: '2026-11-11T10:00:00Z' } };
const proposal = term => ({ declarations: [{ line: 2, quote: jiraQuote }],
  impacts: [{ kind: 'nominal', line: 2, searchTerms: [term] }] });
const query = term => 'type=page AND text ~ "' + term + '"';
const title = 'Ledger handoff guide';
const quote = 'Wait for the ledger snapshot.';
const page = { id: '42', title, status: 'current', type: 'page', version: { number: 3 },
  _links: { base: origin }, body: { storage: { value: '<h2>Normal operations</h2><p>' + quote + '</p>' } } };
const search = results => ({ limit: 50, results });

const ticket = {
  id: 'case-1', issue, referenceProposal: proposal('ledger snapshot'), modelProposal: proposal('billing handoff'),
  profiles: [{ id: 'A', siteOrigin: origin, rightsSnapshot: 'profile-a-v1', searchSnapshot: 'cql-v1',
    pages: { 42: page },
    searches: {
      [query('transport-ledger')]: search([]),
      [query('ledger snapshot')]: search([{ id: '42', title }]),
      [query('billing handoff')]: search([]),
    } }],
};
const citation = { quote, section: ['Normal operations'], version: 3 };

test('paired search replays the actual discovery engine with a shared immutable gateway and rejects missing captures', async () => {
  const { profiles: [trace], verifiedImpacts } = await replayIntelligenceRetrieval(ticket, budget);
  assert.equal(verifiedImpacts[0].line, 2);
  assert.deepEqual(trace.reference.readIds, ['42']);
  assert.deepEqual(trace.model.readIds, []);
  assert.equal(trace.reference.citations[0].version, 3);
  assert.equal(trace.reference.searchSnapshot, trace.model.searchSnapshot);
  const missing = structuredClone(ticket);
  delete missing.profiles[0].searches[query('billing handoff')];
  await assert.rejects(replayIntelligenceRetrieval(missing, budget), /model replay has 1 uncaptured/);
});

test('product score separates a missed guide, invented impact, changed scope and incorrect decision', async () => {
  const { profiles: [trace] } = await replayIntelligenceRetrieval(ticket, budget);
  const reference = { schemaVersion: 1, corpusSha256, tickets: [
    { id: ticket.id, family: 'batch', impacts: [{ id: 'i1', scope: 'production', oldState: 'clock' }],
      profiles: [{ id: 'A', targets: [{ pageId: '42', citation, action: 'correct', preserve: ['file identifier'] }] }] },
    { id: 'case-2', family: 'batch', impacts: [], profiles: [{ id: 'A', targets: [], ticketAction: 'none' }] },
  ], pairs: [{ base: ticket.id, variant: 'case-2', kind: 'semantic_contrast' }] };
  const absence = { ...trace.model, complete: true, shownIds: [], decisions: [], ticketAction: 'none' };
  const capture = { schemaVersion: 1, corpusSha256, tickets: [
    { id: ticket.id, impacts: [{ expectedId: 'i1', scope: 'staging' }, { expectedId: null }],
      profiles: [{ ...trace,
        reference: { ...trace.reference, shownIds: ['42'],
          decisions: [{ pageId: '42', action: 'correct', correctionCorrect: true, preserved: ['file identifier'] }] },
        model: { ...trace.model, shownIds: [], decisions: [] } }] },
    { id: 'case-2', impacts: [], profiles: [{ id: 'A', reference: absence,
      model: { ...absence, ticketAction: 'ask', askedFor: ['scope'] } }] },
  ] };
  const measured = evaluateIntelligence(reference, capture);
  assert.equal(measured.understanding.impactRecall.fraction, 1);
  assert.equal(measured.understanding.invented, 1);
  assert.equal(measured.understanding.facts.scope.accuracy.fraction, 0);
  assert.equal(measured.understanding.facts.oldState.measured, 0);
  assert.equal(measured.passes.reference.aggregate.correctAcrossAllAccessibleImpacts.fraction, 1);
  assert.equal(measured.passes.model.aggregate.correctAcrossAllAccessibleImpacts.fraction, 0);
  assert.equal(measured.passes.model.aggregate.losses.search, 1);
  assert.equal(measured.passes.model.aggregate.excessiveAbstentions, 1);
  assert.equal(measured.adaptability.semantic_contrast.fraction, 0);
  capture.tickets[0].profiles[0].model.rightsSnapshot = 'other';
  assert.throws(() => evaluateIntelligence(reference, capture), /share rights/);
});
