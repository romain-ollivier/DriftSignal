import { validPageId } from '../core.mjs';
import { catalogueLinkMatchesTarget, isCatalogueTitle } from './catalogue-link.mjs';
import { catalogueOperationScopes } from '../evidence/operational-impact.mjs';
import { rankForRead } from './read-priority.mjs';

/**
 * B1 retrieval and candidate fusion, independent of Forge.
 *
 * Gateway contract:
 * - searchConfluence(intent, { limit }) => { siteId, results: [{id,title,url}],
 *   hasMore?: boolean } (exactly one search response per intent)
 * - readPage(pageId, siteId) => Confluence v2 page object
 * - resolveDirectLink?(url) => {siteId, pageId, sameTenant: true}
 *   The adapter MUST verify the current Atlassian tenant before returning
 *   sameTenant=true. The readPage request MUST be made as the current user.
 *
 * IMPORTANT: This return value is INTERNAL diagnostic data, including identities
 * of search hits that were not read. Never return it directly from a Forge
 * resolver to Custom UI; produce a permission-aware projection separately.
 *
 * This stage performs retrieval, not document relevance classification.
 */
function checkBound(value, name, max) {
  if (!Number.isInteger(value) || value < 0 || value > max) {
    throw new RangeError(name + ' must be an integer from 0 to ' + max + '.');
  }
}

function isSearchResult(value) {
  return value && typeof value === 'object' && validPageId(value.id);
}

function failure(stage, code, id = null) {
  return id ? { stage, code, operationId: id } : { stage, code };
}

function usablePageBody(page) {
  return typeof page?.body?.storage?.value === 'string' &&
    page.body.storage.value.trim().length > 0;
}

/**
 * Keep all routes to a candidate and choose candidates round-robin across
 * primary query families, rather than letting a broad first query use every
 * body-read slot. The first matching direct link is considered first.
 */
function selectForRead(candidates, queries, readBudget, readPriority, excerpts, declaresService = new Set()) {
  const ordered = [];
  const selected = new Set();
  const push = (candidate) => {
    if (candidate && !selected.has(candidate.key)) {
      selected.add(candidate.key);
      ordered.push(candidate);
    }
  };

  for (const candidate of candidates) {
    if (candidate.paths.some((path) => path.kind === 'direct_link')) push(candidate);
  }
  const directCount = ordered.length;

  const familyOrder = [...new Set(queries.map((q) => q.families[0] ?? 'unknown'))];
  const queues = new Map(familyOrder.map((family) => [family, []]));
  for (const candidate of candidates) {
    for (const family of familyOrder) {
      if (candidate.paths.some((path) => path.kind === 'cql' && path.families.includes(family))) {
        queues.get(family).push(candidate);
      }
    }
  }
  for (const queue of queues.values()) {
    // A page whose search excerpt shows the changed service's own declaration line is that
    // service's runbook or catalogue: read it before pages that only mention the service.
    queue.sort((a, b) => {
      const rankOf = (c) => Math.min(...c.paths.filter((path) => path.kind === 'cql').map((path) => path.rawRank));
      return Number(declaresService.has(b)) - Number(declaresService.has(a)) ||
        rankOf(a) - rankOf(b) || a.key.localeCompare(b.key, 'en');
    });
  }

  let remaining = true;
  while (remaining) {
    remaining = false;
    for (const family of familyOrder) {
      const queue = queues.get(family);
      if (!queue.length) continue;
      remaining = true;
      push(queue.shift());
    }
  }
  // Fallback for candidates from a query whose family metadata is absent.
  for (const candidate of candidates) push(candidate);
  const ordinary = ordered.slice(directCount);
  const selection = (readPriority
    ? [...ordered.slice(0, directCount), ...rankForRead(ordinary, excerpts, readPriority)]
    : ordered).slice(0, readBudget);
  selection.forEach((candidate, i) => { candidate.selectionRank = i + 1; });
  return selection;
}

