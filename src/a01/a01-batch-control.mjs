import { normalizeEvidenceText } from '../evidence/published-page.mjs';

const CHECK = /^(?<action>check(?:s|ed)?|verif(?:y|ies|ied)|validat(?:e|es|ed)|contr[oô]l(?:e|er|ent|[ée]es?)|vérifi(?:e|er|ent|[ée]es?)|valid(?:e|er|ent|[ée]es?)|compar(?:e|es|er|ent|ed|[ée]es?)|reconcil(?:e|es|ed)|rapproch(?:e|er|ent|[ée]es?))(?=\s|$)/iu;
const UNSCOPED = /\b(?:staging|sandbox|training|simulation|simulator|test environment|rehearsal|formation|recette|simulateur|atelier|historique|historical|archive[s]?|example|exemple|manual recovery|reprise manuelle|replay|rediffusion|rollback|instead|never|not|no longer|pending|if|si|may|might|ne plus|pas|pourrait|devrait)\b/iu;
const ARTICLES = /^(?:the|les?|la|des|du)\s+/iu;
const CURRENT_ROUND = /\b(?:même tournée|tournée (?:courante|en cours)|(?:the )?(?:same|current) (?:delivery )?round)\b/iu;
const OTHER_ROUND = /\b(?:(?:autre|précédente|différente) tournée|tournée (?:précédente|différente)|(?:another|previous|different) (?:delivery )?round)\b/iu;
const BATCH_ROUND_IDENTIFIER = /\bRT[-\u2010-\u2013]\d+\b/giu;
const ROUND_DECLARATION = /^(?:tournée(?: courante| attendue| nominale)?|(?:(?:current|expected|nominal) )?(?:delivery )?round)\s*[:=]/iu;
const ROUND_SCOPE_STATEMENT = /^(?:(?:ce (?:catalogue|guide)|cette (?:page|procédure)) (?:couvre|concerne|s[’']applique à) la tournée|this (?:catalogue|guide|page|procedure) (?:covers|applies to) (?:the )?(?:delivery )?round)\s+/iu;
const PRELIMINARY_RECORD = /\b(?:provisoires?|aperçu|à titre indicatif|preliminary|provisional|preview|first pass)\b/iu;
const RECORDED_MILESTONE = /\b(?:autoris[ée]e?|recevable|valide)\s+apr[eè]s\s+(?:(?:la|le)\s+|l[’'])?(?:inscription|enregistrement|consignation|réception|dépôt|saisie|publication)\s+(?:du|d[’']un)\s+(?:bordereau|registre)\b/iu;
const ROUND_ID = /\b(?:identifiant|numéro)\s+de la tournée\b/iu;
const AVAILABILITY_RECORD = /\b(?:bordereau|registre)\b[^.!?]*\b(?:rend (?:les|ces) .+ disponibles|atteste (?:la|de la) disponibilité|confirme (?:la|que les) .+ disponibles)\b/iu;
const FOLLOW_UP_RECORD = /^(?:inscrire|noter|relever|consigner|record|log)\s+(?<object>[^.!?]+?)\s+(?:au|sur le|dans le|dans la|in the|on the)\s+(?<destination>[^.!?]+?)\s+(?:après|after)\s+(?:(?:le|la|ce|cette|son|sa|leur|the)\s+)?(?:contrôle|comparaison|rapprochement|check|comparison|reconciliation)[.!]?$/iu;
const RETAINS_RECORD = /\b(?:conserve(?:nt)?|maintien(?:t|nent)|garde(?:nt)?)\s+la consignation\s+(?<object>[^.!?]+)[.!]?$/iu;
const CONTINUES_RECORDING = /^[^,;.!?]{1,60}\s+(?:continue(?:nt)? de|continues? to)\s+/iu;

function actionKind(verb) {
  if (/^compar/iu.test(verb)) return 'compare';
  if (/^(?:reconcil|rapproch)/iu.test(verb)) return 'reconcile';
  return 'verify';
}

function subject(text) {
  return normalizeEvidenceText(text).toLowerCase().replace(ARTICLES, '').replace(/[.!?]$/u, '');
}

export function requestedCheckTask(text) {
  if (typeof text !== 'string') return null;
  const match = text.trim().match(CHECK);
  const target = match && subject(text.trim().slice(match[0].length));
  return target ? { action: actionKind(match.groups.action), target } : null;
}

export function checkBeforeAction(text) {
  const match = text.trim().match(/^([^.!?]+?)\s+(?:before|avant de)\s+([^.!?]+)[.!]?$/iu);
  if (!match) return null;
  const [instruction, reference, additionalReference] = match[1].split(/\s+against\s+/iu);
  const task = requestedCheckTask(instruction);
  if (additionalReference || reference && task?.action !== 'verify') return null;
  return task ? { ...task, reference: reference ? subject(reference) : null, boundary: subject(match[2]) } : null;
}

function nominalPassageScope({ section, table, quote }) {
  return nominalCheckScope([...section, table?.columnHeader, table?.rowLabel, quote].filter(Boolean).join(' '));
}

function batchRoundIdentifiers(text) {
  return [...new Set([...text.matchAll(BATCH_ROUND_IDENTIFIER)].map(([id]) =>
    id.toUpperCase().replace(/[\u2010-\u2013]/gu, '-')))];
}

export function batchRoundDeclarations(text) {
  return batchRoundIdentifiers(text.split(/\r?\n/u).map(line => line.trim())
    .filter(line => ROUND_DECLARATION.test(line) || ROUND_SCOPE_STATEMENT.test(line)).join('\n'));
}

export function expectedBatchRound(description) {
  const declared = batchRoundDeclarations(description);
  const scope = description.split(/\r?\n|(?<=[.!?])\s+/u).filter(statement => !OTHER_ROUND.test(statement));
  const rounds = declared.length ? declared : batchRoundIdentifiers(scope.join('\n'));
  return rounds.length === 1 ? rounds[0] : null;
}

export function conflictsWithBatchRound(expected, scope) {
  return Boolean(expected && batchRoundIdentifiers(scope.filter(Boolean).join('\n')).some(id => id !== expected));
}

export function matchesRoundScope({ section, table, quote }, { title, expectedRound, declaredRounds = [] } = {}) {
  const scope = [title, ...section, table?.columnHeader, table?.rowLabel, quote];
  return !scope.some(text => PRELIMINARY_RECORD.test(text) || OTHER_ROUND.test(text)) &&
    !conflictsWithBatchRound(expectedRound, [...scope, ...declaredRounds]);
}

export function citedRoundMilestone(lines, passage, request) {
  if (!nominalPassageScope(passage) || !matchesRoundScope(passage)) return null;
  return lines.find(line => {
    const statements = line.split(/(?<=[.!?])\s+/u);
    return statements.some((statement, index) => {
      if (!CURRENT_ROUND.test(statement) || OTHER_ROUND.test(statement) || PRELIMINARY_RECORD.test(statement) ||
          !nominalCheckScope(statement) || statement.endsWith('?')) return false;
      const check = statements[index - 1];
      return Boolean(check && !OTHER_ROUND.test(check) && !PRELIMINARY_RECORD.test(check) && citedCheckStatement([check], request) &&
        (RECORDED_MILESTONE.test(statement) && ROUND_ID.test(statement) || AVAILABILITY_RECORD.test(statement)));
    });
  }) ?? null;
}

export function supportedFollowUpRecord(source, passage, primary, { page, declaredRounds }) {
  const record = passage.quote.match(FOLLOW_UP_RECORD)?.groups;
  if (!record || !nominalPassageScope(passage) ||
      (primary.section.length === 0 && passage.section.length !== 0) ||
      !primary.section.every((heading, index) => passage.section[index] === heading) ||
      !matchesRoundScope(passage, { title: page.title, declaredRounds, expectedRound: source.batchRound })) return false;
  const object = subject(record.object);
  return source.lines.some(line => line.split(/(?<=[.!?])\s+/u).some(statement => {
    if (!nominalCheckScope(statement) || statement.endsWith('?') || OTHER_ROUND.test(statement) ||
        conflictsWithBatchRound(source.batchRound, [statement])) return false;
    const retained = statement.match(RETAINS_RECORD)?.groups;
    if (retained) return subject(retained.object) === object;
    const direct = statement.replace(CONTINUES_RECORDING, '').match(FOLLOW_UP_RECORD)?.groups;
    return Boolean(direct && subject(direct.object) === object && subject(direct.destination) === subject(record.destination));
  }));
}

export function citedCheckBeforeAction(lines, passage, request) {
  if (!nominalPassageScope(passage)) return null;
  const expected = requestedCheckTask(request);
  const published = checkBeforeAction(passage.quote);
  if (!published || published.action !== expected?.action || published.target !== expected.target) return null;
  return lines.find(line => line.split(/(?<=[.!?])\s+/u).some(sentence => {
    if (!nominalCheckScope(sentence) || sentence.endsWith('?')) return false;
    return sentence.split(/\s+/u).some((_, index, words) => {
      const check = checkBeforeAction(words.slice(index).join(' '));
      return check?.action === published.action && check.target === published.target && check.boundary === published.boundary &&
        (!check.reference || check.reference === published.reference);
    });
  })) ?? null;
}

export function citedFinalMilestone(lines, passage, request) {
  if (!nominalPassageScope(passage)) return null;
  const condition = passage.quote.match(/^(.+?)\s+only after\s+(.+?)\s+for the same (?:nominal |production )?(?:batch )?(?:run|execution)[.!]?$/iu);
  const taskRequest = request.replace(/\.\s+(?:which|what)\s+(?:published\s+)?(?:checkpoint|milestone|condition)\s+applies\?$/iu, '.');
  const expected = requestedCheckTask(taskRequest);
  const published = condition && requestedCheckTask(condition[1]);
  const label = condition?.[2];
  if (!published || published.action !== expected?.action || published.target !== expected.target ||
      !/\b(?:sealed|closed|completed|finalized)$/iu.test(label) ||
      !/^(?:[\p{Lu}\p{N}][\p{L}\p{N}_-]*\s+){1,5}[\p{Lu}\p{N}][\p{L}\p{N}_-]*$/u.test(label)) return null;
  const uncertain = /\b(?:could|unclear|unknown|unconfirmed|hypothetical|preliminary|not yet)\b/iu;
  const normalizedLabel = label.toLowerCase();
  if (lines.some(line => line.split(/(?<=[.!?])\s+/u).some(sentence =>
    sentence.toLowerCase().includes(normalizedLabel) && (!nominalCheckScope(sentence) || uncertain.test(sentence))))) return null;
  return lines.find(line => {
    const statements = line.split(/(?<=[.!?])\s+/u);
    return statements.some((sentence, index) => {
      if (!nominalCheckScope(sentence) || uncertain.test(sentence) || sentence.endsWith('?')) return false;
      const waits = sentence.match(/\b(?:waits?|awaits)\s+(?:for\s+)?(.+?)\s+before\s+(.+)$/iu);
      const scope = statements[index + 1] ?? '';
      return waits?.[1] === label && Boolean(citedCheckStatement([waits[2]], taskRequest)) &&
        nominalCheckScope(scope) && !uncertain.test(scope) &&
        /\bfor the (?:same |nominal )(?:production )?(?:batch )?(?:run|execution)[.!]?$/iu.test(scope);
    });
  }) ?? null;
}

export function nominalCheckScope(text) {
  return !UNSCOPED.test(text);
}

export function preliminaryCheckCondition(quote) {
  const label = quote.match(/^(?:after|apr[eè]s)\s+([^,]+),/iu)?.[1] ??
    quote.match(/\b(?:after|apr[eè]s)\s+(.+)$/iu)?.[1] ??
    quote.match(/\b(?:wait for|attendre)\s+(.+?)\s+(?:before|avant de)\b/iu)?.[1];
  return /\b(?:opening|opened|preview|first pass|ouverture|aperçu|premier passage)\b/iu.test(label ?? '');
}

export function passiveCheckTask(quote) {
  if (!nominalCheckScope(quote)) return null;
  const match = quote.match(/^(.+?)\s+(?:is|are|est|sont|must be|doivent être)\s+(.+)$/iu);
  const verb = match?.[2].match(CHECK)?.groups.action;
  const target = match && subject(match[1]);
  return target && verb && /(?:ed|[ée]es?|[ée]s?)$/iu.test(verb)
    ? { action: actionKind(verb), target } : null;
}

export function passiveCheckMatches(quote, request) {
  const wanted = requestedCheckTask(request);
  const check = passiveCheckTask(quote);
  return Boolean(wanted && check?.action === wanted.action && check.target === wanted.target);
}

export function citedCheckStatement(lines, request) {
  const wanted = requestedCheckTask(request);
  if (!wanted) return null;
  return lines.find(line => line.split(/(?<=[.!?])\s+/u).some(statement => {
    if (!nominalCheckScope(statement) || statement.endsWith('?')) return false;
    if (passiveCheckMatches(statement, request)) return true;
    const suffix = statement.toLowerCase().replace(/[.!]$/u, '');
    // A declarative sentence can name its actor before the check verb.
    const words = suffix.split(/\s+/u);
    return words.some((word, index) => {
      const match = word.match(CHECK);
      return match && actionKind(match.groups.action) === wanted.action &&
        subject(words.slice(index + 1).join(' ')) === wanted.target;
    });
  })) ?? null;
}
