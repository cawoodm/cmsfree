# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

cmsfree is a backend-less editor for static sites that are plain Hugo sites (format: `docs/FORMAT.md`). The whole engine compiles to a single self-contained `cms.js` "sleeper" that a site loads on every page but that stays **dormant** until the URL carries `?edit`. In edit mode it loads the site's `content/**/*.md` (blocks and pages) and `i18n/*.yaml` into memory, binds the live page to them (edit pencils, editor dialog, Texts and Pages panels) and autosaves. The site's own build (Hugo, e.g. in GitHub Actions) renders and deploys; cmsfree is only the editor.

**Requirements:** Node.js and Hugo 0.147+ on the PATH (for the examples). The editor needs a browser with OPFS and `CompressionStream` (all current browsers).

## Commands

- `npm run dev` - builds both example sites (`build:examples`), then Vite serves `samples/example-site/dist` (one language) at http://localhost:5173. Open `/?edit`. `npm run dev:multilingual` serves `samples/example-site-multilingual/dist` instead (open `/en/?edit`). The dev plugin swaps any `<script src="…cms.js">` for `src/cms.ts` (hot reload).
- `npm run build` - bundle `src/cms.ts` into one IIFE: `dist/cms.js`. Sites copy it to `static/cms.js`. Run it after changes under `src/` if you want the built file.
- `npm run dev:blog` - builds the examples, then Vite serves `samples/blog/dist` (pages, posts, sections; open `/?edit`).
- `npm run build:examples` - `scripts/build-examples.mjs`: `hugo -s <site> -d <site>/dist --cleanDestinationDir` for the three sample sites, then copies `dist/cms.js` into each output if present. Never `--minify` (it strips the markers).
- `npm run preview` - serve `samples/example-site/dist` on a plain static server (port 4173).

There is no test framework and no lint/format script. Formatting is `.prettierrc` (no semicolons, single quotes, trailing commas, width 200).

## Architecture

### Format and markers

A Hugo site: `layouts/home.html` uses seven partials shipped in `hugo/layouts/_partials/` (`cms-block.html`, `cms-items.html`, `cms-text.html`, `cms-content.html`, `cms-field.html`, `cms-list.html`, `cms-end.html`; sites keep a copy). The site keeps Hugo's default layout (no `contentDir`/`i18nDir`): blocks are `content/blocks/NAME.md` in the default (or only) language and `content/blocks/NAME.<lang>.md` in another (Hugo translation by file name), strings are `i18n/<lang>.yaml`, pages are any `content/**/*.md` (`x.md` / `x.<lang>.md`, YAML front matter). Blocks have no fallback: a block missing in a page's language fails the build (`errorf` in the partials). A string missing in a page's language comes from the default content language (`defaultContentLanguage` in `hugo.toml`), because Hugo's `T` does that; there is no other fallback. The partials wrap editable output in comments: `<!--cms:KEY-->…<!--/cms-->` (KEY is `NAME.md`, `NAME.md:items`, a string key, or a **page key**: `content/…md` is a page body, `content/…md#field` a front-matter field; `isPageKey`/`splitPageKey`, the key is the real file path; a **list key** `content/<folder>/` (`isListKey`, from `cms-list` … `cms-end`) wraps the items of a list of pages and is never rendered). Blocks and page bodies are always wrapped; strings and fields only where `cms-text` / `cms-field` is used (text context; `{{ T "key" }}` in attributes/`<title>` has no marker). `cms.js` finds these ranges on the live page. Rules: `docs/FORMAT.md`.

