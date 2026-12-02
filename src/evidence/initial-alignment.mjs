import { profileJiraChange } from '../discovery/change-profiler.mjs';
import { matchingPublishedBatchProof } from './batch-completion.mjs';
import { assessScopedSetting } from './scoped-setting.mjs';
import { normalizeEvidenceText, readPublishedBlocks } from './published-page.mjs';

const METADATA = /^(?:service(?: id| name)?|environment|env|deployment status)\s*:/iu;
const BATCH_SECTION = /^(?:ledger operator checks|batch operator checks|normal operations)$/iu;
const BATCH_EVIDENCE = /^attach the exported file id to the balancing ticket\.$/iu;
const RESTART_HEAD = /^(?:normal production restart|redémarrage nominal production)$/iu;
const REGION_HEAD = /^(?:régime nominal)[\s–—-]+production ([\p{L}-]+)$/iu;
const RESTART = /^(?:restart (?:the )?[\p{L}\p{N}-]+|redémarrer (?:le|la) [\p{L}\p{N}-]+)\.$/iu;
const STOP = /^(?:stop intake|suspendre les entrées)\.$/iu;
const STOP_SUBSCRIPTIONS = /^suspendre les nouvelles souscriptions\.$/iu;
const ZERO = /^(?:wait for (?:the )?queue depth to reach (?:zero|0)|attendre que la profondeur de file soit à zéro)\.$/iu;
const CHECK_DEPTH = /^(?:check (?:the )?queue depth after restart|contrôler la profondeur de file après redémarrage)\.$/iu;
const LOG_DEPTH = /^noter la profondeur de file dans le journal d'exploitation\.$/iu;
const RESTART_DUTIES = /^(?:A normal production restart requires stopping intake, waiting for queue depth to reach zero, and checking queue depth after restart|Le redémarrage nominal exige de suspendre les entrées, d'attendre que la profondeur de file soit à zéro et de contrôler cette profondeur après le redémarrage)\.$/iu;
const REGIONAL_DUTIES = /^Avant tout redémarrage nominal en région ([\p{L}-]+), suspendre les nouvelles souscriptions puis attendre la vidange complète de la file\.$/iu;
const AFTER_RESTART = /^Après redémarrage, noter la profondeur de file dans le journal d'exploitation\.$/iu;

function operationStatements(jira) {
  return jira.split(/\r?\n|(?<=[.!?])\s+/u).map(text => normalizeEvidenceText(text).replaceAll('’', "'"))
    .filter(text => text && !METADATA.test(text));
}

function flatOrderedList(blocks) {
  if (blocks.length !== 4) return false;
  const items = blocks.map(block => block.kind === 'list_item' && block.section.length === 1 &&
    block.path.match(/^(.*\/ol\[\d+\]\/)(li\[\d+\])\/(?:p\[\d+\]\/)?$/u));
  if (!items.every(Boolean)) return false;
  const parents = new Set(items.map(item => item[1]));
  return parents.size === 1 && new Set(items.map(item => item[2])).size === 4 &&
    blocks.every(block => block.section[0] === blocks[0].section[0]);
}

function restartAlignment(statements, blocks) {
  if (!flatOrderedList(blocks)) return null;
  const [first, second, third, fourth] = blocks.map(block => block.text.replaceAll('’', "'"));
  if (!ZERO.test(second) || !RESTART.test(third)) return null;
  const heading = blocks[0].section[0];
  if (statements.length === 1 && RESTART_DUTIES.test(statements[0]) &&
      RESTART_HEAD.test(heading) && STOP.test(first) && CHECK_DEPTH.test(fourth)) {
    return { family: 'procedure', blocks };
  }
  const declaredRegion = statements.find(statement => REGIONAL_DUTIES.test(statement))
    ?.match(REGIONAL_DUTIES)?.[1]?.toLowerCase();
  const guideRegion = heading.match(REGION_HEAD)?.[1]?.toLowerCase();
  if (statements.length !== 3 || !declaredRegion || declaredRegion !== guideRegion ||
      !statements.some(statement => statement.toLowerCase().replace(/\.$/u, '') === 'scope: région ' + declaredRegion) ||
      !statements.some(statement => AFTER_RESTART.test(statement)) || !STOP_SUBSCRIPTIONS.test(first) || !LOG_DEPTH.test(fourth)) return null;
  return { family: 'procedure', blocks };
}

function batchAlignment(jira, statements, blocks) {
  const [instruction, evidence] = blocks;
  if (!instruction || instruction.kind !== 'paragraph' || instruction.section.length !== 1 ||
      !BATCH_SECTION.test(instruction.section[0])) return null;
  if (blocks.length !== 2 || evidence.kind !== 'paragraph' ||
      evidence.section.length !== 1 || evidence.section[0].toLowerCase() !== 'evidence' ||
      !BATCH_EVIDENCE.test(evidence.text)) return null;
  const proof = matchingPublishedBatchProof(jira, instruction.text);
  if (!proof || !statements.every(statement => statement === proof ||
      /^The time-based handoff was retired\.$/iu.test(statement))) return null;
  return { family: 'batch', blocks };
}

export function assessInitialAlignment(jira, storage, scopedSource) {
  const { context } = profileJiraChange({ fields: { description: jira } });
  if (context.environment !== 'production' || context.uncertainties.length ||
      (context.deploymentState !== 'unknown' && context.deploymentState !== 'deployed')) return null;
  const published = readPublishedBlocks(storage, { includeContext: true });
  if (published.gaps.length) return null;
  const content = published.blocks.filter(block => block.kind !== 'heading');
  const blocks = content.filter(block =>
    !(block.kind === 'paragraph' && !block.section.length && /^Service(?: id| name)?\s*:\s*[\w.:-]+$/iu.test(block.text)));
  const statements = operationStatements(jira);
  const setting = context.deploymentState === 'deployed' ? assessScopedSetting(jira, storage, scopedSource) : null;
  const deployedAlignment = context.deploymentState === 'deployed'
    ? batchAlignment(jira, statements, blocks) ?? (setting?.aligned ? setting : null) : null;
  const result = deployedAlignment ?? restartAlignment(statements, blocks);
  if (!result) return null;
  return {
    family: result.family,
    jiraQuote: jira.split(/\r?\n/u).map(line => line.trim()).filter(line => line && !METADATA.test(line)).join('\n'),
    passages: result.blocks.map(({ section, path, text }) => ({ section, path, quote: text })),
  };
}
