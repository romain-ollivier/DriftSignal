# DriftSignal intelligence benchmark

## Freeze before testing

Keep the existing 48 tickets as the regression set. For a blind pass, reserve different services across the eight families (API, configuration, batch, data, network, identity, recovery and monitoring). Include several documents for one ticket, changes with no documentation impact, an instruction to preserve, and a role which cannot read one of the affected guides. Add pairs for equivalent wording, equivalent guide layouts, and a changed operational premise such as planned instead of deployed.

Two reviewers independently annotate each ticket using Jira alone first. Record every impact with a stable ID, the supporting Jira line, operation, old and new state, rollout status, scope, exceptions and unknowns. Then use the authorized Confluence corpus to annotate the expected guide, exact versioned passage, action and any requirement to preserve or ask about. Resolve disagreements before revealing model outputs. Keep the references, source files and captures private. Record the corpus SHA-256, model version, candidate Git SHA, date and authorization snapshots.

## Paired discovery replay

Run the same version of the discovery engine using, in turn, the human interpretation and the model interpretation based only on Jira. Both pass through the actual narrative validation, query planning, ranking and passage selection. Freeze four CQL queries, up to 50 hits per query, ten page reads and two direct link resolutions unless the run explicitly compares budgets. Capture the union of CQL responses required by both plans for each permission profile. A missing capture is a failed experiment. An observed empty result is a valid observation.

```sh
node scripts/replay-intelligence-retrieval.mjs private-run.json > private-replay.json
node scripts/benchmark-intelligence.mjs private-reference.json private-adjudicated-capture.json
```

The replay input has `corpusSha256`, `budget` (`queryLimit`, `readLimit`, `hitLimit`, `directLinkLimit`) and `tickets`. Each ticket has `id`, a Jira API-shaped `issue`, a `referenceProposal` in the format of the narrative tool, the captured `modelProposal` and `profiles`. Each profile has `id`, `siteOrigin`, `rightsSnapshot`, `searchSnapshot`, `searches` keyed by exact CQL, `pages` keyed by page ID and optional `directLinks` keyed by Jira URL. Search entries contain `limit`, `results` and optional `hasMore`. Use `null` for a captured failed search or unauthorized page. Use an explicit empty result for a successful query with no hits. Page entries contain the captured version and storage body for that profile.

## Score the decision and the source of each miss

The scorer joins two version-1 JSON files by corpus SHA, ticket ID and profile ID.

- Reference tickets have `id`, `family`, `impacts` and `profiles`. Each impact has an `id` and any applicable fields among `operation`, `oldState`, `newState`, `deployment`, `scope`, `exceptions` and `unknowns`. Policies and equivalent wording are normalized by the reviewers. Each profile has `id` and `targets`: applicable authorized guides with `pageId`, `action` (`correct`, `keep`, `ask`), optional `citation` (`quote`, `section`, `path`, `version`), `preserve` and `requiredEvidence`. With no target, set `ticketAction` to `none` or `ask` and record any required evidence. For adaptability add `pairs` with `base`, `variant` and `kind` (`rephrasing`, `layout` or `semantic_contrast`).
- The adjudicated capture uses the replay tickets and profiles. Add `impacts` per ticket using `expectedId` and any facts actually emitted, mapped by the reviewers. An unmatched prediction uses `expectedId: null`. Leave unmeasured facts absent. Add `shownIds` and `decisions` to each profile pass. Each decision has `pageId`, `action`, and, when applicable, `correctionCorrect`, `preserved` and `askedFor`. Record a guide-less response in `ticketAction` and `askedFor`, when applicable. Optional `latencyMs` and `cost` must come from comparable observations in the same units. Replay time is a different measurement from live Forge latency.

The primary score requires the right decision and the preservation of required instructions for every accessible guide of the ticket and profile. An extra correction or keep on an irrelevant guide fails the ticket. A no-impact success requires an explicit negative verdict with complete coverage. An exposure of a restricted page also fails the ticket. Include private `restrictedIds` in the reference profile to test this. Measure permission changes with separate before and after rights snapshots. Report precision of corrections, useful questions, excess questions on cases with sufficient evidence, and missing targets at CQL, reading and citation separately. Keep the same pair protocol when later scaling to 25,000 and 100,000 pages.
