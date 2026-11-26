import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateA01 } from '../scripts/evaluate-a01.mjs';

const corpus = JSON.parse(readFileSync(new URL('../fixtures/lot-a/corpus.json', import.meta.url)));
const dispatch = corpus.tickets.find(ticket => ticket.id === 'endpoint-retired');
const batch = corpus.tickets.find(ticket => ticket.id === 'batch-start');
const check = { kind: 'batch_check', text: 'Check the export files.' };
const take = (page, heading, quote) => ({ page, version: 1, section: heading ? [heading] : [], quote });
const operatorGuide = take('dispatch-runbook', 'Normal operations', 'Send dispatch label requests to /dispatch/v1/labels.');
const rehearsal = take('dispatch-runbook', 'Reversal drill', 'Use /dispatch/v1/labels only in the isolated reversal drill.');
const archive = take('dispatch-api-archive', 'Historical notes', 'The 2025 client contract used /dispatch/v1/labels before the carrier cutover.');
const exportGuide = take('settlement-archive-guide', 'Operator check', 'Verify the export files at 02:45 UTC.');
const privateMarker = 'Treasury witness 71593';

function evaluationFixture() {
  const pages = corpus.pages.filter(page => /^(dispatch-|settlement-archive-)/u.test(page.id));
  pages.push(
    { id: 'dispatch-witness', title: 'Label delivery checks', body: '<p>Service: waybill-edge</p><p>Check the carrier "response" after label submission.</p>' },
    { id: 'archive-witness', title: 'Batch checksums', body: '<p>Service: settlement-archive</p><p>Verify the checksums at 04:00 UTC.</p>' },
    { id: 'dispatch-restricted', title: privateMarker, body: `<p>Service: waybill-edge</p><p>${privateMarker}</p>`, readProfiles: ['A'] },
  );
  const input = {
    tickets: [{ ...dispatch, request: { kind: 'production' } }, { ...batch, request: check },
      { ...batch, id: 'archive-completion', request: { ...check, kind: 'batch_completion' } }],
    pages: pages.map(page => ({ version: 1, readProfiles: ['A', 'B'], ...page })),
    links: [],
  };
  const source = JSON.stringify(input);
  const endpoint = {
    question: false, first: true, target: operatorGuide, exceptions: [rehearsal], historical: [archive],
    credibleCandidates: ['dispatch-runbook', 'dispatch-api-archive', 'dispatch-catalogue', 'dispatch-witness'],
  };
  const exports = {
    question: false, first: true, target: exportGuide,
    credibleCandidates: ['settlement-archive-guide', 'settlement-archive-calendar', 'settlement-archive-baseline', 'archive-witness'],
  };
  const labels = {
    sourceSha256: createHash('sha256').update(source).digest('hex'),
    cases: [
      { ticket: dispatch.id, profiles: { A: { ...endpoint }, B: { ...endpoint, privateMarkers: [privateMarker] } } },
      { ticket: batch.id, profiles: { A: { ...exports }, B: { ...exports } } },
      { ticket: 'archive-completion', profiles: { A: { question: true }, B: { question: true } } },
    ],
  };
  return { input, source, labels };
}

test('A01 independent scorer compares the same versions and prints only aggregate outcomes', async () => {
  const { source, labels } = evaluationFixture();
  const report = await evaluateA01(source, () => labels);
  assert.equal(report.result, 'passed');
  assert.equal(report.sourceSha256, labels.sourceSha256);
  for (const counts of Object.values(report.byProfile)) {
    assert.equal(counts.comparisons, 9);
    assert.equal(counts.readTargets, 6);
    assert.equal(counts.budgetViolations, 0);
    assert.equal(counts.readSetMismatches, 0);
    assert.equal(counts.observedExceptions, 3);
    assert.equal(counts.observedHistorical, 3);
    assert.equal(counts.questionsExpected, 3);
    assert.equal(counts.variants.applicability.topOne, 6);
    assert.equal(counts.topThreeLosses, 0);
  }
  assert.equal(report.byProfile.B.privacyComparisons, 3);
  assert.doesNotMatch(JSON.stringify(report), /dispatch-runbook|settlement-archive|Treasury witness|dispatch\/v1\/labels/);
});

