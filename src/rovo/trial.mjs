import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { htmlToPlainText, validIssueKey, validPageId } from '../core.mjs';
import { createPublicationBaseline, reviewPublishedReplacement } from '../evidence/publication-review.mjs';
import { readPublishedBlocks } from '../evidence/published-page.mjs';
import { jiraDescriptionForEvidence } from '../investigation/adf-source-guards.mjs';
import { assertViewedSource } from '../investigation/viewed-source.mjs';
import { verifiedCatalogueProof } from './catalogue-proof.mjs';

const SESSION_MS = 10 * 60 * 1000;
const DRAFT_MS = 24 * 60 * 60 * 1000;
const MAX_TOKEN = 8192;

export class TrialSourceUnavailable extends Error {
  constructor() {
    super('Recheck the current Jira and Confluence sources.');
  }
}

export class TrialQuestionOnly extends Error {
  constructor() {
    super('Ask for the missing evidence in Rovo chat.');
  }
}

export function trialConfig(appContext, env) {
  const issueKey = env.DRIFTSIGNAL_TRIAL_ISSUE;
  const pageId = env.DRIFTSIGNAL_TRIAL_PAGE;
  const cataloguePageId = env.DRIFTSIGNAL_TRIAL_CATALOGUE_PAGE || null;
  const secret = env.DRIFTSIGNAL_TRIAL_SECRET;
  const mode = env.DRIFTSIGNAL_TRIAL_MODE ?? 'draft';
  const installation = appContext?.installationAri?.installationId;
  if (appContext?.environmentType !== 'STAGING' || !installation
      || !validIssueKey(issueKey) || issueKey.startsWith('DSBENCH-') || !validPageId(pageId)
      || (cataloguePageId !== null && (!validPageId(cataloguePageId) || cataloguePageId === pageId))
      || typeof secret !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(secret)
      || (mode !== 'draft' && mode !== 'question')) return null;
  const key = Buffer.from(secret, 'base64url');
  if (key.length !== 32 || key.toString('base64url') !== secret) return null;
  return { issueKey, pageId, cataloguePageId, key, installation, mode };
}

export function isTrialTarget(config, { issueKey, pageId } = {}) {
  return Boolean(config && issueKey === config.issueKey && pageId === config.pageId);
}

export function trialActor(context) {
  const direct = context?.accountId;
  const principal = context?.principal?.accountId;
  const actor = direct ?? principal;
  if (typeof actor !== 'string' || !actor.trim() || actor.length > 200
      || context?.accountType === 'anonymous' || (direct && principal && direct !== principal)) {
    throw new Error('An authenticated reviewer is required.');
  }
  return actor;
}

const purpose = type => Buffer.from('driftsignal:rovo-trial:v1:' + type);

function seal(key, type, data) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv).setAAD(purpose(type));
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(data), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url');
}

function unseal(config, actor, type, token, now) {
  if (!config || typeof token !== 'string' || token.length > MAX_TOKEN
      || !/^[A-Za-z0-9_-]+$/.test(token)) throw new Error('Invalid trial reference.');
  const encoded = Buffer.from(token, 'base64url');
  if (encoded.length <= 28 || encoded.toString('base64url') !== token) {
    throw new Error('Invalid trial reference.');
  }
  const decipher = createDecipheriv('aes-256-gcm', config.key, encoded.subarray(0, 12))
    .setAAD(purpose(type)).setAuthTag(encoded.subarray(12, 28));
  const value = JSON.parse(Buffer.concat([decipher.update(encoded.subarray(28)), decipher.final()]));
  if (value.actor !== actor || value.installation !== config.installation || value.mode !== config.mode
      || value.expiresAt <= now) {
    throw new Error('Trial reference expired or unavailable.');
  }
  return value;
}

function boundedEvidence(text) {
  return text.split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean).slice(0, 12).join('\n').slice(0, 1400);
}

