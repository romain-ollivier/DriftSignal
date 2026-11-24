import { createHash } from 'node:crypto';
import { normalizeEvidenceText, readPublishedBlocks } from './published-page.mjs';

const UTC_CLOCK = /\b([01]?\d|2[0-3])\s*[:h]\s*([0-5]\d)(?:\s*(UTC|Z)\b)?\b/giu;
const ROUTE = /(?:\/[a-z0-9_.~%-]+){2,}/gi;
const RECOVERY = /\b(?:manual recovery|reprise manuelle)\b/iu;
const ROLLBACK = /\b(?:rollback|reversal drill|retour arri[eè]re)\b/iu;
const KEEP = /\b(?:retain|preserve|keep|still use|continue to use|conserver|maintenir)\b/iu;
const CONTEXTUAL = /\b(?:previously|formerly|historical|retired|deprecated|no longer|do not|never|auparavant|anciennement|historique|ne plus)\b/iu;
const ACTION = /\b(?:reconcil\w*|compar\w*|perform\w*|verif\w*|check\w*|use|send|call|run|execute|request\w*|wait|start|rapproch\w*|contr[oô]l\w*|attendr\w*|utilis\w*|envoi\w*)\b/iu;
const MAX_BASELINE_SIGNATURES = 256;

function values(text, kind) {
  if (kind === 'utc_clock') {
    return [...text.matchAll(UTC_CLOCK)].map(match => ({
      value: match[1].padStart(2, '0') + ':' + match[2],
      utc: Boolean(match[3]),
      offset: match.index,
    }));
  }
  return [...text.matchAll(ROUTE)].map(match => ({ value: match[0].replace(/\.$/, ''), offset: match.index }));
}

function proposedChange(draft) {
  if (typeof draft?.before !== 'string' || typeof draft?.after !== 'string') return null;
  const before = normalizeEvidenceText(draft.before);
  const after = normalizeEvidenceText(draft.after);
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

function digest(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function signature(block) {
  return digest([block.section, block.text]);
}

function hasOld(text, change) {
  return values(text, change.kind).some(item => item.value === change.old);
}

/** Capture the scope of a confirmed replacement while the old page is still current. */
export function createPublicationBaseline(storage, draft, jiraDescription, { preserveRemainingInstructions = false } = {}) {
  const change = proposedChange(draft);
  if (!change || typeof jiraDescription !== 'string') return null;
  const jiraValues = values(jiraDescription, change.kind)
    .filter(item => change.kind !== 'utc_clock' || item.utc);
  if (values(change.after, change.kind).some(item =>
    (change.kind === 'utc_clock' && !item.utc) ||
    !jiraValues.some(source => source.value === item.value))) return null;
  const { blocks, gaps } = readPublishedBlocks(storage);
  if (gaps.length) return null;
  const matches = blocks.filter(block => block.kind !== 'heading' &&
    !blockRole(block) && block.text === change.before);
  if (matches.length !== 1) return null;

  const protectedBlocks = blocks.filter(block => blockRole(block) && hasOld(block.text, change));
  const jiraLines = jiraDescription.split(/\r?\n/);
  if (protectedBlocks.some(block => !jiraLines.some(line =>
    exceptionRole(line) === blockRole(block) && KEEP.test(line) && hasOld(line, change)))) return null;
  const otherValues = blocks.filter(block =>
    values(block.text, change.kind).some(item => item.value !== change.old));
  const remaining = preserveRemainingInstructions
    ? blocks.filter(block => block.kind !== 'heading' && block !== matches[0]).map(signature)
    : [];
  if (protectedBlocks.length + otherValues.length + remaining.length > MAX_BASELINE_SIGNATURES) return null;

  return {
    schemaVersion: 1,
    sectionDigest: digest(matches[0].section),
    exceptions: [...new Set(protectedBlocks.map(signature))],
    otherValues: [...new Set(otherValues.map(signature))],
    ...(preserveRemainingInstructions ? { remainingInstructions: remaining } : {}),
  };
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
  const change = proposedChange(draft);
  if (baseline?.schemaVersion !== 1 || typeof baseline.sectionDigest !== 'string' ||
      !Array.isArray(baseline.exceptions) || !Array.isArray(baseline.otherValues) || !change) {
    return { status: 'insufficient_evidence', reasons: ['baseline_unavailable'], findings: [] };
  }
  const { blocks, gaps } = readPublishedBlocks(storage);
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
    if (remaining && block.kind !== 'heading' && !reviewedReplacement) {
      const count = remaining.get(id) ?? 0;
      if (count > 0) {
        remaining.set(id, count - 1);
        if (preservedInstructions.length < 8) preservedInstructions.push(finding(block));
      } else {
        reasons.add('instruction_added_or_changed');
        findings.push({ ...finding(block), reason: 'unreviewed_instruction' });
      }
    }
    const tokens = values(block.text, change.kind);
    const old = tokens.find(item => item.value === change.old);
    if (old && allowedExceptions.has(id)) preserved.set(id, finding(block, old.offset));
    if (old && !allowedExceptions.has(id)) {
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
