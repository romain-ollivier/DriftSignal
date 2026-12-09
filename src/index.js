import ResolverModule from '@forge/resolver';
import api, { getAppContext, route } from '@forge/api';
import { scanDrift } from './scan.mjs';
import { requireOk } from './http.mjs';
import { validPageId } from './core.mjs';
import { runB0Diagnostic } from './discovery/b0-diagnostic.mjs';
import { toPublicB0Report } from './discovery/public-report.mjs';
import { validIssueKey } from './core.mjs';
import { profileJiraChange } from './discovery/change-profiler.mjs';
import { planDiscoveryQueries } from './discovery/query-planner.mjs';
import { runB1Retrieval } from './discovery/retrieval-b1.mjs';
import { addNarrativeQueries, profileNarrative } from './discovery/narrative-profile.mjs';
import { createNarrativeProposer } from './discovery/narrative-forge.mjs';
import { inspectCatalogue } from './discovery/catalogue-link.mjs';
import { toPublicB1Retrieval } from './discovery/public-retrieval-b1.mjs';
import { createB1Gateway } from './discovery/confluence-gateway.mjs';
import { LIVE_BENCHMARK, isBenchmarkIssueKey, scopedBenchmarkCql } from './benchmark/live-scope.mjs';
import { toPublicLiveBenchmark } from './benchmark/public-live-report.mjs';
import { runInvestigation } from './investigation/run-investigation.mjs';
import { ticketDecision } from './investigation/ticket-decision.mjs';
import {
  investigationScope, isVolumeIssue, readDiagnosticIssue, trialSearchSpace, volumeInvestigationScope,
} from './investigation/scope.mjs';
import { authorizeReviewSource, readAuthorizedReviewSources } from './investigation/authorize-review-source.mjs';
import { createPrivateReviewJournal } from './investigation/review-journal.mjs';
import { privateReviewStorage } from './investigation/forge-kvs-storage.mjs';
import { assertViewedSource } from './investigation/viewed-source.mjs';
import { createForgeRovoTrial } from './rovo/trial-forge.mjs';
import { catalogueReceiptConfig, catalogueSearchSummary, isCatalogueReceiptTarget } from './a01/catalogue-receipt.mjs';
import { createStagingIntelligence } from './benchmark/intelligence-staging.mjs';
import { configuredModel } from './review-models.mjs';
import { guardedForgeChat } from './model-guard-forge.mjs';

const Resolver = ResolverModule.default ?? ResolverModule;
const resolver = new Resolver();

resolver.define('runStagingIntelligence', createStagingIntelligence({ getAppContext, env: process.env,
  chat: async request => {
    const { chat } = await import('@forge/llm');
    return chat(request);
  },
}));

const gateway = {
  async readIssue(key) {
    const response = await api.asUser().requestJira(
      route`/rest/api/3/issue/${key}?fields=summary,description,status,components,updated`,
      { headers: { Accept: 'application/json' } },
    );
    return requireOk(response, 'Jira');
  },
  async searchPages(token, options = {}) {
    const baseCql = `type=page AND text ~ "${token}"`;
    const cql = options.scoped === true ? scopedBenchmarkCql(baseCql) : baseCql;
    const response = await api.asUser().requestConfluence(
      route`/wiki/rest/api/search?cql=${cql}&limit=20`,
      { headers: { Accept: 'application/json' } },
    );
    const data = await requireOk(response, 'Confluence Search');
    let origin = '';
    try {
      const base = new URL(data?._links?.base);
      if (base.protocol === 'https:' && base.hostname.endsWith('.atlassian.net')) origin = base.origin;
    } catch { /* source links remain optional */ }
    return (data.results ?? []).map((item) => ({
      id: String(item.content?.id ?? item.id ?? ''),
      title: item.content?.title ?? item.title ?? '',
      url: origin && validPageId(item.content?.id ?? item.id)
        ? `${origin}/wiki/pages/viewpage.action?pageId=${encodeURIComponent(item.content?.id ?? item.id)}`
        : null,
    }));
  },
  async readCatalogueAdf(id) {
    const response = await api.asUser().requestConfluence(
      route`/wiki/api/v2/pages/${id}?body-format=atlas_doc_format`,
      { headers: { Accept: 'application/json' } },
    );
    return requireOk(response, 'Confluence catalogue representation');
  },
  async readPage(id) {
    const response = await api.asUser().requestConfluence(
      route`/wiki/api/v2/pages/${id}?body-format=storage`,
      { headers: { Accept: 'application/json' } },
    );
    return requireOk(response, 'Confluence Page');
  },
};

