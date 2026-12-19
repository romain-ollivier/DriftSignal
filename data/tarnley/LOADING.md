# Loading the Tarnley Freight data set

How to put `build/corpus.json` on an Atlassian site, and how to package it for judges.
The loader is a one-off tool: keep it outside the Forge app, keep site URLs and tokens out
of the repository, and get the site owner's approval before the first write.

## What gets created

| Product | Keys | Notes |
| --- | --- | --- |
| Jira projects | CHG, ORD, LOG, PLAT, FIN | Company-managed. FIN is browsable by the `finance` group only. |
| Confluence spaces | OPS, ARCH, INC, TEAM, FIN | FIN is viewable by the `finance` group only. |
| Components | One per service named in the tickets | |
| Accounts | ordinary, finance, restricted | See `world.yaml`. The restricted account has Confluence access and no Jira access. |

If a key is already taken on the site, stop and report it. Do not reuse or delete an
existing project or space without the site owner's approval.

## Order

1. Create the projects, spaces, groups and permissions.
2. Create the Confluence pages, then their versions (below). Pages whose `role` is
   `target`, `catalogue`, `decoy` or `context` go under a parent page named after the
   space's purpose; generated pages use their own `parent`.
3. Replace each `{{page:<id>}}` placeholder with a link to the created page, as a
   Confluence page link, in the same update that creates the final version.
4. Create the Jira issues, then their comments and links.
5. Run the checks at the end of this file.

## Pages and versions

- The **current** body of every page is `body` in `corpus.json`. Never edit a scenario
  page's locked text, shown in `locked`.
- Recreate the history from `versions`: create the page at version 1 with the locked body
  alone, then add one version per remaining entry with its `message` as the version
  comment, adding the extra sections in order so the last version equals `body`.
- **S06 is the exception.** Its earlier versions say
  `For the Lille site, use the Heron gateway.` and only its last version has the Kite
  line, because the team updated the page during the cutover.
- Confluence sets creation and edit dates to the load time. Keep the history order; the
  dates in `versions` stay informative.

## Jira issues

- **Scenario tickets** (`scenario` is set): the summary and every description line are
  locked. Write the description as one paragraph per line, with no formatting, links or
  extra lines. Set components and status. Jira can turn the pull request address in
  CHG-2183 into a link: if it does, report it, because the review engine reads links
  differently from text.
- **Other tickets**: `description_html` is plain HTML; convert it to Jira's format.
- **Keys.** Keep the keys from the corpus where the import method allows it (CSV import
  into an empty project with mapped issue keys). Otherwise keep a table from corpus keys
  to site keys and rewrite every key mentioned in comments, links and generated pages.
- **People.** Reporters, assignees and comment authors are fictional. If the site cannot
  hold them as users, attribute everything to the loading account and start each comment
  with the author's name in bold.
- **Dates.** The REST API sets creation dates to the load time. A CSV import can keep
  `created`, `resolved` and comment dates; prefer it for the judges' package.

## Judges' package

Produce, from the loaded site:

- a CSV file per Jira project, importable with the Jira CSV importer, with keys,
  components, status, dates, comments and links;
- an export of each Confluence space;
- a short README: import order, the three accounts to create, which tickets to open for
  the three demo scenarios (S05, S07, S10), and the expected panel result for each of
  the 14 scenarios.

## Checks after loading

For each scenario, with the account named in `expected` in `scenarios.yaml`:

1. Open the change ticket and run **Check runbooks** in the DriftSignal panel.
2. Compare the cards with the expected result.
3. For S01, S05 and S10, take the correction through approval, publication in Confluence
   and confirmation, and check the page byline.
4. With the restricted account, open a verified page: the byline must show no issue key.

`npm run test:tarnley` gives the expected result of every scenario against a simulated
site; a difference on the real site is a finding to report, not something to fix in the
data.
