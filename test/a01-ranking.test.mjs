import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runCalibration } from '../scripts/calibration-lot-a.mjs';

const corpus = JSON.parse(readFileSync(new URL('../fixtures/lot-a/corpus.json', import.meta.url)));
const orders = ['fixture', 'reversed', 'rotated'];
const dispatch = corpus.tickets.find(ticket => ticket.id === 'endpoint-retired');
const agate = corpus.tickets.find(ticket => ticket.id === 'batch-indirect');
const oldRoute = '/dispatch/v1/labels';
const newRoute = '/dispatch/v2/labels';
const reversal = `Use ${oldRoute} only in the isolated reversal drill.`;
const history = `Use ${oldRoute} for dispatch label requests.`;
const archive = {
  id: 'incident-reference', title: 'Label delivery reference', version: 21,
  body: `<p>Service: waybill-edge</p><h2>Label delivery</h2><p>The following instruction is quoted as evidence for the 2025 incident:</p><blockquote><p>${history}</p></blockquote>`,
};
const metrics = {
  id: 'dispatch-observability', title: 'Dispatch observability',
  body: `<p>Service: waybill-edge</p><h2>Production counters</h2><p>The metrics dashboard has request counters for ${oldRoute} and ${newRoute}.</p>`,
};
const rehearsal = {
  id: 'dispatch-rehearsal', title: 'Label delivery for the rehearsal',
  body: `<p>Service: waybill-edge</p><p>Environment: staging</p><p>Send rehearsal labels to ${oldRoute}.</p>`,
};

function productionGuide(route) {
  return {
    id: 'dispatch-active', title: 'Acheminement des étiquettes', version: 2,
    body: `<p>Service: waybill-edge</p><h2>Transmission</h2><p>Les étiquettes de production sont envoyées à ${route}.</p><h2>Reversal drill</h2><p>${reversal}</p>`,
  };
}

async function compare({ ticket, pages, target, requests, links = [] }) {
  const input = { ...corpus, tickets: [ticket], pages, links };
  const annotations = { cases: [{ ticket: ticket.id, target: { page: target } }] };
  const operatorRequests = new Map([[ticket.id, requests]]);
  const legacyRequest = requests.find(request => request.kind === 'batch_check');
  const options = { compareRanking: true, operatorRequests, catalogue: links.length > 0,
    requests: new Map([[ticket.id, legacyRequest?.text]]) };
  const runs = [];
  for (const searchOrder of orders) {
    const rows = await runCalibration(input, annotations, { ...options, searchOrder });
    assert.deepEqual(rows.map(row => row.profile), ['A', 'B']);
    for (const row of rows) {
      assert.ok(row.queries <= 4);
      assert.ok(row.maxHitsPerQuery <= 20);
      assert.ok(row.readsAttempted <= 10);
      assert.equal(row.readablePages, row.readSnapshot.length);
      for (const ids of Object.values(row.documentOrders)) {
        assert.deepEqual([...ids].sort(), row.readSnapshot.map(doc => doc.pageId).sort());
      }
      for (const comparison of row.applicability) {
        const identity = ({ pageId, pageVersion }) => `${pageId}:${pageVersion}`;
        assert.deepEqual(comparison.documents.map(identity).sort(), row.readSnapshot.map(identity).sort());
      }
      runs.push({ ...row, searchOrder });
    }
  }
  return runs;
}

