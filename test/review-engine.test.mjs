import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { importBundle } from './helpers/lot-a.mjs';
import { profileJiraChange } from '../src/discovery/change-profiler.mjs';
import { planDiscoveryQueries } from '../src/discovery/query-planner.mjs';
import { runInvestigation } from '../src/investigation/run-investigation.mjs';
import { findCatalogueLink, inspectCatalogue } from '../src/discovery/catalogue-link.mjs';
import { catalogueSnapshot } from '../src/review/catalogue-proof.mjs';
import { proposeModelDraft } from '../src/review/model-draft.mjs';
import {
  createReview, isReviewTarget, reviewActor,
  ReviewDecisionConflict, ReviewQuestionOnly, ReviewSourceUnavailable,
} from '../src/review/engine.mjs';
import { fixedReviewConfig } from './helpers/fixed-review-config.mjs';

const viewed = {
  issueKey: 'STAGING-1', pageId: '42', jiraUpdated: '2026-11-23T00:00:00Z', pageVersion: 7,
};
const input = {
  jiraQuote: 'In production Europe, reconcile after the Settlement Closed signal.',
  before: 'Reconcile at 02:15 UTC.',
  after: 'For production Europe, reconcile after Settlement Closed.',
};
const alternateReconciliation = 'In production Europe, reconcile after Settlement Closed.';
const app = { environmentType: 'STAGING', installationAri: { installationId: 'staging-installation' } };
const env = {
  DRIFTSIGNAL_TRIAL_ISSUE: viewed.issueKey,
  DRIFTSIGNAL_TRIAL_PAGE: viewed.pageId,
  DRIFTSIGNAL_TRIAL_SECRET: Buffer.alloc(32, 23).toString('base64url'),
};
const config = fixedReviewConfig(app, env);
const project = fixedReviewConfig(app, { ...env, DRIFTSIGNAL_TRIAL_PROJECT: 'STAGING' });
const calibration = JSON.parse(readFileSync(new URL('./fixtures/lot-a-corpus.json', import.meta.url)));
const origin = 'https://fixture.atlassian.net';

function setup({
  description = input.jiraQuote + '\nIn manual recovery, retain the 02:15 UTC check.',
  pageBody = '<h2>Normal operations</h2><p>' + input.before + '</p>',
  catalogue = null,
  additionalSource = null,
  loseDecisionResponse = false,
  loseResolutionResponse = false,
  components = undefined,
} = {}) {
  const records = new Map();
  const calls = { reads: [], catalogueReads: [], gets: [], creates: [], resolutions: [], events: [], signatures: [] };
  let time = 100000;
  let accessible = true;
  let version = viewed.pageVersion;
  let updated = viewed.jiraUpdated;
  let body = pageBody;
  let title = 'Runbook';
  let jiraDescription = description;
  let summary;
  let catalogueAccessible = true;
  let currentCatalogue = catalogue;
  const engine = createReview({
    async readSources(issueKey, pageId) {
      calls.reads.push([issueKey, pageId]);
      if (!accessible) throw new Error('Permission denied');
      if (additionalSource?.source.issueKey === issueKey && additionalSource.source.pageId === pageId) return additionalSource;
      return {
        source: { ...viewed, jiraUpdated: updated, pageVersion: version },
        issue: { self: origin + '/rest/api/3/issue/441', fields: {
          description: jiraDescription, summary, ...(components ? { components } : {}),
        } },
        page: { id: pageId, title, status: 'current', version: { number: version }, body: { storage: { value: body } } },
      };
    },
    async readCatalogue(pageId) {
      calls.catalogueReads.push(pageId);
      if (!catalogueAccessible) throw new Error('Permission denied');
      return currentCatalogue;
    },
    storage: {
      async get(key) {
        calls.gets.push(key);
        return records.get(key);
      },
      async putNew(key, record) {
        calls.creates.push(key);
        if (records.has(key)) throw new Error('The decision already exists.');
        records.set(key, record);
        if (loseDecisionResponse) throw new Error('The write response was lost.');
      },
      async putNewResolution(key, record) {
        calls.resolutions.push(key);
        if (records.has(key)) throw new Error('The correction was already confirmed.');
        records.set(key, record);
        if (loseResolutionResponse) throw new Error('The write response was lost.');
      },
    },
    async signChannel(channel, claims, permission) {
      calls.signatures.push({ channel, claims, permission });
      return permission + '-token';
    },
    async publish(channel, event, token) {
      calls.events.push({ channel, event, token });
    },
    now: () => time,
  });
  return {
    engine, calls, records,
    setAccess: value => { accessible = value; },
    setVersion: value => { version = value; },
    setUpdated: value => { updated = value; },
    setDescription: value => { jiraDescription = value; },
    setSummary: value => { summary = value; },
    setPageBody: value => { body = value; },
    setPageTitle: value => { title = value; },
    setCatalogueAccess: value => { catalogueAccessible = value; },
    setCatalogue: value => { currentCatalogue = value; },
    publish: value => { body = value; version++; },
    advance: ms => { time += ms; },
  };
}

async function prepare(fixture, recommendation = input, settings = config, displayed = viewed) {
  const { engine, calls } = fixture;
  const started = await engine.start(settings, 'account-a', displayed);
  await engine.prepare(settings, 'account-a', { reference: started.reference, ...recommendation });
  const proposal = calls.events.at(-1).event.proposal;
  const preview = await engine.preview(settings, 'account-a', displayed, proposal);
  return { started, proposal, ...preview };
}

test('explicit non-live Jira statuses block direct Rovo draft and publication requests before calling the model', async () => {
  const request = () => assert.fail('The model must not run for a planned rollout.');
  for (const status of ['Planned for production', 'Not deployed to production', 'In progress', 'Rolled back', 'May be deployed to production',
    'Might already be deployed to production', 'Deployment pending in production', 'Unknown']) {
    const { engine, calls } = setup({ description: `Environment: production\nDeployment status: ${status}\n${input.jiraQuote}` });
    const result = await engine.suggest(config, 'account-a', viewed, request);
    assert.match(result.question, /deployment record.*live in production/u);
    assert.equal(result.draft, undefined);
    const session = await engine.start(config, 'account-a', viewed);
    assert.equal(session.mode, 'question');
    await assert.rejects(engine.prepare(config, 'account-a', { reference: session.reference, ...input }), ReviewQuestionOnly);
    await assert.rejects(engine.recheck(config, 'account-a', viewed, viewed.pageVersion), ReviewQuestionOnly);
    assert.deepEqual(calls.creates, []);
    assert.deepEqual(calls.resolutions, []);
    assert.deepEqual(calls.events, []);
  }
});

function agateFixture() {
  const description = calibration.tickets.find(item => item.id === 'batch-indirect').description;
  const guide = calibration.pages.find(item => item.id === 'agate-dependent-guide').body;
  const source = calibration.pages.find(item => item.id === 'agate-catalogue');
  const label = calibration.links.find(link => link.from === source.id).label;
  const catalogue = {
    id: '53', type: 'page', status: 'current', title: source.title, version: { number: 4 },
    body: { storage: { value: source.body.replace(label, '<a href="/wiki/pages/' + viewed.pageId + '">' + label + '</a>') } },
  };
  const displayed = (page = catalogue, targetVersion = viewed.pageVersion) => {
    const link = findCatalogueLink(page, { siteId: origin, pageId: catalogue.id });
    return { ...viewed, pageVersion: targetVersion, catalogue: catalogueSnapshot({
      pageId: catalogue.id, pageVersion: link.sourceVersion, section: link.section, quote: link.quote, url: origin,
    }) };
  };
  const settings = fixedReviewConfig(app, { ...env, DRIFTSIGNAL_TRIAL_CATALOGUE_PAGE: catalogue.id });
  const recommendation = {
    jiraQuote: description.at(-1),
    before: 'Compare the exported totals at 18:10 UTC.',
    after: 'Compare the exported totals after Snapshot Finalized.',
  };
  return {
    ...setup({ description: description.join('\n'), pageBody: guide, catalogue }),
    catalogue, displayed, settings, recommendation, guide,
  };
}

function dispatchFixture({ description, pageBody } = {}) {
  const ticket = calibration.tickets.find(item => item.id === 'endpoint-retired');
  const guide = pageBody ?? calibration.pages.find(item => item.id === 'dispatch-runbook').body;
  const jira = description ?? ticket.description.join('\n');
  const recommendation = {
    jiraQuote: ticket.description.at(-1).split('. ')[0] + '.',
    before: 'Send dispatch label requests to /dispatch/v1/labels.',
    after: 'Send dispatch label requests to /dispatch/v2/labels.',
  };
  return { ...setup({ description: jira, pageBody: guide }), jira, guide, recommendation };
}

test('The test configuration is limited to an explicit pair, and the actor comes from the trusted context', () => {
  assert.equal(isReviewTarget(config, viewed), true);
  assert.equal(isReviewTarget(config, { ...viewed, pageId: '43' }), false);
  assert.equal(fixedReviewConfig({ ...app, environmentType: 'PRODUCTION' }, env), null);
  assert.equal(fixedReviewConfig(app, { ...env, DRIFTSIGNAL_TRIAL_ISSUE: 'DSBENCH-6' }), null);
  assert.equal(fixedReviewConfig(app, { ...env, DRIFTSIGNAL_TRIAL_SECRET: '' }), null);
  assert.equal(fixedReviewConfig(app, { ...env, DRIFTSIGNAL_TRIAL_MODE: 'other' }), null);
  assert.equal(fixedReviewConfig(app, { ...env, DRIFTSIGNAL_TRIAL_CATALOGUE_PAGE: viewed.pageId }), null);
  assert.equal(reviewActor({ principal: { accountId: 'account-a' } }), 'account-a');
  assert.throws(() => reviewActor({ accountType: 'anonymous', accountId: 'account-a' }));
  assert.throws(() => reviewActor({ accountId: 'account-a', principal: { accountId: 'account-b' } }));
});

test('A project review requires the exact unexpired selection issued for the current actor and installation', async () => {
  const { engine, calls } = setup();
  const actor = 'account-a';
  assert.equal(project.projectKey, 'STAGING');
  assert.equal(project.issueKey, undefined);
  const projectEnv = { ...env, DRIFTSIGNAL_TRIAL_PROJECT: 'STAGING' };
  assert.equal(fixedReviewConfig({ ...app, environmentType: 'DEVELOPMENT' }, projectEnv), null);
  for (const key of ['DSBENCH', 'staging', 'STAGING-1', '']) {
    assert.equal(fixedReviewConfig(app, { ...projectEnv, DRIFTSIGNAL_TRIAL_PROJECT: key }), null);
  }
  for (const outside of ['OTHER-1', 'STAGINGEXTRA-1', 'DSBENCH-6']) {
    assert.throws(() => engine.issueSelection(project, actor, { ...viewed, issueKey: outside }), ReviewSourceUnavailable);
  }
  assert.throws(() => engine.issueSelection(project, actor, { ...viewed, pageVersion: null }), ReviewSourceUnavailable);
  const reviewSelection = engine.issueSelection(project, actor, viewed);
  const selected = { ...viewed, reviewSelection };
  assert.equal(engine.configForPanel(project, actor, selected).issueKey, viewed.issueKey);
  assert.throws(() => engine.configForPanel(project, 'account-b', selected), ReviewSourceUnavailable);
  assert.throws(() => engine.configForPanel({ ...project, installation: 'other-site' }, actor, selected), ReviewSourceUnavailable);
  for (const changed of [
    { ...selected, issueKey: 'STAGING-2' }, { ...selected, pageId: '43' },
    { ...selected, pageVersion: 8 }, { ...selected, jiraUpdated: '2026-11-24T00:00:00Z' },
    { ...selected, catalogue: { pageId: '53', pageVersion: 4, digest: 'different' } },
    { ...selected, reviewSelection: (reviewSelection[0] === 'A' ? 'B' : 'A') + reviewSelection.slice(1) },
    viewed,
  ]) {
    assert.throws(() => engine.configForPanel(project, actor, changed), ReviewSourceUnavailable);
  }
  await assert.rejects(engine.start(project, actor, selected), ReviewSourceUnavailable);
  assert.deepEqual(calls.reads, []);
});

test('One project can approve and reload two isolated drafts and verify a later publication', async () => {
  const actor = 'account-a';
  const other = { ...viewed, issueKey: 'STAGING-2', pageId: '43' };
  const recommendation = {
    before: 'Verify the export totals at 05:45 UTC.',
    after: 'Verify the export totals after Ledger Closure.',
    jiraQuote: 'After Ledger Closure, verify the export totals.',
  };
  const body = '<p>Service: settlement</p><h2>Normal operations</h2><p>' + input.before + '</p>';
  const fixture = setup({
    description: 'Service: settlement\n' + input.jiraQuote,
    pageBody: body,
    additionalSource: {
      source: other,
      issue: { fields: { description: 'Service: export-ledger\n' + recommendation.jiraQuote } },
      page: { id: other.pageId, status: 'current', version: { number: other.pageVersion }, body: { storage: {
        value: '<p>Service: export-ledger</p><h2>Normal operations</h2><p>' + recommendation.before + '</p>',
      } } },
    },
  });
  const { engine, calls, records } = fixture;
  const select = source => ({ ...source, reviewSelection: engine.issueSelection(project, actor, source) });
  const first = select(viewed);
  const second = select(other);
  const open = async (selection, draft) => {
    const settings = engine.configForPanel(project, actor, selection);
    const { reference } = await engine.start(settings, actor, selection);
    const sources = await engine.readEvidence(project, actor, reference);
    assert.equal(sources.source.pageId, selection.pageId);
    await assert.rejects(engine.readEvidence(config, actor, reference));
    await engine.prepare(project, actor, { reference, ...draft });
    const proposal = calls.events.at(-1).event.proposal;
    return { settings, proposal, ...await engine.preview(settings, actor, selection, proposal) };
  };
  const draftA = await open(first, input);
  const draftB = await open(second, recommendation);
  await assert.rejects(engine.preview(draftB.settings, actor, second, draftA.proposal));
  await assert.rejects(engine.save(draftA.settings, actor, first, draftB.confirmation, draftB.draft));
  assert.equal(records.size, 0);
  await engine.save(draftA.settings, actor, first, draftA.confirmation, draftA.draft);
  await engine.save(draftB.settings, actor, second, draftB.confirmation, draftB.draft);
  assert.equal(records.size, 2);
  assert.deepEqual((await engine.load(draftA.settings, actor, first)).draft, input);
  assert.deepEqual((await engine.load(draftB.settings, actor, second)).draft, recommendation);

  // The source versions authorize the exact approved wording, even after reopening the panel on the new page.
  fixture.publish(body.replace(input.before, input.after));
  const published = select({ ...viewed, pageVersion: viewed.pageVersion + 1 });
  const settings = engine.configForPanel(project, actor, published);
  const result = await engine.recheck(settings, actor, published, viewed.pageVersion);
  assert.equal(result.status, 'ready_for_human_confirmation');
  assert.equal((await engine.confirmPublication(settings, actor, published, result.verificationToken)).status, 'resolved_verified');

  fixture.advance(600000);
  assert.throws(() => engine.configForPanel(project, actor, first), ReviewSourceUnavailable);
});

test('Project review evidence omits mixed passages with an unverified Confluence link', async () => {
  const { engine, records } = setup({ pageBody: '<p>' + input.before + '</p>' +
    '<p>Other review: <a href="/wiki/pages/999">Private linked page</a> Private link context.</p>' });
  const actor = 'account-a';
  const selection = { ...viewed, reviewSelection: engine.issueSelection(project, actor, viewed) };
  const settings = engine.configForPanel(project, actor, selection);
  const { reference } = await engine.start(settings, actor, selection);
  const sources = await engine.readEvidence(project, actor, reference);
  assert.equal(sources.confluence, input.before);
  await assert.rejects(engine.prepare(project, actor, { ...input, reference, before: 'Private link context.' }));
  assert.equal(records.size, 0);
});

test('A project review keeps the discovered catalogue in the selection and rereads it under current rights', async () => {
  const fixture = agateFixture();
  const { engine, recommendation, calls, records } = fixture;
  const actor = 'account-a';
  const displayed = fixture.displayed();
  const selection = { ...displayed, reviewSelection: engine.issueSelection(project, actor, displayed) };
  const { catalogue, ...missingCatalogue } = selection;
  assert.throws(() => engine.configForPanel(project, actor, missingCatalogue), ReviewSourceUnavailable);
  const settings = engine.configForPanel(project, actor, selection);
  const { reference } = await engine.start(settings, actor, selection);
  assert.equal((await engine.readEvidence(project, actor, reference)).catalogue.service, 'agate-sweep');
  await engine.prepare(project, actor, { reference, ...recommendation });
  const proposal = calls.events.at(-1).event.proposal;
  const preview = await engine.preview(settings, actor, selection, proposal);
  assert.match(preview.draft.catalogueQuote, /Ledger balancing checks/);
  fixture.setCatalogueAccess(false);
  await assert.rejects(engine.readEvidence(project, actor, reference), ReviewSourceUnavailable);
  await assert.rejects(engine.save(settings, actor, selection, preview.confirmation, preview.draft), ReviewSourceUnavailable);
  assert.equal(records.size, 0);
  assert.ok(calls.catalogueReads.every(id => id === catalogue.pageId));
});

test('Opening, reading and preparing deliver a scoped event without storing a draft', async () => {
  const fixture = setup();
  const { engine, calls, records } = fixture;
  const { started, draft, proposal } = await prepare(fixture);
  const evidence = await engine.readEvidence(config, 'account-a', started.reference);
  assert.equal(evidence.mode, 'draft');
  assert.match(evidence.jira, /Settlement Closed/);
  assert.match(evidence.confluence, /Reconcile at 02:15 UTC/);
  assert.deepEqual(draft, input);
  assert.deepEqual(calls.signatures.map(entry => [entry.channel, entry.claims.actor, entry.permission]), [
    [started.channel, 'account-a', 'subscribe'], [started.channel, 'account-a', 'publish'],
  ]);
  assert.deepEqual(calls.signatures[0].claims, calls.signatures[1].claims);
  assert.deepEqual(calls.events, [{ channel: started.channel, event: { proposal }, token: 'publish-token' }]);
  assert.equal(calls.reads.length, 4);
  assert.equal(calls.catalogueReads.length, 0);
  assert.equal(calls.creates.length, 0);
  assert.equal(records.size, 0);
  assert.equal(await engine.load(config, 'account-a', viewed), null);
});

