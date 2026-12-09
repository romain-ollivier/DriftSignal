import { installationReviewConfig } from './engine.mjs';

/**
 * The review configuration for the current invocation: any Jira project the
 * invoking user can read, sealed with a key generated for the installation.
 * `DRIFTSIGNAL_REVIEW=off` turns the review off for an environment.
 */
export async function resolveReviewConfig({ appContext, env, loadKey }) {
  if (env?.DRIFTSIGNAL_REVIEW === 'off') return null;
  const installation = appContext?.installationAri?.installationId;
  if (typeof installation !== 'string' || !installation) return null;
  return installationReviewConfig(appContext, env, await loadKey(installation));
}
