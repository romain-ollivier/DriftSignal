# Architecture

The [manifest](../manifest.yml) registers four Forge functions on Node.js 22. [src/index.js](../src/index.js) exports all four entry points. React Custom UI renders both the Jira issue panel and the Confluence verification window.

| Surface | Handler | Responsibility |
| --- | --- | --- |
| `jira:issuePanel` and `confluence:contentBylineItem` | `index.handler` | Dispatch panel actions and read the verification window |
| Dynamic Confluence byline | `index.bylineDetails` | Resolve a reader-specific title and tooltip |
| `rovo:agent` evidence action | `index.reviewEvidence` | Return source excerpts or a question for the active review |
| `rovo:agent` draft action | `index.reviewDraft` | Check and return a proposal to the panel via Forge Realtime |

```mermaid
flowchart TD
  Panel["Jira issue panel"] -->|Check runbooks| Search["Discovery and catalogue links"]
  Search -->|Readable sources| Review["Review engine"]
  Search -->|Search terms| Model["Forge LLM and usage guard"]
  Model -->|Proposed edit| Review
  Rovo["Rovo agent"] <-->|Evidence and draft| Review
  Review -->|Checked proposal| Panel
  Panel -->|Human approval| Store[("Forge KVS")]
  Editor["Confluence editor"] -->|Human publishes| Page["Published page"]
  Page -->|Fresh read| Review
  Review -->|Confirmed version| Store
  Store -->|Verification record| Byline["Confluence byline"]
```

All product reads use `api.asUser()`. Jira and Confluence hold the source of truth. A private approval in Forge storage does not change either product.

## 1. Investigation

`startInvestigation` (`src/index.js`) produces the report the panel shows.

1. **Profile.** `discovery/change-profiler.mjs` extracts the service, environment, deployment status, endpoints, hosts and times. Each signal keeps its literal source quote.
2. **Ticket decision.** `investigation/ticket-decision.mjs` handles issues that need no search. A ticket can declare `Documentation impact: none` or a display-only change. If deployment is planned or contradictory, the panel asks for confirmation.
3. **Plan.** `discovery/query-planner.mjs` turns the signals into at most four CQL queries.
4. **Narrative.** `discovery/narrative-profile.mjs` asks the model for declarations and search aliases. It accepts a term only when the term is anchored to a complete issue line. An unavailable or invalid model response leaves the structured plan unchanged.
5. **Retrieve.** `discovery/retrieval-b1.mjs` runs the searches and reads up to ten pages, with at most two direct links in assisted mode or five in structured mode. In assisted mode, `discovery/catalogue-link.mjs` follows a link from a service catalogue to the guide that it names. The catalogue must identify the same service and name the guide under downstream consumers, and the link must resolve on the same site. A competing or unreadable catalogue marks the relation ambiguous or incomplete instead of guessing.
6. **Check access.** The gateway checks page identity, current status and origin (`investigation/authorize-investigation-page.mjs`). `investigation/public-investigation.mjs` then builds the report. Internal search diagnostics, unread pages and the identities of pages the user cannot read never reach the panel.
7. **Passages.** `evidence/investigation-passages.mjs` extracts the passages each guide cites. Each passage has a nominal, control, recovery, rollback or historical role. It also flags passages that belong to another environment.

Errors return one generic message so that a failure cannot reveal an unread page.

## 2. Review engine

`review/engine.mjs` (`createReview`) makes the decision for a guide. `review/forge.mjs` binds it to Forge resolvers, KVS and realtime.

### Selections and tokens

Each reviewable document in the report carries a sealed `reviewSelection`. This AES-256-GCM token is bound to the installation, the actor, the issue, the page and their versions. Subsequent panel calls present it. The engine decrypts it and checks that the actor, the installation and the source versions still match.

The installation key is generated on first use and stored once in KVS (`review/installation-key.mjs`). Selections and confirmation tokens expire after ten minutes. Saved drafts expire after 24 hours.

