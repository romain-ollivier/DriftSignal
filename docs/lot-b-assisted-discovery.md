# Lot B assisted discovery preview

Open **Investigate documentation** on an ordinary Jira ticket in Forge staging. Set `DRIFTSIGNAL_DISCOVERY_MODEL` to the model ID validated on that installation, then deploy the candidate to staging. The model selects full Jira source lines and proposes literal search terms or aliases. Forge verifies the quotes and builds CQL. The panel displays the current page version and a short excerpt after an authorized read.

The staging setting makes this a read-only preview. Clear it and redeploy staging for the [Lot A Rovo trial](lot-a-rovo-staging.md). Dedicated DSBENCH tickets still use the scoped B1 investigation and the historical diagnostics remain available.

Per ticket, the preview allows one model attempt with at most 16 Jira excerpts and 650 output tokens. The request has an eight-second wait limit. When assistance is unavailable, structured search remains available. Retrieval runs at most four CQL searches with 20 results each and ten body requests, including a possible catalogue hop. Two Jira direct link resolutions may feed the same body budget. The final read slot can follow one catalogue link, or go to the next search result when no usable link is found.

Start with published synthetic pages and record the Jira updated timestamp, catalogue version and guide version when running on the tenant. For Agate, add a numeric, same-site page link inside the catalogue paragraph in the A-CAL-1 source bundle. This preview reads catalogue links in paragraphs with explicit page URLs. Title-only Confluence links, dynamic inclusions and complete passage classification require further work.

| Case | Evidence to observe |
| --- | --- |
| Narrative archive endpoint | The model selects the Jira line about the overlap, and a grounded term retrieves the published guide. The excerpt still shows the uncertainty about when the old route will be disabled. |
| Agate handoff | The initial search retrieves the catalogue. One authorized GET reads the downstream runbook. The panel shows the catalogue citation, both page versions and the current timed instruction. |
| Forbidden or unpublished source | The relation appears only after both source bodies are authorized and published. The report gives a general incomplete result if the destination read fails. |

Run `npm test`, `npm run build` and `npm run benchmark:synthetic` with Node 22. The assisted discovery tests exercise A-CAL-1 with a substituted model and Confluence gateway. Verify the selected Forge model and the actual page link representation during the tenant run. The [configured Rovo trial](lot-a-rovo-staging.md#check-the-published-page-from-a-confirmed-draft) exercises the published-page recheck. A Rovo proposal that relies on the full catalogue proof chain still needs its own source reauthorization.
