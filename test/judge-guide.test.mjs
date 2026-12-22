import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ticketDecision } from '../src/investigation/ticket-decision.mjs';
import { preparePublicationReview, reviewPublishedReplacement } from '../src/evidence/publication-review.mjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const guide = read('docs/JUDGES.md');
const corpus = JSON.parse(read('data/tarnley/build/corpus.json'));
const blocks = [...guide.matchAll(/```text\r?\n([\s\S]*?)\r?\n```/gu)].map(match => match[1].replaceAll('\r', ''));

function sample(id) {
  const scenario = corpus.scenarios.find(item => item.id === id);
  const issue = corpus.tickets.find(item => item.key === scenario.ticket);
  assert.ok(guide.includes(issue.summary));
  assert.ok(blocks.includes(issue.description.join('\n')), id + ' Jira description');
  return { scenario, issue };
}

test('The judge walkthrough matches the payment, planned and two-team fixtures', () => {
  const { scenario } = sample('S01');
  const [page, , replacement] = blocks;
  const fixture = corpus.pages.find(item => item.id === 's01-runbook');
  const lines = fixture.locked.replace(/<\/(?:p|h2)>/gu, '\n').replace(/<[^>]+>/gu, '').trim();
  assert.equal(page, lines);
  assert.equal(replacement, scenario.proposals[fixture.id].after);
  const planned = sample('S07').issue;
  assert.equal(ticketDecision({ key: planned.key, fields: {
    summary: planned.summary, description: planned.description.join('\n'),
  } }).action, 'ask');
  sample('S09');
  for (const page of corpus.pages.filter(item => item.scenario === 'S09')) {
    assert.ok(guide.includes(page.title));
    for (const line of page.locked.split(/<\/(?:h2|p)>/u)) {
      const text = line.replace(/<[^>]+>/gu, '').trim();
      if (text) assert.ok(guide.includes(text), text);
    }
  }
});

test('The one-page judge example can be confirmed only with the reversal drill intact', () => {
  const { scenario, issue } = sample('S01');
  const draft = scenario.proposals['s01-runbook'];
  const original = corpus.pages.find(item => item.id === 's01-runbook').locked;
  const { baseline } = preparePublicationReview(original, draft, issue.description.join('\n'));
  const check = body => reviewPublishedReplacement(body, draft, baseline).status;
  const edited = original.replace(draft.before, draft.after);
  assert.equal(check(original), 'still_active');
  assert.equal(check(edited), 'ready_for_human_confirmation');
  assert.equal(check(edited.replace('/payments/v1/', '/payments/v2/')), 'insufficient_evidence');
});
