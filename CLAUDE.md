# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

cmsfree is a backend-less editor for static sites in the Eleventy format (`docs/ELEVENTY.md`). The editor compiles to a small `cms.js` "sleeper" that a site loads on every page but that stays **dormant** until the URL carries `?edit`. In edit mode it loads the site's source files (pages, layouts, data, blocks, `i18n/*.yaml`, `cmsfree.json`) into memory, imports `cms-engine.js` (Eleventy in the browser), renders the **whole site** from those files, swaps the live page's `<body>`, and binds it (edit pencils, editor dialog, Texts panel). Edits autosave in the browser. The site's own build (`scripts/build-11ty.mjs` with `@11ty/eleventy`, e.g. in GitHub Actions) renders and deploys; cmsfree is only the editor.

**Requirements:** Node.js (the samples build with `@11ty/eleventy`). The editor needs a browser with OPFS and `CompressionStream` (all current browsers).

## Commands

- `npm run dev` - builds the samples (`build:samples`), then Vite serves `samples/example-site/dist` at http://localhost:5173. Open `/?edit`. `dev:multilingual` (open `/en/?edit`), `dev:blog`, `dev:unfolding` serve the other samples. The dev plugin swaps any `<script src="…cms.js">` for `src/cms.ts` (hot reload), serves `/@fs/…/src/eleventy/browser.ts` as the engine and compiles `src/sw.ts` for any `…/cms-sw.js` request. The editor has no dev shortcut: it pulls the site files from GitHub (settings via ⚙) and shows every button, as on a real site.
- `npm run build` - `dist/cms.js` (IIFE of `src/cms.ts`) and `dist/cms-engine.js` (`vite build --mode engine`, ES module of `src/eleventy/browser.ts`, about 290 KB gzip) and `dist/cms-sw.js` (`vite build --mode sw`, the preview service worker from `src/sw.ts`). Sites copy all three into `static/`. Run it before `build:samples` if you want the built files in the samples.
- `npm run build:samples` - `scripts/build-11ty-samples.mjs`: builds every `samples/*` with a `cmsfree.json` into `<sample>/dist` (`scripts/build-11ty.mjs`) and copies `dist/cms.js`, `dist/cms-engine.js` and `dist/cms-sw.js` next to the pages if present.
- `npm run preview` - serve `samples/example-site/dist` on a plain static server (port 4173).

There is no test framework, no tsconfig and no lint/format script. Formatting is `.prettierrc` (no semicolons, single quotes, trailing commas, width 200).

## Architecture

### Format and rendering

See `docs/ELEVENTY.md` for the site layout and template API (Liquid shortcodes `cms_block`, `cms_items`, `cms_text`, `cms_page`, `cms_field`, `cms_list`/`cms_end`, filters `t` and `rel`). `src/eleventy/site.ts` (`configureSite`: virtual templates from the file map, the shortcodes and filters) is shared by the browser engine (`src/eleventy/browser.ts`, `@11ty/client`, imported by `src/live.ts` only in edit mode) and the Node build (`scripts/build-11ty.mjs`, `@11ty/eleventy`), so the editor shows what the build deploys. Both Eleventy packages are pinned to 4.0.0-alpha.12. The engine build needs `esbuild.keepNames` (Eleventy checks `constructor.name`); dev excludes `@11ty/client` from pre-bundling for the same reason.

The shortcodes wrap editable output in comments: `<!--cms:KEY-->…<!--/cms-->`. KEY is `NAME.md`, `NAME.md:items`, a string key, a **page key** (`content/posts/x.md` = the page body, `content/posts/x.md#title` = a front-matter field, the real file path: `isPageKey`, `splitPageKey`), a **list key** (`content/posts/`, root `content/`, from `cms_list` … `cms_end`, never rendered: `isListKey`) or `page:<path>` (a whole file edited as text, opened from the Texts panel). Blocks have no fallback (a missing block fails the build); a string missing in a page's language falls back to the default language (`defaultLang` in `cmsfree.json`).

