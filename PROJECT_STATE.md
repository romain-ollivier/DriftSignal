# DriftSignal project state

Snapshot on 2026-11-26. Continue from `feature/lot-b-sync-4ea3c8d`. The current A01 calibration extends the published baseline `15f5b01`. The direct-link implementation was previously reviewed at `e56726b7664040b8c0a385fa5d7909b6c7cfe758`, which extends `4ea3c8d`. The remote `main` reference at handoff is `9e3e383`. Check Git before each task.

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

## Work to resume

1. Verify Atlassian access from local Codex and the actual Forge installation before scheduling the staging receipt. The imported A-CAL-1 corpus contains 12 tickets and 40 pages. The earlier read and local replay used account A. Confirm A/B rights, Rovo consent, and the versioned publication loop on staging.
2. Keep A01 in calibration. Before a panel change, validate at the same budgets on independently selected cases with at least four credible candidates per tie-breaking scenario. Require first place for Dispatch and the requested batch check in all three orders, preservation of published exceptions, zero historical passages treated as active on annotated traps, and no loss of a read target passage from the top three on the new cases. Include phrasing and services outside the authored fixtures. Review pagination, sequencing, latency and error telemetry in their own changes.
3. Complete the Lot B gates and reserved campaign, then validate the ability to generalize. DSSTG-12 still needs a positively qualified Europe replay correction. See [the handoff](docs/local-codex-handoff.md#product-and-release-gates), [A01](docs/discovery-engine-spec-v1.0-amendment-a01.md) and [Lot B](docs/lot-b-assisted-discovery.md).
