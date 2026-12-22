# Choose a Tarnley test path

| Goal | Use | Requirements |
| --- | --- | --- |
| Check a complete review | [Quick test](../../docs/JUDGES.md#quick-test) | One page, one issue, a reviewer who can publish |
| Reproduce Lille and Nantes | [Two-team walkthrough](../../docs/JUDGES.md#one-change-two-teams) | Four pages in two spaces, two native links, one issue |
| Evaluate all 14 scenarios locally | [Acceptance tests](../../docs/TESTING.md) | Node.js 22, no site or credentials |
| Explore the full dataset on Cloud | [Tarnley-Freight-Judges.zip](Tarnley-Freight-Judges.zip) | Separate clean site, administrator and test accounts |

## Bulk import is optional

Read the README inside the kit first. Extract the outer ZIP once. Keep the five inner Confluence ZIPs intact. Jira and Confluence assign local identifiers. The sample names are fictional. No credentials, real accounts or tenant exports are required.

1. Choose empty destinations. Give the finance group exclusive access to both FIN destinations before loading them. Skip those two imports and the finance scenario if you cannot ensure isolation.
2. Import OPS first. Link the three catalogues to the new OPS pages using the kit's offline helper before importing ARCH, or edit the links manually after import. Load TEAM, INC and then FIN if isolated. Open each published link and check the title.
3. Import the Jira CSVs in the order shown in the kit. Map Summary, Description, Labels and Comment. Leave Source key unmapped to avoid overwriting existing issues. Jira may attribute comments to Anonymous. Find the new issues by summary.
4. Sign in as the ordinary reviewer. Search Confluence for `pick-pack` and `payment-gateway`. Find both Pick-pack catalogues in ARCH and **Card authorization operations** in OPS. If those pages are missing, postpone the affected tests. Do not duplicate imports.
5. Compare the 14 results in the kit README with the cards you see. Test the settlement guide as both an ordinary and a finance reviewer. After confirming a public guide, open it as a Confluence-only reader and check that the issue key is absent.

Bulk HTML imports can leave pages outside the search index for hours. Direct page access alone does not establish search coverage. The kit contains original page bodies. Prior approvals, page history, permissions and confirmed bylines do not move with an import. Expect the original Lyon guide to need an update even if a demonstration shows an already verified version.
