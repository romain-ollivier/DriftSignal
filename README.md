# DriftSignal

**Keep operational documentation aligned with technical changes.**

DriftSignal is an Atlassian Forge application that helps production engineers investigate differences between Jira technical changes and Confluence operational runbooks.

## Project status

The working candidate includes bounded discovery, a source evidence panel, private human review and a staging Rovo flow for proposed corrections and publication checks. See [PROJECT_STATE.md](PROJECT_STATE.md) for the current reference, validated results and pending tenant checks.

For local Codex, start with [AGENTS.md](AGENTS.md) and the [handoff](docs/local-codex-handoff.md).

## Architecture

- Atlassian Forge with Node.js 22 runtime
- React and Vite Custom UI in Jira
- Forge resolver with Jira and Confluence REST APIs
- Discovery and catalogue links in `src/discovery/`
- Evidence, private review and staging Rovo in `src/evidence/`, `src/investigation/` and `src/rovo/`
- Automated tests: Node.js test runner

## Current capabilities

1. Profile Jira changes and find Confluence candidates within search and read budgets.
2. Show authorized source links, versioned excerpts and uncertainty in the Jira panel.
3. Record a private human review.
4. In the configured staging flow, review a Rovo proposal, save it with explicit consent and check the published correction.

## Local development

Use Node.js 22 for project validation, as in CI.

```powershell
npm.cmd ci
npm.cmd ci --prefix static/app
npm.cmd test
npm.cmd run benchmark:synthetic
npm.cmd run build
npm.cmd run demo
```

## Forge deployment

Use the existing Forge registration. See the [staging verification guide](docs/lot-a-rovo-staging.md) for the authorized deployment and receipt process.

### Production installations

An installation from the distribution link runs in the production environment and needs no DriftSignal variables:

- The Jira review, assisted discovery, catalogue links, private drafts and publication verification are available on every Jira project the reviewer can read. Every Jira and Confluence read runs as the invoking user.
- Each installation generates its own sealing key on first use and keeps it in app storage.
- Discovery and suggestions use `claude-sonnet-4-6` through Forge LLMs. Override with `DRIFTSIGNAL_DISCOVERY_MODEL` and `DRIFTSIGNAL_TRIAL_MODEL`, or set either to `off`.
- `DRIFTSIGNAL_REVIEW=off` turns the review flow off for an environment.
- Forge LLM calls are billed to the app developer, so each call is guarded. A repeated request from the same user, with the same Jira text, guide version, prompt and model, is answered from a seven-day cache in app storage when the panel opens; "Suggest a correction with AI" is an explicit retry that asks the model again. New calls are capped per installation and UTC day: 200 by default, set with `DRIFTSIGNAL_DAILY_MODEL_CALLS` (`0` stops new calls). At the cap, discovery falls back to the structured search, suggestions report the limit, and saved drafts and publication verification keep working. Each call logs its purpose, cache use and token counts, never source text.

A complete staging trial configuration (`DRIFTSIGNAL_TRIAL_SECRET` with `DRIFTSIGNAL_TRIAL_PROJECT`, or an explicit issue and page) keeps its fixed scope in staging. An incomplete staging trial configuration disables the review instead of widening it.

## Initial M1 demonstration

- Jira: CLSD-6
- Confluence page: 4194305
- Service: payment-gateway
- Jira endpoint: /api/v2/payments
- Runbook endpoint: /api/v1/payments
- Result: SOURCE_CONFLICT
- Evidence link verified in Jira.

## Known limitations

- Discovery operates within bounded search, read and catalogue budgets.
- Source excerpts and differences require a separate assessment of applicability and drift.
- The two-account Forge and Rovo staging receipt is pending.
- The production configuration has not yet been installed on a second site.

## Roadmap

The [handoff](docs/local-codex-handoff.md#product-and-release-gates) tracks evaluation and release gates. The [Discovery Engine amendment](docs/discovery-engine-spec-v1.0-amendment-a01.md) describes the next ranking work.

## Safety

Jira changes are treated as declarations, not verified production facts. Findings require evidence and may require human review.
