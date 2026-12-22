# Testing DriftSignal

**Evaluating from Devpost?** Follow the [judge walkthrough](JUDGES.md). The checks below run from a source checkout without an Atlassian account or paid model calls.

## Run locally

Use Node.js 22. Install with `npm ci` and `npm ci --prefix static/app` from the repository root. CI runs the first four commands on pushes to `main` and `feature/**`, on pull requests targeting those branches and on manual dispatch. The evaluation command prints a separate diagnostic table.

| Command | What it exercises | What it cannot establish |
| --- | --- | --- |
| `npm test` | Rules, source access, review decisions, the copy-ready examples and the synthetic discovery baseline | Live product behavior |
| `npm run build` | Vite production build of both Custom UI surfaces | Forge deployment or distribution |
| `npm run test:e2e:ai` | Three Chromium panel flows plus one resolver integration test with production defaults | A live Rovo or Claude response |
| `npm run test:tarnley` | Fourteen fictional changes in both Jira paragraph and hard-break layouts, 28 tests in total | Relevance ranking on another site's index |
| `npm run evaluate` | Discovery under two permission profiles and four retrieval configurations | Real-world precision or time saved |

Use [the latest CI output](https://github.com/romain-ollivier/DriftSignal/actions/workflows/ci.yml) for exact counts on a specific revision. [The workflow](../.github/workflows/ci.yml) keeps panel screenshots for 14 days.

## What a successful review must prove

1. A page outside the reader's access contributes no title, link or excerpt to the report.
2. An issue that only plans a deployment prompts a question. A readable, already-correct guide can be kept.
3. For an edit, the proposed instruction must follow from the quoted change and the correct scope. A reviewer must approve the wording.
4. A new publication must contain the approved change, remove the obsolete instruction in its active context and retain protected instructions.
5. The shared Confluence byline identifies the checked version. The Jira key depends on the reader's own Jira access.

[Guide regression tests](../test/judge-guide.test.mjs) compare the payment, planned-change and two-site handoff examples against the source fixtures. The payment check also verifies that a blanket replacement of v1, including the drill, fails.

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

The review engine tests cover change families, withdrawn sources, user isolation, altered review references and publication checks across tables, struck text and quotes.

## End-to-end tests

`test/e2e/` builds the panel with Vite and opens it in Chrome through Playwright. It runs against an in-memory tenant (`tenant.mjs`) that mocks `@forge/api`, `@forge/kvs`, `@forge/llm` and `@forge/realtime`. Two users, A and B, have different Confluence permissions.

| Scenario | What it proves |
| --- | --- |
| Dispatch | Endpoint retirement from discovery through approval, publication and confirmation. A rollback instruction is preserved. User B never sees the guide that B cannot read. |
| Agate | A guide found only through a service catalogue. A conflicting second catalogue produces a question. |
| Restart | An ordered restart procedure with prerequisites. |
| Production | A simulated production configuration with no variables. The installation key is created on first use, and drafts stay isolated between users. The model cache and the daily cap hold. |

Set `DRIFTSIGNAL_BROWSER` to the Chrome or Chromium executable if it is outside the default locations. Set `DRIFTSIGNAL_SCREENSHOTS` to an output directory to keep the simulated panel states.

## Tarnley Freight

[The fixture](../data/tarnley/) includes 40 Jira issues, 66 Confluence pages and a restricted finance area. The [acceptance suite](../test/tarnley/acceptance.test.mjs) invokes the real handlers against simulated product APIs, KVS and scripted model replies. The service catalogue uses both storage HTML and Atlassian Document Format. Selected searches replay recorded page ordering. A successful run demonstrates the validation logic under those inputs.

| Case | Expected observation |
| --- | --- |
| S01 · Card authorization | Replace the v1 production route and preserve the isolated drill |
| S06 · Lille gateway | The guide already uses Kite |
| S07 · Certificate rotation | Ask for proof of deployment |
| S09 · Lille and Nantes | Two catalogue links yield independent proposals |
| S10 · Settlement export | Finance can review the restricted guide. The ordinary account receives no restricted title or identifier |
| S11 · Rehearsal | No production edit is proposed for staging |

The [full scenario specification](../data/tarnley/scenarios.yaml) gives all 14 cases. Run the [live reader and import checks](../data/tarnley/LOADING.md) separately.

## Discovery evaluation

`npm run evaluate` runs `scripts/evaluate-discovery.mjs`. The run uses a synthetic corpus of 12 Jira changes and 40 Confluence pages (`test/fixtures/lot-a-corpus.json`). The annotations (`test/fixtures/lot-a-annotations.json`) mark the guide each change affects. Two reader profiles see different pages, with fixed search and read budgets.

| Variant | A found | A in top 3 | B found | B in top 3 |
| --- | ---: | ---: | ---: | ---: |
| Structured search only | 10/12 | 3/12 | 9/11 | 2/11 |
| With passage selection | 10/12 | 10/12 | 9/11 | 9/11 |
| Add one catalogue hop | 11/12 | 11/12 | 10/11 | 10/11 |
| Add scripted model terms | 12/12 | 12/12 | 11/11 | 11/11 |

The denominators count only the targets each profile can read. The last row measures the pipeline with a scripted proposal. Live model accuracy remains unmeasured. `lot-a-calibration.test.mjs` asserts these figures, so a regression fails CI.
