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
const ISOLATED_EXERCISE_PERMISSION = /^(?:(?:pendant|pour) (?:un|cet) exercice isolé,\s+seul(?:e|es|s)?\s+[^.!?]+\bpeuvent\b|(?:during|for) (?:an|this) isolated exercise,\s+only\s+[^.!?]+\bmay\b)/iu;
const PRODUCTION_PROHIBITION = /^(?:aucun(?:e)?\s+[^.!?]*\b(?:clients?|production)\b[^.!?]*(?:n[’'](?:y )?est autorisé|ne (?:doit|peut)\b)|no\s+[^.!?]*\b(?:customer|production)\b[^.!?]*\b(?:is allowed|may enter)\b)/iu;

export function publishedExceptionScope(block, context, calibration, active) {
  const { kind, table, text } = block;
  if (kind === 'note' || ILLUSTRATION.test(context + ' ' + text)) return null;
  if (calibration && SCHOOL_WITHDRAWAL_PERMISSION.test(text)) return 'rehearsal_waiver';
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
  if (calibration) {
    const [permission, ...restrictions] = text.split(/(?<=[.!?])\s+/u);
    if (ISOLATED_EXERCISE_PERMISSION.test(permission) && restrictions.every(clause => PRODUCTION_PROHIBITION.test(clause))) {
      return 'rehearsal';
    }
  }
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
