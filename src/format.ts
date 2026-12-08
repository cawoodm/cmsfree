// The content format helpers: pure functions, no DOM, no storage. The in-browser and the Node build of a site (src/eleventy/site.ts) both use them,
// so the editor shows what the deployed site will be: marked with gfm, same items split, same escaping.
import { Marked } from 'marked'

const marked = new Marked({ gfm: true })

export function escapeHtml(value: string): string {
  const map: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
  return String(value).replace(/[&<>"']/g, (c) => map[c])
}

export function renderBlock(markdown: string): string {
  return (marked.parse(markdown) as string).trim()
}

// Splits at "### " headings, one <li> per part. The <div> keeps the heading and all paragraphs together as one flex child.
export function renderItems(markdown: string): string {
  const parts = markdown
    .split(/^(?=### )/m)
    .map((part) => part.trim())
    .filter(Boolean)
  if (parts.length && !parts[0].startsWith('### ')) throw new Error('##…:items## block must start with a "### " heading, found text before it')
  return parts.map((part) => `<li><div>${(marked.parse(part) as string).trim()}</div></li>`).join('\n')
}

// ---------------------------------------------------------------------------
// Keys and markers
// ---------------------------------------------------------------------------
// A key is "NAME.md", "NAME.md:items", an i18n string key ("menu_home"), a page key ("content/posts/x.md" = the page body, "content/posts/x.md#title" =
// a front-matter field), a list key ("content/posts/", root "content/"), "image:<name>" (an image) or "page:<file>" (a whole source file, edited as text).
export function splitKey(key: string): { name: string; items: boolean } {
  const m = /^(.*?)(:items)?$/.exec(key)!
  return { name: m[1], items: !!m[2] }
}

// A list key is a content folder: it marks a list of pages (cms_list … cms_end); the editor adds New and Delete there. It is never rendered.
export function isListKey(key: string): boolean {
  return key.startsWith('content/') && key.endsWith('/')
}

export function isPageKey(key: string): boolean {
  return key.startsWith('content/') && !key.endsWith('/')
}

// "content/posts/x.md#title" -> { path: "content/posts/x.md", field: "title" }; without "#" the key is the body (field null).
export function splitPageKey(key: string): { path: string; field: string | null } {
  const at = key.indexOf('#')
  return at < 0 ? { path: key, field: null } : { path: key.slice(0, at), field: key.slice(at + 1) }
}

export function isBlockKey(key: string): boolean {
  return !isPageKey(key) && splitKey(key).name.endsWith('.md')
}

// An image key, "image:team-photo" (from cms_image): the pencil replaces the image.
export function isImageKey(key: string): boolean {
  return key.startsWith('image:')
}

// The key of an opening marker comment (its text, without <!-- -->), or null.
export function parseMarker(commentText: string): string | null {
  return commentText.startsWith('cms:') ? commentText.slice(4) : null
}

export function isMarkerClose(commentText: string): boolean {
  return commentText === '/cms'
}

// ---------------------------------------------------------------------------
// i18n/<lang>.yaml: one "key: text" line each
// ---------------------------------------------------------------------------
export function parseStrings(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const m = /^([A-Za-z0-9_]+)\s*:(?:\s+(.*))?$/.exec(line)
    if (!m) continue
    out[m[1]] = parseValue((m[2] ?? '').trim())
  }
  return out
}

function parseValue(v: string): string {
  if (v.startsWith('"')) {
    // JSON-style escapes; find the closing quote
    let i = 1
    while (i < v.length && v[i] !== '"') i += v[i] === '\\' ? 2 : 1
    try {
      return JSON.parse(v.slice(0, i + 1))
    } catch {
      return v.slice(1, i)
    }
  }
  if (v.startsWith("'")) {
    let s = ''
    for (let i = 1; i < v.length; i++) {
      if (v[i] === "'") {
        if (v[i + 1] === "'") {
          s += "'"
          i++
        } else break
      } else s += v[i]
    }
    return s
  }
  const c = v.search(/\s#/)
  return (c >= 0 ? v.slice(0, c) : v).trim()
}

function formatValue(value: string): string {
  const needsQuotes =
    value === '' ||
    /^\s|\s$/.test(value) ||
    /: |\s#|:$/.test(value) ||
    /[\r\n]/.test(value) ||
    /^[-?:,[\]{}#&*!|>'"%@`]/.test(value) ||
    /^(true|false|yes|no|on|off|null|~)$/i.test(value) ||
    /^[-+]?(\d[\d_]*\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(value)
  return needsQuotes ? JSON.stringify(value) : value
}

// Replaces the line of `key` in place (keeps order and comments), or appends it.
export function setString(yamlText: string, key: string, value: string): string {
  const eol = yamlText.includes('\r\n') ? '\r\n' : '\n'
  const lines = yamlText.split(/\r?\n/)
  const line = `${key}: ${formatValue(value)}`
  const at = lines.findIndex((l) => l.startsWith(key + ':') || l.startsWith(key + ' :'))
  if (at >= 0) lines[at] = line
  else if (lines[lines.length - 1] === '') lines.splice(lines.length - 1, 0, line)
  else lines.push(line)
  return lines.join(eol)
}

// ---------------------------------------------------------------------------
// Pages: content/**/*.md with YAML front matter (--- fences, flat "key: value" lines)
// ---------------------------------------------------------------------------
// `front` is the whole block with its fences and line ends (null if the file has none), so front + body === text.
export function splitFrontMatter(text: string): { front: string | null; body: string } {
  const m = /^---[ \t]*\r?\n(?:[\s\S]*?\r?\n)?---[ \t]*(?:\r?\n|$)/.exec(text)
  return m ? { front: m[0], body: text.slice(m[0].length) } : { front: null, body: text }
}

// The value of a top-level front-matter line (indented lines belong to lists or maps and are skipped).
export function getField(text: string, field: string): string | undefined {
  const { front } = splitFrontMatter(text)
  if (front === null) return undefined
  return parseStrings(
    front
      .split(/\r?\n/)
      .filter((l) => !/^\s/.test(l))
      .join('\n'),
  )[field]
}

// Replaces the line of `field` in place or appends it to the front matter (creating the block if there is none); every other line stays byte for byte.
// Strings are quoted like i18n values, booleans stay bare.
export function setField(text: string, field: string, value: string | boolean): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const line = `${field}: ${typeof value === 'boolean' ? String(value) : formatValue(value)}`
  const { front, body } = splitFrontMatter(text)
  if (front === null) return `---${eol}${line}${eol}---${eol}${text}`
  const lines = front.split(/(?<=\n)/)
  const close = lines.length - 1
  const at = lines.findIndex((l, i) => i > 0 && i < close && (l.startsWith(field + ':') || l.startsWith(field + ' :')))
  if (at >= 0) lines[at] = line + (/\r?\n$/.exec(lines[at])?.[0] ?? '')
  else lines.splice(close, 0, line + eol)
  return lines.join('') + body
}

// "Night train: Vienna → Trieste" -> "night-train-vienna-trieste"
export function slugify(title: string): string {
  const slug = title
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return slug || 'post'
}

// A page source file: content/**/*.{md,liquid,html} that is not a block.
export const isPageFile = (p: string) => /^content\/.+\.(md|liquid|html)$/.test(p) && !p.startsWith('content/blocks/')

// The site: files the editor loads, edits, pulls and publishes (paths relative to the site root; see docs/ELEVENTY.md). It renders the whole
// site in the browser, so it needs every source file: pages, layouts, data, blocks, strings and the settings. static/ is not loaded, except the images in
// static/media/ (isMediaPath, binary, kept apart from the text files).
// cmsfree.json marks a site and holds its settings.
export const SITE_CONFIG = 'cmsfree.json'
export const isSitePath = (p: string) =>
  p === SITE_CONFIG || /^content\/.+\.(md|liquid|html|json)$/.test(p) || /^layouts\/.+\.(liquid|html)$/.test(p) || /^data\/[^/]+\.json$/.test(p) || /^i18n\/[^/]+\.ya?ml$/.test(p)
// The folders and files a pull replaces.
export const SITE_ROOTS = ['content', 'i18n', 'layouts', 'data', SITE_CONFIG]

// File of block NAME.md in a language: NAME.md in the default language, NAME.<lang>.md in the others.
export function blockFile(name: string, lang: string, defaultLang: string): string {
  return lang === defaultLang ? `content/blocks/${name}` : `content/blocks/${name.replace(/\.md$/, '')}.${lang}.md`
}

// Git blob SHA-1: sha1("blob " + byteLength + "\0" + bytes), as hex. Text is UTF-8 encoded.
export async function blobSha(content: string | Uint8Array): Promise<string> {
  const body = typeof content === 'string' ? new TextEncoder().encode(content) : content
  const head = new TextEncoder().encode(`blob ${body.length}\0`)
  const all = new Uint8Array(head.length + body.length)
  all.set(head)
  all.set(body, head.length)
  const digest = await crypto.subtle.digest('SHA-1', all)
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

// ---------------------------------------------------------------------------
// Images: static/media/ (binary files, pulled and published with the site files, served at /media/)
// ---------------------------------------------------------------------------
export const MEDIA_DIR = 'static/media'
export const isMediaPath = (p: string) => /^static\/media\/[^/]+\.(webp|avif|png|jpe?g|gif|svg)$/i.test(p)
// Site URL of a media file: static/media/x.webp -> /media/x.webp
export const mediaUrl = (p: string) => p.slice('static'.length)

// A size an upload is resized to: max width `w`, or with `h` a crop to exactly w × h (cover, centred).
export interface ImageSize {
  name: string
  w: number
  h?: number
}
export interface ImageConfig {
  quality: number // WebP quality 0..1
  sizes: ImageSize[] // smallest first
  maxInputMB: number
}
// Width, height and a version (the first 8 hex digits of the git blob SHA) of each media file: what templates need for <img>.
export interface MediaInfo {
  w: number
  h: number
  v: string
}

export const DEFAULT_IMAGE_SIZES: Record<string, number> = { sm: 480, md: 960, lg: 1600 }

// `images` of cmsfree.json: { "quality": 0.82, "sizes": { "sm": 480, "thumb": { "w": 400, "h": 400 } }, "maxInputMB": 25 }.
export function imageConfig(siteText: string | undefined): ImageConfig {
  let raw: any = {}
  try {
    raw = JSON.parse(siteText ?? '{}').images ?? {}
  } catch {
    /* defaults */
  }
  const sizes: ImageSize[] = []
  for (const [name, v] of Object.entries((raw.sizes && typeof raw.sizes === 'object' ? raw.sizes : DEFAULT_IMAGE_SIZES) as Record<string, unknown>)) {
    if (!/^[a-z0-9]+$/i.test(name)) continue
    if (typeof v === 'number' && v > 0) sizes.push({ name, w: Math.round(v) })
    else if (v && typeof v === 'object' && Number((v as any).w) > 0)
      sizes.push({ name, w: Math.round(Number((v as any).w)), ...(Number((v as any).h) > 0 ? { h: Math.round(Number((v as any).h)) } : {}) })
  }
  if (!sizes.length) for (const [name, w] of Object.entries(DEFAULT_IMAGE_SIZES)) sizes.push({ name, w })
  sizes.sort((a, b) => a.w - b.w)
  const quality = Number(raw.quality)
  const maxInputMB = Number(raw.maxInputMB)
  return { quality: quality > 0 && quality <= 1 ? quality : 0.82, sizes, maxInputMB: maxInputMB > 0 ? maxInputMB : 25 }
}

// static/media/team-photo-md.webp -> { name: "team-photo", size: "md" } when md is a configured size; any other file is an image of its own
// (name = file name without extension, size null).
export function mediaName(path: string, sizes: ImageSize[]): { name: string; size: string | null } {
  const file = path.slice(path.lastIndexOf('/') + 1)
  const m = /^(.+)-([a-z0-9]+)\.webp$/i.exec(file)
  if (m && sizes.some((s) => s.name === m[2])) return { name: m[1], size: m[2] }
  return { name: file.replace(/\.[^.]+$/, ''), size: null }
}

// The images in a set of media paths: name -> its files, in the order of the configured sizes.
export function mediaImages(paths: Iterable<string>, sizes: ImageSize[]): Map<string, { size: string | null; path: string }[]> {
  const out = new Map<string, { size: string | null; path: string }[]>()
  for (const path of paths) {
    if (!isMediaPath(path)) continue
    const { name, size } = mediaName(path, sizes)
    out.set(name, [...(out.get(name) ?? []), { size, path }])
  }
  const order = (s: string | null) => (s === null ? -1 : sizes.findIndex((x) => x.name === s))
  for (const list of out.values()) list.sort((a, b) => order(a.size) - order(b.size))
  return new Map([...out].sort(([a], [b]) => a.localeCompare(b)))
}

// Pixel size from the file header (PNG, GIF, JPEG, WebP, SVG width/height or viewBox); null if unknown.
export function imageSize(b: Uint8Array): { w: number; h: number } | null {
  const ascii = (at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n))
  const u16be = (at: number) => (b[at] << 8) | b[at + 1]
  const u32be = (at: number) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0
  if (b.length >= 24 && b[0] === 0x89 && ascii(1, 3) === 'PNG') return { w: u32be(16), h: u32be(20) }
  if (b.length >= 10 && ascii(0, 3) === 'GIF') return { w: b[6] | (b[7] << 8), h: b[8] | (b[9] << 8) }
  if (b.length >= 30 && ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') {
    const kind = ascii(12, 4)
    if (kind === 'VP8 ') return { w: (b[26] | (b[27] << 8)) & 0x3fff, h: (b[28] | (b[29] << 8)) & 0x3fff }
    if (kind === 'VP8L') return { w: 1 + (((b[22] & 0x3f) << 8) | b[21]), h: 1 + (((b[24] & 0x0f) << 10) | (b[23] << 2) | ((b[22] & 0xc0) >> 6)) }
    if (kind === 'VP8X') return { w: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), h: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) }
    return null
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    // Walk the segments to the first SOFn (C0-CF, except C4 DHT, C8 JPG, CC DAC).
    let i = 2
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null
      const marker = b[i + 1]
      if (marker === 0xff) {
        i++
        continue
      }
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { w: u16be(i + 7), h: u16be(i + 5) }
      i += 2 + u16be(i + 2)
    }
    return null
  }
  const head = new TextDecoder().decode(b.subarray(0, 4096))
  const svg = /<svg\b[^>]*>/i.exec(head)?.[0]
  if (svg) {
    const attr = (n: string) => new RegExp(`\\s${n}\\s*=\\s*["']\\s*([\\d.]+)(px)?\\s*["']`, 'i').exec(svg)
    const w = attr('width')
    const h = attr('height')
    if (w && h) return { w: Math.round(+w[1]), h: Math.round(+h[1]) }
    const vb = /\sviewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(svg)
    if (vb) return { w: Math.round(+vb[1]), h: Math.round(+vb[2]) }
  }
  return null
}
