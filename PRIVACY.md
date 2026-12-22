# DriftSignal Privacy Policy

**Last updated 22 December 2026. This policy describes the DriftSignal review workflow.**

## 1. Publisher and scope

DriftSignal is an Atlassian Forge app published by Romain Ollivier. It helps teams determine whether a change described in Jira requires an update to their Confluence documentation. For questions about this policy or requests concerning your data, contact [romain.r.ollivier@gmail.com](mailto:romain.r.ollivier@gmail.com).

This policy describes how data is handled when you use DriftSignal in Jira Cloud and Confluence Cloud or contact its support. For work data on your site, your organization determines permitted uses, access and, where applicable, the legal basis for processing. DriftSignal processes this data to carry out the documentation review requested by your organization. When you contact support directly, Romain Ollivier uses your contact details and the content of your request to respond, resolve the issue and follow up, based on his legitimate interest in providing support for the app.

## 2. Data we process and why

| Source | Data used | Purpose |
| --- | --- | --- |
| Jira | Issue key, title, description, status, components and last updated time. The text may include personal data entered by your organization. | Understand the change and its scope, find the affected instructions and check that the issue used for the decision is still current. |
| Confluence | Page IDs, titles, links, documentation context, versions and content of pages read during the review. | Find the published instruction, cite relevant passages, present a proposed correction and check the published version after the user updates it. |
| Account and review decisions | Atlassian account ID, installation ID, source references, decisions and timestamps. Depending on the action, DriftSignal may also store approved wording and the excerpts needed for verification. | Keep drafts and decisions private to the relevant account, retrieve confirmations and verify them against their sources. |
| AI usage | A digest of the account and request, the model's answer for that request, and a daily count of model calls for the installation. | Avoid repeating identical model calls and limit usage per site. |
| Diagnostics and support | Technical information such as error codes, the step that failed or a response status. For support requests, your email address, message and any attachments you choose to send. | Diagnose incidents, respond to requests and follow up on their resolution. |

DriftSignal reads Jira and Confluence with the permissions of the account that starts the review. Drafts and decisions are tied to the installation and the relevant account. The app rechecks access to the sources before retrieving a saved draft or verifying a decision against the published page. Users make any changes to Jira or Confluence themselves. In this version, approval saves the decision in DriftSignal, and the user makes the corresponding edit in Confluence.

## 3. Use of AI

For assisted search, DriftSignal sends selected Jira excerpts to Forge LLM to interpret the change and suggest search terms. To draft a correction, DriftSignal sends the Jira and Confluence excerpts relevant to the review, the assessed impact and, when available, relevant catalogue information and instructions that must be preserved. These excerpts may include personal data present in the source material.

DriftSignal calls a Claude model through Atlassian's Forge LLM service. It uses the output to help the reviewer decide whether to approve the wording, reject it or request evidence. That decision remains with the reviewer. DriftSignal does not use issues, pages or decisions to train its own model. [Forge LLM documentation](https://developer.atlassian.com/platform/forge/runtime-reference/forge-llms-api/)

If you choose **Draft with Rovo**, the app opens DriftSignal Review with a short-lived reference. Its actions can read authorized excerpts and return a proposal through Forge Realtime. Chat content and history are subject to your organization’s Atlassian settings. The agent cannot approve a draft or publish an edit.

## 4. Hosting, access and transfers

The app runs on Atlassian Forge and keeps its application records in Forge storage associated with the installation. Atlassian provides the runtime, storage, Jira and Confluence APIs and access to Forge LLM. The publisher may access diagnostic information made available through the Forge developer console, subject to your site's log-sharing settings. Authorized people in your organization retain access to the source material according to their Jira and Confluence permissions. [Forge log access settings](https://developer.atlassian.com/platform/forge/access-app-logs/)

Processing locations depend on the Atlassian services used and how they are configured. For processing covered by the **Forge Data Processing Addendum**, the addendum sets out safeguards for international transfers, including standard contractual clauses where applicable. [Forge addendum and transfers](https://developer.atlassian.com/platform/forge/about-the-forge-data-processing-addendum/) · [Atlassian subprocessors](https://www.atlassian.com/legal/sub-processors)

## 5. Retention

- **Approved drafts.** Drafts are available for 24 hours after saving. Forge storage is configured to expire these records after one day. Expiry in the app and physical deletion by the underlying infrastructure may occur at different times.
- **Cached AI answers and usage counters.** A model answer is cached for the same account and request for seven days. Usage records have a two-day storage expiry. The installation key is kept for the life of the installation.
- **Confirmations.** Confirmations that an instruction should be kept, and publication verification records, remain in the installation's storage so decisions can be retrieved. The app also keeps proposal rejection markers with a proposal ID and timestamp. These confirmations and markers have no automatic expiry.
- **Page verification.** When a reviewer confirms a verified publication, DriftSignal keeps the page version, the Jira issue key and the date for that page. Readers of the page see that it was verified. They see the issue key only if their own permissions let them open the issue. The record is replaced when a newer version is verified.
- **Technical logs and support requests.** Forge-hosted logs follow the platform's retention schedule. Support correspondence is kept as long as necessary to handle the request and follow up.
- **Uninstallation.** Uninstalling DriftSignal ends its use on the site. Atlassian then applies its Forge data deletion and recovery lifecycle. Your organization continues to manage issues, pages and their versions in Jira and Confluence. [Forge data lifecycle](https://developer.atlassian.com/platform/forge/storage-reference/hosted-storage-data-lifecycle/)

## 6. Your rights and how to contact us

For data held in Jira or Confluence and reviews associated with your site, first contact your organization's administrator or privacy contact. You can also write to [romain.r.ollivier@gmail.com](mailto:romain.r.ollivier@gmail.com) about DriftSignal or any communications with support. To help us respond, include the site concerned and the nature of your request. Please avoid sending passwords, tokens or the full contents of an issue or page.

Subject to applicable law, you may have the right to access, correct or erase your data, restrict or object to its processing, and request data portability. You may also lodge a complaint with your data protection authority, including the CNIL where it is the competent authority. [How to contact the CNIL](https://www.cnil.fr/fr/plaintes)

We will update this policy if changes to DriftSignal affect the data processed, its recipients or retention periods.
