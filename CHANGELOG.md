# Changelog

## December 2026 · Application 1.0.0

Codegeist 2026 project. The npm package version and the version issued by Forge use separate numbering.

- **Jira panel review.** Profile the change, find the affected Confluence guides within fixed budgets, and decide to correct, keep or request evidence. Each decision is shown with exact citations and the instructions to preserve.
- **Assisted discovery.** Forge LLM proposes search terms, each anchored to a literal line of the issue. Service catalogue links lead to guides that the search does not surface.
- **Specialised validators.** Endpoint retirements, batch completion milestones, restart procedures, feature flags, scoped settings, network cutovers and downstream handoffs.
- **Consent and verification.** Drafts stay private to the reviewer for 24 hours. A newer published version is verified before a human confirms it.
- **Rovo agent.** *DriftSignal Review* drafts a correction from chat and sends it to the open panel.
- **Distribution.** The Forge installation link connects Jira and Confluence on one site. Each site generates its own sealing key, and every read uses the reviewer's permissions.
- **Cost control.** Model responses are cached per user for 7 days, and the default budget is five new calls per installation per UTC day.
- **Catalogue discovery.** Prioritize linked guides within the read budget. Follow verified native links across Confluence spaces.
- **Jira formatting.** Read changes written as separate paragraphs or as lines separated by hard breaks.
- **Evaluation.** [Try a review](docs/JUDGES.md) on a clean site or replay [14 Tarnley scenarios](data/tarnley/) locally.
