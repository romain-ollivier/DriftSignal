# Lot B assisted discovery preview

Open **Investigate documentation** on an ordinary Jira ticket in Forge staging. Set `DRIFTSIGNAL_DISCOVERY_MODEL` to the model ID validated on that installation, then deploy the candidate to staging. The model selects full Jira source lines and proposes literal search terms or aliases. Forge verifies the quotes and builds CQL. The panel displays the current page version and a short excerpt after an authorized read.

Assisted discovery reads evidence. A staging trial can open Rovo for the configured guide after the catalogue relation is verified. Clear the discovery setting and redeploy staging for the [direct Lot A Rovo trial](lot-a-rovo-staging.md). Dedicated DSBENCH tickets use the scoped B1 investigation.

Per ticket, the preview allows one model attempt with at most 16 Jira excerpts and 650 output tokens. The request has an eight-second wait limit. When assistance is unavailable, structured search remains available. Retrieval runs at most four CQL searches with 20 results each and ten body requests, including a possible catalogue hop. Two Jira direct link resolutions may feed the same body budget. The final read slot can follow one catalogue link, or go to the next search result when no usable link is found.

Start with published synthetic pages and record the Jira updated timestamp, catalogue version and guide version when running on the tenant. For Agate, add a numeric, same-site page link inside the catalogue paragraph in the A-CAL-1 source bundle. This preview reads catalogue links in paragraphs with explicit page URLs. Title-only Confluence links, dynamic inclusions and complete passage classification require further work.

| Case | Evidence to observe |
| --- | --- |
| Narrative archive endpoint | The model selects the Jira line about the overlap, and a grounded term retrieves the published guide. The excerpt still shows the uncertainty about when the old route will be disabled. |
| Agate handoff | The initial search retrieves the catalogue. One authorized GET reads the downstream runbook. The panel shows the catalogue citation, both page versions and the current timed instruction. |
| Forbidden or unpublished source | The relation appears only after both source bodies are authorized and published. The report gives a general incomplete result if the destination read fails. |

## Agate staging trial

Set `DRIFTSIGNAL_DISCOVERY_MODEL`, `DRIFTSIGNAL_TRIAL_ISSUE` and `DRIFTSIGNAL_TRIAL_PAGE` for the synthetic Jira change and downstream guide. Set `DRIFTSIGNAL_TRIAL_CATALOGUE_PAGE` to the catalogue ID and use draft mode. Use the same encrypted trial secret procedure as the [direct Rovo trial](lot-a-rovo-staging.md). Redeploy staging after configuration.

Open the Jira investigation and find the guide via the catalogue. **Review with Rovo** uses that observed relation. Forge rereads Jira and both published pages under the invoking account at each action. It checks the explicit service match, same-site link, catalogue citation and versions. Jira and Confluence API metadata supply the site origin. The exact catalogue citation is added to the confirmed draft by Forge.

Confirm only the change from 18:10 UTC to waiting for Snapshot Finalized. Leave the file ID instruction in its original section. Publish the updated guide manually, then follow **Verify published page** in the panel using the approved guide version.

When the publication report is ready, use **Confirm verified correction** to record the decision for the same Jira, catalogue and guide versions. Check the conditions in the [verification receipt](lot-a-rovo-staging.md#confirm-a-verified-correction).

| Variant | Expected result |
| --- | --- |
| Approved trigger is published and the file ID instruction is preserved | Ready for human confirmation with the catalogue version, both guide versions, and the two guide excerpts. |
| File ID instruction disappears or another guide instruction changes | Further review with the missing or amended instruction. |
| Catalogue version changes, the link points elsewhere, or access is withdrawn | The old chain is rejected before a new draft save or a publication result. A fresh catalogue version requires a fresh confirmation. |
| The second account can read the three sources | It can open its own review and sees its own drafts. |

Run `npm test`, `npm run build` and `npm run benchmark:synthetic` with Node 22. The tests exercise A-CAL-1 with a substituted model and product gateways. Verify the selected Forge model, the catalogue link in Confluence Storage and both operator accounts in the tenant run.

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
