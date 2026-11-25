# DriftSignal local Codex handoff

## Start a session

In the existing private Windows checkout, verify branch and local changes before advancing the reference. The published working branch is `feature/lot-b-sync-4ea3c8d`.

```powershell
git status --short --branch
if ((git branch --show-current) -ne 'feature/lot-b-sync-4ea3c8d') {
    throw 'Switch to the DriftSignal working branch before pulling.'
}
git pull --ff-only origin feature/lot-b-sync-4ea3c8d
if ($LASTEXITCODE -ne 0) { throw 'Review Git status before continuing.' }
git log -1 --oneline
& ..\Start-DriftSignal-Codex.cmd
```

Run the pull from the named branch after inspecting the worktree. The existing launcher starts Codex with Node 24 and Git Bash. The current local setup uses GPT-6.2-Sol Medium. Keep tool installation, hook trust and OAuth credentials in the user's local environment. For project validation open a separate PowerShell with `fnm use 22.23.5` and follow [AGENTS.md](../AGENTS.md).

Start the first conversation with this prompt.

> Lis `AGENTS.md`, `PROJECT_STATE.md` et la section « Atlassian readiness » de `docs/local-codex-handoff.md`. Vérifie la branche et le SHA et fais le contrôle Atlassian en lecture seule. Si tu as besoin de ma connexion, lance le flux OAuth local prévu par le guide. Donne les résultats et les blocages factuels. Reprends ensuite l’étude du classement documentaire A01 sur les fixtures au même budget de lecture. Applique les règles de revue lorsque la portée l’exige.

## Atlassian readiness

The repository configures the [official Atlassian Rovo MCP endpoint](https://developer.atlassian.com/cloud/rovo-mcp/guides/getting-started/) under `atlassian`. The project needs Jira and Confluence capabilities, including their own access rules. The [Atlassian tool catalog](https://developer.atlassian.com/cloud/rovo-mcp/guides/supported-tools/) describes primary and discoverable functions. Available operations depend on the signed-in account, site, organization policy and tool grants.

From the trusted checkout, run `codex.cmd mcp list` in a terminal where the same Codex installation as the launcher is available. The project settings take effect in a trusted checkout. If the standalone CLI does not list `atlassian`, register the same endpoint in the local user profile once.

```powershell
codex.cmd mcp add atlassian --url https://mcp.atlassian.com/v2/mcp
```

If the URL is configured and OAuth is still pending, start the login. Authorize the same Atlassian account used for the synthetic staging project. Restart the Codex session after login and check `/mcp` in the session opened by the launcher.

```powershell
codex.cmd mcp login atlassian
codex.cmd mcp list
```

For a Codex executable installation, use `codex` in place of `codex.cmd`. The connection uses Atlassian's browser OAuth flow. Record an authorization error with its message redacted as needed, then inspect account, tenant and MCP permissions. [Codex MCP configuration](https://developers.openai.com/codex/mcp/) · [Atlassian authorization](https://developer.atlassian.com/cloud/rovo-mcp/guides/authentication-and-authorization/)

Use the following as the acceptance check in a restarted local session. The operator's request authorizes only these reads. Record a compact result for each row. Omit the account ID, email, credentials and page body from the report.

| Capability | Read-only check | Expected evidence |
| --- | --- | --- |
| Identity and site | Call `atlassianUserInfo` and `getAccessibleAtlassianResources`. Use the test site `one-atlas-mezt.atlassian.net` returned by the server. | Intended account and site. |
| Jira | Read `DSSTG-1` with `getJiraIssue`, then use `searchJiraIssuesUsingJql` with `key = DSSTG-1` and a limit of one. | Both calls return `DSSTG-1`. |
| Confluence | Use `searchConfluence` with `type = page AND space = "DSSTG" AND title ~ "Rapprochement"`. Match the exact title **Rapprochement de fin de journée**, then use `getConfluenceContent` with `detail=full` to read its current body and version. | Exact title, a readable body and a published version. |
| Write tools | Use the tool listing or `discover` for Jira and Confluence updates as needed. Invoke a write only for a separately authorized change. | Tool availability and scope, with write execution pending the actual task. |
| Forge CLI | In the Node 22 terminal run `forge.cmd whoami` and inspect `forge.cmd install list` when testing staging. | Intended developer identity and installation state. Follow the [Forge login guide](https://developer.atlassian.com/platform/forge/cli-reference/login/) if the CLI has no session. |
| In-product Rovo | With explicit staging authorization, use the installed Jira panel to verify the two-account receipt below. | Consent, source versions and persistence evidenced in Jira. |

At handoff the Work connector found the site, returned `DSSTG-1` by GET and JQL, found the Confluence guide in CQL, and read its current version. This is a comparator for the local run. A successful MCP connection establishes access to its available tools under the current Atlassian identity. The Forge developer session and Jira panel are separate acceptance checks.

## Product and release gates

The intended user is a production engineer reviewing a change and asking which operational instructions need attention. Preserve the evidence chain from the Jira change to the relevant Confluence passage, the human decision and the recheck of the published version. Generalize across production changes using measured errors.

| Stage | Work and passage criteria |
| --- | --- |
| A and B staging receipt | Use A-CAL-1, 12 synthetic tickets and 40 pages. Confirm 40/40 reads for A and 39/40 for B with the restricted procedure absent from B's report. Verify cancellation with zero writes, one exact draft after explicit consent and reload, and refusal for stale or inaccessible sources. Run Dispatch as the endpoint control and Agate as the first full batch loop through the catalogue to the guide. Preserve the exported file ID instruction. Ask about completion when the Jira ticket gives only the batch start. |
| B reserved evaluation | After receipt, run the 18 held-out cases. Compare against matching sources, rights and budgets. Initial gates are at least 8/10 accessible target passages in the top three, at least 5/6 usable proposals, zero unjustified replacements, zero disclosure and zero closure without proof. |
| C generalization | Run the 24 held-out cases on new services. Diagnose losses separately at extraction, discovery, read, post-read ranking and decision. Preserve safeguards from B. |
| D and E | Measure decision coverage and documentation alignment per service and environment separately. Use repeated pilot errors to prioritize extensions. |

The [staging corpus instructions](lot-b-staging-corpus.md), [Rovo staging verification](lot-a-rovo-staging.md), [Lot B cases](lot-b-assisted-discovery.md), and [A01 ranking contract](discovery-engine-spec-v1.0-amendment-a01.md) provide detailed procedures. Keep captures, site mapping files, user identities and held-out answers in private project storage outside the repo. The checked-in fixtures represent calibration scenarios.

## Consultant reviews

- **Technical.** Request a second review when tenant authorization, source versions, consent or architecture changes. Share the branch and SHA, expected invariant, diff, targeted regression and observed before/after. Ask for blockers with evidence and remaining live checks.
- **Strategic.** Ask for a decision when a measured problem changes product priorities, the acceptance threshold or the intended users. Share the scenario, evidence, scope options and tradeoffs. Get the user's approval before sending material outside the working session.
