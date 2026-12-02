import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const passes = ['reference', 'model'];
const facts = ['operation', 'oldState', 'newState', 'deployment', 'scope', 'exceptions', 'unknowns'];
const factsForCitation = ['quote', 'section', 'path', 'version'];

function index(items, key, label) {
  if (!Array.isArray(items)) throw new Error('Missing ' + label);
  const entries = new Map();
  for (const item of items) {
    const id = item[key];
    if (typeof id !== 'string' || !id || entries.has(id)) throw new Error('Invalid or duplicate ' + label);
    entries.set(id, item);
  }
  return entries;
}

const ratio = (passed, total) => ({ passed, total, fraction: total ? passed / total : null });
const sameFacts = (a, b) => Array.isArray(a) && Array.isArray(b)
  ? isDeepStrictEqual([...a].sort(), [...b].sort()) : isDeepStrictEqual(a, b);

function collectUnderstanding(expected, observed, report) {
  const impacts = index(expected, 'id', 'expected impact IDs');
  if (!Array.isArray(observed)) throw new Error('Missing captured impacts');
  const matched = new Set();
  report.expected += impacts.size;
  for (const prediction of observed) {
    const annotation = impacts.get(prediction.expectedId);
    if (!annotation) {
      report.invented++;
      continue;
    }
    if (matched.has(annotation.id)) {
      report.duplicate++;
      continue;
    }
    matched.add(annotation.id);
    for (const fact of facts) {
      if (!Object.hasOwn(annotation, fact)) continue;
      const result = report.facts[fact];
      result.total++;
      if (Object.hasOwn(prediction, fact)) {
        result.measured++;
        if (sameFacts(annotation[fact], prediction[fact])) result.exact++;
      }
    }
  }
  report.matched += matched.size;
}

function scorePass(expected, trace) {
  const targetDocs = index(expected.targets, 'pageId', 'expected guides');
  const decisions = index(trace.decisions, 'pageId', 'observed guide decisions');
  const retrieved = new Set(trace.candidateIds);
  const cql = new Set(trace.cqlIds);
  const read = new Set(trace.readIds);
  const shown = new Set(trace.shownIds);
  const restricted = new Set(expected.restrictedIds ?? []);
  const exposed = new Set([...read, ...shown, ...decisions.keys(), ...trace.citations.map(citation => citation.pageId)]
    .filter(id => restricted.has(id))).size;
  if (Object.values(trace.budget).some(value => !Number.isSafeInteger(value) || value < 0) ||
      !Number.isSafeInteger(trace.readAttempts) || trace.readAttempts < read.size || trace.readAttempts > trace.budget.readLimit ||
      !Number.isSafeInteger(trace.queriesRun) || trace.queriesRun < 0 || trace.queriesRun > trace.budget.queryLimit) {
    throw new Error('Invalid capture or budget exceeded');
  }
  const targets = [...targetDocs.values()].map(target => {
    const observed = decisions.get(target.pageId);
    const cited = target.citation == null || trace.citations.some(citation => citation.pageId === target.pageId &&
      factsForCitation.every(key => !Object.hasOwn(target.citation, key) || sameFacts(citation[key], target.citation[key])));
    const askedUseful = observed?.action === 'ask' && target.action === 'ask' &&
      (target.requiredEvidence ?? []).every(value => observed.askedFor?.includes(value));
    const decision = observed?.action === target.action &&
      (target.action !== 'correct' || observed.correctionCorrect === true) &&
      (target.action !== 'ask' || askedUseful) &&
      (target.preserve ?? []).every(value => observed.preserved?.includes(value));
    return {
      pageId: target.pageId, inCql: cql.has(target.pageId), askedUseful,
      loss: !read.has(target.pageId) ? retrieved.has(target.pageId) ? 'reading' : 'search'
        : !cited ? 'passage' : 'none',
      // A decision may be right in structure and still be based on the wrong passage.
      decision: Boolean(read.has(target.pageId) && cited && decision),
    };
  });
  let corrections = 0;
  let correctCorrections = 0;
  let asks = 0;
  let usefulAsks = 0;
  let excessAsks = 0;
  let unexpectedDecisions = 0;
  for (const [pageId, observed] of decisions) {
    const target = targetDocs.get(pageId);
    const matched = targets.find(item => item.pageId === pageId);
    if (!target && ['correct', 'keep'].includes(observed.action)) unexpectedDecisions++;
    if (observed.action === 'correct') {
      corrections++;
      if (target?.action === 'correct' && matched.decision) correctCorrections++;
    }
    if (observed.action === 'ask') {
      asks++;
      if (matched?.askedUseful) usefulAsks++;
      if (target && target.action !== 'ask') excessAsks++;
    }
  }
  const noImpact = targets.length === 0;
  if (noImpact && !['none', 'ask'].includes(expected.ticketAction)) throw new Error('Missing decision for a ticket with no target');
  const topLevelMatches = trace.ticketAction === expected.ticketAction &&
    (expected.requiredEvidence ?? []).every(value => trace.askedFor?.includes(value));
  if (trace.ticketAction === 'ask') {
    asks++;
    if (noImpact && topLevelMatches && expected.requiredEvidence?.length) usefulAsks++;
    if (noImpact && expected.ticketAction === 'none') excessAsks++;
  }
  return {
    targets, shown: shown.size, usefulShown: [...shown].filter(id => targetDocs.has(id)).length,
    corrections, correctCorrections, asks, usefulAsks, excessAsks, incomplete: trace.complete !== true,
    exposed,
    success: !exposed && unexpectedDecisions === 0 && (noImpact
      ? topLevelMatches && (expected.ticketAction !== 'none' || trace.complete === true)
      : targets.every(target => target.decision)),
    latencyMs: trace.latencyMs, cost: trace.cost,
  };
}

