import { randomBytes } from 'node:crypto';

/** App storage is partitioned per installation, so each site gets its own key. */
export const INSTALLATION_KEY_RECORD = 'driftsignal:review-seal:v1';

function decode(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(value)) return null;
  const key = Buffer.from(value, 'base64url');
  return key.length === 32 && key.toString('base64url') === value ? key : null;
}

/**
 * Load the installation's sealing key, creating it on first use.
 * A concurrent first use keeps whichever create-only write won.
 */
export async function loadInstallationKey(storage, { random = randomBytes } = {}) {
  const existing = await storage.get(INSTALLATION_KEY_RECORD);
  if (existing !== undefined && existing !== null) {
    const key = decode(existing);
    if (!key) throw new Error('The installation review key is invalid.');
    return key;
  }
  try {
    await storage.putNew(INSTALLATION_KEY_RECORD, random(32).toString('base64url'));
  } catch {
    // Another invocation created the key first, or the write response was lost.
  }
  const key = decode(await storage.get(INSTALLATION_KEY_RECORD));
  if (!key) throw new Error('The installation review key is unavailable.');
  return key;
}