test('A01 ranks a declarative French production instruction above a recently published incident quotation', async () => {
  const guide = productionGuide(oldRoute);
  const rows = await compare({ ticket: dispatch, pages: [archive, metrics, rehearsal, guide], target: guide.id,
    requests: [{ kind: 'production' }] });
  for (const row of rows) {
    assert.equal(row.readsAttempted, 4);
    const [result] = row.applicability;
    const [lead] = result.documents;
    const archived = result.documents.find(doc => doc.page === archive.id);
    assert.equal(result.targetRank, 1);
    assert.equal(result.question, null);
    assert.equal(row.rankedDocuments.find(doc => doc.page === guide.id).passage.role, 'unknown');
    assert.equal(row.rankedDocuments.find(doc => doc.page === archive.id).passage.role, 'nominal');
    assert.equal(archived.pageVersion, 21);
    assert.equal(archived.passage.role, 'historical');
    assert.equal(archived.passage.quote, history);
    assert.equal(archived.passage.contextQuote, 'The following instruction is quoted as evidence for the 2025 incident:');
    assert.equal(archived.priority, 0);
    assert.equal(result.documents.find(doc => doc.page === metrics.id).priority, 0);
    assert.deepEqual([lead.pageVersion, lead.passage.role, ...lead.passage.section], [2, 'nominal', 'Transmission']);
    assert.equal(lead.passage.quote, `Les étiquettes de production sont envoyées à ${oldRoute}.`);
    assert.deepEqual(lead.condition, { role: 'nominal', service: 'waybill-edge', environment: 'production' });
    assert.ok(lead.jiraQuotes.some(quote => quote.includes(`${oldRoute} is closed for normal production traffic`)));
    assert.deepEqual(lead.exceptions.map(passage => passage.quote), [reversal]);
  }
});

test('A01 selects production, reversal and historical evidence from the same mixed-page snapshot', async () => {
  const guide = productionGuide(newRoute);
  const rows = await compare({ ticket: dispatch, pages: [archive, rehearsal, metrics, guide], target: guide.id,
    requests: [{ kind: 'production' }, { kind: 'recovery' }, { kind: 'history' }] });
  for (const row of rows) {
    assert.equal(row.readablePages, 4);
    const [production, recovery, past] = row.applicability.map(view => view.documents[0]);
    assert.equal(production.page, guide.id);
    assert.equal(production.passage.quote, `Les étiquettes de production sont envoyées à ${newRoute}.`);
    assert.ok(!production.passage.quote.includes(oldRoute));
    assert.deepEqual(production.exceptions.map(passage => passage.quote), [reversal]);
    assert.equal(recovery.page, guide.id);
    assert.equal(recovery.passage.role, 'rollback');
    assert.equal(recovery.passage.quote, reversal);
    assert.ok(recovery.jiraQuotes.some(quote => quote.includes('The isolated reversal drill can still use it.')));
    assert.equal(past.page, archive.id);
    assert.equal(past.passage.role, 'historical');
    assert.equal(past.passage.quote, history);
    assert.equal(past.condition.environment, null);
  }
});

test('A01 separates service and environment and asks about scope with two plausible current instructions', async () => {
  const guide = productionGuide(oldRoute);
  const foreign = { id: 'international-labels', title: 'International label delivery',
    body: `<p>Service: other-carrier</p><h2>Normal operations</h2><p>Send production labels to ${oldRoute}.</p>` };
  const pages = [foreign, rehearsal, metrics, guide];
  const unscoped = { ...dispatch, id: 'dispatch-unknown-environment', description: dispatch.description
    .filter(line => !line.startsWith('Environment:') && !line.includes('closed for normal production traffic'))
    .map(line => line.replace('Deployed to production', 'Deployed')) };
  for (const ticket of [dispatch, unscoped]) {
    const rows = await compare({ ticket, pages, target: guide.id, requests: [{ kind: 'production' }] });
    for (const row of rows) {
      assert.equal(row.readablePages, 4);
      const [result] = row.applicability;
      const eligible = result.documents.filter(doc => doc.priority > 0);
      if (ticket === dispatch) {
        assert.deepEqual(eligible.map(doc => doc.page), [guide.id]);
        assert.equal(result.question, null);
      } else {
        assert.deepEqual(eligible.map(doc => doc.condition.environment).sort(), ['production', 'staging']);
        assert.match(result.question, /Which environment and published instruction/);
      }
    }
  }
});

test('A01 asks which current instruction applies when production has two applicable passages', async () => {
  const guide = productionGuide(oldRoute);
  const alternate = { ...productionGuide(newRoute), id: 'parallel-dispatch-guide' };
  const rows = await compare({ ticket: dispatch, pages: [archive, alternate, metrics, guide], target: guide.id,
    requests: [{ kind: 'production' }] });
  for (const row of rows) {
    const [view] = row.applicability;
    assert.equal(view.documents.filter(doc => doc.priority > 0).length, 2);
    assert.ok(view.targetRank > 0 && view.targetRank <= 3);
    assert.match(view.question, /Which published instruction applies.*in production/);
  }
});

