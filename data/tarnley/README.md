# Tarnley Freight acceptance data

Tarnley Freight is a fictional parcel carrier with seven information systems, five Jira projects, five Confluence spaces and 14 acceptance scenarios. Every company, person, host and address is invented.

| File | Content |
| --- | --- |
| `world.yaml` | Company, teams, people, systems, flows, projects, spaces and test accounts |
| `scenarios.yaml` | The 14 scenarios: change ticket, pages, locked text, expected outcome |
| `generated/` | Drafted comments, team tickets, page extras and unrelated pages |
| `assemble.py` | Lints `generated/` and builds `build/corpus.json` |
| `build/corpus.json` | Checked-in fixture used by the Node acceptance suite |
| `search-ranking.json` | Recorded ordering of selected synthetic searches for the acceptance tests |
| [Tarnley-Freight-Judges.zip](Tarnley-Freight-Judges.zip) | Optional portable CSV and HTML dataset with its own guide, three link mappings and all 14 expected results |

Start with the [one-page walkthrough](../../docs/JUDGES.md) or [manual two-team path](../../docs/JUDGES.md#one-change-two-teams). Keep their pages separate from imported copies. See [loading notes](LOADING.md) for indexing and safety checks.

## Locked text

Ticket summaries, ticket descriptions and scenario page bodies are written by hand to
match the review grammars. The assembly copies them from `scenarios.yaml`; generated
content can only add comments, linked tickets, version history, extra sections where a
page allows them, and unrelated pages. The lint rejects generated text that reuses a
scenario's routes, settings, signal names or reserved headings.

## Checks

The committed corpus lets the Node tests run without Python. To regenerate it after a fixture change, use Python 3 with PyYAML installed. Check the diff before committing it and refresh the optional kit if its contents change.

```bash
python3 data/tarnley/assemble.py
git diff --exit-code -- data/tarnley/build/corpus.json
npm run test:tarnley
```

`test:tarnley` runs every scenario through the real resolvers and review engine against a
simulated site, with the ordinary and finance profiles specified in each scenario. The Confluence-only reader is a separate manual byline check.

## Inspiration

The structure, not the text, follows public sources: the Apache Software Foundation's
public Jira and Confluence, where design pages and tickets reference each other, the
Public Jira Dataset (Montgomery et al., MSR 2022) for field and link proportions, the
GitLab runbooks for runbook structure, public postmortem collections for incident causes,
and the OpenTelemetry demo for service decomposition and exchanges.
