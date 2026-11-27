import { profileJiraChange } from '../discovery/change-profiler.mjs';
import {
  citedBatchCondition, clockValues, hasDeclaredBatchStart, matchesBatchCheckRequest,
} from '../evidence/batch-completion.mjs';
import { literalPattern, passageRole } from '../evidence/investigation-passages.mjs';
import { readPublishedBlocks } from '../evidence/published-page.mjs';
import { jiraDescriptionForEvidence } from '../investigation/adf-source-guards.mjs';
import {
  checkBeforeAction, citedCheckBeforeAction, citedCheckStatement, citedFinalMilestone, nominalCheckScope,
  passiveCheckMatches, passiveCheckTask, preliminaryCheckCondition,
} from './a01-batch-control.mjs';
import { publishedExceptionScope, scopedExceptionRole } from './a01-exceptions.mjs';

const HISTORICAL = /\b(?:archive of old|past operations windows|before the cutover|(?:evidence|recorded|quoted)\b[^.!?]{0,140}\b(?:19|20)\d{2}\s+(?:incident|outage)|(?:preuve|citation)\b[^.!?]{0,140}\bincident de (?:19|20)\d{2})\b/iu;
const ROUTE_ACTION = /^(?:(?:for|in|pour|en)\b[^,.]{1,100},\s*)?(?:send|post|call|use|route|forward|submit|open|envoyer|utiliser|appeler|acheminer|ouvrir)\b/iu;
const DECLARATIVE_SEND = /\b(?:(?:are|is|must be) (?:sent|routed|submitted|addressed) (?:to|via)|(?:sont|est|doit être|doivent être) (?:envoy[ée]e?s?|achemin[ée]e?s?|adress[ée]e?s?|transmis(?:e?s?)?) (?:à|au|aux|vers|sur|par))\s/iu;
const MANIFEST_REQUIREMENT = /(?:^(?:attach|joindre)\s+(?:(?:the|le|un)\s+)?(?:manifest|bordereau)\b|\b(?:manifest|bordereau)\b[^.!?]*\b(?:accompagne(?:nt)?|accompanies|must be attached|doit être joint)\b)/iu;
const ROUTE_HANDOFF = /\b(?:are|is) handed (?:over )?to\s+\/|\b(?:est|sont) remis(?:e?s?) à\s+\/|^(?:attach|attacher)\s+[^.!?]{1,120}\s+(?:at|à)\s+\//iu;
const START = /\b(?:(?:starts?|begins?|d[ée]marre|commence)\s+(?:at|à)|(?:start time|d[ée]marrage)\s*:)\s*$/iu;
const OWNERSHIP = /\b(?:owns|is responsible for|est responsable de)\b/iu;
const ENVIRONMENT = /\b(?:pre[- ]?prod(?:uction)?|staging|recette|sandbox|development|dev|qa|test environment|production|prod)\b/giu;
const RECOVERY = /\b(?:rollback|reversal drill|recovery|reprise|retour arri[eè]re)\b/iu;
const NOT_ACTIVE = /\b(?:do not|does not|must not|never|no longer|ne plus|example only|planned|proposed)\b|\b(?:ne\s|n['’])[^.!?]{0,80}\b(?:pas|jamais)\b/iu;
const EXAMPLE_SCOPE = /\b(?:training|formation|simulation|simulator|simulateur|example|exemple)\b/iu;
const SCOPED_BYPASS = /^(?:during|pendant)\s+[^.!?]+?\b(?:may|peut)\s+(?!not\b)[^.!?]+?\b(?:without|sans)\s+\S/iu;
const REDIFFUSION = /\b(?:rediffusion|replay)\b/iu;
const SCOPED_PREFIX = /^(?:for|during|in|when|pour|pendant|en|lors de)\b/iu;
const PENDING_PRODUCTION_DECISION = /\b(?:approver|signatory|decision[- ]maker|signataire|pilote)\s+(?:still needs to be|has yet to be|doit encore être)\s+(?:confirmed|identified|recorded|confirm[ée]e?|identifi[ée]e?|inscrit(?:e)?)\b/iu;
const RESERVED_PRODUCTION_SCOPE = /\b(?:exception|waiver|dérogation|dispense)\b[^.!?]*\b(?:reserved\s+(?:for|on)|réservé(?:e|es|s)?\s+(?:à|au|aux|sur))\s+\S/iu;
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

function historicalPrelude(block, previous) {
  if (!previous || previous.text.length > 260 || previous.section.join('\n') !== block.section.join('\n') ||
      (block.kind !== 'note' && !previous.text.endsWith(':'))) return null;
  return HISTORICAL.test(previous.text) ? previous.text : null;
}

function operationalScope({ section, table }) {
  return [...section, table?.columnHeader, table?.rowLabel].filter(Boolean).join(' ');
}

function rediffusionScope(block) {
  return REDIFFUSION.test(operationalScope(block)) || SCOPED_PREFIX.test(block.quote) && REDIFFUSION.test(block.quote);
}

function routeInstruction(quote, calibration) {
  return DECLARATIVE_SEND.test(quote) || ROUTE_ACTION.test(quote) || MANIFEST_REQUIREMENT.test(quote) ||
    calibration && ROUTE_HANDOFF.test(quote);
}

function roleFor(block, contextQuote, calibration) {
  const base = passageRole(block);
  if (base === 'historical' || HISTORICAL.test(block.text) || contextQuote) return 'historical';
  if (EXCEPTIONS.has(base)) return base;
  if (block.kind === 'note' || NOT_ACTIVE.test(block.text)) return 'unknown';
  const scope = operationalScope(block);
  if (EXAMPLE_SCOPE.test(scope + ' ' + block.text)) return 'unknown';
  if (rediffusionScope({ ...block, quote: block.text })) return 'recovery';
  if (clockValues(block.text).some(clock => clock.utc && START.test(block.text.slice(0, clock.offset)))) return 'schedule';
  if (routeInstruction(block.text, calibration && nominalCheckScope(`${scope} ${block.text}`))) return 'nominal';
  if (nominalCheckScope(scope) && (passiveCheckTask(block.text) || calibration && checkBeforeAction(block.text))) return 'control';
  return OWNERSHIP.test(block.text) ? 'ownership' : base;
}

function readBlocks(document, calibration) {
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
    passages: blocks.flatMap((block, index) => {
      if (block.kind === 'heading' || block.table?.isHeader ||
          block.text.length > 260 || /^(?:service(?: id)?|env(?:ironment)?)\s*:/iu.test(block.text)) return [];
      const { text: quote, section, table, path } = block;
      const previous = blocks[index - 1];
      const contextQuote = historicalPrelude(block, previous);
      const scope = [quote, ...section, table?.columnHeader, table?.rowLabel].filter(Boolean).join(' ');
      const scopedEnvironments = [...scope.matchAll(ENVIRONMENT)].map(match => environmentOf(match[0]));
      const role = roleFor(block, contextQuote, calibration);
      const passage = { quote, section, table, path, role, ...(contextQuote ? { contextQuote } : {}),
        environments: [...new Set([...pageEnvironments, ...scopedEnvironments])] };
      if (role !== 'historical' && !NOT_ACTIVE.test(quote)) {
        const exceptionScope = publishedExceptionScope(block, operationalScope(block), calibration);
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

function applicable(passage, services, sameService, source, request) {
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
    if (matchesBatchCheckRequest(passage, text)) jiraQuote = source.start ?? citedBatchCondition(source.description, passage, text);
    if (!jiraQuote && passiveCheckMatches(quote, text)) jiraQuote = citedCheckStatement(source.lines, text);
    if (!jiraQuote && source.calibration) jiraQuote = citedCheckBeforeAction(source.lines, passage, text);
  }
  return jiraQuote ? { priority: 1, jiraQuote, environment } : null;
}

function compatibleEnvironment({ environments }, environment) {
  return environments.length === 0 || environments.length === 1 && environments[0] === environment;
}

function evaluateDocument(document, source, request) {
  const { pageId, page, lead, via, services, passages, exceptionScopes } = document;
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
    const match = applicable(passage, services, sameService, source, request);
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
  if (request.kind === 'batch_completion' && !priority) {
    question = source.calibration
      ? 'Which log or register records the final completion milestone, what is the exact identifier of the nominal batch execution, and what evidence confirms that every expected deliverable belongs to that execution?'
      : 'Which log or register records the final completion milestone, and what evidence there confirms that it covers every expected deliverable from the same nominal batch execution?';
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
  }
  return { kind: request.kind, question, documents: ranked.map(({ candidates, ...document }) => document) };
}

// Post-read comparison. The caller supplies the already verified snapshot in the previous variant's order.
export function rankA01({ issue, profile, requests, documents, calibration = false }) {
  if (!requests.length) return [];
  const source = { ...jiraEvidence(issue, profile), calibration };
  const prepared = documents.map(document => ({ ...document, ...readBlocks(document, calibration) }));
  return requests.map(request => rankForRequest(source, request, prepared));
}
