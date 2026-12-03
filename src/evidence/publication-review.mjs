import { createHash } from 'node:crypto';
import { profileJiraChange } from '../discovery/change-profiler.mjs';
import { clockValues } from './batch-completion.mjs';
import { isNormalProcedureBlock } from './procedure-replacement.mjs';
import { normalizeEvidenceText, readPublishedBlocks } from './published-page.mjs';

const ROUTE = /(?:\/[a-z0-9_.~%-]+){2,}/gi;
const RECOVERY = /\b(?:manual recovery|reprise manuelle)\b/iu;
const ROLLBACK = /\b(?:rollback|reversal drill|retour arri[eè]re)\b/iu;
const KEEP = /\b(?:retain|preserve|keep|still use|continue to use|conserver|maintenir)\b/iu;
const ENVIRONMENT = /\b(?:staging|pre[- ]?prod(?:uction)?|sandbox|development|(?:test|qa) environment|recette|production|prod)\b/giu;
const PRODUCTION = /^prod(?:uction)?$/iu;
const CUTOVER_PREFIX = /^(?:after the (?:(?!(?:next|planned|future|pending|proposed)\b)[\w-]+ ){0,8}cutover,\s+)?(?:the (?:old|legacy) (?:route|endpoint) )?$/iu;
const RETIRED = /^\s+(?:is|was|has been) (?:closed|disabled|retired|withdrawn) (?:for|from) (?:(?:normal|nominal) )?(?:production|prod) (?:traffic|calls|requests|use)[.!]?$/iu;
const DEPLOYED_TO_PRODUCTION = /^deployed (?:to|in) (?:production|prod)[.!]?$/iu;
const REGIONAL_RETIREMENT = /^(?:Retrait|retrait) de la route ([Vv]\d+) pour le trafic nominal (?:en|sur) ([A-Z]{2,10}(?:-[A-Z0-9]{1,8}){0,2})[.]?$/u;
const CONTINUED_USE = /\b(?:it|(?:old|legacy|previous) (?:route|endpoint))\s+(?:is still|remains|continues|still (?:accepts|serves|handles)|can still|may still)\b/iu;
const CONTEXTUAL = /\b(?:previously|formerly|historical|retired|deprecated|no longer|do not|never|auparavant|anciennement|historique|ne plus)\b/iu;
const ACTION = /\b(?:reconcil\w*|compar\w*|perform\w*|verif\w*|check\w*|use|send|call|run|execute|request\w*|wait|start|rapproch\w*|contr[oô]l\w*|attendr\w*|utilis\w*|envoi\w*)\b/iu;
const MAX_BASELINE_SIGNATURES = 256;

function values(text, kind) {
  if (kind === 'utc_clock') return clockValues(text);
  if (kind === 'procedure') return [];
  return [...text.matchAll(ROUTE)].map(match => ({ value: match[0].replace(/\.$/, ''), offset: match.index }));
}

function withoutTerminalPunctuation(text) {
  return text.replace(/[.!?]$/u, '');
}

