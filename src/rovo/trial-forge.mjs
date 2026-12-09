import { getAppContext } from '@forge/api';
import { kvs } from '@forge/kvs';
import { publishGlobal, signRealtimeToken } from '@forge/realtime';
import { proposeModelDraft } from './model-draft.mjs';
import { catalogueSnapshot } from './catalogue-proof.mjs';
import { loadInstallationKey } from './installation-key.mjs';
import { resolveReviewConfig } from './review-config.mjs';
import { configuredModel } from '../review-models.mjs';
import { ModelBudgetExceeded } from '../model-guard.mjs';
import { guardedForgeChat } from '../model-guard-forge.mjs';
import {
  createRovoTrial, isProjectMode, isTrialTarget, trialActor,
  TrialDecisionConflict, TrialQuestionOnly, TrialSourceUnavailable,
} from './trial.mjs';

const installationKeys = new Map();

function installationKey(installation) {
  if (!installationKeys.has(installation)) {
    const pending = loadInstallationKey({
      get: key => kvs.get(key),
      putNew: (key, value) => kvs.set(key, value, { keyPolicy: 'FAIL_IF_EXISTS' }),
    });
    installationKeys.set(installation, pending);
    pending.catch(() => installationKeys.delete(installation));
  }
  return installationKeys.get(installation);
}

async function configuredTrial() {
  try {
    return await resolveReviewConfig({ appContext: getAppContext(), env: process.env, loadKey: installationKey });
  } catch {
    return null;
  }
}

function reviewModel() {
  return configuredModel(process.env.DRIFTSIGNAL_TRIAL_MODEL);
}

const storage = {
  get: key => kvs.get(key),
  putNew: (key, record) => kvs.set(key, record, {
    keyPolicy: 'FAIL_IF_EXISTS',
    ...(record.expiresAt ? { ttl: { unit: 'DAYS', value: 1 } } : {}),
  }),
  putNewResolution: (key, record) => kvs.set(key, record, { keyPolicy: 'FAIL_IF_EXISTS' }),
};

function reportDownstreamRecheck(error, operation, config, viewed, context) {
  if (!(error instanceof TrialSourceUnavailable) || viewed?.issueKey !== 'DSSTG-23' ||
      context?.extension?.issue?.key !== 'DSSTG-23' ||
      (config?.projectKey !== 'DSSTG' && config?.issueKey !== 'DSSTG-23')) return;
  const status = error.status;
  console.warn('DriftSignal downstream source recheck', JSON.stringify({
    operation, stage: error.stage ?? 'source_unavailable',
    ...(Number.isInteger(status) && status >= 400 && status <= 599 ? { status } : {}),
  }));
}

function failure(error) {
  if (error instanceof TrialSourceUnavailable) {
    return { ok: false, sourceUnavailable: true, message: 'Jira or Confluence sources changed or are unavailable. Run a new investigation.' };
  }
  if (error instanceof TrialQuestionOnly || error instanceof TrialDecisionConflict) {
    return { ok: false, message: error.message };
  }
  return { ok: false, message: 'The review could not be completed. Run a new review and try again.' };
}

async function checkModel(actor) {
  const model = reviewModel();
  if (!model) throw new Error('The review model is turned off.');
  // A connectivity check is never served from the cache, but it counts against the daily budget.
  const chat = guardedForgeChat({ actor, purpose: 'model_check', cache: false });
  const started = performance.now();
  const response = await chat({
    model,
    max_completion_tokens: 48,
    messages: [{ role: 'user', content: 'Return just this JSON object on one line: {"status":"ready"}' }],
  });
  const content = response.choices?.[0]?.message?.content;
  const text = Array.isArray(content) ? content.map(part => part.text).join('') : content;
  const parsed = JSON.parse(text);
  if (parsed?.status !== 'ready' || Object.keys(parsed).length !== 1) {
    throw new Error('Unexpected synthetic model response.');
  }
  return {
    model, durationMs: Math.round(performance.now() - started),
    inputTokens: response.usage?.input_tokens ?? null,
    outputTokens: response.usage?.output_tokens ?? null,
  };
}

