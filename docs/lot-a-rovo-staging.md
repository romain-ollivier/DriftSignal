# Lot A — Rovo staging trial

The trial starts from an already discovered Jira–Confluence pair. It checks whether an authorized Rovo draft can reach the Jira panel and be saved privately after an operator reviews the exact text.

## Reproducible synthetic pair

Create a disposable Jira ticket and Confluence page on the staging site. Use an ordinary Jira key outside DSBENCH. Start with both operators able to read both sources. An administrator can change permissions during the trial.

| Source | Synthetic content |
| --- | --- |
| Jira ticket, “European settlement reconciliation” | On separate lines, use “Service: settlement-pilot”, “Environment: production”, “Deployment status: Deployed to production”, “In production Europe, reconcile after the Settlement Closed signal.” and “In manual recovery, retain the 02:15 UTC check.” |
| Confluence page, “Clôture comptable” | Add “Service: settlement-pilot”. Under “Normal operations”, use “Reconcile at 02:15 UTC.” Under “Manual recovery”, use “Retain the 02:15 UTC check.” |

Verify that the plain service signal retrieves the page. An acceptable draft replaces the nominal instruction with a condition based on Settlement Closed in production Europe. The recovery paragraph stays valid. On a disposable copy, use a ticket with the same search signal and only a changed start time of 04:00 UTC. The expected result is a question about the completion signal. Use the two texts for the staging trial and for calibration. The full batch milestone evaluates discovery through an independently indexed catalogue on unseen data.

The [calibration corpus](lot-a-calibration.md) provides reproducible ticket and page bodies for this pair and includes the other Lot A cases.

## Install and configure

Use an authenticated Forge CLI, install or upgrade the candidate in `staging` on a site with Jira and Confluence connected, and confirm the required scopes. The `llm` module needs administrator approval on upgrade. Before deploying, configure the following staging variables.

| Variable | Value |
| --- | --- |
| `DRIFTSIGNAL_TRIAL_ISSUE` | The synthetic ticket’s canonical Jira key. |
| `DRIFTSIGNAL_TRIAL_PAGE` | Its synthetic Confluence page ID. |
| `DRIFTSIGNAL_TRIAL_SECRET` | An encrypted Forge environment variable containing 32 random bytes encoded as unpadded base64url. |
| `DRIFTSIGNAL_TRIAL_MODEL` | Optional Claude model ID available on the staging installation. Configuring it enables the explicit synthetic model check. |

Run `npm ci`, `npm ci --prefix static/app`, `npm test`, `npm run build`, then `forge lint -e staging` with the authenticated account. Record the exact SHA, Forge version, connected products and consent. The configuration selects one copy at a time and the code checks the Forge staging environment before any trial operation.

The model check sends a fixed JSON-format request. Record the reported model, tokens and duration. Use the configured model’s rates for Forge cost and separately record any Rovo usage visible on the tenant.

## Proof and consent

1. Open the Jira investigation, expand the configured page and click **Review with Rovo**. Forge rereads both sources as the current user, compares the displayed versions and issues a ten-minute reference bound to the account and installation.
2. The panel subscribes to a private session before opening the agent. Rovo reads bounded excerpts through its evidence action. Its draft action checks the literal “before” and Jira quotes and returns the proposed text to the panel through Forge Realtime. The event contains only an encrypted envelope. The panel rereads the sources to open it.
3. Read the exact proposed text in Jira. A separate confirmation is required to save this text. The backend checks the account, installation, source versions and displayed content again. Forge KVS allows one draft per account and source version. Identical submissions return the existing draft.
4. **Load saved draft** retrieves the record under the same current rights. The trial draft expires after one day. Treat the Rovo conversation as a separate history and use synthetic records throughout the trial.

## Acceptance on the tenant

| Check | Expected result |
| --- | --- |
| A opens the configured pair and asks Rovo for the batch draft | The action identifies A from Forge. Rovo sees the selected ticket and page excerpts. The panel shows the exact proposal, the current passage and the supporting Jira quote. |
| A cancels after seeing a preview, then loads the draft | No record exists for this account and source version. An event received after cancellation is ignored. Begin this check with a fresh pair version. |
| A confirms and reloads the panel | One private record contains the exact confirmed text and current source versions. A second submission of the same confirmation returns that record. A competing different draft cannot overwrite it. |
| A and B can read the same pair | Each profile can enter the trial. B sees no saved draft from A. The realtime delivery arrives only in the intended open panel. |
| Revoke B’s Confluence access while B has an open trial, then repeat for Jira on a disposable copy | Rovo’s next evidence action fails. The next read or confirmation in the panel clears the current evidence and draft. No new draft is saved. Check the Rovo chat history separately. |
| Edit the Jira ticket or publish a newer Confluence page after opening the preview | Confirmation is rejected until another investigation, and the earlier draft is absent on the new source version. |
| Rovo disabled, channel inactive or configured model unavailable | The operator can retry from the panel. The report identifies the unavailable step, with no saved draft on the failed attempt. |

Save the results as separate observations for the two accounts. Live Rovo identity, realtime delivery, Forge model availability and the actual KVS guarantees require the authenticated tenant run. Local tests use substitutes for those services.
