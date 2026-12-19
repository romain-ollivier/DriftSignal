# Architecture

DriftSignal is a single Forge app with three entry points:

- a Jira issue panel (React Custom UI);
- a Confluence byline item that shows readers whether the page was verified;
- a Rovo agent with two actions.

All backend code runs in one Node.js 22 Forge function. Each Jira or Confluence read uses `api.asUser()`, so the app never sees more than the person using it.

```mermaid
flowchart LR
  Panel[Jira panel<br/>static/app] -->|startInvestigation| Discovery
  Discovery[Discovery<br/>src/discovery] --> Investigation[Investigation<br/>src/investigation]
  Investigation --> Evidence[Evidence and validators<br/>src/evidence]
  Panel -->|review resolvers| Review[Review engine<br/>src/review]
  Review --> Evidence
  Rovo[Rovo agent] -->|evidence and draft actions| Review
  Review -->|realtime event| Panel
  Discovery -. Forge LLM .-> Guard[Model guard]
  Review -. Forge LLM .-> Guard
  Review --> KVS[(Forge KVS)]
  Guard --> KVS
```

## 1. Investigation

`startInvestigation` (`src/index.js`) produces the report the panel shows.

1. **Ticket decision.** `investigation/ticket-decision.mjs` handles issues that need no search. A ticket can declare `Documentation impact: none` or a display-only change. If the deployment is planned or contradictory, it asks the reviewer to confirm.
2. **Profile.** `discovery/change-profiler.mjs` extracts signals from the issue: service, environment, deployment status, old and new endpoints, hosts and clock times. Each signal keeps its literal source quote.
3. **Plan.** `discovery/query-planner.mjs` turns the signals into at most four CQL queries.
4. **Narrative.** `discovery/narrative-profile.mjs` asks the model for declarations and search aliases. It accepts a term only when the term is anchored to a complete issue line. An unavailable or invalid model response leaves the structured plan unchanged.
5. **Retrieve.** `discovery/retrieval-b1.mjs` runs the searches and reads up to ten pages, with two to five direct links. In assisted mode, `discovery/catalogue-link.mjs` follows a link from a service catalogue to the guide that it names. The catalogue must name the same service in a downstream section, and the link must resolve on the same site. A competing or unreadable catalogue marks the relation ambiguous or incomplete instead of guessing.
6. **Authorize and project.** Every page read is checked for current status, site origin and version (`investigation/authorize-investigation-page.mjs`). `investigation/public-investigation.mjs` then builds the report. Internal search diagnostics, unread pages and the identities of pages the user cannot read never reach the panel.
7. **Passages.** `evidence/investigation-passages.mjs` extracts the passages each guide cites. It assigns each a role: nominal, control, recovery, rollback or historical. It also flags passages that belong to another environment.

Errors return one generic message so that a failure cannot reveal an unread page.

## 2. Review engine

`review/engine.mjs` (`createReview`) makes the decision for a guide. `review/forge.mjs` binds it to Forge resolvers, KVS and realtime.

### Selections and tokens

Each document in the report carries a sealed `reviewSelection`. This AES-256-GCM token is bound to the installation, the actor, the issue, the page and their versions. Every later call presents it. The engine decrypts it and checks that the actor, the installation and the source versions still match.

The installation key is generated on first use and stored once in KVS (`review/installation-key.mjs`). Confirmation tokens expire after ten minutes. Saved drafts expire after 24 hours.

### Decision flow

| Step | Resolver | Result |
| --- | --- | --- |
| Check alignment | `checkReviewAlignment` | **Keep** when the published instruction already satisfies the change. |
| Suggest | `suggestReviewDraft` | Model proposal, validated, then shown as **Correct** or **Request evidence**. |
| Amend, save, reject | `amendReviewDraft`, `saveReviewDraft`, `rejectReviewDraft` | Explicit consent on the exact wording. Each decision is recorded once with a create-only write. |
| Verify | `recheckReviewPublication`, `confirmReviewPublication` | Read the newer published version, check it, then record the human confirmation. |

Each step rereads the sources as the user. A source that changed or became unreadable produces `ReviewSourceUnavailable`, and the panel asks for a new review.

### Evidence gates

The model only proposes. A proposal is accepted only when all of these hold:

- The Jira quote and the current instruction are literal excerpts of the current sources.
- The replacement changes exactly one nominal instruction.
- The guide is current and nominal: not archived, historical, staging, rollback or simulation.
- One specialised validator in `src/evidence/` qualifies the change family:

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

Only then does the panel offer *Confirm published update*. The confirmation is stored against the verified page version.

## 3. Rovo agent

The **DriftSignal Review** agent works on the review open in the panel.

1. The panel calls `startReview` and receives an opaque reference and a realtime channel.
2. The panel opens Rovo with that reference.
3. The `review-evidence` action returns the authorized excerpts, or a question when the evidence gates already require one.
4. The `review-draft` action takes the agent's literal quotes and proposed wording, then runs the same gates.
5. The engine publishes the draft on the channel. The panel shows it for explicit approval.

The agent never writes to Jira or Confluence.

## 4. Model guard

`model-guard.mjs` and `model-guard-forge.mjs` wrap every Forge LLM call.

- **Cache.** The key is a SHA-256 of the user and the full request. Entries live for 7 days, so the same question asked again by the same user costs nothing.
- **Daily cap.** Each installation gets a counter per UTC day: 5 calls by default, set with `DRIFTSIGNAL_DAILY_MODEL_CALLS`.
- **Retry.** An explicit retry from the panel bypasses the cache but still counts against the cap.
- **Logging.** The `DriftSignal model usage` log line records the purpose, cache use and token counts only.

## 5. Storage

| Key prefix | Content | Lifetime |
| --- | --- | --- |
| `driftsignal:review-seal:v1` | Installation sealing key | Installation |
| `review:v1:` | Saved draft for one actor and source version | 24 hours |
| `review:alignment:v1:` | Keep confirmation | Kept |
| `review:resolution:v1:`, `review:publication-index:v1:` | Verified publication records | Kept |
| `review:page:v1:<pageId>` | Latest verified version of a page, its Jira issue and date, shown in the Confluence byline | Kept, replaced by newer versions |
| `driftsignal:model-cache:v1:` | Cached model response per user and request | 7 days |
| `driftsignal:model-calls:` | Daily call counter | 2 days |

Review record keys are digests of the installation, actor and source, so one user's records are invisible to another. The page record is the exception by design: any reader of the page sees that it was verified, and sees the Jira issue key only if they can open that issue.

## 6. Custom UI

`static/app/src` is a React app built with Vite. It uses Atlassian design tokens, so it follows the Jira theme, light or dark, and the panel resizes to its content.

- `RunbookReview.jsx` starts the check on request, then shows the summary of runbook statuses and one card per runbook.
- `RunbookCard.jsx` runs the review of one runbook. It shows the loop progress (Detected, Proposed, Approved, Published, Verified), the word-level diff, the protected instructions, the evidence and the one action that comes next.
- `rovo-draft.js` opens the DriftSignal Review agent and receives its draft through the realtime channel.
- `word-diff.mjs` marks the words that change between the current and the proposed instruction.
