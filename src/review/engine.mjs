import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { adfToText, validIssueKey, validPageId } from '../core.mjs';
import { batchReplacementStatus, hasCurrentBatchDateCondition, hasDeclaredBatchStart, isCalendarBatchReplacement, isModelBatchReplacement, needsBatchCompletion } from '../evidence/batch-completion.mjs';
import { anchoredOperationalPassage, explicitOperationalDeclarations, scopedOperationalReplacement } from '../evidence/operational-impact.mjs';
import { assessInitialAlignment } from '../evidence/initial-alignment.mjs';
import { flagReplacementStatus, flagRuleProposal, hasUnresolvedFlagInstruction } from '../evidence/flag-replacement.mjs';
import { procedureReplacementStatus, procedureRuleProposal } from '../evidence/procedure-replacement.mjs';
import { endpointRegionQuestion, endpointReplacementStatus, preparePublicationReview, reviewPublishedReplacement } from '../evidence/publication-review.mjs';
import { readPublishedBlocks } from '../evidence/published-page.mjs';
import { sourceQuote } from '../evidence/source-quotes.mjs';
import { assessScopedSetting, hasScopedJiraFormat, scopedSettingDeclaration, scopedSettingReplacementFamily } from '../evidence/scoped-setting.mjs';
import { containsUnverifiedPageReference, jiraDescriptionForEvidence, pageReferenceAdfBlocks } from '../investigation/adf-source-guards.mjs';
import { assertViewedSource } from '../investigation/viewed-source.mjs';
import { ticketDecision } from '../investigation/ticket-decision.mjs';
import { captureReviewAnalysis, reviewImpact } from '../investigation/review-impact.mjs';
import { inspectCatalogue } from '../discovery/catalogue-link.mjs';
import { attachCatalogueAdf } from '../discovery/confluence-gateway.mjs';
import { verifiedCatalogueOrigin, verifiedCatalogueProof } from './catalogue-proof.mjs';

const SESSION_MS = 10 * 60 * 1000;
const DRAFT_MS = 24 * 60 * 60 * 1000;
const MAX_TOKEN = 8192;
const nonCurrentGuideTitle = /(?:^|[^\p{L}])(?:archives?|archived|historical|history|obsolete|retired|withdrawn|deprecated|draft)(?=$|[^\p{L}])/iu;
const alignmentQuestion = 'Which current published instruction establishes the declared change for this production scope?';
const batchCompletionQuestion = 'Which signal or authoritative check confirms availability for this same batch run or business date, and which manual recovery instruction remains valid?';
const replacementQuestions = {
  batch_completion_unverified: batchCompletionQuestion,
  endpoint_replacement_unverified: 'Which exact route should replace the old path while preserving the current instruction and parameters?',
  endpoint_retirement_unverified: 'Can you confirm whether the old route is retired for normal production traffic and which rollback exception still applies?',
  endpoint_production_unverified: 'Which Jira evidence confirms that the replacement route is deployed for this production scope?',
  endpoint_citation_unverified: 'Which exact Jira statement attests to retirement of the old route for normal production traffic?',
  endpoint_passage_unverified: 'Which published nominal instruction should change, and which rollback steps must be preserved?',
  flag_scope_unverified: 'Which Jira instruction authorizes this exact feature flag state for the group named in the published guide?',
  scoped_setting_unverified: 'Which published instruction specifies the affected site or region, and which instructions apply elsewhere?',
  procedure_exception_unverified: 'What evidence authorizes a change to this existing recovery exception? Keep its conditions in effect until a change is confirmed.',
  procedure_preflight_unverified: 'Which source governs the preflight, and what evidence establishes a clean partition?',
  procedure_snapshot_unverified: 'Which snapshot age check must precede the replay in the affected region, and what limit applies if one is needed?',
  procedure_prerequisite_unverified: 'Which Jira instruction establishes the prerequisite for this normal restart or replay, and which existing recovery steps must stay in place?',
  baseline_unavailable: 'Which exact published instruction should change, and what Jira evidence establishes the replacement for that scope?',
};

export class ReviewSourceUnavailable extends Error {
  constructor(stage, status) {
    super('Recheck the current Jira and Confluence sources.');
    this.stage = stage;
    this.status = status;
  }
}

export class ReviewQuestionOnly extends Error {
  constructor(question = 'Ask for the missing evidence in Rovo chat.') {
    super(question);
  }
}

export class ReviewDecisionConflict extends Error {
  constructor() {
    super('A decision already exists for this proposal or these source versions. Reopen the review or load the saved draft.');
  }
}

/**
 * Installation-wide review for any environment, including production installs
 * made from a distribution link. Every Jira and Confluence read still runs as
 * the invoking user; the key is generated and kept per installation.
 */
export function installationReviewConfig(appContext, env, key) {
  const installation = appContext?.installationAri?.installationId;
  if (typeof installation !== 'string' || !installation || env?.DRIFTSIGNAL_REVIEW === 'off' ||
      !Buffer.isBuffer(key) || key.length !== 32) return null;
  return { allProjects: true, key, installation, mode: 'draft' };
}

/** A project review selects each case from a sealed discovery result. */
export function isProjectMode(config) {
  return Boolean(config?.projectKey || config?.allProjects);
}

function inReviewScope(config, issueKey) {
  if (config.projectKey) return issueKey.startsWith(config.projectKey + '-');
  return config.allProjects === true;
}

export function isReviewTarget(config, { issueKey, pageId } = {}) {
  return Boolean(config?.issueKey && issueKey === config.issueKey && pageId === config.pageId);
}

