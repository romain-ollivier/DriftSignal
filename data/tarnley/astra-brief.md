# Writing brief for the Tarnley Freight data set

You are writing the realistic content of a fictional company's Jira and Confluence. The
company, its systems and its people are described in `world.yaml`. Fourteen acceptance
scenarios are described in `scenarios.yaml`.

The scenarios contain **locked** text: ticket summaries, ticket descriptions and page
bodies. That text is written to match a review engine exactly. You never retype it and
never paraphrase it. You write everything around it.

## What you write

| Batch | Content | Output |
| --- | --- | --- |
| 1 | For each of the 14 scenarios: reporter, assignee, labels, 2 to 4 comments, 1 or 2 linked team tickets, version history of each scenario page, and extra sections on pages marked `extras: allowed` | `scenarios/<scenario id>.json` |
| 2 | The linked team tickets named in batch 1, and 10 unrelated tickets across CHG, ORD, LOG and PLAT | `tickets/<key>.json` |
| 3 | About 45 pages that are not part of a scenario: one overview per system in ARCH, the service catalogue index, two architecture decisions, three postmortems and the incident register in INC, on-call rotation, release checklist and rollback policy in OPS, meeting notes, onboarding, drafts and archives in TEAM, and a finance controls page in FIN | `pages/<page id>.json` |

## Rules

1. **Never touch locked text.** Do not output a summary or description for a scenario
   ticket, or a body for a scenario page. The assembly script copies them from
   `scenarios.yaml`.
2. **Forbidden words.** Text on a scenario ticket or page must not contain any word in
   that page's `forbidden` list. No text anywhere may contain:
   - an API path (anything starting with `/` followed by letters);
   - a clock time (`02:10`, `18h30`), except in comments, meeting notes and postmortems;
   - the names Kite, Heron, Cobalt, Amber, Ash, Birch, Slate, Flint, Stock Count Closed,
     `split_checkout`, or the words compact profile and standard profile;
   - a line that starts with `Service:`, `Environment:`, `Deployment status:`,
     `Old endpoint:` or `New endpoint:`;
   - a heading named Normal operations, Normal recovery, Downstream consumers,
     Reversal drill, Manual recovery, Production or Staging.
3. **No invented facts about the scenario.** Comments may discuss why and how a change
   was made. They must not state a new time, threshold, version, route or setting, and
   must not contradict the locked description. Comments are free to mention dates,
   people, tests and ticket keys.
4. **People and names.** Use only the people in `world.yaml`. No real company, product,
   brand or person. Hosts end in `.tarnley.internal`, public addresses in
   `tarnley.example`, and IP addresses come from 192.0.2.0/24, 198.51.100.0/24 or
   203.0.113.0/24.
5. **Dates.** Everything happens between 2 November and 18 December 2026. Comments come
   after the ticket's creation date and before its resolution date when it has one.
6. **English only.** Write like an operations team: short sentences, imperative steps,
   few adjectives, occasional abbreviations (ETA, P1, on-call), no marketing tone.
7. **Format.** Page content is Confluence storage HTML using only `p`, `h2`, `h3`, `ul`,
   `ol`, `li`, `table`, `tbody`, `tr`, `th`, `td`, `strong`, `em` and `code`. No links,
   macros, images or inline styles. Return valid JSON only, one object per file.

## Shapes

### `scenarios/S01.json`

```json
{
  "scenario": "S01",
  "ticket": {
    "reporter": "Nadia Ferreira",
    "assignee": "Nadia Ferreira",
    "labels": ["payments", "cutover"],
    "comments": [
      { "author": "Joss Whitfield", "created": "2026-11-17T09:40:00Z", "body": "Approved for the Tuesday window." }
    ],
    "links": [{ "type": "is implemented by", "key": "ORD-1187", "summary": "Call the processor v2 authorization API" }]
  },
  "pages": {
    "s01-runbook": {
      "author": "Nadia Ferreira",
      "created": "2026-03-04",
      "versions": [
        { "date": "2026-03-04", "author": "Nadia Ferreira", "message": "First version" },
        { "date": "2026-06-18", "author": "Teodor Lindqvist", "message": "Add the alert table" }
      ],
      "before": [],
      "after": [
        { "heading": "Alerts", "html": "<table><tbody><tr><th>Alert</th><th>First action</th></tr>...</tbody></table>" }
      ]
    }
  }
}
```

`before` sections are placed above the locked body and `after` sections below it. Leave
both empty for pages marked `extras: forbidden`, and give such pages a version history
only. The last version in the history is the current page.

### `tickets/ORD-1187.json`

```json
{
  "key": "ORD-1187", "project": "ORD", "type": "Story", "status": "Done",
  "summary": "Call the processor v2 authorization API",
  "reporter": "Teodor Lindqvist", "assignee": "Pavel Novotny",
  "created": "2026-11-09T10:12:00Z", "resolved": "2026-11-20T16:03:00Z",
  "components": ["payment-gateway"], "labels": ["payments"],
  "description": "<p>...</p>",
  "comments": [{ "author": "...", "created": "...", "body": "..." }],
  "links": [{ "type": "relates to", "key": "CHG-2104" }]
}
```

### `pages/arch-commerce-overview.json`

```json
{
  "id": "arch-commerce-overview", "space": "ARCH", "parent": "arch-home",
  "title": "Commerce system overview",
  "author": "Maren Okafor", "created": "2026-02-11",
  "versions": [{ "date": "2026-02-11", "author": "Maren Okafor", "message": "First version" }],
  "body": "<h2>Purpose</h2><p>...</p>"
}
```

## Realism checklist

- Runbook extras look like real runbooks: alert tables, dashboards to watch, escalation
  contacts, capacity notes, known issues with ticket keys.
- Tickets read like real change requests: a little context, a link or two, comments that
  agree, ask or confirm. Some comments are one line.
- About a third of the content has nothing to do with the scenarios.
- Postmortems follow summary, impact, timeline, root cause, actions with owners and
  ticket keys.
