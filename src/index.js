import ResolverModule from '@forge/resolver';
import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { requireOk } from './http.mjs';
import { validIssueKey } from './core.mjs';
import { profileJiraChange } from './discovery/change-profiler.mjs';
import { planDiscoveryQueries } from './discovery/query-planner.mjs';
import { addNarrativeQueries, profileNarrative } from './discovery/narrative-profile.mjs';
import { createNarrativeProposer } from './discovery/narrative-forge.mjs';
import { inspectCatalogue } from './discovery/catalogue-link.mjs';
import { createB1Gateway } from './discovery/confluence-gateway.mjs';
import { runInvestigation } from './investigation/run-investigation.mjs';
import { ticketDecision } from './investigation/ticket-decision.mjs';
import { readAuthorizedReviewSources } from './investigation/authorize-review-source.mjs';
import { reviewActor } from './review/engine.mjs';
import { createForgeReview } from './review/forge.mjs';
import { configuredModel } from './review-models.mjs';
import { guardedForgeChat } from './model-guard-forge.mjs';
import { bylineProperties, pageVerificationView } from './page-verification.mjs';

const Resolver = ResolverModule.default ?? ResolverModule;
const resolver = new Resolver();

const gateway = {
  async readIssue(key) {
    const response = await api.asUser().requestJira(
      route`/rest/api/3/issue/${key}?fields=summary,description,status,components,updated`,
      { headers: { Accept: 'application/json' } },
    );
    return requireOk(response, 'Jira');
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

/** Confluence search and reads, always as the invoking user. */
function createDiscoveryGateway({ issue, assisted }) {
  return createB1Gateway({
    issue,
    async search(cql, { limit }) {
      const response = await api.asUser().requestConfluence(
        route`/wiki/rest/api/search?cql=${cql}&limit=${limit}`,
        { headers: { Accept: 'application/json' } },
      );
      return requireOk(response, 'Confluence search');
    },
    ...(assisted ? { readCatalogueAdf: gateway.readCatalogueAdf } : {}),
    readPage: gateway.readPage,
  });
}

const reviewSources = (issueKey, pageId) => ({
  readIssue: gateway.readIssue, readPage: gateway.readPage, issueKey, pageId,
});

const review = createForgeReview({
  readSources: (issueKey, pageId) => readAuthorizedReviewSources(reviewSources(issueKey, pageId)),
  readCatalogue: pageId => gateway.readPage(pageId),
  readCatalogueAdf: gateway.readCatalogueAdf,
});
review.register(resolver);

resolver.define('startInvestigation', async ({ payload, context }) => {
  try {
    if (!validIssueKey(payload?.issueKey)) throw new Error('Invalid issue key.');
    const modelActor = reviewActor(context);
    const issue = await gateway.readIssue(payload.issueKey);
    if (issue?.key !== payload.issueKey) throw new Error('Issue identity changed.');
    const profile = profileJiraChange(issue);
    // Model-assisted discovery runs in every environment unless it is turned off.
    const model = configuredModel(process.env.DRIFTSIGNAL_DISCOVERY_MODEL);
    if (payload?.reviewOnly === true && profile.sourceUpdated?.trim()) {
      const decision = ticketDecision(issue, profile);
      if (decision) return { ok: true, data: { issueKey: issue.key, jiraUpdated: profile.sourceUpdated, ticketDecision: decision, documents: [] } };
    }
    const assisted = Boolean(model);
    const planImpacts = assisted && process.env.DRIFTSIGNAL_IMPACT_DISCOVERY === 'true';
    const basePlan = planDiscoveryQueries(profile, {
      maxCqlQueries: 4,
      maxDirectLinks: assisted ? 2 : 5,
    });
    const narrative = assisted ? await profileNarrative(issue, createNarrativeProposer({
      model,
      planImpacts,
      chat: guardedForgeChat({ actor: modelActor, purpose: 'discovery' }),
    }), { planImpacts, profile }) : null;
    const plan = narrative ? addNarrativeQueries(basePlan, narrative) : basePlan;
    const { report } = await runInvestigation({
      issue, profile, plan, narrative,
      gateway: createDiscoveryGateway({ issue, assisted }),
      options: {
        maxCqlCalls: 4,
        readBudget: 10,
        searchLimit: planImpacts ? 50 : 20,
        ...(planImpacts ? { readPriority: { profile, impacts: narrative.impacts } } : {}),
        ...(assisted ? { inspectCatalogue } : {}),
      },
    });
    return {
      ok: true,
      data: {
        ...report,
        documents: await Promise.all(report.documents.map(async document => ({
          ...document,
          ...await review.flags({
            issueKey: report.issueKey, pageId: document.pageId,
            jiraUpdated: report.jiraUpdated, pageVersion: document.contentEvidence?.pageVersion,
          }, { via: document.via, context, narrative }),
        }))),
      },
    };
  } catch {
    // Never reveal unread or unauthorized page identities through errors.
    return { ok: false, message: 'Read-only investigation could not be completed.' };
  }
});

// What a Confluence reader may see about the page's verification, read with their permissions.
function readerPageView(pageId) {
  return pageVerificationView({
    pageId,
    storage: { get: key => kvs.get(key) },
    async currentVersion(id) {
      const response = await api.asUser().requestConfluence(route`/wiki/api/v2/pages/${id}`, { headers: { Accept: 'application/json' } });
      if (!response.ok) return null;
      const page = await response.json();
      return String(page?.id) === String(id) && page.status === 'current' ? page.version?.number : null;
    },
    async canReadIssue(key) {
      const response = await api.asUser().requestJira(route`/rest/api/3/issue/${key}?fields=summary`, { headers: { Accept: 'application/json' } });
      return response.ok && (await response.json())?.key === key;
    },
  });
}

resolver.define('pageVerification', async ({ context }) => {
  try {
    return { ok: true, data: await readerPageView(context?.extension?.content?.id) };
  } catch {
    return { ok: false, message: 'The verification could not be read.' };
  }
});

export const handler = resolver.getDefinitions();

/** Title and tooltip of the Confluence byline item. */
export async function bylineDetails(payload) {
  try {
    return bylineProperties(await readerPageView(payload?.extension?.content?.id));
  } catch {
    return {};
  }
}
export const reviewEvidence = review.readEvidence;
export const reviewDraft = review.prepareDraft;
