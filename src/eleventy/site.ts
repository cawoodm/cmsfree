// The Eleventy site format (proof of concept): one setup function that both the browser (cms.js edit mode, @11ty/client)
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
//   static/**                       copied as is by the build (CSS, images, cms.js); never loaded by the editor
//
// Template API (Liquid):
//   {% cms_block "HERO.md" %}       block as HTML, with edit markers
//   {% cms_items "SERVICES.md" %}   block split at "### " headings, one <li><div> each, with edit markers
//   {% cms_text "key" %}            string (HTML-escaped), with edit markers; text context only
//   {% cms_page content %}          the page body, with edit markers (the editor edits the page file)
//   {{ "key" | t }}                 string without markers: attributes, <title>
//   {{ "/css/site.css" | rel }}     site-root path made relative to the page (works from a domain root and a subfolder)
//   {{ lang }}                      page language: front matter `lang`, a pagination alias, else the default language
import { ELEVENTY_CONFIG, escapeHtml, isEleventyPath, parseStrings, renderBlock, renderItems } from '../format'

export { isEleventyPath }

export const SITE_JSON = ELEVENTY_CONFIG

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

const isPage = (p: string) => /^content\/.+\.(md|liquid|html)$/.test(p) && !p.startsWith('content/blocks/')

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

// Configures Eleventy with the site files. `files` maps site paths to file text.
export function configureSite(cfg: Cfg, files: Record<string, string>): void {
  const site = parseSiteSettings(files[SITE_JSON])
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

  cfg.addShortcode('cms_block', function (name: string) {
    return `<!--cms:${name}-->${renderBlock(block(this, name))}<!--/cms-->`
  })
  cfg.addShortcode('cms_items', function (name: string) {
    return `<!--cms:${name}:items-->${renderItems(block(this, name))}<!--/cms-->`
  })
  cfg.addShortcode('cms_text', function (key: string) {
    return `<!--cms:${key}-->${escapeHtml(str(this, key))}<!--/cms-->`
  })
  cfg.addShortcode('cms_page', function (content: string) {
    return `<!--cms:page:${dataOf(this, 'cmsPath')}-->${content ?? ''}<!--/cms-->`
  })
  cfg.addFilter('t', function (key: string, lang?: string) {
    return escapeHtml(str(this, key, lang || langOf(this)))
  })
  // "/css/site.css" on /en/ -> "../css/site.css"; on / -> "./css/site.css". Like Hugo's relativeURLs.
  cfg.addFilter('rel', function (path: string) {
    if (!path.startsWith('/')) return path
    const depth = (this.page?.url ?? '/').split('/').filter(Boolean).length
    return (depth ? '../'.repeat(depth) : './') + path.slice(1)
  })

  // Layouts live in layouts/; Eleventy's includes folder is _layouts/ (relative to the virtual input folder).
  for (const [p, text] of Object.entries(files)) {
    if (p.startsWith('layouts/')) cfg.addTemplate('_layouts/' + p.slice('layouts/'.length), text)
    else if (isPage(p)) cfg.addTemplate(p.slice('content/'.length), text, { ...folderData(files, p), cmsPath: p })
  }
}
