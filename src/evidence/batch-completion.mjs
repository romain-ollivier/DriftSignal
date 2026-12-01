import { normalizeEvidenceText, readPublishedBlocks } from './published-page.mjs';

const UTC_CLOCK = /\b([01]?\d|2[0-3])\s*[:h]\s*([0-5]\d)(?:\s*(UTC|Z)\b)?\b/giu;
const BATCH_START = /\b(?:batch|job|export|traitement|lot)\b[^.!?;]{0,100}\b(?:(?:starts?|begins?|launches|d[ée]marre|commence)\s+(?:at|à)|(?:start(?: time)?|kickoff|d[ée]marrage)\s*:)\s*$/iu;
const RESULT_CHECK = /\b(?:(?<verify>(?:check|verif|v[ée]rifi|validat|contr[oô]l)\w*)|(?<compare>compar\w*)|(?<reconcile>(?:reconcil|rapproch)\w*)|(?<consume>consum\w*))\b/iu;
const NON_NOMINAL_BATCH = /\b(?:staging|sandbox|training|simulation|test environment|(?:another|different|previous) (?:batch|job|run|export)|manual recovery|reprise manuelle|on failure|rollback|reversal drill|retour arri[eè]re)\b/iu;
const UNCERTAIN_BATCH = /\b(?:not|never|maybe|might|may|could|should|if|pending|unknown|unclear|being confirmed|tbd|pas encore|pourrait|à confirmer)\b/iu;
const NAMED_CONDITION = /^(?:(?:the|le|la)\s+)?(?:(?:signal|événement)\s+)?(?:"([^"]+)"|“([^”]+)”|«\s*([^»]+?)\s*»|\x60([^\x60]+)\x60|([A-ZÀ-ÖØ-Þ0-9][\p{L}\p{N}_-]*(?:\s+[A-ZÀ-ÖØ-Þ0-9][\p{L}\p{N}_-]*){0,5}))(?:\s+(?:signal|event|événement))?[.!]?$/u;
const CURRENT_BATCH_DATE = /\s+(pour la date métier du lot courant|for the business date of the current batch)[.!]?$/iu;
const START_CONDITION = /\b(?:start(?:s|ed|ing)?|begin(?:s|ning)?|began|launch\w*|kickoff|kick off|d[ée]marr\w*)\b/iu;
const CONTEXTUAL = /\b(?:previously|formerly|historical|retired|deprecated|no longer|do not|never|auparavant|anciennement|historique|ne plus)\b/iu;

export function clockValues(text) {
  return [...text.matchAll(UTC_CLOCK)].map(match => ({
    value: match[1].padStart(2, '0') + ':' + match[2],
    utc: Boolean(match[3]),
    offset: match.index,
  }));
}

function startsAtClock(text) {
  return clockValues(text).some(clock => BATCH_START.test(text.slice(0, clock.offset)));
}

function statementsByLine(jira) {
  return jira.split(/\r?\n/u).map(line => line.split(/(?<=[.!?])\s+/u).map(text => text.trim()));
}

function declaresStart(text) {
  return !UNCERTAIN_BATCH.test(text) && !CONTEXTUAL.test(text) && startsAtClock(text);
}

export function hasDeclaredBatchStart(jira) {
  return statementsByLine(jira).some(line => line.some(declaresStart));
}

function resultTask(text) {
  const match = text.match(RESULT_CHECK);
  if (!match) return null;
  const action = Object.keys(match.groups).find(name => match.groups[name]);
  const target = text.slice(match.index + match[0].length).trim()
    .replace(/^(?:the|les?|la|des)\s+/iu, '')
    .replace(/(?:^|\s)(?:at|à)\s*$/iu, '')
    .replace(/[.!]$/u, '');
  return { action, target: normalizeEvidenceText(target).toLowerCase().replace(/^is$/u, '') };
}

export function timedResultCheck(text) {
  if (typeof text !== 'string' || startsAtClock(text)) return null;
  const [clock] = clockValues(text);
  const check = text.match(RESULT_CHECK);
  if (!clock || !check) return null;
  return resultTask(check.index < clock.offset ? text.slice(0, clock.offset) : text.slice(check.index));
}

function namedCondition(label) {
  if (!label) return null;
  const text = normalizeEvidenceText(label);
  const qualified = text.match(CURRENT_BATCH_DATE);
  const match = (qualified ? text.slice(0, qualified.index) : text).match(NAMED_CONDITION);
  const name = normalizeEvidenceText(match?.slice(1).find(Boolean) ?? '').toLowerCase();
  return name && !START_CONDITION.test(name.replace(/[_-]/gu, ' '))
    ? { name, batchDate: qualified?.[1].toLowerCase() ?? null } : null;
}

function sameCondition(left, right) {
  return left.name === right.name && left.batchDate === right.batchDate;
}