test('The staged batch-start fixture returns evidence for a chat question without creating a proposal', async () => {
  const bundle = importBundle(calibration);
  const ticket = bundle.tickets.find(item => item.logicalId === 'batch-start');
  const page = bundle.pages.find(item => item.logicalId === 'settlement-archive-guide');
  const { engine, calls, records } = setup({ description: ticket.fields.description, pageBody: page.body.value });
  const questionConfig = fixedReviewConfig(app, { ...env, DRIFTSIGNAL_TRIAL_MODE: 'question' });
  const opened = await engine.start(questionConfig, 'account-a', viewed);
  assert.deepEqual(Object.keys(opened), ['mode', 'reference']);
  assert.equal(opened.mode, 'question');
  const evidence = await engine.readEvidence(questionConfig, 'account-a', opened.reference);
  assert.equal(evidence.mode, 'question');
  const jiraQuote = 'The batch now starts at 04:00 UTC. The completion signal and expected duration are still being confirmed.';
  const before = 'Verify the export files at 02:45 UTC.';
  assert.ok(evidence.jira.includes(jiraQuote));
  assert.ok(evidence.confluence.includes(before));
  const unsupported = { reference: opened.reference, jiraQuote, before, after: 'Verify the export files at 04:30 UTC.' };
  await assert.rejects(engine.prepare(questionConfig, 'account-a', unsupported), ReviewQuestionOnly);
  await assert.rejects(engine.prepare(config, 'account-a', unsupported), /reference expired or unavailable/);
  await assert.rejects(engine.recheck(questionConfig, 'account-a', viewed), ReviewQuestionOnly);
  await assert.rejects(engine.confirmPublication(questionConfig, 'account-a', viewed), ReviewQuestionOnly);
  assert.equal(await engine.load(questionConfig, 'account-a', viewed), null);
  assert.deepEqual([calls.signatures, calls.events, calls.creates, calls.gets], [[], [], [], []]);
  assert.equal(records.size, 0);
});

test('A timed downstream check opens a batch question in default draft mode when Jira only gives the start', async () => {
  const bundle = importBundle(calibration);
  const ticket = bundle.tickets.find(item => item.logicalId === 'batch-start');
  const page = bundle.pages.find(item => item.logicalId === 'settlement-archive-guide');
  const fixture = setup({ description: ticket.fields.description, pageBody: page.body.value });
  const { engine, calls, records } = fixture;
  const reviewer = 'account-a';
  const opened = await engine.start(config, reviewer, viewed);
  assert.equal(opened.mode, 'question');
  assert.match(opened.question, /same batch run or business date/);
  assert.match(opened.question, /manual recovery/);
  assert.equal(opened.channel, undefined);
  const evidence = await engine.readEvidence(config, reviewer, opened.reference);
  assert.equal(evidence.mode, 'question');
  assert.equal(evidence.question, opened.question);
  assert.match(evidence.jira, /starts at 04:00 UTC/);
  assert.match(evidence.confluence, /Verify the export files at 02:45 UTC/);
  for (const after of ['Verify the export files at 04:00 UTC.', 'Verify the export files at 04:30 UTC.']) {
    await assert.rejects(engine.prepare(config, reviewer, { reference: opened.reference, after }), ReviewQuestionOnly);
  }
  assert.equal(await engine.load(config, reviewer, viewed), null);
  await assert.rejects(engine.recheck(config, reviewer, viewed), ReviewQuestionOnly);
  await assert.rejects(engine.readEvidence(config, 'account-b', opened.reference));
  fixture.setAccess(false);
  await assert.rejects(engine.readEvidence(config, reviewer, opened.reference), ReviewSourceUnavailable);
  assert.deepEqual([calls.signatures, calls.events, calls.creates, calls.gets], [[], [], [], []]);
  assert.equal(records.size, 0);
});

test('Other batch checks and kickoff signals do not establish availability for the reviewed results', async () => {
  const start = 'The batch now starts at 04:00 UTC.';
  const pageBody = '<h2>Operator check</h2><p>Verify the export files at 02:45 UTC.</p>';
  for (const suggestion of [
    'Verify the invoices after the Billing Ready event.',
    'Verify the export files after the EXPORT_STARTED event.',
    'In manual recovery, verify the export files after the Archive Ready event.',
    'Verify the export files after the Archive Ready event? It is still pending.',
    'Verify the export files after the Archive Ready event. Archive Ready is not authorized for this run.',
    'Verify the export files after the Archive Ready event. Verify the export files after the Upload Complete event.',
  ]) {
    const { engine, calls } = setup({ description: start + '\n' + suggestion, pageBody });
    assert.equal((await engine.start(config, 'account-a', viewed)).mode, 'question', suggestion);
    assert.deepEqual(calls.signatures, []);
  }
  const calendar = setup({ description: start, pageBody: '<p>Start the batch at 02:45 UTC.</p>' });
  assert.equal((await calendar.engine.start(config, 'account-a', viewed)).mode, 'draft');
});

test('An explicit completion event opens a fresh draft for the same result check and preserves recovery', async () => {
  const starts = 'The batch now starts at 04:00 UTC.';
  const completion = 'Verify the export files after the Archive Ready signal.';
  const recovery = 'In manual recovery, retain the 02:45 UTC check.';
  const before = 'Verify the export files at 02:45 UTC.';
  const after = 'After Archive Ready, verify the export files.';
  const pageBody = '<h2>Operator check</h2><p>' + before + '</p><h2>Manual recovery</h2><p>' + recovery + '</p>';
  const fixture = setup({ description: starts, pageBody });
  const { engine, calls, records } = fixture;
  const initial = await engine.start(config, 'account-a', viewed);
  assert.equal(initial.mode, 'question');
  const current = { ...viewed, jiraUpdated: '2026-11-23T00:05:00Z' };
  fixture.setUpdated(current.jiraUpdated);
  fixture.setDescription([starts, completion, recovery, 'The expected duration is still being confirmed.'].join('\n'));
  await assert.rejects(engine.readEvidence(config, 'account-a', initial.reference), ReviewSourceUnavailable);

  const valid = { jiraQuote: completion, before, after };
  for (const proposal of [
    { ...valid, after: 'Verify the export files at 04:00 UTC.' },
    { ...valid, after: 'Verify the export files at 04:30 UTC.' },
    { ...valid, after: 'Verify the export files after Export Ready.' },
    { ...valid, after: 'Verify the invoices after Archive Ready.' },
    { ...valid, jiraQuote: starts },
    { ...valid, before: 'Verify the export files', after: 'Verify the export files at 04:00 UTC.' },
  ]) {
    const response = await prepare(fixture, proposal, config, current);
    assert.match(response.question, /same batch run/);
    assert.equal(response.confirmation, undefined);
    assert.equal(records.size, 0);
  }
  const preview = await prepare(fixture, valid, config, current);
  assert.deepEqual(preview.draft, valid);
  await assert.rejects(engine.amend(config, 'account-a', current, preview.confirmation, 'Verify the export files at 04:00 UTC.'), ReviewQuestionOnly);
  await engine.save(config, 'account-a', current, preview.confirmation, preview.draft);
  fixture.publish(pageBody.replace(before, after));
  const verified = await engine.recheck(config, 'account-a', current);
  assert.equal(verified.status, 'ready_for_human_confirmation');
  assert.equal(verified.replacement.quote, after);
  assert.equal(verified.preservedExceptions[0].quote, recovery);
  assert.equal(calls.resolutions.length, 0);
});

test('The Paris export waits for its named event and keeps the Singapore procedure unchanged', async () => {
  const bundle = importBundle(calibration);
  const ticket = bundle.tickets.find(item => item.logicalId === 'batch-local-clock');
  const guide = bundle.pages.find(item => item.logicalId === 'billing-clock-guide');
  const fixture = setup({ description: ticket.fields.description, pageBody: guide.body.value });
  const jiraQuote = 'The repeatable operator check is after the Export Ready event.';
  const before = 'Check the export at 06:15 UTC every day.';
  const after = 'For each export on a Paris local business day, check the export after the Export Ready event.';
  const preview = await prepare(fixture, { jiraQuote, before, after });
  assert.equal(preview.draft.after, after);
  await fixture.engine.save(config, 'account-a', viewed, preview.confirmation, preview.draft);
  const published = guide.body.value.replace(before, after);
  fixture.publish(published.replace('Use the existing Singapore business calendar.', 'Use the Paris business calendar.'));
  assert.equal((await fixture.engine.recheck(config, 'account-a', viewed)).status, 'insufficient_evidence');
  fixture.publish(published);
  const report = await fixture.engine.recheck(config, 'account-a', viewed);
  assert.equal(report.status, 'ready_for_human_confirmation');
  assert.ok(report.preservedInstructions.some(item => item.section.includes('Singapore')));
});

test('An earlier batch draft does not certify a suggested event after the completion evidence is missing', async () => {
  const start = 'The batch now starts at 04:00 UTC.';
  const completion = 'Verify the export files after Archive Ready.';
  const before = 'Verify the export files at 02:45 UTC.';
  const page = '<h2>Operator check</h2><p>' + before + '</p>';
  const fixture = setup({ description: start + '\n' + completion, pageBody: page });
  const { engine, calls, records } = fixture;
  const approved = await prepare(fixture, { jiraQuote: completion, before, after: completion });
  await engine.save(config, 'account-a', viewed, approved.confirmation, approved.draft);
  const [key] = calls.creates;
  const record = records.get(key);
  records.set(key, { ...record, draft: { ...record.draft, jiraQuote: start } });
  fixture.setDescription(start);
  fixture.publish(page.replace(before, completion));
  const report = await engine.recheck(config, 'account-a', viewed);
  assert.equal(report.status, 'insufficient_evidence');
  assert.deepEqual(report.reasons, ['batch_completion_unverified']);
  assert.equal(report.verificationToken, undefined);
});

test('The dispatch route goes from a grounded draft to a confirmed publication with its reversal drill intact', async () => {
  const staging = '<h2>Staging</h2><p>Send rehearsal label requests to /dispatch/v1/labels.</p>';
  const fixture = dispatchFixture({ pageBody: dispatchFixture().guide + staging });
  const { engine, calls, records, guide, recommendation } = fixture;
  const preview = await prepare(fixture, recommendation);
  assert.deepEqual(preview.draft, recommendation);
  assert.equal(preview.impact.family, 'endpoint');
  assert.deepEqual(preview.impact.passage.section, ['Normal operations']);
  const rollback = preview.impact.retained.filter(item => item.role === 'rollback');
  assert.deepEqual(rollback.map(item => [item.section, item.quote]), [
    [['Reversal drill'], 'Use /dispatch/v1/labels only in the isolated reversal drill.'],
  ]);
  assert.equal(records.size, 0);
  await engine.save(config, 'account-a', viewed, preview.confirmation, preview.draft);
  assert.equal((await engine.recheck(config, 'account-a', viewed)).status, 'awaiting_publication');
  const corrected = guide.replace(recommendation.before, recommendation.after);
  fixture.publish(corrected.replace('<h2>Reversal drill</h2>',
    '<h2>Smoke test</h2><table><tr><td>Call /dispatch/v1/labels.</td></tr></table><h2>Reversal drill</h2>'));
  const partial = await engine.recheck(config, 'account-a', viewed);
  assert.equal(partial.status, 'still_active');
  assert.equal(partial.findings[0].section[0], 'Smoke test');
  assert.equal(partial.verificationToken, undefined);
  fixture.publish(corrected.replace('Use /dispatch/v1/labels only in the isolated reversal drill.', 'Use the new route.'));
  const missingException = await engine.recheck(config, 'account-a', viewed);
  assert.equal(missingException.status, 'insufficient_evidence');
  assert.ok(missingException.reasons.includes('exception_unverified'));
  fixture.publish(corrected);
  const review = await engine.recheck(config, 'account-a', viewed);
  assert.equal(review.status, 'ready_for_human_confirmation');
  assert.equal(review.replacement.quote, recommendation.after);
  assert.deepEqual(review.preservedExceptions.map(item => item.section), [['Reversal drill']]);
  assert.ok(review.preservedInstructions.some(item => item.section.includes('Staging')));
  assert.equal(calls.resolutions.length, 0);
  assert.equal((await engine.recheck(config, 'account-b', viewed)).status, 'draft_unavailable');
  assert.equal((await engine.confirmPublication(config, 'account-a', viewed, review.verificationToken)).status, 'resolved_verified');
  assert.equal(calls.resolutions.length, 2);
});

test('A deployed V2 with unresolved or contradictory retirement returns only a scoped question', async () => {
  const { jira, recommendation } = dispatchFixture();
  const deployment = 'Deployment status: Deployed to production';
  for (const description of [
    jira.split('\n').slice(0, -1).join('\n'),
    jira.replace('is closed', 'will be closed'),
    jira + '\nProduction callers still use /dispatch/v1/labels.',
    jira + '\nIt remains active in production for some callers.',
  ]) {
    const fixture = dispatchFixture({ description });
    const { engine, calls, records } = fixture;
    const { reference } = await engine.start(config, 'account-a', viewed);
    const question = await engine.prepare(config, 'account-a', { ...recommendation, reference, jiraQuote: deployment });
    assert.match(question, /whether the old route is retired for normal production traffic/);
    const { proposal } = calls.events.at(-1).event;
    assert.deepEqual(await engine.preview(config, 'account-a', viewed, proposal), { question });
    await assert.rejects(engine.preview(config, 'account-b', viewed, proposal));
    fixture.setVersion(viewed.pageVersion + 1);
    await assert.rejects(engine.preview(config, 'account-a', viewed, proposal), ReviewSourceUnavailable);
    assert.equal(records.size, 0);
    assert.equal(calls.gets.length, 0);
  }

  const ticket = calibration.tickets.find(item => item.id === 'endpoint-narrative');
  const guide = calibration.pages.find(item => item.id === 'archive-partner-guide');
  const narrative = setup({ description: ticket.description.join('\n'), pageBody: guide.body });
  const outcome = await prepare(narrative, {
    jiraQuote: ticket.description[0],
    before: 'Send partner receipts to /archive/v3/receipts.',
    after: 'Send partner receipts to /archive/v4/receipts.',
  });
  assert.match(outcome.question, /whether the old route is retired/);
  assert.equal(outcome.confirmation, undefined);
  assert.equal(narrative.records.size, 0);
});

test('Dispatch needs production deployment, the retirement citation and a nominal path-only replacement', async () => {
  const fixture = dispatchFixture();
  const { guide, jira, recommendation, records, engine } = fixture;
  for (const status of ['May be deployed to production', 'Not deployed to production', 'Deployed to staging']) {
    const unconfirmed = dispatchFixture({ description: jira.replace('Deployed to production', status) });
    const session = await unconfirmed.engine.start(config, 'account-a', viewed);
    assert.equal(session.mode, 'question');
    assert.match(session.question, status === 'Deployed to staging'
      ? /deployment record.*live in the intended environment/u : /deployment record.*live in production/u);
    await assert.rejects(prepare(unconfirmed, recommendation), ReviewQuestionOnly);
    assert.deepEqual(unconfirmed.calls.events, []);
  }
  const pending = await prepare(fixture, { ...recommendation, jiraQuote: 'New endpoint: /dispatch/v2/labels' });
  assert.match(pending.question, /exact Jira statement/);
  const reversal = 'Use /dispatch/v1/labels only in the isolated reversal drill.';
  assert.match((await prepare(fixture, {
    ...recommendation, before: reversal, after: reversal.replace('/v1/', '/v2/'),
  })).question, /published nominal instruction/);
  const aligned = dispatchFixture({ pageBody: guide.replace(recommendation.before, recommendation.after) });
  await assert.rejects(prepare(aligned, recommendation), /literal source quotes are required/);
  assert.equal(aligned.records.size, 0);
  const staging = dispatchFixture({ pageBody: guide.replace('Normal operations', 'Staging') });
  assert.match((await prepare(staging, recommendation)).question, /published nominal instruction/);
  const shared = dispatchFixture({ pageBody: guide.replace('Normal operations', 'Production and staging') });
  assert.match((await prepare(shared, recommendation)).question, /published nominal instruction/);
  const cropped = await prepare(fixture, { ...recommendation, before: 'Send dispatch label requests' });
  assert.match(cropped.question, /exact route should replace the old path/);

  const preview = await prepare(fixture, recommendation);
  await assert.rejects(engine.amend(config, 'account-a', viewed, preview.confirmation,
    'Send dispatch label requests to /dispatch/v2/labels?force=true.'), ReviewQuestionOnly);
  await assert.rejects(engine.amend(config, 'account-a', viewed, preview.confirmation,
    'Delete dispatch labels via /dispatch/v2/labels.'), ReviewQuestionOnly);
  assert.equal(records.size, 0);
});

test('a previously issued publication token cannot confirm a correction once the draft becomes inapplicable', async () => {
  const fixture = dispatchFixture();
  const { engine, calls, jira, guide, recommendation } = fixture;
  const preview = await prepare(fixture, recommendation);
  await engine.save(config, 'account-a', viewed, preview.confirmation, preview.draft);
  fixture.publish(guide.replace(recommendation.before, recommendation.after));
  const verified = await engine.recheck(config, 'account-a', viewed);
  assert.ok(verified.verificationToken);
  fixture.setDescription(jira.replace('Deployed to production', 'Planned for production'));
  await assert.rejects(engine.confirmPublication(config, 'account-a', viewed, verified.verificationToken), ReviewQuestionOnly);
  assert.deepEqual(calls.resolutions, []);
});

test('a regional retirement with an unscoped guide asks for applicability and preserves the documented rollback', async () => {
  const retirement = 'Retire route V2 for normal traffic in APAC.';
  const description = [
    'Service: order-lookup', 'Environment: production',
    'Old endpoint: /orders/v2/lookup', 'New endpoint: /orders/v3/lookup', retirement,
  ].join('\n');
  const before = 'Send normal calls to /orders/v2/lookup.';
  const rollback = 'Keep /orders/v2/lookup for the isolated rollback test.';
  const body = '<h2>Normal operations</h2><p>Service: order-lookup</p><p>' + before + '</p>';
  const fixture = setup({ description, pageBody: body + '<p>' + rollback + '</p>' });
  let modelCalls = 0;
  const propose = async () => {
    modelCalls++;
    return { jiraQuote: retirement, before, after: before.replace('/v2/', '/v3/') };
  };
  const question = 'Which published instruction confirms whether this guide applies only to nominal production traffic in APAC or also covers other regions?';
  assert.deepEqual(await fixture.engine.suggest(config, 'account-a', viewed, propose),
    { question: question + ' Keep the documented isolated rollback instruction.' });
  const started = await fixture.engine.start(config, 'account-a', viewed);
  assert.equal(started.mode, 'question');
  assert.match(started.question, /APAC/);
  assert.equal(modelCalls, 0);
  assert.equal(fixture.records.size, 0);

  const noRollback = setup({ description, pageBody: body });
  assert.deepEqual(await noRollback.engine.suggest(config, 'account-a', viewed, propose), { question });
  assert.equal(modelCalls, 0);

  const explicitRegion = setup({ description, pageBody: body.replace('Normal operations', 'Normal operations APAC') });
  const result = await explicitRegion.engine.suggest(config, 'account-a', viewed, propose);
  assert.equal(modelCalls, 1);
  assert.equal(result.confirmation, undefined);
  assert.equal(explicitRegion.records.size, 0);
});

test('A previously saved route draft without retirement evidence cannot certify a published replacement', async () => {
  const fixture = dispatchFixture();
  const { engine, calls, records, jira, guide, recommendation } = fixture;
  const preview = await prepare(fixture, recommendation);
  await engine.save(config, 'account-a', viewed, preview.confirmation, preview.draft);
  const [key] = calls.creates;
  const saved = records.get(key);
  const jiraQuote = 'Deployment status: Deployed to production';
  records.set(key, { ...saved, draft: { ...saved.draft, jiraQuote } });
  fixture.setDescription(jira.split('\n').slice(0, -1).join('\n'));
  fixture.publish(guide.replace(recommendation.before, recommendation.after));
  const report = await engine.recheck(config, 'account-a', viewed);
  assert.equal(report.status, 'insufficient_evidence');
  assert.deepEqual(report.reasons, ['endpoint_retirement_unverified']);
  assert.equal(report.verificationToken, undefined);
  assert.equal(calls.resolutions.length, 0);
});