export function endpointReplacementStatus(draft, jiraDescription) {
  const before = draft?.before ?? '';
  const after = draft?.after ?? '';
  const previous = values(before, 'endpoint');
  const replacement = values(after, 'endpoint');
  if (!previous.length && !replacement.length) return null;
  const [oldRoute] = previous;
  const [newRoute] = replacement;
  // A trial changes a route, preserving the method, caller context and parameters.
  if (previous.length !== 1 || replacement.length !== 1 || oldRoute.value === newRoute.value ||
      (oldRoute.offset > 0 && !/[\s'"`(]/u.test(before[oldRoute.offset - 1])) ||
      after !== before.slice(0, oldRoute.offset) + newRoute.value + before.slice(oldRoute.offset + oldRoute.value.length)) {
    return 'endpoint_replacement_unverified';
  }

  const statements = jiraDescription.split(/\r?\n|(?<=[.!?])\s+/u).map(text => text.trim());
  const oldMentions = new Set(statements.filter(text => values(text, 'endpoint').some(route => route.value === oldRoute.value)));
  const retirement = [...oldMentions].find(text => {
    const [route, other] = values(text, 'endpoint');
    return !other && CUTOVER_PREFIX.test(text.slice(0, route.offset)) &&
      RETIRED.test(text.slice(route.offset + route.value.length));
  });
  if (!retirement) return 'endpoint_retirement_unverified';

  const profile = profileJiraChange({ fields: { description: jiraDescription } });
  const endpoints = profile.signals.filter(signal => signal.family === 'endpoint');
  const pureDeclarations = endpoints.filter(({ source, normalizedValue }) =>
    withoutTerminalPunctuation(source.quote.slice(source.quote.indexOf(':') + 1).trim()) === normalizedValue);
  const oldDeclarations = pureDeclarations.filter(signal => signal.role === 'old' && signal.normalizedValue === oldRoute.value);
  const declaredNew = endpoints.filter(signal => signal.role === 'new');
  const deployments = profile.signals.filter(signal => signal.family === 'deployment_state');
  if (!oldDeclarations.length || !declaredNew.length ||
      !declaredNew.every(signal => pureDeclarations.includes(signal) && signal.normalizedValue === newRoute.value) ||
      profile.context.environment !== 'production' || profile.context.deploymentState !== 'deployed' ||
      !deployments.every(signal => DEPLOYED_TO_PRODUCTION.test(signal.rawValue))) return 'endpoint_production_unverified';

  const conflicting = statements.some(text => {
    if (text === retirement) return false;
    if (ROLLBACK.test(text) && KEEP.test(text) && !CONTEXTUAL.test(text) && !/\b(?:normal|nominal)\b/iu.test(text)) return false;
    if (oldMentions.has(text)) {
      return !oldDeclarations.some(signal => withoutTerminalPunctuation(signal.source.quote) === withoutTerminalPunctuation(text));
    }
    return CONTINUED_USE.test(text) && /\b(?:production|prod)\b/iu.test(text);
  });
  if (conflicting) return 'endpoint_retirement_unverified';
  return draft.jiraQuote?.includes(retirement) ? 'qualified' : 'endpoint_citation_unverified';
}

export function endpointRegionQuestion(jiraDescription, blocks) {
  const retirements = jiraDescription.split(/\r?\n/u)
    .map(line => line.trim().match(REGIONAL_RETIREMENT)).filter(Boolean);
  if (retirements.length !== 1) return null;
  const [, version, region] = retirements[0];
  const profile = profileJiraChange({ fields: { description: jiraDescription } });
  const routes = role => [...new Set(profile.signals.filter(signal =>
    signal.family === 'endpoint' && signal.role === role).map(signal => signal.normalizedValue))];
  const old = routes('old');
  const replacement = routes('new');
  if (profile.context.environment !== 'production' || old.length !== 1 || replacement.length !== 1 ||
      old[0] === replacement[0] || !old[0].toLowerCase().split('/').includes(version.toLowerCase())) return null;
  // A mention is enough to defer to normal review. It does not prove scope.
  const regionWord = new RegExp('(?:^|[^A-Z0-9-])' + region + '(?=$|[^A-Z0-9-])', 'i');
  const nominal = blocks.some(block => !ROLLBACK.test(block.text) && !CONTEXTUAL.test(block.text) &&
    values(block.text, 'endpoint').some(route => route.value === old[0]));
  if (!nominal || blocks.some(block => regionWord.test([block.text, ...block.section].join(' ')))) return null;
  const isolatedRollback = blocks.some(block => ROLLBACK.test(block.text) && KEEP.test(block.text) &&
    /(?:^|[^\p{L}])(?:isolated|isolé|isolée)(?=$|[^\p{L}])/iu.test(block.text) && !CONTEXTUAL.test(block.text) &&
    values(block.text, 'endpoint').some(route => route.value === old[0]));
  return 'Which published instruction confirms whether this guide applies only to nominal production traffic in ' +
    region + ' or also covers other regions?' +
    (isolatedRollback ? ' Keep the documented isolated rollback instruction.' : '');
}

function proposedChange(draft, literalInstruction = false) {
  if (typeof draft?.before !== 'string' || typeof draft?.after !== 'string') return null;
  const before = normalizeEvidenceText(draft.before);
  const after = normalizeEvidenceText(draft.after);
  if (literalInstruction) return before && after && before !== after
    ? { before, after, kind: 'procedure', old: before } : null;
  const clocks = values(before, 'utc_clock');
  const routes = values(before, 'endpoint');
  if (!after || clocks.length + routes.length !== 1) return null;
  const kind = clocks.length ? 'utc_clock' : 'endpoint';
  const old = (clocks[0] ?? routes[0]).value;
  if ((clocks.length && !clocks[0].utc) || values(after, kind).some(item => item.value === old)
      || (kind === 'endpoint' && values(after, kind).length !== 1)) return null;
  return { before, after, kind, old };
}

function exceptionRole(name) {
  if (RECOVERY.test(name)) return 'recovery';
  return ROLLBACK.test(name) ? 'rollback' : null;
}

function blockRole(block) {
  return exceptionRole(block.section.join(' / '));
}

function sectionEnvironments(block) {
  return block.section.join(' ').match(ENVIRONMENT) ?? [];
}

function digest(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function signature(block) {
  return digest([block.section, block.text]);
}

function procedureSequence(blocks, reviewed, replacement) {
  return digest(blocks.map(block => [block.kind, block.path, block.section,
    block === reviewed ? replacement : block.text]));
}

function hasOld(text, change) {
  return values(text, change.kind).some(item => item.value === change.old);
}

/** Capture the scope of a confirmed replacement while the old page is still current. */
export function preparePublicationReview(storage, draft, jiraDescription, {
  preserveRemainingInstructions = false, orderedInstruction = false, literalInstruction = false,
  anchoredInstruction = false,
} = {}) {
  const change = proposedChange(draft, orderedInstruction || literalInstruction);
  if (!change || typeof jiraDescription !== 'string') return null;
  const jiraValues = values(jiraDescription, change.kind)
    .filter(item => change.kind !== 'utc_clock' || item.utc);
  if (values(change.after, change.kind).some(item =>
    (change.kind === 'utc_clock' && !item.utc) ||
    !jiraValues.some(source => source.value === item.value))) return null;
  const { blocks, gaps } = readPublishedBlocks(storage, {
    includeContext: orderedInstruction || literalInstruction, requireActiveText: anchoredInstruction,
  });
  if (gaps.length) return null;
  const matches = blocks.filter(block => block.kind !== 'heading' &&
    (orderedInstruction || !blockRole(block)) && block.text === change.before);
  if (matches.length !== 1 || (change.kind === 'endpoint' &&
      sectionEnvironments(matches[0]).some(scope => !PRODUCTION.test(scope)))) return null;
  if (orderedInstruction && !isNormalProcedureBlock(matches[0])) return null;

  const protectedBlocks = blocks.filter(block => blockRole(block) && hasOld(block.text, change));
  const jiraLines = jiraDescription.split(/\r?\n/);
  if (protectedBlocks.some(block => !jiraLines.some(line =>
    exceptionRole(line) === blockRole(block) && KEEP.test(line) && hasOld(line, change)))) return null;
  const otherValues = blocks.filter(block =>
    values(block.text, change.kind).some(item => item.value !== change.old));
  const preserve = preserveRemainingInstructions || orderedInstruction || literalInstruction;
  const remaining = preserve ? blocks.filter(block => block.kind !== 'heading' && block !== matches[0]) : [];
  if (protectedBlocks.length + otherValues.length + remaining.length > MAX_BASELINE_SIGNATURES) return null;

  const baseline = {
    schemaVersion: 1,
    sectionDigest: digest(matches[0].section),
    exceptions: [...new Set(protectedBlocks.map(signature))],
    otherValues: [...new Set(otherValues.map(signature))],
    ...(preserve ? { remainingInstructions: remaining.map(signature) } : {}),
    ...(literalInstruction ? { literalInstruction: true } : {}),
    ...(anchoredInstruction ? { anchoredSequence: procedureSequence(blocks, matches[0], change.after) } : {}),
    ...(orderedInstruction ? { procedureSequence: procedureSequence(blocks, matches[0], change.after) } : {}),
  };
  const instruction = matches[0];
  const retained = preserve ? remaining : protectedBlocks;
  return {
    baseline,
    passage: { section: instruction.section, path: instruction.path },
    retained: retained.map(block => ({
      section: block.section, path: block.path, quote: block.text,
      role: (anchoredInstruction || protectedBlocks.includes(block) ? blockRole(block) : null) ?? 'instruction',
    })),
  };
}

export function createPublicationBaseline(storage, draft, jiraDescription, options) {
  return preparePublicationReview(storage, draft, jiraDescription, options)?.baseline ?? null;
}

function finding(block, offset = 0) {
  const start = Math.max(0, offset - 80);
  return {
    section: block.section.map(title => title.slice(0, 160)),
    path: block.path.slice(-360),
    quote: block.text.slice(start, start + 300),
  };
}

export function reviewPublishedReplacement(storage, draft, baseline) {
  const orderedInstruction = typeof baseline?.procedureSequence === 'string';
  const literalInstruction = orderedInstruction || baseline?.literalInstruction === true;
  const anchoredInstruction = typeof baseline?.anchoredSequence === 'string';
  const change = proposedChange(draft, literalInstruction);
  if (baseline?.schemaVersion !== 1 || typeof baseline.sectionDigest !== 'string' ||
      !Array.isArray(baseline.exceptions) || !Array.isArray(baseline.otherValues) || !change) {
    return { status: 'insufficient_evidence', reasons: ['baseline_unavailable'], findings: [] };
  }
  const { blocks, gaps } = readPublishedBlocks(storage, {
    includeContext: literalInstruction, requireActiveText: anchoredInstruction,
  });
  const signatures = new Set();
  const allowedExceptions = new Set(baseline.exceptions);
  const allowedOtherValues = new Set(baseline.otherValues);
  const findings = [];
  const preserved = new Map();
  const remaining = Array.isArray(baseline.remainingInstructions) ? new Map() : null;
  if (remaining) {
    for (const id of baseline.remainingInstructions) remaining.set(id, (remaining.get(id) ?? 0) + 1);
  }
  const preservedInstructions = [];
  let replacement = null;
  let active = 0;
  const reasons = new Set(gaps);

  for (const block of blocks) {
    const id = signature(block);
    signatures.add(id);
    const exactReplacement = block.kind !== 'heading' && block.text === change.after &&
      digest(block.section) === baseline.sectionDigest;
    const reviewedReplacement = exactReplacement && !replacement;
    if (reviewedReplacement) replacement = finding(block);
    let preservedInstruction = false;
    if (remaining && block.kind !== 'heading' && !reviewedReplacement) {
      const count = remaining.get(id) ?? 0;
      if (count > 0) {
        preservedInstruction = true;
        remaining.set(id, count - 1);
        if (preservedInstructions.length < 8) preservedInstructions.push(finding(block));
      } else {
        reasons.add('instruction_added_or_changed');
        findings.push({ ...finding(block), reason: 'unreviewed_instruction' });
      }
    }
    const tokens = values(block.text, change.kind);
    const old = literalInstruction && block.text === change.old
      ? { offset: 0 } : tokens.find(item => item.value === change.old);
    if (old && allowedExceptions.has(id)) preserved.set(id, finding(block, old.offset));
    const scopes = change.kind === 'endpoint' && preservedInstruction ? sectionEnvironments(block) : [];
    const preservedNonProduction = scopes.length > 0 && !scopes.some(scope => PRODUCTION.test(scope));
    if (old && !allowedExceptions.has(id) && !preservedNonProduction) {
      const operational = !blockRole(block) && !CONTEXTUAL.test(block.text) &&
        (block.kind === 'code' || block.text === change.before || ACTION.test(block.text));
      if (operational) active++;
      else reasons.add('unresolved_legacy_reference');
      findings.push({ ...finding(block, old.offset), reason: operational ? 'legacy_instruction' : 'legacy_reference' });
    }
    const newValue = tokens.find(item => item.value !== change.old);
    if (!exactReplacement && !allowedOtherValues.has(id) && newValue) {
      reasons.add('unreviewed_value');
      findings.push({ ...finding(block, newValue.offset), reason: 'unreviewed_value' });
    }
  }
  const missingExceptions = [...allowedExceptions].filter(id => !signatures.has(id)).length;
  if (missingExceptions) reasons.add('exception_unverified');
  const missingInstructions = remaining ? [...remaining.values()].reduce((sum, count) => sum + count, 0) : 0;
  if (missingInstructions) reasons.add('instruction_unverified');
  if (!replacement) reasons.add('replacement_unverified');
  if (orderedInstruction && !reasons.size && !active && procedureSequence(blocks) !== baseline.procedureSequence) {
    reasons.add('procedure_order_unverified');
  }

  if (anchoredInstruction && !reasons.size && !active && procedureSequence(blocks) !== baseline.anchoredSequence) reasons.add('instruction_anchor_unverified');

  const status = active ? 'still_active'
    : reasons.size ? 'insufficient_evidence' : 'ready_for_human_confirmation';
  return {
    status, reasons: [...reasons], reviewedBlocks: blocks.length,
    activeInstructions: active, missingExceptions, replacement,
    preservedExceptions: [...preserved.values()].slice(0, 8),
    ...(remaining ? { missingInstructions, preservedInstructions } : {}),
    findings: findings.sort((a, b) => Number(b.reason === 'legacy_instruction') -
      Number(a.reason === 'legacy_instruction')).slice(0, 8),
  };
}