function evidence({ issue, page, source, catalogueProof }, mode) {
  const body = page.body.storage.value;
  const text = catalogueProof
    ? readPublishedBlocks(body).blocks.map(block => block.text).join('\n')
    : htmlToPlainText(body);
  return {
    mode,
    source,
    jira: boundedEvidence(jiraDescriptionForEvidence(issue)),
    confluence: boundedEvidence(text),
    ...(catalogueProof ? { catalogue: {
      service: catalogueProof.service,
      section: catalogueProof.section,
      quote: catalogueProof.quote,
    } } : {}),
  };
}

function draftFrom(input, evidence) {
  if (evidence.mode === 'question') throw new TrialQuestionOnly();
  const { jiraQuote, before, after } = input ?? {};
  const texts = [jiraQuote, before, after];
  if (texts.some(text => typeof text !== 'string' || !text.trim() || Buffer.byteLength(text) > 700)
      || !evidence.jira.includes(jiraQuote) || !evidence.confluence.includes(before)
      || before.trim() === after.trim()) throw new Error('A replacement and literal source quotes are required.');
  return { jiraQuote, before, after, ...(evidence.catalogue ? { catalogueQuote: evidence.catalogue.quote } : {}) };
}

function draftKey(config, actor, source) {
  const identity = [config.installation, actor, source.issueKey, source.pageId,
    source.jiraUpdated, source.pageVersion];
  if (source.catalogue) identity.push(source.catalogue.pageId, source.catalogue.pageVersion, source.catalogue.digest);
  return 'rovo-trial:v1:' + createHash('sha256').update(JSON.stringify(identity)).digest('hex');
}

function displayDraft({ source, draft, expiresAt }) {
  return { source, draft, expiresAt };
}

function assertTrialSource(current, expected) {
  assertViewedSource(current, expected);
  if (!isDeepStrictEqual(current.catalogue, expected.catalogue)) throw new TrialSourceUnavailable();
}

