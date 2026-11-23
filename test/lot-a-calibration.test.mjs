import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { adfToText, htmlToPlainText } from '../src/core.mjs';
import { importBundle, runCalibration } from '../scripts/calibration-lot-a.mjs';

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

test('Lot A fixture has 12 unique tickets, 40 unique pages and complete source annotations', () => {
  assert.equal(corpus.tickets.length, 12);
  assert.equal(tickets.size, 12);
  assert.equal(corpus.pages.length, 40);
  assert.equal(pages.size, 40);
  assert.deepEqual(corpus.tickets.map(ticket => ticket.family), [
    ...Array(4).fill('endpoint'), ...Array(4).fill('batch'), ...Array(4).fill('recovery'),
  ]);
  assert.equal(annotations.corpusRevision, corpus.revision);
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
    for (const item of expectation.retains) {
      assert.ok(htmlToPlainText(exactSection(variant.body, item.section)).includes(item.quote));
    }
    if (expectation.omits) assert.ok(!htmlToPlainText(variant.body).includes(expectation.omits));
  }
  assert.deepEqual(annotations.publicationChecks.map(entry => entry.expected), ['still-active', 'ready-for-review']);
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
