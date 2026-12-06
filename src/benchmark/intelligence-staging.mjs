import { createHash, randomBytes } from 'node:crypto';
import { htmlToPlainText } from '../core.mjs';
import { inspectCatalogue } from '../discovery/catalogue-link.mjs';
import { profileJiraChange } from '../discovery/change-profiler.mjs';
import { createNarrativeProposer } from '../discovery/narrative-forge.mjs';
import { addNarrativeQueries, profileNarrative } from '../discovery/narrative-profile.mjs';
import { planDiscoveryQueries } from '../discovery/query-planner.mjs';
import { automaticReviews } from '../investigation/automatic-review.mjs';
import { captureReviewAnalysis } from '../investigation/review-impact.mjs';
import { runInvestigation } from '../investigation/run-investigation.mjs';
import { ticketDecision } from '../investigation/ticket-decision.mjs';
import { proposeModelDraft } from '../rovo/model-draft.mjs';
import { createRovoTrial, trialActor } from '../rovo/trial.mjs';

const corpusSha256 = 'fb49ae49fe08dd341ea74f89ecd9181d81af4b996d4b8242a7adbedf1a619abc';
const origin = 'https://synthetic.atlassian.net';
const maxCqlCalls = 4;
const maxDirectLinks = 2;
const readBudget = 10;
const searchLimit = 50;
const jiraUpdated = '2026-12-03T00:00:00.000Z';

function configuration(app, context, env) {
  const installation = app?.installationAri?.installationId;
  const candidateSha = env.DRIFTSIGNAL_INTELLIGENCE_COMMIT;
  const model = env.DRIFTSIGNAL_INTELLIGENCE_DISCOVERY_MODEL?.trim();
  const reviewModel = env.DRIFTSIGNAL_INTELLIGENCE_REVIEW_MODEL?.trim();
  if (app?.environmentType !== 'STAGING' || !installation || !model || !reviewModel ||
      installation !== env.DRIFTSIGNAL_INTELLIGENCE_INSTALLATION ||
      typeof context?.accountId !== 'string' || context.extension?.issue?.key !== 'DSSTG-22' ||
      !/^[a-f0-9]{40}$/.test(candidateSha ?? '')) return null;
  const actor = trialActor(context);
  if (actor !== env.DRIFTSIGNAL_INTELLIGENCE_ACTOR) return null;
  return { actor, installation, metadata: { schemaVersion: 1, corpusSha256, candidateSha, model, reviewModel,
    appVersion: app.appVersion, comparison: 'candidate_passages' } };
}

function fixture(payload) {
  const { corpus, id } = payload;
  if (typeof corpus !== 'string' || Buffer.byteLength(corpus) > 85_000 ||
      createHash('sha256').update(corpus).digest('hex') !== corpusSha256) throw new Error('Invalid corpus.');
  const sources = JSON.parse(corpus);
  const ticket = sources.tickets.find(item => item.id === id);
  if (!ticket) throw new Error('Invalid ticket.');
  const issue = { ...ticket.issue, fields: { ...ticket.issue.fields, updated: jiraUpdated } };
  const pages = ticket.scopePageIds.map(pageId => sources.pages.find(page => page.id === pageId));
  return { issue, pages, profiles: sources.profiles };
}

function published(page) {
  return { id: page.id, title: page.title, status: 'current', version: { number: page.version },
    _links: { base: origin }, body: { storage: { value: page.storage } } };
}

async function discover({ issue, pages, profiles }, config, chat) {
  const profile = profileJiraChange(issue);
  const budget = { queryLimit: maxCqlCalls, readLimit: readBudget, hitLimit: searchLimit, directLinkLimit: maxDirectLinks };
  const decision = ticketDecision(issue, profile);
  if (decision) return {
    id: issue.key, proposal: null, interpretation: { status: 'ticket_decision', impacts: [] }, budget,
    profiles: profiles.map(id => ({
      id, ticketAction: decision.action, ticketDecision: decision, planStatus: 'NOT_RUN', reviewStatus: decision.code,
      status: 'NOT_RUN', complete: false, candidateIds: [], cqlIds: [], readIds: [], reviewIds: [], shownIds: [], citations: [], readAttempts: 0, queriesRun: 0,
    })),
  };
  const basePlan = planDiscoveryQueries(profile, { maxCqlQueries: maxCqlCalls, maxDirectLinks });
  let proposal = null;
  let diagnostic;
  const suggest = createNarrativeProposer({ model: config.metadata.model, planImpacts: true, chat,
    onDiagnostic: details => { diagnostic = details; } });
  const narrative = await profileNarrative(issue, async input => {
    proposal = await suggest(input);
    return proposal;
  }, { profile, planImpacts: true });
  const plan = addNarrativeQueries(basePlan, narrative);
  const observedProfiles = [];
  for (const role of profiles) {
    const visible = pages.filter(page => page.allowedProfiles.includes(role)).map(page => ({ ...page,
      titleKey: page.title.normalize('NFC').toLowerCase(), plain: htmlToPlainText(page.storage).replace(/\s+/gu, ' ').trim(),
    }));
    const { report, retrieval } = await runInvestigation({
      issue, profile, plan, narrative,
      gateway: {
        async searchConfluence(intent, { limit }) {
          const term = intent.searchText.normalize('NFC').toLowerCase();
          const matches = visible.filter(page => page.titleKey.includes(term) || page.plain.normalize('NFC').toLowerCase().includes(term));
          matches.sort((a, b) => Number(b.titleKey.includes(term)) - Number(a.titleKey.includes(term)) || Number(a.id) - Number(b.id));
          return { siteId: origin, hasMore: matches.length > limit,
            results: matches.slice(0, limit).map(page => ({ id: page.id, title: page.title, excerpt: page.plain.slice(0, 260) })) };
        },
        async readPage(id) {
          const page = visible.find(page => page.id === id);
          if (!page) throw new Error('Source unavailable.');
          return published(page);
        },
      },
      options: { maxCqlCalls, readBudget, searchLimit, inspectCatalogue, readPriority: { profile, impacts: narrative.impacts } },
    });
    const visibleIds = new Set(visible.map(page => page.id));
    const candidates = retrieval.candidates.filter(candidate => visibleIds.has(candidate.pageId));
    const readIds = report.documents.map(document => document.pageId);
    const reviewIds = automaticReviews(report, report.documents).map(doc => doc.pageId);
    observedProfiles.push({ id: role, candidateIds: candidates.map(candidate => candidate.pageId),
      cqlIds: candidates.filter(candidate => candidate.paths.some(path => path.kind === 'cql')).map(item => item.pageId),
      readIds, reviewIds, shownIds: readIds, status: report.status, planStatus: report.planStatus,
      reviewStatus: reviewIds.length ? 'automatic' : readIds.length ? 'choose_guide' : 'no_eligible_guide',
      complete: !report.coverage.partial && report.status === 'COMPLETE_WITHIN_BUDGET',
      citations: report.documents.flatMap(doc => (doc.contentEvidence?.passages ?? []).map(({ quote, section, path }) =>
        ({ pageId: doc.pageId, version: doc.contentEvidence.pageVersion, quote, section, path }))),
      readAttempts: retrieval.coverage.fetchedPages + retrieval.coverage.failedReads, queriesRun: retrieval.coverage.cqlCallsAttempted });
  }
  return { id: issue.key, proposal, diagnostic, interpretation: { status: narrative.status, impacts: narrative.impacts },
    budget, profiles: observedProfiles };
}

