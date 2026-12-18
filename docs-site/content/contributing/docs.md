---
title: "Writing these docs"
description: "How this site is built, previewed and published."
---

# Writing these docs

This site is built with [docmd](https://docmd.io) from Markdown in `docs-site/content`, and published to GitHub Pages by GitHub Actions whenever `docs-site/` changes on `main`.

## Preview while writing

```bash
cd docs-site
npm install
npm run dev        # live preview
```

Check the whole site, including links and anchors, before you push:

```bash
npm run build
npm run validate
```

## Where things are

| Path | What |
|---|---|
| `docs-site/content/` | The pages, one Markdown file each |
| `docs-site/docmd.config.json` | Title, theme and the **sidebar navigation** |
| `docs-site/assets/` | Logo, brand styles and screenshots |

A new page must be added to `navigation` in `docmd.config.json` to appear in the sidebar.

## Style

* Write for a church staff member, not a developer. Say what to click, then why.
* Use the same labels as the interface, in bold: **Settings → Members**.
* Prefer short steps. Use `::: steps` for procedures and `::: callout` for tips and warnings.
* Link to related pages rather than repeating them.
* Keep screenshots current; see below.

## Screenshots

The screenshots come from a demo church so nothing real is shown. To regenerate them:

::: steps
1. Start an empty server on a spare port and seed it:

   ```bash
   PORT=8082 npm run dev:server -w @churchscreens/server
   SEED_URL=http://localhost:8082 npm run seed -w @churchscreens/server
   ```

2. Capture them:

   ```bash
   node tools/docs-shots.mjs http://localhost:8082 docs-site/assets/img
   ```
:::

The script logs in as the demo owner, uses a 1280 × 800 light-theme window, and saves compact PNGs.

## Publishing

On every push to `main` that changes `docs-site/**`, the **Docs** workflow builds the site and deploys it. The repository's **Settings → Pages → Source** must be set to **GitHub Actions** (once).