const exportTicket = { id: 'orion-reconciliation', summary: 'Shift the invoice batch start', family: 'batch', description: [
  'Service: orion-invoices', 'Environment: production', 'Deployment status: Deployed to production',
  'The batch now starts at 05:10 UTC. The completion signal and expected duration are still being confirmed.',
] };
const invoiceGuide = { id: 'invoice-check', title: 'Daily invoice delivery check', body: '<p>Service: orion-invoices</p><h2>Operator check</h2><p>Verify the invoice files at 03:15 UTC.</p><h2>On failure</h2><p>Check the exporter status and record the last completed batch ID.</p>' };
const invoiceSchedule = { id: 'invoice-schedule', title: 'Invoice delivery schedule', body: '<p>orion-invoices starts at 05:10 UTC.</p>' };
const invoiceChecks = 'Which procedure should I follow to verify the invoice files?';
const batchRequests = text => [{ kind: 'batch_start' }, { kind: 'batch_check', text }, { kind: 'batch_completion', text }];

test('A01 follows independent requests for batch start, downstream control and completion on two services', async () => {
  const originalTicket = corpus.tickets.find(ticket => ticket.id === 'batch-start');
  const originalPages = corpus.pages.filter(page => page.id.startsWith('settlement-archive-'));
  originalPages.push({ id: 'archive-health', title: 'Archive hand-off health check',
    body: '<p>Service: settlement-archive</p><h2>Operator checks</h2><p>Verify the output checksum at 04:00 UTC.</p>' });
  const novelPages = [invoiceSchedule, invoiceGuide,
    { id: 'invoice-training', title: 'Invoice training control', body: '<p>Service: orion-invoices</p><h2>Staging checks</h2><p>Verify the invoice files at 05:10 UTC.</p>' },
    { id: 'invoice-history', title: 'Prior invoice schedules', body: '<p>Archive of old orion-invoices start times from past operations windows.</p>' }];
  const cases = [
    [originalTicket, originalPages, 'settlement-archive-guide', 'settlement-archive-calendar', 'Check the export files.'],
    [exportTicket, novelPages, invoiceGuide.id, invoiceSchedule.id, invoiceChecks],
  ];
  for (const [ticket, pages, target, calendar, text] of cases) {
    const rows = await compare({ ticket, pages, target, requests: batchRequests(text) });
    for (const row of rows) {
      assert.equal(row.readablePages, 4);
      const [start, check, completion] = row.applicability;
      assert.equal(start.documents[0].page, calendar);
      assert.equal(start.documents[0].passage.role, 'schedule');
      assert.equal(check.targetRank, 1);
      assert.equal(check.documents[0].passage.role, 'control');
      assert.equal(check.documents[0].exceptions[0].role, 'recovery');
      assert.match(completion.question, /authoritative evidence.*requested outputs.*same nominal batch execution/);
      assert.ok(completion.documents.every(doc => doc.priority === 0 && doc.jiraQuotes.length === 0));
    }
  }
});

test('A01 cites a named completion condition only when Jira and the published control agree', async () => {
  const condition = 'Verify the invoice files after Orion Ready.';
  const guide = { ...invoiceGuide, body: invoiceGuide.body.replace('Verify the invoice files at 03:15 UTC.', condition) };
  const ticket = { ...exportTicket, description: [...exportTicket.description.slice(0, 3),
    'The batch now starts at 05:10 UTC.', condition] };
  const rows = await compare({ ticket, pages: [invoiceSchedule, guide], target: guide.id,
    requests: [{ kind: 'batch_completion', text: invoiceChecks }] });
  for (const row of rows) {
    const [view] = row.applicability;
    assert.equal(view.question, null);
    assert.equal(view.targetRank, 1);
    assert.equal(view.documents[0].passage.quote, condition);
    assert.ok(view.documents[0].jiraQuotes.includes(condition));
  }
  const uncertain = await compare({ ticket: exportTicket, pages: [invoiceSchedule, guide], target: guide.id,
    requests: [{ kind: 'batch_completion', text: invoiceChecks }] });
  for (const row of uncertain) {
    const [view] = row.applicability;
    assert.match(view.question, /authoritative evidence.*requested outputs.*same nominal batch execution/);
    assert.ok(view.documents.every(doc => doc.priority === 0 && doc.jiraQuotes.length === 0));
  }
});