function configForCase(config, { issueKey, pageId, catalogue } = {}) {
  if (!isProjectMode(config)) return config;
  const cataloguePageId = catalogue?.pageId ?? null;
  if (!validIssueKey(issueKey) || !inReviewScope(config, issueKey) ||
      typeof pageId !== 'string' || !validPageId(pageId) ||
      (cataloguePageId !== null &&
        (typeof cataloguePageId !== 'string' || !validPageId(cataloguePageId) || cataloguePageId === pageId))) {
    throw new ReviewSourceUnavailable();
  }
  return { ...config, issueKey, pageId, cataloguePageId };
}

export function reviewActor(context) {
  const direct = context?.accountId;
  const principal = context?.principal?.accountId;
  const actor = direct ?? principal;
  if (typeof actor !== 'string' || !actor.trim() || actor.length > 200
      || context?.accountType === 'anonymous' || (direct && principal && direct !== principal)) {
    throw new Error('An authenticated reviewer is required.');
  }
  return actor;
}

const purpose = type => Buffer.from('driftsignal:review:v1:' + type);

function tokenIdentity(config, actor) {
  return {
    installation: config.installation, actor, mode: config.mode, projectKey: config.projectKey,
    ...(config.allProjects ? { allProjects: true } : {}),
  };
}

function seal(key, type, data) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv).setAAD(purpose(type));
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(data), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url');
}

function unseal(config, actor, type, token, now) {
  if (!config || typeof token !== 'string' || token.length > MAX_TOKEN
      || !/^[A-Za-z0-9_-]+$/.test(token)) throw new Error('Invalid review reference.');
  const encoded = Buffer.from(token, 'base64url');
  if (encoded.length <= 28 || encoded.toString('base64url') !== token) {
    throw new Error('Invalid review reference.');
  }
  const decipher = createDecipheriv('aes-256-gcm', config.key, encoded.subarray(0, 12))
    .setAAD(purpose(type)).setAuthTag(encoded.subarray(12, 28));
  const value = JSON.parse(Buffer.concat([decipher.update(encoded.subarray(28)), decipher.final()]));
  if (value.actor !== actor || value.installation !== config.installation || value.mode !== config.mode
      || value.projectKey !== config.projectKey
      || Boolean(value.allProjects) !== Boolean(config.allProjects)
      || value.expiresAt <= now) {
    throw new Error('Review reference expired or unavailable.');
  }
  return value;
}

/** One Jira component names the changed service when the ticket declares none. */
function componentService(issue) {
  const components = issue?.fields?.components;
  if (!Array.isArray(components) || components.length !== 1) return undefined;
  const name = components[0]?.name;
  return typeof name === 'string' && /^[a-z0-9][a-z0-9._:\- ]{2,63}$/iu.test(name.trim())
    ? name.trim().toLowerCase().replace(/\s+/gu, '-') : undefined;
}

/**
 * The published title names the service as whole words: "Settlement runbook"
 * names settlement, but "Settlement-archive runbook" does not.
 */
function titleNamesService(title, service) {
  if (typeof service !== 'string' || !service) return false;
  const words = String(title ?? '').toLowerCase().split(/[^a-z0-9._:-]+/u)
    .map(word => word.replace(/[.:]+$/u, '')).filter(Boolean);
  if (words.includes(service)) return true;
  const parts = service.split(/[-_]+/u).filter(Boolean);
  return parts.length > 1 && words.some((_, start) => words.slice(start, start + parts.length).join('-') === parts.join('-'));
}

function declaredModelService(text) {
  const declarations = text.split('\n').filter(line => /^service(?: (?:name|id))?\s*:/iu.test(line));
  if (!declarations.length) return undefined;
  return declarations.length === 1
    ? declarations[0].match(/^service(?: (?:name|id))?\s*:\s*([a-z0-9][a-z0-9._:-]{2,63})$/iu)?.[1]?.toLowerCase() ?? null
    : null;
}

// Ordinary change tickets and runbooks fit; larger sources still ask for a narrower review.
const evidenceBounds = { jira: { lines: 40, chars: 4000 }, guide: { lines: 80, chars: 10000 } };

/** Jira text a review may quote: Confluence page references are withheld, other links stay. */
function reviewJiraText(issue) {
  return jiraDescriptionForEvidence(issue, { keepExternalLinks: true });
}

function boundedEvidence(text, { lines, chars } = evidenceBounds.jira) {
  return text.split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean).slice(0, lines).join('\n').slice(0, chars);
}

function ticketReviewHold(issue) {
  const decision = ticketDecision(issue);
  return decision && (decision.question ?? 'Jira declares no documentation impact for this change.');
}

