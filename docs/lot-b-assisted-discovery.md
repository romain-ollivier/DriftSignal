# Lot B assisted discovery preview

Open **Investigate documentation** on an ordinary Jira ticket in Forge staging. Set `DRIFTSIGNAL_DISCOVERY_MODEL` to the model ID validated on that installation, then deploy the candidate to staging. The model selects full Jira source lines and proposes literal search terms or aliases. Forge verifies the quotes and builds CQL. After an authorized read, the panel displays the current page version and up to four candidate passages.

Assisted discovery reads evidence. A staging trial can open Rovo for a readable search result in the configured test project. A review reached through a catalogue rereads and verifies the discovered relation. Clear the discovery setting and redeploy staging to exercise the historical discovery path in the [Lot A Rovo trial](lot-a-rovo-staging.md). Dedicated DSBENCH tickets use the scoped B1 investigation.

## Run several cases on one staging installation

Set `DRIFTSIGNAL_TRIAL_PROJECT` to the key of the dedicated synthetic Jira project. Configure the staging trial secret and the discovery model, then deploy the candidate. The project setting takes precedence over the single-pair trial variables. Use default draft mode so the batch start case can select question mode based on the sources.

Use the [staging corpus plan and preflight](lot-b-staging-corpus.md) to load the source snapshot and check the two operators' access before comparing runs.

For each ticket in the project, run **Investigate documentation**, expand an authorized result and select **Review with Rovo**. The investigation issues a ten-minute selection bound to the account, installation, ticket and page versions, including the catalogue snapshot for an indirect result. Each operator runs their own investigation. Forge rereads the current sources before the review, draft decisions and publication verification. After an expired selection or a source change, run the investigation again. To verify a correction on a newly published page, use the originally approved page version in the verification field.

Run Dispatch, Agate and the batch start case on the same installation. Check that a selection from one ticket or account is refused on another, and withdraw catalogue access during an Agate review to verify that consultation and saving stop. Capture the results under both accounts before opening the reserved campaign.

## Run the DSVOL volume campaign

Use the existing Forge staging installation for the isolated DSVOL project. Set `DRIFTSIGNAL_TRIAL_PROJECT=DSVOL` and `DRIFTSIGNAL_VOLUME_INSTALLATION_ID` to the installation ID shown by `forge install list` for this site in staging. Set `DRIFTSIGNAL_VOLUME_SPACE_IDS` to the comma-separated list of 24 numeric space IDs from the verified private import mapping. Confirm that those IDs correspond to DSVOL01 through DSVOL24 on this installation. The campaign's CQL uses that fixed set of space keys. The authenticated page response must also pass the numeric space check before its body is accepted for investigation or review. Leave the staging models and consent configuration in place.

Start with DSVOL-1 under A and B. Check that the panel reports the 24-space scope, that the assisted discovery model returned suggestions, and that the proposed correction or request for evidence cites the current authorized sources. Record the first result for each account before running the remaining 47 scored tickets. Record model fallback, abstentions and failures as observed. Keep the answer key and any raw source captures private. The ordinary scan diagnostics are unavailable on DSVOL tickets.

Per ticket, the preview allows one model attempt with at most 16 Jira excerpts and 650 output tokens. The request has an eight-second wait limit. When assistance is unavailable, structured search remains available. Retrieval runs at most four CQL searches with 20 results each and ten body requests, including a possible catalogue hop. Two Jira direct link resolutions may feed the same body budget. The final read slot can follow one catalogue link, or go to the next search result when no usable link is found.

Assisted discovery can follow one published catalogue link. If readable catalogues point to different guides, the panel reports the ambiguity. Inspect visible links in lists and tables as well as paragraphs when checking for disagreement. A single destination needs a citable paragraph. When multiple catalogues agree, a matching Jira service helps attribute the citation. Ordinary candidates that could change this decision can receive the last available read. Use the intended demo corpus explicitly and verify the result under each account.

Start with published synthetic pages and record the Jira updated timestamp, catalogue version and guide version when running on the tenant. For Agate, add a numeric, same-site page link inside the catalogue paragraph in the A-CAL-1 source bundle. This preview reads catalogue links in paragraphs with explicit page URLs. Title-only Confluence links and dynamic inclusions require further work.

| Case | Evidence to observe |
| --- | --- |
| Narrative archive endpoint | The model selects the Jira line about the overlap, and a grounded term retrieves the published guide. The excerpt still shows the uncertainty about when the old route will be disabled. |
| Agate handoff | The initial search retrieves the catalogue. One authorized GET reads the downstream runbook. The panel shows the catalogue citation, both page versions and the current timed instruction. |
| Forbidden or unpublished source | The relation appears only after both source bodies are authorized and published. The report gives a general incomplete result if the destination read fails. |

A Jira issue containing only a direct Confluence link can resolve a numeric page on the same site using metadata from the authorized Jira response. This also covers Jira Smart Links with an explicit page URL. Unverified links, omitted search inputs and additional CQL result pages mark search coverage as incomplete. Conflicting Jira and CQL site metadata stops page reads for that investigation.

