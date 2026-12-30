# Formward documentation

The [Formward documentation](https://formward.eu/docs) explains how to collect submissions, upload files and connect your forms to other services. Start with the [quickstart](https://formward.eu/docs) or use the references below.

<!-- guides:start -->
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
<!-- guides:end -->

## Source

The source of truth is [formward.eu/docs](https://formward.eu/docs). Edit the guides on the website. Changes made directly to the mirrored MDX files may be overwritten.

After a successful website release, [Sync public documentation](https://github.com/Formward/docs/actions/workflows/sync.yml) reads the published guides anonymously. A daily check catches missed notifications. The workflow has no access to the application repository.

Add a new guide to the public documentation menu. The sync checks that the desktop and mobile menus agree on every page, then updates the MDX files, [Docs7 navigation](docs.json) and this index in one commit. New guides appear under **Additional guides**. You can move them into an existing group in `docs.json`.

The sync stops if a listed page disappears or the release changes during collection. Review removals and renames in a pull request. The automation never deletes files.

To preview changes, choose **Run workflow** on `main` and leave **Publish changed pages from the verified release** unchecked. Check it to retry a verified release manually.