### Decision flow

| Step | Resolver | Result |
| --- | --- | --- |
| Check alignment | `checkReviewAlignment` | **Up to date** when the published instruction already satisfies the change. |
| Suggest | `suggestReviewDraft` | Model proposal, validated, then shown as **Needs update** or **Needs evidence**. |
| Amend, save, reject | `amendReviewDraft`, `saveReviewDraft`, `rejectReviewDraft` | Explicit consent on the exact wording. Each decision is recorded once with a create-only write. |
| Verify | `recheckReviewPublication`, `confirmReviewPublication` | Read the newer published version, check it, then record the human confirmation. |

The card first looks for a verified publication, then checks alignment, then looks for an approved draft. Only an unresolved card requests a suggestion. The engine rereads sources as the user. A source that changed or became unreadable produces `ReviewSourceUnavailable`, and the panel asks for a new review.

### Evidence gates

A model can propose wording. For a subset of cases, an unambiguous Jira instruction can also supply a replacement when the response is unsuitable. Both paths use the same checks.

- The Jira quote and the current instruction are literal excerpts of the current sources.
- The replacement changes exactly one nominal instruction.
- The guide must be current. Archived material, staging, rollback and simulation instructions cannot establish the normal production path.
- A validator in [src/evidence](../src/evidence/) must support the change. Scoped settings and network cutovers share a validator.

| Family | Validator | What it checks |
| --- | --- | --- |
| Endpoint | `publication-review.mjs` | Jira retires the old route for normal traffic. The method and parameters stay the same. Isolated rollback instructions keep the old route. Regional retirements ask about scope. |
| Batch | `batch-completion.mjs` | A time-based check moves to the named completion milestone for the same batch and business date. A start time alone is not proof. |
| Procedure | `procedure-replacement.mjs`, `initial-alignment.mjs` | Preconditions and their order, such as stopping intake and waiting for an empty queue before a restart. |
| Feature flag | `flag-replacement.mjs` | The flag and group match, and other audiences keep their setting. |
| Scoped setting | `scoped-setting.mjs` | A cache profile or network gateway change applies to the named region or site only. |
| Downstream handoff | `operational-impact.mjs` | A catalogue-backed handoff changes for its scope, and attachment and recovery steps are preserved. |

`investigation/review-impact.mjs` lists the passages that must be preserved. If no validator qualifies the change, the reviewer receives a question that names the missing evidence instead of a draft.

### Publication verification

After the guide is edited, the engine reads the newer published version. It checks three things:

- The approved wording appears once in an active nominal section.
- The previous instruction no longer appears there, including in tables.
- Every preserved instruction is still present in its section.

Only then does the panel offer *Confirm published update*. The confirmation is stored against the verified page version. A separate index locates the decision when the reviewer reopens Jira. Updating the shared byline is best effort. A later edit leaves the older version visible as historical evidence.

## 3. Rovo agent

The **DriftSignal Review** agent works on the review open in the panel.

1. The panel calls `startReview` and receives a short-lived reference. Draft mode also returns a realtime channel and subscription token.
2. The panel opens Rovo with that reference.
3. The `review-evidence` action returns the authorized excerpts, or a question when the evidence gates already require one.
4. The `review-draft` action takes the agent's literal quotes and proposed wording, then runs the same gates.
5. The engine publishes the draft on the channel. The panel shows it for explicit approval.

The agent never writes to Jira or Confluence.

## 4. Model guard

`model-guard.mjs` and `model-guard-forge.mjs` wrap every Forge LLM call.

- **Cache.** The key is a SHA-256 of the user and the full request. A matching cache entry can serve the same request for up to seven days. A changed request causes a miss.
- **Daily cap.** Each installation has a UTC-day budget of five new calls by default, configured with `DRIFTSIGNAL_DAILY_MODEL_CALLS`.
- **Retry.** An explicit retry from the panel bypasses the cache but still counts against the cap.
- **Logging.** The `DriftSignal model usage` log line records the purpose, cache use and token counts only.

