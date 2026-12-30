# Formward documentation

The [Formward documentation](https://formward.eu/docs) explains how to collect submissions, upload files and connect your forms to other services. Start with the [quickstart](https://formward.eu/docs) or use the references below.

## Getting started

- [Quickstart](index.mdx)
- [Hosted forms](hosted-forms.mdx)
- [Special fields](fields.mdx)
- [File uploads](file-uploads.mdx)
- [Formbutton](formbutton.mdx)
- [Images, logos & assets](assets.mdx)
- [Migrating to Formward](migrate.mdx)

## Handling submissions

- [AJAX submissions](ajax.mdx)
- [Responses & redirects](responses.mdx)
- [Spam filtering](spam.mdx)
- [Webhooks](webhooks.mdx)
- [Export your data](export.mdx)

## API reference

- [REST API](api.mdx)
- [Ingest contract](ingest.mdx)
- [Ingest OpenAPI fragment](openapi.mdx)

## AI and automation

- [AI agents (MCP)](agents.mdx)
- [AI features](ai.mdx)

## Source

The source of truth is [formward.eu/docs](https://formward.eu/docs). Edit the guides on the website. Changes made directly to the mirrored MDX files may be overwritten.

[Sync public documentation](https://github.com/Formward/docs/actions/workflows/sync.yml) checks for a successful website release every 15 minutes. GitHub may delay scheduled runs. The workflow reads the listed guides anonymously, validates the entire set and commits only changed MDX files together. It has no access to the application repository. If a guide is missing or the release changes mid-run, the workflow stops and retries on a later check.

For a new, renamed or removed guide, review the page list in [docs.json](docs.json) and update the corresponding MDX files and links here in one pull request. The sync never adds or deletes paths automatically.

To preview changes, choose **Run workflow** on `main` and leave **Publish changed pages from the verified release** unchecked. Check it to retry a verified release manually.