function chooseCatalogueHop(links, assisted, serviceId) {
  if (!links.length) return {};
  let origins = links;
  if (assisted) {
    // A guide found independently by CQL can itself link onward. Only the
    // incoming hop is eligible. Cycles and competing catalogues need context.
    const targets = new Set(links.map(link => link.siteId + ':' + link.pageId));
    origins = links.filter(link => !targets.has(link.siteId + ':' + link.sourcePageId));
  }
  const [first] = origins;
  if (!first || links.some(link => link.siteId !== first.siteId ||
      (link.pageId !== first.pageId && !(assisted && link.sourcePageId === first.pageId)))) {
    return { ambiguous: true };
  }
  const matched = serviceId ? origins.filter(link => link.serviceId === serviceId) : [];
  const sources = matched.length ? matched : origins;
  const link = sources.reduce((prior, next) => next.sourcePageId < prior.sourcePageId ? next : prior);
  return { link };
}

function chooseOperationalHops(links, scopes, service) {
  const matches = new Map();
  const targetScopes = new Map();
  let ambiguous = false;
  if (!service || links.some(link => link.siteId !== links[0].siteId)) return { hops: [], ambiguous: true };
  for (const link of links) {
    if (link.serviceId !== service) continue;
    const linked = catalogueOperationScopes(link, scopes);
    const assigned = targetScopes.get(link.pageId) ?? new Set();
    for (const scope of linked) {
      assigned.add(scope);
      const destinations = matches.get(scope) ?? new Map();
      const previous = destinations.get(link.pageId);
      if (!previous || link.sourcePageId < previous.sourcePageId) destinations.set(link.pageId, link);
      matches.set(scope, destinations);
    }
    targetScopes.set(link.pageId, assigned);
  }
  const hops = [];
  for (const scope of scopes) {
    const destinations = matches.get(scope);
    if (!destinations) continue;
    const [link] = destinations.values();
    if (destinations.size !== 1 || targetScopes.get(link.pageId).size !== 1) ambiguous = true;
    else hops.push(link);
  }
  return { hops, ambiguous };
}