export function createForgeRovoTrial({ readSources, readCatalogue, readCatalogueAdf }) {
  const trial = createRovoTrial({
    readSources, readCatalogue, readCatalogueAdf,
    storage,
    async signChannel(channel, claims, permission) {
      const result = await signRealtimeToken(channel, claims, [permission]);
      if (!result.token || result.errors?.length) throw new Error('Could not sign the trial channel.');
      return result.token;
    },
    async publish(channel, event, token) {
      const result = await publishGlobal(channel, event, { token });
      if (!result.eventId || result.errors?.length) throw new Error('No active panel received the trial event.');
    },
  });

  function register(resolver) {
    function define(name, run) {
      resolver.define(name, async ({ payload, context }) => {
        const config = await configuredTrial();
        try {
          if (!config) throw new Error('DriftSignal review is not enabled on this installation.');
          const actor = trialActor(context);
          const selected = trial.configForPanel(config, actor, payload?.viewed);
          return { ok: true, data: await run(selected, actor, payload) };
        } catch (error) {
          reportDownstreamRecheck(error, name, config, payload?.viewed, context);
          return failure(error);
        }
      });
    }

    define('checkRovoTrialAlignment', (config, actor, { viewed }) =>
      trial.checkAlignment(config, actor, viewed));
    define('confirmRovoTrialAlignment', (config, actor, { viewed, confirmation }) =>
      trial.confirmAlignment(config, actor, viewed, confirmation));
    // The panel's automatic review reuses cached answers; an explicit retry asks the model again.
    define('suggestRovoTrialDraft', async (config, actor, { viewed, retry }) => {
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
      const propose = async excerpts => {
        if (process.env.DRIFTSIGNAL_AGATE_MODEL_TRACE !== '1' || config.issueKey !== 'DSSTG-7') {
          return proposeModelDraft(excerpts, { model, chat });
        }
        let diagnostic = { phase: 'request' };
        try {
          return await proposeModelDraft(excerpts, { model, chat: async request => {
            const response = await chat(request);
            const choice = response?.choices?.[0];
            const calls = choice?.message?.tool_calls;
            const finish = choice?.finish_reason;
            diagnostic = {
              phase: 'response_validation',
              choices: Array.isArray(response?.choices) ? response.choices.length : null,
              calls: Array.isArray(calls) ? calls.length : null,
              finish: ['tool_use', 'tool_calls', 'stop', 'length', 'end_turn', 'max_tokens'].includes(finish)
                ? finish : 'other',
              argumentsType: typeof calls?.[0]?.function?.arguments,
            };
            return response;
          } });
        } catch (error) {
          const status = error?.status ?? error?.statusCode;
          console.warn('DriftSignal Agate model diagnostic', JSON.stringify({
            ...diagnostic,
            ...(error?.message === 'Model request timed out.' ? { phase: 'timeout' } : {}),
            ...(Number.isInteger(status) && status >= 400 && status <= 599 ? { status } : {}),
          }));
          throw error;
        }
      };
      if (config.issueKey !== 'DSVOL-12') return withLimit(await trial.suggest(config, actor, viewed, propose));
      // The staging receipt needs the stage only, with no source, proposal or actor data.
      let outcome = 'request_failed';
      try {
        return withLimit(await trial.suggest(config, actor, viewed, propose, code => { outcome = code; }));
      } finally {
        console.info('DriftSignal scoped cache diagnostic', outcome);
      }
    });
    define('startRovoTrial', (config, actor, { viewed }) => trial.start(config, actor, viewed));
    define('previewRovoTrialDraft', (config, actor, { viewed, proposal }) => trial.preview(config, actor, viewed, proposal));
    define('amendRovoTrialDraft', (config, actor, { viewed, confirmation, after }) =>
      trial.amend(config, actor, viewed, confirmation, after));
    define('saveRovoTrialDraft', (config, actor, { viewed, confirmation, draft }) =>
      trial.save(config, actor, viewed, confirmation, draft));
    define('rejectRovoTrialDraft', (config, actor, { viewed, confirmation }) =>
      trial.reject(config, actor, viewed, confirmation));
    define('loadRovoTrialDraft', (config, actor, { viewed }) => trial.load(config, actor, viewed));
    define('loadRovoTrialPublicationConfirmation', (config, actor, { viewed }) =>
      trial.loadPublicationConfirmation(config, actor, viewed));
    define('recheckRovoTrialPublication', (config, actor, { viewed, reviewedVersion }) =>
      trial.recheck(config, actor, viewed, reviewedVersion));
    define('confirmRovoTrialPublication', (config, actor, { viewed, verificationToken }) =>
      trial.confirmPublication(config, actor, viewed, verificationToken));
    define('checkRovoTrialModel', async (config, actor, { viewed }) => {
      await trial.currentEvidence(config, viewed);
      try {
        return { available: true, ...await checkModel(actor) };
      } catch {
        return { available: false };
      }
    });
  }

  return {
    async flags(source, { via, context, narrative } = {}) {
      const config = await configuredTrial();
      if (!config || (!isProjectMode(config) && !isTrialTarget(config, source))) return {};
      const catalogue = via && (isProjectMode(config) || via.pageId === config.cataloguePageId)
        ? catalogueSnapshot(via) : null;
      if ((via || config.cataloguePageId) && !catalogue) return {};
      let selection;
      if (isProjectMode(config)) {
        try {
          selection = trial.issueSelection(config, trialActor(context), { ...source, ...(catalogue ? { catalogue } : {}) }, narrative);
        } catch {
          return {};
        }
      }
      return {
        rovoTrial: true,
        rovoTrialModel: Boolean(reviewModel()),
        rovoTrialVerification: config.mode === 'draft',
        ...(catalogue ? { rovoTrialCatalogue: catalogue } : {}),
        ...(selection ? { rovoTrialSelection: selection } : {}),
      };
    },
    register,
    async readEvidence(payload, context) {
      try {
        return await trial.readEvidence(await configuredTrial(), trialActor(context), payload?.reference);
      } catch (error) {
        return failure(error);
      }
    },
    async prepareDraft(payload, context) {
      try {
        const question = await trial.prepare(await configuredTrial(), trialActor(context), payload);
        return question
          ? { ok: true, status: 'question_required', message: question }
          : { ok: true, message: 'The draft was sent to Jira for review.' };
      } catch (error) {
        return failure(error);
      }
    },
  };
}
