import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createTenant, origin } from './tenant.mjs';

const ui = fileURLToPath(new URL('../../static/app/', import.meta.url));
const { build } = createRequire(join(ui, 'package.json'))('vite');

export async function exerciseAiLoop(t, caseName) {
  const tenant = await createTenant(caseName);
  const { title, scenario } = tenant;
  const { after, preserved, alias, viaCatalogue } = scenario;
  const dist = await mkdtemp(join(tmpdir(), 'driftsignal-browser-'));
  t.after(() => rm(dist, { recursive: true, force: true }));
  await build({ root: ui, configFile: false, base: './', logLevel: 'error',
    resolve: { alias: { '@forge/bridge': fileURLToPath(new URL('./bridge.mjs', import.meta.url)) } },
    build: { outDir: dist, emptyOutDir: true } });
  const assets = new Map();
  for (const path of ['index.html', ...(await readdir(join(dist, 'assets'))).map(name => 'assets/' + name)]) {
    assets.set('/' + path, await readFile(join(dist, path)));
  }
  const executablePath = process.env.DRIFTSIGNAL_BROWSER ||
    ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(path => existsSync(path));
  const browser = await chromium.launch({ executablePath });
  t.after(() => browser.close());
  const browserErrors = [];
  const openedSources = [];
  async function openPanel(actor) {
    const context = await browser.newContext();
    const tab = await context.newPage();
    tab.setDefaultTimeout(5000);
    tab.on('pageerror', err => browserErrors.push(err.message));
    await tab.exposeFunction('testIssueKey', () => scenario.key);
    await tab.exposeFunction('testInvoke', (name, payload) => tenant.invoke(actor, name, payload));
    await tab.exposeFunction('testOpenSource', url => { openedSources.push({ actor, url }); });
    await tab.exposeFunction('testRovo', agent => tenant.rovo(actor, agent));
    await tab.route('**/*', route => {
      const url = new URL(route.request().url());
      const path = url.pathname === '/' ? '/index.html' : url.pathname;
      if (url.origin !== 'http://driftsignal.test' || !assets.has(path)) return route.abort();
      return route.fulfill({ body: assets.get(path), contentType: path.endsWith('.html') ? 'text/html'
        : path.endsWith('.js') ? 'application/javascript' : 'text/css' });
    });
    await tab.goto('http://driftsignal.test/');
    return tab;
  }

  const a = await openPanel('A');
  const button = (tab, name) => tab.getByRole('button', { name, exact: true });
  const tools = tab => tab.locator('.reviewTools');
  async function start(tab) {
    if ((await tools(tab).getAttribute('open')) === null) await tools(tab).getByText('Investigation tools', { exact: true }).click();
    await button(tab, 'Start investigation →').click();
  }
  const text = (tab, value) => tab.getByText(value, { exact: true }).filter({ visible: true }).first().waitFor();
  const doc = tab => tab.locator('.investigationDoc').filter({ has: tab.getByText(title, { exact: true }) });
  const impact = tab => tab.getByRole('region', { name: 'Documentation impact' });
  const inspect = tab => doc(tab).getByRole('button', { name: 'Inspect passages' }).click();
  if (viaCatalogue) {
    // Both catalogue copies are readable. A site-wide query must surface the conflict.
    delete process.env.DRIFTSIGNAL_TRIAL_SEARCH_SPACE;
    await start(a);
    await a.getByText('The catalogue links leave the applicable guide unclear.', { exact: false }).waitFor();
    assert.equal(await doc(a).count(), 0);
    process.env.DRIFTSIGNAL_TRIAL_SEARCH_SPACE = 'DEMO';
  }
  await a.reload();
  const review = a.getByRole('region', { name: 'Documentation review' });
  const accept = () => review.getByRole('button', { name: 'Accept change', exact: true });
  await accept().waitFor();
  assert.equal(await tools(a).getAttribute('open'), null);
  for (const wording of [scenario.before, after]) await review.getByText(wording, { exact: true }).waitFor();
  assert.equal(await review.getByText(preserved, { exact: true }).isVisible(), false);
  assert.equal(await review.getByRole('spinbutton').isVisible(), false);
  const legacyControls = a.getByRole('button', { name: /Scan documentation|Run B0|Run B1/ });
  assert.equal(await legacyControls.count(), 0);
  await accept().click();
  const dialog = a.getByRole('dialog', { name: 'Confirm documentation update' });
  await dialog.waitFor();
  assert.equal(tenant.records.size, 0);
  await dialog.getByRole('button', { name: 'Back', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(tenant.records.size, 0);
  await start(a);
  await inspect(a);
  assert.ok(tenant.searches.includes('type=page AND text ~ "' + alias + '" AND space = "DEMO"'));
  await a.getByText('Confluence search space: DEMO.', { exact: false }).waitFor();

  // The same Jira change under B's permissions cannot disclose the unread guide.
  const b = await openPanel('B');
  await start(b);
  await b.getByText('Confluence search space: DEMO.', { exact: false }).waitFor();
  assert.equal(await doc(b).count(), 0);
  await impact(b).getByText('Request evidence', { exact: true }).waitFor();
  assert.equal(await b.getByText(preserved, { exact: true }).count(), 0);

  const suggest = () => button(a, 'Suggest a correction with AI').click();
  const save = () => button(a, 'Confirm and save this draft');
  tenant.setDecision('abstain');
  await suggest();
  await a.getByText('Which exact published instruction should change', { exact: false }).waitFor();
  assert.equal(await save().count(), 0);
  await impact(a).getByText('Request evidence', { exact: true }).waitFor();
  tenant.setDecision('replace');

  // Exercise the alternative agent channel up to review and cancellation.
  await button(a, 'Review with Rovo').click();
  await save().waitFor();
  await button(a, 'Cancel Rovo trial').click();
  assert.equal(tenant.records.size, 0);

  await suggest();
  await save().waitFor();
  const card = impact(a);
  await card.getByText('Correct instruction', { exact: true }).waitFor();
  for (const quote of [scenario.before, after, preserved]) {
    await card.getByText(quote, { exact: true }).waitFor();
  }
  assert.match(await card.innerText(), /v1/);
  if (viaCatalogue) assert.match(await card.innerText(), /Catalogue evidence/);
  assert.equal(tenant.records.size, 0);
  await tools(a).getByText('Investigation tools', { exact: true }).click();
  await accept().click();
  await dialog.getByRole('button', { name: 'Confirm and save', exact: true }).click();
  await review.getByRole('heading', { name: 'Update approved' }).waitFor();
  await review.getByRole('button', { name: 'Verify publication', exact: true }).waitFor();
  assert.equal(await review.getByRole('spinbutton').count(), 0);
  assert.equal(tenant.records.size, 1);

  await a.reload();
  await review.getByRole('heading', { name: 'Update approved' }).waitFor();
  await start(a);
  await inspect(a);
  await button(a, 'Load saved draft').click();
  await text(a, 'Saved draft loaded.');
  await card.getByText('Approved wording', { exact: true }).waitFor();
  await card.getByText(preserved, { exact: true }).waitFor();
  const reviewedText = await doc(a).locator('blockquote').filter({ hasText: after }).last().innerText();
  assert.equal(reviewedText, after);
  const verify = () => button(a, 'Verify published page').click();
  const confirm = () => button(a, 'Confirm verified correction');
  await verify();
  await text(a, 'Publish a newer version in Confluence, then check again.');
  assert.equal(await confirm().count(), 0);
  await doc(a).getByRole('button', { name: 'Open in Confluence ↗' }).click();
  assert.deepEqual(openedSources, [{ actor: 'A', url: origin + '/wiki/pages/viewpage.action?pageId=52' }]);
  tenant.publish(reviewedText, false);
  await verify();
  await text(a, 'The publication needs further review.');
  assert.equal(await confirm().count(), 0);
  tenant.publish(reviewedText, true);
  await verify();
  await confirm().waitFor();
  await text(a, preserved);
  assert.equal(tenant.records.size, 1);
  await confirm().click();
  await text(a, 'Your account confirmed the published correction.');
  await card.getByText('Keep verified correction', { exact: true }).waitFor();
  assert.equal(tenant.records.size, 3);

  await a.reload();
  await review.getByText('Published update verified.', { exact: true }).waitFor();
  await review.getByText('Reviewed v1 · Published v3', { exact: true }).waitFor();
  await start(a);
  await inspect(a);
  await doc(a).getByText('Recover a previously approved draft', { exact: true }).click();
  await tools(a).getByRole('spinbutton').fill('1');
  await verify();
  await text(a, 'Your account confirmed the published correction.');
  assert.equal(await confirm().count(), 0);
  assert.ok(tenant.models.includes('propose_discovery') && tenant.models.includes('review_instruction'));
  if (viaCatalogue) {
    const alignment = () => button(a, 'Check current alignment').click();
    await alignment();
    await card.getByText('Keep instruction', { exact: true }).waitFor();
    await card.getByText(after, { exact: true }).waitFor();
    await card.getByText(preserved, { exact: true }).waitFor();
    assert.equal(await save().count(), 0);
    assert.equal(tenant.records.size, 3);
    await tools(a).getByRole('button', { name: 'Confirm keep instruction', exact: true }).click();
    await text(a, 'Your account confirmed the current instruction for this version.');
    assert.equal(tenant.records.size, 4);
    await a.reload();
    await start(a);
    await inspect(a);
    await alignment();
    await text(a, 'Your account confirmed the current instruction for this version.');
    assert.equal(await button(a, 'Confirm keep instruction').count(), 0);
    assert.equal(tenant.records.size, 4);
  }
  if (caseName === 'dispatch') {
    tenant.enableSecondGuide();
    await a.reload();
    const first = review.getByRole('article', { name: title, exact: true });
    const second = review.getByRole('article', { name: 'Second dispatch guide', exact: true });
    await first.getByText('Published update verified.', { exact: true }).waitFor();
    await second.getByRole('button', { name: 'Reject change', exact: true }).click();
    const reject = a.getByRole('dialog', { name: 'Reject proposed update' });
    await reject.getByRole('button', { name: 'Confirm rejection', exact: true }).click();
    await second.getByText('Proposal rejected.', { exact: true }).waitFor();
    assert.equal(await first.getByText('Published update verified.', { exact: true }).count(), 1);
    assert.equal(tenant.records.size, 4);
    const readsBefore = tenant.searches.length;
    const modelsBefore = tenant.models.length;
    const planned = 'Operations in Lyon will use the new route.';
    tenant.setDescription(['Service: dispatch', 'Deployment status: Planned for production', planned]);
    await a.reload();
    await review.getByRole('heading', { name: 'Deployment confirmation needed', exact: true }).waitFor();
    await review.getByText(planned, { exact: true }).waitFor();
    assert.equal(await accept().count(), 0);
    tenant.setDescription(['Service: dispatch', 'Documentation impact: none'], 'Rename the dashboard title');
    await a.reload();
    await review.getByRole('heading', { name: 'No documentation update indicated', exact: true }).waitFor();
    await review.getByText('Documentation impact: none', { exact: true }).waitFor();
    assert.equal(await accept().count(), 0);
    assert.equal(tenant.models.length, modelsBefore);
    assert.equal(tenant.searches.length, readsBefore);
    assert.equal(tenant.records.size, 4);
  }
  assert.deepEqual(browserErrors, []);
}