test('Rovo withholds unverified Jira page references and their labels from evidence and citations', async () => {
  const label = 'Restricted treasury material';
  const context = 'Unverified downstream page: ';
  const rawLink = 'Other private guide /wiki/spaces/SECRET/pages/99904';
  const recovery = 'In manual recovery, retain the 02:15 UTC check.';
  const textNode = value => ({ type: 'text', text: value });
  const paragraph = (...content) => ({ type: 'paragraph', content });
  const description = { type: 'doc', version: 1, content: [
    paragraph(textNode(input.jiraQuote)),
    { type: 'bulletList', content: [{ type: 'listItem', content: [
      paragraph(textNode(context), {
        ...textNode(label),
        marks: [{ type: 'link', attrs: { href: 'https://example.atlassian.net/wiki/spaces/SECRET/pages/99903' } }],
      }),
      paragraph(textNode(recovery)),
    ] }] },
    paragraph(textNode(rawLink)),
  ] };
  for (const inputDescription of [description, [input.jiraQuote, recovery, rawLink].join('\n')]) {
    const { engine, calls } = setup({ description: inputDescription });
    const { reference } = await engine.start(config, 'account-a', viewed);
    const evidence = await engine.readEvidence(config, 'account-a', reference);
    assert.equal(evidence.jira, [input.jiraQuote, recovery].join('\n'));
    await assert.rejects(engine.prepare(config, 'account-a', { ...input, reference, jiraQuote: label }));
    await assert.rejects(engine.prepare(config, 'account-a', { ...input, reference, jiraQuote: rawLink }));
    await assert.rejects(engine.prepare(config, 'account-a', { ...input, reference }), ReviewQuestionOnly);
    assert.equal(calls.events.length, 0);
  }
});

test('Only the exact reviewed proposal can be saved and replay returns the same record', async () => {
  const fixture = setup();
  const { engine, records } = fixture;
  const { proposal, confirmation, draft } = await prepare(fixture);
  await assert.rejects(engine.save(config, 'account-a', viewed, proposal, draft));
  await assert.rejects(engine.save(config, 'account-a', viewed, confirmation, { ...draft, after: 'Different draft.' }));
  assert.equal(records.size, 0);
  const [first, second] = await Promise.all([
    engine.save(config, 'account-a', viewed, confirmation, draft),
    engine.save(config, 'account-a', viewed, confirmation, draft),
  ]);
  assert.deepEqual(first, second);
  assert.equal(records.size, 1);
  assert.deepEqual(await engine.load(config, 'account-a', viewed), first);
  assert.equal(await engine.load(config, 'account-b', viewed), null);
  const alternative = await prepare(fixture, { ...input, after: alternateReconciliation });
  await assert.rejects(engine.save(config, 'account-a', viewed, alternative.confirmation, alternative.draft));
  assert.deepEqual((await engine.load(config, 'account-a', viewed)).draft, input);
  fixture.advance(86400000);
  assert.equal(await engine.load(config, 'account-a', viewed), null);
});

test('An amended Agate draft binds the original citations and verifies the exact approved replacement', async () => {
  const fixture = agateFixture();
  const { engine, settings, recommendation, guide, records } = fixture;
  const displayed = fixture.displayed();
  const initial = await prepare(fixture, recommendation, settings, displayed);
  const after = 'After Snapshot Finalized, compare the exported totals.';
  const amend = text => engine.amend(settings, 'account-a', displayed, initial.confirmation, text);
  for (const invalid of [initial.draft.before, '   ', 'x'.repeat(701)]) {
    await assert.rejects(amend(invalid), /replacement and literal source quotes/);
  }
  await assert.rejects(engine.amend(settings, 'account-b', displayed, initial.confirmation, after));
  const amended = await amend(after);
  assert.deepEqual(amended.draft, { ...initial.draft, after });
  assert.deepEqual(amended.source, initial.source);
  assert.equal(amended.amended, true);
  await assert.rejects(engine.save(settings, 'account-a', displayed, initial.confirmation, amended.draft));
  await assert.rejects(engine.save(settings, 'account-a', displayed, amended.confirmation, initial.draft));
  assert.equal(records.size, 0);

  const approved = await engine.save(settings, 'account-a', displayed, amended.confirmation, amended.draft);
  assert.equal(approved.amended, true);
  assert.deepEqual(await engine.load(settings, 'account-a', displayed), approved);
  fixture.publish(guide.replace(recommendation.before, recommendation.after));
  const originalWording = await engine.recheck(settings, 'account-a', displayed);
  assert.equal(originalWording.status, 'insufficient_evidence');
  assert.ok(originalWording.reasons.includes('replacement_unverified'));
  assert.equal(originalWording.verificationToken, undefined);
  fixture.publish(guide.replace(recommendation.before, after));
  const approvedWording = await engine.recheck(settings, 'account-a', displayed);
  assert.equal(approvedWording.status, 'ready_for_human_confirmation');
  assert.equal(approvedWording.replacement.quote, after);
  assert.ok(approvedWording.preservedInstructions.some(instruction => /file id/i.test(instruction.quote)));
});

test('A rejection is private, survives a lost response and allows a different proposal on the same sources', async () => {
  const fixture = setup({ loseDecisionResponse: true });
  const { engine, calls, records } = fixture;
  const initial = await prepare(fixture);
  const amended = await engine.amend(config, 'account-a', viewed, initial.confirmation, alternateReconciliation);
  await assert.rejects(engine.reject(config, 'account-b', viewed, initial.confirmation));
  const rejected = await engine.reject(config, 'account-a', viewed, amended.confirmation);
  const [onlyKey] = calls.creates;
  const rejectionRecord = records.get(onlyKey);
  assert.deepEqual(rejected, { status: 'proposal_rejected', rejectedAt: 100000 });
  assert.deepEqual(rejectionRecord, { ...rejected, proposalId: calls.signatures[0].claims.session });
  assert.equal(await engine.load(config, 'account-a', viewed), null);
  assert.equal((await engine.recheck(config, 'account-a', viewed)).status, 'draft_unavailable');
  await assert.rejects(engine.save(config, 'account-a', viewed, initial.confirmation, initial.draft), ReviewDecisionConflict);
  await assert.rejects(engine.save(config, 'account-a', viewed, amended.confirmation, amended.draft), ReviewDecisionConflict);
  assert.equal(records.size, 1);
  assert.equal(calls.resolutions.length, 0);

  const next = await prepare(fixture);
  const saved = await engine.save(config, 'account-a', viewed, next.confirmation, next.draft);
  assert.deepEqual(await engine.load(config, 'account-a', viewed), saved);
  assert.equal(await engine.load(config, 'account-b', viewed), null);
  assert.deepEqual(await engine.reject(config, 'account-a', viewed, initial.confirmation), rejected);
  assert.deepEqual(calls.creates, [onlyKey, onlyKey + ':1']);
  fixture.publish('<h2>Normal operations</h2><p>' + saved.draft.after + '</p>');
  assert.equal((await engine.recheck(config, 'account-a', viewed)).status, 'ready_for_human_confirmation');
  fixture.advance(86400000);
  assert.equal((await engine.recheck(config, 'account-a', viewed)).status, 'draft_unavailable');
});

test('Approval and rejection of the same proposal compete for one decision in either order', async () => {
  for (const rejectFirst of [false, true]) {
    const fixture = setup();
    const { engine, records } = fixture;
    const { confirmation, draft } = await prepare(fixture);
    const approve = () => engine.save(config, 'account-a', viewed, confirmation, draft);
    const reject = () => engine.reject(config, 'account-a', viewed, confirmation);
    const actions = rejectFirst ? [reject, approve] : [approve, reject];
    const [winner, loser] = await Promise.allSettled(actions.map(action => action()));
    assert.equal(winner.status, 'fulfilled');
    assert.equal(loser.status, 'rejected');
    assert.ok(loser.reason instanceof ReviewDecisionConflict);
    assert.equal(records.size, 1);
    assert.deepEqual(await engine.load(config, 'account-a', viewed), rejectFirst ? null : winner.value);
    if (rejectFirst) {
      fixture.publish('<h2>Normal operations</h2><p>' + draft.after + '</p>');
      const report = await engine.recheck(config, 'account-a', viewed);
      assert.equal(report.status, 'draft_unavailable');
      assert.equal(report.verificationToken, undefined);
    }
  }
});

test('Rechecking a published batch uses the signed-off draft for the old version, with no new writes', async () => {
  const body = calibration.pages.find(item => item.id === 'settlement-eu-guide').body;
  const ticket = calibration.tickets.find(item => item.id === 'batch-eu').description.join('\n');
  const variant = id => calibration.publishedVariants.find(item => item.id === id).body;
  const fixture = setup({ description: ticket, pageBody: body });
  const { engine, calls, records } = fixture;
  const proposal = { ...input, after: 'For production Europe, reconcile after the Settlement Closed signal.' };
  const { confirmation, draft } = await prepare(fixture, proposal);
  assert.equal((await engine.recheck(config, 'account-a', viewed)).status, 'draft_unavailable');
  const publicDraft = await engine.save(config, 'account-a', viewed, confirmation, draft);
  assert.deepEqual(Object.keys(publicDraft), ['source', 'draft', 'expiresAt', 'impact']);
  assert.equal((await engine.recheck(config, 'account-a', viewed)).status, 'awaiting_publication');
  const before = structuredClone(records);

  fixture.publish(variant('batch-eu-partial'));
  const partial = await engine.recheck(config, 'account-a', viewed);
  assert.equal(partial.status, 'still_active');
  assert.deepEqual(partial.findings[0].section, ['Daily checklist']);
  assert.equal(partial.reviewedVersion, 7);
  assert.equal(partial.publishedVersion, 8);

  fixture.publish(variant('batch-eu-complete'));
  const reopened = { ...viewed, pageVersion: 9 };
  assert.equal((await engine.recheck(config, 'account-a', reopened)).status, 'draft_unavailable');
  const complete = await engine.recheck(config, 'account-a', reopened, 7);
  assert.equal(complete.status, 'ready_for_human_confirmation');
  assert.equal(complete.publishedVersion, 9);
  assert.equal((await engine.recheck(config, 'account-b', reopened, 7)).status, 'draft_unavailable');
  await assert.rejects(engine.recheck(config, 'account-a', reopened, 10));
  assert.deepEqual(records, before);
  assert.equal(calls.creates.length, 1);
});

test('Recheck reauthorizes sources before looking up a draft and fails when Jira has changed', async () => {
  const fixture = setup();
  const { engine, calls } = fixture;
  const { confirmation, draft } = await prepare(fixture);
  await engine.save(config, 'account-a', viewed, confirmation, draft);
  const storedReads = calls.gets.length;
  fixture.publish('<h2>Normal operations</h2><p>' + draft.after + '</p>');
  fixture.setAccess(false);
  await assert.rejects(engine.recheck(config, 'account-a', viewed), ReviewSourceUnavailable);
  fixture.setAccess(true);
  fixture.setUpdated('2026-11-23T00:10:00Z');
  await assert.rejects(engine.recheck(config, 'account-a', viewed), ReviewSourceUnavailable);
  assert.equal(calls.gets.length, storedReads);
  fixture.setUpdated(viewed.jiraUpdated);
  fixture.setDescription('A separate reconciliation task is under review.');
  await assert.rejects(engine.recheck(config, 'account-a', viewed), ReviewSourceUnavailable);
  assert.equal(calls.creates.length, 1);
});

test('A draft saved before verification support remains readable and asks for a new baseline', async () => {
  const fixture = setup();
  const { engine, records, calls } = fixture;
  const { confirmation, draft } = await prepare(fixture);
  const original = await engine.save(config, 'account-a', viewed, confirmation, draft);
  records.set(calls.creates[0], original);
  assert.deepEqual(await engine.load(config, 'account-a', viewed), original);
  fixture.publish('<h2>Normal operations</h2><p>' + draft.after + '</p>');
  const result = await engine.recheck(config, 'account-a', viewed);
  assert.equal(result.status, 'insufficient_evidence');
  assert.deepEqual(result.reasons, ['baseline_unavailable']);
  assert.equal(calls.creates.length, 1);
});

test('The Agate handoff binds the catalogue quote to consent and checks publication with the other guide step intact', async () => {
  const fixture = agateFixture();
  const { engine, settings, recommendation, guide, calls, records } = fixture;
  const displayed = fixture.displayed();
  const { started, confirmation, draft } = await prepare(fixture, recommendation, settings, displayed);
  const evidence = await engine.readEvidence(settings, 'account-a', started.reference);
  assert.deepEqual(evidence.catalogue, {
    service: 'agate-sweep', section: 'Downstream consumers',
    quote: 'The ledger team validates totals using the guide Ledger balancing checks.',
  });
  assert.equal(draft.catalogueQuote, evidence.catalogue.quote);
  assert.equal(records.size, 0);
  await assert.rejects(engine.save(settings, 'account-a', displayed, confirmation, {
    ...draft, catalogueQuote: 'A different link was approved.',
  }));
  const saved = await engine.save(settings, 'account-a', displayed, confirmation, draft);
  assert.deepEqual(saved.source.catalogue, displayed.catalogue);
  assert.deepEqual(saved.impact.passage.section, ['Ledger operator checks']);
  assert.deepEqual(saved.impact.retained.map(item => [item.section, item.role, item.quote]), [
    [['Evidence'], 'instruction', 'Attach the exported file ID to the balancing ticket.'],
  ]);
  assert.ok(saved.impact.retained[0].path);
  assert.equal(records.get(calls.creates[0]).impact, undefined);
  assert.deepEqual(await engine.load(settings, 'account-a', displayed), saved);
  const before = structuredClone(records);

  const next = guide.replace(recommendation.before, recommendation.after);
  fixture.publish(next);
  const result = await engine.recheck(settings, 'account-a', displayed);
  assert.equal(result.status, 'ready_for_human_confirmation');
  assert.equal(result.catalogueVersion, 4);
  assert.equal(result.publishedVersion, 8);
  assert.equal(result.replacement.quote, draft.after);
  const preserved = 'Attach the exported file ID to the balancing ticket.';
  assert.equal(result.preservedInstructions[0].quote, preserved);
  assert.equal((await engine.recheck(settings, 'account-b', displayed)).status, 'draft_unavailable');

  fixture.publish(next.replace(preserved, 'File identification is optional.'));
  const changed = await engine.recheck(settings, 'account-a', fixture.displayed(fixture.catalogue, 9), 7);
  assert.equal(changed.status, 'insufficient_evidence');
  assert.ok(changed.reasons.includes('instruction_unverified'));
  assert.ok(changed.reasons.includes('instruction_added_or_changed'));
  assert.deepEqual(records, before);
  assert.equal(calls.creates.length, 1);
  assert.ok(calls.catalogueReads.length >= 10);
});

test('An Agate replacement must cite and preserve the named completion condition without a batch start clock', async () => {
  const fixture = agateFixture();
  const { engine, settings, recommendation, calls, records } = fixture;
  const displayed = fixture.displayed();
  const unsupported = 'Compare the exported totals after Snapshot Archived.';
  for (const proposal of [
    { ...recommendation, after: unsupported },
    { ...recommendation, after: 'Compare the exported totals after Snapshot Started.' },
    { ...recommendation, after: 'Wait for Snapshot Finalized.' },
    { ...recommendation, jiraQuote: 'The time-based handoff was retired.' },
  ]) {
    const result = await prepare(fixture, proposal, settings, displayed);
    assert.match(result.question, /same batch run/);
    assert.equal(result.confirmation, undefined);
  }
  const valid = await prepare(fixture, recommendation, settings, displayed);
  await assert.rejects(
    engine.amend(settings, 'account-a', displayed, valid.confirmation, unsupported),
    ReviewQuestionOnly,
  );
  assert.equal(calls.creates.length, 0);
  assert.equal(records.size, 0);
});

test('An earlier Agate draft with an unsupported completion event cannot verify a publication', async () => {
  const fixture = agateFixture();
  const { engine, settings, recommendation, guide, calls, records } = fixture;
  const displayed = fixture.displayed();
  const { confirmation, draft } = await prepare(fixture, recommendation, settings, displayed);
  await engine.save(settings, 'account-a', displayed, confirmation, draft);
  const [key] = calls.creates;
  const record = records.get(key);
  const after = 'Compare the exported totals after Snapshot Archived.';
  records.set(key, { ...record, draft: { ...record.draft, after } });
  fixture.publish(guide.replace(recommendation.before, after));
  const report = await engine.recheck(settings, 'account-a', displayed);
  assert.equal(report.status, 'insufficient_evidence');
  assert.deepEqual(report.reasons, ['batch_completion_unverified']);
  assert.equal(report.verificationToken, undefined);
  assert.equal(calls.resolutions.length, 0);
});

test('A restart draft preserves the order and scope attested by Jira through publication and confirmation', async () => {
  const jira = calibration.tickets.find(item => item.id === 'recovery-drain').description.join('\n');
  const guide = calibration.pages.find(item => item.id === 'order-restart-guide').body;
  const fixture = setup({ description: jira, pageBody: guide });
  const { engine, records, calls } = fixture;
  const draftInput = {
    jiraQuote: 'Before any normal worker restart, stop intake and wait for the queue depth to reach zero.',
    before: 'Restart the worker immediately.',
    after: 'Stop intake and wait for the queue depth to reach zero before restarting the worker.',
  };
  const reversed = 'Restart the worker, then stop intake and wait for the queue depth to reach zero.';
  for (const proposal of [
    { ...draftInput, after: reversed },
    { ...draftInput, after: 'Wait for the queue depth to reach zero before restarting the worker.' },
    { ...draftInput, after: draftInput.after.replace('zero', '2') },
    { ...draftInput, before: 'Restart the worker' },
    { ...draftInput, jiraQuote: 'Restart only after the drain is complete.' },
  ]) {
    const rejected = await prepare(fixture, proposal);
    assert.match(rejected.question, /normal restart/);
    assert.equal(rejected.confirmation, undefined);
  }
  fixture.setDescription(jira + '\nRestart the worker without waiting for the drain.');
  assert.match((await prepare(fixture, draftInput)).question, /normal restart/);
  fixture.setDescription(jira.replaceAll('production', 'staging'));
  assert.match((await prepare(fixture, draftInput)).question, /normal restart/);
  fixture.setDescription(jira);
  fixture.setPageBody('<h1>Declared emergency</h1>' + guide);
  assert.match((await prepare(fixture, draftInput)).question, /normal restart/);
  fixture.setPageBody(guide);

  const preview = await prepare(fixture, draftInput);
  assert.deepEqual(preview.draft, draftInput);
  await assert.rejects(engine.amend(config, 'account-a', viewed, preview.confirmation, reversed), ReviewQuestionOnly);
  assert.equal(records.size, 0);
  const saved = await engine.save(config, 'account-a', viewed, preview.confirmation, preview.draft);
  assert.deepEqual(await engine.load(config, 'account-a', viewed), saved);

  const [key] = calls.creates;
  const record = records.get(key);
  records.set(key, { ...record, draft: { ...record.draft, after: reversed }, verification: null });
  assert.equal(await engine.load(config, 'account-a', viewed), null);
  assert.equal((await engine.recheck(config, 'account-a', viewed)).status, 'insufficient_evidence');
  fixture.publish(guide.replace(draftInput.before, reversed));
  const earlier = await engine.recheck(config, 'account-a', viewed);
  assert.equal(earlier.status, 'insufficient_evidence');
  assert.deepEqual(earlier.reasons, ['procedure_prerequisite_unverified']);
  assert.equal(earlier.verificationToken, undefined);
  records.set(key, record);

  const rest = 'Check the queue depth.';
  const updated = guide.replace(draftInput.before, draftInput.after);
  const swapped = guide.replace(draftInput.before, rest).replace('<li>' + rest + '</li></ol>', '<li>' + draftInput.after + '</li></ol>');
  const extra = '<h2>Daily procedure</h2><ol><li>' + draftInput.before + '</li></ol>';
  for (const [body, reason] of [
    [swapped, 'procedure_order_unverified'],
    [updated.replace(rest, 'Check only for errors.'), 'instruction_unverified'],
    [updated + extra, 'instruction_added_or_changed'],
  ]) {
    fixture.publish(body);
    const report = await engine.recheck(config, 'account-a', viewed);
    assert.ok(report.reasons.includes(reason), reason);
    assert.equal(report.verificationToken, undefined);
  }
  fixture.publish(updated);
  const report = await engine.recheck(config, 'account-a', viewed);
  assert.equal(report.status, 'ready_for_human_confirmation');
  assert.equal(report.replacement.quote, draftInput.after);
  assert.ok(report.preservedInstructions.some(item => item.quote === rest));
  const confirm = () => engine.confirmPublication(config, 'account-a', viewed, report.verificationToken);
  const resolution = await confirm();
  assert.equal(resolution.status, 'resolved_verified');
  assert.deepEqual(await confirm(), resolution);
  assert.equal(calls.creates.length, 1);
  assert.equal(calls.resolutions.length, 2);
});

