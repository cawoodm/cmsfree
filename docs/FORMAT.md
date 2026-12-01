# Content format (v4)

A site is a plain [Hugo](https://gohugo.io) site. There is no custom build script. cmsfree ships seven Hugo partials that wrap editable output in markers, and `cms.js`, the editor.

```
hugo.toml
layouts/home.html                  the page template
layouts/alias.html                 root redirect page (multilingual sites only)
layouts/_partials/cms-block.html   shipped by cmsfree (copy from hugo/layouts/_partials/)
layouts/_partials/cms-items.html   shipped by cmsfree
layouts/_partials/cms-text.html    shipped by cmsfree
layouts/_partials/cms-content.html shipped by cmsfree: a page's body
layouts/_partials/cms-field.html   shipped by cmsfree: one front-matter field of a page
layouts/_partials/cms-list.html    shipped by cmsfree: opens a list of pages (New and Delete on the list)
layouts/_partials/cms-end.html     shipped by cmsfree: closes it
layouts/_markup/render-link.html   shipped by cmsfree: keeps tel: links (Hugo's default turns them into #ZgotmplZ)
content/blocks/NAME.md             Markdown block in the default (or only) language, no front matter
content/blocks/NAME.<lang>.md      the same block in another language (Hugo: translation by file name)
content/**/*.md                    pages and posts (optional): YAML front matter + Markdown; x.md, x.<lang>.md in another language
i18n/<lang>.yaml                   strings, one "key: text" line each
static/cms.js                      the editor (copy of cmsfree dist/cms.js)
```

See `samples/example-site/` (one language), `samples/example-site-multilingual/` (en + de, default en) and `samples/blog/` (pages, posts, sections). Hugo 0.147 or newer.

## hugo.toml

Needed in every site:

```toml
disableHugoGeneratorInject = true
# Page-relative links and assets (../css/…): the site works from the domain root and from a subfolder.
relativeURLs = true
defaultContentLanguage = "en"
# Sections (content/posts/_index.md) are allowed. Disable what the site does not use, e.g.:
disableKinds = ["taxonomy", "term", "rss", "sitemap", "404"]

# Blocks are data for the partials, not pages (the cascade stays when the site also has pages).
[[cascade]]
[cascade.build]
render = "never"
list = "never"
[cascade.target]
path = "/blocks/**"

# Same HTML as marked (gfm) in cms.js.
[markup.goldmark.parser]
autoHeadingID = false
[markup.goldmark.extensions.typographer]
disable = true
[markup.goldmark.renderer]
unsafe = true
```

A multilingual site adds `defaultContentLanguageInSubdir = true` and one table per language. Keep Hugo's default layout: no `contentDir`, no `i18nDir` (the editor uses `content/` and `i18n/`).

```toml
[languages.en]
languageName = "English"
[languages.de]
languageName = "Deutsch"
```

Do not use `--minify`: it strips the markers. The editor reads `defaultContentLanguage` (Hugo's default is `en`) and the `[languages.<lang>]` table names from `hugo.toml` (regex, read-only).

## Partials

| Template                                   | Output                                                                               |
| ------------------------------------------ | ------------------------------------------------------------------------------------ |
| `{{ partial "cms-block.html" "NAME.md" }}` | the block as HTML (Hugo goldmark), trimmed                                           |
| `{{ partial "cms-items.html" "NAME.md" }}` | the block split at `### ` headings: `<li><div>…</div></li>` per part, joined by `\n` |
| `{{ partial "cms-text.html" "key" }}`      | the string `key`, HTML-escaped                                                       |
| `{{ partial "cms-content.html" . }}`       | the page's `.Content` (body), trimmed, between markers keyed by the page file       |
| `{{ partial "cms-field.html" (dict "page" . "field" "title") }}` | one front-matter field of a page (`title`, or a key of `.Params` such as `description`), HTML-escaped |
| `{{ partial "cms-list.html" "posts" }}` … `{{ partial "cms-end.html" . }}` | opens / closes a list of pages (folder under `content/`, `""` = root) around the list items; see Lists |
| `{{ T "key" }}` (plain Hugo)               | the string in an attribute, `<title>` or `<script>`; no marker                       |

A `cms-items` block must start with a `### ` heading. A missing block or string stops the build with an error.

`cms-content` and `cms-field` take the key from the page's file (`content/<.File.Path>`); a page without a file gets no markers. A card on a list page can use `cms-field` for its title and description too: the same key may occur many times on a page and all of them update live. Prefer `.Description` (a field, live) over `.Summary` (derived from the body, changes after the build) for card text.

Use `cms-text` and `cms-field` only in text context. Inside a tag or directly inside `<title>`, `<textarea>`, `<script>`, `<style>` a comment would show as text, so use `T` there. Those strings change on the page only after the next build.

Language links: loop over `.AllTranslations` (see `samples/example-site-multilingual/layouts/home.html`). Asset URLs: `relURL` or resource `.RelPermalink`. With `relativeURLs = true` Hugo turns every local `href`, `src` and `srcset` into a page-relative path (`/de/` becomes `../de/` on `/en/`), so the same build works at `https://example.org/` and at `https://user.github.io/repo/`. Keep canonical and `hreflang` links absolute (`.Permalink`, `absURL`). Hugo does not rewrite URLs inside `<script>`: compute those yourself (see Loader).

## Languages and fallback

- Blocks live in `content/blocks/` for every site. The default language (or the only one) uses `NAME.md`, another language `NAME.<lang>.md` (`HERO.de.md`). Strings are `i18n/<lang>.yaml` per language. A multilingual site builds `/<lang>/`.
- Blocks have **no fallback**: every language needs every block it uses. A missing block stops the build with the expected path (`de: no block HERO.md (expected content/blocks/HERO.de.md)`).
- Strings fall back to the **default content language**: Hugo's `T` does this and it cannot be turned off. There is no other fallback (no shared root folder).
- Pages: `content/x.md` is the default language, `content/x.<lang>.md` another (translation by file name). A page has no fallback: its marker key is its own file.
- A string key must not be named `description`, `other`, `one` or another go-i18n message field: Hugo then reads the whole file as one message. Use `meta_description`.

`i18n/<lang>.yaml` is flat: one `key: text` line per string. Comments (`#`) and blank lines are allowed. Put the value in double quotes if it contains `: ` or ` #`, or starts with a YAML character such as `-`, `[`, `&` or `'`.

## Root page of a multilingual site

With `defaultContentLanguageInSubdir = true` Hugo renders `layouts/alias.html` at `/`. The example keeps the 2.0 behaviour: JS goes to the language folder that matches `navigator.languages` (first 2 letters or the full name), else to the default language, and keeps `?edit` and the hash. Without JS a meta refresh goes to the default language. The page links to every language.

## Edit markers

The partials wrap editable output in HTML comments so `cms.js` can find it on the live page:

```html
<!--cms:WELCOME.md-->…rendered HTML…<!--/cms-->
<!--cms:SERVICES.md:items-->
<li>…</li>
<!--/cms-->
<!--cms:menu_home-->Home<!--/cms-->
<!--cms:content/posts/x.md-->…rendered body…<!--/cms-->
<!--cms:content/posts/x.md#title-->Title<!--/cms-->
<!--cms:content/posts/-->…the list items…<!--/cms-->
```

A key is a block (`NAME.md`, `NAME.md:items`), a string (`menu_home`) or a **page key**: a key that starts with `content/` is the page file's path. Without `#` it is the body, `#field` is a front-matter field (`#title`, `#description`). The page key carries the language in its file name (`content/posts/x.de.md`). A key that starts with `content/` and ends with `/` is a **list key** (a folder, `content/` is the root), not a page key.

The other markers carry no language. `cms.js` takes the page language from `<html lang>` when that is a language of `hugo.toml`: set `<html lang="{{ site.Language.Lang }}">`. Otherwise it uses the last directory of `location.pathname` if it is a language folder (`/de/` is `de`), else the default language.

## Pages

Front matter is YAML (`---` fences) with flat `key: value` lines, the same value rules as `i18n/*.yaml`. The editor reads and writes only these fields: `title`, `date`, `description` (text) and `draft` (`true`/`false`, written bare). A line is replaced in place or appended at the end of the front matter; every other line (lists, nested maps, comments, other fields) is kept byte for byte, and so is the file's line ending. TOML (`+++`) and JSON front matter are not supported.

The body is rendered with `marked` (gfm) like the blocks; a line that is only `<!--more-->` is removed first (Hugo leaves it out of `.Content`). Shortcodes are not run. `<title>`, `<meta>` and attributes use plain `.Title` / `.Description` (no marker) and change after the next build, as do lists, dates and reading time.

## Lists

`cms-list` goes right before the list items and `cms-end` right after them, inside the same parent element (for example inside the `<ul>`). Hugo builds the list; the editor does not re-render it. It adds a **＋ New** button (a page in that folder) and a **🗑** on each item. An item is an element between the markers; its file is the first page key inside it, items without one are ignored. A deleted file greys the item out (with ↶ Undo while the page is open); a page of the folder that is missing from the list and not built yet shows as a dashed "new" preview copy of the first item: never pushed, or pushed but not older than the oldest item shown (a list showing only the latest posts leaves older ones out on purpose). Draft pages do not. A click on that preview item opens the first item's page with `?cms-preview=<file>`: the editor renders the new file into it (a banner says so; text not in the file, such as dates, comes from the template page). Both go away or become real after Push and the build.

## Editor rules

- Files the editor loads and edits: `content/**/*.md` (blocks and pages) and `i18n/*.yaml`. `hugo.toml` is read only.
- Languages: the `[languages.<lang>]` tables of `hugo.toml`. None = single-language site.
- Lookup of a block: the page's language only. Lookup of a string: the page's language, then the default language (as `T`).
- Editing a missing block creates its file in the page's language. Editing a string that came from the default language adds the key to the page's `i18n/<lang>.yaml`.
- Page keys: the whole file is the source, no fallback. A pencil sits on each body range; a double-click on a body or field range opens the page editor (title, date, description, draft, body with a live preview). After an edit every range of that file on the page is re-rendered.
- The Texts panel lists the blocks that have a marker on the page and the strings of the page's language plus the default language's (as placeholder).
- The **Pages** panel lists the page files of the page's language (the default language's files have no `.<lang>.md` suffix), grouped by folder, newest first, with the badges `draft`, `new` (never published) and `changed`. **Edit** opens the page editor (the only way to reach drafts and pages that are not built yet). **Delete** asks, then removes the file. **New page** takes a folder (the content root or a folder with an `_index.md`) and a title, writes `<slug>.md` (`<slug>.<lang>.md` in another language) with `title`, `date` (today) and `draft: false`, and opens it. New pages and deletes show on the site after Push and the build.
- The editor pulls and publishes `content/**/*.md`, `i18n/*.yaml` and `hugo.toml` (never changed). A file removed in the browser is deleted on GitHub with the next push; if it changed on GitHub meanwhile, the push stops with a conflict.
- A re-render in the browser uses `marked` (gfm) and the same items split as `cms-items.html`.

## Loader

`cms.js` stays dormant without `?edit`. The examples load it with a plain `<script src="{{ "cms.js" | relURL }}"></script>`, which every visitor downloads. To load it only for editors, add it from JS when the URL has `?edit` or `localStorage["cmsfree:editor"]` is set (the editor sets it, and shows a re-entry pencil):

```html
<script>
  try {
    if (new URLSearchParams(location.search.toLowerCase()).has('edit') || localStorage.getItem('cmsfree:editor') === '1') {
      const cms = document.createElement('script')
      // One "../" per folder level of the page (/en/ -> ../cms.js): relativeURLs does not rewrite script strings.
      cms.src = '{{ strings.Repeat (len (findRE `/` (strings.TrimPrefix `/` .RelPermalink))) `../` | safeJS }}cms.js'
      document.body.append(cms)
    }
  } catch {}
</script>
```

## Building and editing

```
hugo -s <siteDir> -d <siteDir>/dist
```

The site's own build (for example GitHub Actions running Hugo) deploys it.

Add `?edit` to a page URL.

Edits live in the browser (OPFS) and autosave 1 s after a change. The site repo is pulled from GitHub. **↑ Push** makes one commit; the site's build deploys it. **↓ Pull** brings in newer commits (it turns orange when GitHub has some) and keeps your unpublished edits to files that did not change there. **Download .zip** (⚙) saves the site files as they are in the browser, unpublished edits included, at their repo paths. The Hugo site is the repo root or the "Site folder" set in ⚙.
