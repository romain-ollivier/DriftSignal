import { createHash } from 'node:crypto';

/** Model calls allowed per installation and UTC day unless overridden. */
export const DEFAULT_DAILY_MODEL_CALLS = 200;
export const MODEL_CACHE_DAYS = 7;
export const MODEL_CACHE_PREFIX = 'driftsignal:model-cache:v1:';
export const MODEL_CALLS_PREFIX = 'driftsignal:model-calls:';

export class ModelBudgetExceeded extends Error {
  constructor() {
    super('The daily AI review limit for this site has been reached.');
    this.name = 'ModelBudgetExceeded';
  }
}

/** `DRIFTSIGNAL_DAILY_MODEL_CALLS`: a whole number, 0 turns new model calls off. */
export function dailyModelLimit(value) {
  if (value === undefined || value === null) return DEFAULT_DAILY_MODEL_CALLS;
  const text = String(value).trim();
  const limit = /^\d+$/.test(text) ? Number(text) : NaN;
  return Number.isSafeInteger(limit) ? limit : DEFAULT_DAILY_MODEL_CALLS;
}

function usageCounts(response) {
  const usage = response?.usage ?? {};
  const count = value => (Number.isSafeInteger(value) && value >= 0 ? value : null);
  return {
    inputTokens: count(usage.input_tokens ?? usage.prompt_tokens),
    outputTokens: count(usage.output_tokens ?? usage.completion_tokens),
  };
}

/**
 * Wrap Forge LLM calls with a per-user response cache and a per-installation
 * daily call budget. App storage is partitioned per installation.
 *
 * The cache key is a digest of the invoking user and the exact model request,
 * so a changed Jira issue, guide version, prompt or model is a new request,
 * and no user is served a response built from someone else's sources.
 * Only completed responses are cached; failures and timeouts are retried.
 * The daily counter is a guard, not billing: concurrent calls may overshoot
 * it by a few calls.
 */
export function createModelGuard({ storage, limit = DEFAULT_DAILY_MODEL_CALLS, now = () => Date.now(), log = () => {} }) {
  async function reserve() {
    const key = MODEL_CALLS_PREFIX + new Date(now()).toISOString().slice(0, 10);
    const stored = await storage.get(key);
    const used = Number.isSafeInteger(stored) && stored >= 0 ? stored : 0;
    if (used >= limit) throw new ModelBudgetExceeded();
    await storage.set(key, used + 1, 2);
  }

  return {
    /**
     * `cache: false` never reads or writes the cache. `refresh: true` is an
     * explicit user retry: it skips the cached answer and stores the new one.
     */
    wrap(chat, { actor, purpose, cache = true, refresh = false }) {
      if (typeof actor !== 'string' || !actor) throw new Error('A model call needs an authenticated actor.');
      return async request => {
        const key = MODEL_CACHE_PREFIX + createHash('sha256')
          .update(JSON.stringify({ actor, request })).digest('hex');
        if (cache && !refresh) {
          let hit;
          try {
            hit = await storage.get(key);
          } catch {
            hit = undefined;
          }
          if (hit && typeof hit === 'object' && hit.response) {
            log({ purpose, cached: true, inputTokens: 0, outputTokens: 0 });
            return hit.response;
          }
        }
        try {
          await reserve();
        } catch (error) {
          if (error instanceof ModelBudgetExceeded) log({ purpose, cached: false, limited: true });
          throw error;
        }
        const response = await chat(request);
        log({ purpose, cached: false, ...usageCounts(response) });
        if (cache) {
          try {
            await storage.set(key, { response: JSON.parse(JSON.stringify(response)) }, MODEL_CACHE_DAYS);
          } catch {
            // A cache write failure only costs a later repeat call.
          }
        }
        return response;
      };
    },
  };
}
