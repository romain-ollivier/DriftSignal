# Testing

CI (`.github/workflows/ci.yml`) runs on every push and pull request to `main` and `feature/**` branches, with Node.js 22:

1. `npm test`: about 220 unit tests with the Node.js test runner.
2. `npm run build`: the Custom UI build.
3. `npm run test:e2e:ai`: the Jira panel in headless Chrome, against a simulated tenant.

## Unit tests

| Area | Files |
| --- | --- |
| Change profiling and query planning | `discovery-profiler`, `discovery-query-planner`, `discovery-confluence-cql`, `discovery-confluence-gateway` |
| Retrieval, catalogue links and read priority | `discovery-retrieval-b1`, `assisted-discovery`, `impact-discovery` |
| Page parsing and authorization | `confluence-html`, `investigation-public`, `investigation-viewed-source`, `http` |
| Ticket decisions | `ticket-decision` |
| Review engine and validators | `review-engine`, `publication-review`, `operational-impacts` |
| Installation keys and environments | `installation-review` |
| Model proposals and cost guard | `forge-model-draft`, `model-guard` |
| Synthetic corpus integrity and evaluation | `lot-a-calibration` |

The review engine tests are the largest suite. They cover:

- each change family and its refusals;
- stale or withdrawn sources and isolation between users;
- token tampering;
- publication verification, including tables, strike-through text and quotations.

## End-to-end tests

`test/e2e/` builds the panel with Vite and opens it in Chrome through Playwright. It runs against an in-memory tenant (`tenant.mjs`) that mocks `@forge/api`, `@forge/kvs`, `@forge/llm` and `@forge/realtime`. Two users, A and B, have different Confluence permissions.

| Scenario | What it proves |
| --- | --- |
| Dispatch | Endpoint retirement from discovery through approval, publication and confirmation. A rollback instruction is preserved. User B never sees the guide that B cannot read. |
| Agate | A guide found only through a service catalogue. A conflicting second catalogue produces a question. |
| Restart | An ordered restart procedure with prerequisites. |
| Production | A production install with no variables. The installation key is created on first use, and drafts stay isolated between users. The model cache and the daily cap hold. |

Set `DRIFTSIGNAL_BROWSER` to the Chrome or Chromium executable if it is not in `/usr/bin`.

## Discovery evaluation

`npm run evaluate` runs `scripts/evaluate-discovery.mjs`. The run uses a synthetic corpus of 12 Jira changes and 40 Confluence pages (`test/fixtures/lot-a-corpus.json`). The annotations (`test/fixtures/lot-a-annotations.json`) mark the guide each change affects. Two reader profiles see different pages, and the search budget is the same as in production.

| Variant | Profile A: target found / top 3 | Profile B: target found / top 3 |
| --- | --- | --- |
| Structured search only | 10 / 3 of 12 | 9 / 2 of 11 |
| + passage selection | 10 / 10 of 12 | 9 / 9 of 11 |
| + catalogue hop | 11 / 11 of 12 | 10 / 10 of 11 |
| + model search terms (scripted response) | 12 / 12 of 12 | 11 / 11 of 11 |

The denominators count only the targets each profile can read. The model step uses a scripted response, so it shows what the pipeline does with a correct proposal, not how well a live model performs. `lot-a-calibration.test.mjs` asserts these figures, so a regression fails CI.
