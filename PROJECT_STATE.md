# DriftSignal project state

Snapshot on 2026-11-26. Continue from `feature/lot-b-sync-4ea3c8d`. The Windows worktree is based on `4fd96d4`. The direct-link implementation was previously reviewed at `e56726b7664040b8c0a385fa5d7909b6c7cfe758`, which extends `4ea3c8d`. The remote `main` reference at handoff is `9e3e383`. Check Git before each task.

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

Run `npm run benchmark:calibration -- --compare-ranking` under Node 22.23.5. For each profile, ticket and search order, the three rankings share one B1 snapshot of usable reads, capped at four CQL searches and ten page reads. The variants use merge order, the leading passage's evidence type, and the evidence order with priority for a control that matches the operator's requested action and result. The last variant is exercised on the `batch-start` request “Which procedure should I follow to check the export files?” It uses the versioned passage and explicit service identity, with checks for conflicting environment and recovery context. The scorer applies the frozen target labels after ranking. Six candidate labels for the two focused cases are stored separately for evaluation. [Candidate annotations](test/fixtures/lot-a-ranking-annotations.json)

| Procedure | Merge order | By evidence type | With request priority | Searches / reads |
| --- | --- | --- | --- | --- |
| `batch-start` archive exports | 1 / 3 / 2 | 2 / 2 / 2 | **1 / 1 / 1** | 1 / 3 |
| `endpoint-retired` Dispatch | 1 / 2 / 2 | 1 / 2 / 2 | 1 / 2 / 2 | 3 / 3 |

Ranks are identical for profiles A and B and listed in fixture, reversed and rotated order. Across all cases, retrieval still finds 10/12 targets for A and 9/11 for B. All read targets are in the top three. For merge order and evidence-type ranking respectively, top 1 is 10/10 and 9/10 for A and 9/9 and 8/9 for B in fixture order. In each of the two alternative orders, it is 2/10 and 4/10 for A and 1/9 and 3/9 for B. Dispatch's historical contract takes first place ahead of the active procedure in those two orders.

- Batch start is aligned. Jira says “The batch now starts at 04:00 UTC” and the start calendar shows the same time. The guide at simulated version 1 says “Verify the export files at 02:45 UTC” under **Operator check**. Jira says “The completion signal and expected duration are still being confirmed.” The local Rovo test opens a question about availability for the same batch run or business date and the manual recovery instruction. It rejects 04:00 and 04:30 UTC replacements and creates no draft. [Jira fixture](fixtures/lot-a/corpus.json#L72) · [Confluence fixtures](fixtures/lot-a/corpus.json#L222) · [Rovo test](test/rovo-trial.test.mjs#L338)
- Dispatch still cites `/dispatch/v1/labels` in **Normal operations**. Jira retires that route for normal production and declares `/dispatch/v2/labels` as the new endpoint. The isolated reversal drill retains the old route. [Jira fixture](fixtures/lot-a/corpus.json#L8) · [Confluence fixture](fixtures/lot-a/corpus.json#L147)

Local Node 22.23.5 validation passed 216 tests, the Custom UI build, the synthetic benchmark, Lot A with and without ranking comparison, and Lot B. The focused regressions also cover a different requested result, a named readiness condition in Confluence, and distractors for other services, staging and recovery. Context Mode selected 436 of the 48,319 captured test output characters. These results use synthetic sources and simulated permissions. CI and the staging receipt for this change are pending.

## Work to resume

1. Verify Atlassian access from local Codex and the actual Forge installation before scheduling the staging receipt. The imported A-CAL-1 corpus contains 12 tickets and 40 pages. The earlier read and local replay used account A. Confirm A/B rights, Rovo consent, and the versioned publication loop on staging.
2. Review the candidate annotations independently and broaden the A01 comparison at the same read budget across change families. Resolve the observed tie between the active and historical Dispatch passages before considering a change to the application display. Review pagination, sequencing, latency and error telemetry in their own changes.
3. Complete the Lot B gates and reserved campaign, then validate the ability to generalize. DSSTG-12 still needs a positively qualified Europe replay correction. See [the handoff](docs/local-codex-handoff.md#product-and-release-gates), [A01](docs/discovery-engine-spec-v1.0-amendment-a01.md) and [Lot B](docs/lot-b-assisted-discovery.md).
