import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright-core';

const ui = fileURLToPath(new URL('../../static/app/', import.meta.url));
const { build } = createRequire(join(ui, 'package.json'))('vite');

test('staging capture checks the source digest and exports both arms of a guide review', async t => {
  const dist = await mkdtemp(join(tmpdir(), 'driftsignal-intelligence-browser-'));
  t.after(() => rm(dist, { recursive: true, force: true }));
  await build({ root: ui, configFile: false, base: './', logLevel: 'error',
    resolve: { alias: { '@forge/bridge': fileURLToPath(new URL('./bridge.mjs', import.meta.url)) } },
    build: { outDir: dist } });
  const executablePath = process.env.DRIFTSIGNAL_BROWSER ||
    ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(path => existsSync(path));
  const browser = await chromium.launch({ executablePath });
  t.after(() => browser.close());
  const panel = await browser.newPage();
  const calls = [];
  const corpus = JSON.stringify({ tickets: Array.from({ length: 40 }, (_, i) => ({ id: 'CASE-' + (i + 1) })) });
  const corpusSha256 = createHash('sha256').update(corpus).digest('hex');
  await panel.exposeFunction('testIssueKey', () => 'DSSTG-22');
  const metadata = { corpusSha256, comparison: 'candidate_passages' };
  const proposal = { schemaVersion: 1, declarations: [], terms: [], impacts: [] };
  await panel.exposeFunction('testInvoke', (name, payload) => {
    calls.push([name, payload.phase, ...(payload.variant ? [payload.variant] : [])]);
    if (payload.phase === 'status') return { ok: true, metadata };
    if (payload.id !== 'CASE-1') return { ok: false };
    if (payload.phase === 'discovery') return {
      ok: true, metadata, data: { proposal, profiles: [{ id: 'A', reviewIds: ['2'] }] },
    };
    assert.deepEqual(payload.discoveryProposal, proposal);
    return {
      ok: true, metadata, data: { pageId: '2', action: 'ask', usage: { durationMs: 2 },
        ...(payload.variant === 'with_passages' ? { candidatePassages: [] } : {}) },
    };
  });
  await panel.route('**/*', async route => {
    const url = new URL(route.request().url());
    const path = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    if (url.origin !== 'http://localhost:48132' || !/^(?:index\.html|assets\/[\w.-]+)$/u.test(path)) return route.abort();
    const contentType = path.endsWith('.html') ? 'text/html' : path.endsWith('.js') ? 'application/javascript' : 'text/css';
    return route.fulfill({ body: await readFile(join(dist, path)), contentType });
  });
  await panel.goto('http://localhost:48132/');
  await panel.getByRole('heading', { name: 'Staging intelligence capture' }).waitFor();
  const file = panel.getByLabel('Source file');
  const start = panel.getByRole('button', { name: 'Start capture' });
  const setSource = text => file.setInputFiles({ name: 'sources.json', mimeType: 'application/json', buffer: Buffer.from(text) });
  await setSource(corpus + '\n');
  await start.click();
  await panel.getByText(/Capture stopped/).waitFor();
  assert.deepEqual(calls, [['runStagingIntelligence', 'status']]);
  await panel.getByText('Paste encoded source', { exact: true }).click();
  const pasted = panel.getByLabel('Encoded source (gzip + Base64)');
  const encode = text => gzipSync(text).toString('base64');
  for (const invalid of ['not base64!', encode(corpus + '\n'), encode('x'.repeat(85_001))]) {
    await pasted.fill(invalid);
    await start.click();
    await panel.getByText(/Capture stopped/).waitFor();
    assert.deepEqual(calls, [['runStagingIntelligence', 'status']]);
  }
  await pasted.fill(encode(corpus));
  await start.click();
  await panel.getByText(/Capture stopped/).waitFor();
  assert.deepEqual(calls, [['runStagingIntelligence', 'status'], ['runStagingIntelligence', 'discovery'],
    ['runStagingIntelligence', 'decision', 'without_passages'], ['runStagingIntelligence', 'decision', 'with_passages'],
    ['runStagingIntelligence', 'discovery']]);
  const [download] = await Promise.all([panel.waitForEvent('download'),
    panel.getByRole('button', { name: 'Download capture JSON' }).click()]);
  const exported = JSON.parse(await readFile(await download.path(), 'utf8'));
  const showExport = panel.getByRole('button', { name: 'Show capture JSON', exact: true });
  await showExport.click();
  const visibleExport = panel.getByRole('textbox', { name: 'Capture JSON', exact: true });
  assert.deepEqual(JSON.parse(await visibleExport.inputValue()), exported);
  assert.equal(await visibleExport.getAttribute('readonly'), '');
  await panel.getByRole('button', { name: 'Hide capture JSON', exact: true }).click();
  await visibleExport.waitFor({ state: 'hidden' });
  const [decision] = exported.tickets[0].profiles[0].decisions;
  assert.equal(exported.complete, false);
  assert.deepEqual(decision.order, ['without_passages', 'with_passages']);
  assert.deepEqual(decision.candidatePassages, []);
  assert.equal(decision.withoutPassages.action, 'ask');
});
