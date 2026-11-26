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

export function publishedExceptionScope(block, context) {
  const { kind, table, text } = block;
  if (kind === 'note' || ILLUSTRATION.test(context + ' ' + text)) return null;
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
  return null;
}

export function scopedExceptionRole(scope, passage, source, kind) {
  if (kind.startsWith('batch_') && scope === 'paper_fallback' &&
      source.lines.some(line => PAPER_SCOPE.test(line) && MANUAL_SIGN_OFF.test(line))) return 'recovery';
  if (kind !== 'production') return null;
  if (scope === 'demonstration') return 'exception';
  if (scope === 'first_dispatch' || scope === 'rehearsal') {
    return source.routes.some(route => route.pattern.test(passage.quote)) ? 'exception' : null;
  }
  return null;
}