function evidence(config, { issue, page, source, catalogueProof }, { forSuggestion = false } = {}) {
  const { mode } = config;
  const body = page.body.storage.value;
  const jira = reviewJiraText(issue);
  const needsCompletion = mode === 'draft' && needsBatchCompletion(jira, body);
  const description = issue.fields?.description;
  const published = readPublishedBlocks(body, { includeContext: true });
  const wholeText = text => text.split(/\r?\n/).map(line => line.trim()).filter(Boolean).join('\n');
  const guide = wholeText(published.blocks.map(block => block.text).join('\n'));
  const ticket = wholeText(jira);
  const ticketService = declaredModelService(ticket);
  const guideService = declaredModelService(guide);
  // A declared service wins; otherwise one Jira component may name it, and the guide's title may corroborate it.
  const serviceId = ticketService === undefined ? componentService(issue) : ticketService;
  const guideMatches = guideService === undefined ? titleNamesService(page.title, serviceId) : guideService === serviceId;
  let question;
  const hold = mode === 'draft' ? ticketReviewHold(issue) : null;
  if (hold) question = hold;
  else if (needsCompletion) question = batchCompletionQuestion;
  else if (published.gaps.length || !ticket || !guide || boundedEvidence(ticket) !== ticket ||
      boundedEvidence(guide, evidenceBounds.guide) !== guide || pageReferenceAdfBlocks(issue).size ||
      containsUnverifiedPageReference(typeof description === 'string' ? description : adfToText(description))) {
    question = replacementQuestions.baseline_unavailable;
  } else if (!catalogueProof && (isProjectMode(config) || ticketService !== undefined || guideService !== undefined) &&
      (!serviceId || !guideMatches)) {
    question = 'Which published evidence connects this guide to the service changed in Jira?';
  } else if (mode === 'draft') {
    question = endpointRegionQuestion(jira, published.blocks);
  }
  return {
    mode: question ? 'question' : mode,
    ...(question ? { question } : {}),
    source, jira: boundedEvidence(ticket), confluence: boundedEvidence(guide, evidenceBounds.guide),
    ...(forSuggestion && !question ? { impact: reviewImpact(issue, {
      jira: ticket, body, blocks: published.blocks, title: page.title, pageVersion: source.pageVersion,
      catalogueProof, analysis: config.discoveryAnalysis,
    }) } : {}),
    ...(catalogueProof ? { catalogue: {
      service: catalogueProof.service,
      section: catalogueProof.section,
      quote: catalogueProof.quote,
    } } : {}),
  };
}

function draftFrom(input, evidence) {
  if (evidence.mode === 'question') throw new ReviewQuestionOnly(evidence.question);
  const { jiraQuote, before, after } = input ?? {};
  const texts = [jiraQuote, before, after];
  if (texts.some(text => typeof text !== 'string' || !text.trim() || Buffer.byteLength(text) > 700)
      || !evidence.jira.includes(jiraQuote) || !evidence.confluence.includes(before)
      || before.trim() === after.trim()) throw new Error('A replacement and literal source quotes are required.');
  return { jiraQuote, before, after, ...(evidence.catalogue ? { catalogueQuote: evidence.catalogue.quote } : {}) };
}

function replacementProof(draft, jira, body, context) {
  const batchStatus = batchReplacementStatus(draft, jira, body);
  if (batchStatus && batchStatus !== 'qualified') return { reason: batchStatus };
  const endpointStatus = endpointReplacementStatus(draft, jira);
  if (endpointStatus && endpointStatus !== 'qualified') return { reason: endpointStatus };
  const flagStatus = batchStatus || endpointStatus ? null : flagReplacementStatus(draft, jira);
  if (flagStatus && flagStatus !== 'qualified') return { reason: flagStatus };
  const procedureStatus = batchStatus || endpointStatus || flagStatus ? null : procedureReplacementStatus(draft, jira);
  if (procedureStatus && procedureStatus !== 'qualified') return { reason: procedureStatus };
  const scopedFamily = batchStatus || endpointStatus || flagStatus || procedureStatus ? null
    : scopedSettingReplacementFamily(draft, jira);
  const orderedInstruction = procedureStatus === 'qualified';
  const operational = context && !batchStatus && !endpointStatus && !flagStatus && !procedureStatus && !scopedFamily &&
      !scopedSettingDeclaration(jira)
    ? scopedOperationalReplacement(draft, context.settingSource, context.catalogueProof) : null;
  const baselineReason = batchStatus ? 'batch_completion_unverified'
    : endpointStatus ? 'endpoint_passage_unverified'
      : flagStatus ? 'flag_scope_unverified'
        : orderedInstruction ? 'procedure_prerequisite_unverified'
          : scopedFamily ? 'scoped_setting_unverified' : 'baseline_unavailable';
  return {
    family: batchStatus ? 'batch' : endpointStatus ? 'endpoint' : flagStatus ? 'flag' : procedureStatus ? 'procedure' : scopedFamily ?? (operational ? 'operational_instruction' : null),
    operational,
    scopedFamily,
    orderedInstruction,
    literalInstruction: flagStatus === 'qualified' || Boolean(scopedFamily || operational),
    anchoredInstruction: Boolean(operational),
    preserveRemainingInstructions: orderedInstruction || flagStatus === 'qualified' || Boolean(scopedFamily || operational) || Boolean(draft.catalogueQuote) ||
      endpointStatus === 'qualified' ||
      (batchStatus === 'qualified' && (hasDeclaredBatchStart(jira) || hasCurrentBatchDateCondition(draft.after))),
    baselineReason,
  };
}

function scopedSource({ issue, page }) {
  return { description: issue.fields?.description, summary: issue.fields?.summary, title: page.title };
}

function scopedProposalSnapshot(sources) {
  const { catalogueProof } = sources;
  const settingSource = scopedSource(sources);
  return [settingSource, sources.page.body.storage.value,
    ...(explicitOperationalDeclarations(settingSource.description).length > 1 ? [catalogueProof?.operationScope] : []),
    catalogueProof?.title, catalogueProof?.sectionPath, catalogueProof?.references];
}

function regionalCacheProposal(sources) {
  const jira = reviewJiraText(sources.issue);
  const setting = assessScopedSetting(jira, sources.page.body.storage.value, scopedSource(sources));
  if (setting?.family !== 'configuration' || setting.aligned) return null;
  const proposal = { jiraQuote: setting.jiraQuote, before: setting.blocks[0].text, after: setting.replacement };
  return Object.values(proposal).every(text => Buffer.byteLength(text) <= 700) ? proposal : null;
}

