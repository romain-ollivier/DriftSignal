import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseFragment } from 'parse5';
import { validIssueKey, validPageId } from '../src/core.mjs';
import { findCatalogueLink } from '../src/discovery/catalogue-link.mjs';
import { cqlFromIntent, normalizeCqlResponse, resolveDirectPage, trustedConfluenceOrigin } from '../src/discovery/confluence-cql.mjs';
import { jiraDescriptionForEvidence } from '../src/investigation/adf-source-guards.mjs';
import { importBundle } from './calibration-lot-a.mjs';

const profiles = ['A', 'B'];
const witnesses = [
  { page: 'dispatch-runbook', term: 'waybill-edge' },
  { page: 'agate-catalogue', term: 'agate-sweep' },
  { page: 'order-restart-guide', term: 'order-replay' },
  { page: 'clearing-private-guide', term: 'amber-clearing' },
];
const editorIds = new Set(['local-id', 'data-local-id', 'data-table-local-id']);
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const numericId = value => typeof value === 'string' && validPageId(value);

function sourceIds(records, assigned, valid, complete) {
  if (!assigned || typeof assigned !== 'object' || Array.isArray(assigned)) {
    throw new Error('Expected an object of logical IDs to physical IDs.');
  }
  const known = new Set(records.map(record => record.logicalId));
  if (Object.keys(assigned).some(id => !known.has(id))) {
    throw new Error('The mapping contains an unknown logical ID.');
  }
  const used = new Set();
  return Object.fromEntries(records.map(({ logicalId }) => {
    const id = assigned[logicalId] ?? null;
    if ((id === null ? complete : !valid(id)) || (id !== null && used.has(id))) {
      throw new Error('Missing, invalid or duplicate ID for ' + logicalId + '.');
    }
    if (id !== null) used.add(id);
    return [logicalId, id];
  }));
}

function stagingMapping(bundle, input, complete = false) {
  const { site, projectKey, issueTypeId, spaceKey, spaceId } = input;
  const sourceSha256 = digest([bundle.tickets, bundle.pages, bundle.links, bundle.acl]);
  if (!site || trustedConfluenceOrigin(site) !== site ||
      typeof projectKey !== 'string' || !validIssueKey(projectKey + '-1') || projectKey === 'DSBENCH' ||
      typeof spaceKey !== 'string' || !/^[A-Z0-9_]+$/.test(spaceKey) || spaceKey === 'DSBMK' ||
      !numericId(spaceId) || !numericId(issueTypeId) ||
      (input.corpusRevision != null && input.corpusRevision !== bundle.corpusRevision) ||
      (input.sourceSha256 != null && input.sourceSha256 !== sourceSha256)) {
    throw new Error('Use an explicit Atlassian test site, dedicated project and space, and the current corpus revision.');
  }
  const tickets = sourceIds(bundle.tickets, input.tickets ?? {},
    key => validIssueKey(key) && key.startsWith(projectKey + '-'), complete);
  const pages = sourceIds(bundle.pages, input.pages ?? {}, numericId, complete);
  return { corpusRevision: bundle.corpusRevision, sourceSha256, site, projectKey, issueTypeId, spaceKey, spaceId, tickets, pages };
}

function pageBody(bundle, page, ids) {
  let storage = page.body.value;
  for (const { to, label } of bundle.links.filter(link => link.from === page.logicalId)) {
    if (!ids[to]) return null;
    if (!label || storage.split(label).length !== 2) {
      throw new Error('The catalogue link must have a single exact label.');
    }
    storage = storage.replace(label, '<a href="/wiki/pages/' + ids[to] + '">' + label + '</a>');
  }
  return storage;
}

export function planStagingImport(corpus, input) {
  const bundle = importBundle(corpus);
  const mapping = stagingMapping(bundle, input);
  const tickets = bundle.tickets.filter(ticket => !mapping.tickets[ticket.logicalId]).map(({ logicalId, fields }) => ({
    logicalId, method: 'POST', path: '/rest/api/3/issue',
    body: { fields: { ...fields, project: { key: mapping.projectKey }, issuetype: { id: mapping.issueTypeId } } },
  }));
  const pages = [];
  const waitingForLinks = [];
  for (const page of bundle.pages.filter(page => !mapping.pages[page.logicalId])) {
    const storage = pageBody(bundle, page, mapping.pages);
    if (storage === null) {
      waitingForLinks.push(page.logicalId);
      continue;
    }
    pages.push({
      logicalId: page.logicalId, method: 'POST', path: '/wiki/api/v2/pages',
      body: { spaceId: mapping.spaceId, status: page.status, title: page.title,
        body: { representation: 'storage', value: storage } },
    });
  }
  return { mapping, tickets, pages, waitingForLinks, access: bundle.acl };
}

