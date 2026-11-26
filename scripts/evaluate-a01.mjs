import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { readPublishedBlocks } from '../src/evidence/published-page.mjs';
import { runCalibration } from './calibration-lot-a.mjs';

const profiles = ['A', 'B'];
const orders = ['fixture', 'reversed', 'rotated'];
const requests = new Set(['production', 'recovery', 'history', 'batch_start', 'batch_check', 'batch_completion']);
const activeRoles = new Set(['nominal', 'control', 'schedule', 'recovery', 'rollback']);
const variants = ['merge', 'evidence', 'request', 'applicability'];

class InvalidEvaluation extends Error {}

function requireValue(condition, message) {
  if (!condition) throw new InvalidEvaluation(message);
}

function textValue(value) {
  return typeof value === 'string' && Boolean(value.trim());
}

function parseJson(bytes) {
  return JSON.parse(String(bytes).replace(/^\uFEFF/u, ''));
}

function indexed(items, key, message) {
  requireValue(Array.isArray(items) && items.length > 0, message);
  const index = new Map();
  for (const item of items) {
    requireValue(textValue(item?.[key]) && !index.has(item[key]), message);
    index.set(item[key], item);
  }
  return index;
}

function readInput(source) {
  let input;
  try {
    input = parseJson(source);
  } catch {
    throw new InvalidEvaluation('The source bundle must be valid JSON.');
  }
  const tickets = indexed(input?.tickets, 'id', 'Provide unique tickets and one request per ticket.');
  const pages = indexed(input?.pages, 'id', 'Provide distinct published pages.');
  for (const ticket of tickets.values()) {
    const request = ticket.request;
    requireValue(textValue(ticket.summary) && Array.isArray(ticket.description) && ticket.description.length > 0 &&
      ticket.description.every(textValue) && requests.has(request?.kind) &&
      (!['batch_check', 'batch_completion'].includes(request.kind) || textValue(request.text)),
    'Every ticket needs source text and a supported request.');
  }
  for (const page of pages.values()) {
    requireValue(textValue(page.title) && textValue(page.body) && Number.isSafeInteger(page.version) && page.version > 0 &&
      Array.isArray(page.readProfiles) && page.readProfiles.every(profile => profiles.includes(profile)) &&
      new Set(page.readProfiles).size === page.readProfiles.length, 'Every page needs a published version and explicit profile rights.');
  }
  requireValue(Array.isArray(input.links) && input.links.every(link => pages.has(link?.from) && pages.has(link?.to) &&
    textValue(link.label) && pages.get(link.from).body.includes(link.label)), 'Check the catalogue link declarations.');
  return { input, tickets, pages };
}

function sameSection(a, b) {
  return a.length === b.length && a.every((part, index) => part === b[index]);
}

function checkCitations(citations, pages, profile) {
  requireValue(Array.isArray(citations), 'Provide citation lists as arrays.');
  for (const citation of citations) {
    const page = pages.get(citation?.page);
    requireValue(page?.readProfiles.includes(profile) && page.version === citation.version &&
      textValue(citation.quote) && Array.isArray(citation.section) && citation.section.every(textValue),
    'A citation must reference a versioned source available to its profile.');
    const { blocks } = readPublishedBlocks(page.body, { includeContext: true });
    requireValue(blocks.some(block => block.kind !== 'heading' && !block.table?.isHeader &&
      block.text === citation.quote && sameSection(block.section, citation.section)),
    'A citation does not match an exact source passage and section.');
  }
}

