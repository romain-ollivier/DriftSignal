import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { chromium } from 'playwright-core';

const ui = fileURLToPath(new URL('../../static/app/', import.meta.url));
const { build } = createRequire(join(ui, 'package.json'))('vite');

test('staging capture isolates the launcher and checks the source digest before invoking the resolver', async t => {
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
  await panel.exposeFunction('testInvoke', (name, payload) => {
    calls.push([name, payload.phase]);
    return payload.phase === 'status' ? { ok: true, metadata: { corpusSha256 } } : { ok: false };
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
  await setSource(corpus);
  await start.click();
  await panel.getByText(/Capture stopped/).waitFor();
  assert.deepEqual(calls, [['runStagingIntelligence', 'status'], ['runStagingIntelligence', 'discovery']]);
});