/**
 * Forge-only adapter: Confluence operations run as the invoking user.
 * Every resolver invocation creates its own verified-tenant scope.
 */
function createForgeB1Gateway({ issue, scoped = false, searchTrace, searchSpace, volumeScope, assisted } = {}) {
  return createB1Gateway({
    issue: scoped ? undefined : issue,
    async search(baseCql, { limit }) {
      const cql = volumeScope ? volumeScope.searchCql(baseCql)
        : scoped ? scopedBenchmarkCql(baseCql)
          : searchSpace ? baseCql + ' AND space = "' + searchSpace + '"' : baseCql;
      const probe = searchTrace && { cql, limit, httpStatus: null, received: null };
      if (probe) searchTrace.push(probe);
      const response = await api.asUser().requestConfluence(
        route`/wiki/rest/api/search?cql=${cql}&limit=${limit}`,
        { headers: { Accept: 'application/json' } },
      );
      if (probe) probe.httpStatus = response.status;
      const data = await requireOk(response, 'B1 Confluence Search');
      if (probe && Array.isArray(data?.results)) probe.received = data.results.length;
      return data;
    },
    ...(assisted ? { readCatalogueAdf: gateway.readCatalogueAdf } : {}),
    readPage: volumeScope ? async id => volumeScope.checkPage(await gateway.readPage(id)) : gateway.readPage,
  });
}

const diagnosticGateway = {
  ...gateway,
  readIssue: key => readDiagnosticIssue(key, gateway.readIssue),
};

async function readBenchmarkIssue(key) {
  const issue = await gateway.readIssue(key);
  if (!investigationScope(key, issue)) throw new Error('Unverified benchmark issue.');
  return issue;
}

resolver.define('scan', async ({ payload }) => {
  try {
    return { ok: true, data: await scanDrift(payload?.issueKey, diagnosticGateway) };
  } catch (error) {
    // Never return API tokens, error objects or document bodies to the browser.
    return { ok: false, message: error instanceof Error ? error.message : 'Unexpected error' };
  }
});

resolver.define('scanB0', async ({ payload }) => {
  try {
    const diagnostic = await runB0Diagnostic(payload?.issueKey, diagnosticGateway);
    return { ok: true, data: toPublicB0Report(diagnostic) };
  } catch {
    // B0 diagnostics intentionally expose neither raw API errors nor
    // unfiltered search hits to the Custom UI.
    return { ok: false, message: 'B0 discovery diagnostic failed.' };
  }
});

resolver.define('scanB1', async ({ payload }) => {
  try {
    if (!validIssueKey(payload?.issueKey)) throw new Error('Invalid issue key.');
    const issue = await diagnosticGateway.readIssue(payload.issueKey);
    const profile = profileJiraChange(issue);
    const plan = planDiscoveryQueries(profile, { maxCqlQueries: 4, maxDirectLinks: 5 });
    const canonicalIssue = issue?.key === payload.issueKey ? issue : undefined;
    const retrieval = await runB1Retrieval(plan, createForgeB1Gateway({ issue: canonicalIssue }), {
      maxCqlCalls: 4,
      readBudget: 10,
      searchLimit: 20,
    });
    return {
      ok: true,
      data: {
        ...toPublicB1Retrieval(retrieval, plan),
        inputQuality: profile.dataQuality.level,
        planStatus: plan.status,
        plannedSearches: plan.queries.length,
      },
    };
  } catch {
    // Never expose raw search errors, candidate hits or document bodies.
    return { ok: false, message: 'B1 discovery diagnostic failed.' };
  }
});

