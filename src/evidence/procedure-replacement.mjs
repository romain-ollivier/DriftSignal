import { profileJiraChange } from '../discovery/change-profiler.mjs';
import { normalizeEvidenceText } from './published-page.mjs';

const RESTART_OR_REPLAY = /\b(?:restart(?:s|ed|ing)?|replay(?:s|ed|ing)?)\b/iu;
const EXCEPTION = /\b(?:only if|provided that|declared emergency|exception|except)\b/iu;
const NORMAL_DRAIN = /^Before (?:any )?normal (?<component>[\p{L}\p{N}_-]+) restart, stop intake and wait for (?:the )?queue depth to reach (?:zero|0)\.$/iu;
const CONFIRMS_DRAIN = /^Restart only after (?:the )?drain is complete\.$/iu;
const IMMEDIATE_RESTART = /^Restart (?:the )?(?<component>[\p{L}\p{N}_-]+) immediately\.$/iu;
const DRAIN_BEFORE_RESTART = /^Stop intake and wait for (?:the )?queue depth to reach (?:zero|0) before restarting (?:the )?(?<component>[\p{L}\p{N}_-]+)\.$/iu;
const DRAIN_CONTEXT = /\b(?:restart(?:s|ed|ing)?|stop intake|queue depth|drain\w*)\b/iu;
const NORMAL_PROCEDURE = /^(?:normal|standard) (?:recovery|operations|restarts?)$/iu;
const OTHER_SCOPE = /\b(?:emergency|exception|manual recovery|on failure|rollback|reversal drill|staging|pre[- ]?prod(?:uction)?|sandbox|histor(?:y|ical))\b/iu;
const METADATA = /^(?:service(?: id)?|environment|env|deployment status)\s*:/iu;

export function isNormalProcedureBlock(block) {
  return ['paragraph', 'list_item'].includes(block.kind) &&
    block.section.some(section => NORMAL_PROCEDURE.test(section)) &&
    block.section.every(section => !OTHER_SCOPE.test(section));
}

export function procedureReplacementStatus(draft, jira) {
  if (typeof draft?.before !== 'string' || typeof draft?.after !== 'string') return null;
  const before = normalizeEvidenceText(draft.before);
  const after = normalizeEvidenceText(draft.after);
  if (!RESTART_OR_REPLAY.test(before) && !RESTART_OR_REPLAY.test(after)) return null;
  if (EXCEPTION.test(before)) return 'procedure_exception_unverified';
  if (/\bpreflight\b/iu.test(jira) && /\bclean partitions?\b/iu.test(jira)) return 'procedure_preflight_unverified';
  if (/\bsnapshot age\b/iu.test(jira) && /\breplay\b/iu.test(before)) return 'procedure_snapshot_unverified';

  const current = before.match(IMMEDIATE_RESTART)?.groups.component.toLowerCase();
  const proposed = after.match(DRAIN_BEFORE_RESTART)?.groups.component.toLowerCase();
  if (!current || proposed !== current) return 'procedure_prerequisite_unverified';
  const statements = jira.split(/\r?\n|(?<=[.!?])\s+/u).map(normalizeEvidenceText);
  const proof = statements.find(text => text.match(NORMAL_DRAIN)?.groups.component.toLowerCase() === current);
  if (!proof || !draft.jiraQuote?.includes(proof) || statements.some(text => text !== proof &&
      DRAIN_CONTEXT.test(text) && !METADATA.test(text) && !CONFIRMS_DRAIN.test(text))) {
    return 'procedure_prerequisite_unverified';
  }

  const { context } = profileJiraChange({ fields: { description: jira } });
  return context.environment === 'production' && context.deploymentState === 'deployed'
    ? 'qualified' : 'procedure_prerequisite_unverified';
}

/**
 * The correction a normal drain declaration fixes by itself: one declaration for a component
 * and one immediate restart of that component in a normal procedure. The result still goes
 * through procedureReplacementStatus.
 */
export function procedureRuleProposal(jira, blocks) {
  const statements = jira.split(/\r?\n|(?<=[.!?])\s+/u).map(normalizeEvidenceText);
  const declared = statements.filter(text => NORMAL_DRAIN.test(text));
  if (declared.length !== 1) return null;
  const component = declared[0].match(NORMAL_DRAIN).groups.component;
  const restarts = blocks.filter(block => isNormalProcedureBlock(block) &&
    normalizeEvidenceText(block.text).match(IMMEDIATE_RESTART)?.groups.component.toLowerCase() === component.toLowerCase());
  if (restarts.length !== 1) return null;
  return {
    jiraQuote: declared[0], before: restarts[0].text,
    after: `Stop intake and wait for the queue depth to reach zero before restarting the ${component}.`,
  };
}
