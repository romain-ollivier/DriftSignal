import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { profileJiraChange } from '../src/discovery/change-profiler.mjs';
import { planDiscoveryQueries } from '../src/discovery/query-planner.mjs';
import { addNarrativeQueries, profileNarrative } from '../src/discovery/narrative-profile.mjs';
import { cqlFromIntent } from '../src/discovery/confluence-cql.mjs';
import { inspectCatalogue } from '../src/discovery/catalogue-link.mjs';
import { runInvestigation } from '../src/investigation/run-investigation.mjs';

// Offline replay. Expected page IDs and decision labels never enter these calls.
export async function replayIntelligenceRetrieval(ticket, { queryLimit, readLimit, hitLimit, directLinkLimit }) {
  const { issue, profiles } = ticket;
  if (![queryLimit, readLimit, hitLimit, directLinkLimit].every(Number.isSafeInteger) ||
      queryLimit < 1 || readLimit < 1 || hitLimit < 1 || directLinkLimit < 0 || !profiles?.length) {
    throw new Error('A frozen budget and authorized profile captures are required');
  }
  const profile = profileJiraChange(issue);
  const base = planDiscoveryQueries(profile, { maxCqlQueries: queryLimit, maxDirectLinks: directLinkLimit });
  const runs = new Map();
  for (const kind of ['reference', 'model']) {
    const narrative = await profileNarrative(issue, async () => ticket[kind + 'Proposal'], { planImpacts: true, profile });
    if (kind === 'reference' && !['ready', 'no_verified_proposals', 'no_excerpts'].includes(narrative.status)) {
      throw new Error('Invalid reference interpretation');
    }
    runs.set(kind, { narrative, plan: addNarrativeQueries(base, narrative) });
  }

  const results = [];
  for (const snapshot of profiles) {
    const { id, siteOrigin, searchSnapshot, rightsSnapshot, searches, pages, directLinks = {} } = snapshot;
    if (!id || !siteOrigin || !searchSnapshot || !rightsSnapshot || !searches || !pages) {
      throw new Error('A profile capture is incomplete');
    }
    const scores = {};
    for (const [kind, { plan, narrative }] of runs) {
      let missingResponses = 0;
      function frozen(record, key) {
        if (Object.hasOwn(record, key)) return record[key];
        missingResponses++;
        throw new Error('Capture missing');
      }
      const { report, retrieval } = await runInvestigation({
        issue, profile, plan, narrative,
        gateway: {
          async searchConfluence(intent, { limit }) {
            const captured = frozen(searches, cqlFromIntent(intent));
            if (captured === null) throw new Error('Captured search failed');
            if (!Array.isArray(captured.results) || captured.limit !== limit) {
              missingResponses++;
              throw new Error('Capture hit limit differs');
            }
            return { ...captured, siteId: siteOrigin };
          },
          async readPage(pageId) {
            const captured = frozen(pages, pageId);
            if (captured === null) throw new Error('Captured page read failed');
            return captured;
          },
          async resolveDirectLink(url) {
            return frozen(directLinks, url);
          },
        },
        options: { maxCqlCalls: queryLimit, readBudget: readLimit, searchLimit: hitLimit,
          readPriority: { profile, impacts: narrative.impacts }, inspectCatalogue },
      });
      if (missingResponses) throw new Error(kind + ' replay has ' + missingResponses + ' uncaptured gateway responses');
      scores[kind] = {
        rightsSnapshot, searchSnapshot,
        budget: { queryLimit, readLimit, hitLimit, directLinkLimit },
        queriesRun: retrieval.coverage.cqlCallsAttempted,
        readAttempts: retrieval.coverage.fetchedPages + retrieval.coverage.failedReads,
        complete: !report.coverage.partial && report.status === 'COMPLETE_WITHIN_BUDGET',
        candidateIds: retrieval.candidates.map(candidate => candidate.pageId),
        cqlIds: retrieval.candidates.filter(candidate => candidate.paths.some(path => path.kind === 'cql'))
          .map(candidate => candidate.pageId),
        readIds: report.documents.map(doc => doc.pageId),
        citations: report.documents.flatMap(doc => (doc.contentEvidence.passages ?? []).map(passage => ({
          pageId: doc.pageId, quote: passage.quote, section: passage.section,
          path: passage.path, version: doc.contentEvidence.pageVersion,
        }))),
      };
    }
    results.push({ id, ...scores });
  }
  const narrative = runs.get('model').narrative;
  return { id: ticket.id, interpretationStatus: narrative.status, verifiedImpacts: narrative.impacts ?? [], profiles: results };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 3) throw new Error('Usage: node scripts/replay-intelligence-retrieval.mjs <private-run.json>');
  const dataset = JSON.parse(await readFile(process.argv[2], 'utf8'));
  const tickets = [];
  for (const ticket of dataset.tickets) tickets.push(await replayIntelligenceRetrieval(ticket, dataset.budget));
  console.log(JSON.stringify({ schemaVersion: 1, corpusSha256: dataset.corpusSha256, tickets }, null, 2));
}
