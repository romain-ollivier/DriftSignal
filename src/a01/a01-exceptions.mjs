const PAPER_SCOPE = /\b(?:papier|paper)\b/iu;
const MANUAL_SIGN_OFF = /\b(?:(?:visa|signature) manuscrit(?:e)?|handwritten (?:sign-off|signature|approval))\b/iu;
const BEFORE = /\b(?:avant|before)\b/iu;
const RETENTION = /\b(?:garde(?:nt)?|conserve(?:nt)?|maintien(?:t|nent)|reste(?:nt)?|keeps?|retains?|remains?|stays?)\b/iu;
const FIRST_DISPATCH = /\b(?:premier envoi|first (?:send|dispatch|shipment))\b/iu;
const SITE_PREFIX = /^(?:[Aa]t|[Ii]n|[Àà]|[Aa]u(?:x)?)\s+\p{Lu}[^,.;!?]{0,45},/u;
const REHEARSAL_SCOPE = /\b(?:bac\b[^.,;]{0,45}\bde r[ée]p[ée]tition|isolated rehearsal|rehearsal (?:sandbox|environment))\b/iu;
const TABLETOP = /\b(?:essai sur table|tabletop exercise)\b/iu;
const TEST_BAY = /^(?:dans (?:le|un) bac|in (?:the|a) test bay)\b[^,.;!?]{0,45},/iu;
const REHEARSAL = /\b(?:rehearsal|r[ée]p[ée]tition)\b/iu;
const REHEARSAL_ACTION = /\b(?:encore|still|utilise|uses?|lance|runs?|continue\w*)\b/iu;
const DEMO_SCOPE = /\b(?:(?:circuit|canal|voie) de d[ée]monstration|(?:demonstration|demo) (?:flow|lane|channel|circuit))\b/iu;
const MANIFEST_WAIVER = /\b(?:sans|without)\s+(?:(?:le|un|the|a)\s+)?(?:bordereau|manifest)\b/iu;
const ILLUSTRATION = /\b(?:examples?|exemples?|illustration|formation|training)\b/iu;
const ISOLATED_FALLBACK = /^(?:in|during) an? isolated (?:fallback|recovery) (?:drill|exercise),|^dans un exercice de repli isolé,/iu;
const ROUTE_PERMISSION = /\b(?:remains permitted|reste permis(?:e)?)\b/iu;
const ISOLATED_REHEARSAL = /^(?:for|during) an? isolated [^,]*\brehearsal\b[^,]*,|^pour une répétition\b[^,]*\bisolé(?:e)?(?=\s|,)[^,]*,/iu;
const BLANK_FIELD_PERMISSION = /\b(?:may (?:remain|be left) blank|peut rester vierge)\b/iu;
const BENCH_ONLY_PERMISSION = /\bseul(?:e|es|s)?\s+les\b[^.!?]*\bdu banc\b[^.!?]*\bpeuvent encore\b[^.!?]*\bpendant\s+(?:le|la)\s+contr[ôo]le\b/iu;
const SCHOOL_WITHDRAWAL_PERMISSION = /^(?:le|la)\s+\p{L}+[-‐‑]école\s+(?:conserve|garde|maintient)\s+[^.!?]*\bpour les retraits fictifs\.\s+aucun\b[^.!?]*\bclients?\b[^.!?]*\b(?:n[’'](?:y )?est (?:ouvert|accepté|autorisé|admis)|ne (?:doit|peut) (?:y )?(?:passer|entrer|être admis))[.!]?$/iu;
const EXERCISE_PREFIX = /^(?:(?:pendant|pour) (?:un|cet) exercice\b|(?:during|for) (?:an?|this) (?:isolated )?exercise\b)/iu;
const ISOLATED = /\b(?:isolated|isolé(?:e|es|s)?)(?=$|[\s,])/iu;
const GRANT_ACTION = /^\s*(?:seul(?:e|es|s)?\s+|only\s+|(?:le|la|les|the)\s+|l[’'])[^,;:.!?]+?\s+(?:peu(?:t|vent)(?: encore)?|may(?: still)?)\s+(?<action>.+)$/iu;
const DIRECT_ROUTE = /^(?:utiliser|appeler|ouvrir|use|call|invoke|open)\s+(?<route>\/[^\s,;!?]+)/iu;
const VIA_ROUTE = /^(?:envoyer|transmettre|acheminer|send|submit|forward|post)\b[^,;.!?]{1,100}\s+(?:vers|à|sur|to|via)\s+(?<route>\/[^\s,;!?]+)/iu;
const NEGATED_GRANT = /\b(?:ne|non|never|not|no longer|sauf|unless|except)\b|\bn[’']/iu;
const PRODUCTION_PROHIBITION = /^(?:aucun(?:e)?\s+[^.!?]*\b(?:clients?|production)\b[^.!?]*(?:n[’'](?:y )?est autorisé|ne (?:doit|peut)\b)|no\s+[^.!?]*\b(?:customer|production)\b[^.!?]*\b(?:is allowed|may enter)\b)/iu;
const ENTRY_PROHIBITION = /^(?:aucune?\s+[^.!?]+\s+ne (?:doit|peut)\s+(?:y\s+)?(?:entrer|passer)|no\s+[^.!?]+\s+(?:may|can)\s+(?:enter|pass))[.!]?$/iu;

function isolatedExerciseRoute(text) {
  const [permission, ...restrictions] = text.split(/(?<=[.!?])\s+/u);
  const comma = permission.indexOf(',');
  if (comma < 0 || NEGATED_GRANT.test(permission)) return null;
  const scope = permission.slice(0, comma);
  if (!EXERCISE_PREFIX.test(scope) || !ISOLATED.test(scope) ||
      !restrictions.every(clause => !/[;,]|\b(?:but|mais|except|sauf)\b/iu.test(clause) &&
        (PRODUCTION_PROHIBITION.test(clause) || ENTRY_PROHIBITION.test(clause)))) return null;
  const action = permission.slice(comma + 1).match(GRANT_ACTION)?.groups.action;
  return action?.match(DIRECT_ROUTE)?.groups.route ?? action?.match(VIA_ROUTE)?.groups.route ?? null;
}

export function publishedExceptionScope(block, context, calibration, active, routes = []) {
  const { kind, table, text } = block;
  if (kind === 'note' || ILLUSTRATION.test(context + ' ' + text)) return null;
  if (calibration && SCHOOL_WITHDRAWAL_PERMISSION.test(text)) return 'rehearsal_waiver';
  if (calibration) {
    const grantedRoute = isolatedExerciseRoute(text);
    if (grantedRoute && routes.some(route => route.pattern.test(grantedRoute))) return 'rehearsal';
  }
  if (!active) return null;
  if (PAPER_SCOPE.test(context) && PAPER_SCOPE.test(text) && MANUAL_SIGN_OFF.test(text) && BEFORE.test(text)) {
    return 'paper_fallback';
  }
  if (kind === 'table_cell' && table?.columnHeader && SITE_PREFIX.test(text) &&
      FIRST_DISPATCH.test(text) && RETENTION.test(text)) return 'first_dispatch';
  const isolatedRehearsal = REHEARSAL_SCOPE.test(text) ||
    TABLETOP.test(context) && TEST_BAY.test(text) && REHEARSAL.test(text);
  if (isolatedRehearsal && REHEARSAL_ACTION.test(text)) {
    return 'rehearsal';
  }
  if (DEMO_SCOPE.test(text) && RETENTION.test(text) && MANIFEST_WAIVER.test(text)) return 'demonstration';
  if (calibration && ISOLATED_FALLBACK.test(text) && ROUTE_PERMISSION.test(text)) return 'rehearsal';
  if (calibration && ISOLATED_REHEARSAL.test(text) && BLANK_FIELD_PERMISSION.test(text)) return 'rehearsal_waiver';
  if (calibration && /\bbanc\b/iu.test(context) && BENCH_ONLY_PERMISSION.test(text)) return 'rehearsal';
  return null;
}

export function scopedExceptionRole(scope, passage, source, kind) {
  if (kind.startsWith('batch_') && scope === 'paper_fallback' &&
      source.lines.some(line => PAPER_SCOPE.test(line) && MANUAL_SIGN_OFF.test(line))) return 'recovery';
  if (kind !== 'production') return null;
  if (scope === 'demonstration' || scope === 'rehearsal_waiver') return 'exception';
  if (scope === 'first_dispatch' || scope === 'rehearsal') {
    return source.routes.some(route => route.pattern.test(passage.quote)) ? 'exception' : null;
  }
  return null;
}
