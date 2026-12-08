# Changelog

## 6.3.0 (2026-12-08)

- **Images.** The bar's **Images** panel uploads (file picker, drag and drop, paste), replaces and deletes images. Uploads are resized in the browser to the sizes in `cmsfree.json` (`images.sizes`, default sm 480, md 960, lg 1600 px; `{ "w", "h" }` crops) and saved as WebP (`static/media/<name>-<size>.webp`), never enlarged, EXIF orientation applied, metadata dropped. SVG uploads are sanitised and kept. No library: the browser's own encoder, so the panel shows in Chrome, Edge and Firefox and is hidden in Safari (which cannot encode WebP).
- `{% cms_image "name", "alt", "size", "sizes" %}` renders `<img>` with `srcset`, `width`/`height` and `?v=<version>`; its pencil replaces the image. `{{ name | cms_img: "lg" }}` gives a URL. `/media/` images in Markdown are made relative to the page.
- `static/media/` is pulled, published (binary blobs), in the source .zip and in ⤓. Unpublished images show in the editor from the browser.
- Block and page editors: **Image…** inserts a Markdown image; a page with an `image:` field gets **Choose…**.
- The example site shows its team picture with `cms_image`.
- `cms.js` grows from 36 to 42 KB gzip.

## 6.2.0 (2026-12-03)

- Settings are stored per site folder (the folder cms.js loads from), so several sites on one origin, such as the samples in one repo on github.io, keep their own repo and Site folder. Settings under the old key are still read.
- Without a token, pull and ⤓ read the files from raw.githubusercontent.com instead of the API, so a public site no longer uses up the 60 unauthenticated API calls per hour.

## 6.1.0 (2026-12-02)

- The settings button is a cog icon and always shows (also before a site is loaded).
- A copy icon next to the status message copies the full message (the bar may cut it off; hovering shows it too).

## 6.0.0 (2026-12-01)

- **Breaking: Hugo support removed; Eleventy is the only format** (`docs/ELEVENTY.md`). The `hugo/` partials, the Hugo samples, `docs/FORMAT.md`, `hugo.toml` handling and the per-range page patching are gone. A site is a folder with `cmsfree.json`; a pull without it fails. Samples moved from `samples/11ty/<name>` to `samples/<name>`; scripts: `dev`, `dev:multilingual`, `dev:blog`, `dev:unfolding`, `build:samples`.
- **Live rendering.** The editor renders the whole site in the browser with Eleventy (`cms-engine.js`, loaded in edit mode only), so every edit shows at once: blocks, strings (also in `<title>` and attributes), page files, layouts and data. The Texts panel also edits those files.
- **Download the site**: the bar's ⤓ button zips the built pages (unpublished edits included, now mirrored into `.cmsfree/build/` after every build) plus `static/` from GitHub, as the site's build would lay them out. `zip()` takes bytes and stores files deflate cannot shrink.
- **New page, delete, page editor.** Shortcodes `cms_field` (a front-matter field, double-click edits it) and `cms_list` … `cms_end` (a list of pages: ＋ New and 🗑 per item). The **Pages** panel and the page editor (title, date, description, draft, Markdown body) edit with live render. Deleting a page is published as a deletion; a pull keeps a local delete.
- Each list item also gets ✎ (opens its page editor). On-page buttons are 66% opaque until hovered.
- **Dev mode is a real site**: `npm run dev*` no longer hands the sample files to the editor (`/__cmsfree/site.json` and `?edit&reset` are gone); the editor pulls from GitHub and shows every button (↓, ↑, ⚙).
- **`?edit&cms-url=/posts/new-post/`** shows a page that is not deployed yet from the in-memory build; links in edit mode and ＋ New go there.

## 5.0.0 (2026-11-25)

- **Breaking: folder mode is gone.** Edits always live in the browser (OPFS) and go to GitHub with ↑ Push. The "Where should your edits live?" prompt, the local-folder picker and the "Change storage mode" button are removed; a stored folder choice is ignored. Working on a local clone: edit the Markdown files directly and commit with git.
- **Download .zip** in the settings dialog: the site files as they are in this browser, unpublished edits included, at their repo paths (unpacks over the root of a clone). Built in (about 1.7 KB), no library.