// Corrections a single Jira declaration fixes by itself, checked exactly like a model proposal.
// The regional cache rule only replaces an abstention. The flag and drain rules also replace a
// proposal that failed its checks: the model's text never reaches a draft, only the exact rule does.
function sourceRuleProposals(sources, modelAbstained) {
  const jira = reviewJiraText(sources.issue);
  const { blocks } = readPublishedBlocks(sources.page.body.storage.value, { includeContext: true });
  const fits = proposal => proposal && Object.values(proposal).every(text => Buffer.byteLength(text) <= 700);
  return [modelAbstained ? regionalCacheProposal(sources) : null,
    flagRuleProposal(jira, blocks), procedureRuleProposal(jira, blocks)].filter(fits);
}

function evaluateDraft(draft, sources) {
  const jira = reviewJiraText(sources.issue);
  const body = sources.page.body.storage.value;
  const proof = replacementProof(draft, jira, body, {
    settingSource: scopedSource(sources), catalogueProof: sources.catalogueProof,
  });
  if (proof.reason) return { question: replacementQuestions[proof.reason] };
  const { blocks } = readPublishedBlocks(body, { includeContext: true });
  if (proof.scopedFamily) {
    const setting = assessScopedSetting(jira, body, scopedSource(sources));
    if (setting?.family !== proof.scopedFamily ||
        setting.blocks[0].text !== draft.before || setting.replacement !== draft.after) {
      return { question: replacementQuestions[proof.baselineReason] };
    }
  }
  const matches = blocks.filter(block => block.text === draft.before);
  const block = matches.length === 1 && matches[0];
  const nominal = /^(?:normal (?:operations|recovery|restarts?)|standard (?:operations|recovery)|(?:ledger|batch) operator checks|operator checks?)$/iu;
  const normalInstruction = block && ['paragraph', 'list_item'].includes(block.kind) && !block.table &&
    block.section.length && block.section.every(heading => nominal.test(heading));
  const calendarInstruction = block && proof.family === 'batch' && isCalendarBatchReplacement(draft, jira, block);
  if (proof.operational && !anchoredOperationalPassage(body, draft.before, proof.operational)) {
    return { question: replacementQuestions[proof.baselineReason] };
  }
  if (!proof.operational && !proof.scopedFamily && !calendarInstruction && (!normalInstruction || !proof.family ||
      (proof.family === 'batch' && !isModelBatchReplacement(draft, jira)) ||
      (proof.family === 'flag' && hasUnresolvedFlagInstruction(blocks, block)) ||
      (proof.family === 'endpoint' && !/^(?:send|call|use|request|invoke|route)\b/iu.test(draft.before)))) {
    return { question: replacementQuestions[proof.baselineReason] };
  }
  const review = preparePublicationReview(body, draft, jira, proof);
  if (!review) return { question: replacementQuestions[proof.baselineReason] };
  return {
    verification: { ...review.baseline, reviewedScopeVersion: 1 },
    impact: {
      family: proof.family, passage: review.passage, retained: review.retained,
      ...(proof.operational ? { scope: proof.operational.scope, declaredState: 'deployed' } : {}),
    },
  };
}

