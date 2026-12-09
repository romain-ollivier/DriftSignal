# Changelog

## 1.0.0 - 2026-12

First public release, submitted to Codegeist 2026.

- **Jira panel review.** Profile the change, find the affected Confluence guides within fixed budgets, and decide to correct, keep or request evidence. Each decision is shown with exact citations and the instructions to preserve.
- **Assisted discovery.** Forge LLM proposes search terms, each anchored to a literal line of the issue. Service catalogue links lead to guides that the search does not surface.
- **Specialised validators.** Endpoint retirements, batch completion milestones, restart procedures, feature flags, scoped settings, network cutovers and downstream handoffs.
- **Consent and verification.** Drafts stay private to the reviewer for 24 hours. A newer published version is verified before a human confirms it.
- **Rovo agent.** *DriftSignal Review* drafts a correction from chat and sends it to the open panel.
- **Production readiness.** Installs from the distribution link without configuration. Each site generates its own sealing key, and every read uses the reviewer's permissions.
- **Cost control.** Model responses are cached per user for 7 days, and each site is capped at 5 new calls a day by default.