test('A recovery exception and an unresolved preflight cannot produce an approvable draft', async () => {
  const cases = [
    ['recovery-exception', 'violet-recovery-guide', {
      jiraQuote: 'In a declared emergency, immediate restart remains authorized if the affected region reports zero queued work.',
      before: 'Restart immediately only if the affected region reports zero queued work.',
      after: 'In a declared emergency, restart immediately.',
    }, /existing recovery exception/],
    ['recovery-conflict', 'coral-restart-guide', {
      jiraQuote: 'Release note: preflight can be skipped for verified clean partitions.',
      before: 'Restart the consumer after checking the current offsets.',
      after: 'On a verified clean partition, restart the consumer after checking the current offsets.',
    }, /what evidence establishes a clean partition/],
    ['recovery-consumer', 'refund-operator-guide', {
      jiraQuote: 'After promoting the replacement ledger, refund settlement must verify the account snapshot age before submitting any replay.',
      before: 'Submit a replay immediately after ledger promotion.',
      after: 'After ledger promotion, submit a replay if the snapshot is less than 24 hours old in all regions.',
    }, /snapshot age/],
  ];
  for (const [ticketId, pageId, proposal, question] of cases) {
    const description = calibration.tickets.find(item => item.id === ticketId).description.join('\n');
    const pageBody = calibration.pages.find(item => item.id === pageId).body;
    const fixture = setup({ description, pageBody });
    if (ticketId === 'recovery-consumer') {
      const session = await fixture.engine.start(config, 'account-a', viewed);
      assert.match(session.question, /connects this guide to the service/);
      assert.equal(fixture.records.size, 0);
      // Once the service is corroborated, verify the separate snapshot-age decision.
      fixture.setPageBody('<p>Service: refund-ledger</p>' + pageBody);
    }
    const result = await prepare(fixture, proposal);
    assert.match(result.question, question);
    assert.equal(result.confirmation, undefined);
    assert.equal(fixture.records.size, 0);
  }
});

test('A catalogue proof needs current permissions, the same service and the exact same-site link and citation', async () => {
  const fixture = agateFixture();
  const { engine, settings, catalogue, calls } = fixture;
  const displayed = fixture.displayed();
  const start = scope => engine.start(settings, 'account-a', scope);
  await assert.rejects(start(viewed), ReviewSourceUnavailable);
  await assert.rejects(start({ ...displayed, catalogue: { ...displayed.catalogue, digest: 'forged' } }), ReviewSourceUnavailable);
  fixture.setCatalogueAccess(false);
  await assert.rejects(start(displayed), ReviewSourceUnavailable);
  fixture.setCatalogueAccess(true);

  const body = catalogue.body.storage.value;
  for (const changed of [
    { ...catalogue, status: 'draft' },
    { ...catalogue, id: '54' },
    { ...catalogue, _links: { base: 'https://other.atlassian.net/wiki' } },
    ...[
      body.replace('/wiki/pages/42', '/wiki/pages/95'),
      body.replace('/wiki/pages/42', 'https://other.atlassian.net/wiki/pages/42'),
      body + '<p>Other handoff <a href="/wiki/pages/95">Second procedure</a>.</p>',
      body + '<p>See <a href="/wiki/pages/42">first</a> and <a href="/wiki/pages/95">second</a>.</p>',
      ...['<ul><li>LINK</li></ul>', '<table><tbody><tr><td>LINK</td></tr></tbody></table>',
        '<article><aside>LINK</aside></article>'].map(wrapper =>
        body + wrapper.replace('LINK', '<p>Also consult <a href="/wiki/pages/95">Other guide</a>.</p>')),
      body + '<p>' + 'Background detail. '.repeat(20) + '<a href="/wiki/pages/95">Other guide</a>.</p>',
      body + '<ul><li>Also consult <a href="/wiki/pages/95">Other guide</a>.</li></ul>',
      '<div hidden>' + body + '</div>',
      '<div aria-hidden="true">' + body + '</div>',
      '<div style="visibility: hidden">' + body + '</div>',
      body.replace('>Ledger balancing checks</a>', '><span hidden>Hidden label</span></a>'),
      body.replace('validates totals', 'checks totals'),
      body.replace('Service: agate-sweep', 'Service: other-service'),
    ].map(value => ({ ...catalogue, body: { storage: { value } } })),
  ]) {
    fixture.setCatalogue(changed);
    await assert.rejects(start(displayed), ReviewSourceUnavailable);
  }
  assert.equal(calls.signatures.length, 0);
  assert.equal(calls.creates.length, 0);
});

test('Catalogue access or version changes suspend Rovo delivery, consent and recheck of the old chain', async () => {
  const fixture = agateFixture();
  const { engine, settings, recommendation, calls } = fixture;
  const displayed = fixture.displayed();
  const { started, proposal, confirmation, draft } = await prepare(fixture, recommendation, settings, displayed);
  fixture.setCatalogueAccess(false);
  await assert.rejects(engine.readEvidence(settings, 'account-a', started.reference), ReviewSourceUnavailable);
  await assert.rejects(engine.prepare(settings, 'account-a', { reference: started.reference, ...recommendation }), ReviewSourceUnavailable);
  await assert.rejects(engine.preview(settings, 'account-a', displayed, proposal), ReviewSourceUnavailable);
  await assert.rejects(engine.amend(settings, 'account-a', displayed, confirmation, 'Wait for Snapshot Finalized.'), ReviewSourceUnavailable);
  await assert.rejects(engine.reject(settings, 'account-a', displayed, confirmation), ReviewSourceUnavailable);
  await assert.rejects(engine.save(settings, 'account-a', displayed, confirmation, draft), ReviewSourceUnavailable);
  assert.equal(calls.events.length, 1);
  assert.equal(calls.creates.length, 0);
  assert.equal(calls.gets.length, 0);

  fixture.setCatalogueAccess(true);
  await engine.save(settings, 'account-a', displayed, confirmation, draft);
  const storedReads = calls.gets.length;
  const changed = { ...fixture.catalogue, version: { number: 5 } };
  fixture.setCatalogue(changed);
  const refreshed = fixture.displayed(changed);
  await assert.rejects(engine.save(settings, 'account-a', refreshed, confirmation, draft), ReviewSourceUnavailable);
  await assert.rejects(engine.recheck(settings, 'account-a', displayed), ReviewSourceUnavailable);
  assert.equal(calls.gets.length, storedReads);
  assert.equal((await engine.recheck(settings, 'account-a', refreshed)).status, 'draft_unavailable');
  assert.equal(calls.creates.length, 1);
});

test('A separate Agate confirmation persists once and is readable after the private draft expires', async () => {
  const fixture = agateFixture();
  const { engine, settings, recommendation, guide, catalogue, calls, records } = fixture;
  const displayed = fixture.displayed();
  const { confirmation, draft } = await prepare(fixture, recommendation, settings, displayed);
  const saved = await engine.save(settings, 'account-a', displayed, confirmation, draft);
  const next = guide.replace(recommendation.before, recommendation.after);
  fixture.publish(next);
  const report = await engine.recheck(settings, 'account-a', displayed);
  assert.equal(report.status, 'ready_for_human_confirmation');
  assert.equal(typeof report.verificationToken, 'string');
  assert.equal(records.size, 1);
  assert.equal(calls.resolutions.length, 0);
  await assert.rejects(engine.confirmPublication(settings, 'account-a', displayed, confirmation));
  await assert.rejects(engine.confirmPublication(settings, 'account-b', displayed, report.verificationToken));
  assert.equal(calls.resolutions.length, 0);

  const confirm = () => engine.confirmPublication(settings, 'account-a', displayed, report.verificationToken);
  const [first, second] = await Promise.all([confirm(), confirm()]);
  assert.deepEqual(first, second);
  assert.equal(first.status, 'resolved_verified');
  assert.equal(first.reviewedVersion, 7);
  assert.equal(first.publishedVersion, 8);
  assert.equal(first.catalogueVersion, 4);
  assert.equal(records.size, 3);
  const record = records.get(calls.resolutions[0]);
  assert.equal(record.actor, 'account-a');
  assert.deepEqual(record.proof.reviewed, saved.source);
  assert.equal(record.proof.published.pageVersion, 8);
  assert.doesNotMatch(JSON.stringify(record), /Snapshot Finalized|exported totals/);

  fixture.advance(24 * 60 * 60 * 1000);
  const reopened = fixture.displayed(catalogue, 8);
  assert.deepEqual(await engine.loadPublicationConfirmation(settings, 'account-a', reopened), first);
  assert.equal(await engine.loadPublicationConfirmation(settings, 'account-b', reopened), null);
  fixture.setPageBody(next + '<p>Unverified text with the same version number.</p>');
  assert.equal(await engine.loadPublicationConfirmation(settings, 'account-a', reopened), null);
  fixture.setPageBody(next);
  // Confirmations written before the index existed still use the original key.
  const indexKey = [...records.keys()].find(key => key.startsWith('review:publication-index:'));
  assert.equal(records.delete(indexKey), true);
  assert.equal(await engine.loadPublicationConfirmation(settings, 'account-a', reopened), null);
  assert.deepEqual(await engine.recheck(settings, 'account-a', reopened, 7), first);
  assert.deepEqual(await engine.loadPublicationConfirmation(settings, 'account-a', reopened), first);
  assert.equal((await engine.recheck(settings, 'account-b', reopened, 7)).status, 'draft_unavailable');
  fixture.setCatalogueAccess(false);
  await assert.rejects(engine.recheck(settings, 'account-a', reopened, 7), ReviewSourceUnavailable);
  await assert.rejects(engine.loadPublicationConfirmation(settings, 'account-a', reopened), ReviewSourceUnavailable);
  assert.equal(records.size, 3);
});

test('A newer publication invalidates the attestation from the earlier version', async () => {
  const fixture = setup();
  const { engine, records, calls } = fixture;
  const { confirmation, draft } = await prepare(fixture);
  await engine.save(config, 'account-a', viewed, confirmation, draft);
  const next = '<h2>Normal operations</h2><p>' + draft.after + '</p>';
  fixture.publish(next);
  const report = await engine.recheck(config, 'account-a', viewed);
  const recorded = await engine.confirmPublication(config, 'account-a', viewed, report.verificationToken);
  assert.equal(recorded.status, 'resolved_verified');
  fixture.publish(next);
  assert.equal(await engine.loadPublicationConfirmation(config, 'account-a', { ...viewed, pageVersion: 9 }), null);
  assert.deepEqual(await engine.recheck(config, 'account-a', viewed), {
    reviewedVersion: 7, publishedVersion: 9, status: 'confirmation_stale',
  });
  await assert.rejects(engine.confirmPublication(config, 'account-a', viewed, report.verificationToken), ReviewSourceUnavailable);
  assert.equal(calls.resolutions.length, 2);
  assert.equal(records.size, 3);
});

test('A changed source, expired verification or incomplete publication cannot create an attestation', async () => {
  const changes = [
    fixture => fixture.publish('<p>Another publication</p>'),
    fixture => fixture.setPageBody('<p>Content with the same version label</p>'),
    fixture => fixture.setUpdated('2026-11-23T00:10:00Z'),
    fixture => fixture.setCatalogue({ ...fixture.catalogue, version: { number: 5 } }),
    fixture => fixture.setCatalogueAccess(false),
    fixture => fixture.setAccess(false),
    fixture => fixture.advance(10 * 60 * 1000 + 1),
  ];
  for (const change of changes) {
    const fixture = agateFixture();
    const { engine, settings, recommendation, guide, calls, records } = fixture;
    const displayed = fixture.displayed();
    const { confirmation, draft } = await prepare(fixture, recommendation, settings, displayed);
    await engine.save(settings, 'account-a', displayed, confirmation, draft);
    fixture.publish(guide);
    const incomplete = await engine.recheck(settings, 'account-a', displayed);
    assert.equal(incomplete.status, 'still_active');
    assert.equal(incomplete.verificationToken, undefined);
    fixture.publish(guide.replace(draft.before, draft.after));
    const ready = await engine.recheck(settings, 'account-a', displayed);
    assert.equal(ready.status, 'ready_for_human_confirmation');
    change(fixture);
    await assert.rejects(engine.confirmPublication(settings, 'account-a', displayed, ready.verificationToken));
    assert.equal(calls.resolutions.length, 0);
    assert.equal(records.size, 1);
  }
});

test('An uncertain storage response recovers the same saved verification', async () => {
  const fixture = setup({ loseResolutionResponse: true });
  const { engine, calls, records } = fixture;
  const { confirmation, draft } = await prepare(fixture);
  await engine.save(config, 'account-a', viewed, confirmation, draft);
  fixture.publish('<h2>Normal operations</h2><p>' + draft.after + '</p>');
  const check = await engine.recheck(config, 'account-a', viewed);
  const first = await engine.confirmPublication(config, 'account-a', viewed, check.verificationToken);
  fixture.advance(10);
  assert.deepEqual(await engine.confirmPublication(config, 'account-a', viewed, check.verificationToken), first);
  assert.deepEqual(await engine.recheck(config, 'account-a', viewed), first);
  assert.equal(calls.resolutions.length, 2);
  assert.equal(records.size, 3);
});

test('Unverified quotes and inaccessible or stale evidence prevent delivery and storage', async () => {
  const fixture = setup();
  const { engine, calls, records } = fixture;
  const { started, proposal, confirmation, draft } = await prepare(fixture);
  await assert.rejects(engine.prepare(config, 'account-a', {
    reference: started.reference, ...input, jiraQuote: 'An unsupported citation.',
  }));
  fixture.setAccess(false);
  await assert.rejects(engine.readEvidence(config, 'account-a', started.reference), ReviewSourceUnavailable);
  await assert.rejects(engine.preview(config, 'account-a', viewed, proposal), ReviewSourceUnavailable);
  await assert.rejects(engine.save(config, 'account-a', viewed, confirmation, draft), ReviewSourceUnavailable);
  await assert.rejects(engine.load(config, 'account-a', viewed), ReviewSourceUnavailable);
  fixture.setAccess(true);
  fixture.setVersion(8);
  await assert.rejects(engine.prepare(config, 'account-a', { reference: started.reference, ...input }), ReviewSourceUnavailable);
  await assert.rejects(engine.save(config, 'account-a', viewed, confirmation, draft), ReviewSourceUnavailable);
  assert.equal(records.size, 0);
  assert.equal(calls.creates.length, 0);
  assert.equal(calls.gets.length, 0);
  assert.equal(calls.events.length, 1);
});

test('Version and access refusals preserve the original KVS record and leave any new key empty', async () => {
  const laterJira = '2026-11-23T00:10:00Z';
  for (const change of ['Jira', 'Confluence', 'access']) {
    const fixture = setup();
    const { engine, calls, records } = fixture;
    const initial = await prepare(fixture);
    const saved = await engine.save(config, 'account-a', viewed, initial.confirmation, initial.draft);
    assert.deepEqual(await engine.load(config, 'account-a', viewed), saved);
    const [oldKey] = calls.creates;
    assert.equal(calls.gets.at(-1), oldKey);
    const before = structuredClone(records);
    const alternate = await prepare(fixture, { ...input, after: alternateReconciliation });
    const current = { ...viewed };
    if (change === 'Jira') {
      current.jiraUpdated = laterJira;
      fixture.setUpdated(laterJira);
    } else if (change === 'Confluence') {
      current.pageVersion++;
      fixture.setVersion(current.pageVersion);
    } else {
      fixture.setAccess(false);
    }
    await assert.rejects(engine.save(config, 'account-a', viewed, alternate.confirmation, alternate.draft), ReviewSourceUnavailable);
    await assert.rejects(engine.amend(config, 'account-a', viewed, alternate.confirmation, 'Wait for Settlement Closed.'), ReviewSourceUnavailable);
    await assert.rejects(engine.reject(config, 'account-a', viewed, alternate.confirmation), ReviewSourceUnavailable);
    if (change === 'access') {
      await assert.rejects(engine.load(config, 'account-a', viewed), ReviewSourceUnavailable);
    } else {
      await assert.rejects(engine.save(config, 'account-a', current, alternate.confirmation, alternate.draft));
      assert.equal(await engine.load(config, 'account-a', current), null);
      const newKey = calls.gets.at(-1);
      assert.notEqual(newKey, oldKey);
      assert.equal(records.has(newKey), false);
    }
    assert.deepEqual(calls.creates, [oldKey]);
    assert.deepEqual(records, before);
  }
});

test('Concurrent confirmations of distinct proposals leave exactly the winning displayed draft', async () => {
  const fixture = setup();
  const { engine, records } = fixture;
  const first = await prepare(fixture);
  const alternate = await prepare(fixture, { ...input, after: alternateReconciliation });
  const results = await Promise.allSettled([first, alternate].map(({ confirmation, draft }) =>
    engine.save(config, 'account-a', viewed, confirmation, draft)));
  const winner = results.findIndex(result => result.status === 'fulfilled');
  assert.deepEqual(results.map(result => result.status).sort(), ['fulfilled', 'rejected']);
  assert.notEqual(first.started.channel, alternate.started.channel);
  assert.equal(records.size, 1);
  assert.deepEqual((await engine.load(config, 'account-a', viewed)).draft, [first.draft, alternate.draft][winner]);
});