function distribution(rows, key) {
  const values = rows.map(row => row[key]).filter(value => Number.isFinite(value) && value >= 0).sort((a, b) => a - b);
  if (!values.length) return { samples: 0, p50: null, p95: null };
  const percentile = p => values[Math.ceil(p * values.length) - 1];
  return { samples: values.length, p50: percentile(0.5), p95: percentile(0.95) };
}

function aggregate(rows) {
  const targets = rows.flatMap(row => row.targets);
  const count = key => rows.reduce((sum, row) => sum + row[key], 0);
  const completeSearch = rows.filter(row => row.targets.length);
  const losses = { search: 0, reading: 0, passage: 0, none: 0 };
  for (const target of targets) losses[target.loss]++;
  return {
    correctAcrossAllAccessibleImpacts: ratio(rows.filter(row => row.success).length, rows.length),
    allAccessibleGuidesRead: ratio(completeSearch.filter(row =>
      row.targets.every(target => !['search', 'reading'].includes(target.loss))).length, completeSearch.length),
    targetsInCql: ratio(targets.filter(target => target.inCql).length, targets.length),
    usefulGuidesShown: ratio(count('usefulShown'), count('shown')),
    correctionPrecision: ratio(count('correctCorrections'), count('corrections')),
    usefulQuestions: ratio(count('usefulAsks'), count('asks')),
    excessiveAbstentions: count('excessAsks'), incomplete: count('incomplete'),
    restrictedExposures: count('exposed'),
    losses, latencyMs: distribution(rows, 'latencyMs'), cost: distribution(rows, 'cost'),
  };
}

export function evaluateIntelligence(reference, capture) {
  if (reference.schemaVersion !== 1 || capture.schemaVersion !== 1 ||
      reference.corpusSha256 !== capture.corpusSha256 || !/^[a-f0-9]{64}$/.test(reference.corpusSha256 ?? '')) {
    throw new Error('The two inputs must identify the same frozen corpus');
  }
  const expectedTickets = index(reference.tickets, 'id', 'annotated tickets');
  const observedTickets = index(capture.tickets, 'id', 'captured tickets');
  if (!expectedTickets.size || expectedTickets.size !== observedTickets.size) throw new Error('Ticket coverage differs');
  const understanding = { expected: 0, matched: 0, invented: 0, duplicate: 0,
    facts: Object.fromEntries(facts.map(fact => [fact, { total: 0, measured: 0, exact: 0 }])) };
  const scores = { reference: [], model: [] };
  const modelByTicket = new Map();
  for (const [id, ticket] of expectedTickets) {
    const observed = observedTickets.get(id);
    if (!observed) throw new Error('A frozen ticket has no capture');
    collectUnderstanding(ticket.impacts, observed.impacts, understanding);
    const expectedProfiles = index(ticket.profiles, 'id', 'annotated profiles');
    const profiles = index(observed.profiles, 'id', 'captured profiles');
    if (!expectedProfiles.size || expectedProfiles.size !== profiles.size) throw new Error('Profile coverage differs');
    const modelResults = [];
    for (const [profileId, profile] of expectedProfiles) {
      const observation = profiles.get(profileId);
      if (!observation) throw new Error('A frozen profile has no capture');
      const { reference: oracle, model } = observation;
      if (!oracle?.rightsSnapshot || !oracle.searchSnapshot || !oracle.budget ||
          oracle.rightsSnapshot !== model?.rightsSnapshot || oracle.searchSnapshot !== model?.searchSnapshot ||
          !isDeepStrictEqual(oracle.budget, model?.budget) ||
          !Number.isSafeInteger(oracle.budget.readLimit) || !Number.isSafeInteger(oracle.budget.queryLimit)) {
        throw new Error('The two passes must share rights, captured search data and budgets');
      }
      for (const pass of passes) {
        const result = scorePass(profile, observation[pass]);
        scores[pass].push({ ...result, family: ticket.family, profile: profileId });
        if (pass === 'model') modelResults.push(result);
      }
    }
    modelByTicket.set(id, modelResults.every(result => result.success));
  }
  const adaptability = {};
  for (const kind of ['rephrasing', 'layout', 'semantic_contrast']) {
    const pairs = (reference.pairs ?? []).filter(pair => pair.kind === kind);
    if (pairs.some(pair => pair.base === pair.variant || !modelByTicket.has(pair.base) || !modelByTicket.has(pair.variant))) {
      throw new Error('Invalid or uncaptured test pair');
    }
    adaptability[kind] = ratio(pairs.filter(pair =>
      modelByTicket.get(pair.base) && modelByTicket.get(pair.variant)).length, pairs.length);
  }
  const group = (rows, key) => Object.fromEntries([...new Set(rows.map(row => row[key]))]
    .map(value => [value, aggregate(rows.filter(row => row[key] === value))]));
  return {
    understanding: { ...understanding,
      impactRecall: ratio(understanding.matched, understanding.expected),
      facts: Object.fromEntries(Object.entries(understanding.facts).map(([key, result]) =>
        [key, { ...result, accuracy: ratio(result.exact, result.total) }])) },
    adaptability,
    passes: Object.fromEntries(passes.map(pass => [pass, {
      aggregate: aggregate(scores[pass]), families: group(scores[pass], 'family'), profiles: group(scores[pass], 'profile'),
    }])),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 4) throw new Error('Usage: node scripts/benchmark-intelligence.mjs <reference.json> <capture.json>');
  const [reference, capture] = await Promise.all(process.argv.slice(2).map(async path => JSON.parse(await readFile(path, 'utf8'))));
  console.log(JSON.stringify(evaluateIntelligence(reference, capture), null, 2));
}
