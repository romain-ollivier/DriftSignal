import { profileJiraChange } from '../discovery/change-profiler.mjs';
import { normalizeEvidenceText } from './published-page.mjs';

const FLAG = '(?<flag>[A-Za-z][A-Za-z0-9_-]{1,63})';
const COHORT = '(?<cohort>[\\p{L}][\\p{L}\\p{N}_-]{1,63})';
// "Enable dense_view for the pilot group." and "Keep dense_view disabled for the pilot group."
const CHANGE = new RegExp('^(?<action>Enable|Disable) ' + FLAG + ' for the ' + COHORT + ' group\\.$', 'iu');
const SETTING = new RegExp('^Keep ' + FLAG + ' (?<state>enabled|disabled) for (?:the )?' + COHORT + ' (?<scope>group|accounts)\\.$', 'iu');

function declaration(text) {
  return text.replace(/ in production\.$/iu, '.').match(CHANGE)?.groups;
}

function sameFlagAndGroup(left, right) {
  return left.flag === right.flag && left.cohort.toLowerCase() === right.cohort.toLowerCase();
}

function referencesFlag(text, flag) {
  // The flag grammar admits letters, digits, underscore and hyphen only.
  return new RegExp('(?:^|[^\\w-])' + flag + '(?=$|[^\\w-])', 'i').test(text);
}

export function flagReplacementStatus(draft, jira) {
  if (typeof draft?.before !== 'string' || typeof draft?.after !== 'string') return null;
  const current = normalizeEvidenceText(draft.before).match(SETTING)?.groups;
  const proposed = normalizeEvidenceText(draft.after).match(CHANGE)?.groups;
  if (!current && !proposed) return null;
  const invalid = 'flag_scope_unverified';
  if (!current || !proposed || current.scope.toLowerCase() !== 'group' ||
      !sameFlagAndGroup(current, proposed) ||
      (current.state.toLowerCase() === 'enabled') === (proposed.action.toLowerCase() === 'enable')) return invalid;

  const { context, signals } = profileJiraChange({ fields: { description: jira } });
  const deployments = signals.filter(signal => signal.family === 'deployment_state');
  if (context.environment !== 'production' || context.deploymentState !== 'deployed' || context.uncertainties.length ||
      !deployments.every(signal => /^deployed (?:to|in) production[.]?$/iu.test(signal.rawValue))) return invalid;
  const references = jira.split(/\r?\n|(?<=[.!?])\s+/u).map(normalizeEvidenceText)
    .filter(text => referencesFlag(text, current.flag));
  if (references.length !== 1 || !draft.jiraQuote?.includes(references[0])) return invalid;
  const proof = declaration(references[0]);
  return proof && sameFlagAndGroup(proof, proposed) && proof.action.toLowerCase() === proposed.action.toLowerCase()
    ? 'qualified' : invalid;
}

export function hasUnresolvedFlagInstruction(blocks, instruction) {
  const current = normalizeEvidenceText(instruction.text).match(SETTING).groups;
  return blocks.some(block => {
    if (block === instruction || !referencesFlag(block.text, current.flag)) return false;
    const other = block.text.match(SETTING)?.groups;
    return !other || other.flag !== current.flag || sameFlagAndGroup(other, current);
  });
}

/**
 * The correction a flag declaration fixes by itself: one Jira declaration, one published
 * setting for the same flag and group. The result still goes through flagReplacementStatus.
 */
export function flagRuleProposal(jira, blocks) {
  const statements = jira.split(/\r?\n|(?<=[.!?])\s+/u).map(normalizeEvidenceText);
  const declared = statements.map(text => ({ text, change: declaration(text) })).filter(item => item.change);
  if (declared.length !== 1) return null;
  const { text: jiraQuote, change } = declared[0];
  const settings = blocks.filter(block => {
    const setting = normalizeEvidenceText(block.text).match(SETTING)?.groups;
    return setting?.scope.toLowerCase() === 'group' && sameFlagAndGroup(setting, change);
  });
  if (settings.length !== 1) return null;
  return { jiraQuote, before: settings[0].text, after: `${change.action} ${change.flag} for the ${change.cohort} group.` };
}
