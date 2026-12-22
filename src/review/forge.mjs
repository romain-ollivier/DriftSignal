import { getAppContext } from '@forge/api';
import { kvs } from '@forge/kvs';
import { publishGlobal, signRealtimeToken } from '@forge/realtime';
import { proposeModelDraft } from './model-draft.mjs';
import { catalogueSnapshot } from './catalogue-proof.mjs';
import { loadInstallationKey } from './installation-key.mjs';
import { resolveReviewConfig } from './review-config.mjs';
import { configuredModel } from '../review-models.mjs';
import { recordPageVerification } from '../page-verification.mjs';
import { ModelBudgetExceeded } from '../model-guard.mjs';
import { guardedForgeChat } from '../model-guard-forge.mjs';
import {
  createReview, reviewActor,
  ReviewDecisionConflict, ReviewQuestionOnly, ReviewSourceUnavailable,
} from './engine.mjs';

// Share only concurrent reads. Do not retain tenant keys in warm function instances.
const pendingKeys = new Map();

async function installationKey(installation) {
  if (pendingKeys.has(installation)) return pendingKeys.get(installation);
  const pending = loadInstallationKey({
    // Keep existing installations on their original key across upgrades.
    get: async key => (await kvs.getSecret(key + ':secret')) ?? kvs.get(key),
    putNew: (key, value) => kvs.setSecret(key + ':secret', value, { keyPolicy: 'FAIL_IF_EXISTS' }),
  });
  pendingKeys.set(installation, pending);
  try {
    return await pending;
  } finally {
    pendingKeys.delete(installation);
  }
}

async function configuredReview() {
  try {
    return await resolveReviewConfig({ appContext: getAppContext(), env: process.env, loadKey: installationKey });
  } catch {
    return null;
  }
}

function reviewModel() {
  return configuredModel(process.env.DRIFTSIGNAL_REVIEW_MODEL);
}

const storage = {
  get: key => kvs.get(key),
  putNew: (key, record) => kvs.set(key, record, {
    keyPolicy: 'FAIL_IF_EXISTS',
    ...(record.expiresAt ? { ttl: { unit: 'DAYS', value: 1 } } : {}),
  }),
  putNewResolution: (key, record) => kvs.set(key, record, { keyPolicy: 'FAIL_IF_EXISTS' }),
  notePageVerification: (published, confirmedAt) => recordPageVerification({
    get: key => kvs.get(key), set: (key, value) => kvs.set(key, value),
  }, published, confirmedAt),
};

function failure(error) {
  if (error instanceof ReviewSourceUnavailable) {
    return { ok: false, sourceUnavailable: true, message: 'Jira or Confluence sources changed or are unavailable. Run a new investigation.' };
  }
  if (error instanceof ReviewQuestionOnly || error instanceof ReviewDecisionConflict) {
    return { ok: false, message: error.message };
  }
  return { ok: false, message: 'The review could not be completed. Run a new review and try again.' };
}

export function createForgeReview({ readSources, readCatalogue, readCatalogueAdf }) {
  const engine = createReview({
    readSources, readCatalogue, readCatalogueAdf,
    storage,
    async signChannel(channel, claims, permission) {
      const result = await signRealtimeToken(channel, claims, [permission]);
      if (!result.token || result.errors?.length) throw new Error('Could not sign the review channel.');
      return result.token;
    },
    async publish(channel, event, token) {
      const result = await publishGlobal(channel, event, { token });
      if (!result.eventId || result.errors?.length) throw new Error('No active panel received the review event.');
    },
  });

  function register(resolver) {
    function define(name, run) {
      resolver.define(name, async ({ payload, context }) => {
        const config = await configuredReview();
        try {
          if (!config) throw new Error('DriftSignal review is not enabled on this installation.');
          const actor = reviewActor(context);
          const selected = engine.configForPanel(config, actor, payload?.viewed);
          return { ok: true, data: await run(selected, actor, payload) };
        } catch (error) {
          return failure(error);
        }
      });
    }

    define('checkReviewAlignment', (config, actor, { viewed }) =>
      engine.checkAlignment(config, actor, viewed));
    define('confirmReviewAlignment', (config, actor, { viewed, confirmation }) =>
      engine.confirmAlignment(config, actor, viewed, confirmation));
    // The panel's automatic review reuses cached answers; an explicit retry asks the model again.
    define('suggestReviewDraft', async (config, actor, { viewed, retry }) => {
      const model = reviewModel();
      if (!model) return { unavailable: true };
      let limited = false;
      const guardedChat = guardedForgeChat({ actor, purpose: 'suggestion', refresh: retry === true });
      const chat = async request => {
        try {
          return await guardedChat(request);
        } catch (error) {
          if (error instanceof ModelBudgetExceeded) limited = true;
          throw error;
        }
      };
      const withLimit = result => (limited && result?.unavailable ? { ...result, reason: 'daily_limit' } : result);
      const propose = excerpts => proposeModelDraft(excerpts, { model, chat });
      return withLimit(await engine.suggest(config, actor, viewed, propose));
    });
    define('startReview', (config, actor, { viewed }) => engine.start(config, actor, viewed));
    define('previewReviewDraft', (config, actor, { viewed, proposal }) => engine.preview(config, actor, viewed, proposal));
    define('amendReviewDraft', (config, actor, { viewed, confirmation, after }) =>
      engine.amend(config, actor, viewed, confirmation, after));
    define('saveReviewDraft', (config, actor, { viewed, confirmation, draft }) =>
      engine.save(config, actor, viewed, confirmation, draft));
    define('rejectReviewDraft', (config, actor, { viewed, confirmation }) =>
      engine.reject(config, actor, viewed, confirmation));
    define('loadReviewDraft', (config, actor, { viewed }) => engine.load(config, actor, viewed));
    define('loadReviewPublicationConfirmation', (config, actor, { viewed }) =>
      engine.loadPublicationConfirmation(config, actor, viewed));
    define('recheckReviewPublication', (config, actor, { viewed, reviewedVersion }) =>
      engine.recheck(config, actor, viewed, reviewedVersion));
    define('confirmReviewPublication', (config, actor, { viewed, verificationToken }) =>
      engine.confirmPublication(config, actor, viewed, verificationToken));
  }

  return {
    /** Review flags for one discovered guide, with the sealed selection the panel sends back. */
    async flags(source, { via, context, narrative } = {}) {
      const config = await configuredReview();
      if (!config) return {};
      const catalogue = via ? catalogueSnapshot(via) : null;
      if (via && !catalogue) return {};
      let selection;
      try {
        selection = engine.issueSelection(config, reviewActor(context), { ...source, ...(catalogue ? { catalogue } : {}) }, narrative);
      } catch {
        return {};
      }
      return {
        reviewable: true,
        reviewModel: Boolean(reviewModel()),
        reviewVerification: config.mode === 'draft',
        ...(catalogue ? { reviewCatalogue: catalogue } : {}),
        reviewSelection: selection,
      };
    },
    register,
    async readEvidence(payload, context) {
      try {
        return await engine.readEvidence(await configuredReview(), reviewActor(context), payload?.reference);
      } catch (error) {
        return failure(error);
      }
    },
    async prepareDraft(payload, context) {
      try {
        const question = await engine.prepare(await configuredReview(), reviewActor(context), payload);
        return question
          ? { ok: true, status: 'question_required', message: question }
          : { ok: true, message: 'The draft was sent to Jira for review.' };
      } catch (error) {
        return failure(error);
      }
    },
  };
}
