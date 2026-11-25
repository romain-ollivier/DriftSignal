# DriftSignal project state

Snapshot on 2026-11-25. Continue from `feature/lot-b-sync-4ea3c8d`. The latest implementation was reviewed locally at `e56726b7664040b8c0a385fa5d7909b6c7cfe758`, which extends `4ea3c8d`. The remote `main` reference at handoff is `9e3e383`. Check Git before each task.

## Implemented and verified

- B1 bounded discovery, source-backed investigation, private review, narrative discovery, structured passages and one catalogue hop. Staging Rovo covers proof, consented drafts and publication verification for supported route, batch and restart cases. Feature flags and tenant validation determine availability.
- `e56726b` fixes standard discovery for standalone Confluence links and Jira Smart Links. Matching site metadata can allow a permission-checked read without CQL. Unresolved links and planner omissions mark coverage incomplete. Conflicting site metadata blocks page reads. Independent review and simulated resolver checks passed.
- Node 22.23.5 verification at `e56726b` passed 214 tests and the Custom UI build. Synthetic B0/B1 and Lot B outputs matched `4ea3c8d`. Lot A found 10/12 readable targets for A and 9/11 for B. The earlier Windows checkout and [CI run](https://github.com/romain-ollivier/DriftSignal/actions/runs/45587008500) verified 208 tests at `4ea3c8d`.
- npm reported seven moderate advisories on the earlier Windows install. Assess applicability in a scoped dependency review.

## Local workstation and Atlassian

- Windows uses Codex 0.172.0, Node 24.22.3 and Context Mode 2.2.3 with four trusted hooks. The launcher `Start-DriftSignal-Codex.cmd` lives above the checkout. Use Node 22.23.5 for project validation. See [local Codex handoff](docs/local-codex-handoff.md).
- The single CTX-01 comparison measured 36.21% fewer uncached input tokens, 11.45% fewer total tokens and 14.87% less elapsed time. The two runs used different Node runtimes and may differ in cache effects. Quality comparison was preliminary and credit savings were not isolated. Continue the provisional trial on real development tasks.
- Work has verified test-site Jira and Confluence reads. The Windows Atlassian OAuth session and Forge CLI identity need their own [checks](docs/local-codex-handoff.md#atlassian-readiness).

## Work to resume

1. Verify Atlassian access from local Codex and the actual Forge installation before scheduling the staging receipt. The imported A-CAL-1 corpus contains 12 tickets and 40 pages. The earlier read and local replay used account A. Confirm A/B rights, Rovo consent, and the versioned publication loop on staging.
2. Add the A01 post-read document relevance ranking behind a controlled comparison. The current display follows hit merge order, while reads follow a diversified selection. Compare the same authorized reads at a fixed budget, preserve evidence-only judgments and measure the ranking gain separately from retrieval. Review pagination, sequencing, latency and error telemetry in their own changes.
3. Complete the Lot B gates and reserved campaign, then validate the ability to generalize. DSSTG-12 still needs a positively qualified Europe replay correction. See [the handoff](docs/local-codex-handoff.md#product-and-release-gates), [A01](docs/discovery-engine-spec-v1.0-amendment-a01.md) and [Lot B](docs/lot-b-assisted-discovery.md).