// DSBENCH stays on the historical, scoped investigation path.
resolver.define('startInvestigation', async ({ payload, context }) => {
  try {
    if (!validIssueKey(payload?.issueKey)) throw new Error('Invalid issue key.');
    const issue = await gateway.readIssue(payload.issueKey);
    const profile = profileJiraChange(issue);
    const scoped = investigationScope(payload.issueKey, issue);
    // Model-assisted discovery runs in every environment unless it is turned off.
    const model = configuredModel(process.env.DRIFTSIGNAL_DISCOVERY_MODEL);
    const appContext = getAppContext();
    const environmentType = appContext?.environmentType;
    const target = { environmentType, cloudId: context?.cloudId,
      issueKey: payload.issueKey, issue, profile, scoped, env: process.env };
    const receipt = catalogueReceiptConfig(target);
    const volumeScope = volumeInvestigationScope({ issueKey: issue.key, appContext, env: process.env });
    if (payload?.reviewOnly === true && !scoped && !receipt && issue.key === payload.issueKey && profile.sourceUpdated?.trim()) {
      const decision = ticketDecision(issue, profile);
      if (decision) return { ok: true, data: { issueKey: issue.key, jiraUpdated: profile.sourceUpdated, ticketDecision: decision, documents: [] } };
    }
    const searchTrace = process.env.DRIFTSIGNAL_CATALOGUE_RECEIPT_TRACE === 'true' &&
      isCatalogueReceiptTarget(target) ? [] : null;
    // Model calls are cached and budgeted per user, so an anonymous call stays unassisted.
    const modelActor = typeof context?.accountId === 'string' && context.accountId ? context.accountId : null;
    const assisted = Boolean(!receipt && model && !scoped && modelActor);
    const planImpacts = assisted && process.env.DRIFTSIGNAL_IMPACT_DISCOVERY === 'true';
    const traceImpact = planImpacts && volumeScope && issue.key === 'DSVOL-1' &&
      process.env.DRIFTSIGNAL_IMPACT_DISCOVERY_TRACE === 'true';
    const searchSpace = volumeScope ? null : trialSearchSpace({ assisted, issueKey: issue.key, env: process.env });
    const basePlan = planDiscoveryQueries(profile, {
      maxCqlQueries: scoped ? LIVE_BENCHMARK.maxCqlCalls : 4,
      maxDirectLinks: scoped || receipt ? 0 : assisted ? 2 : 5,
    });
    let modelDiagnostic;
    const narrative = assisted ? await profileNarrative(issue, createNarrativeProposer({
      model,
      planImpacts,
      onDiagnostic: traceImpact ? details => { modelDiagnostic = details; } : undefined,
      chat: guardedForgeChat({ actor: modelActor, purpose: 'discovery' }),
    }), { planImpacts, profile }) : null;
    const plan = narrative ? addNarrativeQueries(basePlan, narrative) : basePlan;
    const { report, retrieval } = await runInvestigation({
      issue, profile, plan, scoped, narrative, receipt,
      gateway: createForgeB1Gateway({ issue, scoped, searchTrace, searchSpace, volumeScope, assisted }),
      readAncestors: reviewSourceGateway.readAncestors,
      options: {
        maxCqlCalls: scoped ? LIVE_BENCHMARK.maxCqlCalls : 4,
        readBudget: scoped ? LIVE_BENCHMARK.readBudget : 10,
        searchLimit: scoped ? LIVE_BENCHMARK.searchLimit : planImpacts ? 50 : 20,
        ...(planImpacts ? { readPriority: { profile, impacts: narrative.impacts } } : {}),
        ...(assisted ? { inspectCatalogue } : {}),
        ...(receipt ? { findRelatedPages: receipt.findRelatedPages } : {}),
      },
    });
    if (searchTrace) {
      console.info('A01 catalogue search trace', JSON.stringify(
        catalogueSearchSummary({ trace: searchTrace, plan, retrieval, receipt }),
      ));
    }
    if (traceImpact) {
      const coverage = retrieval.coverage;
      console.info('DriftSignal impact model diagnostic', JSON.stringify({
        ...modelDiagnostic,
        narrativeStatus: narrative.status,
        ...(narrative.rejection ? { rejection: narrative.rejection } : {}),
        ...(narrative.changeLineCount != null ? { changeLineCount: narrative.changeLineCount } : {}),
        verifiedImpacts: narrative.impacts?.length ?? 0,
        searches: coverage.cqlCallsAttempted,
        hits: coverage.rawHits,
        readAttempts: coverage.fetchedPages + coverage.failedReads + (coverage.catalogueRepresentationReads ?? 0),
      }));
    }
    return {
      ok: true,
      data: {
        ...report,
        ...(searchSpace ? { searchSpace } : {}),
        ...(volumeScope ? { volumeCampaign: true } : {}),
        documents: await Promise.all(report.documents.map(async document => ({
          ...document,
          ...(!receipt ? await rovoTrial.flags({
            issueKey: report.issueKey, pageId: document.pageId,
            jiraUpdated: report.jiraUpdated, pageVersion: document.contentEvidence?.pageVersion,
          }, { via: document.via, context, narrative }) : {}),
        }))),
      },
    };
  } catch {
    // Never reveal unread or unauthorized page identities through errors.
    return { ok: false, message: 'Read-only investigation could not be completed.' };
  }
});