export function hasCurrentBatchDateCondition(text) {
  return Boolean(completionCondition(text)?.batchDate);
}

function completionCondition(text) {
  if (typeof text !== 'string') return null;
  if (NON_NOMINAL_BATCH.test(text) || UNCERTAIN_BATCH.test(text) || CONTEXTUAL.test(text) ||
      text.endsWith('?') || clockValues(text).length) return null;
  const after = text.match(/^(.+?)\s+(?:after|apr[eè]s)\s+(.+)$/iu);
  const leading = text.match(/^(?:after|apr[eè]s)\s+([^,]+),\s*(.+)$/iu);
  const wait = text.match(/\b(?:wait for|attendre)\s+(.+?)\s+(?:before|avant de)\s+(.+)$/iu);
  const [label, instruction] = leading ? [leading[1], leading[2]]
    : after ? [after[2], after[1]] : wait ? [wait[1], wait[2]] : [];
  const result = instruction && resultTask(instruction);
  const condition = namedCondition(label);
  return result && condition ? { ...condition, result } : null;
}

export function matchesBatchCheckRequest(passage, request) {
  if (passage.role !== 'control' || passage.truncated) return false;
  const { quote, section, table } = passage;
  const scope = [...section, table?.columnHeader, table?.rowLabel, quote].filter(Boolean).join(' ');
  if (NON_NOMINAL_BATCH.test(scope) || CONTEXTUAL.test(scope) || UNCERTAIN_BATCH.test(quote)) return false;
  const requested = resultTask(request.trim().replace(/\?$/u, ''));
  const check = timedResultCheck(quote) ?? completionCondition(quote)?.result;
  return Boolean(requested?.target && check?.action === requested.action && check.target === requested.target);
}

function batchCompletionProofs(jira) {
  const paragraphs = statementsByLine(jira);
  const statements = paragraphs.flat();
  const starts = new Set(statements.filter(declaresStart));
  const proofs = paragraphs.flatMap(paragraph => paragraph.flatMap((statement, index) => {
    const condition = completionCondition(statement);
    if (!condition) return [];
    const followsStart = index > 0 && starts.has(paragraph[index - 1]);
    return [{ ...condition, statement, followsStart }];
  }));
  if (!starts.size && !proofs.length) return null;
  const uncertain = statements.filter(text => !NON_NOMINAL_BATCH.test(text) &&
    (UNCERTAIN_BATCH.test(text) || CONTEXTUAL.test(text)));
  if (uncertain.some(text => UNCERTAIN_BATCH.test(text) &&
      /\b(?:completion|finish|availability|fin|disponibilit[ée])\b/iu.test(text))) return [];
  const disputedConditions = uncertain.map(text => normalizeEvidenceText(text).toLowerCase());
  return proofs.filter(proof => !disputedConditions.some(text => text.includes(proof.name)));
}

function proofsForResult(proofs, result) {
  const matches = proofs.filter(proof => proof.result.action === result.action &&
    (proof.result.target === result.target ||
      // The date qualifier already binds the Jira check to this batch. The
      // published action still has to retain its exact object in the draft.
      (proof.batchDate && proof.result.target && proof.result.target ===
        result.target.replace(/ (?:du lot|of the batch)$/iu, '')) ||
      (!proof.result.target && proof.followsStart && proof.name.split(/[\s_-]+/u).includes(result.target))));
  return matches.length && matches.every(proof => sameCondition(proof, matches[0])) ? matches : [];
}

export function citedBatchCondition(jira, passage, request, { requireAgreement = false } = {}) {
  if (!matchesBatchCheckRequest(passage, request)) return null;
  const condition = completionCondition(passage.quote);
  if (requireAgreement && !condition) return null;
  const result = condition?.result ?? timedResultCheck(passage.quote);
  const proofs = batchCompletionProofs(jira) ?? [];
  return proofsForResult(proofs, result)
    .find(proof => !requireAgreement || sameCondition(proof, condition))?.statement ?? null;
}

/** A single nominal imperative with the same named condition and action as Jira. */
export function matchingPublishedBatchProof(jira, text) {
  const action = text.match(/^(?<task>(?:compare|verify|check|reconcile|consume) [^,.!?]+?) after (?<label>.+)$/iu)?.groups;
  if (!action || !NAMED_CONDITION.test(action.label)) return null;
  const condition = completionCondition(text);
  if (!condition?.result.target) return null;
  const proof = proofsForResult(batchCompletionProofs(jira) ?? [], condition.result);
  if (proof.length !== 1 || !sameCondition(proof[0], condition)) return null;
  const { statement } = proof[0];
  return /^(?:compare|verify|check|reconcile|consume|(?:the [\p{L}-]+ team must (?:now )?)?wait for) /iu.test(statement)
    ? statement : null;
}