function reviewedCases(labels, digest, tickets, pages) {
  requireValue(typeof labels?.sourceSha256 === 'string' && labels.sourceSha256.toLowerCase() === digest,
    'The annotations fingerprint differs from the source bundle.');
  const cases = indexed(labels.cases, 'ticket', 'Provide unique annotations for all tickets.');
  requireValue(cases.size === tickets.size && [...cases.keys()].every(ticket => tickets.has(ticket)),
    'Provide annotations for exactly the replayed tickets.');
  for (const entry of cases.values()) {
    for (const profile of profiles) {
      const expected = entry.profiles?.[profile];
      requireValue(typeof expected?.question === 'boolean', 'Each profile needs a question expectation.');
      const { target, first, credibleCandidates, exceptions = [], historical = [], privateMarkers = [] } = expected;
      requireValue(first === undefined || (typeof first === 'boolean' && (!first || target)),
        'A first-place expectation needs a target.');
      if (target) {
        checkCitations([target], pages, profile);
        requireValue(Array.isArray(credibleCandidates) && new Set(credibleCandidates).size >= 4 &&
          credibleCandidates.includes(target.page) && credibleCandidates.every(id => pages.get(id)?.readProfiles.includes(profile)),
        'A ranking expectation needs at least four credible candidates accessible to that profile, including the target.');
      }
      checkCitations(exceptions, pages, profile);
      checkCitations(historical, pages, profile);
      requireValue(Array.isArray(privateMarkers) && privateMarkers.every(textValue), 'Private markers must be nonempty strings.');
    }
  }
  return cases;
}

function sameReadSet(snapshot, ordering) {
  return ordering.length === snapshot.size && new Set(ordering.map(doc => doc.pageId)).size === snapshot.size &&
    ordering.every(doc => snapshot.get(doc.pageId) === doc.pageVersion);
}

function citationMatch(document, citation, passage = document.passage) {
  return document.page === citation.page && document.pageVersion === citation.version &&
    passage?.quote === citation.quote && sameSection(passage.section, citation.section);
}

function initialCounts() {
  return {
    comparisons: 0, readTargets: 0, unreadTargets: 0, insufficientCandidates: 0, comparableTopThree: 0, topThreeLosses: 0,
    firstChecks: { production: 0, batch_check: 0 }, firstFailures: 0, questionsExpected: 0, questionMismatches: 0,
    observedExceptions: 0, lostExceptions: 0, observedHistorical: 0, historicalPromotions: 0,
    privacyComparisons: 0, disclosureFindings: 0, readSetMismatches: 0, budgetViolations: 0,
    variants: Object.fromEntries(variants.map(variant => [variant, { topOne: 0, topThree: 0 }])),
  };
}

function scoreComparison(counts, row, expected, pages) {
  const [view] = row.applicability;
  const sourceById = new Map(row.primaryPassages.map(doc => [doc.pageId, doc]));
  const snapshot = new Map(row.readSnapshot.map(doc => [doc.pageId, doc.pageVersion]));
  const ordering = Object.fromEntries(Object.entries(row.documentOrders).map(([variant, ids]) => [variant,
    ids.map(id => sourceById.get(id) ?? { pageId: id }).map(doc => variant === 'request'
      ? { ...doc, passage: doc.requestedPassage } : doc),
  ]));
  ordering.applicability = view.documents;
  counts.comparisons++;
  if (row.queries > 4 || row.maxHitsPerQuery > 20 || row.readsAttempted > 10) counts.budgetViolations++;
  if (snapshot.size !== row.readSnapshot.length || snapshot.size !== row.readablePages ||
      variants.some(variant => !sameReadSet(snapshot, ordering[variant])) ||
      view.documents.some(doc => sourceById.get(doc.pageId)?.page !== doc.page)) counts.readSetMismatches++;
  const disallowed = variants.some(variant => ordering[variant].some(doc => {
    const page = pages.get(doc.page);
    return !page?.readProfiles.includes(row.profile) || page.version !== doc.pageVersion ||
      (doc.via && snapshot.get(doc.via.pageId) !== doc.via.pageVersion);
  }));
  const privateMarkers = expected.privateMarkers ?? [];
  const projection = privateMarkers.length ? JSON.stringify(row) : '';
  if (privateMarkers.length) counts.privacyComparisons++;
  if (disallowed || privateMarkers.some(marker => projection.includes(JSON.stringify(marker).slice(1, -1)))) {
    counts.disclosureFindings++;
  }
  if (expected.question) counts.questionsExpected++;
  if (Boolean(view.question) !== expected.question) counts.questionMismatches++;

  const wasRead = citation => row.primaryPassages.some(doc => doc.page === citation.page && doc.pageVersion === citation.version);
  for (const exception of (expected.exceptions ?? []).filter(wasRead)) {
    counts.observedExceptions++;
    if (!view.documents.some(doc => doc.exceptions.some(passage => citationMatch(doc, exception, passage)))) counts.lostExceptions++;
  }
  for (const historical of (expected.historical ?? []).filter(wasRead)) {
    counts.observedHistorical++;
    if (view.documents.some(doc => activeRoles.has(doc.condition?.role) && citationMatch(doc, historical))) counts.historicalPromotions++;
  }
  const { target } = expected;
  if (!target) return;
  if (row.primaryPassages.filter(doc => expected.credibleCandidates.includes(doc.page)).length < 4) counts.insufficientCandidates++;
  const positions = variants.map(variant => ordering[variant].findIndex(doc => citationMatch(doc, target)) + 1);
  if (expected.first) {
    if (Object.hasOwn(counts.firstChecks, view.kind)) counts.firstChecks[view.kind]++;
    if (positions.at(-1) !== 1) counts.firstFailures++;
  }
  if (!wasRead(target)) {
    counts.unreadTargets++;
    return;
  }
  counts.readTargets++;
  const topThree = rank => rank > 0 && rank <= 3;
  for (const [index, variant] of variants.entries()) {
    if (positions[index] === 1) counts.variants[variant].topOne++;
    if (topThree(positions[index])) counts.variants[variant].topThree++;
  }
  if (positions.slice(0, -1).some(topThree)) {
    counts.comparableTopThree++;
    if (!topThree(positions.at(-1))) counts.topThreeLosses++;
  }
}