// Private, append-only human review. Actor is trusted resolver accountId.
// Source versions are freshly read asUser; the browser cannot attest them.
const reviewJournal = createPrivateReviewJournal(privateReviewStorage);

const reviewSourceGateway = {
  readIssue: key => gateway.readIssue(key),
  readPage: id => gateway.readPage(id),
  async readAncestors(id) {
    const response = await api.asUser().requestConfluence(
      route`/wiki/api/v2/pages/${id}/ancestors?limit=100`,
      { headers: { Accept: 'application/json' } },
    );
    const data = await requireOk(response, 'Confluence ancestors');
    return { results: data.results, next: data?._links?.next || data?.next || null };
  },
};

async function readCampaignCheckedPage(pageId, issueKey) {
  const scope = isVolumeIssue(issueKey) ? volumeInvestigationScope({
    issueKey, appContext: getAppContext(), env: process.env,
  }) : null;
  const page = await reviewSourceGateway.readPage(pageId);
  return scope ? scope.checkPage(page) : page;
}

const reviewSourceOptions = (issueKey, pageId) => ({
  ...reviewSourceGateway, issueKey, pageId,
  readPage: id => readCampaignCheckedPage(id, issueKey),
});

const currentAuthorizedReviewSource = (issueKey, pageId) =>
  authorizeReviewSource(reviewSourceOptions(issueKey, pageId));

const rovoTrial = createForgeRovoTrial({
  readSources: (issueKey, pageId) => readAuthorizedReviewSources(reviewSourceOptions(issueKey, pageId)),
  readCatalogue: readCampaignCheckedPage,
  readCatalogueAdf: gateway.readCatalogueAdf,
});
rovoTrial.register(resolver);
function authenticatedReviewActor(context) {
  if (typeof context?.accountId !== 'string' || !context.accountId.trim() ||
      context.accountType === 'anonymous') {
    throw new Error('An authenticated Atlassian user is required.');
  }
  return context.accountId;
}
resolver.define('getPrivateReview', async ({ payload, context }) => {
  try {
    const actorId = authenticatedReviewActor(context);
    const source = await currentAuthorizedReviewSource(payload?.issueKey, payload?.pageId);
    const review = await reviewJournal.read({ actorId, source });
    return { ok: true, data: review };
  } catch {
    return { ok: false, message: 'Private review unavailable. Check current Jira/Confluence access.' };
  }
});
resolver.define('beginPrivateReview', async ({ payload, context }) => {
  try {
    const actorId = authenticatedReviewActor(context);
    const source = await currentAuthorizedReviewSource(payload?.issueKey, payload?.pageId);
    // Browser's displayed version is a precondition, not trusted authority.
    assertViewedSource(source, payload?.viewed);
    const review = await reviewJournal.begin({ actorId, source, now: new Date().toISOString() });
    return { ok: true, data: review };
  } catch {
    return { ok: false, message: 'Could not start private review. Check access or existing review.' };
  }
});
resolver.define('decidePrivateReview', async ({ payload, context }) => {
  try {
    const actorId = authenticatedReviewActor(context);
    const source = await currentAuthorizedReviewSource(payload?.issueKey, payload?.pageId);
    assertViewedSource(source, payload?.viewed);
    const review = await reviewJournal.decide({
      actorId, source, now: new Date().toISOString(),
      expectedRevision: payload?.expectedRevision,
      decision: payload?.decision, reason: payload?.reason,
    });
    return { ok: true, data: review };
  } catch {
    return { ok: false, message: 'Review not saved. Source may have changed, or another decision won. Reload.' };
  }
});

