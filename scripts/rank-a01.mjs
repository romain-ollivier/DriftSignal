import { profileJiraChange } from '../src/discovery/change-profiler.mjs';
import {
  citedBatchCondition, clockValues, hasDeclaredBatchStart, matchesBatchCheckRequest,
} from '../src/evidence/batch-completion.mjs';
import { literalPattern, passageRole } from '../src/evidence/investigation-passages.mjs';
import { readPublishedBlocks } from '../src/evidence/published-page.mjs';
import { jiraDescriptionForEvidence } from '../src/investigation/adf-source-guards.mjs';

const HISTORICAL = /\b(?:archive of old|past operations windows|before the cutover|(?:evidence|recorded|quoted)\b[^.!?]{0,140}\b(?:19|20)\d{2}\s+(?:incident|outage)|(?:preuve|citation)\b[^.!?]{0,140}\bincident de (?:19|20)\d{2})\b/iu;
const ROUTE_ACTION = /^(?:(?:for|in|pour|en)\b[^,.]{1,100},\s*)?(?:send|post|call|use|route|forward|submit|envoyer|utiliser|appeler|acheminer)\b/iu;
const DECLARATIVE_SEND = /\b(?:(?:are|is) (?:sent|routed|submitted) to|(?:sont|est) (?:envoy[ée]e?s?|achemin[ée]e?s?) (?:à|vers))\s/iu;
const START = /\b(?:(?:starts?|begins?|d[ée]marre|commence)\s+(?:at|à)|(?:start time|d[ée]marrage)\s*:)\s*$/iu;
const OWNERSHIP = /\b(?:owns|is responsible for|est responsable de)\b/iu;
const ENVIRONMENT = /\b(?:pre[- ]?prod(?:uction)?|staging|recette|sandbox|development|dev|qa|test environment|production|prod)\b/giu;
const RECOVERY = /\b(?:rollback|reversal drill|recovery|reprise|retour arri[eè]re)\b/iu;
const NOT_ACTIVE = /\b(?:do not|never|no longer|ne plus|example only|planned|proposed)\b/iu;
const SCOPED_BYPASS = /^(?:during|pendant)\s+[^.!?]+?\b(?:may|peut)\s+(?!not\b)[^.!?]+?\b(?:without|sans)\s+\S/iu;
const PENDING_PRODUCTION_DECISION = /\b(?:approver|signatory|decision[- ]maker|signataire|pilote)\s+(?:still needs to be|has yet to be|doit encore être)\s+(?:confirmed|identified|recorded|confirm[ée]e?|identifi[ée]e?|inscrit(?:e)?)\b/iu;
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

function roleFor(block, contextQuote) {
  const base = passageRole(block);
  if (base === 'historical' || HISTORICAL.test(block.text) || contextQuote) return 'historical';
  if (EXCEPTIONS.has(base)) return base;
  if (block.kind === 'note' || NOT_ACTIVE.test(block.text)) return 'unknown';
  if (clockValues(block.text).some(clock => clock.utc && START.test(block.text.slice(0, clock.offset)))) return 'schedule';
  if (DECLARATIVE_SEND.test(block.text) || ROUTE_ACTION.test(block.text)) return 'nominal';
  return OWNERSHIP.test(block.text) ? 'ownership' : base;
}