`src/format.ts` is **pure** (no DOM, no storage): marked rendering (`renderBlock`, `renderItems`; `new Marked({ gfm: true })`, `parse().trim()`, split at `### `), `escapeHtml`, key and marker helpers, the small i18n yaml parser (`parseStrings`) and `setString` (replaces a key's line in place), front matter (`splitFrontMatter`, `getField`, `setField`: flat YAML lines only, other lines byte for byte), `slugify`, `isPageFile`, `blockFile`, `blobSha`, `SITE_CONFIG` (`cmsfree.json`), `isSitePath` (the editable file set: `cmsfree.json`, `content/**/*.{md,liquid,html,json}`, `layouts/**/*.{liquid,html}`, `data/*.json`, `i18n/*.ya?ml`) and `SITE_ROOTS` (what a pull replaces).

### Storage

The browser is the only storage. OPFS `sites/<owner>__<repo>__<branch>/` holds the site files and `.cmsfree/meta.json` (the **base**: `{commit, tree, files: {path: blobSha}}` from the last pull/publish). Boot: no meta -> pull; else if the branch head differs from the base commit -> pull silently when nothing is unpublished, otherwise set `state.remoteChanged` (orange ↓ plus a status note). `changedFiles` returns files whose git blob SHA differs from the base, plus deletions (`deleted: true`: in the base, missing from the model; `store.deleteFile`). `checkRemote` in `cms.ts` polls the head every 60 s with a token (5 min without) and on tab focus. **Pull** (↓, `runPull`): fetch the head; unpublished edits to files GitHub did not change are kept, a file changed on both sides asks (`confirm()`: take GitHub's version or cancel). `gh()` fetches with `cache: 'no-store'` (GitHub sends max-age=60). Pull replaces the local site files entirely (`SITE_ROOTS`). Only `isSitePath` files are pulled, compared and published. **Push** (↑, `runPublish` in `cms.ts`): flush, changed files; if the head moved, a changed or deleted path whose head SHA differs from the base SHA is a conflict (a delete of a file already gone is dropped); otherwise blobs (none for deletes) -> tree (`base_tree`, deletes are `sha: null` entries) -> commit -> `PATCH ref` with `force:false`; update meta; poll `actions/runs?head_sha=` every 5 s. The site can sit in a repo folder (setting `subdir`, "Site folder"): `github.ts` maps repo paths `<subdir>/<site path>` to site paths on read and back on publish, so OPFS, the model and meta only hold site paths. A non-empty subdir is appended to the OPFS folder name.

A pull keeps a local delete unless GitHub changed that file (then it asks). The source .zip and the build mirror follow the model, so deletes show there too.

**Download .zip** (settings dialog, `downloadZip` in `cms.ts`, writer in `zip.ts`): flush, then the model files at their repo paths (`toRepoPath`, so it unpacks over a clone), unpublished edits included, `.cmsfree/meta.json` left out; deflate via `CompressionStream('deflate-raw')` (a file deflate does not shrink is stored), no library; `zip()` takes text or bytes.

**Build on disk and ⤓ Download the site**: after every successful live build `build.ts` `saveBuild` mirrors the pages into OPFS `.cmsfree/build/` (paths as `scripts/build-11ty.mjs` writes them; only changed pages, removed pages deleted, writes serialised, not awaited by the page swap). `.cmsfree` is never pulled, compared, published or in the source zip (the model only loads `content/ i18n/ layouts/ data/ cmsfree.json`). The bar's ⤓ (`downloadSite` in `cms.ts`, `barActions.onDownloadSite`): flush, fresh `liveRender()` (a template error stops it), read `.cmsfree/build/`, add `static/` from the branch head (`fetchStatic` in `github.ts`: recursive tree, blobs as bytes, paths relative to `static/`; built pages win a clash) and download `<repo>-site-<date>.zip`. Without complete settings, or if GitHub fails, it zips the pages only and says so in the status line.

**Local preview** (bar button Preview, `runPreview` in `cms.ts`, `preview.ts`, `sw.ts`): flush, fresh `liveRender()`, wait for `buildWritten()`, register `<siteBase>cms-sw.js?site=<OPFS folder>` with scope `siteBase()` (folder of cms.js, `/` in dev), then navigate to the shown page (`cms-url` mapped onto the base) without `?edit`. The worker serves GET requests under its scope from OPFS `sites/<site>/.cmsfree/build/` (`/x/` -> `x/index.html`, `/x` also tries `x/index.html`), read on every request so later edits show on reload; anything else (static/, cms.js) goes to the network. A site's own service worker at the same scope would be replaced. In view mode `inPreview()` (the page's controller is `cms-sw.js`) shows a badge (Edit, Exit = unregister + reload) instead of the re-entry pencil. The site must serve `cms-sw.js` next to cms.js at the site root (a worker cannot control pages above its own folder).

Site identity: owner/repo are detected on `*.github.io`, otherwise set in the settings dialog. Settings (owner, repo, branch, subdir, token) live in localStorage `cmsfree:github:<host><folder of cms.js>` (`siteKey`: several sites on one origin, e.g. the samples on github.io, keep their own settings; the old key `<host[/repo]>` is read as a fallback). Without a token, pull and ⤓ read file contents from raw.githubusercontent.com at the commit (`blobBytes`), so only the ref, commit and tree calls count against the 60 unauthenticated API calls per hour. `checkSettings` (`github.ts`) checks them on GitHub (repo, token, branch, `cmsfree.json` in the site folder, content files) when the dialog saves and when a setup link is opened; problems mark the dialog fields. A pull without `cmsfree.json` in the site folder fails (`NoSiteError`) instead of returning nothing.

Setup link: the settings dialog builds `<page>?edit#cmsfree=<base64url JSON of owner, repo, branch, subdir, token>` ("Copy setup link"). On boot `importSetupLink()` stores those settings for the site, checks them on GitHub (problems open the settings dialog) and strips the fragment from the address bar and history. The fragment never reaches a server, but base64 is not encryption: the link is as secret as the token.

### Editing on the page

`store.ts` `detectSite()` reads `cmsfree.json` into `state.langs` (`languages`, [] on a one-language site) and `state.defaultLang` (`defaultLang`, else the first language, else `en`). `live.ts` `liveRender()` builds all pages from the model, picks the page for `location.pathname`, swaps `<body>` (cmsfree's own `cms-` elements stay), `<title>` and `<html lang>`, and reports template errors in the status line (the current page stays). `page.ts` then pairs `cms:KEY` comments with the next `/cms` comment of the same parent (a range) and builds the pencils (absolutely positioned overlay). The page language (`initLang`) is the rendered `<html lang>` if it is in `state.langs`, else the default language. Paths: `blockPath(lang, name)` (`NAME.md` in the default language, `NAME.<lang>.md` in another) and `stringsPath(lang)` in `store.ts`. Lookup of a key (`lookup` in `page.ts`): a `page:` key is the whole file (no fallback); blocks only in the page's language; strings in the page's language, then the default language. Edits always write into the page's own language. Edits go through `store.setFile()` -> autosave after 1 s (only changed files) and `renderAll()` (a full live render and rebind; the swap leaves cmsfree's own nodes, an open `<dialog>` included, in place). Double-click inside any range opens its editor `<dialog>` (page keys open the page editor of `pages.ts`); a single click on a link inside a range navigates after `NAV_DELAY`, so the second click of a double-click edits instead. List ranges (`cms_list`) are skipped by pencils and `rangeAt`; each gets a ＋ New button (`openNewPage`) and each item (the elements between the markers; its file is the first page key inside) a ✎ (page editor) and a 🗑 (`deletePage`; Undo via `restorePage` while the page is open).

**`?cms-url=<site path>`** (edit mode): `liveRender` shows that page of the in-memory build instead of the page `location.pathname` serves (`pageAt`, `entryPage`, `urlOfFile` in `live.ts`), so a new, not yet deployed page can be viewed; a `<base>` points at the shown page. `keepEditInLinks` rewrites every link to a page of the build to `<location.pathname>?edit&cms-url=<target>` (never depends on what is deployed); `viewUrl` does the same without reload (＋ New, Pages > View). The page editor and the Pages panel apply changes with a debounce and the page behind the dialog is the preview. The Texts panel lists the page's blocks, every other source file (pages, layouts, data, `cmsfree.json`) and the strings. Links to other pages keep `?edit` (`keepEditInLinks`). `beforeunload` warns only while a save is pending.

### Module boundaries

- `state.ts` imports nothing: shared singleton, model `Map<path, text>`, types, constants.
- `disk.ts`: OPFS root, raw read/write/list/remove relative to `state.root`.
- `preview.ts`: registers/unregisters the preview worker, view-mode preview badge.
- `sw.ts`: the preview service worker (self-contained, no imports; built separately as `cms-sw.js`).
- `zip.ts`: .zip writer (text or bytes) + download (no storage access).
- `build.ts`: mirrors the live build into OPFS `.cmsfree/build/` (uses `disk.ts`).
- `format.ts`: pure (above).
- `store.ts`: load model, language detection, file paths, autosave, base comparison, status line.
- `github.ts`: settings + dialog, `gh()`, pull, publish, build polling. No storage access; callers pass data in and out.
- `live.ts`: loads `cms-engine.js`, renders the whole site from the model, swaps the page body.
- `eleventy/site.ts`: the site setup shared by browser and Node; `eleventy/browser.ts`: the browser engine entry.
- `page.ts`: marker ranges, pencils, list buttons, block/string/file editor, Texts panel, re-render, links (`cms-url`).
- `pages.ts`: page editor dialog, Pages panel, create/delete/restore. Gets `onChange` (re-render) and `onView` callbacks from `page.ts` (`PageHooks`).
- `chrome.ts`: injected `cms-` CSS (sites ship no cms CSS), bar, dialog helper, launcher, edit-mode entry/exit. It gets its button handlers through the injected `barActions` object so it never imports store/github/page.
- `cms.ts`: boot and wiring (settings, pull/resync, publish, zip download).

## Code style

- Codified in `.prettierrc`. English identifiers and comments.
- The engine is content-agnostic: `src/` must never hardcode anything about a specific site. `samples/*` are sample data, not part of the engine.
