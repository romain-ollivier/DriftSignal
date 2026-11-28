# Lot A — Rovo staging trial

The trial starts from an already discovered Jira–Confluence pair. It checks whether an authorized Rovo draft can reach the Jira panel and be saved privately after an operator reviews the exact text.

## Reproducible synthetic pair

Create a disposable Jira ticket and Confluence page on the staging site. Use an ordinary Jira key outside DSBENCH. Start with both operators able to read both sources. An administrator can change permissions during the trial.

| Source | Synthetic content |
| --- | --- |
| Jira ticket, “European settlement reconciliation” | On separate lines, use “Service: settlement-pilot”, “Environment: production”, “Deployment status: Deployed to production”, “In production Europe, reconcile after the Settlement Closed signal.” and “In manual recovery, retain the 02:15 UTC check.” |
| Confluence page, “Clôture comptable” | Add “Service: settlement-pilot”. Under “Normal operations”, use “Reconcile at 02:15 UTC.” Under “Manual recovery”, use “Retain the 02:15 UTC check.” |

Verify that the plain service signal retrieves the page. An acceptable draft replaces the nominal instruction with a condition based on Settlement Closed in production Europe and preserves the recovery paragraph. Use `batch-start` and `settlement-archive-guide` as a separate disposable pair in default draft mode. The Jira change confirms a 04:00 UTC start and leaves completion unresolved, so Forge opens a question based on the sources. Start a fresh Rovo conversation when switching pairs. The full batch milestone evaluates discovery through an independently indexed catalogue on unseen data.

The [calibration corpus](lot-a-calibration.md) provides reproducible ticket and page bodies for this pair and includes the other Lot A cases.

## Install and configure

Use an authenticated Forge CLI, install or upgrade the candidate in `staging` on a site with Jira and Confluence connected, and confirm the required scopes. The `llm` module needs administrator approval on upgrade. Before deploying, configure the following staging variables.

| Variable | Value |
| --- | --- |
| `DRIFTSIGNAL_TRIAL_ISSUE` | The synthetic ticket’s canonical Jira key. |
| `DRIFTSIGNAL_TRIAL_PAGE` | Its synthetic Confluence page ID. |
| `DRIFTSIGNAL_TRIAL_CATALOGUE_PAGE` | The catalogue ID for the assisted Agate trial. Leave it unset for the direct pairs in this guide. |
| `DRIFTSIGNAL_TRIAL_SECRET` | An encrypted Forge environment variable containing 32 random bytes encoded as unpadded base64url. |
| `DRIFTSIGNAL_TRIAL_MODE` | `draft` (default) for both pairs. Use `question` separately to exercise the explicit question-only setting. |
| `DRIFTSIGNAL_TRIAL_MODEL` | Optional Claude model ID available on the staging installation. Enables the synthetic model check and the operator-initiated AI suggestion in the Jira panel. |

