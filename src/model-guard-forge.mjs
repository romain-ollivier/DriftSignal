import { kvs } from '@forge/kvs';
import { createModelGuard, dailyModelLimit } from './model-guard.mjs';

const storage = {
  get: key => kvs.get(key),
  claim: (key, days) => kvs.set(key, true, { keyPolicy: 'FAIL_IF_EXISTS', ttl: { unit: 'DAYS', value: days } }),
  set: (key, value, days) => kvs.set(key, value, { ttl: { unit: 'DAYS', value: days } }),
};

async function forgeChat(request) {
  const { chat } = await import('@forge/llm');
  return chat(request);
}

/**
 * Forge LLM chat for one actor and purpose, behind the response cache and
 * the daily call budget. Logs carry counts only, never source text.
 */
export function guardedForgeChat({ actor, purpose, cache = true, refresh = false }) {
  const guard = createModelGuard({
    storage,
    limit: dailyModelLimit(process.env.DRIFTSIGNAL_DAILY_MODEL_CALLS),
    log: details => console.info('DriftSignal model usage', JSON.stringify(details)),
  });
  return guard.wrap(forgeChat, { actor, purpose, cache, refresh });
}