// Benchmark-only, explicit evaluation mode. Never alter the original M1, B0
// or B1 resolver semantics. Only six frozen DSBENCH synthetic issues qualify.
// The scope is fixed on the server (never derived from browser input).
resolver.define('scanBenchmarkB0', async ({ payload }) => {
  try {
    if (!isBenchmarkIssueKey(payload?.issueKey)) throw new Error('Not a benchmark case.');
    const runStarted = performance.now();
    let searchElapsedMs = null;
    const diagnostic = await runB0Diagnostic(payload.issueKey, {
      ...gateway,
      readIssue: readBenchmarkIssue,
      async searchPages(token) {
        const started = performance.now();
        try {
          return await gateway.searchPages(token, { scoped: true });
        } finally {
          searchElapsedMs = Math.max(0, performance.now() - started);
        }
      },
    }, { readBudget: LIVE_BENCHMARK.readBudget });
    return {
      ok: true,
      data: toPublicLiveBenchmark(toPublicB0Report(diagnostic), diagnostic, {
        b0SearchElapsedMs: searchElapsedMs,
        elapsedMs: Math.max(0, performance.now() - runStarted),
      }),
    };
  } catch {
    return { ok: false, message: 'Scoped B0 benchmark failed.' };
  }
});

resolver.define('scanBenchmarkB1', async ({ payload }) => {
  try {
    if (!isBenchmarkIssueKey(payload?.issueKey)) throw new Error('Not a benchmark case.');
    const runStarted = performance.now();
    const issue = await readBenchmarkIssue(payload.issueKey);
    const profile = profileJiraChange(issue);
    // For this synthetic corpus no Jira issue contains a Confluence link.
    // Disallow unverified links in benchmark-only scope until their ancestry
    // can be verified; otherwise a link could escape the fixed corpus.
    const plan = planDiscoveryQueries(profile, {
      maxCqlQueries: LIVE_BENCHMARK.maxCqlCalls,
      maxDirectLinks: 0,
    });
    const retrieval = await runB1Retrieval(plan, createForgeB1Gateway({ scoped: true }), {
      maxCqlCalls: LIVE_BENCHMARK.maxCqlCalls,
      readBudget: LIVE_BENCHMARK.readBudget,
      searchLimit: LIVE_BENCHMARK.searchLimit,
    });
    return {
      ok: true,
      data: toPublicLiveBenchmark(toPublicB1Retrieval(retrieval), retrieval, {
        plannedSearches: plan.queries.length,
        inputQuality: profile.dataQuality.level,
        planStatus: plan.status,
        elapsedMs: Math.max(0, performance.now() - runStarted),
      }),
    };
  } catch {
    return { ok: false, message: 'Scoped B1 benchmark failed.' };
  }
});

export const handler = resolver.getDefinitions();
export const rovoTrialEvidence = rovoTrial.readEvidence;
export const rovoTrialDraft = rovoTrial.prepareDraft;