function digest(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function sourceDigest(config, actor, source) {
  const identity = [config.installation, actor, source.issueKey, source.pageId,
    source.jiraUpdated, source.pageVersion];
  if (source.catalogue) identity.push(source.catalogue.pageId, source.catalogue.pageVersion, source.catalogue.digest);
  return digest(identity);
}

function draftKey(config, actor, source) {
  return 'review:v1:' + sourceDigest(config, actor, source);
}

function publicationIndexKey(config, actor, source) {
  return 'review:publication-index:v1:' + sourceDigest(config, actor, source);
}

function matchesResolution(record, actor, proof) {
  return record?.schemaVersion === 1 && record.status === 'resolved_verified' && record.actor === actor
    && Number.isSafeInteger(record.confirmedAt) && isDeepStrictEqual(record.proof, proof);
}

function displayResolution(record, versions) {
  return { ...versions, status: 'resolved_verified', confirmedAt: record.confirmedAt };
}

function displayDraft({ source, draft, expiresAt, amended }, impact) {
  return { source, draft, expiresAt, impact, ...(amended ? { amended } : {}) };
}

function assertReviewSource(current, expected) {
  assertViewedSource(current, expected);
  if (!isDeepStrictEqual(current.catalogue, expected.catalogue)) throw new ReviewSourceUnavailable();
}

export function createReview({ readSources, readCatalogue, readCatalogueAdf, storage, signChannel, publish, now = Date.now }) {
  async function currentSources(config, viewed, allowNewerPublication = false) {
    if (!isReviewTarget(config, viewed) || !Number.isSafeInteger(viewed?.pageVersion) ||
        viewed.pageVersion < 1 ||
        (viewed.catalogue?.pageId ?? null) !== (config.cataloguePageId ?? null)) {
      throw new ReviewSourceUnavailable('viewed_source');
    }
    let stage = 'source_read';
    try {
      const current = await readSources(viewed.issueKey, viewed.pageId);
      const expected = allowNewerPublication && current.source.pageVersion >= viewed.pageVersion
        ? { ...viewed, pageVersion: current.source.pageVersion }
        : viewed;
      stage = 'viewed_source';
      assertViewedSource(current.source, expected);
      if (!config.cataloguePageId) return current;
      stage = 'catalogue_read';
      const pageId = config.cataloguePageId;
      let catalogue = await readCatalogue(pageId, config.issueKey);
      stage = 'catalogue_origin';
      const siteId = verifiedCatalogueOrigin(current, catalogue);
      if (!siteId) throw new ReviewSourceUnavailable();
      if (readCatalogueAdf && inspectCatalogue(catalogue, { pageId, siteId }).nativeLinksUnverified) {
        stage = 'catalogue_adf_read';
        const alternate = await readCatalogueAdf(pageId);
        stage = 'catalogue_adf_verify';
        catalogue = attachCatalogueAdf(catalogue, alternate, siteId);
      }
      stage = 'catalogue_proof';
      const proof = verifiedCatalogueProof(current, catalogue, config.cataloguePageId);
      if (!proof) throw new ReviewSourceUnavailable();
      stage = 'catalogue_snapshot';
      if (!isDeepStrictEqual(proof.snapshot, viewed.catalogue)) throw new ReviewSourceUnavailable();
      return { ...current, source: { ...current.source, catalogue: proof.snapshot }, catalogueProof: proof };
    } catch (error) {
      throw new ReviewSourceUnavailable(stage, error?.status);
    }
  }

  async function currentEvidence(config, viewed) {
    return evidence(config, await currentSources(config, viewed));
  }

  async function alignmentEvidence(config, actor, viewed) {
    const sources = await currentSources(config, viewed);
    const current = evidence(config, sources);
    const { source, catalogue } = current;
    if (current.mode === 'question') return { question: current.question ?? alignmentQuestion };
    if (nonCurrentGuideTitle.test(sources.page.title ?? '')) return { question: alignmentQuestion };
    const declared = declaredModelService(current.jira);
    const service = declared === undefined ? componentService(sources.issue) : declared;
    const guideService = declaredModelService(current.confluence);
    if (!service || (guideService !== undefined && guideService !== service)) return { question: alignmentQuestion };
    const alignment = assessInitialAlignment(reviewJiraText(sources.issue), sources.page.body.storage.value,
      scopedSource(sources));
    if (!alignment) return { question: alignmentQuestion };
    const review = {
      source, ...alignment,
      ...(catalogue ? { catalogue: { section: catalogue.section, quote: catalogue.quote } } : {}),
    };
    const reviewDigest = digest(review);
    return { review, reviewDigest, key: 'review:alignment:v1:' + sourceDigest(config, actor, source) };
  }

  async function authorizedProposal(config, actor, viewed, confirmation) {
    const incoming = unseal(config, actor, 'confirmation', confirmation, now());
    const sources = await currentSources(config, viewed);
    const current = evidence(config, sources);
    assertReviewSource(current.source, incoming.source);
    if (incoming.scopedProofDigest && incoming.scopedProofDigest !== digest(scopedProposalSnapshot(sources))) {
      throw new ReviewSourceUnavailable();
    }
    return { incoming, sources, current };
  }

  function draftPreview(config, incoming, draft, impact) {
    const originalAfterDigest = incoming.originalAfterDigest ?? digest(incoming.draft.after);
    return {
      source: incoming.source,
      draft, impact,
      ...(originalAfterDigest !== digest(draft.after) ? { amended: true } : {}),
      confirmation: seal(config.key, 'confirmation', { ...incoming, originalAfterDigest, draft }),
    };
  }

  async function currentDecision(config, actor, source, proposalId) {
    const prefix = draftKey(config, actor, source);
    // Each rejection opens a new slot for a different session. Approval and
    // rejection of the same session compete on one create-only key.
    for (let revision = 0; ; revision++) {
      const key = revision === 0 ? prefix : prefix + ':' + revision;
      const record = await storage.get(key);
      if (record?.status !== 'proposal_rejected' || record.proposalId === proposalId) return { key, record };
    }
  }

  async function recordDecision(config, actor, source, candidate, matches) {
    const { key, record } = await currentDecision(config, actor, source, candidate.proposalId);
    if (matches(record)) return record;
    if (record) throw new ReviewDecisionConflict();
    try {
      await storage.putNew(key, candidate);
      return candidate;
    } catch (error) {
      // Read back a concurrent decision or a write with a lost response.
      const winner = await storage.get(key);
      if (matches(winner)) return winner;
      if (winner) throw new ReviewDecisionConflict();
      throw error;
    }
  }

  function channel(session) {
    return 'driftsignal-rovo-' + session.id;
  }

  function claims(session) {
    return { session: session.id, installation: session.installation, actor: session.actor };
  }

  async function publicationSources(config, actor, viewed, reviewedVersion) {
    if (config?.mode === 'question') throw new ReviewQuestionOnly();
    const current = await currentSources(config, viewed, true);
    return publicationFromSource(config, actor, current, reviewedVersion);
  }

  function publicationFromSource(config, actor, current, reviewedVersion) {
    const { source } = current;
    if (!Number.isSafeInteger(reviewedVersion) || reviewedVersion < 1 || reviewedVersion > source.pageVersion) {
      throw new Error('Choose a valid reviewed page version.');
    }
    const hold = ticketReviewHold(current.issue);
    if (hold) throw new ReviewQuestionOnly(hold);
    const jira = reviewJiraText(current.issue);
    const body = current.page.body.storage.value;
    if (needsBatchCompletion(jira, body)) throw new ReviewQuestionOnly(batchCompletionQuestion);
    const reviewed = { ...source, pageVersion: reviewedVersion };
    const versions = {
      reviewedVersion, publishedVersion: source.pageVersion,
      ...(source.catalogue ? { catalogueVersion: source.catalogue.pageVersion } : {}),
    };
    const settingSource = scopedSource(current);
    const operations = current.catalogueProof ? explicitOperationalDeclarations(settingSource.description) : [];
    const snapshot = operations.length
      ? [jira, body, settingSource, current.catalogueProof.title, current.catalogueProof.sectionPath,
        current.catalogueProof.references, ...(operations.length > 1 ? [current.catalogueProof.operationScope] : [])]
      : scopedSettingDeclaration(jira)
        ? [jira, body, settingSource.title, hasScopedJiraFormat(settingSource.description)] : [jira, body];
    return {
      versions, jira, body, settingSource, catalogueProof: current.catalogueProof,
      proof: { reviewed, published: source, contentDigest: digest(snapshot) },
      resolutionKey: 'review:resolution:v1:' + sourceDigest(config, actor, reviewed),
    };
  }

  // Lets Confluence readers see that the page was verified. Best effort: the
  // attestation above is the record of the decision.
  async function notePageVerification(published, confirmedAt) {
    try {
      await storage.notePageVerification?.(published, confirmedAt);
    } catch {}
  }

  async function indexVerifiedPublication(config, actor, { proof, versions }) {
    const key = publicationIndexKey(config, actor, proof.published);
    if (await storage.get(key)) return;
    try {
      // This record only locates the attestation; it cannot confirm a page.
      await storage.putNewResolution(key, { reviewedVersion: versions.reviewedVersion });
    } catch (error) {
      if (!await storage.get(key)) throw error;
    }
  }

  async function reviewPublication(config, actor, publication) {
    const { reviewed, published } = publication.proof;
    const { record: saved } = await currentDecision(config, actor, reviewed);
    if (!(saved?.expiresAt > now()) || !isDeepStrictEqual(saved.source, reviewed)) {
      return { status: 'draft_unavailable' };
    }
    if (typeof saved.draft?.jiraQuote !== 'string' ||
        !boundedEvidence(publication.jira).includes(saved.draft.jiraQuote) ||
        saved.draft.catalogueQuote !== publication.catalogueProof?.quote) {
      throw new ReviewSourceUnavailable();
    }
    const proof = replacementProof(saved.draft, publication.jira, undefined, publication);
    if (proof.reason) return { status: 'insufficient_evidence', reasons: [proof.reason], findings: [] };
    if (saved.verification?.reviewedScopeVersion !== 1 ||
        (proof.preserveRemainingInstructions && !Array.isArray(saved.verification?.remainingInstructions)) ||
        (proof.literalInstruction && saved.verification?.literalInstruction !== true) ||
        (proof.orderedInstruction && typeof saved.verification?.procedureSequence !== 'string') ||
        (proof.anchoredInstruction !== (typeof saved.verification?.anchoredSequence === 'string'))) {
      return { status: 'insufficient_evidence', reasons: ['baseline_unavailable'], findings: [] };
    }
    if (published.pageVersion === reviewed.pageVersion) return { status: 'awaiting_publication' };
    const report = reviewPublishedReplacement(publication.body, saved.draft, saved.verification);
    if (proof.scopedFamily && report.status === 'ready_for_human_confirmation') {
      const setting = assessScopedSetting(publication.jira, publication.body, publication.settingSource);
      if (setting?.family !== proof.scopedFamily || !setting.aligned || setting.replacement !== saved.draft.after) {
        return { ...report, status: 'insufficient_evidence', reasons: ['scoped_setting_unverified'] };
      }
    }
    return report;
  }

  return {
    currentEvidence,
    issueSelection(config, actor, source, narrative) {
      if (!isProjectMode(config)) throw new ReviewSourceUnavailable();
      configForCase(config, source);
      if (typeof source.jiraUpdated !== 'string' || !source.jiraUpdated.trim() ||
          !Number.isSafeInteger(source.pageVersion) || source.pageVersion < 1) throw new ReviewSourceUnavailable();
      const selection = { ...tokenIdentity(config, actor), source, expiresAt: now() + SESSION_MS };
      const discoveryAnalysis = captureReviewAnalysis(narrative);
      if (discoveryAnalysis.length) {
        const withAnalysis = seal(config.key, 'selection', { ...selection, discoveryAnalysis });
        if (withAnalysis.length <= MAX_TOKEN) return withAnalysis;
      }
      return seal(config.key, 'selection', selection);
    },
    configForPanel(config, actor, viewed) {
      if (!isProjectMode(config)) return config;
      try {
        const { source, discoveryAnalysis } = unseal(config, actor, 'selection', viewed?.reviewSelection, now());
        assertReviewSource(source, viewed);
        return { ...configForCase(config, source), ...(discoveryAnalysis ? { discoveryAnalysis } : {}) };
      } catch {
        throw new ReviewSourceUnavailable('panel_selection');
      }
    },
    async checkAlignment(config, actor, viewed) {
      const { question, review, reviewDigest, key } = await alignmentEvidence(config, actor, viewed);
      if (question) return { question };
      const saved = await storage.get(key);
      if (saved?.schemaVersion === 1 && saved.actor === actor && saved.reviewDigest === reviewDigest &&
          Number.isSafeInteger(saved.confirmedAt)) return { ...review, confirmedAt: saved.confirmedAt };
      return {
        ...review,
        confirmation: seal(config.key, 'alignment', {
          ...tokenIdentity(config, actor), reviewDigest, expiresAt: now() + SESSION_MS,
        }),
      };
    },
    async confirmAlignment(config, actor, viewed, confirmation) {
      const incoming = unseal(config, actor, 'alignment', confirmation, now());
      const { question, review, reviewDigest, key } = await alignmentEvidence(config, actor, viewed);
      if (question || reviewDigest !== incoming.reviewDigest) throw new ReviewSourceUnavailable();
      const record = { schemaVersion: 1, actor, reviewDigest, confirmedAt: now() };
      const matches = saved => saved?.schemaVersion === 1 && saved.actor === actor &&
        saved.reviewDigest === reviewDigest && Number.isSafeInteger(saved.confirmedAt);
      const saved = await storage.get(key);
      if (matches(saved)) return { ...review, confirmedAt: saved.confirmedAt };
      if (saved) throw new ReviewSourceUnavailable();
      try {
        await storage.putNewResolution(key, record);
        return { ...review, confirmedAt: record.confirmedAt };
      } catch (error) {
        const winner = await storage.get(key);
        if (matches(winner)) return { ...review, confirmedAt: winner.confirmedAt };
        throw error;
      }
    },
    async suggest(config, actor, viewed, propose, reportOutcome) {
      const finish = (outcome, result) => {
        reportOutcome?.(outcome);
        return result;
      };
      const sources = await currentSources(config, viewed);
      const initial = evidence(config, sources, { forSuggestion: true });
      const fallback = { question: replacementQuestions.baseline_unavailable };
      if (initial.mode === 'question') {
        return finish('initial_source_gate', { question: initial.question ?? fallback.question });
      }

      const { jira, confluence } = initial;
      // Only verified excerpt text crosses the model boundary. Never send selection or confirmation tokens.
      let proposal;
      let unavailable = false;
      try {
        proposal = await propose({ jira, confluence, impact: initial.impact, ...(initial.catalogue ? { catalogue: initial.catalogue } : {}) });
      } catch {
        unavailable = true;
      }
      const latest = await currentSources(config, viewed);
      if (unavailable) return finish('model_unavailable', { unavailable: true });
      const current = evidence(config, latest);
      if (current.mode === 'question') {
        return finish('refreshed_source_gate', { question: current.question ?? fallback.question });
      }
      const unchangedSources = isDeepStrictEqual(scopedProposalSnapshot(sources), scopedProposalSnapshot(latest));
      // One proposal, checked exactly as before: literal quotes, a real change, then the family rules.
      const attempt = (candidate, byRule) => {
        const jiraQuote = sourceQuote(jira, candidate.jiraQuote);
        const before = sourceQuote(confluence, candidate.before);
        if (!jiraQuote || !before || !current.jira.includes(jiraQuote) || !current.confluence.includes(before)) {
          return { outcome: 'literal_quote_mismatch', result: fallback };
        }
        if (sourceQuote(before.trim(), candidate.after.trim()) === before.trim()) {
          return { outcome: 'unchanged_proposal', result: fallback };
        }
        const draft = draftFrom({ ...candidate, jiraQuote, before }, current);
        const { question, impact } = evaluateDraft(draft, latest);
        if (question) return { outcome: 'replacement_unverified', result: { question } };
        if (impact.scope && !unchangedSources) throw new ReviewSourceUnavailable();
        const preview = draftPreview(config, {
          ...tokenIdentity(config, actor), id: randomUUID(), source: current.source,
          expiresAt: now() + SESSION_MS, draft,
          ...(byRule || impact.scope ? { scopedProofDigest: digest(scopedProposalSnapshot(latest)) } : {}),
        }, draft, impact);
        return { ready: true, outcome: byRule ? 'preview_ready_source_rule' : 'preview_ready',
          result: byRule ? { ...preview, proposedBy: 'source_rule' } : preview };
      };
      const modelAttempt = proposal ? attempt(proposal, false) : { outcome: 'model_abstained', result: fallback };
      if (modelAttempt.ready) return finish(modelAttempt.outcome, modelAttempt.result);
      if (unchangedSources) {
        for (const rule of sourceRuleProposals(latest, !proposal)) {
          let ruled;
          try {
            ruled = attempt(rule, true);
          } catch (error) {
            if (error instanceof ReviewSourceUnavailable) throw error;
            continue;
          }
          if (ruled.ready) return finish(ruled.outcome, ruled.result);
        }
      }
      return finish(modelAttempt.outcome, modelAttempt.result);
    },
    async start(config, actor, viewed) {
      const { source, mode, question } = await currentEvidence(config, viewed);
      const session = {
        ...tokenIdentity(config, actor), id: randomUUID(), source, expiresAt: now() + SESSION_MS,
        ...(question ? { question } : {}),
      };
      const reference = seal(config.key, 'case', session);
      if (mode === 'question') return { mode, reference, ...(question ? { question } : {}) };
      return {
        mode,
        reference,
        channel: channel(session),
        subscriptionToken: await signChannel(channel(session), claims(session), 'subscribe'),
      };
    },
    async readEvidence(config, actor, reference) {
      const session = unseal(config, actor, 'case', reference, now());
      const current = await currentEvidence(configForCase(config, session.source), session.source);
      return session.question ? { ...current, mode: 'question', question: session.question } : current;
    },
    async prepare(config, actor, input) {
      const session = unseal(config, actor, 'case', input?.reference, now());
      const selected = configForCase(config, session.source);
      const sources = await currentSources(selected, session.source);
      if (session.question) throw new ReviewQuestionOnly(session.question);
      const draft = draftFrom(input, evidence(selected, sources));
      const { question, impact } = evaluateDraft(draft, sources);
      const proposal = seal(config.key, 'proposal', {
        ...session, ...(question ? { question } : { draft }),
        ...(impact?.scope ? { scopedProofDigest: digest(scopedProposalSnapshot(sources)) } : {}),
      });
      const token = await signChannel(channel(session), claims(session), 'publish');
      await publish(channel(session), { proposal }, token);
      return question;
    },
    async preview(config, actor, viewed, proposal) {
      const incoming = unseal(config, actor, 'proposal', proposal, now());
      const sources = await currentSources(config, viewed);
      const current = evidence(config, sources);
      assertReviewSource(current.source, incoming.source);
      if (incoming.scopedProofDigest && incoming.scopedProofDigest !== digest(scopedProposalSnapshot(sources))) {
        throw new ReviewSourceUnavailable();
      }
      if (current.question || incoming.question) return { question: current.question ?? incoming.question };
      const draft = draftFrom(incoming.draft, current);
      const { question, impact } = evaluateDraft(draft, sources);
      return question ? { question } : draftPreview(config, incoming, draft, impact);
    },
    async amend(config, actor, viewed, confirmation, after) {
      const { incoming, current, sources } = await authorizedProposal(config, actor, viewed, confirmation);
      const draft = draftFrom({ ...incoming.draft, after }, current);
      const { question, impact } = evaluateDraft(draft, sources);
      if (question) throw new ReviewQuestionOnly(question);
      return draftPreview(config, incoming, draft, impact);
    },
    async save(config, actor, viewed, confirmation, displayedDraft) {
      const { incoming, sources, current } = await authorizedProposal(config, actor, viewed, confirmation);
      const draft = draftFrom(incoming.draft, current);
      if (!isDeepStrictEqual(displayedDraft, draft)) throw new Error('Review the exact proposed text first.');

      const { verification, question, impact } = evaluateDraft(draft, sources);
      if (question) throw new ReviewQuestionOnly(question);
      const amended = Boolean(incoming.originalAfterDigest && incoming.originalAfterDigest !== digest(draft.after));
      const record = { source: current.source, proposalId: incoming.id, draft, amended, verification, expiresAt: now() + DRAFT_MS };
      const saved = await recordDecision(config, actor, current.source, record, existing =>
        existing?.expiresAt > now() && isDeepStrictEqual(existing.source, current.source)
        && isDeepStrictEqual(existing.draft, draft) && Boolean(existing.amended) === amended &&
        (!verification.anchoredSequence || isDeepStrictEqual(existing.verification, verification)));
      return displayDraft(saved, impact);
    },
    async reject(config, actor, viewed, confirmation) {
      const { incoming, current } = await authorizedProposal(config, actor, viewed, confirmation);
      draftFrom(incoming.draft, current);
      const record = { status: 'proposal_rejected', proposalId: incoming.id, rejectedAt: now() };
      const decision = await recordDecision(config, actor, current.source, record, existing =>
        existing?.status === record.status && existing.proposalId === record.proposalId);
      return { status: decision.status, rejectedAt: decision.rejectedAt };
    },
    async load(config, actor, viewed) {
      const sources = await currentSources(config, viewed);
      const current = evidence(config, sources);
      const { source } = current;
      if (current.mode === 'question') return null;
      const { record: saved } = await currentDecision(config, actor, source);
      if (!(saved?.expiresAt > now()) || !isDeepStrictEqual(saved.source, source)) return null;
      const draft = draftFrom(saved.draft, current);
      const { question, impact, verification } = evaluateDraft(draft, sources);
      if (question || (verification.anchoredSequence && !isDeepStrictEqual(saved.verification, verification))) return null;
      return displayDraft({ ...saved, draft }, impact);
    },
    async loadPublicationConfirmation(config, actor, viewed) {
      if (config?.mode === 'question') return null;
      const current = await currentSources(config, viewed);
      const index = await storage.get(publicationIndexKey(config, actor, current.source));
      const version = index?.reviewedVersion;
      if (!Number.isSafeInteger(version) || version < 1 || version >= current.source.pageVersion) return null;
      const { versions, proof, resolutionKey } = publicationFromSource(config, actor, current, version);
      const confirmed = await storage.get(resolutionKey);
      return matchesResolution(confirmed, actor, proof) ? displayResolution(confirmed, versions) : null;
    },
    async recheck(config, actor, viewed, reviewedVersion = viewed?.pageVersion) {
      const publication = await publicationSources(config, actor, viewed, reviewedVersion);
      const { versions, proof, resolutionKey } = publication;
      if (versions.publishedVersion > reviewedVersion) {
        const confirmed = await storage.get(resolutionKey);
        if (confirmed) {
          if (!matchesResolution(confirmed, actor, proof)) return { ...versions, status: 'confirmation_stale' };
          await indexVerifiedPublication(config, actor, publication);
          return displayResolution(confirmed, versions);
        }
      }
      const review = await reviewPublication(config, actor, publication);
      if (review.status !== 'ready_for_human_confirmation') return { ...versions, ...review };
      const verificationToken = seal(config.key, 'publication', {
        ...tokenIdentity(config, actor), proof,
        reviewDigest: digest(review), expiresAt: now() + SESSION_MS,
      });
      return { ...versions, ...review, verificationToken };
    },
    async confirmPublication(config, actor, viewed, verificationToken) {
      if (config?.mode === 'question') throw new ReviewQuestionOnly();
      const incoming = unseal(config, actor, 'publication', verificationToken, now());
      const publication = await publicationSources(config, actor, viewed, incoming.proof.reviewed.pageVersion);
      const { proof, versions, resolutionKey } = publication;
      if (!isDeepStrictEqual(proof, incoming.proof)) throw new ReviewSourceUnavailable();

      const matches = record => matchesResolution(record, actor, proof) && record.reviewDigest === incoming.reviewDigest;
      const existing = await storage.get(resolutionKey);
      if (existing) {
        if (!matches(existing)) throw new ReviewSourceUnavailable();
        await indexVerifiedPublication(config, actor, publication);
        return displayResolution(existing, versions);
      }
      const review = await reviewPublication(config, actor, publication);
      if (review.status !== 'ready_for_human_confirmation' || digest(review) !== incoming.reviewDigest) {
        throw new ReviewSourceUnavailable();
      }
      const record = {
        schemaVersion: 1, status: 'resolved_verified', actor, proof,
        reviewDigest: incoming.reviewDigest, confirmedAt: now(),
      };
      try {
        await storage.putNewResolution(resolutionKey, record);
      } catch (error) {
        const winner = await storage.get(resolutionKey);
        if (!matches(winner)) throw error;
        await indexVerifiedPublication(config, actor, publication);
        await notePageVerification(proof.published, winner.confirmedAt);
        return displayResolution(winner, versions);
      }
      await indexVerifiedPublication(config, actor, publication);
      await notePageVerification(proof.published, record.confirmedAt);
      return displayResolution(record, versions);
    },
  };
}
