import test from 'node:test';
import assert from 'node:assert/strict';
import { flagReplacementStatus, flagRuleProposal } from '../src/evidence/flag-replacement.mjs';
import { procedureReplacementStatus, procedureRuleProposal } from '../src/evidence/procedure-replacement.mjs';
import { readPublishedBlocks } from '../src/evidence/published-page.mjs';

const blocks = body => readPublishedBlocks(body, { includeContext: true }).blocks;
const header = 'Service: checkout-web\nEnvironment: production\nDeployment status: Deployed to production\n';

test('A flag declaration proposes the matching group setting and passes the flag check', () => {
  const jira = header + 'Enable split_checkout for the pilot group in production.';
  const page = '<h2>Normal operations</h2><p>Service: checkout-web</p><p>Keep split_checkout disabled for the pilot group.</p>' +
    '<p>Keep split_checkout disabled for external accounts.</p>';
  const proposal = flagRuleProposal(jira, blocks(page));
  assert.deepEqual(proposal, { jiraQuote: 'Enable split_checkout for the pilot group in production.',
    before: 'Keep split_checkout disabled for the pilot group.', after: 'Enable split_checkout for the pilot group.' });
  assert.equal(flagReplacementStatus(proposal, jira), 'qualified');
});

test('A flag rule proposes nothing for another group or two declarations', () => {
  const page = '<h2>Normal operations</h2><p>Keep split_checkout disabled for the beta group.</p>';
  assert.equal(flagRuleProposal(header + 'Enable split_checkout for the pilot group in production.', blocks(page)), null);
  const twice = header + 'Enable split_checkout for the beta group.\nDisable split_checkout for the beta group.';
  assert.equal(flagRuleProposal(twice, blocks(page)), null);
});

test('A drain declaration proposes the drained restart and passes the procedure check', () => {
  const jira = 'Service: notification-relay\nEnvironment: production\nDeployment status: Deployed to production\n' +
    'Before any normal relay restart, stop intake and wait for the queue depth to reach zero. Restart only after the drain is complete.';
  const page = '<p>Service: notification-relay</p><h2>Normal recovery</h2><ol><li>Restart the relay immediately.</li><li>Check the queue depth.</li></ol>';
  const proposal = procedureRuleProposal(jira, blocks(page));
  assert.deepEqual(proposal, {
    jiraQuote: 'Before any normal relay restart, stop intake and wait for the queue depth to reach zero.',
    before: 'Restart the relay immediately.',
    after: 'Stop intake and wait for the queue depth to reach zero before restarting the relay.' });
  assert.equal(procedureReplacementStatus(proposal, jira), 'qualified');
});

test('A procedure rule leaves emergency restarts alone', () => {
  const jira = 'Before any normal relay restart, stop intake and wait for the queue depth to reach zero.';
  const page = '<h2>Emergency recovery</h2><ol><li>Restart the relay immediately.</li></ol>';
  assert.equal(procedureRuleProposal(jira, blocks(page)), null);
});
