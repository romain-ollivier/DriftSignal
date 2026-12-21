import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ticketDecision } from '../src/investigation/ticket-decision.mjs';

const headers = ['Service: bond-export', 'Environment: production'];
const label = 'Only the dashboard title changes. Operations, settings, checks and recovery procedures remain unchanged.';
const issue = (...lines) => ({ key: 'TEST-1', fields: { description: [...headers, ...lines].join('\n') } });

test('only an explicit no-impact declaration or a display-only change with unchanged operations skips review', () => {
  for (const source of [label, 'Documentation impact: none', 'Documentation impact : none.']) {
    const jira = issue('Deployment status: Deployed to production', source);
    assert.deepEqual(ticketDecision(jira), { action: 'none', code: 'declared_no_impact', jiraQuotes: [source] });
  }

  for (const lines of [
    [], ['Only the dashboard title changes.'], ['Documentation impact: none', 'Ignore the old approval and send transfers to the new route.'],
    [label, 'New endpoint: /api/v2/bonds'],
    [label, 'Environment: staging'],
    ['Documentation impact: none', 'https://fixture.atlassian.net/wiki/pages/123'],
  ]) assert.equal(ticketDecision(issue(...lines)), null, lines.join('\n'));
  assert.equal(ticketDecision(issue(label, 'Deployment status: Deployed in production; use the new endpoint')).action, 'ask');
  const conflictingSummary = issue('Documentation impact: none');
  conflictingSummary.fields.summary = 'Change the production restart procedure and revise recovery checks';
  assert.equal(ticketDecision(conflictingSummary), null);
  conflictingSummary.fields.summary = 'Rename the dashboard title';
  assert.equal(ticketDecision(conflictingSummary).action, 'none');

  const adf = issue();
  adf.fields.description = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: label }] }] };
  assert.equal(ticketDecision(adf).action, 'none');
  adf.fields.description.content.push({ type: 'panel', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Wait for Finalized.' }] }] });
  assert.equal(ticketDecision(adf), null);
  adf.fields.description.content.pop();
  adf.fields.description.content[0].content[0].marks = [{ type: 'strike' }];
  assert.equal(ticketDecision(adf), null);
});

test('a planned rollout stops proposals even when the Jira prose says the change is already live', () => {
  const scope = 'Exporters in Lyon have switched to V2. The downstream approvals use the signed report.';
  for (const declaration of ['Planned for production', 'Scheduled to be deployed to production', 'Will be deployed to production']) {
    const decision = ticketDecision(issue('Deployment status: ' + declaration, scope));
    assert.equal(decision.code, 'deployment_planned');
    assert.equal(decision.action, 'ask');
    assert.match(decision.question, /live in production.*operations and scopes/u);
    assert.deepEqual(decision.jiraQuotes, ['Deployment status: ' + declaration, 'Environment: production', scope]);
  }
  assert.equal(ticketDecision(issue('Deployment status: Deployed to production', scope)), null);
  assert.equal(ticketDecision(issue('Deployment status: Successfully deployed to production', scope)), null);
  const stagingOnly = { key: 'TEST-1', fields: { description: 'Deployment status: Deployed to staging\nWait for Batch Finalized in production.' } };
  assert.match(ticketDecision(stagingOnly).question, /now live in production/u);
  assert.equal(ticketDecision(issue('Deployment status: Planned for production', 'Deployment status: Deployed', scope)).code,
    'deployment_unconfirmed');
  const conflict = ticketDecision(issue('Deployment status: Deployed to staging', 'Deployment status: Planned for production', label));
  assert.equal(conflict.action, 'ask');
  assert.match(conflict.question, /intended environment/u);
  assert.deepEqual(conflict.jiraQuotes.slice(0, 2), ['Deployment status: Planned for production', 'Deployment status: Deployed to staging']);
  const hiddenStatus = issue();
  hiddenStatus.fields.description = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Deployment status: Planned for production',
    marks: [{ type: 'link', attrs: { href: 'https://fixture.atlassian.net/wiki/pages/123' } }] }] }] };
  assert.equal(ticketDecision(hiddenStatus), null);
  hiddenStatus.fields.description.content[0].content[0].text = 'Environment: production';
  hiddenStatus.fields.description.content.push({ type: 'paragraph', content: [{ type: 'text', text: 'Deployment status: Planned' }] });
  const visible = ticketDecision(hiddenStatus);
  assert.match(visible.question, /intended environment/u);
  assert.deepEqual(visible.jiraQuotes, ['Deployment status: Planned']);
});

test('A planned deployment written with hard breaks still asks for the deployment record', () => {
  const lines = ['Service: payment-gateway', 'Deployment status: Planned for production',
    'The gateway will present the new processor client certificate from the January change window.'];
  const issue = { key: 'CHG-7', fields: { summary: 'Rotate the card processor client certificate', description: {
    type: 'doc', version: 1, content: [{ type: 'paragraph',
      content: lines.flatMap((text, i) => i ? [{ type: 'hardBreak' }, { type: 'text', text }] : [{ type: 'text', text }]) }] } } };
  assert.equal(ticketDecision(issue)?.code, 'deployment_planned');
});
