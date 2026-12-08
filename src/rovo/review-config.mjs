import { installationReviewConfig, trialConfig } from './trial.mjs';

const explicitTrialSettings = [
  'DRIFTSIGNAL_TRIAL_SECRET', 'DRIFTSIGNAL_TRIAL_PROJECT', 'DRIFTSIGNAL_TRIAL_ISSUE', 'DRIFTSIGNAL_TRIAL_PAGE',
];

/**
 * Choose the review configuration for the current invocation.
 * A complete staging trial configuration keeps its fixed project or case.
 * Every other environment, production included, reviews any project the
 * invoking user can read, with a key generated for the installation.
 */
export async function resolveReviewConfig({ appContext, env, loadKey }) {
  const staged = trialConfig(appContext, env);
  if (staged) return staged;
  if (env?.DRIFTSIGNAL_REVIEW === 'off') return null;
  // An incomplete or invalid staging trial fails closed instead of widening its scope.
  if (appContext?.environmentType === 'STAGING' &&
      explicitTrialSettings.some(name => env?.[name] !== undefined)) return null;
  const installation = appContext?.installationAri?.installationId;
  if (typeof installation !== 'string' || !installation) return null;
  return installationReviewConfig(appContext, env, await loadKey(installation));
}