## Inspect candidate passages

Select **Inspect passages** to see ranked excerpts with their section and apparent role. Each result shows what made it a candidate, such as a Jira route, a timed batch check or shared wording. The ranking can surface a related recovery or rollback passage beside the main instruction. Simple tables show the column heading and the row's scope when readable. Commands preserve their visible whitespace. The report carries the block order and path for each excerpt.

| Guide | Passage check |
| --- | --- |
| `settlement-eu-guide` | Both the nominal reconciliation control and the manual recovery rule appear, even though they share the same time. |
| `billing-clock-guide` | The Paris check appears with its column heading and production row label. |
| `order-restart-guide` | The worker restart appears as an item in the recovery procedure. |
| `dispatch-runbook` | The active route and the reversal drill appear with different roles. |

These are reading aids for a human review. Check the full page when an excerpt is shortened, structure is ambiguous or page coverage is partial. Links and dynamic inclusions remain outside the excerpt. Merged tables can provide readable text with their table context marked partial. Extraction uses the pages already read within the investigation budget.

## Local calibration from ticket to passage

Run `npm run benchmark:lot-b` under Node 22 for a summary, or `node scripts/calibration-lot-b.mjs --json` for per-ticket results. The runner starts from each A-CAL-1 Jira ticket and searches the same corpus of 40 pages. It uses the same investigation code as the Jira panel for retrieval, authorized page projection and passage selection. Confluence search is simulated with substring matches, access uses the fixture roles and the narrative arm replays one accepted Jira citation for the archive endpoint.

All variants use the same limits per ticket and profile. There are up to four searches, 20 hits per search, two direct links and ten page reads. The catalogue variant can spend one of those reads on the linked guide. The scorer consults the annotations after the investigation and excludes inaccessible targets from the denominators.

| Variant | Target page found A / B | Target in first three passages A / B |
| --- | --- | --- |
| B1 single excerpt | 10/12 · 9/11 | 3/12 · 2/11 |
| B1 with structured passages | 10/12 · 9/11 | 10/12 · 9/11 |
| Add one catalogue hop | 11/12 · 10/11 | 11/12 · 10/11 |
| Replay the narrative endpoint citation | 12/12 · 11/11 | 12/12 · 11/11 |

Rank follows the displayed page order and each page's passage order. A hit needs the expected page and exact quote. A structured result also needs the expected section. Agate appears at rank two after the catalogue hop. Each of the four recovery cases has its target passage in the first three for both profiles. These are authored calibration cases. The reserved campaign measures live search and the quality of Rovo's recommendations on unseen cases.

## Dispatch endpoint staging trial

Open the `endpoint-retired` Jira ticket and discover the published `dispatch-runbook` page from A-CAL-1 in draft mode. Keep the discovery model enabled to exercise a direct search result in the assisted flow. The endpoint proof uses the declared old and new paths, an explicit production deployment and a Jira statement that retires the old path for normal production traffic. Rovo cites this statement and changes only the path in the nominal instruction. The approved replacement retains the surrounding command, method and parameters.

| Check | Expected result |
| --- | --- |
| Open the Dispatch guide and submit a supported swap for the nominal route | The panel previews the replacement and the Jira retirement citation. An explicit confirmation saves the private draft. |
| Publish the approved route and retain the original reversal drill and staging instructions | Verification shows the approved replacement and the preserved instructions. The operator can confirm the verified correction. |
| Put the old route into a nominal checklist or remove its reversal clause | Verification identifies the surviving occurrence or missing exception and keeps the correction open. |
| Try the narrative endpoint with the old route still uncertain, a future cutover, or an acknowledged staging deployment | Forge returns a question when an unsupported route swap is submitted. Jira shows the question and leaves the panel available for a new review. The result has no approval control or private draft. |

This check covers a single relative route substitution in the configured staging pair. The trial asks for evidence when a statement is ambiguous or outside the supported proof format.

## Agate staging trial

Use the same project configuration for the synthetic Agate ticket and its downstream guide. In the [single-pair Rovo trial](lot-a-rovo-staging.md), set `DRIFTSIGNAL_TRIAL_CATALOGUE_PAGE` to the catalogue ID alongside the ticket and guide variables.

Open the Jira investigation and find the guide via the catalogue. **Review with Rovo** uses that observed relation. Forge rereads Jira and both published pages under the invoking account at each action. It checks the explicit service match, same-site link, catalogue citation and versions. Jira and Confluence API metadata supply the site origin. The exact catalogue citation is added to the confirmed draft by Forge.

Confirm only the change from 18:10 UTC to waiting for Snapshot Finalized. Leave the file ID instruction in its original section. Publish the updated guide manually, then follow **Verify published page** in the panel using the approved guide version.

