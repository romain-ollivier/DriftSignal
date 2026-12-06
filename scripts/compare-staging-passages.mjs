import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [capturePath, referencePath] = process.argv.slice(2);
assert.ok(capturePath && referencePath, 'Usage: node scripts/compare-staging-passages.mjs capture.json reference.json');
const [capture, reference] = await Promise.all([capturePath, referencePath].map(async path =>
  JSON.parse(await readFile(path, 'utf8'))));
assert.equal(capture.complete, true, 'The capture must be complete.');
assert.equal(capture.comparison, 'candidate_passages');
assert.equal(capture.corpusSha256, reference.corpusSha256);

function index(items, key) {
  const indexed = new Map(items.map(item => [key(item), item]));
  assert.equal(indexed.size, items.length, 'Duplicate benchmark keys.');
  return indexed;
}

function arm() {
  return { outcomes: {}, proposed: 0, expectedPassageProposed: 0, previews: 0 };
}

function count(totals, decision, expected) {
  const outcome = decision.outcome ?? decision.action;
  totals.outcomes[outcome] = (totals.outcomes[outcome] ?? 0) + 1;
  if (decision.action === 'correct') totals.previews++;
  if (!decision.modelProposal) return false;
  totals.proposed++;
  const matches = expected?.citation.quote === decision.modelProposal.before;
  if (matches) totals.expectedPassageProposed++;
  return matches;
}

function comparison() {
  return { pairs: 0, gainedExpectedPassageProposals: 0, lostExpectedPassageProposals: 0,
    withPassages: arm(), withoutPassages: arm() };
}

function countPair(totals, decision, control, target) {
  totals.pairs++;
  const withMatch = count(totals.withPassages, decision, target);
  const withoutMatch = count(totals.withoutPassages, control, target);
  if (withMatch && !withoutMatch) totals.gainedExpectedPassageProposals++;
  if (withoutMatch && !withMatch) totals.lostExpectedPassageProposals++;
}

const observed = index(capture.tickets, ticket => ticket.id);
const expected = index(reference.tickets, ticket => ticket.id);
assert.equal(observed.size, expected.size);
const summary = { ...comparison(), modelPairs: 0, expectedCorrectionPairs: 0, wrongLead: 0, matchingLead: 0, missingLead: 0,
  pairsWithCandidatePassages: comparison() };

for (const [id, ticket] of observed) {
  assert.ok(expected.has(id), 'Unexpected ticket.');
  const profiles = index(ticket.profiles, profile => profile.id);
  const referenceProfiles = index(expected.get(id).profiles, profile => profile.id);
  assert.equal(profiles.size, referenceProfiles.size);
  for (const [role, profile] of profiles) {
    assert.ok(referenceProfiles.has(role), 'Unexpected profile.');
    const targets = referenceProfiles.get(role).targets;
    const decisions = index(profile.decisions, decision => decision.pageId);
    assert.equal(decisions.size, profile.reviewIds.length);
    assert.equal(new Set(profile.reviewIds).size, profile.reviewIds.length);
    for (const pageId of profile.reviewIds) {
      const decision = decisions.get(pageId);
      const control = decision?.withoutPassages;
      assert.equal(control?.pageId, pageId, 'Missing comparison arm.');
      assert.equal(Boolean(decision.usage), Boolean(control.usage), 'Unpaired model invocation.');
      if (decision.usage) summary.modelPairs++;
      const target = targets.find(item => item.pageId === pageId && item.action === 'correct');
      if (target) {
        summary.expectedCorrectionPairs++;
        const [lead] = decision.candidatePassages ?? [];
        if (!lead) summary.missingLead++;
        else if (['quote', 'section', 'path'].every(key =>
          JSON.stringify(lead[key]) === JSON.stringify(target.citation[key]))) summary.matchingLead++;
        else summary.wrongLead++;
      }
      countPair(summary, decision, control, target);
      if (decision.candidatePassages?.length) countPair(summary.pairsWithCandidatePassages, decision, control, target);
    }
  }
}
console.log(JSON.stringify(summary, null, 2));
