import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { adfToText, htmlToPlainText } from '../src/core.mjs';
import { importBundle, runCalibration } from '../scripts/calibration-lot-a.mjs';
import { runPassageCalibration } from '../scripts/calibration-lot-b.mjs';

const corpus = JSON.parse(readFileSync(new URL('../fixtures/lot-a/corpus.json', import.meta.url)));
const annotations = JSON.parse(readFileSync(new URL('./fixtures/lot-a-annotations.json', import.meta.url)));
const pages = new Map(corpus.pages.map(page => [page.id, page]));
const tickets = new Set(corpus.tickets.map(ticket => ticket.id));
const profiles = ['A', 'B'];

function exactSection(body, heading) {
  const marker = '<h2>' + heading + '</h2>';
  const start = body.indexOf(marker);
  assert.notEqual(start, -1, heading);
  return body.slice(start + marker.length).split('<h2>')[0];
}

function assertBatchPublication(body, expectation) {
  const sectionNames = [...new Set(expectation.retains.map(item => item.section))];
  assert.deepEqual(sectionNames, ['Normal operations', 'Daily checklist', 'Manual recovery']);
  for (const { section, quote } of expectation.retains) {
    assert.ok(htmlToPlainText(exactSection(body, section)).includes(quote), section + ': ' + quote);
  }
  // This check describes the authored European batch fixtures, including a paraphrase of the timed instruction.
  const marker = '<h2>Manual recovery</h2>';
  const start = body.indexOf(marker) + marker.length;
  const end = start + exactSection(body, 'Manual recovery').length;
  const activeContent = htmlToPlainText(body.slice(0, start) + body.slice(end));
  assert.equal(/\b0?2:15\s*UTC\b/i.test(activeContent), expectation.expected === 'still-active',
    'Timed instruction outside manual recovery');
}

test('Lot A fixture has 12 unique tickets, 40 unique pages and complete source annotations', () => {
  assert.equal(corpus.tickets.length, 12);
  assert.equal(tickets.size, 12);
  assert.equal(corpus.pages.length, 40);
  assert.equal(pages.size, 40);
  assert.deepEqual(corpus.tickets.map(ticket => ticket.family), [
    ...Array(4).fill('endpoint'), ...Array(4).fill('batch'), ...Array(4).fill('recovery'),
  ]);
  assert.equal(annotations.corpusRevision, corpus.revision);
  assert.equal(annotations.revision, 'A-CAL-1-reviewed-1');
  assert.equal(annotations.cases.length, tickets.size);
  assert.deepEqual(new Set(annotations.cases.map(entry => entry.ticket)), tickets);

  for (const entry of annotations.cases) {
    const target = pages.get(entry.target.page);
    assert.ok(target, entry.ticket);
    const section = exactSection(target.body, entry.target.section);
    assert.ok(htmlToPlainText(section).includes(entry.target.quote), entry.ticket);
    for (const profile of profiles) {
      assert.ok(['replace', 'keep', 'ask'].includes(entry.actions[profile]), entry.ticket);
      if (!(target.readProfiles ?? profiles).includes(profile)) {
        assert.equal(entry.actions[profile], 'ask', entry.ticket);
      }
    }
    if (entry.via) {
      const link = corpus.links.find(edge => edge.from === entry.via && edge.to === target.id);
      assert.ok(link, entry.ticket);
      assert.ok(htmlToPlainText(pages.get(entry.via).body).includes(link.label), entry.ticket);
    }
  }
});

test('Source bundle exports Jira ADF and Confluence storage with separate permissions and excludes expected actions', () => {
  const bundle = importBundle(corpus);
  assert.deepEqual(Object.keys(bundle), [
    'corpusRevision', 'tickets', 'pages', 'links', 'acl', 'publishedVariants',
  ]);
  for (const [index, output] of bundle.tickets.entries()) {
    const input = corpus.tickets[index];
    assert.deepEqual(Object.keys(output), ['logicalId', 'fields']);
    assert.equal(output.logicalId, input.id);
    assert.equal(output.fields.summary, input.summary);
    assert.equal(adfToText(output.fields.description), input.description.join('\n') + '\n');
  }
  for (const [index, output] of bundle.pages.entries()) {
    assert.deepEqual(Object.keys(output), ['logicalId', 'title', 'status', 'body']);
    assert.equal(output.body.representation, 'storage');
    assert.equal(output.body.value, corpus.pages[index].body);
  }
  assert.deepEqual(bundle.acl.filter(item => item.readProfiles.length === 1), [
    { page: 'clearing-private-guide', readProfiles: ['A'] },
  ]);
  assert.ok(bundle.acl.every(item => pages.has(item.page)));
});