## 4.3.0 (2026-11-25)

- **Settings are checked on GitHub.** Save (and opening a setup link) checks owner, repository, token, branch and site folder; a problem marks its field red (amber for a warning such as "no blocks" or a read-only token) with the reason, and Save becomes "Save anyway". A wrong site folder names the folders that have a `hugo.toml`. A damaged setup link says so. The dialog title has a GitHub icon linking to the repo folder.

### Fixed

- Pull with a wrong site folder pulled nothing and silently kept the local copy (old content, no pencils). Pull now stops when the site folder has no `hugo.toml`.

## 4.2.0 (2026-11-25)

- **↓ Pull and ↑ Push** in the edit bar (browser mode) replace the Publish button. ↓ brings in newer commits from GitHub and keeps unpublished edits to files GitHub did not change; a file changed on both sides asks first.
- **Remote changes are flagged.** The editor checks the branch every minute (every 5 minutes without a token) and when the tab gets focus. New commits turn ↓ orange and add a note to the status line. On boot with unpublished edits it flags instead of asking to discard them.
- **Copy the token** from the GitHub settings dialog (Copy button next to the field).
- Saving another repo, branch or site folder in the settings reloads the editor, so it pulls that site.

### Fixed

- Re-sync and pull could get an old branch head for up to a minute (the browser cached GitHub's `max-age=60` response) and so showed old content. API calls now bypass the cache.

## 4.1.0 (2026-11-25)

- **Site folder.** The GitHub settings dialog and the setup link have a "Site folder" (`subdir`): the folder of the Hugo site (with `hugo.toml`) inside the repo, empty for the repo root. Browser mode pulls and publishes `<subdir>/content/…` and `<subdir>/i18n/…`, so a site such as `samples/example-site` in this repo can be edited.

## 4.0.0 (2026-11-25)

- **Hugo's default language layout.** Multilingual sites keep all blocks in `content/blocks/`: `NAME.md` in the default language, `NAME.<lang>.md` in the others (Hugo translation by file name). No per-language `contentDir` any more. The editor reads the languages from the `[languages.<lang>]` tables of `hugo.toml` and writes `HERO.de.md` on `/de/`. Breaking for multilingual sites in the 3.0 layout: move `content/<lang>/blocks/NAME.md` to `content/blocks/NAME.<lang>.md` (`NAME.md` for the default language), remove the `contentDir` lines, and copy the new `cms-block.html` / `cms-items.html` (their error now names `content/blocks/HERO.de.md`).

## 3.2.0 (2026-11-25)

- The built `cms.js` starts with a version comment: `/* CMSFree v3.2.0 */`.

## 3.1.0 (2026-11-25)

### Fixed

- **No block fallback.** A block missing in a page's language no longer shows the default-language (English) block. It fails the build and names the expected file, e.g. `de: no block HERO.md (expected content/de/blocks/HERO.md)`. Copy the new `cms-block.html` and `cms-items.html` into your site.
- The editor looks up blocks only in the page's language. Strings still fall back to the default language, because Hugo's `T` does that.
- The multilingual example has its German `ABOUT.md` block again.

## 3.0.0 (2026-11-24)

Sites are now plain Hugo sites. There is no custom build script and no `##placeholder##` template. Breaking change: sites in the 2.0 format must be converted (`docs/FORMAT.md`).

### Breaking

- **Hugo instead of `scripts/build-site.mjs`.** The page template is `layouts/home.html`. Three partials shipped in `hugo/layouts/_partials/` (`cms-block.html`, `cms-items.html`, `cms-text.html`) output the same edit markers as before: `<!--cms:KEY-->…<!--/cms-->`.
- **New file layout.** Blocks: `content/blocks/NAME.md` (one language) or `content/<lang>/blocks/NAME.md`. Strings: `i18n/<lang>.yaml` (was `site.yml`). Static files: `static/`.
- **Languages.** Multilingual sites use one Hugo `contentDir` per language. The default language is `defaultContentLanguage` in `hugo.toml`.
- **Fallback.** A block or string missing in a language comes from the default language. The shared root content is gone: move root `site.yml` keys into `i18n/<defaultLang>.yaml` and root blocks into the default language.
- **i18n key names.** A key must not be named `description` (go-i18n reserved word); the examples use `meta_description`.
- **Removed:** `##…##` placeholders and built-ins, `scripts/build-site.mjs`, `renderPage` and `prefixRelativeUrls` in `src/format.ts`, `--default`.

### Changed

- **Editor.** `cms.js` loads `content/**/blocks/*.md`, `i18n/*.yaml` and `hugo.toml` (read only, for the default language). The page language comes from the URL, lookup is own language then default language, edits go to the own language. Browser mode pulls and publishes the same file set.
- `npm run build:examples` runs `hugo` for both examples (`scripts/build-examples.mjs`) and copies `dist/cms.js` into each output. Hugo must be on the PATH.
- The Vite dev swap matches any `<script src="…cms.js">`.
- **Dialogs.** Esc or a click outside closes every dialog; Ctrl/Cmd+Enter clicks its main button (OK, Save, Close). The Texts panel keeps a just-typed string when it closes this way.
- **No blocks.** If a page in edit mode has no block markers (no pencils), an error dialog names the likely causes: a cached old page, a build without the cms partials or with `--minify`.
- Hugo link render hook `hugo/layouts/_markup/render-link.html` keeps `tel:` links.
- **Relative URLs.** The examples and `docs/FORMAT.md` use `relativeURLs = true`, so a site works from the domain root and from a subfolder (`user.github.io/repo/`). The multilingual root redirect and the editor loader use relative paths too.

## 2.0.0 (2026-11-24)

cmsfree is now only an editor. The site's own build (e.g. GitHub Actions) renders and deploys the pages. cmsfree edits the files under `content/` in the browser and commits them to GitHub. This is a breaking change: sites in the 1.x format do not work with 2.0.

### Breaking

- **New content format** (`docs/FORMAT.md`). One template, `www/index.html`, with `##placeholders##`. Text lives in `content/`:
  - `##NAME.md##` is the Markdown file `NAME.md`, `##NAME.md:items##` the same file split into `<li>` items at `### ` headings.
  - `##lower_key##` is a string from `site.yml`.
  - `##DIR##` and `##DIR_LINKS##` are built-ins.
- **Content folders.** Files directly in `content/` build one page at `/`. Each `content/<dir>/` builds the page `/<dir>/` instead, and `/` becomes a redirect page. A folder can have any name, not only a language.
- **Hierarchical fallback.** A key missing in `content/<dir>/` comes from the parent folder, up to `content/`. There is no other fallback.
- **Edit markers.** The site build must wrap editable output in `<!--cms:KEY-->…<!--/cms-->` comments, so `cms.js` can find it on the live page.
- **Removed:** sections, pages, blocks and posts with their filename rules, `content/template.html`, `manifest.json`, `version.json`, the in-browser Publish to `publish/`, the Deploy button, `scripts/publish-content.mjs`, `publish.ps1` and `docs/CONCEPTS.md` (the old model; still in git history).

### Added

- **Browser mode.** Drafts are kept in the browser's private file system (OPFS), so no local folder is needed. The first visit pulls `content/` from GitHub.
- **Folder mode.** Edit a local clone through the File System Access API (Chromium only).
- **Autosave.** Changes are saved locally 1 s after an edit. There is no Save button.
- **Publish.** Only the changed `content/` files go to GitHub, in one commit, without force push. If someone else changed the same file, Publish stops and offers a re-sync. After the push the bar shows the build status: Building, Live or Build failed.
- **On-page editing.** A pencil on each block, double-click on any text, an editor dialog, and a Texts panel for all `site.yml` strings.
- **Setup link.** The settings dialog builds a link that carries owner, repo, branch and token, so one click sets up another browser. Keep it private: it contains the token.
- **Loader snippet.** Load `cms.js` only with `?edit` or in a browser that has edited before, so visitors never download the editor.
- **Examples.** `example-site/` (flat) and `example-site-multilingual/` (`en/`, `de/`, shared strings in `content/site.yml`), built with `scripts/build-site.mjs`. `npm run dev` and `npm run dev:multilingual` serve them.

### Build

- `npm run build` writes `dist/cms.js`. Sites copy it to `www/public/cms.js`.
