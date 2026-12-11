# DriftSignal

**Keep operational runbooks in step with the changes your team ships.**

[![CI](https://github.com/romain-ollivier/DriftSignal/actions/workflows/ci.yml/badge.svg)](https://github.com/romain-ollivier/DriftSignal/actions/workflows/ci.yml)

DriftSignal is an Atlassian Forge app for Jira and Confluence. When a Jira issue declares an operational change, such as a retired endpoint, a new batch milestone, a restart prerequisite, a feature flag or a network cutover, DriftSignal finds the Confluence instructions that the change makes wrong. It cites the exact passages and proposes the smallest correction, then verifies the published page once someone has edited it.

It was built for [Codegeist 2026](https://codegeist2026.devpost.com/) in the *Apps for Software Teams* category.

## Contents

1. [How it works](#how-it-works)
2. [Dependencies](#dependencies)
3. [Getting started](#getting-started)
4. [Configuration](#configuration)
5. [Permissions and data](#permissions-and-data)
6. [Project structure](#project-structure)
7. [Testing](#testing)
8. [Limitations](#limitations)
9. [License](#license)

## How it works

DriftSignal runs in a Jira issue panel.

1. **Read the change.** The panel reads the issue as the current user. Structured lines (`Service:`, `Environment:`, `Deployment status:`, endpoints) are profiled directly. A Claude model reached through Forge LLM proposes search terms from the prose, and each term must quote the issue literally.
2. **Find the documentation.** DriftSignal runs a small number of Confluence CQL searches with the user's permissions. It reads a fixed budget of pages and can follow a service catalogue link to a guide that the search alone does not surface.
3. **Assess the impact.** For each guide, DriftSignal selects the passages that the change affects. It separates the nominal instruction from recovery, rollback, history, other environments and other scopes.
4. **Decide.** The panel proposes one of three outcomes:
   - **Correct:** the current instruction, the proposed wording and the instructions that must stay unchanged.
   - **Keep:** the published instruction already covers the change.
   - **Request evidence:** the sources leave the decision open, and DriftSignal names the missing proof.
5. **Approve and verify.** The reviewer accepts, amends or rejects the wording. An accepted draft stays private to that reviewer for 24 hours. After the guide is edited in Confluence, *Verify publication* reads the new version. It checks that the approved wording is present, the old instruction is gone and the preserved instructions are intact. The reviewer then confirms the result, and the page byline in Confluence shows **Verified** to its readers.

A model proposal is never trusted on its own. Forge rechecks the source identities, versions, access and literal quotes before anything is shown or saved. Specialised validators cover endpoint retirements, batch completion milestones, restart procedures, feature flags, scoped settings, network cutovers and downstream handoffs. A **DriftSignal Review** Rovo agent can draft the same correction from chat and send it back to the open panel for approval.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full design.

## Dependencies

### Platform

| Dependency | Version | Purpose |
| --- | --- | --- |
| [Atlassian Forge](https://developer.atlassian.com/platform/forge/) | Node.js 22 runtime | Hosting, Jira issue panel, Confluence byline item, Rovo agent and actions |
| [Forge LLM](https://developer.atlassian.com/platform/forge/runtime-reference/forge-llms-api/) | Claude (`claude-sonnet-4-6` by default) | Search hypotheses and correction proposals |
| [Forge CLI](https://developer.atlassian.com/platform/forge/getting-started/) | Latest | Deploy and install |
| [Node.js](https://nodejs.org/) | 22 or later | Local tests and builds, as in CI |

### Backend (`package.json`)

| Package | Version | Purpose |
| --- | --- | --- |
| [@forge/api](https://www.npmjs.com/package/@forge/api) | ^5.1.1 | Jira and Confluence REST calls as the invoking user |
| [@forge/resolver](https://www.npmjs.com/package/@forge/resolver) | ^1.6.0 | Custom UI resolver functions |
| [@forge/kvs](https://www.npmjs.com/package/@forge/kvs) | 2.1.0 | Drafts, confirmations, model cache and usage counters |
| [@forge/llm](https://www.npmjs.com/package/@forge/llm) | 1.1.0 | Model calls through Forge LLM |
| [@forge/realtime](https://www.npmjs.com/package/@forge/realtime) | 1.0.3 | Deliver a Rovo draft to the open Jira panel |
| [parse5](https://www.npmjs.com/package/parse5) | 7.3.0 | Parse Confluence storage format and published HTML |

### Custom UI (`static/app/package.json`)

| Package | Version | Purpose |
| --- | --- | --- |
| [@forge/bridge](https://www.npmjs.com/package/@forge/bridge) | 7.3.0 | Resolver calls, Rovo and realtime from the panel |
| [React](https://react.dev/) / [React DOM](https://www.npmjs.com/package/react-dom) | ^18.3.1 | Panel interface |
| [Vite](https://vite.dev/) | ^6.0.0 | Build |

### Development

| Package | Version | Purpose |
| --- | --- | --- |
| [playwright-core](https://www.npmjs.com/package/playwright-core) | 1.62.1 | Browser tests of the panel in Chrome |
| [Node.js test runner](https://nodejs.org/api/test.html) | Built in | Unit and end-to-end tests |

## Getting started

### Install from the distribution link

DriftSignal installs into the production environment without any configuration. Open the installation link and choose the Jira and Confluence site. Then open any Jira issue, add the **DriftSignal runbook check** panel and select **Check runbooks**.

### Build and deploy from source

```bash
npm ci
npm ci --prefix static/app
npm test
npm run build

forge register          # only when deploying under your own Forge app
forge deploy --environment development
forge install --environment development --site <your-site>.atlassian.net --product jira
```

Install the same environment on Confluence. The app reads Confluence pages from the Jira panel.

## Configuration

Every variable is optional. Set them with `forge variables set --environment <env> <NAME> <value>`.

| Variable | Default | Effect |
| --- | --- | --- |
| `DRIFTSIGNAL_REVIEW` | on | `off` turns the review flow off for the environment. |
| `DRIFTSIGNAL_DISCOVERY_MODEL` | `claude-sonnet-4-6` | Model for search hypotheses. `off` keeps the structured search only. |
| `DRIFTSIGNAL_REVIEW_MODEL` | `claude-sonnet-4-6` | Model for correction proposals. `off` disables AI suggestions. |
| `DRIFTSIGNAL_DAILY_MODEL_CALLS` | `5` | New model calls allowed per installation and UTC day. `0` stops new calls. |
| `DRIFTSIGNAL_IMPACT_DISCOVERY` | off | `true` lets the model plan impact-specific searches. |

**Cost control.** Forge LLM calls are billed to the app developer. DriftSignal answers a repeated request from the same user, with the same Jira text, guide version, prompt and model, from a seven-day cache. *Suggest a correction with AI* is an explicit retry. When the daily cap is reached, discovery falls back to structured search and suggestions report the limit. Saved drafts and publication verification keep working. Each call logs its purpose, cache use and token counts, never source text.

## Permissions and data

| Scope | Why |
| --- | --- |
| `read:jira-work` | Read the issue that the panel is open on |
| `search:confluence` | Find candidate guides |
| `read:page:confluence`, `read:content.metadata:confluence` | Read published guides, versions and catalogue links |
| `storage:app` | Keep drafts, confirmations and the per-installation sealing key |

Every Jira and Confluence read runs as the user who opened the panel, so a reviewer never sees a page they cannot open in Confluence. Drafts and decisions belong to that user and installation. DriftSignal does not write to Jira or Confluence. See [PRIVACY.md](PRIVACY.md) for retention and model use.

## Project structure

```text
src/
  index.js            Forge resolver: investigation entry point and review registration
  discovery/          Change profiling, query planning, CQL search, catalogue links, read priority
  investigation/      Ticket decisions, page authorization, public report, impact assessment
  evidence/           Published page parsing, passages and the specialised validators
  review/             Review engine, Forge bindings, sealing key, model proposals
  model-guard*.mjs    Cache and daily cap for Forge LLM calls
static/app/           React Custom UI for the Jira panel
test/                 Unit tests, fixtures, helpers and browser end-to-end tests
scripts/              Discovery evaluation on the synthetic corpus
manifest.yml          Forge modules, Rovo agent, actions and scopes
```

## Testing

```bash
npm test               # unit tests
npm run test:e2e:ai    # panel flows in Chrome (set DRIFTSIGNAL_BROWSER if Chrome is elsewhere)
npm run evaluate       # discovery evaluation on the synthetic corpus
```

CI runs all three suites on every push. [docs/TESTING.md](docs/TESTING.md) describes the coverage and the evaluation corpus.

## Limitations

- DriftSignal reads English documentation.
- Discovery works within fixed search, read and catalogue budgets. A guide outside them needs a direct link or a catalogue entry.
- A Jira deployment declaration states what the ticket reports. It does not prove that the change ran in production.
- Publishing the correction in Confluence remains a human step. DriftSignal verifies the result.

## License

Copyright © 2026 Romain Ollivier. All rights reserved. See [LICENSE](LICENSE).