function storageSignature(body, site) {
  function nodes(children, verbatim, parent) {
    return children.flatMap(node => {
      if (node.nodeName === '#comment') return [];
      if (node.nodeName === '#text') {
        const text = verbatim ? node.value : node.value.replace(/\s+/g, ' ').trim();
        return text ? [text] : [];
      }
      const attrs = (node.attrs ?? []).filter(attr => !editorIds.has(attr.name)).map(({ name, value }) => {
        if (name !== 'href') return [name, value];
        const target = resolveDirectPage(new URL(value, site).href, site);
        return [name, target ? 'page:' + target.pageId : value];
      }).sort(([left], [right]) => left < right ? -1 : Number(left > right));
      let content = node.childNodes ?? [];
      // Confluence can group rows and wrap single cell or list-item text in a paragraph.
      // Retain row order, header cells, attributes and separate paragraphs.
      if (parent === 'table' && ['thead', 'tbody'].includes(node.nodeName) && !attrs.length) {
        return nodes(content, verbatim, node.nodeName);
      }
      if (['li', 'td', 'th'].includes(node.nodeName)) {
        const blocks = content.filter(child =>
          child.nodeName !== '#comment' && (child.nodeName !== '#text' || child.value.trim()));
        const [paragraph] = blocks;
        if (blocks.length === 1 && paragraph.nodeName === 'p' &&
            (paragraph.attrs ?? []).every(attr => editorIds.has(attr.name))) {
          content = paragraph.childNodes;
        }
      }
      return [[node.nodeName, attrs, nodes(content, verbatim || ['pre', 'code'].includes(node.nodeName), node.nodeName)]];
    });
  }
  return digest(nodes(parseFragment(body).childNodes, false));
}

async function required(get, profile, path, label) {
  const { status, data } = await get(profile, path);
  if (status !== 200 || !data || typeof data !== 'object') {
    throw new Error(profile + ': ' + label + ' unavailable (HTTP ' + status + ').');
  }
  return data;
}