When the publication report is ready, use **Confirm verified correction** to record the decision for the same Jira, catalogue and guide versions. Check the conditions in the [verification receipt](lot-a-rovo-staging.md#confirm-a-verified-correction).

| Variant | Expected result |
| --- | --- |
| Approved trigger is published and the file ID instruction is preserved | Ready for human confirmation with the catalogue version, both guide versions, and the two guide excerpts. |
| File ID instruction disappears or another guide instruction changes | Further review with the missing or amended instruction. |
| Catalogue version changes, the link points elsewhere, or access is withdrawn | The old chain is rejected before a new draft save or a publication result. A fresh catalogue version requires a fresh confirmation. |
| The second account can read the three sources | It can open its own review and sees its own drafts. |

## Batch start and completion evidence

Use `batch-start` with `settlement-archive-guide` in default draft mode. Forge reads Jira and the current guide before opening Rovo. A declared start clock and a timed nominal result check trigger a question when Jira provides no usable completion condition for that check. The question asks what confirms availability for the same run or business date and which manual recovery instruction remains valid.

| Check | Expected result |
| --- | --- |
| Jira specifies a 04:00 UTC start and the guide checks the export at 02:45 UTC | The panel and Rovo show a completion question. There is no Realtime draft subscription or storage write. |
| Add an explicit Jira statement to verify the export files after a named readiness signal, then reopen the investigation | A new review can preview a replacement that cites the statement and preserves the result check. The previous review is stale. |
| Jira identifies Snapshot Finalized for the Agate totals check and omits the batch start time | Preview, amendment, save and publication verification require the Jira citation for Snapshot Finalized and the same totals check. |
| Try the start clock, a calculated clock, a start signal or an event for a different result check | Forge asks for completion evidence and leaves the draft unavailable. A previous saved draft without that proof cannot certify the published correction. |
| Switch to `batch-local-clock` and the Paris billing guide | The `Export Ready` condition can replace the Paris check. Publication verification requires the Singapore instruction to remain. |

The staging rule recognizes explicit start statements and named completion conditions associated with the reviewed result check. It leaves unclear or conflicting conditions open for review. A page documenting the batch start itself remains eligible for its ordinary draft review.

Run `npm test`, `npm run build` and `npm run benchmark:synthetic` with Node 22. The tests exercise A-CAL-1 with a substituted model and product gateways. Verify the selected Forge model, the catalogue link in Confluence Storage and both operator accounts in the tenant run.

## Restart prerequisites and recovery exceptions

Review `recovery-drain` with `order-restart-guide`. The supported replacement requires a Jira statement about the same component in normal production. It must cite both prerequisites, stopping intake and waiting for zero queue depth, before restarting. For this fixture use “Stop intake and wait for the queue depth to reach zero before restarting the worker.” in the existing step of **Normal recovery**. After approval, publish the changed step in the same location and verify that the other steps remain in order before confirming the correction.

| Check | Expected result |
| --- | --- |
| Change the order, omit stopping intake, change the queue threshold, or cite only that the drain must finish | The panel asks for the Jira prerequisites. No draft is available to approve. |
| Publish the approved wording and move it to a different step | The publication needs further review. No confirmation control is available. |
| Remove the regional condition from the emergency exception in `recovery-exception` | The panel asks what authorizes changing the existing exception. The published condition stays in effect. |
| Attempt to skip the preflight in `recovery-conflict` | The panel asks which source governs the preflight and what proves a partition is clean. No draft is available to approve. |
| Propose a snapshot age threshold in `recovery-consumer` | The panel asks about the check for the affected region and any applicable limit. Replay changes of this form require further review. |

The staging verifier supports single-step replacements with a checkable baseline. It compares the structure and order of the published procedure after a restart replacement. When it cannot verify a replacement, it returns a question in place of an approvable draft. Release claims for these cases require a separate tenant run.

## Review an amended or rejected proposal

Use distinct synthetic source versions for the amendment, rejection and concurrent decision checks. In Agate, keep the approved replacement tied to Snapshot Finalized and preserve the file ID instruction. The panel rereads Jira, the catalogue and the guide when you review an amendment or record a decision.

| Check | Expected result |
| --- | --- |
| Select **Edit proposal**, enter new wording and choose **Review amended draft** | The original citations and versions accompany the amended wording. No draft is stored at this step. |
| Confirm the amendment, reload the draft and verify a newer guide | The saved wording matches the text confirmed in Jira. Publishing only the initial Rovo wording leaves verification pending. The approved wording and preserved file ID instruction appear in the ready report. |
| Select **Reject proposal**, then start another Rovo review on the same versions | The panel says the gap remains open. Rejection creates one private receipt and leaves no approved draft. A new Rovo session can propose a replacement for the same sources. |
| Race approval and rejection of the same proposal using the same authenticated confirmation in two requests | One decision is stored. Retrying it returns the same outcome. The competing request receives a conflict. |
| Withdraw access or change a source before reviewing an edit or recording a rejection | The panel clears evidence from the invalidated investigation. The operation creates no record. |

Inventory the base `rovo-trial:v1:` key and any numbered suffixes for the source digest. A rejection stores only the session ID, decision and timestamp. These receipts remain available for the staging review. Forge keeps the approved draft in the first available slot for one day. **Cancel Rovo trial** dismisses the preview without a write.
