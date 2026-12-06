import { containsUnverifiedPageReference, jiraDescriptionForEvidence } from '../investigation/adf-source-guards.mjs';
import { clockValues, hasDeclaredBatchStart, timedResultCheck } from './batch-completion.mjs';
import { normalizeEvidenceText, readPublishedBlocks } from './published-page.mjs';

const MAX_PASSAGES = 4;
const MAX_QUOTE = 260;
const METADATA = /^(?:service(?:\s+id)?|environment|env|deployment status)\s*:/iu;
const SERVICE_LINE = /^service(?:\s+(?:id|name))?\s*:\s*(\S+)$/iu;
const ARCHIVED_SECTION = /^(?:history|historical|archived|archives|historique)\b/iu;
const HISTORICAL_TEXT = /^(?:previously|formerly|historically|historical|auparavant|anciennement)\b/iu;
const ROLLBACK = /\b(?:rollback|reversal drill|retour arri[eè]re)\b/iu;
const RECOVERY = /\b(?:recovery|reprise|on failure|fallback|(?:declared )?emergency|secours)\b/iu;
const CONTROL = /^(?:check|verify|compare|reconcile|validate|record|confirm|contr[oô]ler|v[ée]rifier|comparer|rapprocher|valider|consigner)\b/iu;
const CONTROL_SECTION = /\b(?:checks?|checklist|verification|contr[oô]les?|v[ée]rifications?)\b/iu;
const OPERATE = /^(?:send|call|use|run|start|restart|stop|drain|wait|submit|attach|envoyer|lancer|red[ée]marrer|attendre|utiliser)\b/iu;
const NOMINAL = /\b(?:normal (?:operations|traffic)|nominal|standard operation|production)\b/iu;
const FRENCH_OPERATOR_SECTION = /^(?:(?:exploitation|opérations) nominale?s?|consignes? d['’]exploitation)$/iu;
const FRENCH_OPERATION = /^(?:sélectionner|utiliser|envoyer|appeler|lancer|redémarrer|attendre)\b/iu;
const SCOPE_PREFIX = /^(pour [^,.;!?]{1,90}),\s+/iu;
const INACTIVE_LABEL = /(?:^|[^\p{L}])(?:archives?|archived|archiv[ée]e?s?|history|historical|historique|brouillon|draft)(?=$|[^\p{L}])/iu;
const OTHER_ENVIRONMENT = /\b(?:staging|pr[eé][- ]?prod(?:uction)?|sandbox|development|test environment|qa|recette)\b/iu;
const PRESERVATION = /\b(?:retains?|preserv(?:e|es)|keeps?|unchanged|remains? valid|still use|continue(?:s)? to use|conserv(?:er|e|ent)|maintien(?:t|nent)|inchang[ée]e?s?)\b/iu;
const SAFEGUARDS = new Set(['recovery', 'rollback']);
const ROLE_PRIORITY = { nominal: 12, control: 12, recovery: 2, rollback: -4, historical: -16, unknown: 0 };
const STOP_WORDS = new Set([
  'after', 'before', 'during', 'every', 'from', 'have', 'into', 'must', 'only', 'their', 'there',
  'these', 'this', 'until', 'when', 'which', 'will', 'with', 'would', 'apply', 'change', 'current',
  'deployed', 'environment', 'normal', 'operations', 'production', 'staging', 'service', 'signal',
  'event', 'hours', 'operator', 'guide', 'that', 'first', 'then', 'après', 'avant', 'dans', 'avec',
  'pour', 'dont', 'cette', 'condition', 'entre', 'niveau', 'déploiement',
]);

export function passageTerms(text) {
  return (text.toLowerCase().match(/[\p{L}][\p{L}\p{N}]{3,}/gu) ?? [])
    .filter(word => !STOP_WORDS.has(word));
}

export function isPassageMetadata(text) {
  return METADATA.test(text) || /^(?:service name|scope|p[ée]rim[èe]tre)\s*:/iu.test(text);
}

export function isPreservationStatement(text) {
  return PRESERVATION.test(text);
}

export function literalPattern(text, route = false) {
  const escaped = text.replace(/[.*+?^{}$()|[\]\\]/g, '\\$&');
  const host = route && text.startsWith('/') ? '(?:https?://[a-z0-9.:-]+)?' : '';
  const edges = route ? '[\\p{L}\\p{N}_/%~-]' : '[\\p{L}\\p{N}_-]';
  return new RegExp('(?<!' + edges + ')' + host + escaped + '(?!' + edges +
    (route ? '|\\.[a-z0-9]' : '') + ')', 'iu');
}

export function passageRole(block) {
  const { section, table, text } = block;
  const labels = [...section, table?.columnHeader, table?.rowLabel].filter(Boolean);
  if (labels.some(label => ARCHIVED_SECTION.test(label)) || HISTORICAL_TEXT.test(text)) return 'historical';
  if (labels.some(label => ROLLBACK.test(label)) || ROLLBACK.test(text)) return 'rollback';
  if (labels.some(label => RECOVERY.test(label))) return 'recovery';
  if (CONTROL.test(text) || labels.some(label => CONTROL_SECTION.test(label))) return 'control';
  if (OPERATE.test(text) || labels.some(label => NOMINAL.test(label))) return 'nominal';
  return 'unknown';
}

function passageResult(entry) {
  const { block, role, match, position } = entry;
  const literal = block.literalText ?? block.text;
  const start = match ? Math.max(0, (literal.match(match)?.index ?? 0) - 60) : 0;
  const table = block.table && {
    row: block.table.row, column: block.table.column,
    ...(block.table.columnHeader ? { columnHeader: block.table.columnHeader } : {}),
    ...(block.table.rowLabel ? { rowLabel: block.table.rowLabel } : {}),
  };
  return {
    position, role, kind: block.kind, matchedBy: entry.matchedBy,
    ...(entry.otherEnvironment ? { outsideEnvironment: true } : {}),
    quote: literal.slice(start, start + MAX_QUOTE),
    truncated: start > 0 || start + MAX_QUOTE < literal.length,
    section: block.section.slice(-6).map(title => title.slice(0, 160)),
    path: block.path.slice(-360),
    ...(table ? { table } : {}),
  };
}

export function createPassageReader(issue, profile, narrative) {
  const description = jiraDescriptionForEvidence(issue).slice(0, 12000);
  const summary = issue.fields?.summary ?? '';
  const jira = containsUnverifiedPageReference(summary) ? description : summary + '\n' + description;
  const ground = jira.toLowerCase();
  const statements = jira.split(/\r?\n|(?<=[.!?])\s+/u).filter(line => !METADATA.test(line.trim()));
  const knownClocks = new Set(clockValues(statements.join('\n')).filter(clock => clock.utc).map(clock => clock.value));
  const changeTerms = new Set(passageTerms(statements.filter(text => !PRESERVATION.test(text)).join('\n')));
  const preservationTerms = new Set(passageTerms(statements.filter(text => PRESERVATION.test(text)).join('\n'))
    .filter(word => !changeTerms.has(word)));
  const batchStart = hasDeclaredBatchStart(description);
  const endpointPatterns = (profile.signals ?? [])
    .filter(({ family, generic, normalizedValue }) => family === 'endpoint' && !generic &&
      typeof normalizedValue === 'string' && normalizedValue.length >= 4 && normalizedValue.length <= 128 &&
      !containsUnverifiedPageReference(normalizedValue) && ground.includes(normalizedValue.toLowerCase()))
    .sort((a, b) => Number(b.role === 'old') - Number(a.role === 'old'))
    .map(signal => ({ pattern: literalPattern(signal.normalizedValue, true), old: signal.role === 'old' }));
  const literalPatterns = (narrative.terms ?? []).filter(term => term.kind === 'literal')
    .map(term => literalPattern(normalizeEvidenceText(term.text), term.mode === 'path'));
  const isProduction = profile.context?.environment === 'production';
  const declaredServices = new Set((profile.signals ?? [])
    .filter(signal => signal.family === 'service_identity')
    .map(signal => signal.normalizedValue));

  return function readPassages(page) {
    const { blocks, gaps } = readPublishedBlocks(page?.body?.storage?.value, { includeContext: true });
    const pageServices = blocks.flatMap(block => {
      const declaration = block.kind === 'paragraph' && !block.table && block.text.match(SERVICE_LINE);
      return declaration ? [declaration[1].toLowerCase()] : [];
    });
    const candidates = [];
    for (const [index, block] of blocks.entries()) {
      if (block.kind === 'heading' || block.table?.isHeader || METADATA.test(block.text)) continue;
      const labels = [...block.section, block.table?.rowLabel].filter(Boolean).join(' ');
      const prefix = block.text.match(SCOPE_PREFIX);
      const scopeLabels = [labels, block.table?.columnHeader, prefix?.[1]].filter(Boolean).join(' ');
      const otherEnvironment = isProduction && OTHER_ENVIRONMENT.test(scopeLabels);
      const baseRole = passageRole(block);
      const inactiveGuide = INACTIVE_LABEL.test([page?.title, scopeLabels].filter(Boolean).join(' '));
      const safeguardScope = RECOVERY.test(prefix?.[1] ?? '') || ROLLBACK.test(prefix?.[1] ?? '');
      const operational = baseRole === 'unknown' && !otherEnvironment && ['paragraph', 'list_item', 'table_cell'].includes(block.kind) &&
        !inactiveGuide && !safeguardScope && block.section.some(label => FRENCH_OPERATOR_SECTION.test(label)) &&
        FRENCH_OPERATION.test(block.text.slice(prefix?.[0].length ?? 0));
      const role = operational ? 'nominal' : baseRole;
      const endpoint = endpointPatterns.find(({ pattern }) => pattern.test(block.text));
      const literal = literalPatterns.find(pattern => pattern.test(block.text));
      const clock = clockValues(block.text).some(item => item.utc && knownClocks.has(item.value));
      const batchCheck = batchStart && role === 'control' && timedResultCheck(block.text);
      const shared = new Set(passageTerms(block.text).filter(word => changeTerms.has(word))).size;
      const labelTerms = passageTerms(labels);
      const sharedLabel = labelTerms.some(word => changeTerms.has(word));
      const preservedLabel = labelTerms.some(word => preservationTerms.has(word));
      const matchedBy = endpoint ? 'endpoint' : literal ? 'jira_wording'
        : clock ? 'utc_time' : batchCheck ? 'batch_check'
          : shared || sharedLabel ? 'shared_words' : 'page_context';
      const relevance = (endpoint ? endpoint.old ? 32 : 26 : 0) + (literal ? 18 : 0) +
        (clock ? 12 : 0) + (batchCheck ? 8 : 0) + Math.min(shared, 5) * 2 + (sharedLabel ? 4 : 0);
      candidates.push({
        block, role, position: index + 1, matchedBy, relevant: relevance > 0,
        score: relevance + ROLE_PRIORITY[role] - (otherEnvironment ? 14 : 0) - (preservedLabel ? 8 : 0),
        otherEnvironment,
        match: endpoint?.pattern ?? literal,
      });
    }
    candidates.sort((a, b) => b.score - a.score || a.position - b.position);
    const matched = candidates.filter(candidate => candidate.relevant);
    const lead = matched[0] ?? candidates[0];
    const exception = lead?.relevant && !SAFEGUARDS.has(lead.role) && candidates.find(candidate =>
      SAFEGUARDS.has(candidate.role) && !candidate.otherEnvironment &&
      (candidate.relevant || Math.abs(candidate.position - lead.position) <= 3));
    const ordered = exception ? [lead, exception, ...matched.filter(candidate => candidate !== lead && candidate !== exception)] : matched;
    const passages = (ordered.length ? ordered : lead ? [lead] : []).slice(0, MAX_PASSAGES).map(passageResult);
    const first = passages[0];
    const pageVersion = page?.version?.number;
    return {
      pageVersion: Number.isSafeInteger(pageVersion) && pageVersion > 0 ? pageVersion : null,
      quote: first?.quote ?? null,
      quoteType: first?.matchedBy === 'endpoint' ? 'literal_endpoint_mention'
        : first?.matchedBy === 'jira_wording' ? 'literal_search_mention'
          : first?.matchedBy === 'page_context' ? 'page_preview_only' : first ? 'structured_passage' : 'none',
      passages,
      serviceMatch: gaps.length === 0 && declaredServices.size === 1 &&
        pageServices.length === 1 && declaredServices.has(pageServices[0]),
      passageCoverage: { gaps, limited: ordered.length > MAX_PASSAGES },
    };
  };
}
