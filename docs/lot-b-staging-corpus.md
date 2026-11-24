# Prepare A-CAL-1 on staging

Use a dedicated Jira test project and Confluence test space. Two different operators, A and B, read the source snapshot. An administrator loads it and applies access restrictions before the operators begin the trial. Keep the mapping and receipts with the evaluator.

## Prepare and load the snapshot

Save the actual test destination in a local JSON file. Use the issue type ID accepted by the Jira project for ordinary issues. Use the Confluence space ID and key from the same site. The values here illustrate the shape.

```json
{
  "site": "https://example-test.atlassian.net",
  "projectKey": "DSSTG",
  "issueTypeId": "10001",
  "spaceKey": "DSSTG",
  "spaceId": "6001"
}
```

```sh
node scripts/calibration-staging.mjs plan staging-mapping.json > staging-import-plan.json
```

The plan lists 12 Jira requests in ADF and 39 Confluence requests in Storage format on the first pass. Use the `method`, `path` and `body` of each entry with the administrator's import process. Copy the plan's `mapping` to a separate working JSON file. For each confirmed creation, add the Jira key or Confluence ID at its `logicalId`. When a creation response is uncertain, locate and verify that record before sending another request for it. Regenerate the plan from the current mapping to resume. [Jira issue API](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/#api-rest-api-3-issue-post) · [Confluence page API](https://developer.atlassian.com/cloud/confluence/rest/v2/api-group-page/#api-pages-post)

Once the downstream guide ID is recorded, the next plan includes the fortieth page with its resolved catalogue link. Preserve the same-site numeric page link in the published Storage body. Apply the `access` entries in the plan. Both operators can read the test tickets and shared pages. Give A access to the private treasury procedure and verify that B is excluded. Use the initial bodies through the preflight and keep the gold annotations and later publication variants with the evaluator.

## Verify the loaded snapshot

Provide local environment variables `DRIFTSIGNAL_STAGING_A_EMAIL`, `DRIFTSIGNAL_STAGING_A_TOKEN`, `DRIFTSIGNAL_STAGING_B_EMAIL` and `DRIFTSIGNAL_STAGING_B_TOKEN` for the two test accounts. Use API tokens that support direct requests to the site host with basic authentication for this internal script. [Jira script authentication](https://developer.atlassian.com/cloud/jira/platform/basic-auth-for-rest-apis/) · [Confluence script authentication](https://developer.atlassian.com/cloud/confluence/basic-auth-for-rest-apis/)

```sh
node scripts/calibration-staging.mjs verify staging-mapping.json > staging-corpus-receipt.json
```

The preflight uses GET requests. It checks distinct Jira identities, both operators' access to the test space and 12 tickets, the published Confluence bodies and versions, and the same Agate link used by the app. A must read 40 pages. B must read 39 and receive a Confluence refusal on the restricted procedure. Four targeted CQL probes per profile check that the Dispatch, Agate, recovery and treasury witnesses have the expected index visibility. These probes use physical IDs to test visibility independently of ranking. [Confluence CQL search](https://developer.atlassian.com/cloud/confluence/rest/v1/api-group-search/)

A successful receipt contains the source and snapshot SHA-256 hashes, pseudonymous account identifiers, available locale and time zone, and each profile's readable sources and versions. Check the exit status before using the receipt. Repeat the preflight before another variant and compare `snapshotSha256` to confirm that the observed inputs match. A failing preflight reports the check to resolve. Repeat after indexing or permissions settle.

The content comparison tolerates Confluence's generated IDs, table row wrappers and single paragraph wrappers inside list items or cells. It still checks row order, header cells, additional paragraphs and the scope and text of each instruction.

Record the deployed Forge candidate separately. Use the [Rovo staging trial](lot-a-rovo-staging.md) to capture consent, identity, Realtime and storage observations. Use [assisted discovery](lot-b-assisted-discovery.md) to record how the passages actually rank in Jira.
