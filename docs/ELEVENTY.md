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
static/media/*                   images uploaded in the editor: <name>-<size>.webp per size (served at /media/)
static/**                        copied as is (CSS, images, fonts, JS, cms.js, cms-engine.js)
```

`cmsfree.json`: `languages` (list; omit for one language), `defaultLang` (default: first language, else `en`), `images` (below);
every key is also available to templates as `site` (`{{ site.title }}`).

## Images

```json
"images": { "sizes": { "sm": 480, "md": 960, "lg": 1600, "thumb": { "w": 400, "h": 400 } }, "quality": 0.82, "maxInputMB": 25 }
```

All keys are optional; the default sizes are sm 480, md 960 and lg 1600 px wide. An upload `Team Photo.jpg` becomes the image
`team-photo`: `static/media/team-photo-sm.webp`, `-md.webp`, `-lg.webp`. A number is a maximum width; `{ "w", "h" }` crops to
exactly that box (centred). Images are never enlarged: a size wider than the original is made once, at the original width. The
EXIF orientation is applied and all metadata (camera, location) is dropped. An SVG upload is kept as one `<name>.svg` without
scripts or external references. Other files in `static/media/` (PNG, JPEG, …) are images of their own, named after the file.

The editor makes the files in the browser with its built-in WebP encoder: Chrome, Edge and Firefox. Safari cannot encode WebP,
so there the Images panel and the image pencils are hidden (images still pull, render and publish).

Replace keeps the name and the paths. `cms_image` and `cms_img` add `?v=<first 8 digits of the git blob SHA>`, so a replaced image
is not served from a cache. A Markdown image (`![](/media/team-photo-md.webp)`) in a block or page body is made relative to the page
and versioned the same way.

## Templates (Liquid)

| Template | Output |
|---|---|
| `{% cms_block "HERO.md" %}` | the block as HTML (marked, gfm), with edit markers |
| `{% cms_items "SERVICES.md" %}` | the block split at `### ` headings, `<li><div>…</div></li>` each, with markers |
| `{% cms_text "key" %}` | the string (HTML-escaped), with markers. Text context only |
| `{% cms_page content %}` | the page body, with markers keyed by the page file (`content/posts/x.md`): the pencil opens the page editor |
| `{% cms_field page "title" %}` | a front-matter field of a page (a collection item or the current `page`), escaped, with markers (`content/posts/x.md#title`): double-click opens the page editor |
| `{% cms_list "posts" %}` … `{% cms_end %}` | marks a list of pages (folder `content/posts/`, `""` = `content/`) around the loop that renders its items. The editor adds ＋ New to the list and ✎ and 🗑 to each item (the first page key inside the item is its file) |
| `{% cms_image "team-photo", "Alt text", "md", "(max-width: 600px) 100vw, 50vw" %}` | `<img>` of an image: `src` in the size (else the next wider one), `srcset` over its width sizes, `sizes` (default: the width of `src`), `width`/`height`, `loading="lazy"`, with markers (`image:team-photo`): the pencil replaces the image. Size and sizes are optional; a crop size gives just that file. A missing image renders an empty `<img data-cms-missing>` (in the editor a dashed box whose pencil uploads it) |
| `{{ page.image \| cms_img: "lg" }}` | the URL of an image (by name) in a size, relative to the page and versioned: front matter, `og:image` |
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

- `cms.js` stays small (42 KB gzip). In edit mode it imports `cms-engine.js` (Eleventy + Liquid + Markdown, about 290 KB gzip)
  from the folder `cms.js` was loaded from. Sites copy both into `static/`.
- Pull/push take every source file (pages, layouts, data, blocks, strings, `cmsfree.json`) and the images in `static/media/`; not the rest of `static/`.
- Images: the bar's **Images** panel (upload by file picker, drag and drop or paste; Copy a `cms_image` reference; Replace; Delete with
  a warning that names the files using the image, Undo while the editor is open). In the block editor and the page editor **Image…**
  inserts `![](/media/<name>-<size>.webp)` (the middle size); a page with an `image:` front-matter field gets **Choose…** for it.
  Images that are not published yet are shown from the browser (`blob:` URLs for every `/media/` URL in the rendered page).
- On load and after every edit: build the whole site in memory (first build about 50-300 ms, then 10-60 ms), pick the page for the
  current URL, swap the `<body>` (cmsfree's bar, pencils and dialogs stay), update `<title>` and `<html lang>`, bind again.
- The page language comes from the rendered `<html lang>`, so it is right on every page of a multi-page, multilingual site.
- Pages: the bar's **Pages** button lists the page files by folder (draft / new / changed badges) with Edit, View, Delete and New page. The page editor edits title, date, description, draft and the body; the page behind the dialog renders again after each change (no separate preview), Cancel or Esc puts the file back. ＋ New on a `cms_list` creates `content/<folder>/<slug>.md` (title, today's date, the `layout` of a sibling page) and shows it.
- Delete removes the file from the editor's copy and is published as a deletion (a tree entry with `sha: null`); a delete of a file GitHub changed since is a conflict. Undo while the editor is open (status line, Pages panel).
- `?edit&cms-url=/posts/new-post/` renders that page of the in-memory build instead of the page the URL serves, so a page that is not deployed yet can be viewed and edited. Links in a rendered page lead to other pages this way (`<current path>?edit&cms-url=<target>`), so no link depends on what is deployed; `<base>` points at the shown page so its relative links and images resolve. The × button returns to the page the URL serves.
- Texts panel: blocks, strings, and **Files** (pages, layouts, data, `cmsfree.json`), each editable with live render.
- Every successful build is also written to the browser's storage (`.cmsfree/build/`, changed pages only). The bar's **⤓** button
  builds again and downloads a .zip of that build plus `static/` from the branch head on GitHub: the site as the real build lays it
  out, unpublished edits included. Without GitHub settings (or if GitHub fails) the .zip has the pages only.
- A template error keeps the current page and shows the error in the status line.

## Dev

`npm run build` (writes `dist/cms.js` and `dist/cms-engine.js`), then `npm run dev` (samples/example-site), `npm run dev:multilingual`, `npm run dev:blog` or `npm run dev:unfolding`. The dev server serves the sample's built pages and the
live `src/`; the editor gets the site files from GitHub as on a real site (set owner/repo/branch with ⚙).

## Known limits

- `{% include %}` / `{% render %}` of partials does not work with in-memory templates (only layouts). Inline or use layouts.
- No site JavaScript config (`eleventy.config.js`): the setup is cmsfree's (`src/eleventy/site.ts`), the same for every site.
- CSS is not built: Tailwind (unfolding) is compiled once into `static/css/site.css`; new utility classes in an edited
  template need a CSS rebuild in CI.
- The site's own scripts do not run again after a live render (menus etc. bound to the old DOM).
- New pages are `.md` files without a language: on a multilingual site, add the translation (a page per language, or pagination over `languages`) yourself.
- Pull and publish on GitHub are wired for the new file set but not tested end to end with an Eleventy repo yet.