test('Reference and draft expire and remain bound to the actor and installation', async () => {
  const fixture = setup();
  const { engine, calls } = fixture;
  const { started, proposal, confirmation, draft } = await prepare(fixture);
  await assert.rejects(engine.readEvidence(config, 'account-b', started.reference));
  await assert.rejects(engine.readEvidence({ ...config, installation: 'other' }, 'account-a', started.reference));
  await assert.rejects(engine.preview(config, 'account-b', viewed, proposal));
  const changed = (proposal[0] === 'A' ? 'B' : 'A') + proposal.slice(1);
  await assert.rejects(engine.preview(config, 'account-a', viewed, changed));
  fixture.advance(600000);
  await assert.rejects(engine.readEvidence(config, 'account-a', started.reference));
  await assert.rejects(engine.save(config, 'account-a', viewed, confirmation, draft));
  await assert.rejects(engine.amend(config, 'account-a', viewed, confirmation, 'Wait for Settlement Closed.'));
  await assert.rejects(engine.reject(config, 'account-a', viewed, confirmation));
  assert.equal(calls.creates.length, 0);
});

test('Forge model suggestions use bounded authorized excerpts and require separate consent', async () => {
  for (const fixture of [agateFixture(), dispatchFixture()]) {
    const { engine, calls, records, recommendation } = fixture;
    const selected = fixture.displayed?.() ?? viewed;
    const settings = fixture.settings ?? config;
    const result = await engine.suggest(settings, 'account-a', selected, excerpts => {
      assert.deepEqual(Object.keys(excerpts).sort(), fixture.catalogue ? ['catalogue', 'confluence', 'impact', 'jira'] : ['confluence', 'impact', 'jira']);
      if (fixture.catalogue) assert.deepEqual(Object.keys(excerpts.catalogue).sort(), ['quote', 'section', 'service']);
      assert.ok(excerpts.jira.includes(recommendation.jiraQuote));
      assert.ok(excerpts.confluence.includes(recommendation.before));
      return recommendation;
    });
    assert.equal(result.draft?.after, recommendation.after);
    assert.equal(calls.reads.length, 2);
    assert.equal(calls.catalogueReads.length, fixture.catalogue ? 2 : 0);
    assert.deepEqual([calls.events, calls.signatures, calls.gets, calls.creates], [[], [], [], []]);
    await assert.rejects(engine.save(settings, 'account-b', selected, result.confirmation, result.draft));
    await assert.rejects(engine.save(settings, 'account-a', selected, result.confirmation, { ...result.draft, after: 'Changed' }));
    assert.equal(records.size, 0);
    const saved = await engine.save(settings, 'account-a', selected, result.confirmation, result.draft);
    assert.deepEqual(saved.draft, result.draft);
    assert.equal(records.size, 1);
  }
});

test('Changed model sources and revoked access suppress even an in-flight abstention or error', async () => {
  for (const outcome of ['replace', 'abstain', 'error']) {
    for (const change of ['version', 'access', 'catalogue']) {
      const f = agateFixture();
      await assert.rejects(f.engine.suggest(f.settings, 'account-a', f.displayed(), () => {
        if (change === 'access') f.setAccess(false);
        if (change === 'version') f.setVersion(viewed.pageVersion + 1);
        if (change === 'catalogue') f.setCatalogueAccess(false);
        if (outcome === 'error') throw new Error('model failed');
        return outcome === 'replace' ? f.recommendation : null;
      }), ReviewSourceUnavailable);
      assert.equal(f.records.size, 0);
    }
  }
});

test('Insufficient, hidden and over-budget evidence stays out of the model request', async () => {
  const ticket = calibration.tickets.find(item => item.id === 'batch-start');
  const guide = calibration.pages.find(item => item.id === 'settlement-archive-guide');
  for (const fixture of [
    setup({ description: ticket.description.join('\n'), pageBody: guide.body }),
    setup({ pageBody: '<p>Check.</p><div aria-hidden="true">Protected</div>' }),
    setup({ pageBody: '<p>' + 'x'.repeat(10001) + '</p>' }),
    setup({ description: Array(41).fill(input.jiraQuote).join('\n') }),
    setup({ description: input.jiraQuote + '\nException: /wiki/pages/452' }),
    setup({ description: { type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'text', text: input.jiraQuote },
    ] }, { type: 'paragraph', content: [{ type: 'text', text: 'Deployment postponed',
      marks: [{ type: 'link', attrs: { href: 'https://fixture.atlassian.net/wiki/pages/452' } }] }] }] } }),
  ]) {
    let invoked = false;
    const result = await fixture.engine.suggest(config, 'account-a', viewed, () => { invoked = true; });
    assert.equal(invoked, false);
    assert.ok(result.question);
    assert.equal(result.confirmation, undefined);
    assert.equal(fixture.records.size, 0);
  }
});

test('Abstention, invented citations, unsupported edits and model outages produce no approvable draft', async () => {
  const f = dispatchFixture();
  for (const proposal of [null, { ...f.recommendation, jiraQuote: 'invented' },
    { ...f.recommendation, after: f.recommendation.after + ' Disable the queue.' }]) {
    const result = await f.engine.suggest(config, 'account-a', viewed, () => proposal);
    assert.ok(result.question);
    assert.equal(result.confirmation, undefined);
  }
  assert.deepEqual(await f.engine.suggest(config, 'account-a', viewed, () => { throw new Error('private failure'); }), { unavailable: true });
  const other = setup();
  const european = await other.engine.suggest(config, 'account-a', viewed, () => input);
  assert.equal(european.draft.after, input.after);
  for (const after of [input.after.replace('Europe', 'APAC'), 'Reconcile after Settlement Closed.']) {
    assert.ok((await other.engine.suggest(config, 'account-a', viewed, () => ({ ...input, after }))).question);
  }
  assert.equal(f.records.size + other.records.size, 0);
});

test('Model batch suggestions preserve the action and exclude historical, training and out-of-scope passages', async () => {
  const f = agateFixture();
  for (const after of ['For production APAC, compare the exported totals after Snapshot Finalized.',
    'Skip normal checks, then compare the exported totals after Snapshot Finalized.']) {
    const result = await f.engine.suggest(f.settings, 'account-a', f.displayed(), () => ({ ...f.recommendation, after }));
    assert.ok(result.question);
  }
  for (const title of ['Training', 'Historical instructions', 'Staging', 'APAC', 'Archive</h2><h3>Normal operations']) {
    f.setPageBody(f.guide.replace('Ledger operator checks', title));
    assert.ok((await f.engine.suggest(f.settings, 'account-a', f.displayed(), () => f.recommendation)).question);
  }
  assert.equal(f.records.size, 0);
});

test('A batch proposal keeps the current business date and the separately published evidence instruction', async () => {
  const jiraQuote = 'Wait for Export Validated for the business date of the current batch before comparing the entries.';
  const before = 'Compare the entries of the batch at 21:10 UTC.';
  const after = 'Compare the entries of the batch after Export Validated for the business date of the current batch.';
  const retained = 'Attach the summary to the control ticket.';
  const guide = '<h2>Normal operations</h2><p>Service: journal-export</p><p>' +
    before + '</p><p>' + retained + '</p>';
  const description = 'Service: journal-export\nEnvironment: production\n' + jiraQuote;
  const f = setup({ description, pageBody: guide });
  const proposal = { jiraQuote, before, after };
  for (const invalid of [
    after.replace(' for the business date of the current batch', ''),
    after.replace('current batch', 'previous batch'),
    after.replace('Export Validated', 'Export Started'),
    after.replace('Compare the entries of the batch', 'Compare the entries'),
    after.replace('Compare the entries of the batch', 'Compare the balances of the batch'),
  ]) {
    const result = await f.engine.suggest(config, 'account-a', viewed, () => ({ ...proposal, after: invalid }));
    assert.ok(result.question, invalid);
    assert.equal(result.confirmation, undefined);
  }
  const conflicting = setup({ description: description + '\nWait for Export Validated before comparing the entries of the batch.',
    pageBody: guide });
  assert.ok((await conflicting.engine.suggest(config, 'account-a', viewed, () => proposal)).question);

  const preview = await f.engine.suggest(config, 'account-a', viewed, () => proposal);
  assert.deepEqual(preview.draft, proposal);
  assert.ok(preview.impact.retained.some(passage => passage.quote === retained));
  assert.equal(f.records.size, 0);
  await f.engine.save(config, 'account-a', viewed, preview.confirmation, preview.draft);
  f.publish(guide.replace(before, after).replace('<p>' + retained + '</p>', ''));
  const incomplete = await f.engine.recheck(config, 'account-a', viewed);
  assert.ok(incomplete.reasons.includes('instruction_unverified'));
  assert.equal(incomplete.verificationToken, undefined);
  f.publish(guide.replace(before, after));
  assert.equal((await f.engine.recheck(config, 'account-a', viewed)).status, 'ready_for_human_confirmation');
});

test('A feature flag replacement preserves other audiences through proposal and publication', async () => {
  const jiraQuote = 'Enable dense_view for the pilot group in production.';
  const before = 'Keep dense_view disabled for the pilot group.';
  const after = 'Enable dense_view for the pilot group.';
  const retained = 'Keep dense_view disabled for external accounts.';
  const description = ['Service: console-ui', 'Environment: production', 'Deployment status: Deployed to production', jiraQuote].join('\n');
  const guide = '<h2>Normal operations</h2><p>Service: console-ui</p><p>' + before + '</p><p>' + retained + '</p>';
  const proposal = { jiraQuote, before, after };
  const f = setup({ description, pageBody: guide });
  const suggest = (fixture, candidate) => fixture.engine.suggest(config, 'account-a', viewed, () => candidate);
  for (const unsafe of [
    { ...proposal, after: 'Enable dense_view.' },
    { ...proposal, after: after.replace('pilot', 'external') },
    { ...proposal, after: after.replace('dense_view', 'dense_view_v2') },
    { ...proposal, after: after + ' Enable dense_view for external accounts.' },
    { ...proposal, before: retained, after: 'Enable dense_view for external accounts.' },
    { ...proposal, jiraQuote: 'Deployment status: Deployed to production' },
  ]) {
    // The unsafe text never becomes a draft: the engine falls back to the exact source rule.
    const result = await suggest(f, unsafe);
    assert.equal(result.question, undefined);
    assert.equal(result.proposedBy, 'source_rule');
    assert.deepEqual(result.draft, proposal);
  }
  for (const ambiguous of [
    setup({ description: description + '\nDisable dense_view for the pilot group in production.', pageBody: guide }),
    setup({ description: description.replace('Deployed to production', 'Deployed to staging'), pageBody: guide }),
    setup({ description, pageBody: guide.replace('Normal operations', 'History') }),
    setup({ description, pageBody: guide + '<p>Enable dense_view for all accounts.</p>' }),
  ]) {
    assert.ok((await suggest(ambiguous, proposal)).question);
  }

  const preview = await suggest(f, proposal);
  assert.deepEqual(preview.draft, proposal);
  assert.equal(preview.impact.family, 'flag');
  assert.ok(preview.impact.retained.some(item => item.quote === retained));
  assert.equal(f.records.size, 0);
  await assert.rejects(f.engine.amend(config, 'account-a', viewed, preview.confirmation,
    'Enable dense_view for all accounts.'), ReviewQuestionOnly);
  await f.engine.save(config, 'account-a', viewed, preview.confirmation, preview.draft);
  const saved = await f.engine.load(config, 'account-a', viewed);
  assert.equal(saved.draft.after, after);
  assert.equal(await f.engine.load(config, 'account-b', viewed), null);

  const published = guide.replace(before, after);
  for (const unsafe of [published.replace('<p>' + retained + '</p>', ''),
    published.replace(retained, 'Enable dense_view for external accounts.'), published + '<p>' + before + '</p>']) {
    f.publish(unsafe);
    const result = await f.engine.recheck(config, 'account-a', viewed);
    assert.equal(result.verificationToken, undefined);
  }
  f.publish(published);
  const result = await f.engine.recheck(config, 'account-a', viewed);
  assert.equal(result.status, 'ready_for_human_confirmation');
  assert.ok(result.preservedInstructions.some(item => item.quote === retained));
  assert.equal((await f.engine.confirmPublication(config, 'account-a', viewed,
    result.verificationToken)).status, 'resolved_verified');
});

test('Model requests require a corroborated service for project discovery and reject contradictory declarations', async () => {
  for (const guideService of ['unrelated-job', 'waybill-edge</p><p>Service: unrelated-job', 'waybill-edge and unrelated-job']) {
    const f = dispatchFixture();
    f.setPageBody(f.guide.replace('waybill-edge', guideService));
    let sent = false;
    const result = await f.engine.suggest(config, 'account-a', viewed, () => { sent = true; });
    assert.match(result.question, /service/);
    assert.equal(sent, false);
  }
  const f = setup();
  const selected = { ...viewed, reviewSelection: f.engine.issueSelection(project, 'account-a', viewed) };
  const settings = f.engine.configForPanel(project, 'account-a', selected);
  let sent = false;
  assert.match((await f.engine.suggest(settings, 'account-a', selected, () => { sent = true; })).question, /service/);
  assert.equal(sent, false);
});

test('The model can propose a complete ordered restart and cannot reclassify historical endpoint procedures', async () => {
  const jira = calibration.tickets.find(item => item.id === 'recovery-drain').description.join('\n');
  const guide = calibration.pages.find(item => item.id === 'order-restart-guide').body;
  const f = setup({ description: jira, pageBody: guide });
  const change = {
    jiraQuote: 'Before any normal worker restart, stop intake and wait for the queue depth to reach zero.',
    before: 'Restart the worker immediately.',
    after: 'Stop intake and wait for the queue depth to reach zero before restarting the worker.',
  };
  const preview = await f.engine.suggest(config, 'account-a', viewed, () => change);
  assert.deepEqual(preview.draft, change);
  await assert.rejects(f.engine.amend(config, 'account-a', viewed, preview.confirmation,
    'Restart the worker, then stop intake.'), ReviewQuestionOnly);
  const historical = dispatchFixture();
  historical.setPageBody(historical.guide.replace('Normal operations', 'Historical instructions'));
  assert.ok((await historical.engine.suggest(config, 'account-a', viewed, () => historical.recommendation)).question);
});

test('Both AI channels block an unrelated service and an invented region before human consent', async () => {
  const f = agateFixture();
  const displayed = f.displayed();
  const unsafe = { ...f.recommendation, after: 'For production APAC, compare the exported totals after Snapshot Finalized.' };
  assert.ok((await f.engine.suggest(f.settings, 'account-a', displayed, () => unsafe)).question);
  const rovo = await prepare(f, unsafe, f.settings, displayed);
  assert.ok(rovo.question);
  assert.equal(rovo.confirmation, undefined);
  const standalone = setup({ description: 'Service: agate-sweep\n' + f.recommendation.jiraQuote,
    pageBody: '<p>Service: unrelated-job</p>' + f.guide });
  const selected = { ...viewed, reviewSelection: standalone.engine.issueSelection(project, 'account-a', viewed) };
  const settings = standalone.engine.configForPanel(project, 'account-a', selected);
  const session = await standalone.engine.start(settings, 'account-a', selected);
  assert.equal(session.mode, 'question');
  assert.match(session.question, /connects this guide/);
  assert.equal((await standalone.engine.readEvidence(project, 'account-a', session.reference)).mode, 'question');
  await assert.rejects(standalone.engine.prepare(project, 'account-a', { ...unsafe, reference: session.reference }), ReviewQuestionOnly);
  assert.equal(standalone.records.size + f.records.size, 0);
});

test('A saved baseline from before the shared AI scope check cannot authorize a new closure', async () => {
  const f = agateFixture();
  const viewed = f.displayed();
  const preview = await prepare(f, f.recommendation, f.settings, viewed);
  await f.engine.save(f.settings, 'account-a', viewed, preview.confirmation, preview.draft);
  const record = f.records.get(f.calls.creates[0]);
  delete record.verification.reviewedScopeVersion;
  f.publish(f.guide.replace(f.recommendation.before, f.recommendation.after));
  const report = await f.engine.recheck(f.settings, 'account-a', viewed);
  assert.deepEqual(report.reasons, ['baseline_unavailable']);
  assert.equal(report.verificationToken, undefined);
});

test('An aligned published batch instruction can be kept privately without creating a draft', async () => {
  const fixture = agateFixture();
  const { calls, displayed, guide, recommendation, records, settings, engine } = fixture;
  const current = guide.replace(recommendation.before, recommendation.after);
  fixture.setPageBody(current);
  const proposal = await engine.checkAlignment(settings, 'account-a', displayed());
  assert.equal(proposal.family, 'batch');
  assert.match(proposal.jiraQuote, /Snapshot Finalized/u);
  assert.deepEqual(proposal.passages.map(({ section, quote }) => [section, quote]), [
    [['Ledger operator checks'], recommendation.after],
    [['Evidence'], 'Attach the exported file ID to the balancing ticket.'],
  ]);
  assert.equal(proposal.source.pageVersion, viewed.pageVersion);
  assert.equal(proposal.source.catalogue.pageVersion, 4);
  assert.equal(records.size, 0);
  await assert.rejects(engine.confirmAlignment(settings, 'account-b', displayed(), proposal.confirmation));

  const confirm = () => engine.confirmAlignment(settings, 'account-a', displayed(), proposal.confirmation);
  const [a, retry] = await Promise.all([confirm(), confirm()]);
  assert.deepEqual(retry, a);
  assert.deepEqual(await engine.checkAlignment(settings, 'account-a', displayed()), a);
  const accountB = await engine.checkAlignment(settings, 'account-b', displayed());
  assert.equal(accountB.confirmedAt, undefined);
  assert.ok(accountB.confirmation);
  assert.equal(calls.creates.length, 0);
  assert.equal(records.size, 1);
  assert.equal((await engine.load(settings, 'account-a', displayed())), null);

  fixture.publish(current);
  await assert.rejects(confirm(), ReviewSourceUnavailable);
  const revised = await engine.checkAlignment(settings, 'account-a', displayed(undefined, viewed.pageVersion + 1));
  assert.equal(revised.confirmedAt, undefined);
  assert.ok(revised.confirmation);
  fixture.setCatalogueAccess(false);
  await assert.rejects(engine.checkAlignment(settings, 'account-a', displayed(undefined, viewed.pageVersion + 1)),
    ReviewSourceUnavailable);
});

