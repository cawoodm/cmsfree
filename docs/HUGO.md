# Hugo features and cmsfree

cmsfree edits plain Hugo sites (`docs/FORMAT.md`). Hugo renders and deploys; cmsfree edits some source files in the browser and must re-render them the same way Hugo does. This page lists which Hugo features work with that.

- **Edited:** the editor reads and changes it.
- **Allowed:** the site can use it; the editor leaves it alone.
- **Not supported:** the editor fails, edits the wrong file, or its live preview differs from the build.

Hugo 0.147 or newer.

## Site configuration

| Feature | Status | Notes |
| --- | --- | --- |
| `hugo.toml` | Allowed, read only | The editor reads `defaultContentLanguage` and the `[languages.<lang>]` table names (regex, not a TOML parser). It never changes the file. |
| `hugo.yaml`, `hugo.json`, `config.toml`, `config/` folder | Not supported | The pull needs `hugo.toml` in the site folder and stops without it. |
| Site in a repo folder | Edited | "Site folder" setting (`subdir`). |
| `contentDir`, `i18nDir` (global or per language) | Not supported | The editor only uses `content/` and `i18n/`; marker keys are `content/<.File.Path>`. |
| Themes | Allowed | Only for layouts and assets. Content and i18n in a theme are not edited. |
| Hugo Modules, `module.mounts` | Not supported | Mounted content or i18n is not in the repo folder the editor reads. |
| `data/` files | Allowed | Not edited. |
| `relativeURLs = true` | Recommended | The same build then works at the domain root and in a subfolder (GitHub project pages). |
| `disableHugoGeneratorInject` | Recommended | |

## Languages

| Feature | Status | Notes |
| --- | --- | --- |
| One language (no `[languages]`) | Edited | |
| `[languages.<lang>]` tables, `defaultContentLanguage` | Edited | Read from `hugo.toml`. |
| `defaultContentLanguageInSubdir = true` | Allowed | With `layouts/alias.html` for the root page, as in `samples/example-site-multilingual`. |
| Translation by file name (`HERO.md`, `HERO.de.md`) | Edited | The only translation scheme. Edits go into the page's language. |
| Translation by `contentDir` per language | Not supported | See above. |
| Multihost (a `baseURL` per language) | Not supported | The editor reads the page language from `<html lang>` (when it is a language of `hugo.toml`), else from the URL path (last folder). |
| String fallback to the default language | Allowed | Hugo's `T` does it; the editor shows the same fallback. |
| Block fallback | Not supported | A block missing in a language fails the build (`errorf` in the partials). |

## Content

| Feature | Status | Notes |
| --- | --- | --- |
| Blocks `content/blocks/NAME.md` | Edited | Markdown, no front matter, no subfolders. Built with `build.render = "never"` (cascade). |
| Pages and posts (`content/about.md`, `content/posts/x.md`) | Edited | Body via `cms-content.html`, fields via `cms-field.html`. New pages and deletes in the Pages panel. |
| Lists of pages (cards, `/posts/`) | Edited | Wrap the items in `cms-list.html` / `cms-end.html`: New and Delete on the list, unpublished pages as previews. Hugo still builds the list. |
| Sections (`_index.md`) | Edited | Like any page. `"section"` no longer has to be in `disableKinds`. |
| Front matter in YAML (`---`) | Edited | Flat `key: value` lines; the fields `title`, `date`, `description`, `draft`. Other lines are kept. |
| Front matter in TOML (`+++`) or JSON | Not supported (v6) | The body would be editable, the fields not. |
| Leaf bundles (`posts/x/index.md`) | Allowed | The Markdown file only; bundle resources (images) are not edited. |
| `<!--more-->` summary divider | Edited | Hugo removes it from `.Content`, the editor too. |
| `.Summary`, `.ReadingTime`, `.Date`, `.WordCount` | Allowed | Derived by Hugo; updated after the next build, not live. |
| Drafts (`draft: true`), `expiryDate`, `publishDate` | Allowed | Hugo does not build those pages, so they have no markers. Edit them in the Pages panel (`draft` checkbox). |
| Taxonomies, menus, RSS, sitemap, aliases | Allowed | Not edited. Menu labels can be strings (`T`, `cms-text`). |
| Shortcodes in edited Markdown | Not supported | `marked` does not run them: the live preview shows the raw `{{< … >}}`. Fine after the build. |
| Archetypes | Allowed | The editor does not use them. |

## Markdown rendering

The editor re-renders with `marked` (gfm). The build must produce the same HTML, so goldmark needs these settings:

```toml
[markup.goldmark.parser]
autoHeadingID = false
[markup.goldmark.extensions.typographer]
disable = true
[markup.goldmark.renderer]
unsafe = true
```

| Feature | Status | Notes |
| --- | --- | --- |
| CommonMark, tables, strikethrough, task lists, raw HTML | Edited | Same output in both. |
| Link render hook `_markup/render-link.html` | Edited | Shipped by cmsfree: keeps `tel:` links and matches `marked`. |
| Other render hooks (image, heading, code block) | Not supported | The live preview uses `marked` defaults. |
| Heading IDs, Markdown attributes (`{.class}`) | Not supported | `autoHeadingID` is off; `marked` has no attributes. |
| Footnotes, definition lists, typographer | Not supported | goldmark has them, `marked` (gfm) does not: preview and build differ. |
| Syntax highlighting of code blocks | Not supported | Hugo highlights, `marked` does not. |
| `markup.defaultMarkdownHandler` other than goldmark, other content formats (`.html`, `.org`, `.adoc`) | Not supported | |

## Templates and output

| Feature | Status | Notes |
| --- | --- | --- |
| Any layout files (`home.html`, `all.html`, `single.html`, …) | Allowed | Edited output must come from the cmsfree partials, which add the `<!--cms:KEY-->…<!--/cms-->` markers. |
| `cms-block`, `cms-items`, `cms-text`, `cms-content`, `cms-field`, `cms-list`, `cms-end` partials | Edited | Copy from `hugo/layouts/_partials/`. |
| `T` / `.Title` in attributes, `<title>`, `<script>` | Allowed | No marker possible: the change shows after the build. |
| `--minify` (or `minify` in the config) | Not supported | It removes the markers. |
| Asset pipelines (`assets/`, `resources.*`), `static/` | Allowed | Not edited. |
| `hugo server` | Allowed | For layout work. The editor edits the files on GitHub, not the local copy. |

## i18n strings

| Feature | Status | Notes |
| --- | --- | --- |
| `i18n/<lang>.yaml` with `key: text` lines | Edited | Comments and blank lines are kept. |
| `i18n/<lang>.toml` or `.json` | Not supported | Only `.yaml` / `.yml` are read. |
| Plural forms (`one`, `other`), nested maps, `{{ .Count }}` | Not supported | Flat strings only. Key names `description`, `other`, `one` (go-i18n fields) break Hugo's reading of the file. |