async function decide({ issue, pages, profiles }, { role, pageId, variant, discoveryProposal }, config, chat) {
  if (!profiles.includes(role) || !['with_passages', 'without_passages'].includes(variant)) {
    throw new Error('Invalid comparison case.');
  }
  const page = pages.find(item => item.id === pageId && item.allowedProfiles.includes(role));
  if (!page) throw new Error('Source unavailable.');
  const narrative = await profileNarrative(issue, async () => discoveryProposal, {
    profile: profileJiraChange(issue), planImpacts: true,
  });
  const source = { issueKey: issue.key, jiraUpdated, pageId, pageVersion: page.version };
  const trial = createRovoTrial({ readSources: async () => ({ issue, page: published(page), source }),
    storage: { get: async () => undefined } });
  const settings = { issueKey: source.issueKey, pageId, projectKey: 'BLIND', mode: 'draft', installation: config.installation,
    key: randomBytes(32), discoveryAnalysis: captureReviewAnalysis(narrative) };
  const current = await trial.checkAlignment(settings, config.actor, source);
  if (!current.question) {
    const { family, jiraQuote, passages } = current;
    return { pageId, action: 'keep', evidence: { family, jiraQuote, passages } };
  }
  let outcome;
  let modelProposal;
  let candidatePassages;
  const result = await trial.suggest(settings, config.actor, source, async excerpts => {
    candidatePassages = excerpts.impact.candidatePassages;
    const input = variant === 'with_passages' ? excerpts :
      { ...excerpts, impact: { ...excerpts.impact, candidatePassages: [] } };
    modelProposal = await proposeModelDraft(input, { model: config.metadata.reviewModel, chat });
    return modelProposal;
  }, reason => { outcome = reason; });
  const observations = variant === 'with_passages' ? { candidatePassages } : {};
  if (result.draft) return { pageId, action: 'correct', draft: result.draft, impact: result.impact,
    proposedBy: result.proposedBy ?? 'model', modelProposal, outcome, ...observations };
  return { pageId, action: result.unavailable ? 'unavailable' : 'ask', question: result.question, modelProposal, outcome, ...observations };
}

export function createStagingIntelligence({ getAppContext, env, chat }) {
  return async ({ payload, context }) => {
    try {
      const config = configuration(getAppContext(), context, env);
      if (!config) return { ok: false };
      if (payload?.phase === 'status') return { ok: true, metadata: config.metadata };
      if (!['discovery', 'decision'].includes(payload?.phase)) return { ok: false };
      const input = fixture(payload);
      let usage;
      const measuredChat = async request => {
        const start = performance.now();
        try {
          const result = await chat(request);
          const inputTokens = result?.usage?.input_tokens;
          const outputTokens = result?.usage?.output_tokens;
          usage = { durationMs: Math.round(performance.now() - start),
            inputTokens: Number.isSafeInteger(inputTokens) ? inputTokens : null,
            outputTokens: Number.isSafeInteger(outputTokens) ? outputTokens : null };
          return result;
        } catch (error) {
          usage = { durationMs: Math.round(performance.now() - start), inputTokens: null, outputTokens: null };
          throw error;
        }
      };
      const data = payload.phase === 'discovery' ? await discover(input, config, measuredChat) : await decide(input, payload, config, measuredChat);
      return { ok: true, metadata: config.metadata, data: { ...data, usage: usage ?? null } };
    } catch {
      // No source excerpts, identity details, tokens or raw errors in failure responses.
      return { ok: false };
    }
  };
}