export function createRovoTrial({ readSources, readCatalogue, storage, signChannel, publish, now = Date.now }) {
  async function currentSources(config, viewed, allowNewerPublication = false) {
    if (!isTrialTarget(config, viewed) || !Number.isSafeInteger(viewed?.pageVersion) ||
        viewed.pageVersion < 1 ||
        (viewed.catalogue?.pageId ?? null) !== (config.cataloguePageId ?? null)) throw new TrialSourceUnavailable();
    try {
      const current = await readSources(viewed.issueKey, viewed.pageId);
      const expected = allowNewerPublication && current.source.pageVersion >= viewed.pageVersion
        ? { ...viewed, pageVersion: current.source.pageVersion }
        : viewed;
      assertViewedSource(current.source, expected);
      if (!config.cataloguePageId) return current;
      const catalogue = await readCatalogue(config.cataloguePageId);
      const proof = verifiedCatalogueProof(current, catalogue, config.cataloguePageId);
      if (!proof || !isDeepStrictEqual(proof.snapshot, viewed.catalogue)) throw new TrialSourceUnavailable();
      return { ...current, source: { ...current.source, catalogue: proof.snapshot }, catalogueProof: proof };
    } catch {
      throw new TrialSourceUnavailable();
    }
  }

  async function currentEvidence(config, viewed) {
    return evidence(await currentSources(config, viewed), config.mode);
  }

  function channel(session) {
    return 'driftsignal-rovo-' + session.id;
  }

  function claims(session) {
    return { session: session.id, installation: session.installation, actor: session.actor };
  }

  return {
    currentEvidence,
    async start(config, actor, viewed) {
      const { source, mode } = await currentEvidence(config, viewed);
      const session = {
        id: randomUUID(), installation: config.installation, actor, source, mode, expiresAt: now() + SESSION_MS,
      };
      const reference = seal(config.key, 'case', session);
      if (mode === 'question') return { mode, reference };
      return {
        mode,
        reference,
        channel: channel(session),
        subscriptionToken: await signChannel(channel(session), claims(session), 'subscribe'),
      };
    },
    async readEvidence(config, actor, reference) {
      const session = unseal(config, actor, 'case', reference, now());
      return currentEvidence(config, session.source);
    },
    async prepare(config, actor, input) {
      const session = unseal(config, actor, 'case', input?.reference, now());
      const current = await currentEvidence(config, session.source);
      const draft = draftFrom(input, current);
      const proposal = seal(config.key, 'proposal', { ...session, draft });
      const token = await signChannel(channel(session), claims(session), 'publish');
      await publish(channel(session), { proposal }, token);
    },
    async preview(config, actor, viewed, proposal) {
      const incoming = unseal(config, actor, 'proposal', proposal, now());
      const current = await currentEvidence(config, viewed);
      assertTrialSource(current.source, incoming.source);
      return {
        source: current.source,
        draft: draftFrom(incoming.draft, current),
        confirmation: seal(config.key, 'confirmation', incoming),
      };
    },
    async save(config, actor, viewed, confirmation, displayedDraft) {
      const incoming = unseal(config, actor, 'confirmation', confirmation, now());
      const sources = await currentSources(config, viewed);
      const current = evidence(sources, config.mode);
      assertTrialSource(current.source, incoming.source);
      const draft = draftFrom(incoming.draft, current);
      if (!isDeepStrictEqual(displayedDraft, draft)) throw new Error('Review the exact proposed text first.');

      const key = draftKey(config, actor, current.source);
      const verification = createPublicationBaseline(sources.page.body.storage.value, draft,
        jiraDescriptionForEvidence(sources.issue), { preserveRemainingInstructions: Boolean(sources.catalogueProof) });
      const record = { source: current.source, draft, verification, expiresAt: now() + DRAFT_MS };
      try {
        await storage.putNew(key, record);
        return displayDraft(record);
      } catch (error) {
        // Resolve a duplicate submit or an uncertain write without overwriting the winner.
        const saved = await storage.get(key);
        if (saved?.expiresAt > now() && isDeepStrictEqual(saved.source, current.source)
            && isDeepStrictEqual(saved.draft, draft)) return displayDraft(saved);
        throw error;
      }
    },
    async load(config, actor, viewed) {
      const current = await currentEvidence(config, viewed);
      const { source } = current;
      if (current.mode === 'question') return null;
      const saved = await storage.get(draftKey(config, actor, source));
      if (!(saved?.expiresAt > now()) || !isDeepStrictEqual(saved.source, source)) return null;
      return displayDraft({ ...saved, draft: draftFrom(saved.draft, current) });
    },
    async recheck(config, actor, viewed, reviewedVersion = viewed?.pageVersion) {
      if (config?.mode === 'question') throw new TrialQuestionOnly();
      const current = await currentSources(config, viewed, true);
      const { source } = current;
      const versions = {
        reviewedVersion, publishedVersion: source.pageVersion,
        ...(source.catalogue ? { catalogueVersion: source.catalogue.pageVersion } : {}),
      };
      if (!Number.isSafeInteger(reviewedVersion) || reviewedVersion < 1 || reviewedVersion > source.pageVersion) {
        throw new Error('Choose a valid reviewed page version.');
      }
      const baselineSource = { ...source, pageVersion: reviewedVersion };
      const saved = await storage.get(draftKey(config, actor, baselineSource));
      if (!(saved?.expiresAt > now()) || !isDeepStrictEqual(saved.source, baselineSource)) {
        return { ...versions, status: 'draft_unavailable' };
      }
      if (typeof saved.draft?.jiraQuote !== 'string' ||
          !boundedEvidence(jiraDescriptionForEvidence(current.issue)).includes(saved.draft.jiraQuote) ||
          (current.catalogueProof && saved.draft.catalogueQuote !== current.catalogueProof.quote)) {
        throw new TrialSourceUnavailable();
      }
      if (source.pageVersion === reviewedVersion) {
        return { ...versions, status: 'awaiting_publication' };
      }
      return {
        ...versions,
        ...reviewPublishedReplacement(current.page.body.storage.value, saved.draft, saved.verification),
      };
    },
  };
}