## 5. Storage

| Key prefix | Content | Lifetime |
| --- | --- | --- |
| `driftsignal:review-seal:v1` | Installation sealing key | Installation |
| `review:v1:` | Saved draft for one actor and source version | 24 hours |
| `review:v1:` rejection entries | Proposal ID, rejection status and time | No automatic expiry |
| `review:alignment:v1:` | Keep confirmation | Kept |
| `review:resolution:v1:`, `review:publication-index:v1:` | Verified publication records | Kept |
| `review:page:v1:<pageId>` | Latest verified version of a page, its Jira issue and date, shown in the Confluence byline | Kept, replaced by newer versions |
| `driftsignal:model-cache:v1:` | Cached model response per user and request | 7 days |
| `driftsignal:model-calls:` | Daily usage accounting | 2 days |

Private review keys derive from the installation, actor and source. The shared page record is different. Any reader of the page sees that it was verified, and sees the Jira issue key only if they can open that issue.

## 6. Custom UI

`static/app/src` is a React app built with Vite. It uses Atlassian design tokens, so it follows the Jira theme, light or dark, and the panel resizes to its content.

- `RunbookReview.jsx` starts the check on request, then shows the summary of runbook statuses and one card per runbook.
- `RunbookCard.jsx` runs the review of one runbook. It shows the loop progress (Detected, Proposed, Approved, Published, Verified), the word-level diff, the protected instructions, the evidence and the one action that comes next.
- `rovo-draft.js` opens the DriftSignal Review agent and receives its draft through the realtime channel.
- `word-diff.mjs` marks the words that change between the current and the proposed instruction.

## Configuration

The installation link connects the existing production deployment. Judges do not need to change environment variables. Maintainers can inspect the exact dependencies in the [backend](../package.json) and [UI](../static/app/package.json) manifests and their lockfiles. The source defaults below can differ from values in a deployed environment.

| Forge variable | Default | Effect |
| --- | --- | --- |
| `DRIFTSIGNAL_REVIEW` | enabled | `off` disables the review flow. |
| `DRIFTSIGNAL_DISCOVERY_MODEL` | `claude-sonnet-4-6` | `off` keeps structured discovery and disables assisted catalogue inspection. |
| `DRIFTSIGNAL_REVIEW_MODEL` | `claude-sonnet-4-6` | `off` removes model-enabled cards from the panel's eligible list. |
| `DRIFTSIGNAL_DAILY_MODEL_CALLS` | `5` | Whole number shared across users and purposes. `0` blocks new calls but permits cache hits. |
| `DRIFTSIGNAL_IMPACT_DISCOVERY` | disabled | `true` enables impact-specific assisted planning and raises the requested CQL result limit from 20 to 50. |

The budget covers Forge LLM requests for discovery and suggestions. Rovo chat is separate. Model access and billing depend on the deployed environment. A budget denial can leave a guide unchecked. The result should never be interpreted as a complete inventory.

### Scopes and release checks

| Scope | Use |
| --- | --- |
| `read:jira-work` | Read issue fields and confirm a reader can open the linked issue |
| `search:confluence` | Search for guides and catalogues |
| `read:page:confluence` and `read:content.metadata:confluence` | Read pages, published versions and catalogue representations |
| `storage:app` | Maintain app records, installation key, cache and usage data |

Build the UI before running `forge lint` with an authenticated maintainer account. Use the existing app registration and an authorized development site for live tests. Connect both products on that site. Recheck permissions with an ordinary reviewer and a Confluence-only reader, then run the [quick test](JUDGES.md). The [test guide](TESTING.md) separates local checks from live evaluation.

[Forge distribution](https://developer.atlassian.com/platform/forge/distribute-your-apps/) · [Data handling](../PRIVACY.md) · [Back to DriftSignal](../README.md)