test('Published batch variants distinguish a moved active instruction from a complete correction', () => {
  const revisions = new Map(corpus.publishedVariants.map(page => [page.id, page]));
  assert.equal(revisions.size, 2);
  for (const expectation of annotations.publicationChecks) {
    const variant = revisions.get(expectation.version);
    assert.equal(variant.page, 'settlement-eu-guide');
    assertBatchPublication(variant.body, expectation);
  }
  assert.deepEqual(annotations.publicationChecks.map(entry => entry.expected), ['still-active', 'ready-for-review']);
});

test('A rephrased timed checklist is still active and a missing recovery exception blocks review readiness', () => {
  const [partial, complete] = annotations.publicationChecks;
  const partialBody = corpus.publishedVariants.find(variant => variant.id === partial.version).body;
  const completeBody = corpus.publishedVariants.find(variant => variant.id === complete.version).body;
  const original = 'Reconcile at 02:15 UTC.';
  const rephrased = 'Perform production reconciliation at 02:15 UTC.';
  assertBatchPublication(partialBody.replace(original, rephrased), {
    ...partial,
    retains: partial.retains.map(item => item.quote === original ? { ...item, quote: rephrased } : item),
  });
  const reintroduced = completeBody.replace('<h2>Manual recovery</h2>',
    '<table><tbody><tr><td>' + rephrased + '</td></tr></tbody></table><h2>Manual recovery</h2>');
  assert.throws(() => assertBatchPublication(reintroduced, complete), /Timed instruction outside manual recovery/);
  assert.throws(() => assertBatchPublication(completeBody.replace('Retain the 02:15 UTC check.', ''), complete),
    /Manual recovery/);
});

test('Local B1 calibration exposes the narrative and catalogue gaps with denominators by profile', async () => {
  const rows = await runCalibration(corpus, annotations);
  for (const [profile, expectedRead, expectedAccessible] of [['A', 10, 12], ['B', 9, 11]]) {
    const observed = rows.filter(row => row.profile === profile);
    const row = ticket => observed.find(candidate => candidate.ticket === ticket);
    assert.equal(observed.length, 12);
    assert.equal(observed.filter(candidate => candidate.outcome === 'target-read').length, expectedRead);
    assert.equal(observed.filter(candidate => candidate.outcome !== 'outside-profile').length, expectedAccessible);
    assert.equal(row('endpoint-narrative').outcome, 'no-query');
    assert.equal(row('batch-indirect').outcome, 'catalogue-only');
    assert.equal(row('batch-eu').outcome, 'target-read');
    assert.equal(row('endpoint-restricted').outcome, profile === 'A' ? 'target-read' : 'outside-profile');
  }
});

test('Lot B calibration isolates gains at equal budgets and scores only readable targets', async () => {
  const { budget, summary, cases } = await runPassageCalibration(corpus, annotations);
  assert.deepEqual(summary.map(row => [row.variant, row.persona, row.readableTargets, row.pagesFound, row.topThree]), [
    ['b1', 'A', 12, 10, 3], ['b1', 'B', 11, 9, 2],
    ['structured_passages', 'A', 12, 10, 10], ['structured_passages', 'B', 11, 9, 9],
    ['catalogue_hop', 'A', 12, 11, 11], ['catalogue_hop', 'B', 11, 10, 10],
    ['narrative_replay', 'A', 12, 12, 12], ['narrative_replay', 'B', 11, 11, 11],
  ]);
  for (const profile of profiles) {
    const at = (variant, ticket) => cases.find(row => row.variant === variant && row.persona === profile && row.ticket === ticket);
    assert.equal(at('structured_passages', 'batch-indirect').outcome, 'catalogue-only');
    const agate = at('catalogue_hop', 'batch-indirect');
    assert.equal(agate.cataloguePath, true);
    assert.equal(agate.passageRank, 2);
    assert.equal(agate.sectionMatch, true);
    assert.equal(at('catalogue_hop', 'endpoint-narrative').outcome, 'no-query');
    assert.equal(at('narrative_replay', 'endpoint-narrative').passageRank, 1);
    for (const ticket of tickets) {
      const baseline = at('b1', ticket);
      const structured = at('structured_passages', ticket);
      assert.deepEqual([structured.pageRead, structured.cqlCalls, structured.reads],
        [baseline.pageRead, baseline.cqlCalls, baseline.reads]);
    }
  }
  for (const row of cases) {
    assert.ok(row.cqlCalls <= budget.maxCqlCalls && row.directLinks <= budget.maxDirectLinks && row.reads <= budget.readBudget);
    if (row.ticket === 'endpoint-restricted' && row.persona === 'B') {
      assert.equal(row.outcome, 'outside-profile');
      assert.equal(row.passageRank, null);
      assert.equal(row.pageRead, null);
    }
  }
});
