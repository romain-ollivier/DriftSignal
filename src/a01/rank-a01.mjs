import { profileJiraChange } from '../discovery/change-profiler.mjs';
import {
  citedBatchCondition, clockValues, hasDeclaredBatchStart, matchesBatchCheckRequest,
} from '../evidence/batch-completion.mjs';
import { literalPattern, passageRole } from '../evidence/investigation-passages.mjs';
import { readPublishedBlocks } from '../evidence/published-page.mjs';
import { jiraDescriptionForEvidence } from '../investigation/adf-source-guards.mjs';
import {
  batchRoundDeclarations, checkBeforeAction, citedCheckBeforeAction, citedCheckStatement, citedFinalMilestone, citedRoundMilestone,
  conflictsWithBatchRound, expectedBatchRound, matchesRoundScope, nominalCheckScope, passiveCheckMatches, passiveCheckTask,
  preliminaryCheckCondition, supportedFollowUpRecord,
} from './a01-batch-control.mjs';
import { publishedExceptionScope, scopedExceptionRole } from './a01-exceptions.mjs';

const HISTORICAL = /\b(?:archive of old|past operations windows|before the cutover|(?:evidence|recorded|quoted)\b[^.!?]{0,140}\b(?:19|20)\d{2}\s+(?:incident|outage)|(?:preuve|citation)\b[^.!?]{0,140}\bincident de (?:19|20)\d{2})\b/iu;
const ARCHIVE_HEADING = /^archive(?:$|\s+(?:du\b|des\b|de\b|d[’']|of\b))/iu;
const RETIRED_INSTRUCTION = /\b(?:(?:consigne|instruction|procédure|directive)s?\s+(?:(?:a|ont) été\s+|(?:est|sont)(?: désormais)?\s+)?(?:retir[ée]e?s?|abrog[ée]e?s?|révoqu[ée]e?s?|annul[ée]e?s?)|(?:withdrawn|retired) (?:instruction|procedure)s?|(?:instruction|procedure)s? (?:has been |was |is )?(?:withdrawn|retired))(?=$|[^\p{L}])/iu;
const ROUTE_ACTION = /^(?:(?:for|in|pour|en)\b[^,.]{1,100},\s*)?(?:send|post|call|use|route|forward|submit|open|envoyer|utiliser|appeler|acheminer|ouvrir)\b/iu;
const DECLARATIVE_SEND = /\b(?:(?:are|is|must be) (?:sent|routed|submitted|addressed) (?:to|via)|(?:sont|est|doit être|doivent être) (?:envoy[ée]e?s?|achemin[ée]e?s?|adress[ée]e?s?|transmis(?:e?s?)?) (?:à|au|aux|vers|sur|par))\s/iu;
const MANIFEST_REQUIREMENT = /(?:^(?:attach|joindre)\s+(?:(?:the|le|un)\s+)?(?:manifest|bordereau)\b|\b(?:manifest|bordereau)\b[^.!?]*\b(?:accompagne(?:nt)?|accompanies|must be attached|doit être joint)\b)/iu;
const ROUTE_HANDOFF = /\b(?:are|is) handed (?:over )?to\s+\/|\b(?:est|sont) remis(?:e?s?) à\s+\/|^(?:attach|attacher)\s+[^.!?]{1,120}\s+(?:at|à)\s+\//iu;
const WORKSTATION = /^(?:au (?:pupitre|poste|guichet)|at the (?:console|station|desk))\b[^,.:;!?]{0,65}[,:]\s*(.+)$/iu;
const VALIDATE_ON_ROUTE = /^(?:valider|validate)\s+[^.!?]{1,120}\s+(?:sur|via|on|à)\s+\//iu;
const START = /\b(?:(?:starts?|begins?|d[ée]marre|commence)\s+(?:at|à)|(?:start time|d[ée]marrage)\s*:)\s*$/iu;
const OWNERSHIP = /\b(?:owns|is responsible for|est responsable de)\b/iu;
const ENVIRONMENT = /\b(?:pre[- ]?prod(?:uction)?|staging|recette|sandbox|development|dev|qa|test environment|production|prod)\b/giu;
const RECOVERY = /\b(?:rollback|reversal drill|recovery|reprise|retour arri[eè]re)\b/iu;
const NOT_ACTIVE = /\b(?:do not|does not|must not|never|no longer|ne plus|example only|planned|proposed)\b|\b(?:ne\s|n['’])[^.!?]{0,80}\b(?:pas|jamais)\b/iu;
const EXAMPLE_SCOPE = /\b(?:training|formation|simulation|simulator|simulateur|example|exemple)\b/iu;
const EXERCISE_SCOPE = /\b(?:essais?|exercices?|exercises?|rehearsals?|répétitions?|dry run)\b|[-‐‑]école/iu;
const EXERCISE_INSTRUCTION = /^(?:pour|pendant|lors de|for|during)\s+[^,.!?]{0,70}\b(?:essais?|exercices?|exercise|rehearsal|dry run)\b|\b(?:d[’']essai|d[’']exercice|for testing only|pendant l[’']exercice|during the exercise)\b/iu;
const SCOPED_BYPASS = /^(?:during|pendant)\s+[^.!?]+?\b(?:may|peut)\s+(?!not\b)[^.!?]+?\b(?:without|sans)\s+\S/iu;
const REDIFFUSION = /\b(?:rediffusion|replay)\b/iu;
const SCOPED_PREFIX = /^(?:for|during|in|when|pour|pendant|en|lors de)\b/iu;
const PENDING_PRODUCTION_DECISION = /\b(?:approver|signatory|decision[- ]maker|signataire|pilote)\s+(?:still needs to be|has yet to be|doit encore être)\s+(?:confirmed|identified|recorded|confirm[ée]e?|identifi[ée]e?|inscrit(?:e)?)\b/iu;
const RESERVED_PRODUCTION_SCOPE = /\b(?:exception|waiver|dérogation|dispense)\b[^.!?]*\b(?:reserved\s+(?:for|on)|réservé(?:e|es|s)?\s+(?:à|au|aux|sur))\s+\S/iu;
const DELIVERY_WAVE = /\b(?:vague (?:nominale|de livraison)|(?:nominal|delivery) wave)\b/iu;
const EXPECTED_AGENCIES = /\b(?:agences? attendue?s?|expected (?:agencies|branches|depots))\b/iu;
const CUSTOMER_WITHDRAWALS = /\b(?:retraits? (?:de )?clients?|customer withdrawals?)\b/iu;
const EXERCISE_WITHDRAWALS = /\b(?:retraits? (?:d[’'](?:essai|exercice)|fictifs?|de simulation)|(?:test|exercise) withdrawals?)\b/iu;
const EXCEPTIONS = new Set(['recovery', 'rollback']);
const ENDPOINT_ROLES = new Map([
  ['production', ['nominal']], ['recovery', ['recovery', 'rollback']], ['history', ['historical']],
]);

function declarations(profile, family) {
  return [...new Set(profile.signals.filter(signal => signal.family === family).map(signal => signal.normalizedValue))];
}

function environmentOf(value) {
  if (/^prod(?:uction)?$/iu.test(value)) return 'production';
  if (/^(?:qa|test environment)$/iu.test(value)) return 'test';
  if (/^(?:dev|development|sandbox)$/iu.test(value)) return 'development';
  return 'staging';
}

function historicalPrelude(block, previous, calibration) {
  if (!previous || previous.text.length > 260 || previous.section.join('\n') !== block.section.join('\n') ||
      (block.kind !== 'note' && !previous.text.endsWith(':'))) return null;
  return HISTORICAL.test(previous.text) || calibration && RETIRED_INSTRUCTION.test(previous.text) ? previous.text : null;
}

function retirementPostscript(block, following) {
  if (block.kind !== 'paragraph' || following?.kind !== 'paragraph' || following.text.length > 260 ||
      block.section.join('\n') !== following.section.join('\n')) return null;
  return /^(?:cette (?:consigne|instruction|procédure)|this (?:instruction|procedure))\s+/iu.test(following.text) &&
    RETIRED_INSTRUCTION.test(following.text) ? following.text : null;
}

function operationalScope({ section, table }) {
  return [...section, table?.columnHeader, table?.rowLabel].filter(Boolean).join(' ');
}

function rediffusionScope(block) {
  return REDIFFUSION.test(operationalScope(block)) || SCOPED_PREFIX.test(block.quote) && REDIFFUSION.test(block.quote);
}

function routeInstruction(quote, calibration) {
  if (DECLARATIVE_SEND.test(quote) || ROUTE_ACTION.test(quote) || MANIFEST_REQUIREMENT.test(quote)) return true;
  if (!calibration) return false;
  if (ROUTE_HANDOFF.test(quote)) return true;
  const instruction = quote.match(WORKSTATION)?.[1];
  return Boolean(instruction && (ROUTE_ACTION.test(instruction) || VALIDATE_ON_ROUTE.test(instruction)));
}

function roleFor(block, contextQuote, calibration) {
  const base = passageRole(block);
  const scope = operationalScope(block);
  if (base === 'historical' || HISTORICAL.test(block.text) || contextQuote ||
      calibration && ([...block.section, block.table?.columnHeader, block.table?.rowLabel].some(label => label && ARCHIVE_HEADING.test(label)) ||
        RETIRED_INSTRUCTION.test(scope) || RETIRED_INSTRUCTION.test(block.text))) return 'historical';
  if (EXCEPTIONS.has(base)) return base;
  if (block.kind === 'note' || NOT_ACTIVE.test(block.text)) return 'unknown';
  if (EXAMPLE_SCOPE.test(scope + ' ' + block.text)) return 'unknown';
  if (rediffusionScope({ ...block, quote: block.text })) return 'recovery';
  if (calibration && (EXERCISE_SCOPE.test(scope) || EXERCISE_INSTRUCTION.test(block.text))) return 'unknown';
  if (clockValues(block.text).some(clock => clock.utc && START.test(block.text.slice(0, clock.offset)))) return 'schedule';
  if (routeInstruction(block.text, calibration && nominalCheckScope(`${scope} ${block.text}`))) return 'nominal';
  if (nominalCheckScope(scope) && (passiveCheckTask(block.text) || calibration && checkBeforeAction(block.text))) return 'control';
  return OWNERSHIP.test(block.text) ? 'ownership' : base;
}

function readBlocks(document, { calibration, routes }) {
  const { page } = document;
  const { blocks } = readPublishedBlocks(page.body.storage.value, { includeContext: true });
  const metadata = profileJiraChange({ fields: { description: blocks
    .filter(block => block.kind === 'paragraph' || block.kind === 'text').map(block => block.text).join('\n') } });
  const services = declarations(metadata, 'service_identity');
  const pageEnvironments = declarations(metadata, 'environment');
  const exceptionScopes = new Map();
  return {
    services,
    exceptionScopes,
    declaredRounds: calibration ? batchRoundDeclarations(blocks.filter(block => block.kind === 'paragraph' &&
      block.section.length === 0).map(block => block.text).join('\n')) : [],
    passages: blocks.flatMap((block, index) => {
      if (block.kind === 'heading' || block.table?.isHeader ||
          block.text.length > 260 || /^(?:service(?: id)?|env(?:ironment)?)\s*:/iu.test(block.text)) return [];
      const { text: quote, section, table, path } = block;
      const previous = blocks[index - 1];
      const contextQuote = historicalPrelude(block, previous, calibration) ??
        (calibration ? retirementPostscript(block, blocks[index + 1]) : null);
      const scope = [quote, ...section, table?.columnHeader, table?.rowLabel].filter(Boolean).join(' ');
      const scopedEnvironments = [...scope.matchAll(ENVIRONMENT)].map(match => environmentOf(match[0]));
      const role = roleFor(block, contextQuote, calibration);
      const passage = { quote, section, table, path, role, ...(contextQuote ? { contextQuote } : {}),
        environments: [...new Set([...pageEnvironments, ...scopedEnvironments])] };
      if (role !== 'historical') {
        const exceptionScope = publishedExceptionScope(block, operationalScope(block), calibration, !NOT_ACTIVE.test(quote), routes);
        if (exceptionScope) exceptionScopes.set(passage, exceptionScope);
      }
      return [passage];
    }),
  };
}

function jiraEvidence(issue, profile) {
  const description = jiraDescriptionForEvidence(issue);
  const lines = description.split(/\r?\n/u).map(line => line.trim()).filter(Boolean);
  const services = declarations(profile, 'service_identity');
  const environment = profile.context.environment === 'unknown' ? null : profile.context.environment;
  const routes = profile.signals.filter(signal => signal.family === 'endpoint' && !signal.generic &&
    signal.source.field === 'description' && lines.includes(signal.source.quote) &&
    signal.source.quote.includes(signal.normalizedValue))
    .map(signal => ({ declaration: signal.source.quote, pattern: literalPattern(signal.normalizedValue, true) }));
  const scope = profile.signals.filter(signal => ['service_identity', 'environment', 'deployment_state'].includes(signal.family) &&
    lines.includes(signal.source.quote)).map(signal => signal.source.quote);
  return {
    description, lines, routes, scope, environment,
    service: services.length === 1 ? services[0] : null,
    start: lines.find(hasDeclaredBatchStart) ?? null,
  };
}

function sameServiceAs({ services, via }, service) {
  return service && (services.length === 1 && services[0] === service ||
    services.length === 0 && via?.service === service);
}

function applicable(passage, { services, page, declaredRounds }, sameService, source, request) {
  const { kind, text } = request;
  const { quote, role, environments } = passage;
  if (services.length && !sameService) return null;
  const environment = environments.length === 1 ? environments[0] : null;
  if (kind !== 'history' && (environments.length > 1 || source.environment && environment &&
      source.environment !== environment)) return null;
  const endpointRoles = ENDPOINT_ROLES.get(kind);
  if (endpointRoles) {
    if (!endpointRoles.includes(role) || kind !== 'history' && (!sameService || !routeInstruction(quote, source.calibration))) return null;
    const route = source.routes.find(candidate => candidate.pattern.test(quote));
    if (!route) return null;
    const statement = source.lines.find(line => line === quote) ?? source.lines.find(line => route.pattern.test(line) &&
      (kind === 'recovery' ? RECOVERY.test(line) : /\b(?:cutover|retired|closed|production)\b/iu.test(line)));
    return { priority: environment && environment === source.environment ? 2 : 1,
      jiraQuote: statement ?? route.declaration, environment };
  }
  if (kind === 'batch_start' && source.start && role === 'schedule' &&
      (sameService || source.service && literalPattern(source.service).test(quote))) {
    return { priority: 1, jiraQuote: source.start, environment };
  }
  if (!sameService || typeof text !== 'string' || role !== 'control') return null;
  let jiraQuote = null;
  if (kind === 'batch_completion' && !preliminaryCheckCondition(quote)) {
    jiraQuote = citedBatchCondition(source.description, passage, text, { requireAgreement: true });
    if (!jiraQuote && source.calibration) jiraQuote = citedFinalMilestone(source.lines, passage, text);
  }
  if (kind === 'batch_check') {
    if (source.calibration && !matchesRoundScope(passage, { title: page.title,
      expectedRound: source.batchRound, declaredRounds })) return null;
    if (matchesBatchCheckRequest(passage, text)) {
      jiraQuote = source.start ?? citedBatchCondition(source.description, passage, text);
      if (!jiraQuote && source.calibration) jiraQuote = citedRoundMilestone(source.lines, passage, text);
    }
    if (!jiraQuote && passiveCheckMatches(quote, text)) jiraQuote = citedCheckStatement(source.lines, text);
    if (!jiraQuote && source.calibration) jiraQuote = citedCheckBeforeAction(source.lines, passage, text);
    if (source.calibration && conflictsWithBatchRound(source.batchRound, [jiraQuote])) return null;
  }
  return jiraQuote ? { priority: 1, jiraQuote, environment } : null;
}

function compatibleEnvironment({ environments }, environment) {
  return environments.length === 0 || environments.length === 1 && environments[0] === environment;
}

function evaluateDocument(document, source, request) {
  const { pageId, page, lead, via, passages, exceptionScopes } = document;
  const sameService = sameServiceAs(document, source.service);
  const scopedExceptions = new Map();
  if (sameService) {
    for (const [item, scope] of exceptionScopes) {
      const role = scopedExceptionRole(scope, item, source, request.kind);
      if (role && (scope !== 'paper_fallback' || compatibleEnvironment(item, source.environment))) {
        scopedExceptions.set(item, { ...item, role });
      }
    }
  }
  const candidates = passages.flatMap(passage => {
    if (scopedExceptions.has(passage)) return [];
    const match = applicable(passage, document, sameService, source, request);
    return match?.jiraQuote ? [{ passage, match }] : [];
  }).sort((a, b) => b.match.priority - a.match.priority);
  const selected = candidates[0];
  const fallback = passages.find(passage => passage.path === lead?.path && !scopedExceptions.has(passage)) ??
    passages.find(passage => !scopedExceptions.has(passage)) ?? null;
  const passage = selected?.passage ?? fallback;
  const batch = request.kind.startsWith('batch_');
  const exceptions = passages.flatMap(item => {
    const scoped = scopedExceptions.get(item);
    if (scoped) return [scoped];
    const compatible = sameService && compatibleEnvironment(item, source.environment);
    if (source.calibration && request.kind === 'batch_check' && selected && compatible && item.role !== 'historical' &&
        !EXERCISE_SCOPE.test(operationalScope(item)) &&
        supportedFollowUpRecord(source, item, selected.passage, document)) return [{ ...item, role: 'control' }];
    if (batch && item.role === 'recovery' && rediffusionScope(item)) return compatible ? [item] : [];
    if (compatible && request.kind === 'recovery' && item.role === 'unknown' &&
        !NOT_ACTIVE.test(item.quote) && SCOPED_BYPASS.test(item.quote)) {
      return [{ ...item, role: 'recovery' }];
    }
    return selected && EXCEPTIONS.has(item.role) &&
      (batch || source.routes.some(route => route.pattern.test(item.quote))) ? [item] : [];
  });
  return {
    pageId, pageVersion: page.version.number, passage,
    priority: selected?.match.priority ?? 0,
    jiraQuotes: selected ? [...new Set([...source.scope, selected.match.jiraQuote])] : [],
    condition: selected ? { role: passage.role, service: source.service,
      environment: selected.match.environment ?? (request.kind === 'history' ? null : source.environment) } : null,
    exceptions,
    ...(via && (selected || exceptions.length) ? { via } : {}),
    candidates,
  };
}

function rankForRequest(source, request, documents) {
  const ranked = documents.map(doc => evaluateDocument(doc, source, request)).sort((a, b) => b.priority - a.priority);
  const priority = ranked[0]?.priority ?? 0;
  const plausible = ranked.flatMap(doc => doc.candidates.filter(entry => entry.match.priority === priority));
  const distinctInstructions = new Set(plausible.map(({ passage, match }) => `${match.environment ?? ''}\n${passage.quote}`));
  let question = null;
  if (source.calibration && request.kind === 'batch_check' && !priority && source.batchRound) {
    question = `Which published control or evidence applies to the expected round ${source.batchRound}?`;
  }
  if (request.kind === 'batch_completion' && !priority) {
    question = source.calibration
      ? 'Which log or register records the final completion milestone, what is the exact identifier of the nominal batch execution, and what evidence confirms that every expected deliverable belongs to that execution?'
      : 'Which log or register records the final completion milestone, and what evidence there confirms that it covers every expected deliverable from the same nominal batch execution?';
    if (source.calibration && DELIVERY_WAVE.test(source.description) && EXPECTED_AGENCIES.test(source.description)) {
      question = 'Which authoritative entry in the delivery register proves receipt of each expected deliverable for every expected agency, and what exact nominal wave identifier does that entry record?';
    }
  }
  if (request.kind === 'production' && distinctInstructions.size > 1) {
    question = source.environment ? `Which published instruction applies to this Jira change in ${source.environment}?`
      : 'Which environment and published instruction apply to this Jira change?';
  }
  if (request.kind === 'production' && !priority) {
    const authority = source.environment === 'production' && source.lines.some(line =>
      PENDING_PRODUCTION_DECISION.test(line) || source.calibration && RESERVED_PRODUCTION_SCOPE.test(line));
    question = authority
      ? 'Who may perform this step, and for which scope in production? Please provide the applicable excerpt and its published version.'
      : 'What is the applicable authorized excerpt for this step, and what is its published version?';
    if (source.calibration && CUSTOMER_WITHDRAWALS.test(source.description) && EXERCISE_WITHDRAWALS.test(source.description)) {
      question = 'Please provide the authorized excerpt and its published version covering both customer withdrawals and exercise withdrawals, including the rules for each.';
    }
  }
  return { kind: request.kind, question, documents: ranked.map(({ candidates, ...document }) => document) };
}

// Post-read comparison. The caller supplies the already verified snapshot in the previous variant's order.
export function rankA01({ issue, profile, requests, documents, calibration = false }) {
  if (!requests.length) return [];
  const source = { ...jiraEvidence(issue, profile), calibration };
  if (calibration) source.batchRound = expectedBatchRound(source.description);
  const prepared = documents.map(document => ({ ...document, ...readBlocks(document, source) }));
  return requests.map(request => rankForRequest(source, request, prepared));
}
