import { readPublishedBlocks } from './published-page.mjs';

const SERVICE = /^Service: [a-z0-9][a-z0-9._-]{2,63}$/iu;
const PRODUCTION = /^Environment: production$/iu;
const DEPLOYED = /^Deployment status: Deployed to production\.?$/iu;
const SCOPED_CHANGE = /^(?<next>For (?<scope>[^,!:;?.]+), [^,!:;?.]+) instead of (?<old>[\p{L}\p{N}][\p{L}\p{N} '-]{0,79})\.$/u;
const NOMINAL = /^(?:normal operations|exploitation nominale)$/iu;
const EXCEPTION = /^(?:manual recovery|rollback|reprise manuelle|retour arrière)$/iu;
const EXCEPTION_CONTEXT = /^(?:for |pour (?:la |le ))(manual recovery|rollback|reprise manuelle|retour arrière), /iu;
const NOMINAL_CONTEXT = /\b(?:normal operations|nominal|production|prod|exploitation normale)\b/iu;
const NON_NOMINAL = /(?:^|[^\p{L}\p{N}])(?:archiv(?:e[ds]?|é(?:e)?s?)|historical|historique|retired|obsolete|obsolète|deprecated|draft|brouillon|withdrawn|superseded|annulée?s?|obsolètes?|antérieur(?:e|es|s)?|previous|formerly|manual recovery|rollback|reversal|reprise|exercise|simulation|training|sandbox|staging|preproduction|qa|test|recette|development|pending|planned|unless|until|if|only|not|never|no longer|may|might|should|could|would|will|example|subject to|provided|approval|optionally|plan to|intend to|expect to|propose to|consider|scheduled)(?=$|[^\p{L}\p{N}])/iu;
const OPERAND = /^(?<article>the )?(?<label>[\p{L}\p{N}][\p{L}\p{N}'-]{0,39}) (?<kind>[\p{L}][\p{L}\p{N}'-]{0,39})$/u;
const CONDITIONAL_OPERAND = /\b(?:and|or|then|also|with|except|if|unless|until|only|never|not|provided|subject to|approval|approved|authorized|pending|after|before|during|when|once|maybe|possibly)\b/iu;
const RELATION_SECTION = /^(?:downstream consumers|contrôles aval)$/iu;

function dormant(text) {
  return typeof text !== 'string' || NON_NOMINAL.test(text.normalize('NFC'));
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

export function explicitOperationalDeclaration(description) {
  const lines = declarationLines(description);
  const changes = lines.filter(line => SCOPED_CHANGE.test(line));
  if (lines.length !== 4 || changes.length !== 1 ||
      ![SERVICE, PRODUCTION, DEPLOYED].every(pattern => lines.filter(line => pattern.test(line)).length === 1)) return null;
  return changes[0];
}

export function scopedOperationalReplacement(draft, { description, summary, title }, catalogue) {
  const declaration = explicitOperationalDeclaration(description);
  if (!declaration || declaration !== draft.jiraQuote || !catalogue?.quote ||
      draft.catalogueQuote !== catalogue.quote || !title || dormant(title) ||
      catalogue.references !== 1 || catalogue.sectionPath?.length !== 1 || !RELATION_SECTION.test(catalogue.section) ||
      [catalogue.title, catalogue.quote].some(dormant) ||
      declaration.split(' instead of ').length !== 2) return null;
  const { next, old, scope } = declaration.match(SCOPED_CHANGE).groups;
  // For this first slice accept an instruction-neutral scope label or the same statement.
  const label = scope.replace(/^the /iu, '');
  if (summary != null && typeof summary !== 'string') return null;
  const synopsis = summary?.trim();
  if (synopsis && synopsis !== declaration && synopsis.toLowerCase() !== label.toLowerCase()) return null;
  if (draft.after !== next + '.' || !draft.before.endsWith(' ' + old + '.')) return null;
  const action = draft.before.slice(0, -(old.length + 1));
  if (!next.startsWith(action) || dormant(action) || action.length <= ('For ' + scope + ', ').length) return null;
  const operand = next.slice(action.length);
  const previous = old.match(OPERAND)?.groups;
  const replacement = operand.match(OPERAND)?.groups;
  // Match literal object labels of the same kind. Leave free-form conditions to human review.
  if (!previous || !replacement || previous.kind !== replacement.kind || previous.article !== replacement.article ||
      previous.label === replacement.label || [old, operand].some(value => CONDITIONAL_OPERAND.test(value))) return null;
  return { scope: { environment: 'production', operation: scope }, service: catalogue.service };
}

export function anchoredOperationalPassage(body, text, service) {
  const { blocks, gaps } = readPublishedBlocks(body, { includeContext: true, requireActiveText: true });
  if (gaps.length) return false;
  const matches = blocks.filter(block => block.text === text);
  const block = matches[0];
  if (matches.length !== 1 || block.kind !== 'paragraph' || block.table ||
      !block.section.length || !block.section.every(heading => NOMINAL.test(heading))) return false;
  return blocks.every(other => {
    if (other === block || other.kind === 'heading') return true;
    if (/^Service(?: id)?\s*:/iu.test(other.text)) return other.text.toLowerCase() === 'service: ' + service;
    if (/^Environment\s*:/iu.test(other.text)) return PRODUCTION.test(other.text);
    // Extra operational prose is ambiguous unless the heading places it in a distinct recovery context.
    const exception = other.section.at(-1);
    const context = other.text.match(EXCEPTION_CONTEXT);
    return EXCEPTION.test(exception ?? '') && context?.[1].toLowerCase() === exception.toLowerCase() &&
      !NOMINAL_CONTEXT.test(other.text.slice(context[0].length)) &&
      other.section.every(heading => NOMINAL.test(heading) || heading === exception);
  });
}
