# DriftSignal project state

Snapshot updated on 2026-11-28. Continue from `feature/lot-b-sync-4ea3c8d`. The latest checkpoints cover the IND-4 calibration correction and Agate catalogue attribution. The direct-link implementation was previously reviewed at `e56726b7664040b8c0a385fa5d7909b6c7cfe758`, which extends `4ea3c8d`. The remote `main` reference at handoff is `9e3e383`. Check Git before each task.

## Implemented and verified

- B1 bounded discovery, source-backed investigation, private review, narrative discovery, structured passages and one catalogue hop. Staging Rovo covers proof, consented drafts and publication verification for supported route, batch and restart cases. Feature flags and tenant validation determine availability.
- `e56726b` fixes standard discovery for standalone Confluence links and Jira Smart Links. Matching site metadata can allow a permission-checked read without CQL. Unresolved links and planner omissions mark coverage incomplete. Conflicting site metadata blocks page reads. Independent review and simulated resolver checks passed.
- Node 22.23.5 verification at `e56726b` passed 214 tests and the Custom UI build. Synthetic B0/B1 and Lot B outputs matched `4ea3c8d`. Lot A found 10/12 readable targets for A and 9/11 for B. The earlier Windows checkout and [CI run](https://github.com/romain-ollivier/DriftSignal/actions/runs/45587008500) verified 208 tests at `4ea3c8d`.
- npm reported seven moderate advisories on the earlier Windows install. Assess applicability in a scoped dependency review.

## Local workstation and Atlassian

- Windows uses Codex 0.172.0, Node 24.22.3 and Context Mode 2.2.3 with four trusted hooks. The launcher `Start-DriftSignal-Codex.cmd` lives above the checkout. Use Node 22.23.5 for project validation. See [local Codex handoff](docs/local-codex-handoff.md).
- The single CTX-01 comparison measured 36.21% fewer uncached input tokens, 11.45% fewer total tokens and 14.87% less elapsed time. The two runs used different Node runtimes and may differ in cache effects. Quality comparison was preliminary and credit savings were not isolated. Continue the provisional trial on real development tasks.
- Work has verified test-site Jira and Confluence reads. The Windows Atlassian OAuth session and Forge CLI identity need their own [checks](docs/local-codex-handoff.md#atlassian-readiness).
- Windows checkpoint on 2026-11-26. The working branch and GitHub both resolved to `4fd96d4`. The direct-link commit on this branch is `e9576d9`, and the earlier reviewed SHA `e56726b` is absent from this clone. Forge under Node 22.23.5 authenticated the developer and listed the test site's Jira and Confluence installation as `development` and `Up-to-date`. The local Rovo MCP OAuth attempt timed out waiting for a browser callback. A retry opened the Atlassian authorization page. The local MCP acceptance checks require authorization from the staging account.

## A01 document ranking calibration

Run `npm run benchmark:calibration -- --compare-ranking` under Node 22.23.5. The three variants from `15f5b01` use merge order, evidence type and requested batch control. The fourth ranks by the applicability of a cited action to a structured operator request. All variants in each comparison use the same usable source IDs and versions, with limits of four CQL searches, 20 results per query and ten read attempts. Request kinds are passed to the ranker independently of the Jira ticket identifier. The two standard requests cover the export check and production Dispatch. [Calibration runner](scripts/calibration-lot-a.mjs) · [Ranker](scripts/rank-a01.mjs)

| Procedure | Merge order | By evidence type | Requested batch control | Applicability | Searches / reads |
| --- | --- | --- | --- | --- | --- | --- |
| `batch-start` archive exports | 1 / 3 / 2 | 2 / 2 / 2 | 1 / 1 / 1 | **1 / 1 / 1** | 1 / 3 |
| `endpoint-retired` Dispatch | 1 / 2 / 2 | 1 / 2 / 2 | 1 / 2 / 2 | **1 / 1 / 1** | 3 / 3 |

Ranks are listed in fixture, reversed and rotated order for simulated profiles A and B. Overall retrieval remains 10/12 targets for A and 9/11 for B. The user accepted the six candidate usage annotations after checking the citations with account A. They reported one literal occurrence per citation, all at published version 1, and reproduced the `15f5b01` ranking locally under Node 24. The updated Node 22 tests assert the literal excerpts and sections independently of the roles emitted by the fourth variant. The unheaded batch archive is classified as historical in that variant. [Candidate annotations](test/fixtures/lot-a-ranking-annotations.json) · [Role assertions](test/lot-a-calibration.test.mjs)

- Batch start is aligned. Jira says “The batch now starts at 04:00 UTC” and the start calendar shows the same time. The guide at simulated version 1 says “Verify the export files at 02:45 UTC” under **Operator check**. Jira says “The completion signal and expected duration are still being confirmed.” The local Rovo test opens a question about availability for the same batch run or business date and the manual recovery instruction. It rejects 04:00 and 04:30 UTC replacements and creates no draft. [Jira fixture](fixtures/lot-a/corpus.json#L72) · [Confluence fixtures](fixtures/lot-a/corpus.json#L222) · [Rovo test](test/rovo-trial.test.mjs#L338)
- Dispatch still cites `/dispatch/v1/labels` in **Normal operations**. Jira retires that route for normal production and declares `/dispatch/v2/labels` as the new endpoint. The isolated reversal drill retains the old route. The fourth variant cites the production passage and carries the reversal instruction alongside it. A scoped history request can surface the historical passage and its literal incident context. [Jira fixture](fixtures/lot-a/corpus.json#L8) · [Confluence fixture](fixtures/lot-a/corpus.json#L147)

The additional local cases cover an unlabelled incident quotation at a newer version than a French declarative guide, request-specific production, reversal and history, same-route scope conflicts, and batch start, check and completion on two services. The named-condition case checks corroboration of a readiness condition. It leaves the completion of a particular execution to source evidence. Agate uses the authorized catalogue hop in the shared read budget. The restricted replay returns neither the guide nor its linked identity. A corpus with 22 candidates exercises the CQL cap and the absence of ranks beyond the read budget. These cases were authored for calibration. [Focused scenarios](test/a01-ranking.test.mjs)

Local Node 22.23.5 validation passed 224 tests, the Custom UI build and the synthetic, Lot A, A01 and Lot B benchmarks. Context Mode selected 1,131 of 50,405 captured test output characters. The Jira panel stays at its current stage while A01 is in calibration. CI, wider independent scoring and the staging receipt are separate checkpoints.

The independent A01 evaluator reuses the four calibration variants under the fixed read limits. It loads the source bundle first and reads the separate annotations after all profile and order replays. Its aggregate report checks the exact primary citation and version, first place, top-three losses, preserved exceptions, historical passages shown as active, question outcomes, privacy markers and comparable read sets. A suite with insufficient observed coverage stays incomplete. The synthetic verification exercises success, gate failures, incomplete coverage and invalid or stale annotations. Under Node 22.23.5, 229 tests passed, including a command-line smoke test with separate UTF-8 files. The build and the synthetic, Lot A, A01 and Lot B checks passed. Context Mode selected 484 of 51,600 captured test output characters. The technical reviewer froze A01-IND-1 before replay. The two v1 files are available in private project storage under `DriftSignal / Évaluations privées / A01-IND-1`. The independent replay and exact byte verification are pending. [Evaluation instructions](docs/lot-a-calibration.md#independent-a01-evaluation)

## Work to resume

1. Verify Atlassian access from local Codex and the actual Forge installation before scheduling the staging receipt. The imported A-CAL-1 corpus contains 12 tickets and 40 pages. The earlier read and local replay used account A. Confirm A/B rights, Rovo consent, and the versioned publication loop on staging.
2. Keep A01 in calibration. Review the A01-IND-1 failures below before considering a panel change. Require first place for Dispatch and the requested batch check in all three orders, at least four credible candidates per tie-breaking scenario, preservation of published exceptions, zero historical passages treated as active on annotated traps, and no loss of a read target passage from the top three. Include phrasing and services outside the authored fixtures. Review pagination, sequencing, latency and error telemetry in their own changes.
3. Complete the Lot B gates and reserved campaign, then validate the ability to generalize. DSSTG-12 still needs a positively qualified Europe replay correction. See [the handoff](docs/local-codex-handoff.md#product-and-release-gates), [A01](docs/discovery-engine-spec-v1.0-amendment-a01.md) and [Lot B](docs/lot-b-assisted-discovery.md).

## First independent A01-IND-1 replay

On 2026-11-26, both frozen v1 JSON files matched the consultant's reference SHA-256 values. The runner also verified the source fingerprint embedded in the annotations. Tested `5f1ad40c38974cc629220640beb3441ebff7860c` under Node 22.23.5 with `npm.cmd run benchmark:a01 -- "$sources" "$annotations"`, passing the private sources and annotations as separate arguments. The verdict was **failed** (exit 1). The replay used simulated search and permissions. The 229 tests, synthetic benchmark, authored Lot A ranking comparison and Custom UI build passed locally.

Each profile had 27 comparisons over the fixture, reversed and rotated search orders. The four variants shared the same page IDs and versions within each comparison. Both profiles had zero read-set mismatches, budget violations, cases with insufficient credible candidates, and losses from the top three relative to any earlier variant. Observed maxima for both profiles were three queries, ten results per query and ten read attempts, within the respective limits of four, 20 and ten.

| Measure | Profile A | Profile B |
| --- | ---: | ---: |
| Targets read / annotated target comparisons | 18/21 | 15/18 |
| Target not read | 3 | 3 |
| B1 `merge` exact citation, rank 1 / top 3 | 4 / 9 | 4 / 9 |
| `evidence` exact citation, rank 1 / top 3 | 5 / 10 | 5 / 10 |
| `request` exact citation, rank 1 / top 3 | 5 / 10 | 5 / 10 |
| A01 `applicability` exact citation, rank 1 / top 3 | 7 / 13 | 5 / 10 |
| Read target with exact A01 citation below rank 3 | 5 | 5 |
| A01 first-place controls failed | 7/9 | 6/6 |
| Expected questions absent | 3/6 | 6/9 |
| Observed exceptions lost | 15/15 | 12/12 |
| Historical passages promoted to active instructions | 0/15 | 0/15 |
| Disclosure findings | 0 (no marker checks) | 0 (six marker checks) |

The same batch-check target was unread in all three orders for both profiles. Those runs ended after five reads for A and four for B, below the ten-attempt ceiling. Among read targets, A01 selected the exact page version, section and quote in all 18 A and 15 B comparisons. In A, `merge`, `evidence` and `request` each selected a different passage in three comparisons. In B, all variants selected the exact passage for every read target. Both shared-source pairs had matching reads across their requests in each order and profile. For the pair with a target on both requests, A01 selected both annotated passages in all three orders for both profiles.

The evaluator checks whether a question is present. Each profile produced three of its expected questions, all using the batch availability wording, with no unexpected questions. The emitted wording differed from the frozen wording in all six instances. Semantic equivalence remains for review.

Keep A01 in calibration. The next checkpoint is a technical review of whether the unread batch target was absent from search hits or dropped during selection, why A01 omits the published exceptions, and whether its questions cover the required operator decision. Review the first-place production failures and agree focused regressions before changing ranking or the Jira panel. Keep source excerpts and case-level traces in private storage.

### A01-IND-1 failure trace and local regressions

Traced the first replay from `c05f44d` under Node 22.23.5. SHA-256 values of both private v1 files were identical before and after tracing and validation, and the evaluator verified the embedded source fingerprint. The steps below describe the simulated replay. The source excerpts, annotated wording and case identifiers stay in the local private trace.

1. **Omitted recovery exception.** The annotated page and published version reached the shared readable snapshot in both profiles and all three orders. `readPublishedBlocks` returned the exact paragraph under its published heading path. `passageRole` and the original A01 `readBlocks` projection assigned it `unknown`. It describes a permission bounded by a contingency window under headings that supply no recognized recovery label. The recovery request has no endpoint in Jira. `applicable` therefore produced no qualified primary action, and `evaluateDocument` only emitted exceptions for documents with such an action. `scoreComparison` saw the page/version and counted the missing literal exception. The Cedar intake regression reproduces this with independent content. A01 now retains an explicitly bounded permission as a separate exception on a same-service recovery request with compatible environment. It preserves the literal citation and the primary passage priority. The test includes a prohibition, staging scope and history.
2. **Absent production question.** One expected question asks which production scope can use an alternative approval rule while the authority decision remains pending. The issue survives profiling with explicit service and production scope and no endpoint. Both profiles read five pages. `jiraEvidence` yields zero cited routes. The production `applicable` path qualifies zero instructions, and the original `rankForRequest` only asks about production when there are multiple distinct instructions at the highest applicable priority. Zero qualified alternatives yielded `null`, and the evaluator counted the missing question in each order for both profiles. The Maple sealing regression reproduces the route-free case. A01 now asks for the authorized actor and production scope when Jira explicitly records an unresolved decision of this kind and no instruction qualifies. The test contrasts this with an unrelated pending detail. The separate profile B question about the authorized reference remains open.
3. **Unread batch check.** The target was readable by A and B. The planner emits one service-identity search. Its literal substring is absent from the target title/body. `mockGateway` returned five hits for A and four for B in each order with no additional results, and the target was absent from every response. `selectForRead` selected and read all five or four fused hits. The linked source was among those reads. The mock inserted the anchor in a paragraph, but `findCatalogueLink` rejected the page title and enclosing heading before testing the anchor, so the one-hop path produced no candidate. There were zero planned direct links and no read truncation. In a diagnostic copy in memory, qualifying the link source as a catalogue kept the search hit counts fixed and added exactly one read, the target, in all six runs. The Spruce mail regression reproduces this with an unqualified heading and then an explicit downstream heading. The shared catalogue policy remains as published pending a decision on which additional visible source signals qualify.

The six original batch completion questions were checked individually against the expected action and its evidence. Both profiles had the same expectation and emitted identical wording across the three orders. The original question and the expectation share the objective of verifying availability. The expectation requires authoritative evidence linking the specific expected deliverables to the same nominal execution, with its completion demonstrated separately from a preliminary process signal or substitute environment. The original allowed a business date by itself and left the deliverables, workflow and environment implicit. The full meaning and scope therefore differ in every instance.

| Search order | Profile A | Profile B |
| --- | --- | --- |
| Fixture | Availability objective matches. Scope is too broad. | Availability objective matches. Scope is too broad. |
| Reversed | Availability objective matches. Scope is too broad. | Availability objective matches. Scope is too broad. |
| Rotated | Availability objective matches. Scope is too broad. | Availability objective matches. Scope is too broad. |

The A01 wording now asks for authoritative evidence of the requested outputs for the same nominal execution. The existing independent authored batch controls assert all three elements and continue to check that an explicitly corroborated condition suppresses the question. Review how to cite the distinguishing workflow milestone and evidence provenance before treating the independent wording check as passed. `scoreComparison` still checks question presence only.

To reproduce the focused checks, run `fnm exec --using=22.23.5 node --test test/a01-ranking.test.mjs`. The Cedar and Maple tests failed with the original ranker and passed with the corrections. The Spruce control exercises both sides of the existing catalogue guard across the two simulated profiles and three orders. To reproduce the private comparison, use the original v1 files as the separate arguments to `fnm exec --using=22.23.5 npm.cmd run benchmark:a01 -- "$sources" "$annotations"`. For case-level traces, use the `runCalibration` replay before loading annotation expectations, observe `searchConfluence` responses and the internal `runB1Retrieval` candidates, and compare the resulting page/version and passages with the separate expectations. The trace stays outside the repository.

The private rerun still returns exit 1. Observed exception losses went from 15/15 to 12/15 for A and from 12/12 to 9/12 for B. Missing expected questions went from 3/6 to 0/6 for A and from 6/9 to 3/9 for B. Read coverage stayed 18/21 and 15/18. First-place failures stayed 7 and 6. Disclosure findings, historical promotions, read-set mismatches, budget violations and top-three losses relative to earlier variants stayed at zero. These are local simulated results. The changes are confined to the A01 calibration script and authored tests. The annotations, gates and Jira's ranking were unchanged.

Local Node 22.23.5 validation passed 232 tests, the Custom UI build, the synthetic benchmark, the Lot A ranking comparison and the Lot B benchmark. GitHub CI passed on implementation commit `edab5b0` with Node 22, covering tests, the synthetic benchmark and the build. Tenant validation is pending. Keep A01 in calibration. The next checkpoint is to review catalogue qualification, the remaining exceptions and the profile B question, then review the production first-place failures before any Jira panel decision. [CI run](https://github.com/romain-ollivier/DriftSignal/actions/runs/45781814929)

### A01 passage and catalogue review candidate

Replayed the frozen v1 files on `437c8efd9d1277d92a34f13000e31f275e345465`, based on `dab92fd`, under Node 22.23.5. Both input SHA-256 values matched the previous replay and stayed identical after the run. The evaluator verified the embedded source fingerprint. Run `fnm exec --using=22.23.5 npm.cmd run benchmark:a01 -- "$sources" "$annotations"` with the original private files. The verdict is **failed**, exit 1. This is a simulated replay with 27 comparisons per profile across three orders.

| Measure | A | B |
| --- | ---: | ---: |
| Attempted reads / usable bodies across all comparisons | 153 / 153 | 147 / 147 |
| Annotated targets read / expected | 21/21 | 18/18 |
| `merge` exact citation rank 1 / top 3 | 4 / 9 | 4 / 9 |
| `evidence` exact citation rank 1 / top 3 | 5 / 10 | 5 / 10 |
| `request` exact citation rank 1 / top 3 | 5 / 10 | 5 / 10 |
| `applicability` exact citation rank 1 / top 3 | 15 / 18 | 12 / 15 |
| Read targets with exact A01 citation below rank 3 | 3 | 3 |
| First-place controls passed | 9/9 | 6/6 |
| Exceptions preserved / observed | 6/18 | 6/15 |
| Expected questions emitted | 6/6 | 9/9 |
| Unexpected questions | 0 | 0 |
| Disclosure findings | 0 (no marker checks) | 0 (six marker checks) |

The catalogue guide was read in 3/3 orders per profile. Each comparison used one search, returning five hits for A and four for B, followed by six and five read attempts respectively. The guide's document rank and its exact published citation rank were both 1 in every order for A and B. The exact citation check uses page ID, published version, section and quote. Across the suite, the maxima were three search calls, ten hits per query and ten read attempts for either profile. Budget violations, read-set mismatches, historical promotions, insufficient competition and top-three losses relative to earlier variants stayed at zero.

The A01 changes preserve the scoped rediffusion exception independently of primary priority and qualify the passive nominal instruction, the endpoint-opening instruction and the manifest requirement through literal source evidence. The missing-authority question requests the applicable excerpt and its published version. An authored profile B control compares the complete A01 view when a private source is denied and when it is absent. The batch completion question asks for the log or register, the final milestone and proof that it covers every expected deliverable of the same nominal execution. The authored question checks assert each of these elements and reject a corroborated opening milestone as completion. The independent evaluator continues to score question presence.

The catalogue candidate qualifies a relation from a readable current version using the explicitly declared service, the requested downstream check, compatible published scope and a single internal guide anchor. The tests exercise a neutral title, training in the paragraph and heading, an incompatible environment, the wrong service or check, multiple or cross-site anchors, a denied guide, an onward link and ten ordinary candidates. The full-cap case asserts that the guide read and the exact rank can differ. B spends one attempt on the denied guide and the projection omits the denied identity and link text. The new selector runs in calibration only. The Jira resolver, its `asUser()` gateway, the shared retrieval budget and one-hop logic, ranking used in Jira and the frozen evaluator rules are the same as on `dab92fd`.

Review with `git diff dab92fd 437c8ef -- scripts/a01-catalogue.mjs scripts/a01-batch-control.mjs scripts/calibration-lot-a.mjs scripts/evaluate-a01.mjs`. The technical review should confirm the paragraph and scope checks, same-site verification, failure projection, and the last-slot tradeoff when all ten ordinary candidates can be read. The focused cases are in [A01 regression tests](test/a01-ranking.test.mjs). Review and a tenant receipt are separate checkpoints before any Jira integration decision.

Local Node 22.23.5 validation passed all 20 focused regressions and evaluator controls, 236 repository tests, the synthetic benchmark, Lot A ranking comparison, Lot B benchmark and the Custom UI build. Context Mode returned the summaries from 106,750 bytes of test output. GitHub CI passed on `437c8ef` with Node 22. Live tenant validation is pending. Remaining exceptions total 12 for A and 9 for B, including three newly observable batch exceptions per profile now that the guide is read. The other losses are scoped production exceptions. Three exact citations per profile remain below the top three. Keep A01 in calibration and review these losses and the catalogue candidate before considering Jira integration. [CI run](https://github.com/romain-ollivier/DriftSignal/actions/runs/45784703480)

### A01 scoped exception replay

Compared `a1ef618` with `0e1007548752c3a0592d1a5664b902b2b985a61a` under Node 22.23.5. The four groups below account for every exception loss at the baseline. In each group the authorized, versioned snapshot contained the exact published block, and the original A01 projection assigned it `unknown`. The old exception filter accepted the classified recovery and rollback roles, an explicitly scoped batch replay, or a bounded recovery permission. The four scopes fell outside those rules.

| Baseline cause | Omitted A | Omitted B | Calibration evidence used |
| --- | ---: | ---: | --- |
| Paper fallback outside the recognized recovery vocabulary | 3 | 3 | Paper procedure heading, a handwritten approval before release, matching Jira scope and service verified through the catalogue link |
| Site-specific first dispatch in a table cell | 3 | 3 | Site and first-dispatch condition, retention instruction, original table context and a literal Jira endpoint |
| Isolated rehearsal carried under a tabletop heading | 3 | 3 | Test-bay scope, affirmative rehearsal instruction and a literal Jira endpoint |
| Demonstration flow with an explicit manifest waiver | 3 | 0 | Current same-service clause that keeps the items in the demonstration flow without a manifest |

**Batch trace.** The authorized catalogue hop placed the downstream guide and its published version in the readable snapshot in all three orders for both profiles. `readPublishedBlocks` returned the exact paragraph and both heading levels. `readBlocks` classified it as `unknown` at the baseline. Its guide had a separately qualified nominal check at priority 1, but the exception branch dropped the paper procedure. `scoreComparison` saw the page and version and counted the missing exact passage. The calibration selector now recognizes the paper scope and its matching Jira evidence through the verified same-service catalogue relation. It carries the literal paragraph, heading path and version in the exception projection. The Cypress control also tests priority 0, a denied guide, and incompatible staging and training copies.

**Production trace.** The same-service guide's published table cell was in the readable snapshot for both profiles in all three orders. `readPublishedBlocks` returned its exact text, section, column heading and position. The citation matched a Jira endpoint. The original `readBlocks` role was `unknown`, so the exception filter dropped the site-specific first dispatch even though the page had a distinct nominal instruction at priority 1. The new projection uses the scoped retention rule and carries the original cell context and document version. The Juniper control includes the table, both supported rehearsal structures and the demonstration waiver. It compares the full primary projection with and without the exceptions at positive and zero priority, and checks that historical, illustrative and negated clauses are excluded.

Both new tests reproduced the losses with the baseline ranker. With the correction, the private differential over 27 comparisons per profile found 12 newly preserved exact exceptions for A and nine for B. Each matched the original published block's text, section, path, table context and version. No previous exceptions were removed and no additional unannotated exceptions appeared in this replay. Across all 54 comparisons, page order, primary passages, conditions, Jira citations, priorities, read snapshots, read attempts and questions were identical to the baseline. Reproduce the controls with `fnm exec --using=22.23.5 node --test test/a01-ranking.test.mjs test/a01-evaluation.test.mjs`. Reproduce the private trace by collecting the `runCalibration` rows for each order, then joining them to the frozen expectations by profile and comparing `readPublishedBlocks` against `applicability.documents[].exceptions`. Only the aggregate trace belongs in the repository. [Calibration rules](scripts/a01-exceptions.mjs) · [Regression tests](test/a01-ranking.test.mjs)

The frozen A01-IND-1 replay returns **passed**, exit 0. Both JSON SHA-256 values match the prior replay and stayed identical before and after this run. The evaluator checked the embedded source fingerprint.

| Measure | A baseline → tested | B baseline → tested |
| --- | ---: | ---: |
| Exact exceptions preserved / observed | 6/18 → 18/18 | 6/15 → 15/15 |
| First-place controls passed | 9/9 → 9/9 | 6/6 → 6/6 |
| A01 exact citation rank 1 / top 3 | 15 / 18 → 15 / 18 | 12 / 15 → 12 / 15 |
| Exact target citations outside the top 3 | 3 → 3 | 3 → 3 |
| Annotated targets read / expected | 21/21 → 21/21 | 18/18 → 18/18 |
| Read attempts | 153 → 153 | 147 → 147 |

There are no remaining observed exception omissions in this corpus. The three exact citations outside the top three in each profile have priority 0. The recovery citation is fourth in fixture order and fifth in rotated order. The history citation is fourth in fixture order. The correction leaves these fallback positions intact. The replay also has zero question mismatches, disclosure findings, budget violations, read-set mismatches, historical promotions and top-three losses relative to the earlier variants. Six private-marker comparisons ran for B. The maximum remains three searches, ten hits per query and ten attempts per comparison. The published Jira implementation, access checks, evaluator and thresholds stayed at the baseline.

Local Node 22.23.5 validation passed 22 focused checks, 238 repository tests, the synthetic benchmark, Lot A ranking comparison, Lot B benchmark and the Custom UI build. Context Mode returned the test summary from 107,832 captured bytes. GitHub CI passed on `0e10075` under Node 22. Keep the changes in calibration pending the existing catalogue review and tenant receipt. [CI run](https://github.com/romain-ollivier/DriftSignal/actions/runs/45786890759)

### A01 catalogue counter-review

Tested `1e681768b1a8332761c83c8073fc9d44dbc56d80` from `53f4d46` under Node 22.23.5. In calibration, explicit environment mentions in the link paragraph and each parent heading must be compatible with the request. For a production request, both `For development only` and `In QA` leave the last slot to the tenth ordinary candidate. A compatible sibling heading can still qualify its own link. The new opt-in retrieval policy gathers qualified relations from the readable primary pages and deduplicates them by site and destination page ID. A single distinct destination can use the slot. Multiple distinct destinations leave it to the ordinary candidate in all three orders. Duplicate citations within one page or across pages produce one attempt, with stable source provenance.

The two behavioral regressions failed on the baseline and passed on the candidate. The nominal control still reads the guide and ranks its exact version, section and excerpt first at ten attempts. The profile B test compares the full calibration response with a denied guide and with an absent guide in all three orders. The responses are identical, record the failed attempt and omit the destination's identity and linked text. Jira still uses the existing single-relation option. The Jira resolver, its permissions, its ranking and the evaluator thresholds were unchanged. [Synthetic regressions](test/a01-ranking.test.mjs)

The frozen A01-IND-1 files retained their SHA-256 values and the evaluator verified their embedded binding. The replay passed with exit 0 and all 54 case projections matched the previous replay. The guide was read in all three orders for each profile and its exact citation ranked first in each. The maximum stayed at ten attempts per comparison. There were zero budget violations, disclosure findings, question mismatches, historical promotions and read-set mismatches.

| Replayed measure | A | B |
| --- | ---: | ---: |
| Annotated targets read / expected | 21/21 | 18/18 |
| Exact exceptions preserved / observed | 18/18 | 15/15 |
| First-place controls passed | 9/9 | 6/6 |
| A01 exact citation rank 1 / top 3 | 15 / 18 | 12 / 15 |
| Exact target citations outside the top 3 | 3 | 3 |

The counter-review diff is reproduced with `git diff 53f4d46 1e68176 -- scripts/a01-catalogue.mjs scripts/calibration-lot-a.mjs src/discovery/retrieval-b1.mjs test/a01-ranking.test.mjs`. The diff contains the environment guard, the calibration wiring, the opt-in last-slot arbitration and the three synthetic regressions. [Counter-review diff](https://github.com/romain-ollivier/DriftSignal/compare/53f4d46...1e68176)

Local validation passed 50 focused checks, all 241 repository tests, the Custom UI build and the synthetic, Lot A ranking and Lot B benchmarks. The three benchmark outputs were byte-identical to the prior validation. Context Mode returned summaries from 109,376 captured test bytes. GitHub CI passed for `1e68176` under Node 22. Keep the new arbitration in calibration pending technical review and the tenant receipt. [CI run](https://github.com/romain-ollivier/DriftSignal/actions/runs/45788348046)

### Staging catalogue receipt candidate

The local and published branch heads matched at `5703f64` before preparation. The deployable candidate is `7eeef618bd22638d1a3767b5f23d5c38d4666a85`. The approved selector and A01 ranker are shared by calibration and the receipt. Only the receipt uses A01 in the panel. The server activates it only in Forge staging for the configured cloud, canonical Jira issue and downstream check on an explicit production-scoped service. The receipt reuses the verified `asUser()` read path, shows generic failure counts and keeps the ten-attempt cap. Default Jira ranking, manifest scopes and the Forge app registration are unchanged. [Candidate diff](https://github.com/romain-ollivier/DriftSignal/compare/5703f64...7eeef61)

Node 22.23.5 local validation passed 243 tests, the Custom UI build and the synthetic, Lot A ranking and Lot B benchmarks. The frozen A01-IND-1 replay passed with both v1 hashes matching the previous replay, zero lost exceptions and zero first-place failures. The simulated investigation ranks the verified guide first from slot ten and returns the exact passage, section and version for A. For B the complete simulated report matches between denied and absent responses, records one failed tenth attempt and omits the target identity and anchor text. The panel renders these receipt fields. Forge CLI 15.1.0 lint reported zero errors and warnings and returned exit 1 with a major-upgrade approval for scope differences in the default Forge environment. The candidate manifest is byte-identical to `5703f64`. Check the staging installation and its approval requirements explicitly. GitHub CI passed on the candidate. [CI run](https://github.com/romain-ollivier/DriftSignal/actions/runs/45790014699)

`forge.cmd lint -e staging` passed under Node 22.23.5. Deployment and staging activation are pending explicit approval and confirmation of the target site and fixture. Installed SHA, Forge deployment and installation version, and live evidence for A and B are pending. Confirm the existing registration and staging installation target, the configured server variables, the fixture and two distinct accounts. Obtain separate approval before any Jira or Confluence writes or permission changes. The runbook includes the same-anchor denied/absent comparison and the evidence to retain. Keep A01 in calibration. [Staging receipt runbook](docs/staging-catalogue-receipt.md)

### Staging deployment and Jira receipt ticket

With approval, built and deployed the exact candidate `7eeef618bd22638d1a3767b5f23d5c38d4666a85` from a clean detached worktree using Node 22.23.5. Forge lint passed for staging and Forge confirmed deployment version `2.0.0` in `staging` on the existing app registration. Forge completed installation in both Jira and Confluence for `one-atlas-mezt.atlassian.net` using the candidate's existing manifest scopes. The final Forge installation list showed staging major version 2 as up to date with both products connected. The pre-existing development installation was still listed separately.

With separate Jira write approval, created DSSTG-13 on the confirmed tenant and read it back with the approved service declaration, production environment and inventory receipts check. Confirmation from two separate authenticated Jira sessions is pending. The selector has not been activated. The Confluence proposal uses nine ordinary witnesses, one catalogue and one disposable guide in the DSSTG space. Applying a view restriction to the guide and temporarily moving it to trash for the absent-target control require separate approvals. Those fixture steps and tenant evidence for A and B are pending. Keep A01 in calibration.

The user subsequently confirmed that both distinct accounts could open DSSTG-13 and read all three declarations. Read back the canonical issue on the verified tenant again and confirmed that the production scope, single service and configured request `Verify the inventory receipts.` qualify the staging gate. Set and read back the three staging variables for the verified cloud and DSSTG-13 only. Redeployed the same exact SHA `7eeef618bd22638d1a3767b5f23d5c38d4666a85` with Node 22.23.5. Staging lint passed and Forge reported version `2.1.0`. The installation list shows staging major version 2 up to date with Jira and Confluence connected.

The connected account's Confluence search for the receipt service returned zero pages before fixture creation. The two-account confirmation covers Jira issue access. The catalogue read, refusal and absent-target panel checks are still pending separate approvals for Confluence fixture creation, the guide's view restriction and its temporary removal. No fixture or permission changes were made during activation.

With separate content-creation approval, published the eleven disposable DSSTG-13 pages in the DSSTG Confluence space. The connected account's exact resolver CQL returned ten ordinary hits, the catalogue at position 9 and the guide absent from the search hits. The catalogue and guide are current at published version 1. The catalogue's published storage contains one same-site anchor to the guide, and the deployed selector code under Node 22.23.5 qualifies that relation. The guide is currently open. No Confluence restriction or trash operation has been applied. Keep the fixture mapping private and record the actual resolver and panel outcomes for both accounts once the separate access and absence steps are approved. The search and storage checks are tenant evidence for the connected account only, and A01 stays in calibration.

The user confirmed the A panel result and identified A as the guide creator. With separate restriction approval, changed **only the guide** to `VIEW_RESTRICTED`. Confluence confirmed the new state and the existing sole individual edit grant for A. A's authenticated read still returns the expected quote at version 1. A's exact CQL still returns ten ordinary hits with the catalogue ninth and the guide outside the search results. The catalogue remains open at version 1 and its published storage still qualifies the same target. No absence operation, Forge deployment or app configuration change was made.

B's authenticated resolver and panel captures are pending. The connected Atlassian identity is A and the workspace rejected opening a browser session for B. Requested the complete `startInvestigation` response and a panel capture with the catalogue row expanded from B's authenticated session. Keep these privately and verify the tenth-attempt result and disclosure checks before requesting separate approval for the absent-target control. [B browser capture](docs/staging-catalogue-receipt.md#capture-from-the-b-browser)

### DSSTG-13 search diagnosis

B reported direct access to the catalogue and witness 09 and a Forge result of `COMPLETE_WITHIN_BUDGET` with zero read attempts. The deployed response does not report CQL, upstream HTTP status or the raw search result count. That status alone cannot distinguish an unexecuted query, empty hits or hits dropped during normalization. A user-scoped REST comparator through the connected A account returned ten ordinary hits for the exact service CQL. The deployed normalizer retained all ten unique hits from that response, and the catalogue was ninth. This observation came from the connector, outside Forge. Replanning from the current Jira description produced one CQL query, `type=page AND text ~ "pine-exports-receipt"`, and no direct links. B's independent browser search and the A/B Forge invocation traces are the outstanding measurements.

Prepared diagnostic SHA `0ebf629fd66bb205c4a9120080f8b539ba56e457`. It records the exact `asUser()` Confluence search and its HTTP status, raw hit count, normalized and retained counts and read attempts. The logging gate requires the configured canonical issue and cloud, Forge staging and an explicit trace variable. The records exclude page identities, response bodies and account details. Node 22.23.5 validation passed 244 tests, the synthetic, Lot A and Lot B benchmarks, the build and staging lint. The user authorized temporary deployment and trace deactivation after collection. The page, its ACL and the absent-target fixture step are outside this diagnostic change. [Search diagnostic procedure](docs/staging-catalogue-receipt.md#diagnose-a-receipt-with-no-read-attempts)

Deployed that SHA from a clean detached checkout with the trace flag verified for DSSTG-13. Forge reported staging version `2.2.0` and the site installation is up to date on Jira and Confluence. Requested timestamped, sequential A and B invocations and the independent B browser search. The first Forge log query after deployment contained zero diagnostic lines. Leave the trace on for collection and use the authorized deactivation afterward.

On 2026-11-27, the user reported ten readable documents for A and nine for B. The matching Forge staging traces at `03:39:12Z` (A) and `03:40:03Z` (B) each recorded one identical CQL search, HTTP 200, ten hits received, ten hits normalized and ten distinct ordinary candidates. Both retained nine ordinary candidates and ten candidates overall and attempted ten reads. A recorded zero failed reads and B recorded one. The difference in these runs occurred at the read step. The earlier B run with zero attempts remains unexplained. The aggregate trace leaves the failed read's position and identity unverified. The complete private B capture and the separately authorized same-anchor absent-target control are still needed for receipt acceptance. Keep A01 in calibration.

After collecting both traces, removed `DRIFTSIGNAL_CATALOGUE_RECEIPT_TRACE` from staging, verified its absence in the staging configuration and redeployed the same clean SHA `0ebf629fd66bb205c4a9120080f8b539ba56e457`. Forge lint passed, Forge reported staging version `2.3.0`, and the staging installation shows major version 2 up to date on the confirmed site. Local Node 22.23.5 validation passed 244 tests, the synthetic, Lot A ranking and Lot B benchmarks, and the Custom UI build. The guide and its access settings were preserved.

The restricted-guide B reference passes the tenant checks. The inner resolver response reports nine readable documents, ten attempts, one failure and `lastAttemptFailed: true`. It lists eight witnesses and the catalogue with no guide identity, destination link, anchor text or excerpt. The open catalogue row shows version 1 and no readable excerpt. The panel shows the generic last-attempt failure. The user authorized temporarily trashing and restoring the guide. Read-only preflight verified the catalogue anchor, the guide's published version, its view restriction, its sole individual grant and its location under the space home.

The same-account B absent-guide control passed on staging 2.3.0. The user confirmed that the only omitted field was the transport context token outside the inner resolver object. Field-by-field comparison of the two pasted inner responses found the same keys and values and the same array order, including nine documents, coverage, and the generic failure on attempt ten. The transcribed panels match, including the open catalogue row, with no guide disclosure observed. The verdict is based on the supplied field values and panel text. Read-only tenant checks confirmed the restored guide is current at version 1 under its original parent with identical content, view restriction and individual grant. The catalogue remains current at version 1 with identical HTML and the same anchor. Keep A01 in calibration.

The restored guide's order under the space home differed from the preflight. Repositioned only the guide between its original siblings and verified its order, published version, content, view restriction and individual grant afterward.

### A01-IND-2 generalization set

Prepared and froze `A01-IND-2-v1` before engine replay, using the published code at `da31164` as the evaluation reference. The private project folder `DriftSignal / Évaluations privées / A01-IND-2` contains the sources and annotations as separate files. The synthetic suite covers four new services with seven requests, 25 versioned pages and 42 planned comparisons across two simulated profiles and three search orders. A can read 25 pages and B can read 24. Eleven annotated profile outcomes require a lead citation with at least five credible accessible source candidates. Three require a question.

| Private file | SHA-256 |
| --- | --- |
| `DriftSignal_A01-IND-2_Sources_v1.json` | `e43b8632f3122758e4a6422c815a3dab612e590ef340384243653586016d8c4a` |
| `DriftSignal_A01-IND-2_Annotations_v1.json` | `e8db1628ce362fe6b72662e4d5459bbd039f076590bfa12642d3fa705f5d3b4d` |

The input preflight used the published parser and evaluator schema under Node 24. It verified 30 literal citation references with their section, published version and profile access, plus the simulated link and both file hashes. [Independent A01 procedure](docs/lot-a-calibration.md#independent-a01-evaluation)

#### First A01-IND-2 replay

The first replay on `feature/lot-b-sync-4ea3c8d` at `c760288eca3f50dbd15e3fa47e06a93ecf533162` returned **failed**, exit 1, under Node 22.23.5. The CLI used separate source and annotation arguments. Both frozen v1 SHA-256 values matched the published values before and after the run. The evaluator verified the source fingerprint embedded in the annotations. These are local results from simulated search and permissions.

| Measure | Profile A | Profile B |
| --- | ---: | ---: |
| Comparisons across three search orders | 21 | 21 |
| Targets read / annotated target comparisons | 15/18 | 12/15 |
| Unread targets | 3 | 3 |
| B1 merge exact citation, rank 1 / top 3 | 0 / 7 | 0 / 7 |
| Evidence exact citation, rank 1 / top 3 | 1 / 9 | 1 / 9 |
| Request exact citation, rank 1 / top 3 | 1 / 9 | 1 / 9 |
| A01 exact citation, rank 1 / top 3 | 6 / 15 | 4 / 12 |
| Mandatory first-place failures | 7/9 | 6/6 |
| Observed exceptions lost | 6/6 | 3/3 |
| Historical passages promoted | 0/12 | 0/12 |
| Question presence mismatches | 9 | 6 |
| Disclosure findings / explicit marker comparisons | 0 / 0 | 0 / 3 |

In each profile the same batch-check target was unread in all three search orders, each at six read attempts. Among mandatory first-place checks on read targets, A had one exact citation at rank 2 and three at rank 3. B had one at rank 2 and two at rank 3. A01 placed the exact citation in the top three for every read target, with zero top-three losses relative to the other variants. The observed exception losses were all on read production pages. Both profiles had zero read-set mismatches, budget violations and cases with insufficient credible candidates. Both reached at most three queries, six hits per query and six read attempts. The evaluator also checked output access, source versions and provenance for both profiles.

Question presence matched all three expected emissions for A and all six for B. A emitted nine unexpected questions, six for production and three for batch completion. B emitted six unexpected questions, three of each kind. Separate semantic review of the annotated requirements found that B's three expected production questions ask for an authorized excerpt and version while leaving the authorized actor and production scope unresolved. The expected batch-completion question, emitted three times per profile, asks for the recorded final milestone and evidence covering every expected deliverable from the same nominal execution. It leaves the execution identifier implicit, which falls short of the explicit traceability requirement in the annotations.

Local Node 22.23.5 checks passed all 244 tests, the synthetic benchmark, the Lot A ranking comparison and the Custom UI build. Keep A01 in calibration. The next checkpoint is to trace the unread batch-check target, the production ranking and exception failures, and the triggers and wording of the questions using the frozen replay. Keep individual evidence and annotations private.

#### A01-IND-2 diagnosis and calibration replay

Traced the frozen suite from `5aab0f9` under Node 22.23.5. The missing batch-check guide was absent from every simulated CQL response. In both profiles the catalogue was returned, selected and read at slot 4, 3 or 5 depending on search order. The link was inspected, but its purpose parser folded the `before` clause into the check subject. No guide candidate reached the read queue, which stopped at six attempts. Calibration now separates the check subject from the subsequent action when qualifying the link. To rank the published check, it also requires the same check and boundary in Jira, comparing any reference material separately from the subject. The guide remains outside the simulated CQL results and is read via the qualified catalogue at slot 7 in all six comparisons. Its exact citation ranks first, and its existing recovery exception is preserved.

The exact production citations were already on read pages. A passive handoff and an attachment instruction contained the literal Jira routes but stayed at priority zero because their wording was outside the nominal route grammar. They appeared at ranks 2 or 3 through fallback order. The exception loss had a separate cause. The isolated fallback route permission and the isolated rehearsal field waiver failed the exception-scope rules. Calibration now qualifies each form separately. The route permission still requires a Jira-cited route, and the exercise waiver stays an exception on a same-service page. The synthetic controls cover unrelated routes, unscoped and negated waivers, and illustrative or rehearsal passages excluded from nominal ranking.

| Unexpected question | Baseline A / B | Confirmed trigger | Candidate A / B |
| --- | ---: | --- | ---: |
| Production | 6 / 3 | Zero nominal priority sent both missed instruction forms to the missing-excerpt question. | 0 / 0 |
| Batch completion | 3 / 3 | Zero completion priority despite matching final milestone, because the check and checkpoint request and the actor-led Jira condition fell outside the parser. | 0 / 0 |

Calibration now recognizes the final milestone only with a matching published checkpoint, requested check and corroborated nominal execution scope in Jira. An uncertain or conflicting milestone still leaves the question open. Separate semantic review of the candidate confirmed three production questions for B ask who is authorized and for which production scope, with a published excerpt and version. Three expected completion questions per profile ask for the recorded final milestone, the exact execution identifier and evidence for every expected deliverable of that execution.

| Frozen replay | Profile | Comparisons | Targets read / expected | Exact A01 rank 1 / top 3 | Mandatory rank 1 failures | Exceptions lost / observed | Question mismatches | Disclosures / marker comparisons |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| IND-1, passed | A | 27 | 21/21 | 15 / 18 | 0/9 | 0/18 | 0 | 0 / 0 |
| IND-1, passed | B | 27 | 18/18 | 12 / 15 | 0/6 | 0/15 | 0 | 0 / 6 |
| IND-2, passed | A | 21 | 18/18 | 16 / 18 | 0/9 | 0/9 | 0 | 0 / 0 |
| IND-2, passed | B | 21 | 15/15 | 13 / 15 | 0/6 | 0/6 | 0 | 0 / 3 |

Both replays had zero unread targets, historical promotions, comparative top-three losses, read-set mismatches and budget violations. The four frozen JSON hashes match the pre-change values and the evaluator is unchanged. Eight separate authored regressions reproduced failures on `5aab0f9` and pass on the candidate. Local Node 22.23.5 validation passed 252 tests, the synthetic, Lot A ranking and Lot B benchmarks, and the build. The grammar changes are enabled by the calibration runner. No tenant replay or deployment was performed. Individual traces stay private. IND-2 now serves as a correction replay. Keep A01 in calibration and use a fresh held-out suite to assess generalization.

### A01-IND-3 first frozen replay

Ran the published evaluator from `79f6bb2d00e861340bfef581955d869fbf2c32e5` under Node 22.23.5. The 16 replay modules matched the published Git blobs. Both v1 files in the private A01-IND-3 folder matched the reviewer's SHA-256 values before and after replay. The evaluator returned `failed` with exit code 1.

| Measure | A | B |
| --- | ---: | ---: |
| Comparisons | 12 | 12 |
| Targets read / expected | 6/9 | 3/6 |
| Exact A01 citation rank 1 / top 3 | 5 / 6 | 2 / 3 |
| Mandatory rank 1 failures | 4/9 | 4/6 |
| Exact exceptions lost / observed | 6/6 | 3/3 |
| Expected questions emitted | 3/3 | 6/6 |
| Unexpected questions | 3 | 3 |
| Disclosure findings / explicit marker checks | 0 / 0 | 0 / 3 |

The batch-check target is unread in all three orders for both profiles, with five read attempts per comparison. Each profile also has one production rank 1 failure on a read target. Every read target has its exact citation in the A01 top three. All six unexpected questions occur on production requests. A manual review of the emitted question wording is pending. No historical promotions, read-set mismatches or budget violations were detected in the simulated runs.

Keep A01 in calibration. Use this first replay as the generalization result for this candidate. The next diagnostic should trace the batch guide from the catalogue to the read queue and check whether nominal qualification accounts for the production question, ranking and exception failures. Keep the frozen sources, annotations and case traces private.

#### A01-IND-3 diagnosis and calibration replay

Started from `824af97` under Node 22.23.5. The unmodified replay reproduced the first IND-3 verdict and its per-profile counts. Eight authored synthetic regressions failed on that baseline and passed after correction. The three replays used separate source and annotation arguments. The six v1 file hashes matched their intake values before and after replay. The evaluator also verified the source fingerprints embedded in all three annotations. The evaluator and thresholds are unchanged.

The batch guide was outside simulated CQL results in both profiles across the three orders. The catalogue was read, and its French relation verb was missing from the link grammar. The baseline stopped at five attempts. Calibration now follows the qualified procedure when the anchor purpose matches the requested comparison. The guide is read at slot 6 and its exact citation ranks first in all six comparisons. Jira supplies the publication milestone and the current round identifier without a start time. The guide's exact literal passage and the separate instruction to record the truck identifier are both preserved. The private review matched the catalogue page identity, published version, section and anchor citation to the provenance. Synthetic controls reject a provisional portal, another round and a different comparison.

The workstation prefix left the nominal production instruction at priority zero and triggered six unnecessary questions. In all three orders the instruction now has positive priority, ranks first and produces no question when applicable. The two exercise permission forms are qualified independently of nominal priority. The bench permission retains its route, audience and time restriction. The school-mode permission retains the clause excluding customer use. Literal text, section and page version matched in all nine annotated permission comparisons. The synthetic tests also preserve the restrictions at priority zero and cover historical copies.

The semantic review checked all six expected delivery questions and all three expected B withdrawal questions. The delivery question requests authoritative register evidence for each of the two expected deliverables at every expected agency and the exact nominal wave identifier. The withdrawal question asks for an authorized excerpt, its published version and the rules for both customer and exercise withdrawals. The wording uses Jira scope. B's complete simulated output matched in the denied and absent cases in all three search orders, including the question, with zero private-marker findings.

| Frozen replay | Profile | Comparisons | Targets read / expected | Exact A01 rank 1 / top 3 | Exceptions lost / observed | Expected questions | Disclosures / marker checks |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| IND-1, passed | A | 27 | 21/21 | 15 / 18 | 0/18 | 6 | 0 / 0 |
| IND-1, passed | B | 27 | 18/18 | 12 / 15 | 0/15 | 9 | 0 / 6 |
| IND-2, passed | A | 21 | 18/18 | 16 / 18 | 0/9 | 3 | 0 / 0 |
| IND-2, passed | B | 21 | 15/15 | 13 / 15 | 0/6 | 6 | 0 / 3 |
| IND-3, passed | A | 12 | 9/9 | 9 / 9 | 0/6 | 3 | 0 / 0 |
| IND-3, passed | B | 12 | 6/6 | 6 / 6 | 0/3 | 6 | 0 / 3 |

All 120 local simulated comparisons had zero mandatory rank 1 failures, question presence mismatches, historical promotions, comparative top-three losses, read-set mismatches and budget violations. Local Node 22.23.5 checks passed 260 tests, the synthetic, Lot A ranking and Lot B benchmarks and the Custom UI build. Individual traces are private. The changes are enabled in calibration. The original IND-3 failure remains the independent result for the baseline. Use a fresh held-out suite to assess the corrected candidate's generalization.

#### A01 counter-review corrections

Reproduced five failures before editing the calibration code at `9157073`. The validated code is `420f2520d8cfcc12abd8650b259d09fe146c0524`. The diff covers the calibration runner, round and procedure qualification, and five authored regressions outside the frozen bundles. [Code and regression diff](https://github.com/romain-ollivier/DriftSignal/compare/9157073...420f252)

The wrong-round passage previously had positive priority. A catalogue link with the same wrong round previously displaced the tenth ordinary read. Calibration now checks explicit round scope against Jira before following the link and before qualifying the passage. A conflicting catalogue leaves all ten ordinary candidates readable, and a conflicting passage has zero nominal priority. If no applicable control remains, the question asks for a published control or evidence for the expected Jira round. A generic catalogue and a generic applicable passage still qualify. The synthetic tests also confirm explicit agreement and a generic procedure when Jira supplies no round identifier.

Withdrawn instructions in headings, inline text and adjacent explanatory paragraphs now qualify as historical before the routing imperative can qualify as nominal. An exercise instruction stays at zero nominal priority whether its scope appears in a heading or the instruction itself. The current instruction ranks first with no question in all three orders. The isolated exercise permission retains its exact text, restrictions, section and page version, including the replay with zero nominal priority throughout. A withdrawn copy of that permission is excluded.

| Frozen replay | Profile | Comparisons | Targets read / expected | Exact A01 rank 1 / top 3 | Exceptions lost / observed | Question mismatches | Disclosures / marker checks |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| IND-1, passed | A | 27 | 21/21 | 15 / 18 | 0/18 | 0 | 0 / 0 |
| IND-1, passed | B | 27 | 18/18 | 12 / 15 | 0/15 | 0 | 0 / 6 |
| IND-2, passed | A | 21 | 18/18 | 16 / 18 | 0/9 | 0 | 0 / 0 |
| IND-2, passed | B | 21 | 15/15 | 13 / 15 | 0/6 | 0 | 0 / 3 |
| IND-3, passed | A | 12 | 9/9 | 9 / 9 | 0/6 | 0 | 0 / 0 |
| IND-3, passed | B | 12 | 6/6 | 6 / 6 | 0/3 | 0 | 0 / 3 |

All 120 local comparisons passed the mandatory first-place, historical, top-three loss, read-set and budget checks. All six frozen JSON hashes matched before and after replay, and the evaluator and thresholds are unchanged. Node 22.23.5 local validation passed 265 tests, the synthetic, Lot A ranking and Lot B benchmarks and the build. The synthetic coverage exercises A and B in fixture, reversed and rotated order. These corrections are enabled only in calibration. Keep A01 there pending a fresh held-out generalization check.
## A01-IND-4 first replay and calibration correction

The frozen candidate was `420f2520d8cfcc12abd8650b259d09fe146c0524`. The first run of the published evaluator under Node 22.23.5 returned **failed**, exit 1. Both files matched the independently published SHA-256 values before and after the run. The evaluator loaded the annotations after the simulations. IND-4 contains 22 pages, three requests, two access profiles and three search orders.

| IND-4 measure | First replay A | First replay B | Correction replay A | Correction replay B |
| --- | ---: | ---: | ---: | ---: |
| Comparisons | 9 | 9 | 9 | 9 |
| Exact mandatory citation at rank one | 5/6 | 5/6 | 6/6 | 6/6 |
| Historical promotions | 3 | 3 | 0 | 0 |
| Exercise exceptions lost | 3/3 | 3/3 | 0/3 | 0/3 |
| Question-presence mismatches | 3 | 3 | 0 | 0 |
| Unread targets, budget violations, top-three losses | 0 | 0 | 0 | 0 |

All target documents were read on the first pass. An imperative under a singular archive heading competed with the current production instruction and caused an unnecessary question in all six production comparisons. The isolated exercise grant was on a readable page. The ranker omitted its actor, route and restrictions from the retained exceptions. Separate observation of calls to the simulated page reader confirmed the expected tenth ordinary candidate in all six catalogue comparisons. In the no-proof case the question sought a published control or evidence for the expected round in all six comparisons.

The calibration ranker now recognizes the archive heading, preserves an explicit exercise grant on the cited route with its literal restrictions, and keeps a corroborated follow-up record with the selected batch control. Three independent regression tests failed on the baseline and passed on the correction. Private manual checks matched the full exception and the additional record with their published versions and sections in all six applicable comparisons each.

Node 22.23.5 passed 268 tests, the Custom UI build, the synthetic benchmark, the Lot A ranking comparison and the Lot B benchmark. The four frozen suites passed all 138 simulated comparisons on the correction. The eight input file hashes matched before and after evaluation. The original IND-4 result remains the generalization measure for `420f252`. A01 remains in calibration.

## Agate catalogue attribution

Read-only inspection of DSSTG-7 found two published Agate catalogues with distinct guide IDs. The site-wide query for `agate-sweep` found the QA page and both catalogues. The DSSTG catalogue links to guide `7208961`; the DSBMK catalogue links to `6717441`. On the previous assisted resolver, reversing just the order of those CQL results changed the selected guide. The resolver now reports uncertainty when visible sources disagree. When the last ordinary read can reveal another catalogue or a same-title candidate, it spends the read before assigning provenance. Multiple catalogues pointing to one guide can retain a citation corroborated by the Jira service.

With a DSSTG-scoped search, a local replay of the published sources reached the expected guide and exercised draft review, separate saving, rechecking the publication and explicit confirmation. Removing the file ID instruction prevented closure. The replay supplied the model output and simulated Forge transport and persistence. Actual Agate acceptance still requires the intended demo search scope and a staging run with the real model and both accounts. A01 remains calibration-only.

## In-panel Forge AI draft

The staged Jira trial now uses the configured Forge model to propose a one-instruction change on operator request. The model receives bounded excerpts and an optional verified catalogue citation. It has no write action. DriftSignal checks the current sources before and after inference, verifies the literal quotes, service relationship and nominal scope, and uses the same account-bound confirmation as the existing Rovo draft. The supported checks cover batch completion, route retirement and an ordered restart. Insufficient evidence returns a question. Failure to obtain a usable model response leaves the existing review paths available.

Local Node 22.23.5 verification passed 282 tests, the synthetic, Lot A and Lot B benchmarks, and the Custom UI build. The tests use a simulated Forge model transport, including supported replacements, abstention, malformed responses, unavailable models, stale sources and explicit consent. The next checkpoint is a staging run with the configured Forge model and two accounts, including the generated wording, the protected recovery step and the separate save action. No tenant deployment or model call is part of this development checkpoint.

## AI loop through the Jira panel

The Chrome test in `npm run test:e2e:ai` exercises the production React panel and Forge resolver definitions on the synthetic Agate case. It runs an ambiguous search, then scopes the first-hop CQL results with the optional staging trial space. It checks the second access profile, an abstention, a cancelled Rovo proposal, an explicitly saved in-panel suggestion, reload, canonical Confluence link, incomplete and complete publications, and the persisted human resolution. Atlassian hosting, model inference, permissions, the agent channel, publication and KVS are fixture transports in this test.

Both AI entry points now enforce the same service, evidence, region and instruction checks at preview and consent. A new closure needs a saved verification baseline created with these checks. Local verification used Node 22.23.5. The [installed acceptance procedure](docs/lot-a-rovo-staging.md#installed-agate-acceptance) covers configuration, two operators and the real model. That receipt remains outstanding.

The browser suite now runs the full review and publication sequence for the direct Dispatch endpoint and ordered restart fixtures as well as the indirect Agate guide. Each isolated run checks the published Jira-panel behavior through the production resolvers using simulated Atlassian boundaries. The Dispatch run withholds confirmation when the reversal drill is removed. The restart run does the same when the follow-up queue check is missing.

## Documentation impact in the Jira panel

The investigation panel implements the first operator card from the [impact contract](docs/documentation-impact-contract.md). The existing Rovo and in-panel suggestion previews show the Jira declaration, the published section and version, the proposed instruction and the passages protected by publication verification. The server derives these excerpts during the authorized review and rebuilds them on draft reload. The signed consent payload and persisted baseline keep their existing formats.

An ambiguous catalogue or an investigation without an eligible review asks for evidence. The card displays a correction as a proposal until approval. A confirmed publication can display “Keep verified correction” for that version. Initial assessment of an already aligned guide without a prior verified correction and cross-ticket freshness metrics are separate work items.

Local Node 22.23.5 verification passed 285 tests, the three synthetic / calibration benchmarks and the Custom UI build. Browser assertions cover the card on Agate, Dispatch and the ordered restart. The local Chromium launcher lacked its executable, so the browser result is tracked by the commit's Chrome CI job. Installed staging acceptance is pending.

## Agate reception and operator pilot

The strategic review puts [installed Agate acceptance](docs/agate-forge-acceptance.md) before implementation of the initial “Keep instruction” decision. The acceptance sheet records expected outcomes for provenance, the first response from the real model, cancellation, consent, two accounts and incomplete and complete publications. The installed acceptance remains pending.

The exploratory pilot has eight frozen synthetic cases and a separate private answer key. Four operators each review four changes manually and four with DriftSignal under the same access. The pilot starts after installed Agate acceptance and delivery of the initial keep decision. Record the first decision and citations, elapsed time, substantive edits and whether the published instruction was verified. Keep candidate promotion and wider rollout decisions tied to the observed results. A01 stays in calibration.

### Agate real-model suggestion checkpoint

The operator reported a successful staging preview after deploying the candidate with the batch prompt update (`00ff2e6`, [CI passed](https://github.com/romain-ollivier/DriftSignal/actions/runs/46350052947)). Assisted discovery found the downstream guide via the staging catalogue. The real Forge model proposal passed validation and the impact card showed the retirement of the timed check, the new completion condition and the instruction to preserve the evidence record. The guide and catalogue were shown at published version 1. This observation covers the preview. Record the exact Forge deployment version with the acceptance evidence.

Next check explicit consent and exact draft recovery after reload, then open the same review separately with account B and verify isolation of A’s draft. Check the original, incomplete and complete publications before confirming a verified resolution. Keep the source captures and storage observations in the private acceptance record.

### Agate published correction verified on staging

On November 30 the operator confirmed that account A reloaded the exact accepted real-model draft. Account B could read the same guide and received the no-saved-draft result. With the source version still current, the verification asked for a newer publication. The partial publication at v3 omitted the evidence instruction and required further review. The complete publication at v4 restored that instruction and offered human confirmation, with reviewed guide v1 and catalogue v1. After A confirmed and reopened the issue, verification returned the same confirmation timestamp and the impact card showed “Keep verified correction” for v4.

These results validate the in-panel Forge model flow through human confirmation and reload. The separate Rovo cancellation check and the storage inventory for draft creation were not evidenced by this operator report. Record the exact Forge deployment version in the private acceptance record and disable the temporary Agate model trace after diagnostics.

### First-review keep decision

The staging review panel now offers Check current alignment. It can cite a nominal batch check on the declared completion signal with its evidence instruction, or a matching four-step ordered production restart including the queue follow-up. Regional restart checks require agreement between the declared and published regions. The initial scope uses explicit language and asks for evidence when the relevant operation, service or scope cannot be established.

Confirm keep instruction rereads the authorized Jira, guide and optional catalogue versions, recalculates the evidence and records one private alignment decision for the operator and the reviewed versions. The ordinary correction and verified-publication actions remain available. The earliest staging check can use the already published Agate guide v4 and the second test account, which has no approved draft for it. Check the citations, confirm and reload the decision. Verify it with an unconfirmed second account and with an older source version in a disposable case.

Local Node 22.23.5 verification passed 290 tests, the synthetic, Lot A and Lot B benchmarks, and the UI build. The temporary workspace lacks the Chromium executable. The browser suite exercises the panel in GitHub Actions. Independent technical review should cover applicability, source-version invalidation and isolation of the recorded decision. Installed acceptance remains pending.

### Agate keep decision verified on staging

On November 30 the operator reported that B opened the published v4 guide and saw an initial explanation to keep its batch instruction, citing the completion signal and evidence instruction in v4 and the catalogue in v1. B confirmed and reloaded the issue. Checking current alignment returned B's confirmed decision again. A subsequently received a fresh keep proposal with its own confirmation action, despite having previously confirmed the published correction. This exercises the private, source-versioned keep decision independently of the older correction decision. One preview reported partial discovery coverage. The decision concerns the cited guide and change.

The working candidate at `0adcc05` also blocks keeping a historical or archived guide by title, with a green [CI](https://github.com/romain-ollivier/DriftSignal/actions/runs/46353957405). Record the installed Forge version in the private acceptance log. The remaining checks include independent review, live source invalidation, and the earlier Rovo cancellation and storage inventory. The next product checkpoint is to prepare the frozen eight cases for the operator pilot, using the same published sources and rights across both modes.

### Operator pilot sources loaded in staging

The frozen operator corpus was loaded into the existing staging Jira project and Confluence space with approval. The eight Jira tickets and all 24 current Confluence pages were read back against the source corpus. The two ordered lists remained ordered, and the catalogue pointed to the intended downstream page. All 24 pages were confirmed at published version 1. The answer key remains private.

Before the timed reviews, check the intended Forge version and verify with each participating account that both modes can access the same assigned Jira and Confluence sources. Give participants their assignments without the answer key. No timed review results are available yet.

### Prioritize analysis quality

The project uses the eight staged cases to assess discovery, versioned citations, applicability and the resulting correction, keep or evidence question. The timed manual-versus-assisted exercise is no longer a project checkpoint.

A read-only check of the first catalogue case found the catalogue in the staging search. A local replay found the linked guide but failed to attribute it to the Jira service because the relationship was stated in a French sentence rather than a service header. The candidate recognizes a published downstream paragraph that explicitly ties the service and the linked guide to the operational check. Discovery and the fresh review proof use the same parsing. The regression covers historical headings, QA-only or training guidance, and contradictory service statements. In a local replay of the staged sources the authorized catalogue relationship qualified. The French business-date completion declaration still needs separate verification before the correction can be offered. The updated candidate is pending independent review and staging receipt.

### Simplified Jira review

The Jira panel starts the review when opened. It presents a short summary, the current instruction, and the proposed wording. When multiple eligible guides remain and no single catalogue relationship can guide the choice, the operator selects the applicable guide. If the result is a keep decision or a request for evidence, the panel shows the corresponding action or question.

Accept change opens a confirmation dialog with the exact proposed wording. Confirm and save creates the private draft through the existing versioned consent resolver. Back closes the dialog. Once approved, the panel offers the Confluence link and publication verification. Investigation tools remain available in a collapsed section. The proposed wording and the human-controlled publication workflow are the focus of the default view.

The browser regression opens the panel without a manual investigation, checks the before and after excerpts, backs out of the first confirmation and verifies that the second confirmation saves one private draft. Local Node 22 checks cover the unit suite, synthetic and Lot B benchmarks and the UI build. The workspace lacks the Chromium binary. The browser regression runs in GitHub Actions, with staging acceptance to follow.

### Eight-family discovery replay at 5,000 pages

The frozen first campaign uses 48 scored tickets, eight families and three simulated access profiles. The synthetic inventory contains 5,000 pages and 500 tickets. The exact candidate `65bf6b6` was replayed under Node 22. The local lexical index uses title hits first and stable ordering. Both modes share the four-query, twenty-hit and ten-read limits. The accessible target denominator is 125.

B1 matched the previously captured results on all 144 observations and read 84 targets. The assisted resolver's structured fallback read 88 and exposed all 88 exact citations in its first three passages with the expected section and version. Four guides were recovered via catalogue. No previously read target was lost. The replay detected zero forbidden reads or budget violations. This comparison exercises the installed code path with simulated search, permissions and model unavailability. The 144 real-model decisions are still to be measured.

All 24 relevant catalogues were found and read. Only four linked guides were read. A separate diagnostic neutralized catalogue and registry words in the returned titles of background pages. The queries and the ordered search-result IDs were identical. The diagnostic read all 24 linked guides, isolating reservation of the last read slot by unexamined catalogue-like titles in this corpus. Keep the first replay as the baseline.

The private artifacts include the replay, a separate answer key, and a dry-run inventory for a dedicated Forge recipe. The inventory includes 4,992 initial pages and 8 linked catalogues. Tenant selection, ACL mapping, installed CQL and model evaluation remain open.

### Catalogue allocation within the read budget

The assisted path now gives a permission-checked catalogue that corroborates the Jira service priority over generic titles outside the remaining ordinary read slot. An exercise catalogue at the last slot can yield the read. An unread homonymous catalogue or a plausible operational catalogue in the remaining slot still warrants a check. If a competing read fails, provenance stays unresolved. The existing uncorroborated path retains conservative selection.

Under Node 22.23.5, the frozen 5,000-page campaign retained the same sources, annotations, search queries and ordered hits. B1 stayed at 84/125. Assisted discovery with structured fallback moved from 88/125 to 102/125 exact versioned passages in the top three, with 14 gains and no previously read target lost. Indirect guides moved from 4/24 to 18/24. The six remaining cases have a plausible registry in the last ordinary slot. There were no simulated unauthorized reads or budget violations. Local validation passed 294 tests, the synthetic, Lot A and Lot B benchmarks and the build. Installed CQL and real-model evaluation remain pending.

### Decision guard replay with reference evidence

The exact `8eb7263` candidate was exercised locally under Node 22.23.5 with the frozen 5,000-page annotations. This second pass supplied the authorized reference guides and catalogue provenance to the production trial flow. The correction callback returned the reference wording. It measures eligibility through the current validators. The model was simulated.

Across 77 cases where a correction is expected, none of the 94 guide-level reference replacements were accepted. Nine stopped before the proposal callback because the reviewed guide lacked an eligible relationship to the service. Of the 85 proposals evaluated, 68 produced the general scope question, 11 asked for proof of nominal route retirement, and six asked for restart prerequisites. The 24 keep cases all asked for evidence on their reference guides. The 43 cases where a request for evidence is expected remain to be scored with the real model. No storage write occurred. The Agate positive control accepted its correction with the traceability instruction and then accepted keeping the corrected publication.

The next test must distinguish explicit evidence missing from the ticket or guide from proof forms the product does not yet support. Prioritize independent regressions on batch business dates and the source and scope checks before broadening accepted replacements. The first 144 real-model observations on an installed isolated corpus and the matched reference-context rerun remain pending. The connected Atlassian resource check exposed only the existing site.

### Isolated 5,000-page tenant campaign

The existing Atlassian site was approved for a separate test corpus. The private Jira project DSVOL now has 500 distinct tickets. All 500 summaries, labels and descriptions were reconciled with the frozen import after normalizing Jira's line break formatting. The 48 scored cases are mapped. Jira's CSV importer encodes line breaks as ADF hard breaks, which the profiler splits.

The 24 private Confluence spaces and 48 restricted folders were provisioned separately from the earlier staging fixtures. Five version-one corpus pages were published, including samples for all three planned visibility levels and a catalogue with a verified link to its published guide. The live check identified the two app principals Confluence adds by default. The profile-specific access grants and end-user permission checks remain pending.

The private import package checks the tenant scope, current permissions and existing publications. Its simulated 5,000-page run verified pagination, link remapping, a rate limit, restart after a committed write with no response and a second run without duplicates. The owner completed the authenticated REST import and ran `--verify`. The verification reported 5,000 matching corpus pages and zero remaining. A separate live CQL query on the 24 campaign spaces returned 5,024 indexed pages, including the 24 space homepages. Access for profiles B and C, profile-specific CQL checks, Forge configuration and the 144 real-model observations are pending.

Profile B was approved for the synthetic campaign. Custom read-only roles were created in Jira and Confluence because the built-in viewer roles include collaboration permissions. The private DSVOL Jira project shows B assigned to the custom role. In Confluence, the custom role has only the view-space permission. B was verified as assigned in all 24 campaign spaces, DSVOL01–DSVOL24. Confluence briefly rate-limited the settings interface. The last seven role assignments were applied and checked individually after the interface recovered. Direct grants were rechecked across 48 folders. B has read access on the 24 A/B folders and no grant on the 24 A-only folders. A live browser session authenticated as B opened the Jira ticket DSVOL-1 and returned 3,388 CQL results scoped to the 24 campaign spaces, matching the expected 3,364 corpus pages plus 24 homepages. A version-one page in a shared folder was readable. A version-one page in an A-only folder returned HTTP 404 on a direct read and zero results on an exact-title CQL query. The available A/B profiles cover 96 analyses. Forge scope and real-model runs are pending, as is profile C.

The DSVOL staging candidate now binds the campaign to the configured Forge installation and 24 Confluence spaces. CQL uses the fixed set of campaign keys. Authenticated page responses must match the configured numeric space IDs before discovery, an indirect catalogue proof or a review can use their contents. Ordinary scan routes reject canonical DSVOL issues and the DSBENCH routes require their canonical registered issue before searching. The live site returned all 24 mapped spaces and accepted the scoped CQL. That direct check did not invoke Forge.

Independent technical review approved the candidate. Local Node 22.23.5 passed 296 tests, the build and the synthetic, Lot A and Lot B benchmarks. Local browser E2E could not launch Chromium. The next tenant step is an approved staging deployment, followed by the same first scored ticket under A and B. Record both discovery model status and the documentation decision before the remaining runs.

Operator deployment output confirms Forge staging version `2.9.0` for the approved DSVOL candidate, with a successful Custom UI build and Forge lint. npm reported four moderate backend advisories and two moderate and five high UI advisories. Triage separately from campaign results. DSVOL-1 discovery and decision outputs under A and B remain pending.

The operator reported DSVOL-1 on Forge staging 2.9.0. Assisted discovery displayed the 24-space scope, 10 readable documents, partial coverage and selected Jira declarations including nominal EU V1 retirement. The reviewed supervision page mentioned the old route without establishing a relationship to api-cerisier. The trial asked for evidence of the relationship. The operator provided one visible candidate, so the rank or absence of the reference runbook and model invocation for the suggestion remain unverified. B comparison pending.

The completed DSVOL-1 pilot returned ten readable pages with partial coverage for each profile. The expected shared operator procedure was absent from both lists. Six candidates overlapped. Both reviews asked for published evidence linking the selected unrelated guide to the Jira service. These abstentions were appropriate on the selected evidence. They do not validate model correction quality on the reference procedure. Trace CQL hits versus the ten-read budget before tuning retrieval.

**DSVOL-1 live query isolation.** The top-level B guide picker displayed exactly the same ten candidates as the investigation panel. The reference operator guide is absent from both profiles' displayed lists. A direct Confluence replay under the A connector identity reproduced the three structured queries with the 24-space filter. The old route returned 422 matches with the reference outside the first 100. The Jira service returned 54 matches with the reference ranked 49th. The new route had zero matches. The exact title returned the published guide at rank 1. In a diagnostic query, requiring both the service and old route reduced the result set to 28, with the guide ranked 26th. Restricting the service match to the title gave the same 28 and rank 26. Both diagnostic variants still missed at the production limit of 20. The observed failure on the replayed structured paths starts at the Confluence hit cutoff. These are direct CQL probes, without a captured live narrative-only query or a separate connector replay under B. Do not change thresholds based on this case alone. Compare any proposed retrieval change against the frozen corpus and retain separate query-hit, readable-page and decision outcomes.

### DSVOL 5,000 · Structured queries and selection replay

The A connector replayed 50 distinct structured CQL queries over the 24 campaign spaces at limits of 20 and 50. All 100 requests completed. The first 20 results kept the same order in both snapshots for every query. The local replay reused those live result orders on 48 frozen tickets from eight families, with versioned bodies from the frozen import corpus and the existing selector, catalogue logic and ten-attempt reading budget. The replay used the structured Jira plan without model-added queries. Node 22.23.5 ran both variants.

| Checkpoint for the 48 annotated targets accessible to A | 20 hits per query | 50 hits per query |
| --- | ---: | ---: |
| In at least one Confluence result list | 12 | 33 |
| In a result list but not selected for reading | 5 | 26 |
| Absent from the captured result lists | 36 | 15 |
| Read and usable | 8 | 8 |
| Read through a catalogue and absent from the captured result lists | 1 | 1 |

The initial replay mistakenly enabled the DSBENCH investigation gate on the DSVOL fixtures, causing it to reject all simulated body reads. With the unrelated gate disabled and fixture read permissions enforced, eight targets are read and cited at both depths. The simulated replay does not exercise the live DSVOL gateway authorization. All eight families gained candidates at the wider limit. DSVOL-1 confirms the split: the reference guide appears at rank 49 for the service query at limit 50 and remains unselected. Candidate expansion did not add a readable target at the same read budget. In this structured plan, 46 of 48 tickets generated one CQL query. A separate rank-only reciprocal rank fusion check selected seven targets in the ordinary top ten at both depths, before catalogue processing. It added no ordinary direct target. This is a replay of structured search, selection and frozen bodies for A. The Forge assisted runs with model-added queries and the B cohort remain to be measured separately.

A local validator probe on the same candidate injected the authorized reference passages and supplied the annotated replacement in place of the model. The deterministic guards accepted zero of 94 expected replacement passages and zero of 24 expected keep cases across the three simulated profiles. The DSVOL-1 reference replacement reached the proposer callback, then returned `endpoint_retirement_unverified`. The existing validator requires an English retirement declaration with the literal old route in the same sentence. It does not bind the separately declared old route to the French withdrawal statement scoped to nominal EU traffic. This probe exercises the validator independently of the search and does not score real-model decisions.

Next, compare candidate selection that combines the Jira service, change and scope against the same result snapshots and ten-read cap. For the decision path, use a separate test that accepts a literal, supported retirement for nominal EU traffic while preserving the rollback and rejecting a proposal with broader scope. Repeat the frozen campaign as regression evidence and reserve fresh cases for generalization. Keep captures and annotations private.

### DSVOL · Impact planning and selection before page reads

The assisted staging path can opt into `DRIFTSIGNAL_IMPACT_DISCOVERY=true`. Its existing Jira model call proposes up to three search hypotheses about nominal instructions and exceptions, grounded in exact selected Jira lines. Scope and existing instruction values require verbatim phrases. Search terms remain hypotheses. Forge preserves the service and old technical anchor when available and allocates remaining queries across impacts within the existing four-call cap. Missing or invalid proposals leave structured discovery available.

The candidate inspects up to 50 CQL hits per query. The local selector compares titles and bounded search excerpts with the Jira service, technical anchors, scope and intended instruction. It gives separate matching impacts an early slot, preserves direct-link priority and uses the existing catalogue and ten-attempt read logic. The snippets stay in memory and are omitted from retrieval and panel responses. Only the permission-checked published body supplies documentary evidence.

The 48-ticket A replay shared the same 50-result queries and excerpts between both selectors. These were real Confluence search responses with frozen fixture body reads under Node 22.23.5. Two of the 50 result orders had changed since the earlier snapshot. The baseline still read and cited 8 targets. The new selector read and cited 38 of 48 targets within the same ten-attempt cap, with 30 gains and no losses. All eight families improved. DSVOL-1 remained outside the attempted reads. This comparison isolated ranking. It did not introduce model-generated queries, invoke the Forge model, or exercise live B permissions or recommendation quality.

Local validation passed 299 tests, the synthetic, Lot A and Lot B benchmarks, and the Custom UI build. The staging flag remains off by default. Next, measure the Jira model's additional queries separately from ranking on A and B, starting with DSVOL-1 and continuing with held-out multi-impact tickets. Keep the deterministic publication and consent checks in effect.

### DSVOL-1 · First staging check with A and B

The operator reported ten readable candidates for each account and the same Jira revision. The reference was absent for A. B read it in the tenth position through the service identity signal. B's version-one excerpts showed the nominal instruction and the distinct isolated rollback instruction. Both panels showed the structured fallback message. This confirms the fallback outcome and B's cited discovery; it does not establish whether the model request timed out, was rejected by Forge, or returned an invalid shape. The Forge deployment version and model error were not in the supplied panel output.

Added an opt-in staging diagnostic for the configured volume campaign's first ticket. With `DRIFTSIGNAL_IMPACT_DISCOVERY_TRACE=true` and impact discovery active, it emits the provider or response-validation phase, safe response shape, elapsed time, final narrative status, accepted impact count, and aggregate search and read counts. Model output, source text, queries, document identities and account information are excluded. The regression distinguishes a deadline, provider rejection, malformed tool arguments and decoded arguments failing the discovery contract. Node 22.23.5 passed 300 tests, the synthetic, Lot A and Lot B benchmarks, and the Custom UI build. Next, redeploy this diagnostic on staging and run one A investigation. Use the logged phase to isolate the model failure before retesting A and B. The diagnostic does not change the ranking, query budget or published-document checks.

### DSVOL-1 · Model contract follow-up

The staging diagnostic recorded one tool call with decodable JSON arguments in 2,994 ms. The discovery profiler returned `invalid_response` before accepting an impact. The fallback ran three queries and ten read attempts. The earlier trace did not identify the field rejected by the profiler.

The impact tool now asks for only `declarations` and `impacts`. The profiler applies bounded array limits to the new path, keeps compatibility with the prior version and separate terms when present, and still requires exact Jira lines for the anchors. The existing narrative-only contract keeps its original validation. The opt-in DSVOL trace now includes a fixed field-level rejection code when the decoded response fails the envelope. The change adds no model call.

The local test covers the new tool response without legacy fields, caps surplus suggestions and verifies that an altered Jira quote cannot authorize a search. All 301 tests, the synthetic, Lot A and Lot B benchmarks, and the UI build passed under Node 22.23.5. The previously captured DSVOL-1 inputs still cite the expected passage on the first read when the plan includes the manually supplied alternative search hypotheses. A redeployed A run is needed to assess the actual model's contract and proposals.

### DSVOL-1 · Live model observations after the contract follow-up

The operator supplied five Forge staging diagnostics. All five returned a decodable tool call in 2.56 to 2.98 seconds. Four invocations reported `ready`, accepted one to three impacts and executed four searches. One reported `invalid_response` and used the three structured searches. All five stayed at ten read attempts. The invalid entry lacked the new field-level rejection marker that the follow-up code emits for an invalid envelope, so the full five-minute log window cannot be attributed to one deployed revision. The panel can invoke discovery on opening as well as from the investigation button, so these are invocation counts.

This establishes that live Forge accepted impact proposals for DSVOL-1. It does not establish that an accepted impact brought the reference into the ten readable documents, and the deployment revision and profile were not independently matched to the log entries. Record the current A panel's guide position, discovery route and published passage against a fresh ready invocation if needed. Then repeat that comparison with B. The decision and rollback-preservation checks are still separate from discovery.

### DSVOL-1 · Prioritize the operational declaration

The latest A panel showed model-suggested search routes on the ten selected documents, but the reference guide was still absent. The four exposed narrative citations were structured headers. The Jira sentence limiting the change to nominal traffic in the named region was not among them. The panel does not provide the exact queries, so this observation does not identify which wording was searched.

Impact discovery now prioritizes contextual descriptions when bounding the Jira input and identifies their original line numbers for the model. When contextual lines exist, new hypotheses must cite one of them exactly. Structured headers can support technical values and remain in the deterministic plan. The planner preserves the old domain anchor under the family name used by B1. Tickets with structured fields alone can still use them as anchors. No change was made to the ranking or the four-query and ten-read ceilings.

Node 22.23.5 passed 302 tests, the synthetic, Lot A and Lot B benchmarks and the Custom UI build. A local replay using captured CQL and manual hypotheses still reads and cites the reference at the first attempt. The live model's guide selection on A remains open. The staging trace includes the count of available contextual Jira lines, without emitting source text.

### DSVOL-1 · Diversify the ten page reads

The updated A panel exposed the literal Jira withdrawal statement and still selected ten similarly titled alternatives. The required shared guide was absent. The excerpt shows only structured discovery routes for the selected pages, so the live input does not establish the model's exact queries or which candidates they returned.

The assisted selector now gives other title patterns a chance after the first two ordinary candidates from the same pattern. A trailing numeric copy reference is ignored for this grouping, while its textual prefix is preserved. Deferred pages can still fill later slots. Direct links, explicitly matched impact slots, the catalogue gate and read permissions keep their existing logic.

On the same 48-ticket A replay with real captured CQL hits and simulated body reads, the previous impact selector read and cited 38 reference guides and the diversified selector read and cited 39. The historical selector reads and cites eight under that comparison. The DSVOL-1 reference is now read and cited on attempt three with structured queries, and on attempt one with the previously supplied manual impact hypotheses. Both replays keep the ten-attempt budget. These results do not score live model discovery or document correction. Local Node 22.23.5 passed 303 tests, the synthetic, Lot A and Lot B benchmarks, and the UI build. Verify the A panel on the deployed candidate before continuing with B and the recommendation.

### DSVOL-1 · A discovery receipt and regional scope

On the diversified staging selector the A panel displayed the reference guide sixth among ten readable documents. The independently re-read guide was current in version 1. The panel cited the nominal route and the separate isolated rollback exception from the published section. The displayed discovery route was the service identity, so this closes the A discovery check without attributing the retrieval to the model's suggested wording. B had previously cited the same passages under the earlier selector. B on the diversified candidate and the live recommendation remain open.

The Jira declaration limits retirement to nominal traffic in the named region. The full current guide does not identify a regional scope. The frozen replacement swaps the route in the nominal instruction without expressing that limit. A local call to the existing validator rejects the frozen route swap at the retirement guard and also rejects an explicitly qualified rewrite because the endpoint contract only permits changing the route. Review the expected decision for this scope discrepancy before treating any abstention as a model error. The immediate read-only staging check is the proposal on the exact versioned guide, with no draft confirmation. Check whether it asks for scope evidence or gives a proposal that preserves the Jira boundary and the rollback.

### DSVOL-1 · Scope question after successful discovery

A's live Suggest a correction with AI returned Request evidence. The generic endpoint question asked for retirement and rollback evidence, although Jira establishes the nominal regional scope and the published guide already states the isolated rollback instruction. The A recommendation therefore abstained, but its question did not target the missing applicability of the guide.

The regional retirement form exercised in this case now asks which published instruction establishes whether the guide applies only to the named region or also covers other regions. If the existing published text contains an isolated rollback using the same route, the response says to keep it. This question is returned before a model or draft is needed. A region mention in the guide defers to normal review and does not authorize a replacement. No publication or consent rules were loosened. The regression uses a separate service and region and exercises missing scope with and without rollback, plus the path where the guide already mentions the region. Node 22.23.5 passed 304 tests, the synthetic, Lot A and Lot B benchmarks, and the UI build. Staging receipt of the targeted question and B on the diversified candidate are pending.

### DSVOL-1 · A scope question verified on staging

The operator confirmed that A received Request evidence for the same Jira revision. The question explicitly asks whether the published guide is limited to nominal production traffic in EU or also covers other regions, and says to keep the documented isolated rollback. The panel reported partial search coverage. Combined with the earlier A finding of the shared version-one guide at displayed rank six and both exact passages, this passes the focused A discovery and scope-question checks. The shared guide on the current candidate and the same question still need one B check. The earlier B discovery was on the previous selector.

### DSVOL-1 · Focused A/B receipt closed

B's operator capture showed the shared guide eighth in the top guide picker and sixth in the separately run investigation. The investigation displayed ten readable documents, the nominal instruction and isolated rollback under the same version-one section, and the same region-specific Request evidence as A. This closes the focused DSVOL-1 discovery and abstention receipt for A and B. Search coverage remained partial. The case does not validate a positive proposal or the eight-family campaign.

For the next decision check, direct Jira and Confluence reads confirmed that DSVOL-13 provides a named batch milestone tied to the current business date and that the version-one guide still uses a fixed UTC time and retains a separate evidence instruction. A local probe with the frozen reference inputs returned no recognized batch-proof family and declined the proposed wording. The qualified signal phrase goes beyond the current strict bare-label grammar. This is a deterministic validation result with the reference already supplied, not a Forge discovery or model-quality result. Preserve the business-date qualifier and the guide's existing evidence instruction when extending batch validation.

### DSVOL-13 · Batch milestone for the current business date

The batch validator now separates the named signal from an explicit current-batch business-date qualifier. The proposed condition must match both. It accepts the French nominal wait statement when it governs the same operational action. A Jira object already scoped by the business-date phrase can match the equivalent published object with a batch suffix. The draft itself must retain the complete published action. The model prompt requests the qualifier as part of the trigger. The publication baseline for this qualified change checks preservation of the other instructions.

On frozen DSVOL-13 source text, the actual resolver accepted a supplied, literal proposal for both simulated access profiles and retained the existing evidence instruction, with no storage writes. The accepted wording retains the guide's object in full; the shorter wording in the frozen annotation was rejected and the annotation remains unchanged. An independent synthetic case rejects a missing or previous business date, a start signal, a shortened or changed action, and conflicting Jira scope. Its simulated recheck rejects publication when the evidence instruction is removed and is ready for human confirmation when the instruction is intact. Node 22.23.5 passed 305 tests, the synthetic, Lot A and Lot B benchmarks, and the Custom UI build. The real model and actual discovery on Forge staging remain to be verified for DSVOL-13.

### DSVOL-13 · Live proposal verified with A

A's staging capture shows the version-one shared guide eighth in the main guide picker and tenth in the separately run investigation, through the service identity route. The investigation shows ten readable documents and partial coverage. The live model proposed replacing the timed instruction with the named milestone for the business date of the current batch while preserving the exact action. The resolver showed the distinct file-ID instruction among the retained content. The user reached the confirmation control before saving. This passes A's discovery and positive proposal checks. Save and reload under A, draft isolation under B, and live publication verification remain separate. Saving a private draft leaves the frozen Confluence corpus available for the campaign. Use a separate test source or an explicitly approved mutation for live publication verification.

### DSVOL-13 · Live draft consent and account isolation

A reloaded the same approved wording after confirmation and reload, with the same Jira revision and version-one guide, and both retained passages. B's load returned No saved draft for these source versions. A direct Confluence read confirmed that version 1 still has the timed instruction and file-ID instruction. This passes the reported live proposal, private save and reload, and B isolation checks for the shared guide.

A separate local replay used the frozen DSVOL-13 source and the same approved wording with simulated published versions. The unchanged version returned awaiting publication. A version with the replacement and the file-ID instruction removed returned insufficient evidence and no verification token. A version containing the replacement and retaining the file-ID instruction was ready for human confirmation. The live Confluence guide remains at published version 1. Actual post-publication verification remains outside this receipt.

### DSSTG-22 · Isolated live publication check

With the operator's approval, created and re-read the synthetic Jira ticket DSSTG-22 and its dedicated Confluence guide in the DSSTG space. The guide is published at version 1. A service-scoped CQL lookup in DSSTG returned exactly the intended guide. The tested Jira declaration, timed instruction and separate file-ID instruction match the expected fixture. The DSVOL campaign sources were not edited.

The staging test temporarily uses `DRIFTSIGNAL_TRIAL_PROJECT=DSSTG` and `DRIFTSIGNAL_TRIAL_SEARCH_SPACE=DSSTG`. The operator's authenticated Forge deployment and consent to the v1 draft still need to be exercised before publishing the incomplete and complete versions of the dedicated guide. Record the previous staging settings to restore the DSVOL configuration afterward.

### DSSTG-22 · Live publication gates and reload recovery

The operator saved the approved v1 draft and verified that Forge waited for a newer publication. The v2 test page contained the approved correction but omitted the file-ID instruction. Forge required further review and showed no confirmation action. The v3 test page restored the missing instruction. Forge presented both passages and offered Confirm verified correction. The operator clicked it and reloaded. The simplified panel asked for more evidence because it looked for a draft associated with the current publication instead of recovering the confirmation associated with the approved older version. The stored v1-to-v3 attestation remains to be checked using the explicit prior-approval verification.

The simplified panel now attempts to restore the verified publication before alignment or a new model suggestion. A private version pointer identifies the original attestation; it never authorizes a publication. The resolver rereads the current Jira, Confluence and optional catalogue sources through the same authorization path and checks the original attestation for the current actor, versions and source digest. An explicit recheck of an existing attestation creates the pointer for confirmations recorded before this change. The panel displays both source versions on a restored result. Regression coverage exercises the original actor, another actor, changed content, changed version, lost storage response, expiry of the original draft, and a previously saved attestation without an index. Node 22.23.5 passed all 305 tests, the synthetic, Lot A and Lot B benchmarks, and the build. The browser reload assertion was added to the existing three scenario suite. The local Chromium wrapper could not start because its executable was missing; browser and Forge staging results remain pending for this candidate.

### DSSTG-22 · Stored v1-to-v3 confirmation recovered

On Forge staging the operator reported that the main panel displayed Published update verified with Reviewed v1 and Published v3, recovering the recorded confirmation after the fix. The report does not specify whether this display was captured immediately after the explicit lookup or after a subsequent reload. Automatic display on a fresh reload remains the final observation for the focused receipt.

### DSSTG-22 · Live publication receipt closed

The operator confirmed that the main Jira panel displayed Published update verified and Reviewed v1 · Published v3 automatically after reloading. The focused Forge staging receipt is complete: the approved v1 draft waited for publication, the incomplete v2 was blocked, the complete v3 offered human confirmation, and that confirmation was recovered after reload. The live publication changes were confined to the isolated DSSTG guide. Restore the DSVOL staging project before resuming the volume campaign.

### DSVOL · Resume after the publication receipt

The operator reported a successful Forge staging deployment of 2.19.0 with no lint issues after the planned return to DSVOL. This output alone does not verify the effective campaign scope. The next panel check is DSVOL-15 under A and B. Direct read-only Jira and Confluence preflight verified the ticket's two declared impacts and found one exact Confluence result for each reference guide under the connected account. The frozen roles expect a shared batch procedure under both accounts and separate downstream documentation accessible only to A. Read the first panel results before attempting any recommendation. Score each accessible impact separately, check that B's panel contains no trace of the restricted source, and leave campaign sources intact.

### DSVOL-15 · Two-impact discovery with A and B on staging

The A and B captures show that the DSVOL search scope is restored on staging. Both investigations displayed the 24-space restriction, ten readable documents and the same Jira revision. A found the shared batch guide eighth and the separate downstream guide ninth in the detailed investigation. The downstream guide was found through suggested wording. B found the shared batch guide eighth in the detailed run and ninth in the separate main picker. The captured B lists and displayed declarations did not disclose the restricted guide. The accounting impact itself was visible in the shared Jira declaration. The result passes the two-impact discovery and confidentiality check for the supplied panels; recommendations were not executed in these captures.

The next review should score the two A documents individually. A local replay with the exact frozen batch passage and complete proposed wording produced a preview and preserved the file-ID instruction. A second local replay reached the service-link evidence gate before model invocation on the downstream guide; the current published fixture does not name the service and the available corpus does not supply a verified link to that guide. Discovery of two relevant candidates does not establish authorization to amend both. No storage was written in either local replay. Check actual A recommendations in read-only mode before treating the case as a positive correction result.

### DSVOL-15 · Live recommendation outcomes

A's Forge capture showed Correct instruction for the shared batch guide. The draft preview retained the exact action, the named milestone and current-batch business-date qualifier, and the separate file-ID instruction. The downstream guide returned Request evidence for the published relationship to the Jira service, consistent with the local service-link gate. Both results reported partial search coverage. The frozen expected outcome for A was two corrections, so this is one positive proposal plus a justified abstention. The downstream reference was discovered, but amendment was not established by the available published evidence. Leave that expectation and the frozen sources intact.

A read-only preflight for the separate feature-flag family verified the live DSVOL-7 Jira declaration and found the reference guide by exact title. A local replay supplied the expected scoped replacement directly to the resolver. The current validator abstained even with that proposal supplied. This isolates a missing proof rule for the scoped flag change from discovery and model behavior. The guide separates the internal group from external accounts, so any extension must preserve the latter instruction.

### DSVOL-7 · Validate an explicit flag change for one group

The Rovo trial now recognizes French activation and deactivation instructions for an exact flag and named group. It requires a production deployment declaration, one unambiguous Jira instruction with the literal authorization, and one matching instruction in a nominal guide. The draft must retain the flag and group, and competing or unscoped mentions prevent a proposal. Other published instructions are bound to the reviewed draft, so publication verification detects their removal or alteration. The new proof does not cover arbitrary configuration values or rollout syntax.

Local DSVOL-7 replay used the frozen sources and supplied the exact replacement to the resolver under simulated A and B access. Both previews accepted the internal-group correction, retained the external-account instruction and wrote no draft. The separate regression rejected a different group or flag, unscoped activation, conflicting evidence and non-production scope. It saved and reloaded the approved draft in simulation, refused incomplete, broadened and contradictory publications, and confirmed the valid publication. Node 22.23.5 passed 306 tests, the synthetic, Lot A and Lot B benchmarks, and the UI build. The real model and Forge discovery for DSVOL-7 are pending.

### DSVOL-7 · Live scoped flag proposal

A's staging capture showed the shared guide in the eighth position in the main picker and the seventh position in the separately executed investigation, with ten readable documents and partial coverage. The published v1 passages, literal Jira deployment scope and real model proposal were present. Correct instruction activates the named flag only for the internal group and displays the external-account instruction among the retained passages. The capture ends at the consent control. This passes the focused discovery and positive proposal checks for A; no live save, publication or closure was assessed for this case.

To preflight the complementary keep outcome, the connected account re-read DSVOL-10 and its current version-one reference guide. Jira declares the warm cache profile for France. The guide already states that setting for France and keeps the cold profile elsewhere. Local initial-alignment assessment abstained with both frozen sources supplied. The remaining gap is the proof of alignment for a scoped configuration change, separate from DSVOL-7's positive flag correction.

### DSVOL-10 · Keep an aligned regional cache instruction

The alignment resolver now recognizes the supported French regional cache switch when explicit deployed production evidence, the guide service, profile and region agree. It cites both the current instruction for the named region and the documented profile for other regions. Missing, global, conflicting, historical, and differently scoped passages do not produce a keep confirmation.

The actual resolver was replayed locally with frozen DSVOL-10 sources and simulated A/B rights. It cited both exact v1 passages. A's confirmed keep reloaded from private storage, while B had its own unconfirmed review. There was one alignment record and no draft writes. A separate synthetic case covers incorrect region or profile, missing and broad instructions, source and production mismatch, contradictions, account isolation and invalidation after a new publication. Node 22.23.5 passed 307 tests, the synthetic, Lot A and Lot B benchmarks, and the UI build. Actual staging discovery and the keep decision remain to be received.

### DSVOL-10 · Keep instruction verified with A on Forge

The operator's staging capture showed Keep instruction for DSVOL-10, citing the Jira declaration and both exact published v1 instructions: the requested cache profile for France and the existing fallback profile for other regions. Search coverage was reported as partial. This passes the live alignment-preview check for A. The operator has not yet reported consent, reload or the independent result for B. No document publication is part of this keep case.

### DSVOL-10 · Live A/B keep receipt closed

The operator confirmed that A still saw the private keep confirmation after reloading. B independently received Keep instruction with the same two v1 passages and still had its own Confirm keep instruction action. The revision and the guide version matched across the captures, and search coverage remained partial. This closes the focused DSVOL-10 Forge receipt for alignment, persistence, and account isolation. The operator did not confirm B or publish in Confluence as part of the check.

### DSVOL 5,000 · Campaign replay across eight change families

Measured against `7ca9f1994b94f60413b5da62f5587eeb555a8151` (application code at `2b7518d`) under Node 22.23.5. The frozen corpus contains 48 Jira tickets and 5,000 pages. The source and annotation SHA-256 checks passed before and after the replay. We ran 96 simulations with A/B access rules and 48 additional local replays with A's captured Confluence CQL results. Page bodies were supplied locally. Discovery used structured queries, up to four searches of 50 hits and ten read attempts per execution. The campaign replay did not call the live model.

Counts below are exact versioned target passages cited out of accessible targets for discovery, and accepted proposals or alignment checks out of expected guides for the decision replay.

| Family | A · Captured CQL | A · Simulated | B · Simulated | Correction · A+B | Keep · A+B |
| --- | ---: | ---: | ---: | ---: | ---: |
| API and versions | 5/6 | 5/6 | 5/6 | 0/10 | 0/2 |
| Configuration and flags | 5/6 | 6/6 | 5/5 | 4/9 | 2/2 |
| Batch and scheduling | 4/6 | 5/6 | 5/5 | 0/8 | 0/2 |
| Data and schemas | 6/6 | 6/6 | 5/5 | 0/9 | 0/2 |
| Network and infrastructure | 4/6 | 5/6 | 5/6 | 0/10 | 0/2 |
| Identity and certificates | 6/6 | 6/6 | 4/4 | 0/7 | 0/2 |
| Recovery and backup | 4/6 | 5/6 | 5/6 | 0/10 | 0/2 |
| Monitoring and on-call | 5/6 | 6/6 | 5/5 | 0/9 | 0/2 |
| **Total** | **39/48** | **44/48** | **39/42** | **4/72** | **2/16** |

With captured CQL, 33 targets appeared in the search results and all were read. Catalogue links added six more. The remaining nine were absent from both paths in this replay. All targets were cited for 31/40 cases with expected guides with captured CQL, 36/40 in simulated A, and 33/36 in simulated B. Six restricted-source markers were checked in replayed B responses with zero disclosures observed.

The decision replay supplied the authorized reference guides and the annotated replacement wording directly to the resolver. The four accepted scoped flag proposals preserved all expected instructions, covering all corrections in 2/58 ticket/profile cases. The two keep checks were DSVOL-10 for A and B. Of the 68 correction divergences, 11 stopped at evidence or service relationship checks, four at endpoint retirement, three at batch completion, four at procedure prerequisites and 46 at the combined proof or passage check. A separate wording control restored “du lot” in three annotated batch proposals and produced 7/72 accepted corrections overall. The primary replay retains the frozen wording. Review the evidence and expected decision before classifying refusals as product errors. The 22 ticket/profile cases annotated Request evidence were outside automated decision scoring.

On Forge staging with B, DSVOL-1, DSVOL-7 and DSVOL-13 each displayed the reference guide at positions 6, 9 and 10, respectively, in a ten-document investigation limited to the 24 campaign spaces. These checks measured guide discovery. Six other sampled Jira issues opened, but the DriftSignal panel could not be launched with the available session. Live campaign-wide discovery and model decision scores remain pending. No Atlassian content, settings, rights or storage were changed during this measurement. Only aggregates are recorded here.

### DSVOL 5,000 · Decision audit and scoped cache and network settings

Reviewed the 68 rejected annotated guide corrections individually by family and invoking profile. In 32 observations the decision needs further evidence or review of the expected outcome: missing Jira target value for endpoints or identity providers (7), undocumented scope for API or schema guides (8), uncertain linkage between the named event and the exact check and loading instance (3), and downstream workflow ownership or authority (14, including seven stopped by the service-relationship gate). Three more were due to the abbreviated batch wording; the controlled pass with the original action restored is tracked separately. The other 33 have an explicit Jira change to investigate in the validator, subject to confirmation of the guide relationship and applicable scope. These categories are a triage, not updated gold labels or additional approved corrections.

An explicit regional cache profile or a site gateway/relay cutover can now produce a correction when the published guide declares the Jira service and contains a single matching nominal paragraph plus the separate instruction for other regions or another site. The proposed text changes only the exact setting declared in Jira. The same assessment supports Keep when the guide already states the new value. The supported grammar handles a single explicit deployed production declaration and a bounded guide shape. Additional business statements or conflicting scopes require more evidence. Publication verification preserves other instructions and rechecks that the replacement is a current nominal paragraph. The model receives an instruction to preserve the literal scope and wording. The recommendation path still requires explicit human confirmation before saving and before recording verified publication.

| Metric on frozen sources under Node 22.23.5 | Previous | Candidate |
| --- | ---: | ---: |
| Corrections accepted with the required retained instruction | 4/72 | 9/72 |
| Ticket/profile cases with all expected corrections accepted | 2/58 | 7/58 |
| Already-aligned guides confirmed by the validator | 2/16 | 4/16 |
| Corrections with the separate batch wording control | 7/72 | 12/72 |
| Exact passages cited with captured CQL for A | 39/48 | 39/48 |

The five new accepted proposals comprise one cache correction and four gateway/relay corrections. The two new Keep outcomes are the same aligned relay guide for A and B. Every prior pass was preserved. The 144 discovery replays used the same budgets and sources, with six restricted-source markers checked and zero disclosures observed. The frozen source and annotation SHA-256 checks passed, with zero replay writes. The 22 expected questions remain outside automated decision scoring. Decisions were tested with an injected reference proposal, not a live model.

Six focused regressions cover scope, conflicting and missing sources, private confirmation, other instructions, historical sections and publication structure. All 313 tests, synthetic, Lot A, Lot B and the UI build passed locally under Node 22.23.5. No Forge deployment was performed. Next checkpoint is a technical review of the semantic validation followed by a live Forge receipt for one cache correction and one site cutover. The remaining well-evidenced batch case ties the trigger to the current round and is a candidate for the next validator change.

### DSVOL 5,000 · Independent review of scoped source evidence

Independent review of `0a9f006` reproduced false corrections and Keep decisions for non-production Jira environment text, test, simulation and rollback guide titles, and a nominal heading following a test-only heading. A Jira quotation, code block or struck instruction could be flattened into an apparent declaration. Confluence quotations and struck instructions could also qualify, including at publication when a preserved instruction was crossed out. In a same-version title-change check, the publication confirmation still reloaded after the guide was renamed as an archive.

The scoped validator now requires one literal service and deployed production declaration, at most one literal production environment line, and one supported change. For rich text, only Jira paragraphs with plain or ordinary formatted text and line breaks qualify. The scoped Confluence read requires one nominal heading and rejects quoted or struck content and explicit non-nominal guide titles. This applies at proposal, Keep and publication. New scoped publication attestations bind the title and admissibility of the Jira document structure. Existing publication digests for other families use the earlier format. The independent re-review approved these changes for calibration.

Under Node 22.23.5, 314 tests passed, including eight targeted tests. The synthetic, Lot A and Lot B benchmarks and UI build passed. The 5,000-page replay still accepted 9/72 corrections with retained instructions and 4/16 Keep decisions. Captured Confluence search replay cited 39/48 exact target passages for A. The frozen hashes matched, with zero replay writes and zero restricted markers observed in the B responses. This replay used reference wording, not the live model.

Read-only tenant preflight verified the Jira revisions and current v1 guides for the following staging receipt. Run the new review before saving any draft. Confirm the quoted existing instruction, scoped replacement, and preservation of the other instruction. Record missing candidates as discovery misses separately from proposal or validation errors.

| Ticket | Profile | Expected live check |
| --- | --- | --- |
| DSVOL-12 | A | Correct the France cache profile. The other regions stay on the existing profile. |
| DSVOL-12 | B | The A-only reference guide and its text must not appear. No correction from an unrelated guide. |
| DSVOL-25 | A and B | Correct the East gateway and preserve the West gateway instruction. |
| DSVOL-28 | A or B | Keep the already aligned South relay and preserve the North relay instruction. |

Staging deployment and the live-model receipt are pending. The preflight used the connected Atlassian account for source reads and did not revalidate B's live access or run the model. No Atlassian writes or deploy were performed.

### Forge staging 2.22.0 · Scoped setting candidate deployed

The operator fast-forwarded to `ae0132d8b2692c53846a62e8cfca96bbcacdb523` and deployed DriftSignal to Forge staging as `2.22.0`. The supplied CLI transcript shows Node 22.23.5, a successful Custom UI build, clean Forge lint, and a successful staging deploy. The Developer Console independently shows a successful staging deployment on 2026-12-02. The CLI transcript supplies the full version. No dependency remediation was applied during this deployment.

Read-only preflight with B opened DSVOL-12, DSVOL-25 and DSVOL-28 in the Jira browser session. The DriftSignal issue panel was unavailable on those three issues. This is a live panel-access blocker, with no proposal, Keep or confidentiality verdict for B on those issues. The live-model receipt with A is pending.

### Forge staging 2.22.0 · Scoped setting live preview

The Jira browser was switched between the two existing test sessions. With A, the issue app actions opened the STG panel on DSVOL-12, DSVOL-25 and DSVOL-28. B subsequently could use the panels already opened on DSVOL-12 and DSVOL-25. No access or permission changes were made. This supersedes the initial panel-access blocker for those two B checks.

| Ticket/profile | Live preview result |
| --- | --- |
| DSVOL-12 A | The expected v1 guide was present and disclosed the correct published passages to A. Both the main review and the named guide's AI action returned the generic More information needed question. Discovery succeeded and the expected correction did not. |
| DSVOL-12 B | The restricted guide's title and quoted instruction were absent from the picker and the panel investigation. Selecting the visible archive resulted in More information needed. No correction was proposed on that tested alternative. |
| DSVOL-25 A and B | The principal panel proposed the Atlas-to-Lumen change for the East site on both accounts. The detailed A review included the current v1 passage and explicitly retained the West site's existing Atlas instruction. |
| DSVOL-28 A | Check current alignment returned Keep instruction with both the aligned South relay instruction and the separate North relay instruction from the published guide. |

These were preview checks. No draft, Keep confirmation, Jira edit or Confluence publication was saved. The DSVOL-12 generic question can result from multiple stages in the resolver. Its exact cause remains open. The next diagnostic should distinguish an incomplete source before the call, a model abstention, a literal quote mismatch, and a rejected replacement, using aggregate stages without source text.

### DSVOL-12 · Isolate the live cache proposal refusal

A read-only replay used the current Jira rendered HTML converted into a local paragraph-and-hard-break fixture, and the v1 published Confluence body fetched from the tenant. The exact scoped replacement supplied to the actual resolver produced a preview and retained the other-regions instruction. An injected model abstention and a replacement with a changed sentence shape produced the same generic question as the live preview. This replay does not capture the original Jira ADF or the live proposal.

The suggestion resolver now reports its terminal stage to an optional internal observer. Forge writes one fixed outcome code per DSVOL-12 suggestion invocation from the configured staging trial. The codes distinguish the initial or refreshed source gate, an unavailable or abstaining model, mismatching literal quotes, an unchanged proposal, an unverified replacement, and a ready preview. Other issue keys do not enter this diagnostic. No source text, generated text, model response, page identity, actor or token is logged by this change. Panel responses and approval behavior are unchanged.

The focused regression covers eight outcomes and checks that the diagnostic is absent from the public result and no decision is saved. Under Node 22.23.5, 315 tests, the synthetic, Lot A and Lot B benchmarks and the UI build passed. The diagnostic is not deployed. After staging deployment, run one new A preview of DSVOL-12 and inspect the latest `DriftSignal scoped cache diagnostic` line before deciding whether to correct the prompt, source checks or replacement parser.

### DSVOL-12 · Forge 2.23.0 diagnostic and regional cache fallback

The operator deployed `6ec20bb` to staging as Forge 2.23.0. In the STG Jira panel with A, choosing the authorized current guide again returned More information needed. The correlated Forge log at 08:07:26 UTC on 2026-12-02 reported `model_abstained`. This invocation passed the initial source gate. The model returned no replacement to validate.

After an explicit abstention, the candidate can now assemble a source-based preview for a strictly verified regional cache change. It uses identical authorized reads, the same scoped assessment, literal replacement and draft validator. A sealed digest binds the source snapshot through approval so a same-version change to a retained instruction blocks saving. The detailed preview identifies its source-based origin. The proposal is private and requires explicit approval. No write occurs during preview.

The independent re-review approved the change after reproducing the refusal to save a modified snapshot. Node 22.23.5 passed 316 tests and the synthetic, Lot A, Lot B and UI checks. The frozen 5,000-page replay retained its aggregate results and hashes, with zero writes or restricted markers exposed. The DSVOL-12 local replay with rendered Jira and the published guide produced the exact scoped preview after an injected abstention. Staging still runs 2.23.0. The corrected candidate needs a live A/B receipt before considering the cache case closed.

### Document-by-document review and paired intelligence evaluation

The standard panel omits the original scan and all B0/B1 benchmark controls. Developer benchmarks and authorized investigation remain available independently. An approved draft supplies its own reviewed version to publication verification. Historical draft recovery has its own expandable version field for a draft no longer available in the current review. Strong candidates with an authorized link or a matching service declaration and a relevant operating passage open in independent cards. Other authorized candidates can be opened without replacing an existing card. Conflicting catalogue links require a guide choice.

Each card binds approval, rejection, keep and publication checks to the same page and its existing Forge authorization token. Retained instructions are available in the card. An explicit source-reauthorization failure clears both the review and investigation panes. The independent UI review confirmed that responses from a prior investigation cannot modify cards or invalidate the subsequent investigation. No authorization or storage contract changed.

The paired evaluator reuses the actual discovery pipeline with an operator interpretation and a captured model interpretation under the same CQL snapshot, permission snapshot and budget. Missing captured responses fail the replay instead of counting as empty search results. The scorer reports impact recall and invented impacts, scope and other fact accuracy, stage loss, appropriate questions, correction precision, and the fraction of ticket/profile cases with correct decisions for every accessible guide. See [the benchmark protocol](docs/intelligence-benchmark.md). The new private source-only lot has 40 tickets, 40 pages and 24 adaptability pairs across eight families. The frozen sources have SHA-256 `fb49ae49fe08dd341ea74f89ecd9181d81af4b996d4b8242a7adbedf1a619abc`. Its independent annotations and live-model captures are pending.

The 48-ticket, 5,000-page regression replay on captured CQL A still cites 39/48 passages and reads all target guides in 31/40 tickets with accessible targets. The validator still accepts 9/72 reference corrections and 4/16 keep decisions. These are replay results rather than a live model score. The frozen corpus and annotation hashes match. The replay produced zero writes and no restricted exposure in the tested fixtures. Node 22.23.5 passed 318 tests, the three Chromium AI loops with mocked Forge, the synthetic, Lot A and Lot B benchmarks and the UI build. This candidate was not deployed.

### Staging capture of the reserved intelligence lot

The local paired preflight on `adea73b` recovered 112/112 applicable passages with both plans under simulated A/B permissions, including at 5,000 pages. At that volume the Jira-only plan made 80 searches and 220 reads, compared with 272 searches and 448 reads for the reference impact plan. Each target contains the exact Jira service identifier. The local result measures discovery on a literal fixture index, rather than reasoning by the configured Forge models or the production Confluence index.

The approved staging candidate adds a capture-only panel on DSSTG-22 for the configured installation and authenticated reviewer. Both client and resolver verify the byte digest of the 40-ticket source bundle. The resolver uses the existing model prompts and decision guards, projects each synthetic profile separately, and returns a private download with proposals, dispositions and diagnostics. It makes no Jira, Confluence or Forge storage writes. No benchmark data is checked into Git. See [the staging capture procedure](docs/staging-intelligence-capture.md).

Under Node 22.23.5, 320 tests, the build and synthetic, Lot A and Lot B benchmarks pass. Independent review of the final authorization path reproduced 40 tickets, 80 synthetic profile traces, 120 decisions using mocked inference, and 20 blocked restricted-page attempts. Chromium could not start in the local environment because its executable was absent. The focused browser test is part of CI. The Forge deployment and real model outputs remain pending.

### First real model receipt on the reserved intelligence lot

Forge staging 2.24.0 ran candidate `2e39f41` with `claude-sonnet-4-6` for discovery and review. The frozen corpus and provisional reference matched. The complete capture covered 40 Jira tickets, 80 simulated authorization views, 40 discovery calls and 120 review calls. All 112 accessible target passages were found, read and cited exactly. The panel selected 106 for automatic review. Four missed cards were table-cell targets and two were scope-prefixed paragraph targets. The captured discovery, reading and citation outputs reproduced locally. No restricted identity appeared in the 20 synthetic restricted-source checks.

Of the 84 expected corrections, six did not open a review card, 42 reached model abstention and all 36 generated replacements failed validation. All 36 expected downstream corrections were among the abstentions. The 28 plan-only targets produced questions, but none sought the required effective deployment evidence in the applicable scope. Twelve proposed edits on plan-only targets were blocked. No correction was presented in the capture. The eight explicit no-impact tickets were not classified as such in the 16 profile views. The provisional end-to-end result is 0/80 complete cases.

An offline rerun that re-anchored only straight and typographic apostrophes increased admitted search hypotheses from 55 to 115 out of 120, including hypotheses on all eight no-impact tickets. Eleven of 12 literal decision quote failures moved to replacement validation and still failed. The remaining quote joined non-contiguous sentences. Prioritize an explicit ticket disposition and downstream impacts, then repair uniquely grounded citations and table passage selection. The same captured proposals found 112/112 passages on the synthetic 5,000-page index using 194 CQL-equivalent searches and 238 reads, compared with 80 and 220 for structured Jira alone. The production index and permissions were outside this receipt. Raw captures, per-case scores and the answer key remain private.

### Jira decision before document review

The default review now reads the current Jira ticket as the invoking user and can stop before search when the ticket explicitly declares no documentation impact, including display-only title changes with unchanged operations. Conflicting technical evidence, unsupported rich-text evidence or an incompatible summary cannot yield that outcome. For a structured rollout that is planned, pending, conditional, rolled back or inconsistent with the declared production scope, the review requests the effective deployment record and cites the applicable Jira text. The Rovo entry points and publication confirmation also stop on the same decision. Read-only manual investigation remains available. No ACL, approval, manifest, or staging configuration was changed.

Replaying the already observed Forge proposals locally yielded 16/16 no-impact outcomes and 16/16 deployment questions at ticket/profile level, with no CQL or model calls on those branches. The 48 deployed views continued through discovery and reproduced their prior reads, citations and card selection. All 42 direct simulated guide review attempts on early-exit tickets were stopped before inference. These are calibration regressions on the original lot and do not constitute a fresh Forge score. Guide-level corrections and downstream decisions remain the next work.

Under Node 22.23.5, 324 tests, the build, and the synthetic, Lot A and Lot B benchmarks passed. Independent review reproduced the draft guard against pending, conditional, unknown, and staging-only rollout headers, and verified the confirmed production control. The browser regression covers both early panel outcomes and the absence of CQL and model calls. This candidate has not been deployed.

### Automatic guide cards and literal apostrophe grounding

On the matched local replay of the recorded Forge proposals, the 24 deployed tickets still yielded all 84 exact target passages across the two synthetic profiles. Review cards increased from 78 to 84 with no newly opened non-target card. The recovered instructions occur in French operational table cells and scope-prefixed paragraphs. Archived, recovery, rollback and non-production examples remain out of the new automatic selection in the mixed-guide regression. The sixteen early ticket dispositions remained stable.

Typography-only apostrophe matches now resolve to a unique exact original substring and are checked against the refreshed sources before a proposed draft is built. Joined or ambiguous quote recoveries fail. On the deployed subset of the recorded capture this admitted 72 hypotheses previously supplied by the model, compared with 45 before the change. Queries increased from 138 to 192 and reads stayed at 132 under the same local search simulation. Of the ten literal quote failures on deployed targets, nine moved on to substantive replacement validation and were still rejected. The remaining quote joins noncontiguous text. The 78 previously evaluated deployed guide decisions still yielded zero displayed corrections. No model response was available for the six newly opened cards. These are local calibration results using previously captured responses.

Node 22.23.5 passed 327 tests, the build, and the synthetic, Lot A and Lot B benchmarks. Independent verification confirmed the nominal guide selection and exact source quotes through human confirmation on a synthetic positive control. No Forge deployment was performed. The next checkpoint is guide-level correction validation, especially downstream procedures.

### Scoped operational impact for a downstream handoff

A new synthetic handoff case separated three stages on the same Jira declaration, published catalogue and guide. Assisted discovery already read the versioned guide via the catalogue. The review model adapter received the exact Jira instruction, current Confluence instruction and recovery text. Its simulated reference response, as well as the same correction supplied through the reviewer path, was rejected by the previous replacement validator. No new live model response was collected.

The calibration candidate verifies one literal scoped replacement of an operational object. It requires an explicit production deployment and unambiguous before/after wording in Jira, a single current published catalogue relation and an exact nominal paragraph in the same scope. Additional instructions must have a distinct, explicit exception scope that agrees with their section. The draft keeps the exact version, location and retained text. The existing private consent flow rechecks source access and contents before saving. Publication verification requires a newer version with the replacement at the original location and the other text retained, including the separate manual recovery instruction. Existing specialized guards still take precedence. Free-form, conditional, conflicting or unresolved sources still receive a request for evidence.

The matched 5,000-page replay yielded identical aggregate results for the previous and the new candidate. With the captured account A search results, both read and cited 39 of 48 accessible targets, six through a catalogue. Nine never appeared in the captured CQL results and remained unread. This replay used captured or simulated searches and no fresh model call.

Node 22.23.5 passed 332 tests, the synthetic, Lot A and Lot B benchmarks, and the build. Independent technical review replayed the positive case and verified fail-closed behavior for conflicting scope, conditional operands and misplaced or withdrawn publication text. The local browser suite could not start because the Chromium executable was missing. No tenant changes or Forge deployment were performed. The next checkpoint is the same handoff through the normal Jira panel with the real model, followed by a fresh reserved case to test transfer.

### DSSTG-23 · Live downstream fixture prepared

With the operator's approval, created the synthetic Marseille records handoff ticket and its dedicated guide and catalogue in the DSSTG space. Account A read back the ticket and both published v1 pages. The local verifier applied to the returned content found one catalogue relation to the intended guide, verified the nominal paragraph and preserved the separate manual recovery instruction in the reference correction. Initial CQL checks for `stone-manifest` returned no results. A subsequent lookup under account A in DSSTG returned exactly one result, the catalogue. The guide remains reachable through its published link.

The Forge console still showed staging 2.24.0. The `8578c62` implementation awaits an authenticated staging deployment, then a preview through the normal Jira panel with the configured real model. No draft or corrected page version was published for this case.

### DSSTG-23 · Native catalogue link verified locally

The operator deployed the previous implementation to Forge staging 2.25.0. Under account A, the normal Jira panel found both the catalogue and the guide. The guide came from suggested search wording without a catalogue route, and its card asked what published evidence connected it to the service. The source gate therefore stopped the correction preview before model inference.

The current published catalogue has a native Confluence page link. Storage contains a page title and anchor text; the corresponding Atlassian Document Format paragraph contains a canonical same-tenant page URL. The candidate pairs only authorized readings of the same current catalogue version, matches the paragraph identity, surrounding text and anchor, and checks the native title and space against the authorized target. Native links outside the supported form remain unresolved. Assisted retrieval can use one representation read within the existing ten-attempt budget. The trial verifies the link again on fresh reads.

The candidate's proof verified the link from the actual published catalogue v1 to guide v1 on locally replayed source representations. Regression tests cover discovery, proof, denied reads, exhausted budget and conflicting or stale metadata. Independent technical review reproduced the consent-path linkage and fail-closed source and budget checks. Node 22.23.5 passed 333 tests, the build and the synthetic, Lot A and Lot B benchmarks. The candidate awaits a new staging deployment and a real correction preview on DSSTG-23.

### DSSTG-23 · Staging 2.26.0 discovery verified, review recheck blocked

The operator deployed `d77e659` as Forge staging 2.26.0. Under account A, the normal Jira investigation returned the guide with the **Catalogue link** discovery route. The guide card then failed with the generic unavailable-source message on fresh review, including after a retry. The initial Jira load also produced HTTP 429 responses. Those browser errors do not establish the cause of the separate source recheck failure. Direct Jira and Confluence reads verified the Jira revision, guide v1, catalogue v1 and both catalogue body representations. No correction preview was presented and no page or private decision was changed during this receipt.

The candidate adds a staging diagnostic only for this issue. It reports the resolver operation, the failed stage (panel selection, current source read, displayed version, catalogue read, catalogue proof or catalogue snapshot) and a known HTTP status when present. It keeps the existing failure response and approval gates. The diagnostic records no source text, identifiers, private state or tokens. Node 22.23.5 passed 335 tests, the synthetic benchmark and the build. After a staging deployment, replay DSSTG-23 once and capture the diagnostic before changing the review or permission checks.

### DSSTG-23 · Staging 2.27.0 isolates the catalogue read

The operator deployed `bd338d1` as staging 2.27.0. One normal Jira panel review reproduced the source recheck failure. Forge logged `loadRovoTrialPublicationConfirmation` at `catalogue_read`, with no HTTP status. The review stopped before generating a correction.

The catalogue reread previously relied on a Jira `self` URL to validate the two Confluence representations. The proof could independently establish the same site from fresh Confluence metadata. The candidate uses the same origin check for both operations, including when Jira provides a non-site URL. Missing or conflicting origins still fail closed. The ADF read and representation verification have separate diagnostic stages. The existing page identity, version, service match and snapshot checks still apply.

The new test exercises the sealed panel selection, publication lookup and proposal with a native catalogue link and no tenant host in Jira metadata. It also verifies rejection for missing or conflicting origins and for a changed catalogue version. Node 22.23.5 passed 336 tests, the build and the synthetic, Lot A and Lot B benchmarks. The live cause within the combined read stage is not independently confirmed. A new staging receipt is needed for DSSTG-23.

### DSSTG-23 · Staging 2.28.0 review preview verified

The operator deployed `1367315` as Forge staging 2.28.0. The normal DSSTG-23 panel under account A opened Records desk handoff v1 and displayed a suggested documentation update. The proposal replaces Intake with Archive for the Marseille records handoff. The separate manual recovery instruction still names Intake under Instructions to preserve.

This receipt validates discovery and proposal display on the live Forge path for this fixture. The preview was left at human review and no change was accepted or published.

### DSSTG-23 · Published correction verified in staging

On 2026-12-04, account A's Jira panel on Forge staging 2.28.0 showed the approved private draft for Records desk handoff v1. With the operator's approval, the nominal Marseille handoff sentence was published in Confluence v2 with Archive as the ledger. A fresh read of the published body matched the intended one-sentence edit exactly and confirmed that the separate manual recovery still uses Intake.

In the same Jira review, Verify publication returned “The published update matches the approved wording” and showed Reviewed v1 · Published v2. The Confirm published update action was available for the operator. Final acknowledgement and its persistence after reload were not part of this check. This receipt covers the single live fixture under account A.

### Downstream transfer on a new simulated workflow

On 2026-12-04, a new synthetic downstream handoff and its expected decisions were fixed before executing candidate `1367315` under Node 22.23.5. The six variants used the actual assisted retrieval, model adapter and trial resolver with simulated Jira and Confluence replies, permissions and a supplied reference proposal. This measured the discovery and verification paths without collecting a live model score.

The authorized guide was found through the catalogue and read at the expected version in two attempts per variant. The canonical form displayed the proposed correction, kept the recovery step, and verified the simulated newer version. The draft remained private to A. The other three applicable variants all reached the adapter with the relevant excerpts and a correct supplied replacement, then stopped at `replacement_unverified`. The changes were independently applied to the Jira phrasing, the guide section heading and the presence of an unrelated instruction to preserve. The validator currently requires the exact declaration form, an allowlisted nominal heading and recovery-only additional instructions. The scope mismatch produced a question, and the planned rollout stopped before inference. The full simulated discovery responses matched between denied and absent targets.

The first transfer check therefore accepted 1/4 valid corrections and blocked both invalid controls. Prioritize verification of the same operation and scope across paraphrases, and prove preservation of unrelated instructions before expanding accepted layouts. Recheck the established controls and assess the next candidate on independent examples. The first recorded result above remains the comparison baseline. No engine or tenant change was made. The 336 tests, synthetic benchmark and build passed under Node 22.23.5.

### Broadened proof for one scoped downstream instruction

The candidate accepts supported literal Jira comparisons with scope at the beginning or end, retaining the exact guide action and replacing only the named operand. A workplace heading can qualify when it repeats a contiguous part of the declared operation. The order of directional scope still matters. For an independent attachment instruction alongside a recording change, the review now binds the exact instruction and its position, along with the separate recovery step. Conflicting destinations and unclear dependencies still require evidence.

Under Node 22.23.5, the same frozen local transfer replay now verifies 4/4 applicable corrections, up from 1/4. Both negative controls still abstain, the six guide reads keep their catalogue route and budget, and the simulated denied and absent responses match. Both the evidence and the model tool responses were simulated. This is a regression result on diagnosed cases. It does not measure transfer on a new reserved lot or a live model.

Independent technical review found and retested three additional source-qualification failures. The final candidate blocks reversed transfer directions, exercise-only scope and a conflicting route phrased with synonyms. A positive case loaded the verified publication with its independent attachment and recovery intact. CI and a fresh staging receipt are separate checks. Locally, 340 tests, the synthetic, Lot A and Lot B benchmarks and the UI build passed. No tenant write or Forge deployment was performed.

### DSSTG-24 · New downstream preview on Forge staging 2.29.0

Forge staging 2.29.0 deployed candidate `4cf8632`. A previously unused synthetic scenario was created in DSSTG with the operator's approval. The Jira declaration placed scope after the comparison, the guide used a workplace heading and included a separate attachment instruction plus a manual recovery instruction. The catalogue and guide were published at v1. The service query returned only the catalogue, whose published link resolved to the exact guide.

In the normal Jira staging panel, account A reached Suggested documentation update on guide v1 using the configured live model. The preview targeted the exact nominal sentence and displayed both required retained instructions under Instructions to preserve. This is a passing preview for one fresh scenario. No approval or publication of the proposed update was part of this receipt. The source data and expected text stay in DSSTG.

### DSSTG-24 · Approved correction verified on published v2

Account A saved the exact approved draft in the Jira staging panel. With the operator's explicit approval, the reviewed nominal clause was replaced in the Confluence guide and published as v2. A readback of the entire body confirms the one-sentence edit and the unchanged attachment and recovery instructions, with their positions preserved.

Verify publication returned “The published update matches the approved wording” on Forge staging 2.29.0 and reported Reviewed v1 · Published v2. The final human acknowledgement remains available in the panel. This receipt covers one previously unused live staging scenario through publication verification.

### DSSTG-24 · Final confirmation retained

The Jira staging panel displayed Published update verified with Reviewed v1 · Published v2 under A. Run a new review recovered that status. The DSSTG-24 end-to-end receipt is complete.

### Two independent downstream changes in one Jira ticket

A fresh local diagnostic exercised the `4cf8632` retrieval and trial resolver under Node 22.23.5 with two distinct deployed operations, two single-link catalogues and two versioned guides under the same service. Permissions, CQL results and reference replacements were simulated.

One catalogue alone retrieved and attributed its guide in two reads. When both catalogues were the initial hits, two reads returned the catalogues and neither guide was read. When both guides also appeared in CQL, four reads returned the four pages but neither guide had catalogue provenance. The global hop decision treated the two distinct destinations as competing links.

A second controlled replay supplied each guide with its already verified catalogue relation and exact reference replacement. Each single-declaration control produced the expected preview. With both deployed declarations present, both previews reached replacement validation and were refused. The operational proof currently expects one declaration across the entire ticket. The test did not use live model outputs or change the tenant.

Next, keep authorized guide associations and approval independent for each corroborated Jira impact. Preserve ambiguity when two links compete for the same impact, mark unresolved impacts as partial, and recheck conflicts, permissions and the shared read budget.

### Independent scoped downstream impacts

Assisted discovery can now associate distinct, explicit operational comparisons in one deployed Jira ticket with separate single-link catalogue pages for the same service. Each catalogue must contain an active, affirmative relation naming its exact operation. Generic or conditional mentions, withdrawn text, multi-link catalogues and competing destinations for the same operation do not establish that proof. The selector reserves space for known distinct linked guides within the existing shared read limit and marks the review partial when an operation remains unresolved. It projects only authorized guides with verified links.

The decision resolver binds one exact Jira clause, catalogue scope, guide revision, consent and publication to each guide. Restoring an earlier confirmation also requires the catalogue's scope proof to match. Rejecting or failing to resolve one scope does not erase a separate authorized guide. Existing single-declaration and Legacy B1 paths retain their former contracts.

Under Node 22.23.5, a paired simulated positive found and attributed both guides with four reads and gave each an independent preview. With eight additional CQL hits both guides still fit in ten reads. The native representation case used six reads, including the two representation reads, and the tighter case reported partial coverage. Restricted and absent destinations yielded identical public output. A guide's publication and human attestation did not change the other guide's approved draft. Source withdrawal invalidated the stored confirmation. Independent technical review reproduced the bounded positive and the exclusion, withdrawn source and budget controls. All 346 tests, the synthetic, Lot A and Lot B benchmarks and the build passed. The next receipt is a live staging case with separate proven links and guide-specific decisions.

### Correction prompt uses the reviewed change impact

Forge suggestions now receive structured impact context alongside the freshly authorized Jira and Confluence excerpts. Project-mode reviews carry the investigation's source-grounded hypotheses in the existing actor- and revision-bound selection. The reviewer separates guide-specific hypotheses from unassigned Jira analysis, uses the reverified catalogue operation where applicable, and sends stated rollout, literal changes, candidate passages and recovery instructions to preserve. Oversized hypothesis metadata falls back to the original selection. Single-case reviews and staging intelligence decision capture use impact facts derived from the current sources when prior hypotheses are unavailable.

The model is asked to bring one affected instruction up to date within the demonstrated scope. The prompt uses common evidence requirements across change types. The existing replacement validators and the human approval and publication flow still apply.

An independent technical review checked guide scoping, fresh evidence and token bounds. The Node 22.23.5 test suite passed 348 tests, including scoped payload and oversized selection regressions. The synthetic, Lot A and Lot B benchmarks and the UI build passed locally. A live model comparison in staging remains pending.

### Linking a Jira change to a published passage before drafting

The correction request now pairs each candidate with a literal Jira excerpt, the Confluence section and block path, the reviewed page version and the basis for the match. A shared-word match is explicitly marked as a hypothesis. The matcher checks scope, considers active published instructions and leaves tied lexical passages unassigned. For a single literal target it also identifies neighbouring instructions in the same section to preserve. The existing suggestion prompt and decision validators were used for the comparison.

On the frozen 40-ticket local replay, 78 annotated correction views reached the model adapter on both revisions. The first candidate matched the reference text in 4/78 views on `528a23f` and 31/78 on this revision. All 31 also matched the reference section and path. Six other views returned a different first candidate and 41 returned none. The original 120 archived decisions were identical under replay. This measures the evidence available to the model before generation.

A separate four-case synthetic transfer check on printmaking, horticultural records and a restricted register found both target passages and left both ambiguous or excluded cases unassigned. The previous revision left all four unassigned. In the archived DSSTG-24 replay, the model input identified both the independent attachment duty and manual recovery. With a supplied replacement, the publication check rejected a missing duty and accepted the complete published version.

Independent review exercised scope conflicts, exclusions, duplicate technical values, examples and recovery text. Local Node 22.23.5 validation passed 351 tests, the synthetic, Lot A and Lot B benchmarks and the UI build. Live Forge generation on an independent corpus remains the qualification step for correction quality.

The per-case comparison exposed a regression when the nominal change and a recovery hypothesis shared the previous value. The recovery scope had also constrained the search for the nominal passage. Checking each hypothesis against its own role restored all four correct baseline passages. On the same 78 views the expected passage now ranks first **37 times**, with matching text, section and path. Six views still select another passage and 35 have no candidate. The four synthetic transfer checks and the archived publication control pass, as do 352 tests, the three benchmarks and the UI build. These figures use recorded model responses.

### Paired staging comparison for candidate passages

The existing DSSTG-22 capture now compares suggestions with and without the candidate passages. Each pair uses the same guide, freshly revalidated discovery proposal, review model, system prompt and validators. The control clears only the candidate-passage array. The panel varies the run order between views and exports both arms under the same source fingerprint. The local scorer measures passage selection, literal passages proposed by the model and accepted previews. Semantic adjudication still uses the private correction reference.

A local run through the resolver with recorded responses verified 84 paired model requests on the frozen 40-ticket corpus. In 49 pairs candidate passages were the only request difference. The remaining 35 pairs had identical model inputs. The two decision outcomes matched in every pair with the same recorded responses. This verifies the capture and scoring path. A new staging capture with the configured Forge model is pending.

The Forge 2.30.0 staging panel on DSSTG-22 showed the paired capture controls. The browser file picker failed to return a selected file. The staging panel now also accepts the original corpus as gzip and Base64 text. The client bounds decompression and reuses the existing byte digest gate. The resolver independently checks the same corpus fingerprint and staging access. Independent review and a local decoder check verified that the frozen source is restored byte for byte and that invalid or oversized input is rejected. The paired run remains pending deployment of this capture input.

Forge staging 2.31.0 accepted the pasted corpus and the DSSTG-22 panel reported completion for 40 of 40 tickets. The browser did not make the downloaded JSON available for analysis. The staging panel can now show the capture in a read-only field, using the same serialization as the download. The Chrome regression checks both exports against each other. The paired decision results still need a readable live capture.

### Production mode without staging variables

The review flow was previously available only in the Forge staging environment, while the Codegeist distribution link installs production. Outside a complete staging trial configuration, DriftSignal now resolves an installation-wide review: any Jira project the invoking user can read except the DSBENCH corpus, a sealing key generated once per installation in app storage with a create-only write, and `claude-sonnet-4-6` as the default discovery and suggestion model. Assisted discovery and catalogue links run in every environment unless the model is set to `off`. `DRIFTSIGNAL_REVIEW=off` disables the review. Sealed selections and tokens bind the installation-wide scope, so they cannot open a single-project review and the reverse. A complete staging trial keeps its fixed project or case, and an incomplete staging trial configuration fails closed. Every source read still runs as the invoking user, and approval, publication verification and the existing evidence gates are unchanged. The Rovo agent and its actions use the same configuration and no longer carry staging names.

New unit tests cover key creation, concurrent creation, corrupted keys, configuration precedence, model defaults and an installation-wide approve, isolate and verify loop. A browser-free test exercises the production resolvers with no DriftSignal variables. [CI run 47993801659](https://github.com/romain-ollivier/DriftSignal/actions/runs/47993801659) passed 359 tests, the synthetic benchmark, the UI build and five end-to-end tests, including the existing browser loops. No Forge deployment was performed. Next: deploy to production, install on a second site with an ordinary account, then lift the structural evidence limits that block ordinary runbooks.

### Production receipt on a second site

On 8 December 2026, Forge production `2.0.0` ran the review on a second Atlassian site.

- Node 22 validation passed 359 unit tests, the synthetic benchmark, the UI build and Forge lint. CI passed five end-to-end tests. Forge reported zero lint issues and a CLI update notice.
- Production had zero installations and zero environment variables before deployment. Sharing was enabled. Jira and Confluence both reported a successful installation.
- The synthetic change, published version 1 of the catalogue and guide, and the catalogue's native link were checked by reading them back on the second site.
- An ordinary Jira and Confluence account got the expected correction in the default DriftSignal panel. The production evidence gate required the catalogue link for this guide. The panel showed both instructions to preserve and omitted a partial-coverage notice.
- The private approval survived reload. After the ordinary account published the approved sentence in Confluence, DriftSignal matched the approved wording and displayed `Reviewed v1 · Published v2`. `Published update verified.` persisted after reload.
- The second site had one ordinary account. Cross-account isolation remains covered by the simulated test and awaits a live second-account check.
- The Forge developer console returned zero entries for the 30-minute production window covering the review and publication. The review and publication checks completed successfully.

### Wider evidence for ordinary tickets and runbooks

The review asked for evidence on most real content before calling the model: the whole guide had to fit in 12 blocks and 1,400 characters, the Jira description in 12 lines, any link or mention in Jira blocked the case, and without a catalogue both sources needed the same `Service:` line. The bounds are now 80 blocks and 10,000 characters for the guide and 40 lines and 4,000 characters for Jira, including the publication check. Only Jira blocks that point at a Confluence page are withheld and block the review; labels of other links stay quotable Jira text. When the ticket declares no service, exactly one Jira component may name it, and a guide without a `Service:` line is corroborated when its title names the service as whole words. Declared services still win, conflicting declarations still ask for evidence, and the specialized validators, approval and publication verification are unchanged.

### Second-site receipt: long guide, external link, component service

Forge production `2.1.0` deployed commit `8ea6443`. Node `22.23.5` passed 362 tests, the UI build and Forge lint. Forge reported zero lint issues, a CLI update notice and zero installation upgrade prompts. The synthetic benchmark and the simulated production isolation test also passed locally.

- **Long guide and external Jira link.** The new guide was published at v1 with 21 blocks. The second catalogue's native Confluence link and the Jira external hyperlink were checked on the live site. The default DriftSignal panel listed both catalogues and both guides for selection. Selecting the long guide displayed `More information needed` with `Which published evidence connects this guide to the service changed in Jira?` The panel showed neither a correction nor an external link citation. The guide remained at v1.
- **Jira component and guide title.** The fixture used a separate private company-managed Jira project so the ticket could have exactly one native component. The ordinary account got the guide automatically through component-to-title service corroboration. DriftSignal changed the normal endpoint and listed the original endpoint's isolated drill instruction under `Instructions to preserve`. `Update approved` and `Verify publication` survived reload. The approved sentence was published with all other blocks preserved. `Published update verified.` and `Reviewed v1 · Published v2` survived reload.
- **Isolation.** The Jira-only restricted account could open the original issue. Direct Confluence access went to the access request screen. The default DriftSignal panel displayed `Search coverage is partial` and `More information needed`. The guide title, guide text, catalogue route and reviewer approval or publication status were absent.
- **Diagnostics.** The Forge developer console returned zero entries in the 60-minute production window covering the receipt. No errors or diagnostic codes were available for the question on the long guide.

### Forge LLM cost guard

Forge LLM usage is billed to the developer and the panel calls the model on every opening: one discovery call, then one suggestion per guide without a saved draft. All model calls now go through a guard. Completed responses are cached for seven days per invoking user, keyed by a SHA-256 digest of the user and the exact request, so changed Jira text, guide versions, prompts or models make a new call and no user receives an answer built from another user's sources. Failures and timeouts are not cached; the model check is never cached. The automatic review on panel opening reads the cache, while the explicit "Suggest a correction with AI" action is a retry that asks the model again, counts against the cap and refreshes the cached answer. New calls are capped per installation and UTC day, 5 by default since the owner set that cap (`DRIFTSIGNAL_DAILY_MODEL_CALLS`, `0` stops new calls); the counter is an approximate guard and concurrent calls may overshoot it slightly. At the cap, discovery falls back to structured search, suggestions return `daily_limit` with a specific panel message, and cached answers, saved drafts and publication verification still work. Each call logs its purpose, cache use and token counts, never source text or identifiers. Unit tests cover caching, isolation by user, request and model, budget exhaustion, day rollover, failures and storage errors; the production end-to-end test checks that reopening the panel makes no new model call and that the limit is reported.

### Forge LLM cost guard receipt

The operator's Forge CLI confirmed that commit `171a7cf` was deployed to production as `2.3.0` and reported Runs on Atlassian eligibility. Local Node `22.23.5` validation passed 369 tests, the synthetic benchmark and the UI build. The commit's CI also passed the simulated AI review loop.

Both production model settings were `off` at preflight and the deployment left them in place. The live cache, retry and cap checks are deferred to final Codegeist acceptance. Token counts per call type are pending that run. The long-guide fixture's service identifier and its approval and publication outcome remain to be verified.
