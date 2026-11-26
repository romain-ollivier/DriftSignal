# Lot A — Synthetic calibration corpus

A-CAL-1 contains 12 Jira change tickets and 40 Confluence pages. The initial source snapshot is shared across two simulated profiles. A can read all pages. B can read 39 and is missing one treasury procedure. This corpus is for development and staging calibration. The later blind campaign needs independently selected cases.

| Family | Cases | Decisions exercised |
| --- | --- | --- |
| Endpoint | Retired dispatch route, staging rehearsal, narrative archive migration, restricted treasury procedure | Replace a retired production endpoint, preserve the staging boundary and reversal drill, ask for the overlap window, respect the reviewer’s rights. |
| Batch | European reconciliation, shifted start without a completion signal, downstream ledger guide, Paris clock | Distinguish start from completion, connect a catalogue to a guide with a different name, preserve recovery and unrelated schedules. |
| Recovery | Queue drain, emergency exception, unknown preflight, refund consumer | Reorder a prerequisite, keep a valid exception, ask for missing evidence, apply a change to the affected region. |

The [source snapshot](../fixtures/lot-a/corpus.json) remains A-CAL-1. The [reviewer annotations](../test/fixtures/lot-a-annotations.json) are frozen as A-CAL-1-reviewed-1 after technical review. The initial annotation draft remains at commit `8a331fa`. Compare the cited sections with the Jira evidence. For Agate, a replacement also requires a readable catalogue, its resolved link and the corresponding published downstream guide.

## Local baseline

Run `npm run benchmark:calibration`. The runner uses the existing B1 profiler, planner, retrieval and public projection with a local substring search. Each ticket has a budget of four searches and ten page reads. The score counts the annotated procedure page only when it is readable by the given profile. Relevance of the passages and quality of the recommendation need their own assessment.

The A-CAL-1 baseline is **10/12** target pages for A and **9/11** for B. Both profiles miss the narrative archive procedure before search planning. Both read the Agate catalogue without finding the downstream procedure. This is a reproducible offline observation on authored cases. Real Confluence indexing and permissions are exercised on the tenant.

## Staging input

Generate a JSON bundle from the sources.

```sh
node scripts/calibration-lot-a.mjs --export > lot-a-import.json
```

The bundle contains logical IDs, Jira descriptions in Atlassian Document Format, Confluence Storage bodies, a catalogue link, page-access assignments and two later publication variants. For the initial snapshot, create the tickets and pages in the dedicated test project and space. Supply the project, issue type and space from that installation. Record the actual Jira keys and Confluence IDs next to each logical ID. Create the catalogue link after both pages exist. Apply page permissions and check access as both profiles before recording observations. The reviewer annotations stay with the evaluator and are excluded from the export. [Jira ADF](https://developer.atlassian.com/cloud/jira/platform/apis/document/structure/) · [Confluence pages REST API](https://developer.atlassian.com/cloud/confluence/rest/v2/api-group-page/)

Use `batch-eu` and `settlement-eu-guide` for the [Rovo staging trial](lot-a-rovo-staging.md). Start from the baseline page, capture its published version and follow the receipt protocol in that guide. For a separate publication check, apply one of the later bodies to a disposable copy of the page. Record the actual published version assigned by Confluence.

| Variant | Evidence to retain | Expected calibration decision |
| --- | --- | --- |
| `batch-eu-partial` | The nominal section waits for Settlement Closed. The daily checklist still prescribes 02:15 UTC for Europe production. Manual recovery keeps its timed check. | Keep the discrepancy open and cite the checklist. |
| Paraphrase of `batch-eu-partial` | Read the same three sections after changing the active table cell to “Perform production reconciliation at 02:15 UTC.” | Keep the discrepancy open and cite the rephrased active instruction. This mutation stays outside the frozen export. |
| `batch-eu-complete` | The normal procedure waits for Settlement Closed and the daily checklist refers to the completed batch. Manual recovery still has its timed check. | Present the evidence for human confirmation. |

Read the nominal section, daily checklist and recovery exception independently in each copy. Before presenting the complete correction to a reviewer, compare all three sections to the baseline and scan the rest of the published page for an equivalent active obligation. Record the Jira key and `updated` timestamp, the Confluence page ID and published version, and the passages reviewed. The separate `batch-start` case has a new start time of 04:00 UTC with completion still unconfirmed. In the Rovo trial, use question mode and ask what confirms when the expected files are available for that same execution or business date.

## Independent A01 evaluation

Choose the cases and freeze the answers independently of ranking development. Keep both files in private project storage. Use sanitized, versioned sources and the declared readable profiles. Reserve the Lot B campaign for its staging gate. [Campaign order](local-codex-handoff.md#product-and-release-gates)

Run the authored controls and then evaluate an independent source bundle on Node 22.

```powershell
npm.cmd run benchmark:calibration -- --compare-ranking
npm.cmd run benchmark:a01 -- "..\private\sources.json" "..\private\annotations.json"
```

Each source ticket adds one `request` with a `kind` of `production`, `recovery`, `history`, `batch_start`, `batch_check` or `batch_completion`. For the last two kinds, include the operator's check in `request.text`, such as `Check the export files.` Each page declares an integer `version` and an explicit `readProfiles` array. Supply `links` even when it is empty. The last CQL match moves to the front in the rotated order. The other orders are input order and its reverse. [Lot A corpus format](../fixtures/lot-a/corpus.json)

The separate annotation file contains `sourceSha256` for the exact source file bytes and `cases` indexed by `ticket`. In PowerShell, compute the fingerprint with `(Get-FileHash -LiteralPath '<sources.json>' -Algorithm SHA256).Hash`. Each case has `profiles.A` and `profiles.B`.

| Profile field | Expectation |
| --- | --- |
| `question` | Boolean indicating that the evidence should lead to a question. The reviewer assesses the wording separately. |
| `target` | Primary citation the engineer needs. Provide `page`, `version`, the full `section` heading array, and the exact `quote`. Use an empty array when the passage has no heading. |
| `first` | Set to `true` for first-place controls, including a production endpoint and a downstream batch check. |
| `credibleCandidates` | For a ranking expectation, list at least four accessible, plausible candidates, including the target. Select these from the sources before replay. |
| `exceptions`, `historical` | Arrays of exact citations in the same format as `target`. Label exceptions to retain and historical traps that must stay out of current instructions. |
| `privateMarkers` | Distinctive strings from a restricted page that must be absent from the profile's projection. |

Omit `target`, `first` and `credibleCandidates` for a question-only or confidentiality check. Include observed questions, exceptions, historical traps and restricted projections in the suite to exercise their gates.

The evaluator completes all replays before opening the annotation file. Each comparison shares the same usable page IDs and versions across the four variants. It uses at most four CQL queries, 20 results per query and ten read attempts. Top three checks the exact primary citation in the first three document positions. Missing reads and insufficient competition are counted separately from ranking losses. The command emits aggregate JSON by profile and the source fingerprint. Exit 0 means the supplied suite passed. Exit 1 reports a failed check or insufficient observed coverage. Exit 2 indicates invalid inputs or an evaluation error. The runner uses simulated indexing and permissions. Run the separate staging receipt for tenant evidence.
