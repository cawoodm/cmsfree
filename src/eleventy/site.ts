// The Eleventy site format: one setup function that both the browser (cms.js edit mode, @11ty/client)
// and the site's build (Node, @11ty/eleventy, scripts/build-11ty.mjs) use, so the live preview and the deployed site match.
//
// Site files (paths relative to the site root), all handed to Eleventy as in-memory "virtual templates":
//   cmsfree.json                    site settings: { "languages": ["en", "de"], "defaultLang": "en", ... } (all keys: global `site`)
//   layouts/*.liquid                layouts and includes
//   content/**/*.{md,liquid,html}   pages (front matter); content/index.md -> /, content/about.md -> /about/
//   content/**/<folder>.json        folder data: applies to every page in that folder and below (e.g. { "tags": "post" })
//   content/blocks/NAME.md          block in the default language, NAME.<lang>.md in another one (not pages)
//   data/NAME.json                  global data `NAME`
//   i18n/<lang>.yaml                strings, one "key: text" line each
//   static/media/*                  images uploaded in the editor (pulled and published by it, served at /media/)
//   static/**                       copied as is by the build (CSS, images, cms.js); the editor loads only static/media/
//
// Template API (Liquid):
//   {% cms_block "HERO.md" %}       block as HTML, with edit markers
//   {% cms_items "SERVICES.md" %}   block split at "### " headings, one <li><div> each, with edit markers
//   {% cms_text "key" %}            string (HTML-escaped), with edit markers; text context only
//   {% cms_page content %}          the page body, with edit markers keyed by the page file (content/posts/x.md): opens the page editor
//   {% cms_field page "title" %}    a front-matter field of a page (a collection item or the current page), HTML-escaped, with markers
//                                   keyed content/posts/x.md#title
//   {% cms_list "posts" %} … {% cms_end %}   marks a list of pages (the folder content/posts/; "" = content/): the editor adds New and Delete
//   {{ "key" | t }}                 string without markers: attributes, <title>
//   {% cms_image "team-photo", "Alt text", "md", "(max-width: 600px) 100vw, 50vw" %}
//                                   <img> with srcset over the image's sizes (static/media/team-photo-<size>.webp), width/height and
//                                   ?v=<version>, with edit markers (image:team-photo): the pencil replaces the image. Size and sizes are optional
//   {{ page.image | cms_img: "lg" }}  URL of an image (by name) in a size, relative to the page: front matter, og:image
//   {{ "/css/site.css" | rel }}     site-root path made relative to the page (works from a domain root and a subfolder)
//   /media/<file> in src/href/srcset of blocks and page bodies (Markdown images) is made relative to the page and versioned the same way
//   {{ lang }}                      page language: front matter `lang`, a pagination alias, else the default language
import { MEDIA_DIR, SITE_CONFIG, escapeHtml, getField, imageConfig, imageSize, isMediaPath, isPageFile, isSitePath, mediaImages, mediaUrl, parseStrings, renderBlock, renderItems } from '../format'
import type { MediaInfo } from '../format'

export { imageSize, isMediaPath, isSitePath }
export type { MediaInfo }

export interface SiteSettings {
  languages: string[] // [] = single-language site
  defaultLang: string
  [key: string]: unknown
}

export function parseSiteSettings(text: string | undefined): SiteSettings {
  let raw: Record<string, unknown> = {}
  try {
    raw = text ? JSON.parse(text) : {}
  } catch {
    /* broken JSON: defaults */
  }
  const languages = Array.isArray(raw.languages) ? (raw.languages as unknown[]).map(String) : []
  const defaultLang = typeof raw.defaultLang === 'string' ? raw.defaultLang : (languages[0] ?? 'en')
  return { ...raw, languages, defaultLang }
}

export const blockFile = (name: string, lang: string, defaultLang: string) => (lang === defaultLang ? `content/blocks/${name}` : `content/blocks/${name.replace(/\.md$/, '')}.${lang}.md`)

// The folder data files that apply to a page, outermost first: content/posts/posts.json for content/posts/x.md.
function folderData(files: Record<string, string>, page: string): Record<string, unknown> {
  const parts = page.split('/').slice(1, -1) // folders below content/
  let data: Record<string, unknown> = {}
  for (let i = 1; i <= parts.length; i++) {
    const dir = parts.slice(0, i)
    const text = files[`content/${dir.join('/')}/${dir[dir.length - 1]}.json`]
    if (!text) continue
    try {
      data = { ...data, ...JSON.parse(text) }
    } catch (err) {
      throw new Error(`content/${dir.join('/')}/${dir[dir.length - 1]}.json: ${(err as Error).message}`)
    }
  }
  return data
}