test('An aligned regional cache profile keeps both scoped instructions and records a private decision', async () => {
  const jiraQuote = 'Switch the Belgium cache to the compact profile.';
  const setting = 'Use the compact profile for Belgium.';
  const retained = 'Keep the standard profile for the other regions.';
  const description = ['Service: invoice-cache', 'Environment: production',
    'Deployment status: Deployed to production', jiraQuote].join('\n');
  const pageBody = '<h2>Normal operations</h2><p>Service: invoice-cache</p><p>' +
    setting + '</p><p>' + retained + '</p>';
  for (const variant of [
    { pageBody: pageBody.replace('Belgium', 'Switzerland') },
    { pageBody: pageBody.replace('compact', 'standard') },
    { pageBody: pageBody.replace(setting, 'Use the compact profile.') },
    { pageBody: pageBody.replace('<p>' + retained + '</p>', '') },
    { pageBody: pageBody + '<p>Use the standard profile for Belgium.</p>' },
    { pageBody: pageBody.replace('Normal operations', 'History') },
    { pageBody: pageBody.replace('invoice-cache', 'unrelated-cache') },
    { description: description.replace('Deployed to production', 'Deployed to staging') },
    { description: description + '\nSwitch the Belgium cache to the standard profile.' },
  ]) {
    const f = setup({ description, pageBody, ...variant });
    const result = await f.engine.checkAlignment(config, 'account-a', viewed);
    assert.ok(result.question, JSON.stringify(variant));
    assert.equal(result.confirmation, undefined);
    assert.equal(f.records.size, 0);
  }

  const { engine, records, calls, publish } = setup({ description, pageBody });
  const review = await engine.checkAlignment(config, 'account-a', viewed);
  assert.equal(review.family, 'configuration');
  assert.equal(review.jiraQuote, jiraQuote);
  assert.equal(review.source.pageVersion, viewed.pageVersion);
  assert.deepEqual(review.passages.map(passage => passage.quote), [setting, retained]);
  assert.equal(records.size, 0);
  await assert.rejects(engine.confirmAlignment(config, 'account-b', viewed, review.confirmation));
  const confirmed = await engine.confirmAlignment(config, 'account-a', viewed, review.confirmation);
  assert.deepEqual(await engine.checkAlignment(config, 'account-a', viewed), confirmed);
  assert.equal((await engine.checkAlignment(config, 'account-b', viewed)).confirmedAt, undefined);
  assert.equal(calls.creates.length, 0);
  assert.equal(records.size, 1);

  publish(pageBody);
  await assert.rejects(engine.confirmAlignment(config, 'account-a', viewed, review.confirmation), ReviewSourceUnavailable);
  const latest = { ...viewed, pageVersion: viewed.pageVersion + 1 };
  assert.equal((await engine.checkAlignment(config, 'account-a', latest)).confirmedAt, undefined);
});

const scopedChanges = [
  {
    family: 'configuration', service: 'claims-cache', scope: 'Switzerland', otherScope: 'Belgium',
    jiraQuote: 'Switch the Switzerland cache to the fast profile.',
    before: 'Use the standard profile for Switzerland.', after: 'Use the fast profile for Switzerland.',
    retained: 'Keep the standard profile for the other regions.',
  },
  {
    family: 'network', service: 'clearing-link', scope: 'Lyon', otherScope: 'Nantes',
    jiraQuote: 'The Lyon site switched to the new Iris gateway.',
    before: 'For the Lyon site, use the Olympe gateway.', after: 'For the Lyon site, use the Iris gateway.',
    retained: 'The Nantes site continues to use Olympe.',
    conflictingRetained: 'The Lyon site continues to use Olympe.',
  },
  {
    family: 'network', service: 'freight-link', scope: 'Lille', otherScope: 'Pau',
    jiraQuote: 'The Lille site switched in production to the Lambda relay.',
    before: 'Use the Sigma relay at the Lille site.', after: 'Use the Lambda relay at the Lille site.',
    retained: 'Keep the Sigma relay at the Pau site.',
    conflictingRetained: 'Keep the Sigma relay at the Lille site.',
  },
];

for (const scenario of scopedChanges) {
  const { family, service, scope, otherScope, jiraQuote, before, after, retained, conflictingRetained } = scenario;
  const description = ['Service: ' + service, 'Environment: production', 'Deployment status: Deployed to production', jiraQuote].join('\n');
  const body = instruction => '<h2>Normal operations</h2><p>Service: ' + service + '</p><p>' + instruction + '</p><p>' + retained + '</p>';
  const pageBody = body(before);
  const proposal = { jiraQuote, before, after };

  test(`Scoped ${service} correction keeps unrelated instructions and verifies the published change`, async () => {
    const { engine, records, publish, setPageTitle } = setup({ description, pageBody });
    assert.ok((await engine.checkAlignment(config, 'account-a', viewed)).question);
    const preview = await engine.suggest(config, 'account-a', viewed, async () => proposal);
    assert.equal(preview.impact.family, family);
    assert.deepEqual(preview.impact.passage.section, ['Normal operations']);
    assert.ok(preview.impact.retained.some(passage => passage.quote === retained));
    assert.equal(records.size, 0);
    await engine.save(config, 'account-a', viewed, preview.confirmation, preview.draft);
    assert.equal(await engine.load(config, 'account-b', viewed), null);
    const published = body(after);
    publish(published.replace('<p>' + retained + '</p>', ''));
    assert.ok((await engine.recheck(config, 'account-a', viewed)).reasons.includes('instruction_unverified'));
    publish(published.replace('<p>' + after + '</p>', '<blockquote><p>' + after + '</p></blockquote>'));
    assert.equal((await engine.recheck(config, 'account-a', viewed)).status, 'insufficient_evidence');
    publish(published);
    setPageTitle('History');
    assert.deepEqual((await engine.recheck(config, 'account-a', viewed)).reasons, ['scoped_setting_unverified']);
    setPageTitle('Runbook');
    const report = await engine.recheck(config, 'account-a', viewed);
    assert.equal(report.status, 'ready_for_human_confirmation');
    assert.ok(report.preservedInstructions.some(passage => passage.quote === retained));
    await assert.rejects(engine.confirmPublication(config, 'account-b', viewed, report.verificationToken));
    const confirmed = await engine.confirmPublication(config, 'account-a', viewed, report.verificationToken);
    assert.equal(confirmed.status, 'resolved_verified');
    assert.deepEqual(await engine.recheck(config, 'account-a', viewed), confirmed);
    const aligned = await engine.checkAlignment(config, 'account-b', { ...viewed, pageVersion: viewed.pageVersion + 3 });
    assert.equal(aligned.family, family);
    assert.deepEqual(aligned.passages.map(passage => passage.quote), [after, retained]);
  });

  test(`Scoped ${service} correction defers ambiguous or out-of-scope evidence`, async () => {
    const variants = [
      { description: description.replace('Deployed to production', 'Deployed to staging') },
      { description: description + '\nDeployment status: Not deployed to production' },
      { description: description + '\n' + jiraQuote.replace(scope, otherScope) },
      { pageBody: pageBody.replace('Service: ' + service, 'Service: unrelated-service') },
      { pageBody: pageBody.replace('<p>Service: ' + service + '</p>', '') },
      { pageBody: pageBody.replace('Normal operations', 'History') },
      { pageBody: pageBody.replace('<p>' + retained + '</p>', '') },
      { pageBody: pageBody + '<p>' + after + '</p>' },
      { draft: { ...proposal, after: after.replace(scope, otherScope) } },
      { draft: { ...proposal, jiraQuote: 'Service: ' + service } },
    ];
    if (conflictingRetained) variants.push({ pageBody: pageBody.replace(retained, conflictingRetained) });
    for (const variant of variants) {
      const { engine, records } = setup({ description, pageBody, ...variant });
      const result = await engine.suggest(config, 'account-a', viewed, async () => variant.draft ?? proposal);
      assert.ok(result.question, JSON.stringify(variant));
      assert.equal(result.confirmation, undefined);
      assert.equal(records.size, 0);
    }
  });
}

test('The staging proposal diagnostic separates generic question paths without exposing an outcome to Jira', async () => {
  const { jiraQuote, before, after, retained, service } = scopedChanges[0];
  const description = ['Service: ' + service, 'Environment: production', 'Deployment status: Deployed to production', jiraQuote].join('\n');
  const pageBody = '<h2>Normal operations</h2><p>Service: ' + service + '</p><p>' + before + '</p><p>' + retained + '</p>';
  const proposal = { jiraQuote, before, after };
  const ask = async ({ outcome, propose, initialBody = pageBody }) => {
    const fixture = setup({ description, pageBody: initialBody });
    const reported = [];
    const result = await fixture.engine.suggest(config, 'account-a', viewed, () => propose(fixture),
      code => reported.push(code));
    assert.deepEqual(reported, [outcome]);
    assert.equal(JSON.stringify(result).includes(outcome), false);
    assert.equal(fixture.records.size, 0);
    return result;
  };
  const unavailablePage = pageBody + '<p><a href="/wiki/pages/77">Other page</a></p>';
  const question = await ask({ outcome: 'initial_source_gate', initialBody: unavailablePage,
    propose: () => assert.fail('The model must not be called') });
  for (const [outcome, propose] of [
    ['refreshed_source_gate', f => { f.setPageBody(unavailablePage); return proposal; }],
    ['literal_quote_mismatch', () => ({ ...proposal, before: before.slice(0, -1) + '!' })],
    ['unchanged_proposal', () => ({ ...proposal, after: before })],
    ['replacement_unverified', () => ({ ...proposal, after: after.replace('Switzerland', 'Belgium') })],
  ]) {
    assert.deepEqual(await ask({ outcome, propose }), question);
  }
  assert.deepEqual(await ask({ outcome: 'model_abstained', initialBody: pageBody.replace(before, after),
    propose: () => null }), question);
  assert.deepEqual(await ask({ outcome: 'model_unavailable', propose: () => { throw new Error('fixture failure'); } }),
    { unavailable: true });
  assert.equal((await ask({ outcome: 'preview_ready', propose: () => proposal })).draft.after, after);
});

test('the model quote is re-anchored before replacement validation and must be exact at the second read', async () => {
  const jiraQuote = 'The East agency’s register must change.';
  const before = 'Use the agency’s old register.';
  const pageBody = '<h2>Normal operations</h2><p>' + before + '</p>';
  const proposed = { jiraQuote: jiraQuote.replace('’', "'"), before: before.replace('’', "'"), after: 'Change the register without proof.' };
  const fixture = setup({ description: jiraQuote, pageBody });
  const outcomes = [];
  const run = propose => fixture.engine.suggest(config, 'account-a', viewed, propose, status => outcomes.push(status));
  assert.ok((await run(async () => proposed)).question);
  assert.ok((await run(async () => {
    fixture.setPageBody(pageBody.replace('’', "'"));
    return proposed;
  })).question);
  assert.deepEqual(outcomes, ['replacement_unverified', 'literal_quote_mismatch']);
  assert.equal(fixture.records.size, 0);
});

test('A model abstention yields a source-based preview only for an unchanged, provable regional cache correction', async () => {
  const { jiraQuote, before, after, retained, service } = scopedChanges[0];
  const description = ['Service: ' + service, 'Environment: production', 'Deployment status: Deployed to production', jiraQuote].join('\n');
  const pageBody = '<h2>Normal operations</h2><p>Service: ' + service + '</p><p>' + before + '</p><p>' + retained + '</p>';
  const f = setup({ description, pageBody });
  const outcomes = [];
  const preview = await f.engine.suggest(config, 'account-a', viewed, async () => null, code => outcomes.push(code));
  assert.deepEqual(outcomes, ['preview_ready_source_rule']);
  assert.equal(preview.proposedBy, 'source_rule');
  assert.deepEqual(preview.draft, { jiraQuote, before, after });
  assert.ok(preview.impact.retained.some(passage => passage.quote === retained));
  assert.ok(preview.confirmation);
  assert.equal(f.records.size, 0);
  await assert.rejects(f.engine.save(config, 'account-b', viewed, preview.confirmation, preview.draft));

  for (const body of [
    pageBody.replace('Normal operations', 'Staging'),
    pageBody.replace(before, '<s>' + before + '</s>'),
    pageBody.replace(retained, 'Another instruction.'),
    pageBody.replace(before, after),
    pageBody + '<p>' + before + '</p>',
  ]) {
    const variant = setup({ description, pageBody: body });
    assert.ok((await variant.engine.suggest(config, 'account-a', viewed, async () => null)).question);
  }
  const net = scopedChanges[1];
  const network = setup({
    description: description.replace(service, net.service).replace(jiraQuote, net.jiraQuote),
    pageBody: pageBody.replace(service, net.service).replace(before, net.before).replace(retained, net.retained),
  });
  assert.ok((await network.engine.suggest(config, 'account-a', viewed, async () => null)).question);
  const altered = await f.engine.suggest(config, 'account-a', viewed, async () => {
    f.setPageBody(pageBody.replace(retained, retained.replace('standard', 'slow')));
    return null;
  });
  assert.ok(altered.question);
  await assert.rejects(f.engine.save(config, 'account-a', viewed, preview.confirmation, preview.draft),
    ReviewSourceUnavailable);
  assert.equal(f.records.size, 0);
  f.setPageBody(pageBody);
  const saved = await f.engine.save(config, 'account-a', viewed, preview.confirmation, preview.draft);
  assert.equal(saved.draft.after, after);
  assert.equal(f.records.size, 1);
  await assert.rejects(f.engine.suggest(config, 'account-a', viewed, async () => {
    f.setAccess(false);
    return null;
  }), ReviewSourceUnavailable);
});

test('Scoped decision requires authoritative Jira text and a single current production section', async () => {
  const { jiraQuote, before, after, retained, service } = scopedChanges[1];
  const metadata = ['Service: ' + service, 'Environment: production', 'Deployment status: Deployed to production'];
  const text = (value, marks) => ({ type: 'text', text: value, ...(marks ? { marks } : {}) });
  const paragraph = (...content) => ({ type: 'paragraph', content });
  const adf = last => ({ type: 'doc', version: 1, content: [...metadata.map(line => paragraph(text(line))), last] });
  const description = [...metadata, jiraQuote].join('\n');
  const guide = '<h2>Normal operations</h2><p>Service: ' + service + '</p><p>' + before + '</p><p>' + retained + '</p>';
  const proposal = { jiraQuote, before, after };
  const suggest = fixture => fixture.engine.suggest(config, 'account-a', viewed, async () => proposal);
  const keep = fixture => fixture.engine.checkAlignment(config, 'account-a', viewed);

  const businessParagraph = paragraph(text(jiraQuote, [{ type: 'strong' }]));
  const normalAdf = { type: 'doc', version: 1, content: [paragraph(text(metadata.join('\n')),
    { type: 'hardBreak' }, ...businessParagraph.content)] };
  assert.ok((await suggest(setup({ description: normalAdf, pageBody: guide }))).confirmation);
  assert.ok((await keep(setup({ description: normalAdf, pageBody: guide.replace(before, after) }))).confirmation);

  for (const variant of [
    { description: description.replace('Environment: production', 'Environment: staging only') },
    { description: description + '\nEnvironment: QA only' },
    { description: description + '\nEnv: production' },
    { description: adf({ type: 'blockquote', content: [businessParagraph] }) },
    { description: adf({ type: 'codeBlock', content: [text(jiraQuote)] }) },
    { description: adf(paragraph(text(jiraQuote, [{ type: 'strike' }]))) },
    { title: 'Staging runbook' },
    { title: 'Simulation runbook' },
    { title: 'Network gateway — test only' },
    { title: 'Rollback procedure' },
    { pageBody: '<h2>Staging only</h2>' + guide },
    { pageBody: guide.replace('<h2>Normal operations</h2>', '<blockquote><h2>Normal operations</h2></blockquote>') },
    { pageBody: guide.replace(before, '<q>' + before + '</q>') },
    { pageBody: guide.replace(before, '<s>' + before + '</s>') },
    { pageBody: guide.replace(retained, '<del>' + retained + '</del>') },
    { pageBody: guide.replace(retained, '<span style="text-decoration: line-through">' + retained + '</span>') },
  ]) {
    const f = setup({ description, pageBody: guide, ...variant });
    if (variant.title) f.setPageTitle(variant.title);
    assert.ok((await suggest(f)).question, JSON.stringify(variant));
    f.setPageBody((variant.pageBody ?? guide).replace(before, after));
    assert.ok((await keep(f)).question, JSON.stringify(variant));
    assert.equal(f.records.size, 0);
  }

  const f = setup({ description: normalAdf, pageBody: guide });
  const preview = await suggest(f);
  await f.engine.save(config, 'account-a', viewed, preview.confirmation, preview.draft);
  const published = guide.replace(before, after);
  f.publish(published);
  for (const text of [after, retained]) {
    f.setPageBody(published.replace(text, '<s>' + text + '</s>'));
    const refused = await f.engine.recheck(config, 'account-a', viewed);
    assert.equal(refused.status, 'insufficient_evidence');
    assert.equal(refused.verificationToken, undefined);
  }
  f.setPageBody(published);
  const ready = await f.engine.recheck(config, 'account-a', viewed);
  f.setDescription(adf({ type: 'blockquote', content: [businessParagraph] }));
  await assert.rejects(f.engine.confirmPublication(config, 'account-a', viewed, ready.verificationToken), ReviewSourceUnavailable);
  assert.equal((await f.engine.recheck(config, 'account-a', viewed)).status, 'insufficient_evidence');
  f.setDescription(normalAdf);
  await f.engine.confirmPublication(config, 'account-a', viewed, ready.verificationToken);
  const currentView = { ...viewed, pageVersion: viewed.pageVersion + 1 };
  assert.equal((await f.engine.loadPublicationConfirmation(config, 'account-a', currentView)).status, 'resolved_verified');
  f.setPageTitle('Staging archive');
  assert.equal((await f.engine.recheck(config, 'account-a', viewed)).status, 'confirmation_stale');
  assert.equal(await f.engine.loadPublicationConfirmation(config, 'account-a', currentView), null);
});

test('A preview cannot authorize keep after the source changes or access is withdrawn', async () => {
  const fixture = agateFixture();
  const { displayed, guide, recommendation, records, settings, engine } = fixture;
  fixture.setPageBody(guide.replace(recommendation.before, recommendation.after));
  const proposal = await engine.checkAlignment(settings, 'account-a', displayed());
  assert.ok(proposal.confirmation);
  fixture.setUpdated('2026-11-23T00:11:00Z');
  await assert.rejects(engine.confirmAlignment(settings, 'account-a', displayed(), proposal.confirmation), ReviewSourceUnavailable);
  fixture.setUpdated(viewed.jiraUpdated);
  fixture.setAccess(false);
  await assert.rejects(engine.confirmAlignment(settings, 'account-a', displayed(), proposal.confirmation), ReviewSourceUnavailable);
  assert.equal(records.size, 0);
});

test('Keep requires a nominal batch condition, the evidence instruction, and a settled Jira declaration', async () => {
  const fixture = agateFixture();
  const { displayed, guide, recommendation, settings, engine, records } = fixture;
  const current = guide.replace(recommendation.before, recommendation.after);
  const check = () => engine.checkAlignment(settings, 'account-a', displayed());
  for (const page of [
    guide,
    current.replace('Ledger operator checks', 'Historical procedure'),
    current.replace('Ledger operator checks', 'Manual recovery'),
    current.replace('Ledger operator checks', 'Normal operations — staging'),
    current.replace('Snapshot Finalized', 'Snapshot Started'),
    current.replace('<p>Attach the exported file ID to the balancing ticket.</p>', ''),
    current + '<p>' + recommendation.before + '</p>',
    '<p>Service: another-batch</p>' + current,
  ]) {
    fixture.setPageBody(page);
    assert.ok((await check()).question);
  }
  fixture.setPageBody(current);
  for (const title of ['Archive — Ledger balancing checks', 'Ledger balancing checks (history)', 'Retired reconciliation guide']) {
    fixture.setPageTitle(title);
    assert.ok((await check()).question);
  }
  fixture.setPageTitle('Ledger balancing checks');
  assert.ok((await check()).confirmation);
  fixture.setDescription('Service: agate-sweep\nEnvironment: production\nThe batch starts at 04:00 UTC.');
  assert.ok((await check()).question);
  assert.equal(records.size, 0);
});

