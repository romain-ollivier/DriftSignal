# Security and responsible reporting

If you suspect a privacy or security issue, [email the maintainer privately](mailto:romain.r.ollivier@gmail.com). Include the app version, a minimal example with synthetic data, the roles involved and the expected and observed behavior. Keep credentials, account identifiers, site links, signed installation links and real page content out of public issues and logs.

## Boundaries to preserve

- **Atlassian access.** Read Jira and Confluence through `api.asUser()`. Resolve a page ID against the product API. Never fetch an arbitrary URL from a ticket, page or agent message. Treat search hits as candidates until the page can be read.
- **Review authority.** Use the Forge invocation identity, a server-issued selection and fresh product reads. A draft belongs to one account and installation. A change to a source version requires a fresh check, except when explicitly checking a newer publication.
- **Page readers.** A verified page has a shared status. Its issue key requires a separate Jira read. Withhold the status when the current Confluence page cannot be established.
- **Model and Rovo.** Treat input text and proposals as untrusted. Recheck quotes, scope and protected instructions. The agent can return a draft to the panel. Only a reviewer can approve it and only a Confluence editor can publish.
- **Storage.** New installations use the Forge secret store for the review key. Existing installations can keep their previous KVS key across upgrades. Never print, export or rotate the key as part of routine maintenance. Keep the installation and user separation tests when changing storage.
- **Cost.** New Forge LLM calls must reserve a create-only slot for the installation and UTC day. The counter provides a starting point. Contention or a storage outage can temporarily reduce usable capacity. An attempted call consumes its reservation even if the model times out.

## Release checks

Use Node.js 22 and install both lockfiles. Run the [test suites](docs/TESTING.md), then run both audits.

```bash
npm audit
npm audit --prefix static/app
```

The UI pins a transitive `prosemirror-view` patch because the editor packages in Forge Bridge pin an older version. Revisit the override when upgrading Bridge. Recheck the Custom UI build and the Rovo handoff after any Bridge update.

Before an authorized release, run authenticated Forge lint and verify on a test installation. Check a fresh installation and an upgrade with a saved draft, a reviewer who loses access, a Confluence-only reader and a user who can open the linked Jira issue. Verify the supported AI model, the daily allowance and the behavior after an edit. Browser tests substitute platform APIs and cannot establish tenant configuration or real model output.

[Privacy and retention](PRIVACY.md) · [Manifest](manifest.yml)