// Minimal view of Eleventy's config API (the same in @11ty/client and @11ty/eleventy).
interface Cfg {
  setIncludesDirectory(dir: string): void
  addGlobalData(name: string, value: unknown): void
  addTemplate(path: string, content: string, data?: Record<string, unknown>): void
  addShortcode(name: string, fn: (this: Ctx, ...args: any[]) => string): void
  addFilter(name: string, fn: (this: Ctx, ...args: any[]) => string): void
  setLibrary?(ext: string, lib: unknown): void
  addEngine?(ext: string, engine: unknown): void
}
interface LiquidCtx {
  getSync?(path: string[]): unknown
  environments?: Record<string, unknown>
}
// Shortcodes see the Liquid context as this.ctx, filters as this.context.
interface Ctx {
  page?: { url?: string }
  ctx?: LiquidCtx
  context?: LiquidCtx
}
function dataOf(self: Ctx, key: string): unknown {
  const c = self.ctx ?? self.context
  try {
    return c?.getSync?.([key])
  } catch {
    return c?.environments?.[key]
  }
}

// Configures Eleventy with the site files. `files` maps site paths to file text, `media` the images (static/media/) to their size and version.
export function configureSite(cfg: Cfg, files: Record<string, string>, media: Record<string, MediaInfo> = {}): void {
  const site = parseSiteSettings(files[SITE_CONFIG])
  const strings = new Map<string, Record<string, string>>()
  const stringsOf = (lang: string) => {
    if (!strings.has(lang)) strings.set(lang, parseStrings(files[`i18n/${lang}.yaml`] ?? files[`i18n/${lang}.yml`] ?? ''))
    return strings.get(lang)!
  }
  // The page language: front matter `lang` or a pagination alias named lang, else the default language.
  function langOf(self: Ctx): string {
    const v = dataOf(self, 'lang')
    return typeof v === 'string' && v ? v : site.defaultLang
  }
  function block(self: Ctx, name: string): string {
    const lang = langOf(self)
    const path = blockFile(name, lang, site.defaultLang)
    const text = files[path]
    if (text === undefined) throw new Error(`${lang}: no block ${name} (expected ${path})`)
    return text
  }
  function str(self: Ctx, key: string, lang = langOf(self)): string {
    const v = stringsOf(lang)[key] ?? stringsOf(site.defaultLang)[key]
    if (v === undefined) throw new Error(`${lang}: no string "${key}" in i18n/${lang}.yaml or i18n/${site.defaultLang}.yaml`)
    return v
  }

  cfg.setIncludesDirectory('_layouts')
  cfg.addGlobalData('site', site)
  cfg.addGlobalData('languages', site.languages.length ? site.languages : [site.defaultLang])
  cfg.addGlobalData('defaultLang', site.defaultLang)
  for (const [p, text] of Object.entries(files)) {
    const m = /^data\/([^/]+)\.json$/.exec(p)
    if (m) cfg.addGlobalData(m[1], JSON.parse(text))
  }

  // "/css/site.css" on /en/ -> "../css/site.css"; on / -> "./css/site.css".
  function rel(self: Ctx, path: string): string {
    if (!path.startsWith('/')) return path
    const depth = (self.page?.url ?? '/').split('/').filter(Boolean).length
    return (depth ? '../'.repeat(depth) : './') + path.slice(1)
  }

  // Images: static/media/<name>-<size>.webp per configured size, or one file of any type.
  const images = imageConfig(files[SITE_CONFIG])
  const imageList = mediaImages(Object.keys(media), images.sizes)
  const mediaHref = (self: Ctx, path: string) => rel(self, mediaUrl(path)) + (media[path]?.v ? `?v=${media[path].v}` : '')
  // Site-root /media/ links in rendered Markdown: relative to the page, versioned.
  const relMedia = (self: Ctx, html: string) => html.replace(/(\s(?:src|href|srcset)=")\/media\/([^"?#\s]+)/g, (_, pre: string, file: string) => pre + mediaHref(self, `${MEDIA_DIR}/${file}`))
  const isCrop = (size: string | null) => !!images.sizes.find((s) => s.name === size)?.h
  // The file of an image in a size: that size, else the smallest wider one, else the widest. Crop sizes only when asked for.
  function variant(name: string, size?: string): { path: string; width: { size: string | null; path: string }[] } | null {
    const list = imageList.get(name)
    if (!list) return null
    const own = size ? list.find((v) => v.size === size) : undefined
    if (own && isCrop(size!)) return { path: own.path, width: [] }
    const width = list.filter((v) => !isCrop(v.size))
    if (!width.length) return { path: list[0].path, width: [] }
    const want = images.sizes.find((s) => s.name === size)?.w ?? Infinity
    const chosen = own ?? width.find((v) => (media[v.path]?.w ?? 0) >= want) ?? width[width.length - 1]
    return { path: chosen.path, width }
  }
  cfg.addShortcode('cms_image', function (name: string, alt?: string, size?: string, sizesAttr?: string) {
    const found = variant(String(name), size ? String(size) : undefined)
    const a = escapeHtml(String(alt ?? ''))
    if (!found) return `<!--cms:image:${name}--><img alt="${a}" data-cms-missing="${escapeHtml(String(name))}"><!--/cms-->`
    const info = media[found.path]
    let attrs = `src="${mediaHref(this, found.path)}"`
    const set = found.width.filter((v) => media[v.path]?.w)
    if (set.length > 1) {
      attrs += ` srcset="${set.map((v) => `${mediaHref(this, v.path)} ${media[v.path].w}w`).join(', ')}"`
      attrs += ` sizes="${escapeHtml(sizesAttr || (info?.w ? `(max-width: ${info.w}px) 100vw, ${info.w}px` : '100vw'))}"`
    }
    if (info?.w && info.h) attrs += ` width="${info.w}" height="${info.h}"`
    return `<!--cms:image:${name}--><img ${attrs} alt="${a}" loading="lazy" decoding="async"><!--/cms-->`
  })
  cfg.addFilter('cms_img', function (name: string, size?: string) {
    const found = name ? variant(String(name), size ? String(size) : undefined) : null
    return found ? mediaHref(this, found.path) : ''
  })

  cfg.addShortcode('cms_block', function (name: string) {
    return `<!--cms:${name}-->${relMedia(this, renderBlock(block(this, name)))}<!--/cms-->`
  })
  cfg.addShortcode('cms_items', function (name: string) {
    return `<!--cms:${name}:items-->${relMedia(this, renderItems(block(this, name)))}<!--/cms-->`
  })
  cfg.addShortcode('cms_text', function (key: string) {
    return `<!--cms:${key}-->${escapeHtml(str(this, key))}<!--/cms-->`
  })
  cfg.addShortcode('cms_page', function (content: string) {
    return `<!--cms:${dataOf(this, 'cmsPath')}-->${relMedia(this, content ?? '')}<!--/cms-->`
  })
  // The page file of a page object: a collection item carries data.cmsPath; the current `page` only has inputPath, whose prefix differs
  // between Node (a path relative to the working directory) and the browser, so the longest page file that its tail matches wins.
  const pageFiles = Object.keys(files).filter(isPageFile)
  function fileOfPage(self: Ctx, page: any): string {
    const own = page?.data?.cmsPath ?? page?.cmsPath
    if (typeof own === 'string') return own
    const input = String(page?.inputPath ?? '').replace(/\\/g, '/')
    let best = ''
    for (const p of pageFiles) {
      const rel = p.slice('content/'.length)
      if ((input === rel || input.endsWith('/' + rel)) && p.length > best.length) best = p
    }
    return best || String(dataOf(self, 'cmsPath') ?? '')
  }
  cfg.addShortcode('cms_field', function (page: any, field: string) {
    const file = fileOfPage(this, page)
    const value = getField(files[file] ?? '', field) ?? page?.data?.[field] ?? ''
    return `<!--cms:${file}#${field}-->${escapeHtml(value instanceof Date ? value.toISOString().slice(0, 10) : String(value))}<!--/cms-->`
  })
  cfg.addShortcode('cms_list', (folder?: string) => `<!--cms:content/${folder ? String(folder).replace(/^\/+|\/+$/g, '') + '/' : ''}-->`)
  cfg.addShortcode('cms_end', () => '<!--/cms-->')
  cfg.addFilter('t', function (key: string, lang?: string) {
    return escapeHtml(str(this, key, lang || langOf(this)))
  })
  cfg.addFilter('rel', function (path: string) {
    return rel(this, path)
  })

  // Layouts live in layouts/; Eleventy's includes folder is _layouts/ (relative to the virtual input folder).
  for (const [p, text] of Object.entries(files)) {
    if (p.startsWith('layouts/')) cfg.addTemplate('_layouts/' + p.slice('layouts/'.length), text)
    else if (isPageFile(p)) cfg.addTemplate(p.slice('content/'.length), text, { ...folderData(files, p), cmsPath: p })
  }
}
