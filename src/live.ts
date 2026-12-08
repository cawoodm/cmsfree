// Live rendering for Eleventy-format sites (proof of concept): renders the whole site from the in-memory model with
// Eleventy in the browser and swaps the current page's <body> for the result, so every edit (blocks, strings, page files,
// layouts) shows at once, exactly as the site's build will render it.
import { media, model } from './state'
import { setStatus } from './chrome'
import { mediaInfo, updateStatus } from './store'
import type { MediaInfo } from './format'
import { saveBuild } from './build'

declare const __CMSFREE_ENGINE_DEV__: string

interface BuiltPage {
  url: string | false
  inputPath: string
  content: string
}
type Engine = { buildSite(files: Record<string, string>, media: Record<string, MediaInfo>): Promise<BuiltPage[]> }

// cms.js's own URL, read while the script runs: dist/cms-engine.js sits next to it.
const scriptSrc = (document.currentScript as HTMLScriptElement | null)?.src || ''
let engine: Promise<Engine> | null = null

// The engine (Eleventy + Liquid + Markdown) is a separate file, loaded only in edit mode.
function loadEngine(): Promise<Engine> {
  if (!engine) {
    const url = import.meta.env.DEV ? `/@fs/${__CMSFREE_ENGINE_DEV__}` : new URL('cms-engine.js', scriptSrc || location.href).href
    engine = import(/* @vite-ignore */ url) as Promise<Engine>
  }
  return engine
}

// The page of the build for a URL path ("/repo/en/" when the site is served from /repo/): the longest page URL the path ends with.
function pageFor(pages: BuiltPage[], pathname: string): BuiltPage | undefined {
  const path = pathname.replace(/index\.html$/, '').replace(/([^/])$/, '$1/')
  let best: BuiltPage | undefined
  for (const p of pages) if (p.url && path.endsWith(p.url) && (!best || p.url.length > (best.url as string).length)) best = p
  return best
}

// ?cms-url=/posts/new-post/ (edit mode): render that page of the in-memory build instead of the page this URL serves, so a page that is
// not deployed yet (a new post) can still be viewed and edited. Links in the rendered page lead to other pages the same way (page.ts).
export const cmsUrlParam = (): string | null => new URLSearchParams(location.search).get('cms-url')

const normalPath = (pathname: string) => pathname.replace(/index\.html$/, '').replace(/([^/])$/, '$1/')

// The built page behind a URL path of the site (also when it is served from a subfolder), if there is one.
export const pageAt = (pathname: string): BuiltPage | undefined => pageFor(pages, pathname)

// The page this document was loaded from (location.pathname), as opposed to the page being shown (cms-url).
export const entryPage = (): BuiltPage | undefined => pageFor(pages, location.pathname)

