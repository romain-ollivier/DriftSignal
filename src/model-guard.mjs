import { createHash } from 'node:crypto';

/** Model calls allowed per installation and UTC day unless overridden. */
export const DEFAULT_DAILY_MODEL_CALLS = 5;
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
 * Each call must win a distinct create-only slot. The previous counter is
 * retained as a starting point for upgrades and concurrent invocations.
 */
export function createModelGuard({ storage, limit = DEFAULT_DAILY_MODEL_CALLS, now = () => Date.now(), log = () => {} }) {
  async function reserve() {
    const key = MODEL_CALLS_PREFIX + new Date(now()).toISOString().slice(0, 10);
    const stored = await storage.get(key);
    const used = stored ?? 0;
    if (!Number.isSafeInteger(used) || used < 0) throw new ModelBudgetExceeded();
    // Bound contention and KVS calls. A lagging counter can never reuse a slot.
    for (let slot = used + 1; slot <= limit && slot <= used + 8; slot++) {
      const reservation = key + ':' + slot;
      try {
        await storage.claim(reservation, 2);
      } catch (error) {
        if (await storage.get(reservation) !== true) throw error;
        continue;
      }
      await storage.set(key, slot, 2);
      return;
    }
    throw new ModelBudgetExceeded();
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
          if (hit?.response && Number.isSafeInteger(hit.expiresAt) && hit.expiresAt > now()) {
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
            await storage.set(key, {
              response: JSON.parse(JSON.stringify(response)),
              expiresAt: now() + MODEL_CACHE_DAYS * 86_400_000,
            }, MODEL_CACHE_DAYS);
          } catch {
            // A cache write failure only costs a later repeat call.
          }
        }
        return response;
      };
    },
  };
}