function readBlocks(document) {
  const { page, hiddenQuote } = document;
  const { blocks } = readPublishedBlocks(page.body.storage.value, { includeContext: true });
  const metadata = profileJiraChange({ fields: { description: blocks
    .filter(block => block.kind === 'paragraph' || block.kind === 'text').map(block => block.text).join('\n') } });
  const services = declarations(metadata, 'service_identity');
  const pageEnvironments = declarations(metadata, 'environment');
  return {
    services,
    passages: blocks.flatMap((block, index) => {
      if (block.kind === 'heading' || block.table?.isHeader || block.text === hiddenQuote ||
          block.text.length > 260 || /^(?:service(?: id)?|env(?:ironment)?)\s*:/iu.test(block.text)) return [];
      const { text: quote, section, table, path } = block;
      const previous = blocks[index - 1];
      const contextQuote = previous?.text === hiddenQuote ? null : historicalPrelude(block, previous);
      const scope = [quote, ...section, table?.columnHeader, table?.rowLabel].filter(Boolean).join(' ');
      const scopedEnvironments = [...scope.matchAll(ENVIRONMENT)].map(match => environmentOf(match[0]));
      return [{ quote, section, table, path, role: roleFor(block, contextQuote), ...(contextQuote ? { contextQuote } : {}),
        environments: [...new Set([...pageEnvironments, ...scopedEnvironments])] }];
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

function applicable(passage, document, source, request) {
  const { services, via } = document;
  const { kind, text } = request;
  const { quote, role, environments } = passage;
  const sameService = source.service && (services.length === 1 && services[0] === source.service ||
    !services.length && via?.service === source.service);
  if (services.length && !sameService) return null;
  const environment = environments.length === 1 ? environments[0] : null;
  if (kind !== 'history' && (environments.length > 1 || source.environment && environment &&
      source.environment !== environment)) return null;
  const endpointRoles = ENDPOINT_ROLES.get(kind);
  if (endpointRoles) {
    if (!endpointRoles.includes(role) || (kind !== 'history' && (!sameService ||
        !ROUTE_ACTION.test(quote) && !DECLARATIVE_SEND.test(quote)))) return null;
    const route = source.routes.find(candidate => candidate.pattern.test(quote));
    if (!route) return null;
    const statement = source.lines.find(line => route.pattern.test(line) &&
      (kind === 'recovery' ? RECOVERY.test(line) : /\b(?:cutover|retired|closed|production)\b/iu.test(line)));
    return { priority: environment && environment === source.environment ? 2 : 1,
      jiraQuote: statement ?? route.declaration, environment };
  }
  if (kind === 'batch_start' && source.start && role === 'schedule' &&
      (sameService || source.service && literalPattern(source.service).test(quote))) {
    return { priority: 1, jiraQuote: source.start, environment };
  }
  if (!sameService || typeof text !== 'string' || role !== 'control') return null;
  const jiraQuote = kind === 'batch_completion'
    ? citedBatchCondition(source.description, passage, text, { requireAgreement: true })
    : kind === 'batch_check' && matchesBatchCheckRequest(passage, text) &&
      (source.start ?? citedBatchCondition(source.description, passage, text));
  return jiraQuote ? { priority: 1, jiraQuote, environment } : null;
}

function evaluateDocument(document, source, request) {
  const { pageId, page, lead, via, services, passages } = document;
  const candidates = passages.flatMap(passage => {
    const match = applicable(passage, { services, via }, source, request);
    return match?.jiraQuote ? [{ passage, match }] : [];
  }).sort((a, b) => b.match.priority - a.match.priority);
  const selected = candidates[0];
  const fallback = passages.find(passage => passage.path === lead?.path) ?? passages[0] ?? null;
  const passage = selected?.passage ?? fallback;
  const exceptions = selected ? passages.filter(item => EXCEPTIONS.has(item.role) &&
    (request.kind.startsWith('batch_') || source.routes.some(route => route.pattern.test(item.quote)))) : [];
  if (request.kind === 'recovery' && services.length === 1 && services[0] === source.service) {
    // A bounded permission can be cited with a recovery request even when no primary action is qualified.
    for (const item of passages) {
      const { environments } = item;
      const consistentScope = environments.length === 0 ||
        environments.length === 1 && environments[0] === source.environment;
      if (consistentScope && item.role === 'unknown' && !NOT_ACTIVE.test(item.quote) && SCOPED_BYPASS.test(item.quote)) {
        exceptions.push({ ...item, role: 'recovery' });
      }
    }
  }
  return {
    pageId, pageVersion: page.version.number, passage,
    priority: selected?.match.priority ?? 0,
    jiraQuotes: selected ? [...new Set([...source.scope, selected.match.jiraQuote])] : [],
    condition: selected ? { role: passage.role, service: source.service,
      environment: selected.match.environment ?? (request.kind === 'history' ? null : source.environment) } : null,
    exceptions,
    ...(via && selected ? { via } : {}),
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
    question = 'Which authoritative evidence confirms that the requested outputs are ready for this same nominal batch execution?';
  }
  if (request.kind === 'production' && distinctInstructions.size > 1) {
    question = source.environment ? `Which published instruction applies to this Jira change in ${source.environment}?`
      : 'Which environment and published instruction apply to this Jira change?';
  }
  if (request.kind === 'production' && !priority && source.environment === 'production' &&
      source.lines.some(line => PENDING_PRODUCTION_DECISION.test(line))) {
    question = 'Who may perform this step, and for which scope in production, according to the published instruction?';
  }
  return { kind: request.kind, question, documents: ranked.map(({ candidates, ...document }) => document) };
}

// Post-read comparison. The caller supplies the already verified snapshot in the previous variant's order.
export function rankA01({ issue, profile, requests, documents }) {
  if (!requests.length) return [];
  const source = jiraEvidence(issue, profile);
  const prepared = documents.map(document => ({ ...document, ...readBlocks(document) }));
  return requests.map(request => rankForRequest(source, request, prepared));
}
