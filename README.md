# DriftSignal

**Which runbooks need updating after a Jira change?**

[![CI](https://github.com/romain-ollivier/DriftSignal/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/romain-ollivier/DriftSignal/actions/workflows/ci.yml)
[Try it on a test site](docs/JUDGES.md) · [Two-guide example](docs/JUDGES.md#one-change-two-teams) · [Architecture](docs/ARCHITECTURE.md) · [Test evidence](docs/TESTING.md) · [Privacy](PRIVACY.md)

A warehouse release changes where two teams record deliveries. The Jira ticket says **Ash** for returns in Lille and **Slate** for pallets in Nantes. The Confluence guides still say **Birch** and **Flint**. Neither guide is linked from the ticket.

DriftSignal follows the service catalogue to both guides, shows the exact sentence each team needs to change and checks what was actually published. Lille can finish its review while Nantes still has work to do.

Built on Atlassian Forge for [Codegeist 2026](https://codegeist2026.devpost.com/) · **Apps for Software Teams**

## See a review

One route can be wrong in normal operations and essential during rollback. In this shipping example, the reviewer moves normal traffic to v2 and keeps v1 for a reversal drill.

| 1 · Review the proposed edit | 2 · Check the published page |
| --- | --- |
| ![Jira review with a v1 to v2 edit and the protected v1 drill](docs/images/review.png) | ![Three publication checks passed before the reviewer can confirm](docs/images/verification.png) |

*Actual Custom UI captured in Chromium with synthetic data and scripted model replies. The [quick test](docs/JUDGES.md) uses the same pattern for a payment route.*

1. **Start in Jira.** Open **DriftSignal runbook check** and select **Check runbooks**. A planned change prompts a deployment question before a search starts.
2. **Follow the evidence.** The app searches Confluence with your permissions. It can follow a native link from a service catalogue into another space. Expand **Why** to trace the proposed edit back to its sources.
3. **Make a decision.** Review the word-level change and **Protected** instructions. Approve, edit or reject. **Up to date** means the guide already covers the change. **Needs evidence** identifies a missing fact.
4. **Publish in Confluence.** Approval stores a private draft for 24 hours. You make the edit. DriftSignal has no Jira or Confluence write scopes.
5. **Verify the result.** On a newer version, **Verify publication** checks the approved wording, removal of the obsolete instruction and preservation of protected steps. Select **Confirm published update** to record it. The Confluence byline identifies the checked version, even after another edit. Readers need Jira access to see the issue key.

## Try it

**Judges and site administrators** · Open the Forge installation link supplied with the submission. Choose **Jira and Confluence on the same Cloud site**. Follow the [copy-ready walkthrough](docs/JUDGES.md) with one page and one issue. No dataset, API token, CLI or Rovo chat is needed for this path.

**Developers** · Use Node.js 22, as in [CI](.github/workflows/ci.yml). These commands stay local and use synthetic product data.

```bash
npm ci
npm ci --prefix static/app
npm test
npm run build
npm run test:tarnley
npm run test:e2e:ai
npm run evaluate
```

The browser tests require Chrome or Chromium. Set `DRIFTSIGNAL_BROWSER` to the executable if needed. See [testing](docs/TESTING.md) for what each suite establishes and [configuration](docs/ARCHITECTURE.md#configuration) for Forge environment controls.

## Where the app draws the line

| Situation | What to expect |
| --- | --- |
| A model proposes an edit | The server checks source access, versions, literal quotes and a rule for that type of change. A reviewer decides. |
| A Rovo-enabled site | **Draft with Rovo** asks **DriftSignal Review** for a proposal. It returns to the Jira panel for the same checks. The agent cannot approve or publish. |
| A batch starts at 18:00 | A start time alone cannot establish when downstream results are ready. The reviewer gets a question. |
| The guide is missing | Check permissions, indexing and the coverage notice. Search is bounded to four CQL calls and a ten-page read budget. A blank result cannot establish that every guide is current. |
| Jira reports deployment | The app checks documentation against the ticket. It has no connection to your deployment pipeline. |

The supported English patterns cover API retirements, batch completion, ordered restarts, feature flags, scoped settings, network cutovers and downstream handoffs. Other wording, unsupported markup or incomplete evidence can require manual review.

## Explore the implementation

| Start here | What you will find |
| --- | --- |
| [Manifest](manifest.yml) · [Forge handlers](src/index.js) | Jira panel, Confluence byline, Rovo agent, two actions, model access and five scopes |
| [Discovery](src/discovery/) · [Investigation](src/investigation/) | Issue profiling, CQL, catalogue links, coverage and the report shown to the user |
| [Evidence](src/evidence/) · [Review](src/review/) | Published-page parser, change rules, private approvals and version checks |
| [Custom UI](static/app/src/) | React, Forge Bridge, theme support and the review flow |
| [Tarnley Freight](data/tarnley/) · [Tests](test/) | 40 fictional issues, 66 pages and 14 scenarios, including restricted finance data |

[Backend dependencies](package.json) · [UI dependencies](static/app/package.json) · [Changelog](CHANGELOG.md) · [License](LICENSE)

Copyright © 2026 Romain Ollivier. All rights reserved.