test('A01 ranks the Agate guide only after a permitted catalogue read and preserves partial coverage', async () => {
  const pages = corpus.pages.filter(page => page.id.startsWith('agate-')).map(page => page.id === 'agate-dependent-guide'
    ? { ...page, readProfiles: ['A'], version: 3 } : page);
  pages.push({ id: 'agate-ops', title: 'Agate hand-off monitoring', body: '<p>Service: agate-sweep</p><p>Check the snapshot delay at 17:00 UTC.</p>' },
    { id: 'agate-ownership', title: 'Ledger ownership', body: '<p>Accounting owns agate-sweep.</p>' });
  const rows = await compare({ ticket: agate, pages, target: 'agate-dependent-guide', links: corpus.links,
    requests: [{ kind: 'batch_check', text: 'Compare the exported totals.' }] });
  for (const row of rows) {
    const [result] = row.applicability;
    assert.equal(row.readsAttempted, 5);
    if (row.profile === 'A') {
      const [lead] = result.documents;
      assert.equal(result.targetRank, 1);
      assert.equal(lead.pageVersion, 3);
      assert.equal(lead.passage.quote, 'Compare the exported totals at 18:10 UTC.');
      assert.ok(lead.jiraQuotes.some(quote => quote.includes('wait for Snapshot Finalized')));
      assert.equal(lead.via.pageVersion, 1);
      assert.equal(lead.via.section, 'Downstream consumers');
      assert.ok(lead.via.quote.includes('Rapprochement de fin de journée'));
    } else {
      assert.equal(result.targetRank, null);
      assert.equal(row.outcome, 'outside-profile');
      assert.equal(row.coverage.someReadsFailed, true);
      assert.doesNotMatch(JSON.stringify(row), /Rapprochement de fin de journée|agate-dependent-guide|61002/);
    }
  }
});

test('A01 leaves unread candidates unranked at the fixed search and read limits', async () => {
  const pages = Array.from({ length: 21 }, (_, index) => ({ id: `invoice-checkpoint-${index}`, title: `Checkpoint ${index}`,
    body: `<p>Service: orion-invoices</p><h2>Operator check</h2><p>Verify checkpoint ${index} totals at 05:10 UTC.</p>` }));
  pages.splice(12, 0, invoiceGuide);
  const rows = await compare({ ticket: exportTicket, pages, target: invoiceGuide.id,
    requests: [{ kind: 'batch_check', text: invoiceChecks }] });
  for (const row of rows) {
    const [view] = row.applicability;
    assert.equal(row.maxHitsPerQuery, 20);
    assert.equal(row.readsAttempted, 10);
    assert.equal(row.coverage.readBudgetTruncated, true);
    assert.equal(row.coverage.searchIncomplete, true);
    if (row.searchOrder === 'reversed') {
      assert.equal(row.outcome, 'target-read');
      assert.equal(view.targetRank, 1);
    } else {
      assert.equal(row.outcome, 'target-missed');
      assert.equal(view.targetRank, null);
      assert.ok(view.documents.every(doc => doc.page !== invoiceGuide.id));
    }
  }
});

