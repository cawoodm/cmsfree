# cmsfree ✎

**Try it out at https://cawoodm.github.io/cmsfree/** (each sample's **edit** link opens the editor on that sample: no token needed to edit in your browser; publishing asks for one).

**A tiny CMS with no backend.** Edit your static site in the browser. Your edits are plain Markdown files which you publish to GitHub; the site's own build (Eleventy) renders and deploys them.

Add `?edit` to any page and a dormant script (`cms.js`) wakes up, loads the site's source files, renders the whole site in the browser and turns the live page into an editor, so every edit shows at once. Without `?edit` it does nothing.

![Edit mode: the edit bar and a pencil on each block](docs/screen1.png)

![Editing a block's Markdown](docs/screen2.png)

## Publishing

CMSFree just writes markdown files to your github when you publish. What you do with that is up to you but you would typically have a github action which builds and publishes your HTML site.

The site is an [Eleventy](https://www.11ty.dev/) site in the cmsfree format: Liquid layouts, Markdown pages and blocks, JSON data and `i18n/*.yaml` strings. The format is described in [docs/ELEVENTY.md](docs/ELEVENTY.md); `samples/` has four examples, and `scripts/build-11ty.mjs` builds a site for deployment.

## Setup

Copy `dist/cms.js` and `dist/cms-engine.js` into your site's `static/`, load `cms.js` from your layout (see the samples). Then open your site with `?edit` and click the config icon to link your github repo where your content will live:

![GitHub Settings](docs/settings.png)

```
your-site/
  cmsfree.json                       site settings (languages, defaultLang)
  layouts/*.liquid                   layouts
  content/**/*.md                    pages, and blocks in content/blocks/NAME.md (NAME.<lang>.md in other languages)
  data/NAME.json                     global data
  i18n/<lang>.yaml                   short strings
  static/media/                      images uploaded in the editor (WebP, one file per size)
  static/cms.js, static/cms-engine.js   the cmsfree editor (this repo's dist/)
```

See [docs/ELEVENTY.md](docs/ELEVENTY.md) for the format, the templates and the edit markers.

## Storage

While you are editing, your content is stored in the browser (OPFS) and synced with the GitHub repo. **↑ Push** makes one commit; your site's build deploys it. **↓ Pull** brings in newer commits. To get the files out without GitHub, use **Download .zip** in the settings (⚙): the site files as they are in the browser, unpublished edits included. **⤓** in the bar downloads the built site instead (the HTML pages plus `static/` from GitHub).

Images: the **Images** panel uploads, replaces and deletes images (Chrome, Edge and Firefox; Safari cannot make WebP files, so the panel is hidden there). Each upload is resized in the browser to the sizes in `cmsfree.json` and saved as WebP, without metadata; `{% cms_image "name" %}` renders it with `srcset`, and its pencil replaces it.

Pages and posts: double-click a title or body, or use ✎ on a page or list item. A list of pages gets **＋ New** and **🗑** per item; the **Pages** panel lists every page.

## Try the example

```bash
npm install
npm run build                # dist/cms.js + dist/cms-engine.js
npm run dev                  # builds the samples, serves samples/example-site at http://localhost:5173/
npm run dev:multilingual     # samples/example-site-multilingual (/en/, /de/)
npm run dev:blog             # samples/blog (pages, posts)
npm run dev:unfolding        # samples/unfolding
```

Open **http://localhost:5173/?edit** (multilingual: **/en/?edit**). The editor works as on a real site: it gets the site files from GitHub, so enter a repo in the settings, for example owner `cawoodm`, repository `cmsfree`, Site folder `samples/blog` (no token needed to pull a public repo; pushing needs one with write access).

```bash
npm run build:samples        # build every sample into samples/<name>/dist
npm run preview              # serve samples/example-site/dist on a plain static server
```

---

_Made for people who want to edit their own site without a dashboard, an account, or a backend._