export async function runB1Retrieval(plan, gateway, options = {}) {
  if (!plan || !Array.isArray(plan.queries) || !Array.isArray(plan.directLinks)) {
    throw new TypeError('A B1 discovery query plan is required.');
  }
  if (typeof gateway?.searchConfluence !== 'function' || typeof gateway.readPage !== 'function') {
    throw new TypeError('Gateway searchConfluence and readPage functions are required.');
  }
  const readBudget = options.readBudget ?? 10;
  const searchLimit = options.searchLimit ?? 20;
  const maxCqlCalls = options.maxCqlCalls ?? 4;
  checkBound(readBudget, 'readBudget', 15);
  checkBound(searchLimit, 'searchLimit', 50);
  if (searchLimit === 0) throw new RangeError('searchLimit must be greater than zero.');
  checkBound(maxCqlCalls, 'maxCqlCalls', 20);

  const now = options.now ?? (() => performance.now());
  const start = now();
  const report = {
    schemaVersion: '1.0',
    variant: 'B1_RETRIEVAL',
    issueKey: plan.issueKey,
    decision: 'NOT_EVALUATED',
    // This stage is deliberately NOT a drift/relevance classifier.
    execution: { status: 'COMPLETE_WITHIN_BUDGET', errors: [] },
    requests: [],
    candidates: [],
    coverage: {
      cqlCallsAttempted: 0,
      directLinksAttempted: 0,
      rawHits: 0,
      uniqueCandidates: 0,
      selectedForRead: 0,
      fetchedPages: 0,
      usableBodies: 0,
      failedReads: 0,
      unusableBodies: 0,
      queriesWithMoreResults: 0,
      queriesNotExecuted: Math.max(0, plan.queries.length - maxCqlCalls),
      directLinksNotResolved: 0,
      readBudgetTruncated: false,
      limitations: [
        'Only the first CQL response per intent is read; pagination is deferred.',
        'Content relevance is not evaluated at the retrieval stage.',
      ],
    },
    elapsedMs: 0,
  };
  const candidates = new Map();
  // Search excerpts are ephemeral ranking input. Keep them out of returned
  // candidates, even inside internal diagnostics.
  const excerpts = new WeakMap();
  const declaresService = new Set();
  const serviceId = typeof options.catalogueService === 'string' && options.catalogueService ? options.catalogueService : null;
  const serviceDeclaration = serviceId && new RegExp('(?:^|[\\s>])service(?:\\s+id)?\\s*:\\s*' +
    serviceId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\p{L}\\p{N}_-])', 'iu');
  const add = (siteId, id, title, url, path) => {
    if (typeof siteId !== 'string' || !siteId.trim() || !validPageId(id)) return;
    const key = siteId + ':' + String(id);
    if (!candidates.has(key)) {
      candidates.set(key, {
        key,
        siteId,
        pageId: String(id),
        title: title ?? null,
        url: url ?? null,
        paths: [],
        selectionRank: null,
        readStatus: 'not_attempted',
        bodyStatus: 'not_attempted',
      });
    }
    const candidate = candidates.get(key);
    if (path) candidate.paths.push(path);
    return candidate;
  };

  const queries = plan.queries.slice(0, maxCqlCalls);
  for (const intent of queries) {
    const started = now();
    report.coverage.cqlCallsAttempted++;
    try {
      const response = await gateway.searchConfluence(intent, { limit: searchLimit });
      if (!response || !Array.isArray(response.results) || typeof response.siteId !== 'string') {
        throw new Error('Malformed search response.');
      }
      const results = response.results.slice(0, searchLimit);
      const hasMore = response.hasMore === true || response.results.length > searchLimit;
      report.coverage.rawHits += results.length;
      if (hasMore) report.coverage.queriesWithMoreResults++;
      report.requests.push({
        queryId: intent.id,
        families: intent.families,
        outcome: 'ok',
        rawHits: results.length,
        hasMore,
        elapsedMs: Math.max(0, now() - started),
      });
      for (const [index, hit] of results.entries()) {
        if (!isSearchResult(hit)) continue;
        const candidate = add(response.siteId, hit.id, hit.title, hit.url, {
          kind: 'cql',
          operationId: intent.id,
          rawRank: index + 1,
          families: [...(intent.families ?? [])],
          origins: intent.origins ?? [],
        });
        if (serviceDeclaration && candidate && typeof hit.excerpt === 'string' &&
            serviceDeclaration.test(hit.excerpt.replace(/@@@(?:end)?hl@@@/giu, ''))) {
          declaresService.add(candidate);
        }
        if (options.readPriority && candidate && typeof hit.excerpt === 'string') {
          const values = excerpts.get(candidate) ?? [];
          const excerpt = hit.excerpt.slice(0, 800);
          if (excerpt && !values.includes(excerpt) && values.length < 4) {
            values.push(excerpt);
            excerpts.set(candidate, values);
          }
        }
      }
    } catch {
      report.execution.status = 'PARTIAL';
      report.execution.errors.push(failure('cql', 'SEARCH_FAILED', intent.id));
      report.requests.push({
        queryId: intent.id,
        families: intent.families,
        outcome: 'failed',
        rawHits: 0,
        hasMore: null,
        elapsedMs: Math.max(0, now() - started),
      });
    }
  }


  // CQL can establish the tenant when Jira metadata was unavailable.
  // Candidate selection prioritizes verified direct links over search hits.
  for (const link of plan.directLinks) {
    if (typeof gateway.resolveDirectLink !== 'function') {
      report.coverage.directLinksNotResolved++;
      continue;
    }
    report.coverage.directLinksAttempted++;
    try {
      const resolved = await gateway.resolveDirectLink(link.url);
      if (resolved?.sameTenant !== true || !validPageId(resolved.pageId) ||
          typeof resolved.siteId !== 'string' || !resolved.siteId.trim()) {
        report.coverage.directLinksNotResolved++;
        continue;
      }
      const canonicalUrl = resolved.siteId + '/wiki/pages/viewpage.action?pageId=' + encodeURIComponent(resolved.pageId);
      add(resolved.siteId, resolved.pageId, null, canonicalUrl, {
        kind: 'direct_link',
        operationId: link.id,
        origins: link.origins,
      });
    } catch {
      report.coverage.directLinksNotResolved++;
      report.execution.status = 'PARTIAL';
      report.execution.errors.push(failure('direct_link', 'DIRECT_LINK_RESOLVE_FAILED', link.id));
    }
  }
  if (report.coverage.directLinksNotResolved) {
    report.execution.status = 'PARTIAL';
    report.coverage.limitations.push('Some planned direct links could not be verified.');
  }

  const all = [...candidates.values()];
  report.coverage.uniqueCandidates = all.length;
  const selected = selectForRead(all, queries, readBudget, options.readPriority, excerpts, declaresService);
  report.coverage.selectedForRead = selected.length;
  report.coverage.readBudgetTruncated = all.length > selected.length;
  const authorizedTargets = new Map();
  let readAttempts = 0;
  let catalogueRepresentationRead = false;
  async function readCandidate(candidate) {
    readAttempts++;
    try {
      const page = await gateway.readPage(candidate.pageId, candidate.siteId);
      candidate.readStatus = 'fetched';
      report.coverage.fetchedPages++;
      candidate.title = page?.title ?? candidate.title;
      if (usablePageBody(page)) {
        report.coverage.usableBodies++;
        candidate.bodyStatus = 'usable';
        authorizedTargets.set(candidate.key, { title: page.title, spaceId: page.spaceId });
        // Body intentionally excluded from the retrieval report; evaluation
        // can be a separate, explicitly authorized read/parse stage.
        return page;
      }
      candidate.bodyStatus = 'unusable';
      report.coverage.unusableBodies++;
      report.execution.status = 'PARTIAL';
      report.execution.errors.push(failure('page_body', 'UNUSABLE_BODY'));
    } catch {
      candidate.readStatus = 'failed';
      report.coverage.failedReads++;
      report.execution.status = 'PARTIAL';
      report.execution.errors.push(failure('page_fetch', 'PAGE_READ_FAILED'));
      // Remove the identity of a candidate that failed its permission-checked
      // body read. Internal source hit data must not escape to the UI.
      candidate.title = null;
      candidate.url = null;
    }
    return null;
  }

  const assisted = !options.findRelatedPages;
  const catalogueOperations = options.catalogueOperations ?? [];
  const independentOperations = assisted && Boolean(options.inspectCatalogue) && catalogueOperations.length > 1;
  const reserveForCatalogue = readBudget > 1 &&
    Boolean(options.findRelatedPages || options.inspectCatalogue || options.findRelatedPage);
  const primary = reserveForCatalogue ? selected.slice(0, readBudget - 1) : selected;
  const links = [];
  const catalogueTitles = new Set();
  const ambiguousSources = new Set();
  const incompleteSources = new Set();
  async function observe(page, candidate) {
    if (!page || !reserveForCatalogue) return;
    let inspected = assisted ? options.inspectCatalogue?.(page, candidate) : null;
    if (inspected?.nativeLinksUnverified && gateway.readCatalogueAdf &&
        (independentOperations || !catalogueRepresentationRead) && readAttempts < readBudget) {
      catalogueRepresentationRead = true;
      readAttempts++;
      report.coverage.catalogueRepresentationReads = (report.coverage.catalogueRepresentationReads ?? 0) + 1;
      try {
        const alternate = await gateway.readCatalogueAdf(page, candidate.siteId);
        inspected = options.inspectCatalogue(alternate, candidate);
      } catch {
        report.execution.status = 'PARTIAL';
        report.execution.errors.push(failure('catalogue', 'CATALOGUE_REPRESENTATION_FAILED'));
      }
    }
    if (inspected?.ambiguous) ambiguousSources.add(candidate.key);
    if (inspected?.incomplete) incompleteSources.add(candidate.key);
    const relatedPages = inspected?.links ?? options.findRelatedPages?.(page, candidate) ??
      [options.findRelatedPage?.(page, candidate)];
    for (const related of relatedPages) {
      if (related?.sourcePageId !== candidate.pageId || related.siteId !== candidate.siteId ||
          !validPageId(related.pageId) || String(related.pageId) === candidate.pageId) continue;
      links.push(related);
      if (typeof candidate.title === 'string') catalogueTitles.add(candidate.title.trim().toLowerCase());
    }
  }
  function decision() {
    const choice = chooseCatalogueHop(links, assisted, options.catalogueService);
    const destination = choice.link && choice.link.siteId + ':' + choice.link.pageId;
    if ([...ambiguousSources].some(key => key !== destination)) return { ambiguous: true };
    if ([...incompleteSources].some(key => key !== destination)) return { incomplete: true };
    return choice;
  }
  const exerciseCatalogueTitle = /\b(?:(?:catalog(?:ue)?|registry|register)(?:\s+for\s+|\s+)(?:exercises?|simulation|training|sandbox|staging|qa)|(?:exercise|simulation|training|sandbox|staging|qa)\s+(?:catalog(?:ue)?|registry|register))\b/iu;

  // Search titles help allocate the last read. The published relationship
  // still comes exclusively from the permission-checked catalogue body.
  function pendingCatalogue(link) {
    if (!assisted || !link) return false;
    const corroborated = options.catalogueService && options.catalogueService === link.serviceId;
    return all.some(candidate => {
      if (candidate.readStatus !== 'not_attempted' ||
          (candidate.siteId === link.siteId && candidate.pageId === link.pageId)) return false;
      if (typeof candidate.title !== 'string') return false;
      if (catalogueTitles.has(candidate.title.trim().toLowerCase())) return true;
      if (!competingCatalogue(candidate)) return false;
      if (!corroborated) return true;
      return candidate === nextOrdinary && !exerciseCatalogueTitle.test(candidate.title);
    });
  }
  // An unread page could still contradict the catalogues already read. When search excerpts show
  // which pages declare the changed service, only those can be a competing catalogue: a title such
  // as "Incident register" alone must not spend the reads the catalogue links need.
  const competingCatalogue = item => isCatalogueTitle(item.title) && (!declaresService.size || declaresService.has(item));
  let primaryReads = 0;
  for (const candidate of primary) {
    if (readAttempts >= (reserveForCatalogue ? readBudget - 1 : readBudget)) break;
    if (independentOperations && links.length >= catalogueOperations.length &&
        !ambiguousSources.size && !incompleteSources.size &&
        !selected.slice(primaryReads).some(competingCatalogue)) {
      const { hops } = chooseOperationalHops(links, catalogueOperations, options.catalogueService);
      const unreadHops = hops.filter(link => {
        const target = candidates.get(link.siteId + ':' + link.pageId);
        return !target || target.readStatus === 'not_attempted';
      }).length;
      if (readAttempts >= readBudget - unreadHops) break;
    }
    await observe(await readCandidate(candidate), candidate);
    primaryReads++;
  }
  const nextOrdinary = selected[primaryReads];
  if (catalogueRepresentationRead || independentOperations) {
    for (const omitted of selected.slice(primaryReads)) omitted.selectionRank = null;
  }
  if (reserveForCatalogue && independentOperations) {
    let selectedReads = primaryReads;
    async function readAdditional(candidate) {
      candidate.selectionRank = ++selectedReads;
      return readCandidate(candidate);
    }
    // Inspect the last ordinary catalogue before spending the remaining budget on targets.
    let unverifiedCompetition = false;
    if (nextOrdinary && readAttempts < readBudget && competingCatalogue(nextOrdinary)) {
      const page = await readAdditional(nextOrdinary);
      unverifiedCompetition = !page;
      await observe(page, nextOrdinary);
    }
    const { hops, ambiguous } = chooseOperationalHops(links, catalogueOperations, options.catalogueService);
    let verified = 0;
    if (!unverifiedCompetition && !ambiguousSources.size && !incompleteSources.size) {
      for (const link of hops) {
        if (pendingCatalogue(link)) continue;
        const key = link.siteId + ':' + link.pageId;
        let target = candidates.get(key);
        if (readAttempts < readBudget && (!target || target.readStatus === 'not_attempted')) {
          target ??= add(link.siteId, link.pageId, null, null);
          // The final ranked ordinary candidate can be the hop itself.
          await readAdditional(target);
        }
        if (target?.bodyStatus !== 'usable' || !catalogueLinkMatchesTarget(link, authorizedTargets.get(key))) continue;
        add(link.siteId, link.pageId, null, null, {
          kind: 'catalogue_link', families: ['catalogue_link'], sourcePageId: link.sourcePageId,
          sourceVersion: link.sourceVersion, section: link.section, quote: link.quote,
        });
        verified++;
      }
    }
    for (const candidate of selected.slice(primaryReads)) {
      if (readAttempts >= readBudget) break;
      if (candidate.readStatus === 'not_attempted') await readAdditional(candidate);
    }
    if (ambiguous || ambiguousSources.size) report.coverage.catalogueAmbiguous = true;
    if (verified < catalogueOperations.length) {
      report.coverage.catalogueIncomplete = true;
      report.execution.status = 'PARTIAL';
    }
    report.coverage.uniqueCandidates = candidates.size;
    report.coverage.selectedForRead = selectedReads;
    report.coverage.readBudgetTruncated = candidates.size > selectedReads;
  } else if (reserveForCatalogue) {
    let choice = decision();
    const deferredForCatalogue = pendingCatalogue(choice.link);
    let unverifiedCompetition = false;
    let hop;
    if (choice.link && !deferredForCatalogue) {
      const { siteId, pageId } = choice.link;
      const target = candidates.get(siteId + ':' + pageId) ?? add(siteId, pageId, null, null);
      if (target.readStatus === 'not_attempted') hop = target;
    }
    const finalCandidate = readAttempts < readBudget ? hop ?? nextOrdinary : null;
    if (finalCandidate) {
      if (nextOrdinary) nextOrdinary.selectionRank = null;
      finalCandidate.selectionRank = primaryReads + 1;
      const page = await readCandidate(finalCandidate);
      if (!hop && assisted) {
        unverifiedCompetition = deferredForCatalogue && !page;
        await observe(page, finalCandidate);
        choice = decision();
      }
    }
    const { link } = choice;
    const target = link && candidates.get(link.siteId + ':' + link.pageId);
    const usableTarget = target && (target.bodyStatus === 'usable' ||
      !link.nativeTarget && target === hop && target === finalCandidate);
    const targetMatches = link && catalogueLinkMatchesTarget(link, authorizedTargets.get(target?.key));
    if (usableTarget && targetMatches && !unverifiedCompetition && !pendingCatalogue(link)) {
      add(link.siteId, link.pageId, null, null, {
        kind: 'catalogue_link', families: ['catalogue_link'], sourcePageId: link.sourcePageId,
        sourceVersion: link.sourceVersion, section: link.section, quote: link.quote,
      });
    } else if (assisted && (choice.incomplete || unverifiedCompetition || link && (!usableTarget || !targetMatches || !hop))) {
      report.coverage.catalogueIncomplete = true;
    }
    if (assisted && choice.ambiguous) report.coverage.catalogueAmbiguous = true;
    report.coverage.uniqueCandidates = candidates.size;
    report.coverage.selectedForRead = primaryReads + Number(Boolean(finalCandidate));
    report.coverage.readBudgetTruncated = candidates.size > report.coverage.selectedForRead;
  }
  report.candidates = [...candidates.values()].map((candidate, index) => ({
    ...candidate,
    mergeRank: index + 1,
  }));
  if (report.coverage.queriesWithMoreResults) report.coverage.limitations.push('Some CQL queries have more pages available.');
  if (report.coverage.queriesNotExecuted) report.coverage.limitations.push('Some planned CQL queries exceeded the execution budget.');
  if (report.coverage.readBudgetTruncated) report.coverage.limitations.push('Some discovered pages exceeded the read budget.');
  if (report.coverage.failedReads || report.coverage.unusableBodies) report.coverage.limitations.push('Some selected pages could not be read or had no usable body.');
  if (queries.length > 0 && report.requests.every((r) => r.outcome === 'failed') &&
      report.coverage.directLinksAttempted === 0) {
    report.execution.status = 'FAILED';
  }
  report.elapsedMs = Math.max(0, now() - start);
  return report;
}