test('A01 preserves a scoped recovery permission alongside an unqualified primary passage', async () => {
  const ticket = { id: 'cedar-intake', summary: 'Cedar intake restart', description: [
    'Service: cedar-intake', 'Environment: production',
    'Reconcile the signed tally before reopening the intake queue.',
  ] };
  const permission = 'During the supervised hold, the operator may inspect the queue without a signed tally.';
  const guide = { id: 'cedar-intake-guide', title: 'Queue operations', version: 7,
    body: `<p>Service: cedar-intake</p><h2>Intake queue</h2><p>${permission}</p>` };
  const sandbox = { ...guide, id: 'cedar-intake-sandbox',
    body: guide.body.replace('<h2>Intake queue', '<h2>Staging') };
  const archive = { ...guide, id: 'cedar-intake-archive',
    body: guide.body.replace('<h2>Intake queue', '<h2>History') };
  const conditionalProhibition = { ...guide, id: 'cedar-intake-prohibition',
    body: guide.body.replace('may inspect', 'may not inspect') };
  const rows = await compare({ ticket, pages: [guide, sandbox, archive, conditionalProhibition], target: guide.id,
    requests: [{ kind: 'recovery', text: 'Which control applies before reopening intake?' }] });
  for (const row of rows) {
    assert.equal(row.readablePages, 4);
    const [view] = row.applicability;
    const evidence = view.documents.find(document => document.page === guide.id);
    assert.equal(evidence.priority, 0);
    assert.equal(evidence.condition, null);
    assert.equal(evidence.pageVersion, 7);
    assert.deepEqual(evidence.exceptions.map(({ quote, section, role }) => ({ quote, section, role })),
      [{ quote: permission, section: ['Intake queue'], role: 'recovery' }]);
    assert.ok(view.documents.filter(document => document.page !== guide.id)
      .every(document => document.exceptions.length === 0));
  }
});

test('A01 asks who may perform a production step when Jira records a pending authority decision', async () => {
  const ticket = { id: 'maple-sealing', summary: 'Maple shipment sealing', description: [
    'Service: maple-sealing', 'Environment: production',
    'The authorized signatory still needs to be confirmed.',
  ] };
  const page = { id: 'maple-sealing-guide', title: 'Shipment sealing', body:
    '<p>Service: maple-sealing</p><p>A depot lead can witness the seal for internal shipments.</p>' };
  const request = { kind: 'production', text: 'Who can approve the seal for an external shipment?' };
  const resolvedTicket = { ...ticket, description: [...ticket.description.slice(0, 2),
    'The authorized signatory will be the depot lead, and a training date still needs to be confirmed.'] };
  for (const [change, expected] of [[ticket, true], [resolvedTicket, false]]) {
    const rows = await compare({ ticket: change, pages: [page], target: page.id, requests: [request] });
    for (const row of rows) {
      assert.equal(row.readablePages, 1);
      const [view] = row.applicability;
      assert.equal(view.documents[0].priority, 0);
      if (expected) {
        assert.match(view.question, /Who may perform.*which scope in production.*published instruction/);
      } else {
        assert.equal(view.question, null);
      }
    }
  }
});

test('A01 follows a qualified catalogue relation below the read limit', async () => {
  const ticket = { id: 'spruce-mail', summary: 'Spruce mail schedule', description: [
    'Service: spruce-mail', 'Environment: production', 'The batch now starts at 05:20 UTC.',
  ] };
  const label = 'Delivery receipt checks';
  const source = { id: 'spruce-map', title: 'Mailbox operations',
    body: `<p>Service: spruce-mail</p><h2>Mailbox checks</h2><p>Use ${label} to verify deliveries.</p>` };
  const guide = { id: 'receipt-check', title: label, version: 6,
    body: '<h2>Operator check</h2><p>Verify the delivery receipts at 06:20 UTC.</p>' };
  const links = [{ from: source.id, to: guide.id, label }];
  const requests = [{ kind: 'batch_check', text: 'Verify the delivery receipts.' }];
  for (const [heading, expected] of [['Mailbox checks', false], ['Downstream consumers', true]]) {
    const pages = [{ ...source, body: source.body.replace('Mailbox checks', heading) }, guide];
    const rows = await compare({ ticket, pages, target: guide.id, requests, links });
    for (const row of rows) {
      assert.equal(row.maxHitsPerQuery, 1);
      assert.equal(row.coverage.readBudgetTruncated, false);
      assert.equal(row.readsAttempted, expected ? 2 : 1);
      assert.equal(row.outcome, expected ? 'target-read' : 'target-missed');
      const [view] = row.applicability;
      assert.equal(view.documents.some(document => document.page === guide.id &&
        document.pageVersion === 6 && document.via?.section === heading), expected);
    }
  }
});
