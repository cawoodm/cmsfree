# Site format (Eleventy)

The editor renders the **whole site in the browser** with [Eleventy](https://www.11ty.dev/) (`@11ty/client`), so every edit
shows at once: blocks, strings (also in `<title>` and attributes), page files, layouts and data. The site's build runs the same
setup in Node (`@11ty/eleventy`), so the deployed HTML matches what the editor showed. No push-and-wait to preview.

This is the only format cmsfree supports. It uses Eleventy **4.0.0-alpha.12** (pinned; 4.0 is not released yet).

## Site layout

```
cmsfree.json                     site settings; marks the folder as a cmsfree site
layouts/*.liquid                 layouts (front matter `layout: home.liquid`; layouts can have a layout)
content/index.md                 page -> /           (front matter + Markdown, or .liquid / .html)
content/about.md                 page -> /about/
content/posts/x.md               page -> /posts/x/
content/posts/posts.json         folder data: applies to every page in content/posts/ (e.g. tags, layout)
content/blocks/NAME.md           block, default language (not a page)
content/blocks/NAME.<lang>.md    block in another language
data/NAME.json                   global data `NAME`
i18n/<lang>.yaml                 strings, one "key: text" line each
static/**                        copied as is (CSS, images, fonts, JS, cms.js, cms-engine.js)
```

`cmsfree.json`: `languages` (list; omit for one language), `defaultLang` (default: first language, else `en`); every key is
also available to templates as `site` (`{{ site.title }}`).

## Templates (Liquid)

| Template | Output |
|---|---|
| `{% cms_block "HERO.md" %}` | the block as HTML (marked, gfm), with edit markers |
| `{% cms_items "SERVICES.md" %}` | the block split at `### ` headings, `<li><div>…</div></li>` each, with markers |
| `{% cms_text "key" %}` | the string (HTML-escaped), with markers. Text context only |
| `{% cms_page content %}` | the page body, with markers: the pencil edits the page file (front matter included) |
| `{{ "key" \| t }}` | the string, escaped, no markers: attributes, `<title>` |
| `{{ "/css/site.css" \| rel }}` | a site-root path made relative to the page, so the site works from a subfolder |
| `{{ lang }}` | the page language: front matter `lang`, a pagination alias `lang`, else `defaultLang` |
| `languages`, `defaultLang`, `site`, `collections.<tag>` | globals |

One page per language: paginate over `languages` (see `samples/example-site-multilingual/content/home.liquid`).
Blocks have no fallback (a missing block fails the build); strings fall back to the default language.

Newest three posts:

```liquid
{%- assign newest = collections.post | reverse %}
{%- for post in newest limit: 3 %}
  <a href="{{ post.url | rel }}">{{ post.data.title }}</a> {{ post.date | date: "%-d %b %Y" }}
{%- endfor %}
```

## Build

```
node scripts/build-11ty.mjs <siteDir> [outDir]     # default outDir: <siteDir>/dist
```

Every page goes to `<outDir>/<url>/index.html`, then `static/` is copied. A site's CI runs this (it needs this repo's
`src/eleventy/site.ts` and `@11ty/eleventy@4.0.0-alpha.12`; packaging it for sites is still open).

## Editor

- `cms.js` stays small (32 KB gzip). In edit mode it imports `cms-engine.js` (Eleventy + Liquid + Markdown, about 290 KB gzip)
  from the folder `cms.js` was loaded from. Sites copy both into `static/`.
- Pull/push take every source file (pages, layouts, data, blocks, strings, `cmsfree.json`; not `static/`).
- On load and after every edit: build the whole site in memory (first build about 50-300 ms, then 10-60 ms), pick the page for the
  current URL, swap the `<body>` (cmsfree's bar, pencils and dialogs stay), update `<title>` and `<html lang>`, bind again.
- The page language comes from the rendered `<html lang>`, so it is right on every page of a multi-page, multilingual site.
- Texts panel: blocks, strings, and **Files** (pages, layouts, data, `cmsfree.json`), each editable with live render.
- Every successful build is also written to the browser's storage (`.cmsfree/build/`, changed pages only). The bar's **⤓** button
  builds again and downloads a .zip of that build plus `static/` from the branch head on GitHub: the site as the real build lays it
  out, unpublished edits included. Without GitHub settings (or if GitHub fails) the .zip has the pages only.
- A template error keeps the current page and shows the error in the status line.

## Dev

`npm run build` (writes `dist/cms.js` and `dist/cms-engine.js`), then `npm run dev` (samples/example-site), `npm run dev:multilingual`, `npm run dev:blog` or `npm run dev:unfolding`. The dev server hands the sample's source files to the
editor (no GitHub needed; the first visit copies them into the browser, `?edit&reset` copies them again).

## Known limits

- `{% include %}` / `{% render %}` of partials does not work with in-memory templates (only layouts). Inline or use layouts.
- No site JavaScript config (`eleventy.config.js`): the setup is cmsfree's (`src/eleventy/site.ts`), the same for every site.
- CSS is not built: Tailwind (unfolding) is compiled once into `static/css/site.css`; new utility classes in an edited
  template need a CSS rebuild in CI.
- The site's own scripts do not run again after a live render (menus etc. bound to the old DOM).
- No "new page / new post / delete" yet: files can only be edited.
- Pull and publish on GitHub are wired for the new file set but not tested end to end with an Eleventy repo yet.