// The site URL of a source file (content/posts/x.md -> /posts/x/) in the last build: the page whose input path ends with the file's path below content/.
export function urlOfFile(file: string): string | undefined {
  const rel = file.replace(/^content\//, '')
  let best: BuiltPage | undefined
  for (const p of pages) {
    const input = p.inputPath.replace(/\\/g, '/')
    if (p.url && (input === rel || input.endsWith('/' + rel)) && (!best || input.length > best.inputPath.length)) best = p
  }
  return best ? (best.url as string) : undefined
}

const isCms = (n: Node) => n instanceof Element && (/^cms-/.test(n.id) || [...n.classList].some((c) => c.startsWith('cms-')))

export let pages: BuiltPage[] = []
export let buildOk = false // the last build succeeded (liveRender can still return false when this URL is not a page)
let running: Promise<boolean> | null = null
let again = false

// Rebuilds the site and replaces this page's body (cmsfree's own elements stay). Returns false on a template error.
export function liveRender(): Promise<boolean> {
  if (running) {
    again = true
    return running
  }
  running = (async () => {
    let ok = false
    do {
      again = false
      ok = await renderOnce()
    } while (again)
    running = null
    return ok
  })()
  return running
}

let lastError = ''
async function renderOnce(): Promise<boolean> {
  const t = performance.now()
  try {
    const { buildSite } = await loadEngine()
    pages = await buildSite(Object.fromEntries(model), await mediaInfo())
    buildOk = true
    saveBuild(pages)
  } catch (err) {
    buildOk = false
    // Eleventy wraps the real problem ("no block NOPE.md") in "Having trouble writing …": report the innermost cause.
    let e = err as { message: string; originalError?: unknown; cause?: unknown }
    while (e.originalError || e.cause) e = (e.originalError ?? e.cause) as typeof e
    lastError = e.message.split('\n')[0]
    setStatus('Template error: ' + lastError)
    console.warn('cmsfree: site build failed', err)
    return false
  }
  const wanted = cmsUrlParam()
  const entry = entryPage()
  const page = wanted ? pageFor(pages, wanted) : entry
  if (!page) {
    setStatus(`This URL (${wanted ?? location.pathname}) is not a page of the site.`)
    return false
  }
  // The shown page is not the one this URL serves: relative links and images in it are relative to its own URL, so point <base> there.
  let base = document.getElementById('cms-base') as HTMLBaseElement | null
  if (page !== entry) {
    const prefix = entry ? normalPath(location.pathname).slice(0, -(entry.url as string).length) : ''
    base ??= document.head.appendChild(Object.assign(document.createElement('base'), { id: 'cms-base' }))
    base.href = location.origin + prefix + page.url
  } else base?.remove()
  const doc = new DOMParser().parseFromString(page.content, 'text/html')
  document.title = doc.title
  if (doc.documentElement.lang) document.documentElement.lang = doc.documentElement.lang
  // Scripts parsed by DOMParser never run, so the site's own scripts (and the cms.js loader) are not started again.
  // cmsfree's own nodes stay where they are (an open <dialog> must not be moved: it would stop being modal); the page's nodes come after them.
  for (const n of [...document.body.childNodes]) if (!isCms(n)) n.remove()
  for (const a of [...document.body.attributes]) if (a.name !== 'style') document.body.removeAttribute(a.name)
  for (const a of [...doc.body.attributes]) if (a.name !== 'style') document.body.setAttribute(a.name, a.value)
  document.body.append(...doc.body.childNodes)
  showLocalMedia(document.body)
  if (lastError) {
    lastError = ''
    void updateStatus()
  }
  console.debug(`cmsfree: rendered ${pages.length} pages in ${Math.round(performance.now() - t)} ms`)
  return true
}

// ---------------------------------------------------------------------------
// Images from this browser: an upload is not on the server until it is published and built, so every image URL that points at
// /media/<file> is shown from the local copy (a blob: URL, made once per file content).
// ---------------------------------------------------------------------------
const blobs = new Map<string, { bytes: Uint8Array; url: string }>()
const MIME: Record<string, string> = { svg: 'image/svg+xml', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif' }

// The blob: URL of a media file, or null when there is no such file here.
export function mediaBlobUrl(path: string): string | null {
  const bytes = media.get(path)
  const cached = blobs.get(path)
  if (cached && cached.bytes !== bytes) {
    URL.revokeObjectURL(cached.url)
    blobs.delete(path)
  }
  if (!bytes) return null
  if (cached?.bytes === bytes) return cached.url
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: MIME[path.slice(path.lastIndexOf('.') + 1).toLowerCase()] ?? '' }))
  blobs.set(path, { bytes, url })
  return url
}

// The local file behind an image URL ("../media/x-md.webp?v=1a2b3c4d" -> static/media/x-md.webp), or null.
function localOf(url: string): string | null {
  try {
    const m = /\/media\/([^/]+)$/.exec(new URL(url, document.baseURI).pathname)
    return m ? `static/media/${decodeURIComponent(m[1])}` : null
  } catch {
    return null
  }
}

function showLocalMedia(root: ParentNode): void {
  const swap = (url: string) => {
    const p = localOf(url)
    return (p && mediaBlobUrl(p)) || url
  }
  for (const el of root.querySelectorAll<HTMLImageElement | HTMLSourceElement>('img[src], source[src]')) el.setAttribute('src', swap(el.getAttribute('src')!))
  for (const el of root.querySelectorAll('img[srcset], source[srcset]'))
    el.setAttribute(
      'srcset',
      el
        .getAttribute('srcset')!
        .split(',')
        .map((part) => part.trim().replace(/^\S+/, swap))
        .join(', '),
    )
}
