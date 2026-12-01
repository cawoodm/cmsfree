// The content format helpers: pure functions, no DOM, no FSA. cms.js uses them to re-render edited keys in the browser.
// The output must stay identical to what a site's Hugo build produces (see hugo/layouts/_partials/): marked with gfm, same items split, same escaping.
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
// A key is "NAME.md", "NAME.md:items", an i18n string key ("menu_home") or a page key: "content/<file>.md" (body) or "content/<file>.md#field" (front-matter field).
export function splitKey(key: string): { name: string; items: boolean } {
  const m = /^(.*?)(:items)?$/.exec(key)!
  return { name: m[1], items: !!m[2] }
}

// A list key is a content folder ('content/posts/', root 'content/'): it marks a list of pages that Hugo builds; the editor adds New and Delete there.
export function isListKey(key: string): boolean {
  return key.startsWith('content/') && key.endsWith('/')
}

export function isPageKey(key: string): boolean {
  return key.startsWith('content/') && !key.endsWith('/')
}

export function isBlockKey(key: string): boolean {
  return !isPageKey(key) && splitKey(key).name.endsWith('.md')
}

// "content/posts/x.md#title" -> { path: "content/posts/x.md", field: "title" }; without "#" the key is the body (field null).
export function splitPageKey(key: string): { path: string; field: string | null } {
  const at = key.indexOf('#')
  return at < 0 ? { path: key, field: null } : { path: key.slice(0, at), field: key.slice(at + 1) }
}

// The key of an opening marker comment (its text, without <!-- -->), or null.
export function parseMarker(commentText: string): string | null {
  return commentText.startsWith('cms:') ? commentText.slice(4) : null
}

export function isMarkerClose(commentText: string): boolean {
  return commentText === '/cms'
}

// Renders the HTML for one key from its source text: Markdown, a plain string, or (page keys) the whole page file.
export function renderKeyHtml(key: string, source: string): string {
  if (isPageKey(key)) {
    const { field } = splitPageKey(key)
    return field === null ? renderPageBody(source) : escapeHtml(getField(source, field) ?? '')
  }
  if (!isBlockKey(key)) return escapeHtml(source)
  return splitKey(key).items ? renderItems(source) : renderBlock(source)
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

// Replaces the line of `field` in place or appends it to the front matter (creating the block if there is none). Strings are quoted like i18n values, booleans stay bare.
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

// What Hugo puts in .Content: the body without front matter, the "<!--more-->" summary divider dropped.
export function renderPageBody(text: string): string {
  return renderBlock(splitFrontMatter(text).body.replace(/^[ \t]*<!--more-->[ \t]*(?:\r?\n|$)/gm, ''))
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

// Files the editor loads, edits, pulls and publishes (paths relative to the site root), in Hugo's default layout
// (one content folder, translation by file name):
//   content/blocks/NAME.md          block in the default language (or the only language)
//   content/blocks/NAME.<lang>.md   block in another language
//   content/**/*.md                 pages (x.md in the default language, x.<lang>.md in another)
//   i18n/<lang>.yaml                strings
//   hugo.toml                       read-only: defaultContentLanguage and the [languages.<lang>] tables
export const SITE_CONFIG = 'hugo.toml'
export const isSitePath = (p: string) => /^content\/(?:[^/]+\/)*[^/]+\.md$/.test(p) || /^i18n\/[^/]+\.ya?ml$/.test(p) || p === SITE_CONFIG

// A page file: any content/**/*.md that is not a block.
export const isPageFile = (p: string) => /^content\/(?:[^/]+\/)*[^/]+\.md$/.test(p) && !p.startsWith('content/blocks/')

// The language of a page file: <lang> of x.<lang>.md for a lang in `langs`, else the default language.
export function pageFileLang(path: string, langs: string[], defaultLang: string): string {
  const m = /\.([A-Za-z0-9_-]+)\.md$/.exec(path)
  return m && langs.includes(m[1]) ? m[1] : defaultLang
}

// defaultContentLanguage of hugo.toml (Hugo's own default is "en").
export function parseDefaultLang(toml: string | undefined): string {
  const m = /^\s*defaultContentLanguage\s*=\s*["']([^"']+)["']/m.exec(toml ?? '')
  return m ? m[1] : 'en'
}

// The languages of hugo.toml: the [languages.<lang>] tables (not deeper ones such as [languages.en.params]), sorted. [] = single-language site.
export function parseLanguages(toml: string | undefined): string[] {
  const langs = new Set<string>()
  for (const m of (toml ?? '').matchAll(/^\s*\[\s*languages\.([A-Za-z0-9_-]+)\s*\]\s*$/gm)) langs.add(m[1])
  return [...langs].sort()
}

// File of block NAME.md in a language: NAME.md in the default language, NAME.<lang>.md in the others.
export function blockFile(name: string, lang: string, defaultLang: string): string {
  return lang === defaultLang ? `content/blocks/${name}` : `content/blocks/${name.replace(/\.md$/, '')}.${lang}.md`
}

// Git blob SHA-1: sha1("blob " + byteLength + "\0" + utf8 bytes), as hex.
export async function blobSha(text: string): Promise<string> {
  const body = new TextEncoder().encode(text)
  const head = new TextEncoder().encode(`blob ${body.length}\0`)
  const all = new Uint8Array(head.length + body.length)
  all.set(head)
  all.set(body, head.length)
  const digest = await crypto.subtle.digest('SHA-1', all)
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}