`src/format.ts` is **pure** (no DOM, no storage): marked rendering, `renderItems`, marker helpers, the small i18n yaml parser, `setString` (replaces a key's line in place), front matter (`splitFrontMatter`, `getField`, `setField`: flat YAML lines only, other lines kept byte for byte; `renderPageBody` drops a `<!--more-->` line), `slugify`, `isSitePath` (the editable file set: `content/**/*.md`, `i18n/*.ya?ml`, `hugo.toml`) and `parseDefaultLang`. Its output must stay identical to the partials' Hugo output: `new Marked({ gfm: true })`, `parse().trim()`, same `### ` split, same `escapeHtml`.

### Storage

The browser is the only storage (5.0 removed folder mode and its File System Access / IndexedDB code). OPFS `sites/<owner>__<repo>__<branch>/` holds the site files (`content/**/*.md`, `i18n/*.yaml`, `hugo.toml`) and `.cmsfree/meta.json` (the **base**: `{commit, tree, files: {path: blobSha}, format}` from the last pull/publish; `format` is `PULL_FORMAT`, and a base from an older format counts as "head moved" so v5 sites pull the page files). Boot: no meta -> pull; else if the branch head differs from the base commit -> pull silently when nothing is unpublished, otherwise set `state.remoteChanged` (orange ↓ plus a status note). `changedFiles` also returns deletions (`deleted: true`: in the base, missing from the model; `store.deleteFile`). `checkRemote` in `cms.ts` polls the head every 60 s with a token (5 min without) and on tab focus. **Pull** (↓, `runPull`): fetch the head; unpublished edits to files GitHub did not change are kept, a file changed on both sides asks (`confirm()`: take GitHub's version or cancel). `gh()` fetches with `cache: 'no-store'` (GitHub sends max-age=60). Pull replaces the local site files entirely (a local delete of a file GitHub did not change stays deleted). Only `isSitePath` files are pulled, compared and published; `hugo.toml` is never changed. **Push** (↑, `runPublish` in `cms.ts`): flush, changed = files whose git blob SHA differs from the base, plus deletions; if the head moved, a changed or deleted path whose head SHA differs from the base SHA is a conflict (a delete of a file already gone is dropped); otherwise blobs (none for deletes) -> tree (`base_tree`, deletes are `sha: null` entries) -> commit -> `PATCH ref` with `force:false`; update meta; poll `actions/runs?head_sha=` every 5 s. The Hugo site can sit in a repo folder (setting `subdir`, "Site folder"): `github.ts` maps repo paths `<subdir>/<site path>` to site paths on read and back on publish, so OPFS, the model and meta only hold site paths. A non-empty subdir is appended to the OPFS folder name.

**Download .zip** (settings dialog, `downloadZip` in `cms.ts`, writer in `zip.ts`): flush, then the model files at their repo paths (`toRepoPath`, so it unpacks over a clone), unpublished edits included, `.cmsfree/meta.json` left out; deflate via `CompressionStream('deflate-raw')`, no library.

Site identity: owner/repo are detected on `*.github.io`, otherwise set in the settings dialog. Settings (owner, repo, branch, subdir, token) live in localStorage `cmsfree:github:<host[/repo]>`. `checkSettings` (`github.ts`) checks them on GitHub (repo, token, branch, `hugo.toml` in the site folder, content files) when the dialog saves and when a setup link is opened; problems mark the dialog fields. A pull without `hugo.toml` in the site folder fails (`NoSiteError`) instead of returning nothing.

Setup link: the settings dialog builds `<page>?edit#cmsfree=<base64url JSON of owner, repo, branch, subdir, token>` ("Copy setup link"). On boot `importSetupLink()` stores those settings for the site, checks them on GitHub (problems open the settings dialog) and strips the fragment from the address bar and history. The fragment never reaches a server, but base64 is not encryption: the link is as secret as the token.

### Editing on the page

`page.ts` pairs `cms:KEY` comments with the next `/cms` comment of the same parent (a range). Block and page-body ranges get a pencil in an absolutely positioned overlay; double-click inside any range (also a page field) opens its editor `<dialog>`; page keys open the page editor of `pages.ts` (fields + body + live preview; after an edit every range of that file is re-rendered). Re-render replaces the nodes between the markers using a `<template>` (so `<li>` parses). `store.ts` `detectSite()` sets `state.langs` (the `[languages.<lang>]` tables of `hugo.toml`; [] on a one-language site) and `state.defaultLang` (from `hugo.toml`, default `en`). The page language (`initLang`) is `<html lang>` if it is in `state.langs`, else the last directory of `location.pathname` if it is in `state.langs`, else the default language. Paths: `blockPath(lang, name)` and `stringsPath(lang)` in `store.ts`. Lookup of a key (`lookup` in `page.ts`): a page key is the whole file `model.get(path)` (no fallback); blocks only in the page's language; strings in the page's language, then the default language. Edits always write into the page's own language. Edits go through `store.setFile()` -> autosave after 1 s (only changed files). `beforeunload` warns only while a save is pending. List ranges (`cms-list`) are skipped by render, pencils and `rangeAt`; their items are the elements between the markers and the item's file is the first page key inside it. Each list gets a ＋ New button (`openNewPage` in `pages.ts`, shares `createPage` with the Pages panel) and each item a 🗑 (`deletePage`, undo via `restorePage` while the page is open). `refreshLists` (after every change, pull and at bind) marks items of deleted files `cms-deleted` and inserts `cms-new` preview items (clones of the first item, marker keys rewritten; links keep the source item's href plus `?cms-preview=<file>`) for page files of the list's folder that are missing from the list and not built yet (not in the base, or not older than the oldest item shown), newest first; it then rebuilds the overlay buttons. A single click on a link inside a range navigates after `NAV_DELAY`. `applyPreviewParam` (in `bindPage`, before the first render) handles `?cms-preview=<file>`: it rewrites the markers of the page's own file (first page body outside a list) to the unpublished file, swaps the title in `document.title` and shows a banner (`showPreviewNotice`), so a preview item's link opens an existing page of the same kind filled with the new file.

### Module boundaries

- `state.ts` imports nothing: shared singleton, model `Map<path, text>`, types, constants.
- `disk.ts`: OPFS root, raw read/write/list/remove relative to `state.root`.
- `zip.ts`: .zip writer + download (no storage access).
- `format.ts`: pure (above).
- `store.ts`: load model, language detection, file paths, autosave, base comparison, status line.
- `github.ts`: settings + dialog, `gh()`, pull, publish, build polling. No storage access; callers pass data in and out.
- `page.ts`: marker ranges, pencils, block/string editor, Texts panel, re-render.
- `pages.ts`: page editor dialog and the Pages panel (list by folder with draft/new/changed badges, Edit, Delete, New page). It gets a re-render callback from `page.ts`.
- `chrome.ts`: injected `cms-` CSS (sites ship no cms CSS), bar, dialog helper, launcher, edit-mode entry/exit. It gets its button handlers through the injected `barActions` object so it never imports store/github/page.
- `cms.ts`: boot and wiring (settings, pull/resync, publish, zip download).

## Code style

- Codified in `.prettierrc`. English identifiers and comments.
- The engine is content-agnostic: `src/` must never hardcode anything about a specific site. `samples/example-site/` and `samples/example-site-multilingual/` are sample data, not part of the engine.
