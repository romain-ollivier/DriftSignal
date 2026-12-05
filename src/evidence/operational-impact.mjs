import { readPublishedBlocks } from './published-page.mjs';

const SERVICE = /^Service: [a-z0-9][a-z0-9._-]{2,63}$/iu;
const PRODUCTION = /^Environment: production$/iu;
const DEPLOYED = /^Deployment status: Deployed to production\.?$/iu;
const SCOPED_CHANGE = /^For (?<scope>[^,!:;?.]+), (?<next>[^,!:;?.]+) (?:instead of|rather than) (?<old>[\p{L}\p{N}][\p{L}\p{N} '-]{0,79})\.$/u;
const TRAILING_SCOPE_CHANGE = /^(?<next>[A-Z][^,!:;?.]+) (?:instead of|rather than) (?<old>[\p{L}\p{N}][\p{L}\p{N} '-]{0,79}) for (?<scope>[^,!:;?.]+)\.$/u;
const NOMINAL = /^(?:normal operations|exploitation nominale)$/iu;
const WORKPLACE_HEADING = /^(?<subject>[\p{L}\p{N}][\p{L}\p{N}' -]*) (?:desk|station|workstation)$/iu;
const EXCEPTION = /^(?:manual recovery|rollback|reprise manuelle|retour arrière)$/iu;
const EXCEPTION_CONTEXT = /^(?:for |pour (?:la |le ))(manual recovery|rollback|reprise manuelle|retour arrière), /iu;
const NOMINAL_CONTEXT = /\b(?:normal operations|nominal|production|prod|exploitation normale)\b/iu;
const NON_NOMINAL = /(?:^|[^\p{L}\p{N}])(?:archiv(?:e[ds]?|é(?:e)?s?)|historical|historique|retired|obsolete|obsolète|deprecated|draft|brouillon|withdrawn|superseded|annulée?s?|obsolètes?|antérieur(?:e|es|s)?|previous|formerly|manual recovery|rollback|reversal|reprise|exercise|simulation|training|sandbox|staging|preproduction|qa|test|recette|development|pending|planned|unless|until|if|only|not|never|no longer|may|might|should|could|would|will|example|subject to|provided|approval|optionally|plan to|intend to|expect to|propose to|consider|scheduled)(?=$|[^\p{L}\p{N}])/iu;
const OPERAND = /^(?<article>the )?(?<label>[\p{L}\p{N}][\p{L}\p{N}'-]{0,39}) (?<kind>[\p{L}][\p{L}\p{N}'-]{0,39})$/u;
const CONDITIONAL_OPERAND = /\b(?:and|or|then|also|with|except|if|unless|until|only|never|not|provided|subject to|approval|approved|authorized|pending|after|before|during|when|once|maybe|possibly)\b/iu;
const RECORDING_ACTION = /^(?:log|record|register)\b/iu;
const ATTACHMENT_STEP = /^(?:Attach [\p{L}\p{N}' -]+ to |Joindre [\p{L}\p{N}' -]+ (?:à|au) )[\p{L}\p{N}' -]+\.$/u;
const STEP_REFERENCE = /\b(?:as|per|from|instead|rather|previous|same|this|that|these|those|it|its|their)\b/iu;
const COMMON_WORD = /^(?:a|an|the|in|to|for|on|at|of|de|du|des|la|le|les|un|une|au|aux|dans|à)$/u;
const RELATION_SECTION = /^(?:downstream consumers|contrôles aval)$/iu;
const EXERCISE_CONTEXT = /\b(?:rehearsal|dry[- ]run|drill|mock|demo(?:nstration)?|non[- ]production)\b/iu;

function dormant(text) {
  if (typeof text !== 'string') return true;
  const normalized = text.normalize('NFC');
  return NON_NOMINAL.test(normalized) || EXERCISE_CONTEXT.test(normalized);
}

function operationalChange(line) {
  if ([...line.matchAll(/\b(?:instead of|rather than)\b/gu)].length !== 1) return null;
  const scoped = line.match(SCOPED_CHANGE)?.groups;
  if (scoped) return scoped;
  const trailing = line.match(TRAILING_SCOPE_CHANGE)?.groups;
  if (!trailing) return null;
  return { ...trailing, next: trailing.next[0].toLowerCase() + trailing.next.slice(1) };
}

function contentWords(text) {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter(word => !COMMON_WORD.test(word));
}

function declarationLines(description) {
  if (typeof description === 'string') {
    return description.split(/\r?\n/u).map(line => line.trim()).filter(Boolean);
  }
  if (description?.type !== 'doc' || !Array.isArray(description.content) ||
      !description.content.every(block => block.type === 'paragraph' && Array.isArray(block.content) &&
        block.content.every(node => node.type === 'text' && typeof node.text === 'string' &&
          !/\r|\n/u.test(node.text) && (node.marks ?? []).every(mark => ['strong', 'em'].includes(mark.type))))) return [];
  return description.content.map(block => block.content.map(node => node.text).join('').trim()).filter(Boolean);
}

function scopeLabel(scope) {
  return scope.replace(/^the /iu, '');
}

export function explicitOperationalDeclarations(description) {
  const lines = declarationLines(description);
  if (![SERVICE, PRODUCTION, DEPLOYED].every(pattern => lines.filter(line => pattern.test(line)).length === 1)) return [];
  const changes = lines.flatMap(quote => {
    const change = operationalChange(quote);
    return change ? [{ quote, ...change }] : [];
  });
  const scopes = new Set(changes.map(change => scopeLabel(change.scope).toLowerCase()));
  if (lines.length !== changes.length + 3 || scopes.size !== changes.length) return [];
  if (changes.length > 1 && changes.some(({ scope }) => dormant(scope) || CONDITIONAL_OPERAND.test(scope))) return [];
  return changes;
}

function summaryMatchesOperations(summary, operations) {
  if (summary == null) return true;
  if (typeof summary !== 'string') return false;
  const synopsis = summary.trim();
  const labels = operations.map(({ scope }) => scopeLabel(scope).toLowerCase());
  return !synopsis || synopsis.toLowerCase() === labels.join(' and ') ||
    (operations.length === 1 && synopsis === operations[0].quote);
}

export function operationalScopes(description, summary) {
  const operations = explicitOperationalDeclarations(description);
  return summaryMatchesOperations(summary, operations) ? operations.map(({ scope }) => scopeLabel(scope)) : [];
}

export function catalogueOperationScopes(link, scopes) {
  if (!link.operationScope || !RELATION_SECTION.test(link.section ?? '') || dormant(link.quote)) return [];
  return scopes.filter(scope => scope.toLowerCase() === link.operationScope.toLowerCase());
}

export function scopedOperationalReplacement(draft, { description, summary, title }, catalogue) {
  const operations = explicitOperationalDeclarations(description);
  const change = operations.find(({ quote }) => quote === draft.jiraQuote);
  if (!change || !summaryMatchesOperations(summary, operations) || !catalogue?.quote ||
      draft.catalogueQuote !== catalogue.quote || !title || dormant(title) ||
      catalogue.references !== 1 || catalogue.sectionPath?.length !== 1 || !RELATION_SECTION.test(catalogue.section) ||
      [catalogue.title, catalogue.quote].some(dormant)) return null;
  const { next, old, scope } = change;
  if (operations.length > 1) {
    const linkedScopes = catalogueOperationScopes(catalogue, operations.map(({ scope: operation }) => scopeLabel(operation)));
    if (linkedScopes.length !== 1 || linkedScopes[0] !== scopeLabel(scope)) return null;
  }
  const prefix = 'For ' + scope + ', ';
  if (draft.after !== prefix + next + '.' || !draft.before.startsWith(prefix) ||
      !draft.before.endsWith(' ' + old + '.')) return null;
  const action = draft.before.slice(prefix.length, -(old.length + 1));
  if (!action.trim() || !next.startsWith(action) || [scope, action].some(dormant)) return null;
  const operand = next.slice(action.length);
  const previous = old.match(OPERAND)?.groups;
  const replacement = operand.match(OPERAND)?.groups;
  // Match literal object labels of the same kind. Leave free-form conditions to human review.
  if (!previous || !replacement || previous.kind !== replacement.kind || previous.article !== replacement.article ||
      previous.label === replacement.label || [old, operand].some(value => CONDITIONAL_OPERAND.test(value))) return null;
  return {
    scope: { environment: 'production', operation: scope }, service: catalogue.service,
    recordingAction: RECORDING_ACTION.test(action), actionWords: new Set(contentWords(action + old + ' ' + operand)),
  };
}

export function anchoredOperationalPassage(body, text, { service, scope, recordingAction, actionWords }) {
  const { blocks, gaps } = readPublishedBlocks(body, { includeContext: true, requireActiveText: true });
  if (gaps.length) return false;
  const matches = blocks.filter(block => block.text === text);
  const block = matches[0];
  const operation = ' ' + scope.operation.toLowerCase() + ' ';
  const nominalHeading = heading => {
    if (NOMINAL.test(heading)) return true;
    const subject = heading.match(WORKPLACE_HEADING)?.groups.subject;
    return Boolean(subject && !dormant(heading) && operation.includes(' ' + subject.toLowerCase() + ' '));
  };
  if (matches.length !== 1 || block.kind !== 'paragraph' || block.table ||
      !block.section.length || !block.section.every(nominalHeading)) return false;
  return blocks.every(other => {
    if (other === block || other.kind === 'heading') return true;
    if (/^Service(?: id)?\s*:/iu.test(other.text)) return other.text.toLowerCase() === 'service: ' + service;
    if (/^Environment\s*:/iu.test(other.text)) return PRODUCTION.test(other.text);
    // A separate attachment instruction can accompany a recording change. Its text and position are bound at publication.
    if (recordingAction && other.kind === 'paragraph' && !other.table && other.section.length === block.section.length &&
        other.section.every((heading, index) => heading === block.section[index]) &&
        ATTACHMENT_STEP.test(other.text) && !dormant(other.text) && !CONDITIONAL_OPERAND.test(other.text) &&
        !STEP_REFERENCE.test(other.text) && contentWords(other.text).every(word => !actionWords.has(word))) return true;
    const exception = other.section.at(-1);
    const context = other.text.match(EXCEPTION_CONTEXT);
    return EXCEPTION.test(exception ?? '') && context?.[1].toLowerCase() === exception.toLowerCase() &&
      !NOMINAL_CONTEXT.test(other.text.slice(context[0].length)) &&
      other.section.slice(0, -1).every(nominalHeading);
  });
}