test('Keep requires the four ordered restart steps and the exact declared region', async () => {
  const description = 'Service: east-queue\nEnvironment: production\nScope: region East. Before any normal restart in the East region, pause new subscriptions and wait for the queue to drain completely. After the restart, record the queue depth in the operations log.';
  const body = '<p>Service: east-queue</p><h2>Normal operations — production East</h2><ol>' +
    '<li>Pause new subscriptions.</li><li>Wait for the queue depth to reach zero.</li>' +
    '<li>Restart the subscriber.</li><li>Record the queue depth in the operations log.</li></ol>';
  const fixture = setup({ description, pageBody: body });
  const check = () => fixture.engine.checkAlignment(config, 'account-a', viewed);
  const result = await check();
  assert.equal(result.family, 'procedure');
  assert.equal(result.passages.length, 4);
  for (const variant of [
    body.replaceAll('ol>', 'ul>'), body.replace('production East', 'production West'),
    body.replace('Normal operations — production East', 'Emergency recovery East'),
    body.replace('<li>Record the queue depth in the operations log.</li>', ''),
    body.replace('Wait for the queue depth to reach zero.', 'Restart the subscriber.')
      .replace('Restart the subscriber.</li><li>Record', 'Wait for the queue depth to reach zero.</li><li>Record'),
  ]) {
    fixture.setPageBody(variant);
    assert.ok((await check()).question);
  }
  assert.equal(fixture.records.size, 0);
});

const downstreamConfig = { ...config, cataloguePageId: '53' };
const downstreamChange = {
  jiraQuote: 'For the Marseille records handoff, register the folio in the Archive ledger instead of the Intake ledger.',
  before: 'For the Marseille records handoff, register the folio in the Intake ledger.',
  after: 'For the Marseille records handoff, register the folio in the Archive ledger.',
};
const downstreamRecovery = 'For manual recovery, record the folio in the Intake ledger.';

function downstreamFixture({
  change = downstreamChange,
  title = 'Records desk handoff',
  summary = 'Marseille records handoff',
  catalogueParent = '',
  catalogueExtra = '',
  description = 'Service: stone-manifest\nEnvironment: production\nDeployment status: Deployed to production\n' + change.jiraQuote,
  guide = '<h2>Normal operations</h2><p>' + change.before + '</p><h2>Manual recovery</h2><p>' + downstreamRecovery + '</p>',
} = {}) {
  const catalogue = {
    id: '53', type: 'page', status: 'current', title: 'Stone manifest catalogue', version: { number: 4 },
    body: { storage: { value: '<p>Service: stone-manifest</p>' + catalogueParent + '<h2>Downstream consumers</h2>' +
      '<p>The records desk registers folios using <a href="/wiki/pages/42">Records desk handoff</a>.</p>' + catalogueExtra } },
  };
  const link = findCatalogueLink(catalogue, { siteId: origin, pageId: catalogue.id });
  const source = { ...viewed, catalogue: catalogueSnapshot({
    pageId: catalogue.id, pageVersion: link.sourceVersion, section: link.section, quote: link.quote, url: origin,
  }) };
  const fixture = setup({ description, pageBody: guide, catalogue });
  fixture.setPageTitle(title);
  fixture.setSummary(summary);
  return { ...fixture, source, description, guide, catalogue };
}

test('a declared downstream instruction keeps its literal scope and recovery through consent and publication', async () => {
  const { engine, calls, source, publish, guide } = downstreamFixture();
  const outcomes = [];
  const capture = outcome => outcomes.push(outcome);

  const preview = await engine.suggest(downstreamConfig, 'account-a', source, excerpts => proposeModelDraft(excerpts, {
    model: 'fixture-model',
    async chat(request) {
      const evidence = JSON.parse(request.messages[1].content);
      assert.ok(evidence.jira.includes(downstreamChange.jiraQuote));
      assert.ok(evidence.confluence.includes(downstreamChange.before));
      assert.ok(evidence.confluence.includes(downstreamRecovery));
      assert.match(evidence.catalogue.quote, /Records desk handoff/u);
      assert.equal(evidence.impact.environment, 'production');
      assert.equal(evidence.impact.deploymentState, 'deployed');
      assert.deepEqual(evidence.impact.declaredChanges, [{
        jiraQuote: downstreamChange.jiraQuote, scope: 'the Marseille records handoff',
        previousValue: 'the Intake ledger', requestedInstruction: 'register the folio in the Archive ledger',
      }]);
      assert.equal(evidence.impact.pageVersion, source.pageVersion);
      assert.deepEqual(evidence.impact.preserve, [{
        role: 'recovery', quote: downstreamRecovery, section: ['Manual recovery'], path: '/p[4]/',
      }]);
      assert.deepEqual(evidence.impact.candidatePassages, [{
        role: 'nominal', quote: downstreamChange.before, section: ['Normal operations'], path: '/p[2]/',
        jiraExcerpt: downstreamChange.jiraQuote, matchedBy: 'previous_value_and_scope',
      }]);
      return { choices: [{ finish_reason: 'tool_use', message: { tool_calls: [{
        type: 'function', function: { name: request.tool_choice.function.name,
          arguments: JSON.stringify({ decision: 'replace', ...downstreamChange }) },
      }] } }] };
    },
  }), capture);

  assert.deepEqual(outcomes, ['preview_ready']);
  assert.equal(preview.draft.after, downstreamChange.after);
  assert.deepEqual(preview.impact.scope, { environment: 'production', operation: 'the Marseille records handoff' });
  assert.deepEqual(preview.impact.passage, { section: ['Normal operations'], path: '/p[2]/' });
  assert.equal(preview.impact.retained[0].quote, downstreamRecovery);
  assert.equal(preview.impact.retained[0].role, 'recovery');
  assert.deepEqual(calls.creates, []);
  await assert.rejects(engine.save(downstreamConfig, 'account-b', source, preview.confirmation, preview.draft));
  const saved = await engine.save(downstreamConfig, 'account-a', source, preview.confirmation, preview.draft);
  assert.equal(saved.draft.after, downstreamChange.after);
  assert.equal(await engine.load(downstreamConfig, 'account-b', source), null);
  assert.equal((await engine.recheck(downstreamConfig, 'account-a', source)).status, 'awaiting_publication');

  publish(guide.replace(downstreamChange.before, downstreamChange.after).replace(downstreamRecovery, 'Retain the folio.'));
  const changedRecovery = await engine.recheck(downstreamConfig, 'account-a', source);
  assert.equal(changedRecovery.status, 'insufficient_evidence');
  assert.ok(changedRecovery.reasons.includes('instruction_unverified'));
  assert.deepEqual(calls.resolutions, []);

  publish(guide.replace(downstreamChange.before, '<s>' + downstreamChange.after + '</s>'));
  assert.equal((await engine.recheck(downstreamConfig, 'account-a', source)).status, 'insufficient_evidence');
  publish(guide.replace(downstreamChange.before, downstreamChange.after));
  const checked = await engine.recheck(downstreamConfig, 'account-a', source);
  assert.equal(checked.status, 'ready_for_human_confirmation');
  assert.equal(checked.preservedInstructions[0].quote, downstreamRecovery);
  assert.equal((await engine.confirmPublication(downstreamConfig, 'account-a', source, checked.verificationToken)).status,
    'resolved_verified');
});

test('the same fully sourced downstream change can be prepared by a reviewer without a model', async () => {
  const fixture = downstreamFixture();
  const preview = await prepare(fixture, downstreamChange, downstreamConfig, fixture.source);
  assert.equal(preview.draft?.after, downstreamChange.after);
  assert.deepEqual(fixture.calls.creates, []);
});

test('a rephrased handoff retains an independent duty and the distinct recovery at publication', async () => {
  const change = {
    jiraQuote: 'Record the seal in the Wharf register rather than the Gate register for the Bordeaux dock handoff.',
    before: 'For the Bordeaux dock handoff, record the seal in the Gate register.',
    after: 'For the Bordeaux dock handoff, record the seal in the Wharf register.',
  };
  const retained = 'Attach the shipping receipt to the dispatch form.';
  const body = '<h2>Dock station</h2><p>' + change.before + '</p><p>' + retained +
    '</p><h2>Manual recovery</h2><p>' + downstreamRecovery + '</p>';
  const fixture = downstreamFixture({ change, summary: 'Bordeaux dock handoff', guide: body });
  const { engine, source, publish } = fixture;
  let modelImpact;
  const preview = await engine.suggest(downstreamConfig, 'account-a', source, async ({ impact }) => {
    modelImpact = impact;
    return change;
  });
  assert.equal(preview.draft?.after, change.after);
  assert.deepEqual(modelImpact.candidatePassages.map(({ quote, path }) => ({ quote, path })),
    [{ quote: change.before, path: '/p[2]/' }]);
  assert.deepEqual(modelImpact.preserve.map(item => item.quote), [retained, downstreamRecovery]);
  assert.deepEqual(preview.impact.passage, { section: ['Dock station'], path: '/p[2]/' });
  assert.deepEqual(preview.impact.retained.map(({ role, quote }) => [role, quote]), [
    ['instruction', retained], ['recovery', downstreamRecovery],
  ]);
  await engine.save(downstreamConfig, 'account-a', source, preview.confirmation, preview.draft);
  const publication = body.replace(change.before, change.after);
  publish(publication.replace('<p>' + retained + '</p>', ''));
  assert.equal((await engine.recheck(downstreamConfig, 'account-a', source)).status, 'insufficient_evidence');
  publish(publication.replace('<p>' + retained + '</p>', '').replace('<h2>Dock station</h2>',
    '<h2>Dock station</h2><p>' + retained + '</p>'));
  assert.equal((await engine.recheck(downstreamConfig, 'account-a', source)).status, 'insufficient_evidence');
  publish(publication);
  const result = await engine.recheck(downstreamConfig, 'account-a', source);
  assert.equal(result.status, 'ready_for_human_confirmation');
  assert.ok(result.preservedInstructions.some(step => step.quote === retained));
});

test('downstream context with a competing site, historical ancestor or dependent duty still blocks a replacement', async () => {
  for (const [headings, text] of [
    ['<h2>Lille records desk</h2>', ''],
    ['<h2>Historical instructions</h2><h3>Records desk</h3>', ''],
    ['<h2>Normal operations</h2>', 'Attach the receipt to the Intake ledger.'],
    ['<h2>Normal operations</h2>', 'Attach the receipt to the form after closing the ledger.'],
    ['<h2>Normal operations</h2>', 'Attach the receipt to its form.'],
  ]) {
    const guide = headings + '<p>' + downstreamChange.before + '</p>' + (text ? '<p>' + text + '</p>' : '');
    const { engine, source, records } = downstreamFixture({ guide });
    const result = await engine.suggest(downstreamConfig, 'account-a', source, async () => downstreamChange);
    assert.ok(result.question, headings + text);
    assert.equal(records.size, 0);
  }
});

test('downstream workplace headings cannot reverse a transfer or promote an exercise', async () => {
  for (const [scope, heading] of [
    ['East to West transfer', 'West to East desk'],
    ['Bordeaux rehearsal handoff', 'Bordeaux rehearsal station'],
    ['Bordeaux dry-run handoff', 'Bordeaux dry-run station'],
  ]) {
    const change = Object.fromEntries(Object.entries(downstreamChange).map(([key, text]) =>
      [key, text.replace('Marseille records handoff', scope)]));
    const guide = '<h2>' + heading + '</h2><p>' + change.before + '</p>';
    const { engine, source, records } = downstreamFixture({ change, guide, summary: scope });
    const result = await engine.suggest(downstreamConfig, 'account-a', source, async () => change);
    assert.ok(result.question, heading);
    assert.equal(records.size, 0);
  }
});

test('a differently worded routing instruction is not accepted as an independent duty', async () => {
  const change = {
    jiraQuote: 'Route the parcel to the East depot rather than the North depot for the Bordeaux dock handoff.',
    before: 'For the Bordeaux dock handoff, route the parcel to the North depot.',
    after: 'For the Bordeaux dock handoff, route the parcel to the East depot.',
  };
  const guide = '<h2>Normal operations</h2><p>' + change.before + '</p>';
  const unambiguous = downstreamFixture({ change, guide, summary: 'Bordeaux dock handoff' });
  const preview = await unambiguous.engine.suggest(downstreamConfig, 'account-a', unambiguous.source, async () => change);
  assert.equal(preview.draft?.after, change.after);
  const conflict = downstreamFixture({ change, summary: 'Bordeaux dock handoff',
    guide: guide + '<p>Send the package to the South warehouse.</p>' });
  const result = await conflict.engine.suggest(downstreamConfig, 'account-a', conflict.source, async () => change);
  assert.ok(result.question);
  assert.equal(conflict.records.size, 0);
});

test('downstream replacement declines other scopes, ambiguous evidence and non-nominal passages', async () => {
  const cases = [
    { change: { ...downstreamChange, after: downstreamChange.after.replace('Marseille', 'Lyon') } },
    { change: { ...downstreamChange, jiraQuote: downstreamChange.jiraQuote.replace('instead of the Intake ledger', 'instead of the Reserve ledger') } },
    { description: 'Service: stone-manifest\nEnvironment: production\n' + downstreamChange.jiraQuote },
    { description: 'Service: stone-manifest\nEnvironment: production\nDeployment status: Deployed to production\n' +
      downstreamChange.jiraQuote + '\nWait for approval before carrying out the handoff.' },
    { title: 'Archived guide' },
    { summary: 'Keep the Intake ledger for the Marseille records handoff.' },
    { catalogueParent: '<h1>Isolated exercise</h1>' },
    { catalogueExtra: '<h2>QA</h2><p>Use <a href="/wiki/pages/42">this guide</a> only in QA.</p>' },
    { guide: '<h2>Normal operations</h2><p>' + downstreamChange.before + '</p>' +
      '<h2>Additional operating instructions</h2>' +
      '<p>Register the folio in the Reserve ledger for the Marseille records handoff.</p>' },
    { guide: '<h2>Normal operations</h2><p>' + downstreamChange.before +
      '</p><h2>Manual recovery</h2><p>For normal operations, use the Reserve ledger for the Marseille records handoff.</p>' },
    { guide: '<p>Service: unrelated-service</p><h2>Normal operations</h2><p>' + downstreamChange.before + '</p>' },
    { guide: '<h2>Normal operations</h2><p><s>' + downstreamChange.before + '</s></p>' },
    ...['if approved', 'when approved', 'once authorized', 'maybe'].map(condition => {
      const qualifiedLabel = 'Archive ledger ' + condition;
      return { change: { ...downstreamChange,
        jiraQuote: downstreamChange.jiraQuote.replace('Archive ledger', qualifiedLabel),
        after: downstreamChange.after.replace('Archive ledger', qualifiedLabel),
      } };
    }),
    { change: { ...downstreamChange,
      jiraQuote: downstreamChange.jiraQuote.replace('Archive ledger', 'Archive ledger instead of the Reserve ledger'),
      after: downstreamChange.after.replace('Archive ledger', 'Archive ledger instead of the Reserve ledger'),
    } },
    { guide: '<h2>Normal operations</h2><p>' + downstreamChange.before +
      '</p><p>Register the folio in the Reserve ledger for the Marseille records handoff.</p>' },
    { guide: '<h2>Historical instructions</h2><h3>Normal operations</h3><p>' + downstreamChange.before + '</p>' },
    { guide: '<h2>Normal operations</h2><p>' + downstreamChange.before + '</p><p>' + downstreamChange.before + '</p>' },
    { guide: '<h2>Normal operations</h2><p>' + downstreamChange.before + '</p><p>' +
      downstreamChange.after.replace('Archive ledger', 'Reserve ledger') + '</p>' },
    { change: {
      jiraQuote: 'For the Marseille records handoff, do not register the folio in the Archive ledger instead of the Intake ledger.',
      before: 'For the Marseille records handoff, do not register the folio in the Intake ledger.',
      after: 'For the Marseille records handoff, do not register the folio in the Archive ledger.',
    } },
  ];
  for (const options of cases) {
    const { engine, calls, source } = downstreamFixture(options);
    const result = await engine.suggest(downstreamConfig, 'account-a', source, async () => options.change ?? downstreamChange);
    assert.equal(typeof result.question, 'string', JSON.stringify(options));
    assert.equal(result.confirmation, undefined);
    assert.deepEqual(calls.creates, []);
  }
});

test('fresh permission and exact source evidence are required when previewing and accepting a downstream replacement', async () => {
  const fixture = downstreamFixture();
  const { engine, source, calls } = fixture;
  const preview = await prepare(fixture, downstreamChange, downstreamConfig, source);
  fixture.setCatalogueAccess(false);
  await assert.rejects(engine.save(downstreamConfig, 'account-a', source, preview.confirmation, preview.draft), ReviewSourceUnavailable);
  await assert.rejects(
    engine.suggest(downstreamConfig, 'account-b', source, () => assert.fail('The catalogue is inaccessible.')),
    ReviewSourceUnavailable,
  );
  fixture.setCatalogueAccess(true);
  fixture.setSummary('Use the Intake ledger for the Marseille records handoff.');
  await assert.rejects(engine.preview(downstreamConfig, 'account-a', source, preview.proposal), ReviewSourceUnavailable);
  await assert.rejects(engine.save(downstreamConfig, 'account-a', source, preview.confirmation, preview.draft), ReviewSourceUnavailable);
  fixture.setSummary('Marseille records handoff');
  fixture.setPageBody(fixture.guide.replace(downstreamRecovery, 'Record the folio in another ledger.'));
  await assert.rejects(engine.preview(downstreamConfig, 'account-a', source, preview.proposal), ReviewSourceUnavailable);
  await assert.rejects(engine.save(downstreamConfig, 'account-a', source, preview.confirmation, preview.draft), ReviewSourceUnavailable);
  assert.deepEqual(calls.creates, []);
});

test('assisted discovery already finds the downstream guide through the published catalogue', async () => {
  const { source, description, guide, catalogue } = downstreamFixture();
  const issue = { key: source.issueKey, fields: { description, updated: source.jiraUpdated } };
  const profile = profileJiraChange(issue);
  const plan = planDiscoveryQueries(profile, { maxCqlQueries: 4 });
  const page = { id: source.pageId, title: 'Records desk handoff', status: 'current',
    version: { number: source.pageVersion }, body: { storage: { value: guide } } };
  async function investigate(allowed) {
    const reads = [];
    const { report } = await runInvestigation({
      issue, profile, plan, narrative: { status: 'ready', declarations: [] },
      options: { now: () => 0, inspectCatalogue },
      gateway: {
        async searchConfluence({ searchText }) {
          assert.equal(searchText, 'stone-manifest');
          return { siteId: origin, results: [catalogue], hasMore: false };
        },
        async readPage(id) {
          reads.push(id);
          if (id === catalogue.id) return catalogue;
          if (allowed && id === page.id) return page;
          throw new Error('Unavailable.');
        },
      },
    });
    assert.deepEqual(reads, [catalogue.id, page.id]);
    return report;
  }
  const authorized = await investigate(true);
  const target = authorized.documents.find(doc => doc.pageId === page.id);
  assert.equal(target?.via.pageId, catalogue.id);
  assert.equal(target.contentEvidence.pageVersion, page.version.number);
  const unavailable = await investigate(false);
  assert.equal(unavailable.documents.some(doc => doc.pageId === page.id), false);
  assert.doesNotMatch(JSON.stringify(unavailable), /Records desk handoff|Intake ledger/u);
});

