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
  const panel = tab => tab.getByRole('region', { name: 'Runbook review' });
  const button = (scope, name) => scope.getByRole('button', { name, exact: true });
  const see = (scope, value) => scope.getByText(value, { exact: true }).first().waitFor();
  const card = (tab, name = title) => panel(tab).getByRole('article', { name, exact: true });
  async function check(tab) {
    await tab.getByRole('button', { name: /^(Check runbooks|Run again)$/ }).first().click();
  }

  // Nothing runs until the user asks, and no developer tools remain in the panel.
  await button(a, 'Check runbooks').waitFor();
  assert.equal(tenant.searches.length, 0);
  assert.equal(await a.getByText('Investigation tools').count(), 0);
  if (viaCatalogue) {
    // A second readable catalogue copy that links another guide must surface the conflict.
    tenant.setSecondCatalogue(true);
    await check(a);
    await see(panel(a), 'The service catalogues disagree');
    assert.equal(await card(a).count(), 0);
    tenant.setSecondCatalogue(false);
    await a.reload();
  }

  // The model first abstains: the card asks a question instead of guessing.
  tenant.setDecision('abstain');
  await check(a);
  await see(card(a), 'Needs evidence');
  await see(card(a), 'DriftSignal won’t guess');
  await card(a).getByText('Which exact published instruction should change', { exact: false }).waitFor();
  assert.equal(await button(card(a), 'Approve change').count(), 0);
  assert.ok(tenant.searches.includes('type=page AND text ~ "' + alias + '"'));

  // An explicit retry asks the model again and gets a supported correction.
  tenant.setDecision('replace');
  await button(card(a), 'Suggest again').click();
  await button(card(a), 'Approve change').waitFor();
  await see(card(a), 'Needs update');
  for (const wording of [scenario.before, after, preserved]) await see(card(a), wording);
  await see(card(a), 'Protected');
  await see(card(a), 'Why');
  if (viaCatalogue) await see(card(a), 'Catalogue');
  assert.equal(await a.getByRole('spinbutton').count(), 0);

  // Cancelling the approval records nothing.
  await button(card(a), 'Approve change').click();
  const approve = a.getByRole('dialog', { name: 'Approve this change?' });
  await approve.waitFor();
  assert.equal(tenant.records.size, 0);
  await button(approve, 'Cancel').click();
  await approve.waitFor({ state: 'hidden' });
  assert.equal(tenant.records.size, 0);

  // The same Jira change under B's permissions cannot disclose the unread guide.
  const b = await openPanel('B');
  await check(b);
  await button(b, 'Run again').waitFor();
  assert.equal(await card(b).count(), 0);
  assert.equal(await b.getByText(preserved, { exact: true }).count(), 0);
  assert.equal(await b.getByText(title, { exact: true }).count(), 0);

  // Rovo drafts the same correction and returns it to the card for approval.
  await button(card(a), 'Draft with Rovo').click();
  await see(card(a), 'Rovo drafted this change. Review it before you approve.');
  await button(card(a), 'Approve change').waitFor();
  assert.equal(tenant.records.size, 0);

  await button(card(a), 'Approve change').click();
  await button(approve, 'Approve').click();
  await approve.waitFor({ state: 'hidden' });
  await see(card(a), 'Ready to publish');
  await button(card(a), 'Verify publication').waitFor();
  assert.equal(tenant.records.size, 1);

  // A new check finds the saved approval.
  await a.reload();
  await check(a);
  await see(card(a), 'Ready to publish');
  await see(card(a), after);
  await see(card(a), preserved);
  const verify = () => button(card(a), 'Verify publication').or(button(card(a), 'Check again')).first().click();
  const confirm = () => button(card(a), 'Confirm published update');
  await verify();
  await see(card(a), 'No newer version yet. Publish the change in Confluence, then verify again.');
  assert.equal(await confirm().count(), 0);
  await button(card(a), 'Edit in Confluence ↗').click();
  assert.deepEqual(openedSources, [{ actor: 'A', url: origin + '/wiki/pages/viewpage.action?pageId=52' }]);

  // A publication that drops the protected instruction is refused.
  tenant.publish(after, false);
  await verify();
  await see(card(a), 'Check failed');
  await see(card(a), 'The published page needs a closer look before it can be confirmed.');
  assert.equal(await confirm().count(), 0);
  tenant.publish(after, true);
  await verify();
  await confirm().waitFor();
  assert.equal(tenant.records.size, 1);
  await confirm().click();
  await see(card(a), 'Published update verified.');
  await see(card(a), 'Verified');
  assert.equal(tenant.records.size, 3);

  await a.reload();
  await check(a);
  await see(card(a), 'Published update verified.');
  assert.match(await card(a).innerText(), /Verified on version 3, approved on version 1/);
  assert.ok(tenant.models.includes('propose_discovery') && tenant.models.includes('review_instruction'));
  let records = 3;
  if (viaCatalogue) {
    // Without the publication index, the next check finds the instruction already up to date.
    for (const key of [...tenant.records.keys()]) if (key.startsWith('review:publication-index:')) tenant.records.delete(key);
    records = tenant.records.size;
    await a.reload();
    await check(a);
    await see(card(a), 'Up to date');
    await see(card(a), after);
    await button(card(a), 'Confirm up to date').click();
    await see(card(a), 'You confirmed that this version of the runbook already covers the change.');
    assert.equal(tenant.records.size, ++records);
    await a.reload();
    await check(a);
    await see(card(a), 'You confirmed that this version of the runbook already covers the change.');
    assert.equal(await button(card(a), 'Confirm up to date').count(), 0);
    assert.equal(tenant.records.size, records);
  }
  if (caseName === 'dispatch') {
    tenant.enableSecondGuide();
    await a.reload();
    await check(a);
    const second = card(a, 'Second dispatch guide');
    await see(card(a), 'Published update verified.');
    await button(second, 'Reject').click();
    const reject = a.getByRole('dialog', { name: 'Reject this proposal?' });
    await button(reject, 'Reject').click();
    await see(second, 'Proposal rejected.');
    assert.equal(await card(a).getByText('Published update verified.', { exact: true }).count(), 1);
    assert.equal(tenant.records.size, ++records);
    const readsBefore = tenant.searches.length;
    const modelsBefore = tenant.models.length;
    const planned = 'Operations in Lyon will use the new route.';
    tenant.setDescription(['Service: dispatch', 'Deployment status: Planned for production', planned]);
    await a.reload();
    await check(a);
    await panel(a).getByRole('heading', { name: 'Deployment confirmation needed', exact: true }).waitFor();
    await see(panel(a), planned);
    assert.equal(await a.getByRole('button', { name: 'Approve change' }).count(), 0);
    tenant.setDescription(['Service: dispatch', 'Documentation impact: none'], 'Rename the dashboard title');
    await a.reload();
    await check(a);
    await panel(a).getByRole('heading', { name: 'No documentation update indicated', exact: true }).waitFor();
    await see(panel(a), 'Documentation impact: none');
    assert.equal(await a.getByRole('button', { name: 'Approve change' }).count(), 0);
    assert.equal(tenant.models.length, modelsBefore);
    assert.equal(tenant.searches.length, readsBefore);
    assert.equal(tenant.records.size, records);
  }
  assert.deepEqual(browserErrors, []);
}