export async function verifyStagingCorpus(corpus, input, get) {
  const bundle = importBundle(corpus);
  const mapping = stagingMapping(bundle, input, true);
  const { corpusRevision, sourceSha256, site, projectKey, spaceKey, spaceId } = mapping;
  const accounts = Object.fromEntries(await Promise.all(profiles.map(async profile => {
    const self = await required(get, profile, '/rest/api/3/myself', 'Jira identity');
    if (typeof self.accountId !== 'string' || !self.accountId.trim() || self.active === false ||
        self.accountType === 'anonymous') throw new Error(profile + ': a Jira account is required.');
    return [profile, self];
  })));
  if (accounts.A.accountId === accounts.B.accountId) throw new Error('A and B must be distinct Atlassian accounts.');

  const access = new Map(bundle.acl.map(rule => [rule.page, rule.readProfiles]));
  const byProfile = {};
  for (const profile of profiles) {
    const space = await required(get, profile, '/wiki/api/v2/spaces/' + spaceId, 'Confluence space');
    if (String(space.id) !== spaceId || space.key !== spaceKey || space.status !== 'current') {
      throw new Error(profile + ': the Confluence space does not match the mapping.');
    }
    const tickets = {};
    for (const ticket of bundle.tickets) {
      const key = mapping.tickets[ticket.logicalId];
      const issue = await required(get, profile, '/rest/api/3/issue/' + key +
        '?fields=summary,description,status,components,updated', 'ticket ' + ticket.logicalId);
      const { fields } = issue;
      const description = jiraDescriptionForEvidence(issue);
      if (issue.key !== key || !fields || fields.summary !== ticket.fields.summary ||
          description !== jiraDescriptionForEvidence({ fields: ticket.fields }) ||
          typeof fields.updated !== 'string' || !Number.isFinite(Date.parse(fields.updated))) {
        throw new Error(profile + ': Jira content or version differs for ' + ticket.logicalId + '.');
      }
      tickets[ticket.logicalId] = {
        key, updated: fields.updated,
        sha256: digest([fields.summary, description, fields.status?.id ?? null,
          (fields.components ?? []).map(component => component.name).sort()]),
      };
    }

    const pages = {};
    let deniedPages = 0;
    for (const page of bundle.pages) {
      const id = mapping.pages[page.logicalId];
      const { status, data } = await get(profile, '/wiki/api/v2/pages/' + id + '?body-format=storage');
      if (!access.get(page.logicalId).includes(profile)) {
        if (status !== 403 && status !== 404) {
          throw new Error(profile + ': expected a Confluence access refusal (HTTP ' + status + ').');
        }
        deniedPages++;
        continue;
      }
      const version = data?.version?.number;
      const body = data?.body?.storage?.value;
      if (status !== 200 || String(data?.id) !== id || String(data?.spaceId) !== spaceId ||
          data?.status !== 'current' || data?.title !== page.title ||
          !Number.isSafeInteger(version) || version < 1 || typeof body !== 'string') {
        throw new Error(profile + ': published source unavailable for ' + page.logicalId + ' (HTTP ' + status + ').');
      }
      const link = bundle.links.find(link => link.from === page.logicalId);
      if (link && findCatalogueLink(data, { siteId: site, pageId: id })?.pageId !== mapping.pages[link.to]) {
        throw new Error(profile + ': the published catalogue link cannot be followed for ' + page.logicalId + '.');
      }
      const sha256 = storageSignature(body, site);
      if (sha256 !== storageSignature(pageBody(bundle, page, mapping.pages), site)) {
        throw new Error(profile + ': Confluence content differs for ' + page.logicalId + '.');
      }
      pages[page.logicalId] = { id, version, sha256 };
    }

    for (const witness of witnesses) {
      const id = mapping.pages[witness.page];
      const cql = cqlFromIntent({ strategy: 'confluence_cql', mode: 'term', searchText: witness.term }) + ' AND id = ' + id;
      const query = new URLSearchParams({ cql, limit: '20' });
      const response = await required(get, profile, '/wiki/rest/api/search?' + query, 'CQL witness');
      const search = normalizeCqlResponse(response);
      const visible = search.results.some(result => result.id === id);
      if (search.siteId !== site || visible !== access.get(witness.page).includes(profile)) {
        throw new Error(profile + ': the CQL witness does not match the expected visibility.');
      }
    }
    const { accountId, locale, timeZone } = accounts[profile];
    byProfile[profile] = { operator: digest([site, accountId]), locale: locale ?? null, timeZone: timeZone ?? null,
      tickets, pages, deniedPages, cqlWitnesses: witnesses.length };
  }

  const shared = Object.fromEntries(Object.keys(byProfile.B.pages).map(id => [id, byProfile.A.pages[id]]));
  if (digest(byProfile.A.tickets) !== digest(byProfile.B.tickets) || digest(shared) !== digest(byProfile.B.pages)) {
    throw new Error('The source versions changed between the two profiles. Run the preflight again.');
  }
  const snapshot = { corpusRevision, sourceSha256, site, projectKey, spaceKey, spaceId, profiles: byProfile };
  return { ...snapshot, snapshotSha256: digest(snapshot), verifiedAt: new Date().toISOString() };
}

function stagingReader(site, env) {
  const headers = Object.fromEntries(profiles.map(profile => {
    const email = env['DRIFTSIGNAL_STAGING_' + profile + '_EMAIL'];
    const token = env['DRIFTSIGNAL_STAGING_' + profile + '_TOKEN'];
    if (!email || !token) throw new Error('Configure read credentials locally for account ' + profile + '.');
    const authorization = 'Basic ' + Buffer.from(email + ':' + token).toString('base64');
    return [profile, { Accept: 'application/json', Authorization: authorization }];
  }));
  return async (profile, path) => {
    const response = await fetch(new URL(path, site), {
      method: 'GET', headers: headers[profile], redirect: 'error', signal: AbortSignal.timeout(15000),
    });
    const data = response.ok ? await response.json().catch(() => {
      throw new Error(profile + ': Atlassian did not return a JSON response.');
    }) : null;
    return { status: response.status, data };
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const [command, filename, ...rest] = process.argv.slice(2);
    if (!['plan', 'verify'].includes(command) || !filename || rest.length) {
      throw new Error('Usage: node scripts/calibration-staging.mjs plan|verify mapping.json');
    }
    const corpus = JSON.parse(readFileSync(new URL('../fixtures/lot-a/corpus.json', import.meta.url), 'utf8'));
    const input = JSON.parse(readFileSync(filename, 'utf8'));
    const result = command === 'plan' ? planStagingImport(corpus, input) :
      await verifyStagingCorpus(corpus, input, stagingReader(input.site, process.env));
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    process.stderr.write('Staging corpus: ' + error.message + '\n');
    process.exitCode = 1;
  }
}