test('source recheck diagnostics distinguish HTTP failure, proof and snapshot without changing the user error', async () => {
  const { engine, source, catalogue, setCatalogue, setVersion } = downstreamFixture();
  const original = 'Recheck the current Jira and Confluence sources.';
  const check = (request, stage, status) => assert.rejects(request, error =>
    error instanceof ReviewSourceUnavailable && error.message === original &&
    error.stage === stage && (status === undefined || error.status === status));
  const remoteFailure = createReview({
    async readSources() { throw Object.assign(new Error('Read failed'), { status: 429 }); },
  });
  await check(remoteFailure.currentEvidence(downstreamConfig, source), 'source_read', 429);
  const catalogueFailure = createReview({
    async readSources() { return { source, issue: { self: origin } }; },
    async readCatalogue() { throw Object.assign(new Error('Read failed'), { status: 429 }); },
  });
  await check(catalogueFailure.currentEvidence(downstreamConfig, source), 'catalogue_read', 429);
  setVersion(source.pageVersion + 1);
  await check(engine.currentEvidence(downstreamConfig, source), 'viewed_source');
  setVersion(source.pageVersion);
  setCatalogue({ ...catalogue, body: { storage: { value: '<p>No eligible relation.</p>' } } });
  await check(engine.currentEvidence(downstreamConfig, source), 'catalogue_proof');
  setCatalogue({ ...catalogue, version: { number: catalogue.version.number + 1 } });
  await check(engine.currentEvidence(downstreamConfig, source), 'catalogue_snapshot');
});

test('native catalogue recheck can establish the tenant from fresh Confluence metadata', async () => {
  const { source, description, guide, catalogue } = downstreamFixture();
  const storageLink = '<a href="/wiki/pages/42">Records desk handoff</a>';
  const nativeLink = '<ac:link><ri:page ri:content-title="Records desk handoff" />' +
    '<ac:link-body>Records desk handoff</ac:link-body></ac:link>';
  const localId = 'link-paragraph';
  const currentCatalogue = {
    ...catalogue, spaceId: '123', _links: { base: origin + '/wiki' },
    body: { storage: { value: catalogue.body.storage.value
      .replace('<p>The records', '<p local-id="' + localId + '">The records')
      .replace(storageLink, nativeLink) } },
  };
  const currentGuide = {
    id: source.pageId, title: 'Records desk handoff', spaceId: currentCatalogue.spaceId,
    body: { storage: { value: guide } },
  };
  const alternate = { ...currentCatalogue, body: { atlas_doc_format: { value: JSON.stringify({
    type: 'doc', version: 1, content: [{ type: 'paragraph', attrs: { localId }, content: [
      { type: 'text', text: 'The records desk registers folios using ' },
      { type: 'text', text: 'Records desk handoff', marks: [{ type: 'link', attrs: { href: origin + '/wiki/pages/42' } }] },
      { type: 'text', text: '.' },
    ] }],
  }) } } };
  let issueSelf = 'https://api.atlassian.com/ex/jira/fixture/rest/api/3/issue/441';
  let raw = currentCatalogue;
  let adf = alternate;
  let adfReads = 0;
  const engine = createReview({
    async readSources() {
      return { source, page: currentGuide,
        issue: { self: issueSelf, fields: { summary: 'Marseille records handoff', description } } };
    },
    async readCatalogue(pageId) {
      assert.equal(pageId, catalogue.id);
      return raw;
    },
    async readCatalogueAdf(pageId) {
      assert.equal(pageId, catalogue.id);
      adfReads++;
      return adf;
    },
    storage: { async get() { return null; } },
  });
  const selected = { ...source, reviewSelection: engine.issueSelection(project, 'account-a', source) };
  const config = engine.configForPanel(project, 'account-a', selected);

  assert.equal(await engine.loadPublicationConfirmation(config, 'account-a', selected), null);
  const preview = await engine.suggest(config, 'account-a', selected, async () => downstreamChange);
  assert.equal(preview.draft.after, downstreamChange.after);
  assert.equal(preview.impact.retained[0].quote, downstreamRecovery);
  assert.equal(adfReads, 3);

  issueSelf = 'https://foreign.atlassian.net/rest/api/3/issue/441';
  await assert.rejects(engine.loadPublicationConfirmation(config, 'account-a', selected), { stage: 'catalogue_origin' });
  issueSelf = undefined;
  raw = { ...currentCatalogue, _links: {} };
  await assert.rejects(engine.loadPublicationConfirmation(config, 'account-a', selected), { stage: 'catalogue_origin' });
  assert.equal(adfReads, 3);

  raw = currentCatalogue;
  currentGuide._links = { base: 'https://unrelated.example/wiki' };
  await assert.rejects(engine.loadPublicationConfirmation(config, 'account-a', selected), { stage: 'catalogue_origin' });
  assert.equal(adfReads, 3);
  delete currentGuide._links;

  adf = { ...alternate, version: { number: currentCatalogue.version.number + 1 } };
  await assert.rejects(engine.loadPublicationConfirmation(config, 'account-a', selected), { stage: 'catalogue_adf_verify' });
  assert.equal(adfReads, 4);
});


test('suggestion uses the selected guide’s fresh operation evidence and signed discovery hypothesis', async () => {
  const otherQuote = 'For the Lyon invoice handoff, register the invoice in the Copper ledger instead of the Silver ledger.';
  const description = 'Service: stone-manifest\nEnvironment: production\nDeployment status: Deployed to production\n' +
    downstreamChange.jiraQuote + '\n' + otherQuote;
  const fixture = downstreamFixture({ description, summary: 'Marseille records handoff and Lyon invoice handoff' });
  const catalogue = {
    ...fixture.catalogue,
    body: { storage: { value: '<p>Service: stone-manifest</p><h2>Downstream consumers</h2>' +
      '<p>For the Marseille records handoff, use <a href="/wiki/pages/42">Records desk handoff</a>.</p>' } },
  };
  fixture.setCatalogue(catalogue);
  const link = findCatalogueLink(catalogue, { siteId: origin, pageId: catalogue.id });
  const scopedSource = { ...fixture.source, catalogue: catalogueSnapshot({
    pageId: catalogue.id, pageVersion: link.sourceVersion, section: link.section, quote: link.quote, url: origin,
  }) };
  const narrative = {
    declarations: [{ line: 4, quote: downstreamChange.jiraQuote }, { line: 5, quote: otherQuote }],
    impacts: [
      { kind: 'nominal', line: 4, scope: { line: 4, text: 'the Marseille records handoff' } },
      { kind: 'nominal', line: 5, scope: { line: 5, text: 'the Lyon invoice handoff' } },
      { kind: 'nominal', line: 4, instruction: { line: 6, text: 'no longer present' } },
    ],
  };
  const selected = { ...scopedSource,
    reviewSelection: fixture.engine.issueSelection(project, 'account-a', scopedSource, narrative),
    discoveryAnalysis: [{ jiraQuote: otherQuote }],
  };
  const settings = fixture.engine.configForPanel(project, 'account-a', selected);
  const preview = await fixture.engine.suggest(settings, 'account-a', selected, ({ impact, jira }) => {
    assert.ok(jira.includes(otherQuote)); // The full authorized Jira excerpt is still available.
    assert.equal(impact.catalogueOperation, 'Marseille records handoff');
    assert.deepEqual(impact.declaredChanges.map(item => item.jiraQuote), [downstreamChange.jiraQuote]);
    assert.deepEqual(impact.discoveryHypotheses, [{
      kind: 'nominal', jiraQuote: downstreamChange.jiraQuote, scope: 'the Marseille records handoff',
    }]);
    assert.deepEqual(impact.unassignedAnalysis, []);
    return downstreamChange;
  });
  assert.equal(preview.draft.after, downstreamChange.after);
  assert.deepEqual(fixture.calls.creates, []);
});

test('discovery analysis never makes a previously valid panel selection exceed the token limit', () => {
  const { engine } = setup();
  const actor = 'reviewer'.repeat(25);
  const declarations = ['界', '本', '語'].map((letter, i) => ({ line: i + 1, quote: letter.repeat(380) }));
  const impacts = declarations.map(({ line, quote }) => ({
    kind: 'nominal', line, instruction: { line, text: quote.slice(0, 120) },
    scope: { line, text: quote.slice(120, 240) },
  }));
  const session = { ...viewed, catalogue: { pageId: '53', pageVersion: 1, digest: 'a'.repeat(64) } };
  const reviewSelection = engine.issueSelection(project, actor, session, { declarations, impacts });
  const settings = engine.configForPanel(project, actor, { ...session, reviewSelection });
  assert.equal(settings.pageId, viewed.pageId);
  assert.equal(settings.discoveryAnalysis, undefined);
});

test('suggestion links a narrative Jira change to the exact published passage and leaves lexical ties unassigned', async () => {
  const jiraQuote = 'The waybill reconciliation check now waits for the signed receipt.';
  const target = 'Close the waybill reconciliation on the first acknowledgement.';
  const retained = 'Keep the case number for traceability.';
  const guide = '<h2>Downstream checks</h2><p>' + target + '</p><p>' + retained + '</p>';
  const fixture = setup({
    description: 'Environment: production\nDeployment status: Deployed to production\n' + jiraQuote,
    pageBody: guide + '<h2>Archives</h2><p>' + target + '</p>' +
      '<h2>Staging</h2><p>' + target + '</p><h2>Operations</h2><p><s>' + target + '</s></p>',
  });
  const run = async () => {
    let observed;
    await fixture.engine.suggest(config, 'account-a', viewed, async ({ impact }) => {
      observed = impact;
      return null;
    });
    assert.ok(observed);
    return observed;
  };
  const impact = await run();
  assert.deepEqual(impact.candidatePassages, [{
    quote: target, section: ['Downstream checks'], path: '/p[2]/', role: 'control',
    jiraExcerpt: jiraQuote, matchedBy: 'shared_terms', hypothesis: true,
  }]);
  assert.deepEqual(impact.preserve.map(item => item.section), [['Downstream checks'], ['Staging']]);
  assert.equal(impact.preserve[0].quote, retained);
  fixture.setPageBody(guide + '<p>Verify the waybill reconciliation at the last acknowledgement.</p>');
  const ambiguous = await run();
  assert.deepEqual(ambiguous.candidatePassages, []);
  assert.deepEqual(ambiguous.preserve.map(item => item.quote), [retained]);
});

test('a shared old technical value never outranks a stated rollout scope or a recovery passage', async () => {
  const target = 'Keep the endpoint /route/v1 available.';
  const recovery = 'On failure, send requests to /route/v1.';
  const example = 'Example: send requests to /route/v1.';
  const guide = '<h2>Europe</h2><p>' + target + '</p><p>' + recovery + '</p><p>' + example +
    '</p><h2>Americas</h2><p>' + target + '</p>';
  const fixture = setup({
    description: 'Old endpoint: /route/v1\nOnly the Europe site was migrated.',
    pageBody: guide,
  });
  let observed;
  const capture = async ({ impact }) => {
    observed = impact;
    return null;
  };
  await fixture.engine.suggest(config, 'account-a', viewed, capture);
  assert.deepEqual(observed.candidatePassages.map(({ quote, section, matchedBy }) => ({ quote, section, matchedBy })),
    [{ quote: target, section: ['Europe'], matchedBy: 'technical_value' }]);
  assert.ok(observed.preserve.some(item => item.role === 'recovery' && item.quote === recovery));
  assert.ok(observed.preserve.some(item => item.section[0] === 'Americas'));
  assert.ok(!observed.preserve.some(item => item.quote === example));
  fixture.setDescription('Old endpoint: /route/v1');
  observed = undefined;
  await fixture.engine.suggest(config, 'account-a', viewed, capture);
  assert.deepEqual(observed.candidatePassages, []);

  fixture.setDescription('Old endpoint: /route/v1\nScope: Europe.');
  fixture.setPageBody('<h2>All regions except Europe</h2><p>' + target + '</p>');
  observed = undefined;
  await fixture.engine.suggest(config, 'account-a', viewed, capture);
  assert.deepEqual(observed.candidatePassages, []);
});

test('a signed discovery hypothesis remains unassigned when its stated scope is absent from the guide', async () => {
  const fixture = setup({
    pageBody: '<p>Service: routes</p><h2>Americas</h2><p>Run the dispatch schedule using manual intake.</p>',
  });
  for (const jiraQuote of ['Only the Europe site migrated the dispatch schedule to manual intake.',
    'Europe now uses manual intake for its dispatch schedule.']) {
    fixture.setDescription('Service: routes\n' + jiraQuote);
    const narrative = {
      declarations: [{ line: 2, quote: jiraQuote }],
      impacts: [{ kind: 'nominal', line: 2,
        instruction: { text: 'dispatch schedule', line: 2 }, scope: { text: 'Europe', line: 2 } }],
    };
    const selected = { ...viewed, reviewSelection: fixture.engine.issueSelection(project, 'account-a', viewed, narrative) };
    const settings = fixture.engine.configForPanel(project, 'account-a', selected);
    let observed;
    await fixture.engine.suggest(settings, 'account-a', selected, async ({ impact }) => {
      observed = impact;
      return null;
    });
    assert.deepEqual(observed.discoveryHypotheses, []);
    assert.deepEqual(observed.candidatePassages, []);
    assert.deepEqual(observed.unassignedAnalysis.map(item => item.scope), ['Europe']);
  }
});

test('the scope of a recovery hypothesis does not hide the old wording in a nominal passage', async () => {
  const jiraQuote = 'The Lyon custody desk moves its seal register from Bronze to Copper. Emergency drills retain Bronze.';
  const target = 'At the Lyon custody desk, enter the seal in the Bronze register.';
  const recovery = 'For emergency drills, enter the seal in the Bronze register.';
  const fixture = setup({
    description: 'Service: record-desk\n' + jiraQuote,
    pageBody: '<p>Service: record-desk</p><h2>Normal operations</h2><p>' + target + '</p>' +
      '<h2>Manual recovery</h2><p>' + recovery + '</p>',
  });
  const narrative = {
    declarations: [{ line: 2, quote: jiraQuote }],
    impacts: [
      { kind: 'nominal', line: 2, instruction: { text: 'Copper', line: 2 }, scope: { text: 'Lyon custody desk', line: 2 } },
      { kind: 'exception', line: 2, instruction: { text: 'Bronze', line: 2 }, scope: { text: 'Emergency drills', line: 2 } },
    ],
  };
  const selected = { ...viewed, reviewSelection: fixture.engine.issueSelection(project, 'account-a', viewed, narrative) };
  const settings = fixture.engine.configForPanel(project, 'account-a', selected);
  let observed;
  await fixture.engine.suggest(settings, 'account-a', selected, async ({ impact }) => {
    observed = impact;
    return null;
  });
  assert.deepEqual(observed.candidatePassages.map(item => item.quote), [target]);
  assert.deepEqual(observed.preserve.map(item => item.quote), [recovery]);
});

const runbookSections = [
  ['Contacts', ['Primary contact: the settlement operations desk.', 'Secondary contact: the finance platform team.']],
  ['Monitoring', ['Watch the settlement lag panel during the run.', 'Record the run identifier in the shift log.',
    'Confirm the archive job reports success before handover.']],
  ['Escalation', ['Escalate to the duty manager after two failed runs.', 'Open an incident when the lag exceeds one hour.']],
  ['Glossary', ['Settlement Closed: the signal emitted when the ledger day closes.', 'Shift log: the team handover record.']],
];
const longRunbook = '<h2>Normal operations</h2><p>' + input.before + '</p>' + runbookSections.map(([heading, items]) =>
  '<h2>' + heading + '</h2><ul>' + items.map(item => '<li>' + item + '</li>').join('') + '</ul>').join('');

test('A runbook longer than twelve blocks and a longer Jira description still reach a reviewable draft', async () => {
  const description = [input.jiraQuote, 'In manual recovery, retain the 02:15 UTC check.',
    ...Array.from({ length: 14 }, (_, index) => 'Implementation note ' + (index + 1) + ': unit tests updated.')].join('\n');
  const fixture = setup({ description, pageBody: longRunbook });
  const preview = await prepare(fixture);
  assert.deepEqual(preview.draft, input);
  assert.ok(preview.confirmation);
  assert.equal(fixture.records.size, 0);
});

test('External links and their labels stay in the Jira evidence while Confluence references still block', async () => {
  const textNode = (text, marks) => ({ type: 'text', text, ...(marks ? { marks } : {}) });
  const paragraph = (...content) => ({ type: 'paragraph', content });
  const withLink = href => ({ type: 'doc', version: 1, content: [
    paragraph(textNode(input.jiraQuote)),
    paragraph(textNode('Code change: '), textNode('pull request 4512', [{ type: 'link', attrs: { href } }])),
    paragraph(textNode('In manual recovery, retain the 02:15 UTC check.')),
  ] });
  const external = setup({ description: withLink('https://github.com/acme/settlement/pull/4512') });
  const { reference } = await external.engine.start(config, 'account-a', viewed);
  const evidence = await external.engine.readEvidence(config, 'account-a', reference);
  assert.match(evidence.jira, /Code change: pull request 4512/);
  assert.doesNotMatch(evidence.jira, /github\.com/);
  assert.deepEqual((await prepare(setup({ description: withLink('https://github.com/acme/settlement/pull/4512') }))).draft, input);

  const confluence = setup({ description: withLink(origin + '/wiki/spaces/OPS/pages/4512') });
  const result = await confluence.engine.suggest(config, 'account-a', viewed, () => assert.fail('The model must not run.'));
  assert.ok(result.question);
});

test('The guide title or a single Jira component can establish the changed service', async () => {
  const serviceQuestion = /connects this guide to the service/;
  const declared = 'Service: settlement\n' + input.jiraQuote;
  const untitled = setup({ description: declared });
  assert.match((await untitled.engine.start(config, 'account-a', viewed)).question, serviceQuestion);
  untitled.setPageTitle('Settlement runbook');
  assert.equal((await untitled.engine.start(config, 'account-a', viewed)).question, undefined);
  untitled.setPageTitle('Settlement-archive runbook');
  assert.match((await untitled.engine.start(config, 'account-a', viewed)).question, serviceQuestion);

  const selected = { ...viewed, reviewSelection: undefined };
  const component = setup({ description: input.jiraQuote, components: [{ name: 'settlement' }] });
  selected.reviewSelection = component.engine.issueSelection(project, 'account-a', viewed);
  const settings = component.engine.configForPanel(project, 'account-a', selected);
  assert.match((await component.engine.start(settings, 'account-a', selected)).question, serviceQuestion);
  component.setPageTitle('Settlement runbook');
  assert.deepEqual((await prepare(component, input, settings, selected)).draft, input);

  for (const components of [[{ name: 'settlement' }, { name: 'archive' }], [{ name: 'billing' }]]) {
    const other = setup({ description: input.jiraQuote, components });
    other.setPageTitle('Settlement runbook');
    const otherSelected = { ...viewed, reviewSelection: other.engine.issueSelection(project, 'account-a', viewed) };
    const otherSettings = other.engine.configForPanel(project, 'account-a', otherSelected);
    assert.match((await other.engine.start(otherSettings, 'account-a', otherSelected)).question, serviceQuestion);
  }
});

