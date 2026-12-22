# Test DriftSignal on your own site

Start with one Jira issue and one Confluence page. The **quick test** needs no import, code, API token or Rovo chat. Use English text as shown. The [two-team example](#one-change-two-teams) reproduces the catalogue path separately.

## Install

1. As a site administrator, open the **Forge installation link in the submission**. Select a test site with Jira Cloud and Confluence Cloud. Connect **both** products on that site. Review the requested access and finish installation.
2. Use one reviewer who can create and read Jira issues and create, edit and publish Confluence pages. Use a test project and a test space. Allow the app access when Atlassian prompts you. Your site must allow Forge AI for assisted suggestions. No personal model key is required.
3. Open an issue through its apps menu to find **DriftSignal runbook check**. If the panel is missing, refresh Jira and check that the administrator connected both products. [Access and data](../PRIVACY.md)

## Quick test

### 1. Publish one page

Title it **Card authorization operations**. Paste as plain text with one paragraph per line. Apply **Heading 2** to **Normal operations** and **Reversal drill**. Publish the page.

```text
Service: payment-gateway
Normal operations
Send card authorization requests to /payments/v1/authorize.
Reversal drill
Use /payments/v1/authorize only in the isolated reversal drill.
```

Confirm that Confluence search finds this page for `payment-gateway` with the reviewer account. A page may be readable by URL before search indexes it.

### 2. Create one Jira issue

Use **Card authorization moves to the v2 route** as the summary. Let Jira assign the key. Paste the following into **Description**. Keep the two sentences on the last line together.

```text
Service: payment-gateway
Environment: production
Old endpoint: /payments/v1/authorize
New endpoint: /payments/v2/authorize
Deployment status: Deployed to production
After the processor cutover, /payments/v1/authorize is closed for normal production traffic. The isolated reversal drill can still use it.
```

### 3. Check what changes and what stays

Open the issue, select **DriftSignal runbook check** and choose **Check runbooks**. Expand **Card authorization operations**. Expect **Needs update**. Under **Why**, check the evidence. Under **Protected**, find the drill that still uses v1.

Compare the proposed replacement with this sentence.

```text
Send card authorization requests to /payments/v2/authorize.
```

### 4. Approve, then try verifying too early

Choose **Approve change** and **Approve**. At **Ready to publish**, choose **Verify publication** before editing. The app should tell you that there is no newer version. You cannot confirm yet.

### 5. Publish and verify

1. Use **Copy** and **Edit in Confluence**. Replace only the sentence under **Normal operations**. Leave the v1 drill intact. Publish the page.
2. Back on the same Jira card, choose **Verify publication** or **Check again**. Expect **Ready to confirm** with three checks. The approved wording is present, the old instruction is gone from normal operations and the drill is intact.
3. Choose **Confirm published update**. Expect **Verified**. Refresh Confluence and open the byline. It should show the version and, if you have Jira access, your issue key. A subsequent edit makes the earlier version explicit.

## Try a decision without an edit

Create a separate Jira issue titled **Rotate the card processor client certificate**. Use this description.

```text
Service: payment-gateway
Deployment status: Planned for production
The gateway will present the new processor client certificate from the January change window.
```

**Check runbooks** should show **Deployment confirmation needed**. A planned rollout supplies no proof of deployment. There is no edit to approve.

## One change, two teams

Use this route to reproduce the warehouse example without an import. Use two spaces the reviewer can read. Create each page once. Keep the exact titles, wording and punctuation.

1. In an operations space, publish the following two pages. For each page, add **Normal operations** as Heading 2 followed by the sentence in the table.

| Page title | Sentence |
| --- | --- |
| Lille returns receipt guide | For the Lille returns handoff, record the return in the Birch ledger. |
| Nantes pallet receipt guide | For the Nantes pallet handoff, log the pallet in the Flint register. |

2. In an architecture space, create the two pages below. Start each with the paragraph `Service: pick-pack`, followed by **Downstream consumers** as Heading 2, then the sentence. Select the exact guide name in each sentence and use Ctrl+K or Cmd+K to link to the corresponding published page. Keep the title as link text and the full stop outside the link. Publish and open both links.

| Catalogue title | Sentence |
| --- | --- |
| Pick-pack returns consumers | For the Lille returns handoff, use Lille returns receipt guide. |
| Pick-pack pallet consumers | For the Nantes pallet handoff, use Nantes pallet receipt guide. |

3. Check that Confluence search finds both catalogues for `pick-pack`. Create a Jira issue titled **Lille returns handoff and Nantes pallet handoff** with the following description.

```text
Service: pick-pack
Environment: production
Deployment status: Deployed to production
For the Lille returns handoff, record the return in the Ash ledger instead of the Birch ledger.
For the Nantes pallet handoff, log the pallet in the Slate register instead of the Flint register.
```

4. Select **Check runbooks**. Expect two **Needs update** cards. Lille changes **Birch → Ash**. Nantes changes **Flint → Slate**. Inspect the separate catalogue citations under **Why**. Verify Lille as above and leave Nantes pending. The decisions are independent.

## Optional checks

- **Reader permissions.** Open a verified page as a reader with Confluence access only. Expect the verification without a Jira key. A user without page access should receive no guide content in Jira.
- **Rovo.** If the site has Rovo enabled, try **Draft with Rovo** on a pending card. Keep Jira open. The agent can return a draft or ask for evidence. Only a human can approve and publish. The main test works independently of chat.
- **Full dataset.** [Download the optional Tarnley kit](../data/tarnley/Tarnley-Freight-Judges.zip) and follow its README on a separate clean site. It includes the expected outcomes for all 14 cases. Bulk HTML indexing has been inconsistent on test sites. Use the editor-based examples above for a timed evaluation.

## If a result is missing

| Symptom | Next check |
| --- | --- |
| No matching guide | Check the service line, user access and Confluence search on the same site. Wait for indexing. Avoid duplicate pages from earlier imports. |
| A question or failed check | Confirm the exact wording, headings and published version. Check that you preserved the exception. Never approve a different wording just to finish. |
| Sources changed or the session expired | Choose **Run again** under the same account. Review selections last ten minutes. Saved approvals last 24 hours. |
| Model unavailable or daily limit reached | Check site AI access. A retry can spend another call. For a daily limit, retry after midnight UTC. The planned-change example works without a model call. |

[Back to DriftSignal](../README.md) · [How the tests work](TESTING.md)