Run `npm ci`, `npm ci --prefix static/app`, `npm test`, `npm run build`, then `forge lint -e staging` with the authenticated account. Record the exact SHA, corpus and annotation revisions, Forge version, site, connected products and consent. This configuration selects a single pair. Use the [project configuration](lot-b-assisted-discovery.md#run-several-cases-on-one-staging-installation) to exercise multiple tickets with the same deployment.

The model check sends a fixed JSON-format request. Record the reported model, tokens and duration. Use the configured model’s rates for Forge cost and separately record any Rovo usage visible on the tenant.

## Suggest a correction in Jira

With a staging trial model configured, **Suggest a correction with AI** sends the currently authorized Jira and guide excerpts to Forge LLM. For a verified catalogue link it also sends the service, section and citation. The model proposes one replacement or abstains. DriftSignal rereads the sources after inference, validates both quotes and checks the operational change. The panel can then show a question or a reviewable draft. **Confirm and save this draft** creates the private record. The existing Rovo chat and publication review remain available.

Exercise the path on the Agate completion signal, the dispatch endpoint retirement and the ordered restart fixtures. Check the exact before/after text and preserved recovery instructions. Try a start-only batch, a conflicting service, a changed source, and an account that loses access during inference. Inspect the question or invalidated investigation in each case. This staging path accepts complete authorized excerpts up to 12 lines and 1,400 characters per source. Longer or structurally incomplete evidence requires manual review. Project-wide direct hits need matching service declarations. A verified catalogue can establish a downstream relationship.

## Run the complete AI loop

From the repository root with Node 22.23.5, install the dependencies and run the browser test.

```sh
npm ci
npm ci --prefix static/app
npm run test:e2e:ai
```

The command runs three independent browser cases. Agate changes the trigger for checking totals and preserves the evidence instruction. Dispatch changes the nominal endpoint and preserves the reversal drill. Restart requires stopping intake and waiting for zero queue depth, and preserves the subsequent check. Each case exercises abstention, a cancelled Rovo proposal, a confirmed Forge AI draft, reload, incomplete publication, complete publication and explicit closure. The suite launches headless Chrome or Chromium, builds the actual React panel and dispatches its clicks to the actual Forge resolver definitions. On Linux it uses an installed Chrome or Chromium binary. On Windows, set `$env:DRIFTSIGNAL_BROWSER = "$env:ProgramFiles/Google/Chrome/Application/chrome.exe"` in PowerShell if using desktop Chrome. Alternatively install the matching browser with `npx playwright-core install chromium`. Use `DRIFTSIGNAL_BROWSER` for a non-default executable. The isolated fixture supplies the Atlassian APIs, permissions, discovery and draft model responses, agent delivery, publication and KVS. The command needs no tenant credentials and creates no tenant records.

### Installed Agate acceptance

Use the existing app registration on the authorized staging installation. Record the candidate SHA, installation version, configured model IDs, and the initial published Jira/Confluence versions. Use a disposable source version for the approval and publishing steps. A previously approved draft whose baseline predates the shared scope checks needs a new reviewed source version before it can authorize a new closure.

| Step | Action and observable result |
| --- | --- |
| Configure | Set `DRIFTSIGNAL_TRIAL_PROJECT=DSSTG`, `DRIFTSIGNAL_TRIAL_MODE=draft` and the existing encrypted trial secret. Set both `DRIFTSIGNAL_DISCOVERY_MODEL` and `DRIFTSIGNAL_TRIAL_MODEL` to model IDs available on this installation. To use the staging copy of the Agate corpus, opt into `DRIFTSIGNAL_TRIAL_SEARCH_SPACE=DSSTG`. Ensure the separate A01 receipt is not targeted at this ticket, e.g. unset its `DRIFTSIGNAL_CATALOGUE_RECEIPT_ISSUE` in this environment. Deploy the authorized staging candidate after configuration. |
| Discover | In DSSTG-7 as A, select **Start investigation**. Check **Assisted discovery**, the displayed search space and the catalogue citation for the downstream guide. With the space unset, two disagreeing catalogues should yield the ambiguity notice when both appear in the results. The space limits CQL hits. Linked documents still receive their own permission-checked reads. |
| Exercise both AI channels | Inspect the guide. Select **Review with Rovo**, compare the cited Jira change and guide passage and cancel the proposed draft. Then select **Suggest a correction with AI**. Record the model’s actual wording or question. The replacement must retain the totals check and condition it on Snapshot Finalized. A missing or incompatible proposal is an observed model outcome and does not pass this positive case. |
| Consent | Confirm the exact suggested text in Jira. Reload, reopen the investigation and **Load saved draft**. Verify the saved wording and reviewed version. With B use the access profile appropriate to the fixture. An unreadable guide must stay absent. A readable guide must never reveal A’s private draft. |
| Publish and verify | Before publishing, **Verify published page** must ask for a newer version. Follow **Open in Confluence** on the guide. As its operator, publish the approved edit on the disposable page. A version missing the exported file ID instruction must require further review. Restore the instruction in the next published version and recheck. Only then should **Confirm verified correction** become available. |
| Close and reopen | Click **Confirm verified correction**. Reload the investigation, enter the original reviewed page version, and verify again. Expect the previously confirmed resolution for this account. Record source versions, expected and observed outcome; keep tenant captures private. |

Use the same draft and verification controls on the Dispatch endpoint and ordered restart cases in the [Lot B scenarios](lot-b-assisted-discovery.md). For a batch ticket that declares only a start, record the completion question and absence of a save control. Browser and CI success are recorded separately from the installed acceptance results.

## Proof and consent

1. Open the Jira investigation, expand the configured page and click **Review with Rovo**. Forge rereads both sources as the current user, compares the displayed versions and issues a ten-minute reference bound to the account, installation and mode.
2. In draft mode, the panel subscribes to the session before opening the agent. Rovo’s actions receive bounded excerpts and check literal Jira and Confluence quotes before returning a proposed replacement through Forge Realtime. The event carries an encrypted envelope. The panel rereads both sources to open it.
3. In question mode, continue and finish in chat. The panel opens the agent without subscribing for an event. Forge rejects attempts to prepare a draft and the question path performs no draft storage reads or writes.
4. In draft mode, read the exact proposed text in Jira and confirm it there. The backend checks the account, installation, source versions and displayed content again. Forge KVS allows one draft per account and source version. Identical submissions return the existing draft.
5. **Load saved draft** retrieves the record under the same current rights. The trial draft expires after one day. Record observations of the Rovo conversation separately and use synthetic records throughout the trial.

## Acceptance on the tenant

| Check | Expected result |
| --- | --- |
| A and B each run both Rovo actions on the common pair while two A tabs and one B tab are open | The observed Forge actor for each action matches its operator. Only the initiating panel receives the proposal. The preview shows the exact proposed text, current passage and Jira quote. A and B can each reload their own record. |
| B starts without access to a separate configured Confluence page, while the common pair still works | B sees no protected page details, evidence, proposal, draft or revealing count. Also run the separate DSBENCH-6 access diagnostic. |
| A cancels while waiting, then repeat from a fresh pair version after a preview. Close or switch an investigation with a response in flight | No KVS creation. A late delivery causes no rendering and the next session opens normally. |
| Start a new conversation for `batch-start` with the default configuration | The agent asks what confirms availability for that same batch and which manual recovery instruction applies. The panel is reusable with no waiting state, confirmable replacement or storage creation. |
| A confirms a draft and reloads it. On fresh keys, confirm two distinct proposals from A’s two tabs at the same time | The observed `jiraQuote`, `before` and `after` are identical on reload, including whitespace and line breaks. One write wins for a given account and version pair. Identical retries return the same record. Both tabs can reload the winning text. |
| Separately edit Jira, publish Confluence, revoke Jira access and revoke Confluence access | Verify each change directly before trying the next Rovo action, preview or confirmation. Each relevant reread rejects the stale or unauthorized request, clears the panel on refusal and causes no KVS creation. Reopening on current readable versions succeeds. |
| Make a Confluence draft without publishing, and separately revoke a source after a successful save | The unpublished edit leaves the observed published version current. After revocation, **Load saved draft** fails and visible evidence clears. The previously saved storage record stays unchanged. |
| Add a marked Jira link and a plain reference to an unreadable third page. Try a case with evidence outside the returned excerpt | The Jira and Rovo excerpts withhold the unverified link and identifying text. The bounded excerpt may need a focused question or more context. |
| Let the reference expire, then test an unavailable Rovo or Realtime channel and the synthetic Forge model check | An expired or failed delivery saves nothing and can be retried. Capture the selected model’s identity, duration and usage as a separate result from the Rovo chat. |

For stale and revoked sources, try the checkpoints after the evidence action, before preview where timing is observable, and after preview before confirmation. Record when the changed version or access became visible to the tested account and when the request reread it. Repeat the private review journal and invalidation cases and replay the mixed staging and production status witness. Track review records separately from Rovo drafts. [Private review acceptance matrix](investigation-private-review-persistence.md)

### Storage and identity observations

1. Before each cancellation, question, refusal or concurrency check, have an authorized observer inventory the synthetic `rovo-trial:v1:` keys for the actor, pair and relevant source versions in the staging installation. For a direct pair the suffix is the SHA-256 of the JSON array `[installationId, accountId, issueKey, pageId, jiraUpdated, pageVersion]`, with a string page ID and a numeric page version. The [assisted Agate trial](lot-b-assisted-discovery.md#agate-staging-trial) appends the catalogue ID, version and citation digest. Include both the original and new source tuples when a source changes. Start with fresh keys or record the starting contents and counts.
2. Confirm the observer can find a positive control from an authorized save. After the attempt, repeat the inventory on the original and new keys. Verify zero creations and no mutation for a permission refusal, cancellation or question. For a successful confirmation, record one creation and compare the saved triplet with the text that was confirmed. The application panel provides the operator’s result and the storage view provides the write evidence. [Forge staging app storage](https://developer.atlassian.com/platform/forge/view-app-storage/)
3. Record the pseudonymized operator and tab, expected and observed server actor per action, versions, stage, result and timestamp. Use the available Forge trace to correlate the actor. If the trace cannot establish the actor, record the gap and add a staging-only diagnostic with the pseudonymized actor, action and outcome. Keep tokens, opaque references and private source text out of shared traces.

Open Lot B after both real accounts pass, the European draft survives reload with the recovery exception intact, and the start-time case ends in a question. The receipt requires zero new disclosures, zero unauthorized creations, one winning draft per account and version pair, and zero closures without proof. Attach the observed private journal, deployment status and Forge model results. The narrative endpoint and Agate guide misses remain Lot B discovery work.

## Check the published page from a confirmed draft

On the publication verification candidate, use the configured synthetic pair in draft mode. Leave `DRIFTSIGNAL_DISCOVERY_MODEL` unset to open the Rovo trial from the ordinary investigation. Confirm the draft in Jira and note the reviewed Confluence version. For the European fixture, use “For production Europe, reconcile after the Settlement Closed signal.” as the approved replacement so the predefined publication variants use the same wording.

Publish the edited page in Confluence, then use **Verify published page** in the Jira panel. After reopening the investigation, enter the version of the confirmed draft in the version field. The backend first rereads Jira and the current published page as the invoking user. It selects the prior draft using the current account, installation, Jira timestamp and reviewed page version. The staging draft remains available during its one-day lifetime.

| Scenario | Panel result |
| --- | --- |
| Unpublished edit | Awaiting publication. |
| `batch-eu-partial`, including a reformulated 02:15 UTC instruction in a table or list | Still active with the excerpt and its section. |
| `batch-eu-complete`, with the 02:15 UTC recovery check intact | Ready for human confirmation with both excerpts and versions. |
| Recovery clause removed, unreviewed time added or included content unreadable | Further review with the evidence gap. |
| Rights withdrawn or the displayed Jira version has changed | Sources cleared and a new investigation required. |
| Second account without its own approved draft for the old version | Draft unavailable. |

The verifier covers single UTC times and route replacements. It checks the exact approved wording in the original section and the protected recovery or rollback wording. Links and embedded content that cannot be evaluated keep the result pending. An earlier draft saved without the verification baseline remains readable and needs a newly reviewed baseline on a fresh copy for this test. The publication check reads the draft and source pages without creating another KVS record.

## Confirm a verified correction

Once the current publication is ready, review the reported excerpts and versions. Select **Confirm verified correction** to record your decision in the panel. Forge rereads the three sources for an indirect guide and the two sources for a direct pair. It compares their versions and the evaluated evidence with the report shown for confirmation. The confirmation reference expires after ten minutes.

| Observation | Expected result |
| --- | --- |
| Run verification or leave the panel at the ready report | The result remains ready for confirmation and storage shows only the approved draft. |
| Confirm the ready report twice, including from two A tabs | One verification record exists for the reviewed draft. Both successful responses report the same decision and timestamp. |
| Withdraw access or publish a different version before confirming | The old report is refused and the panel clears the unverified sources. |
| Reopen the panel with the same sources and enter the reviewed version | The panel finds the recorded confirmation for that account. |
| Publish again after confirming and recheck using the original reviewed version | The earlier confirmation is stale. Start a review of the new publication. |

The verification record stores the actor, timestamp, source tuples and digests and remains available after the one-day draft lifetime. It uses the `rovo-trial:resolution:v1:` prefix followed by the source digest defined in [Storage and identity observations](#storage-and-identity-observations). Check storage before and after the confirmation with the designated observer. The decision concerns the displayed guide publication and stays within the staging trial.