function nominalChecks(storage) {
  return readPublishedBlocks(storage).blocks.flatMap(block => {
    const section = block.section.join(' ');
    if (block.kind === 'heading' || NON_NOMINAL_BATCH.test(section) || CONTEXTUAL.test(section)) return [];
    const result = timedResultCheck(block.text);
    return result ? [{ text: block.text, result }] : [];
  });
}

export function needsBatchCompletion(jira, storage) {
  const proofs = batchCompletionProofs(jira);
  if (!proofs) return false;
  const checks = nominalChecks(storage);
  return checks.length > 0 && !checks.some(({ result }) => proofsForResult(proofs, result).length);
}

// The model may change the trigger of one imperative. Every other word of the
// operational action stays in place, and a regional prefix must come from Jira.
export function isModelBatchReplacement(draft, jira) {
  const current = draft.before.match(/^(.+?) (?:at|à) (?:[01]?\d|2[0-3])[:h][0-5]\d (?:UTC|Z)[.!]?$/iu);
  if (!current || current[1].match(RESULT_CHECK)?.index !== 0) return false;
  const leading = draft.after.match(/^(?:after|après) ([^,]+), (.+?)[.!]?$/iu);
  const wording = leading ? leading[2] + ' after ' + leading[1] : draft.after;
  const proposed = wording.match(/^(?:(?:in|for) production ([\p{L}-]+), )?(.+?) (?:after|après) (.+)$/iu);
  if (!proposed || proposed[2].toLowerCase() !== current[1].toLowerCase()) return false;
  const condition = namedCondition(proposed[3]);
  if (!condition) return false;
  const result = timedResultCheck(draft.before);
  const proofs = result && proofsForResult(batchCompletionProofs(jira) ?? [], result);
  return Boolean(proofs?.length && proofs.every(({ statement }) => {
    const scope = statement.match(/^(?:in|for) production ([\p{L}-]+), /iu)?.[1];
    if (scope?.toLowerCase() !== proposed[1]?.toLowerCase()) return false;
    // Recognize the full source statement so unknown prefixes and qualifiers cannot disappear.
    const instruction = scope ? statement.slice(statement.indexOf(', ') + 2) : statement;
    const leadingProof = instruction.match(/^(?:after|après) ([^,]+), (.+)$/iu);
    return instruction.match(RESULT_CHECK)?.index === 0 ||
      (leadingProof && namedCondition(leadingProof[1]) && leadingProof[2].match(RESULT_CHECK)?.index === 0) ||
      /^(?:(?:the [\p{L}-]+ team must (?:now )?)?wait for|attendre) /iu.test(instruction);
  }) && proofs.some(proof => sameCondition(proof, condition)));
}

// A regional calendar can qualify a table cell only when the row, section,
// Jira business calendar and exact proposed cadence agree on the same region.
export function isCalendarBatchReplacement(draft, jira, block) {
  const region = block.section[0];
  if (block.kind !== 'table_cell' || block.section.length !== 1 || block.table?.isHeader !== false ||
      block.table.columnHeader !== 'Check' || block.table.rowLabel !== region + ' production') return false;
  const context = /^For ([\p{L}-]+) billing, the invoice export begins at (?:[01]?\d|2[0-3]):[0-5]\d [A-Za-z_]+\/([\p{L}-]+) on local business days\.$/u;
  const proof = statementsByLine(jira).find(statements => {
    const calendar = statements[0].match(context);
    return statements.length === 2 && calendar && calendar[1] === region && calendar[2] === region &&
      /^The repeatable operator check is after .+\.$/u.test(statements[1]) && draft.jiraQuote.includes(statements[1]);
  });
  if (!proof || !/^Check the export at (?:[01]?\d|2[0-3]):[0-5]\d UTC every day\.$/u.test(draft.before)) return false;
  const trigger = proof[1].slice('The repeatable operator check is '.length);
  return draft.after === 'For each export on a ' + region + ' local business day, check the export ' + trigger;
}

export function batchReplacementStatus(draft, jira, storage) {
  const proofs = batchCompletionProofs(jira);
  if (!proofs || typeof draft?.before !== 'string') return null;
  const result = timedResultCheck(draft.before);
  if (!result) {
    const croppedCheck = storage && nominalChecks(storage).some(({ text }) => text.includes(normalizeEvidenceText(draft.before)));
    return croppedCheck ? 'batch_completion_unverified' : null;
  }
  const condition = completionCondition(draft?.after ?? '');
  const supported = condition && condition.result.action === result.action && condition.result.target === result.target &&
    proofsForResult(proofs, result).some(proof => sameCondition(proof, condition) && draft.jiraQuote?.includes(proof.statement));
  return supported ? 'qualified' : 'batch_completion_unverified';
}
