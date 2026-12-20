# Tarnley Freight acceptance data

A fictional parcel carrier whose Jira and Confluence exercise DriftSignal end to end:
seven information systems, five Jira projects, five Confluence spaces and 14 acceptance
scenarios. Every company, person, host and address is invented.

| File | Content |
| --- | --- |
| `world.yaml` | Company, teams, people, systems, flows, projects, spaces and test accounts |
| `scenarios.yaml` | The 14 scenarios: change ticket, pages, locked text, expected outcome |
| `astra-brief.md` | Writing brief for the model that drafts the surrounding content |
| `generated/` | Drafted comments, team tickets, page extras and unrelated pages |
| `assemble.py` | Lints `generated/` and builds `build/corpus.json` |
| `build/corpus.json` | The assembled data set, read by the engine test and the loader |

## Locked text

Ticket summaries, ticket descriptions and scenario page bodies are written by hand to
match the review grammars. The assembly copies them from `scenarios.yaml`; generated
content can only add comments, linked tickets, version history, extra sections where a
page allows them, and unrelated pages. The lint rejects generated text that reuses a
scenario's routes, settings, signal names or reserved headings.

## Checks

```
python3 data/tarnley/assemble.py
npm run test:tarnley
```

`test:tarnley` runs every scenario through the real resolvers and review engine against a
simulated site, with three accounts: ordinary, finance (reads the restricted FIN space and
project) and restricted (reads Confluence only).

## Inspiration

The structure, not the text, follows public sources: the Apache Software Foundation's
public Jira and Confluence, where design pages and tickets reference each other; the
Public Jira Dataset (Montgomery et al., MSR 2022) for field and link proportions; the
GitLab runbooks for runbook structure; public postmortem collections for incident causes;
and the OpenTelemetry demo for service decomposition and exchanges.