test('A01 independent scorer reports guard failures and distinguishes untested coverage', async () => {
  const { source, labels } = evaluationFixture();
  delete labels.cases[0].profiles.B.privateMarkers;
  assert.equal((await evaluateA01(source, () => labels)).result, 'incomplete');

  const view = labels.cases[0].profiles.B;
  view.target = archive;
  view.question = true;
  view.exceptions = [operatorGuide];
  view.historical = [operatorGuide];
  view.privateMarkers = ['carrier "response"'];
  const report = await evaluateA01(source, () => labels);
  assert.equal(report.result, 'failed');
  for (const key of ['firstFailures', 'questionMismatches', 'lostExceptions', 'historicalPromotions', 'disclosureFindings']) {
    assert.equal(report.byProfile.B[key], 3, key);
  }
});

test('A01 independent scorer refuses stale annotations and never loads them for an invalid source', async () => {
  const { input, source, labels } = evaluationFixture();
  await assert.rejects(evaluateA01(source + '\n', () => labels), /fingerprint differs/);
  labels.cases[0].profiles.A.target = { ...operatorGuide, version: 2 };
  await assert.rejects(evaluateA01(source, () => labels), /versioned source/);
  labels.cases[0].profiles.A.target = { ...operatorGuide, section: ['Reversal drill'] };
  await assert.rejects(evaluateA01(source, () => labels), /exact source passage and section/);
  input.pages[0].readProfiles = undefined;
  let labelsOpened = false;
  await assert.rejects(evaluateA01(JSON.stringify(input), () => { labelsOpened = true; return labels; }), /explicit profile rights/);
  assert.equal(labelsOpened, false);
});

test('A01 independent scorer detects a cited passage dropping out of the top three', async () => {
  const { input, labels } = evaluationFixture();
  for (const hour of ['05', '06', '07']) {
    input.pages.push({ id: `another-check-${hour}`, title: `Exports check ${hour}`, version: 1, readProfiles: ['A', 'B'],
      body: `<p>Service: settlement-archive</p><h2>Operator check</h2><p>Verify the export files at ${hour}:00 UTC.</p>` });
  }
  const source = JSON.stringify(input);
  labels.sourceSha256 = createHash('sha256').update(source).digest('hex');
  const calendar = take('settlement-archive-calendar', null,
    'settlement-archive starts at 04:00 UTC. This page lists the start slot and ownership.');
  for (const profile of ['A', 'B']) {
    labels.cases[1].profiles[profile].target = calendar;
    labels.cases[1].profiles[profile].first = false;
  }
  const report = await evaluateA01(source, () => labels);
  assert.equal(report.result, 'failed');
  for (const counts of Object.values(report.byProfile)) {
    assert.equal(counts.topThreeLosses, 3);
    assert.equal(counts.firstFailures, 0);
  }
});

test('A01 CLI accepts separate UTF-8 files and emits aggregate JSON', t => {
  const { source, labels } = evaluationFixture();
  const directory = mkdtempSync(join(tmpdir(), 'driftsignal-a01-'));
  const sourcePath = join(directory, 'sources.json');
  const labelPath = join(directory, 'annotations.json');
  t.after(() => { unlinkSync(sourcePath); unlinkSync(labelPath); rmdirSync(directory); });
  const encodedSource = '\uFEFF' + source;
  labels.sourceSha256 = createHash('sha256').update(encodedSource).digest('hex').toUpperCase();
  writeFileSync(sourcePath, encodedSource);
  writeFileSync(labelPath, '\uFEFF' + JSON.stringify(labels));
  const script = fileURLToPath(new URL('../scripts/evaluate-a01.mjs', import.meta.url));
  const run = spawnSync(process.execPath, [script, sourcePath, labelPath], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(JSON.parse(run.stdout).result, 'passed');
  assert.doesNotMatch(run.stdout, /dispatch-runbook|Treasury witness|Verify the export files/);
});