export async function evaluateA01(source, loadLabels) {
  const { input, tickets, pages } = readInput(source);
  const digest = createHash('sha256').update(source).digest('hex');
  const operatorRequests = new Map(input.tickets.map(ticket => [ticket.id, [ticket.request]]));
  const legacyRequests = new Map(input.tickets.filter(ticket => ticket.request.kind === 'batch_check')
    .map(ticket => [ticket.id, ticket.request.text]));
  const rows = [];
  for (const searchOrder of orders) {
    rows.push(...await runCalibration(input, null, { compareRanking: true, searchOrder,
      catalogue: input.links.length > 0, operatorRequests, requests: legacyRequests }));
  }
  const cases = reviewedCases(await loadLabels(), digest, tickets, pages);
  const byProfile = Object.fromEntries(profiles.map(profile => [profile, initialCounts()]));
  for (const row of rows) scoreComparison(byProfile[row.profile], row, cases.get(row.ticket).profiles[row.profile], pages);
  const results = Object.values(byProfile);
  const failed = results.some(counts => counts.firstFailures || counts.questionMismatches || counts.lostExceptions ||
    counts.historicalPromotions || counts.disclosureFindings || counts.readSetMismatches || counts.budgetViolations || counts.topThreeLosses);
  const incomplete = results.some(counts => counts.insufficientCandidates || counts.unreadTargets ||
    !counts.comparableTopThree || !counts.firstChecks.production || !counts.firstChecks.batch_check) ||
    !results.some(counts => counts.questionsExpected) || !results.some(counts => counts.observedExceptions) ||
    !results.some(counts => counts.observedHistorical) || !results.some(counts => counts.privacyComparisons);
  return { result: failed ? 'failed' : incomplete ? 'incomplete' : 'passed', sourceSha256: digest, byProfile };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const [sourcePath, labelPath, ...extra] = process.argv.slice(2);
    requireValue(sourcePath && labelPath && extra.length === 0, 'Usage: node scripts/evaluate-a01.mjs <sources.json> <annotations.json>');
    requireValue(realpathSync(sourcePath) !== realpathSync(labelPath), 'Provide separate source and annotation files.');
    const report = await evaluateA01(readFileSync(sourcePath), () => parseJson(readFileSync(labelPath)));
    console.log(JSON.stringify(report, null, 2));
    process.exitCode = report.result === 'passed' ? 0 : 1;
  } catch (error) {
    process.stderr.write((error instanceof InvalidEvaluation ? error.message : 'Unable to read or evaluate the A01 input files.') + '\n');
    process.exitCode = 2;
  }
}
