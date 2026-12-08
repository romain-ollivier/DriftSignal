/**
 * Forge LLM model used when no environment variable overrides it.
 * Its announced retirement is not before 17 February 2027, after the
 * Codegeist 2026 judging period.
 */
export const DEFAULT_REVIEW_MODEL = 'claude-sonnet-4-6';

/** Unset uses the default; `off` disables the model-assisted step. */
export function configuredModel(value) {
  if (value === undefined || value === null) return DEFAULT_REVIEW_MODEL;
  const model = String(value).trim();
  return !model || model.toLowerCase() === 'off' ? null : model;
}
