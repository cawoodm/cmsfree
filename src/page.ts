// Binds the live page to the model: finds the <!--cms:KEY-->…<!--/cms--> ranges,
// overlays edit pencils, opens the editor and Texts dialogs, and re-renders the page.
import { media, model, state } from './state'
import { isBlockKey, isImageKey, isListKey, isMarkerClose, isPageKey, parseMarker, parseStrings, setString, splitKey, splitPageKey } from './format'
import { dialog } from './chrome'
import { blockPath, setFile, stringsPath } from './store'
import { cmsUrlParam, entryPage, liveRender, pageAt, urlOfFile } from './live'
import { deletePage, openNewPage, openPageEditor, openPagesPanel } from './pages'
import type { PageHooks } from './pages'
import { insertAtCursor, markdownImage, openImageDialog, openMediaPanel } from './media'
import type { MediaHooks } from './media'
import { canEncodeWebp } from './image'

interface Rng {
  key: string
  start: Comment
  end: Comment
}

// An overlay button and the box it sits on (a function: the layout changes).
interface Control {
  btn: HTMLButtonElement
  box: () => DOMRect
  above: boolean // above the box instead of inside its top-right corner
  slot: number // 0 = rightmost; each slot moves one button width to the left
}

let ranges: Rng[] = []
let canUpload = false // this browser encodes WebP: image pencils and uploads (canEncodeWebp)
let overlay: HTMLElement | null = null
let controls: Control[] = []
// A single click on a link inside a range waits this long (ms) for a possible second click before it navigates.
const NAV_DELAY = 400

// ---------------------------------------------------------------------------
// Content lookup: the page's language, then the default language
// ---------------------------------------------------------------------------
const stringsOf = (lang: string): Record<string, string> => parseStrings(model.get(stringsPath(lang)) ?? '')

// "page:<file>" (opened from the Texts panel) edits a whole source file as text: pages with front matter, layouts, data, cmsfree.json.
// (Page keys, "content/x.md" and "content/x.md#title", open the page editor of pages.ts instead.)
const pageFile = (key: string) => (key.startsWith('page:') ? key.slice(5) : null)

// The file a key lives in for a language: page file, block file or i18n yaml.
const fileOf = (key: string, lang: string) => pageFile(key) ?? (isBlockKey(key) ? blockPath(lang, splitKey(key).name) : stringsPath(lang))

// The source text for a key, the file it came from and whether that is not the page's own language.
// Blocks come only from the page's language; strings fall back to the default language, like the `t` filter.
function lookup(key: string): { text: string; file: string; fallback: boolean } | null {
  const pf = pageFile(key)
  if (pf) return model.has(pf) ? { text: model.get(pf)!, file: pf, fallback: false } : null
  for (const from of new Set(isBlockKey(key) ? [state.lang] : [state.lang, state.defaultLang])) {
    const text = isBlockKey(key) ? model.get(blockPath(from, splitKey(key).name)) : stringsOf(from)[key]
    if (text !== undefined) return { text, file: fileOf(key, from), fallback: from !== state.lang }
  }
  return null
}

// Page language = the rendered page's <html lang> if it is a site language, else the default language.
export function initLang(): void {
  const l = document.documentElement.lang
  state.lang = state.langs.includes(l) ? l : state.defaultLang
}

// ---------------------------------------------------------------------------
// Ranges
// ---------------------------------------------------------------------------
// Pairs each cms:KEY comment with the next /cms comment that has the same parent.
function scan(): void {
  ranges = []
  const open = new Map<Node, Comment>()
  const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_COMMENT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const c = n as Comment
    const parent = c.parentNode!
    if (parseMarker(c.data) !== null) open.set(parent, c)
    else if (isMarkerClose(c.data) && open.has(parent)) {
      const start = open.get(parent)!
      ranges.push({ key: parseMarker(start.data)!, start, end: c })
      open.delete(parent)
    }
  }
}

// A list range (cms_list … cms_end): no pencil, not editable itself; it gets ＋ New and its items 🗑.
const isList = (r: Rng) => isListKey(r.key)

// An image range (cms_image): gets a pencil where uploads work.
const isImage = (r: Rng) => isImageKey(r.key)

// A page body range (it gets a pencil); page field ranges and strings open on double-click only.
const isPageBody = (r: Rng) => isPageKey(r.key) && splitPageKey(r.key).field === null

// Marker ranges found by the last scan: blocks and page bodies (they get pencils), and strings and page fields.
export function rangeCounts(): { blocks: number; pages: number; strings: number } {
  const blocks = ranges.filter((r) => isBlockKey(r.key)).length
  const pages = ranges.filter(isPageBody).length
  return { blocks, pages, strings: ranges.length - blocks - pages - ranges.filter(isList).length - ranges.filter(isImage).length }
}

function domRange(r: Rng): Range {
  const range = document.createRange()
  range.setStartAfter(r.start)
  range.setEndBefore(r.end)
  return range
}

// Re-render the page (after an edit or a pull replaced the content).
export const renderAll = (): Promise<void> => rerender()

// Rebuild the site in the browser, swap in the new page and bind it again.
async function rerender(): Promise<void> {
  if (!(await liveRender())) return
  initLang()
  rebind()
}

function rebind(): void {
  scan()
  buildOverlay()
  keepEditInLinks()
}

// Shows a page of the build in this document (?cms-url=…): no reload, the address bar follows, Back goes to the page before.
async function viewUrl(siteUrl: string): Promise<void> {
  const url = new URL(location.href)
  if (entryPage()?.url === siteUrl) url.searchParams.delete('cms-url')
  else url.searchParams.set('cms-url', siteUrl)
  history.pushState(null, '', url)
  await rerender()
  window.scrollTo(0, 0)
}

// Shows the page of a source file: a page that is not deployed yet is rendered from the in-memory build.
async function viewFile(file: string): Promise<void> {
  const url = urlOfFile(file)
  if (url) await viewUrl(url)
}

// What pages.ts needs from this module.
const pageHooks: PageHooks = { onChange: () => rerender(), onView: viewFile }
const mediaHooks: MediaHooks = { onChange: () => rerender() }

// The Images panel (bar button).
export function openMedia(): void {
  void openMediaPanel(mediaHooks)
}

// ---------------------------------------------------------------------------
// Overlay buttons: pencils on blocks and page bodies; ＋ New on lists, 🗑 on their items
// ---------------------------------------------------------------------------
// The items of a list range: the elements between its markers.
function itemsOf(list: Rng): Element[] {
  const items: Element[] = []
  for (let n = list.start.nextSibling; n && n !== list.end; n = n.nextSibling) if (n instanceof Element) items.push(n)
  return items
}

// The file of an item: the path of the first page key (body or field) of a range inside it.
function itemFile(item: Element): string | null {
  const r = ranges.find((x) => isPageKey(x.key) && item.contains(x.start))
  return r ? splitPageKey(r.key).path : null
}

function buildOverlay(): void {
  overlay?.remove()
  controls = []
  overlay = document.createElement('div')
  overlay.className = 'cms-overlay'
  const add = (text: string, title: string, cls: string, box: () => DOMRect, onClick: () => void, above = false, slot = 0) => {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'cms-pencil ' + cls
    btn.textContent = text
    btn.title = title
    btn.addEventListener('click', onClick)
    overlay!.append(btn)
    controls.push({ btn, box, above, slot })
  }
  for (const r of ranges.filter((x) => isBlockKey(x.key) || isPageBody(x))) {
    add(
      '✎',
      'Edit ' + (isPageKey(r.key) ? r.key : (pageFile(r.key) ?? splitKey(r.key).name)),
      '',
      () => domRange(r).getBoundingClientRect(),
      () => openEditor(r.key),
    )
  }
  if (canUpload)
    for (const r of ranges.filter(isImage))
      add(
        '✎',
        'Replace the image ' + r.key.slice('image:'.length),
        '',
        () => domRange(r).getBoundingClientRect(),
        () => openEditor(r.key),
      )
  for (const list of ranges.filter(isList)) {
    const folder = list.key.slice(0, -1)
    // An empty list has no box of its own: use its parent's.
    const listBox = () => {
      const rect = domRange(list).getBoundingClientRect()
      return rect.width || rect.height ? rect : (list.start.parentElement?.getBoundingClientRect() ?? rect)
    }
    add('＋ New', `New page in ${folder}/`, 'cms-wide', listBox, () => openNewPage(folder, pageHooks), true)
    for (const item of itemsOf(list)) {
      const file = itemFile(item)
      if (!file) continue
      const itemBox = () => item.getBoundingClientRect()
      add('🗑', 'Delete ' + file, 'cms-trash', itemBox, () => void deletePage(file, pageHooks))
      add('✎', 'Edit ' + file, '', itemBox, () => openPageEditor(file, null, pageHooks.onChange), false, 1)
    }
  }
  document.body.append(overlay)
  placePencils()
}

// Positions each button at the top-right of its box, in document coordinates; hidden when the box is not visible.
function placePencils(): void {
  for (const { btn, box, above, slot } of controls) {
    const rect = box()
    if (!rect.width && !rect.height) {
      btn.style.display = 'none'
      continue
    }
    btn.style.display = ''
    btn.style.left = `${Math.round(rect.right + window.scrollX - btn.offsetWidth - 4 - slot * (btn.offsetWidth + 4))}px`
    btn.style.top = `${Math.round(rect.top + window.scrollY + (above ? -btn.offsetHeight - 2 : 4))}px`
  }
}

// ---------------------------------------------------------------------------
// Editor dialog
// ---------------------------------------------------------------------------
export function openEditor(key: string): void {
  if (isImageKey(key)) {
    openImageDialog(key.slice('image:'.length), mediaHooks)
    return
  }
  if (isPageKey(key)) {
    const { path, field } = splitPageKey(key)
    openPageEditor(path, field, pageHooks.onChange)
    return
  }
  const { name } = splitKey(key)
  const block = isBlockKey(key)
  const found = lookup(key)
  const d = dialog()
  d.innerHTML = `
    <h2></h2>
    <p class="cms-note" hidden></p>
    <textarea spellcheck="true"></textarea>
    <div class="cms-row">
      <button type="button" class="cms-btn cms-insert-image" hidden>Image…</button>
      <button type="button" class="cms-btn cms-cancel">Cancel</button>
      <button type="button" class="cms-btn cms-primary cms-ok">OK</button>
    </div>`
  ;(d.querySelector('h2') as HTMLElement).textContent = pageFile(key) ?? (state.langs.length ? `${name} (${state.lang})` : name)
  const note = d.querySelector('.cms-note') as HTMLElement
  if (!found || found.fallback) {
    note.hidden = false
    const shown = found ? ` (shown: ${found.file})` : ''
    note.textContent = `No ${state.lang} text yet${shown}. OK ${block ? 'creates' : `adds "${key}" to`} ${fileOf(key, state.lang)}.`
  }
  const area = d.querySelector('textarea') as HTMLTextAreaElement
  area.value = found?.text ?? ''
  if (!block) area.style.minHeight = '8em'
  // Blocks are Markdown: Image… inserts ![](/media/…) at the cursor (choose or upload).
  const insert = d.querySelector('.cms-insert-image') as HTMLButtonElement
  if (block && (canUpload || media.size)) {
    insert.hidden = false
    insert.addEventListener('click', () => void openMediaPanel(mediaHooks, true).then((n) => n && insertAtCursor(area, markdownImage(n))))
  }
  const ok = () => {
    if (area.value !== (found?.text ?? '') || found?.fallback) apply(key, area.value)
    d.close()
  }
  d.querySelector('.cms-ok')!.addEventListener('click', ok)
  d.querySelector('.cms-cancel')!.addEventListener('click', () => d.close())
  d.showModal()
  area.focus()
}

// Writes the new text to the page's own language (autosave follows) and re-renders the page.
function apply(key: string, text: string): void {
  const file = fileOf(key, state.lang)
  setFile(file, isBlockKey(key) || pageFile(key) ? text : setString(model.get(file) ?? '', key, text))
  renderAll()
}

// ---------------------------------------------------------------------------
// Texts panel: the blocks on this page and the i18n strings (own language + default language)
// ---------------------------------------------------------------------------
export function openTexts(): void {
  const blockRanges = new Map<string, Rng>()
  for (const r of ranges) if (isBlockKey(r.key) && !blockRanges.has(splitKey(r.key).name)) blockRanges.set(splitKey(r.key).name, r)
  const yaml = stringsPath(state.lang)
  const own = stringsOf(state.lang)
  const fb = state.lang === state.defaultLang ? {} : stringsOf(state.defaultLang)
  const keys = [...new Set([...Object.keys(fb), ...Object.keys(own)])]

  const d = dialog()
  d.innerHTML = `
    <h2></h2>
    <h3>Blocks</h3>
    <div class="cms-list cms-blocks"></div>
    <div class="cms-files"><h3>Files</h3><p>Pages, layouts and data of the site. Changes render at once.</p><div class="cms-list cms-filelist"></div></div>
    <h3>Strings</h3>
    <div class="cms-strings"></div>
    <div class="cms-row"><button type="button" class="cms-btn cms-primary cms-close">Close</button></div>`
  ;(d.querySelector('h2') as HTMLElement).textContent = state.langs.length ? `Texts (${state.lang})` : 'Texts'
  const blocks = d.querySelector('.cms-blocks') as HTMLElement
  for (const [n, r] of [...blockRanges].sort(([a], [b]) => a.localeCompare(b))) {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'cms-btn'
    b.textContent = n
    b.addEventListener('click', () => openEditor(n))
    blocks.append(b)
  }
  // Every source file (pages, layouts, data, site settings) can be edited and re-renders the page.
  const list = d.querySelector('.cms-filelist') as HTMLElement
  for (const f of [...model.keys()].filter((p) => !p.startsWith('content/blocks/') && !p.startsWith('i18n/')).sort()) {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'cms-btn'
    b.textContent = f
    b.addEventListener('click', () => openEditor('page:' + f))
    list.append(b)
  }
  const box = d.querySelector('.cms-strings') as HTMLElement
  for (const k of keys) {
    const label = document.createElement('label')
    label.textContent = k
    const input = document.createElement('input')
    input.value = own[k] ?? ''
    if (fb[k] !== undefined) input.placeholder = fb[k]
    input.addEventListener('change', () => {
      setFile(yaml, setString(model.get(yaml) ?? '', k, input.value))
      renderAll()
    })
    label.append(input)
    box.append(label)
  }
  d.querySelector('.cms-close')!.addEventListener('click', () => d.close())
  d.showModal()
}

// Pages panel: the page files, with edit, view, delete and new.
export function openPages(): void {
  openPagesPanel(pageHooks)
}

// ---------------------------------------------------------------------------
// Bind
// ---------------------------------------------------------------------------
// Links to other pages of the site stay in edit mode: same-origin, not a pure #hash, and no file extension other than .html.
// A link to a page of the build leads to the page this document was loaded from plus ?edit&cms-url=<page URL>: that page need not be
// deployed (a new post), and an unpublished edit shows. Other links just get ?edit.
function keepEditInLinks(): void {
  const entry = entryPage()
  const hashHref = (raw: string) => location.pathname + location.search + raw
  for (const a of document.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    const raw = a.getAttribute('href')!
    // While another page is shown, <base> points at it: a pure #hash would leave this document.
    if (raw.startsWith('#')) {
      if (cmsUrlParam()) a.setAttribute('href', hashHref(raw))
      continue
    }
    const url = new URL(a.href, location.href)
    if (url.origin !== location.origin || (/\.[A-Za-z0-9]+$/.test(url.pathname) && !/\.html$/i.test(url.pathname))) continue
    const target = pageAt(url.pathname)
    if (target && target !== entry) {
      a.href = `${location.pathname}?edit&cms-url=${encodeURIComponent(target.url as string)}${url.hash}`
    } else if (!new URLSearchParams(url.search.toLowerCase()).has('edit')) {
      // The page this document was loaded from: its own URL (which may differ from the one being shown).
      if (target) url.pathname = location.pathname
      url.search = url.search ? url.search + '&edit' : '?edit'
      a.href = url.toString()
    }
  }
}

export async function bindPage(): Promise<void> {
  canUpload = await canEncodeWebp()
  // The served page shows the last build; render the local files instead.
  await liveRender()
  initLang()
  rebind()
  window.addEventListener('resize', placePencils)
  window.setInterval(placePencils, 1000)
  window.addEventListener('popstate', () => void rerender())
  // Double-click inside any range opens its editor. A link inside a range still navigates on a single click,
  // after a short delay so that the second click of a double-click can cancel it.
  // The caret node gives the exact text under the pointer; a string directly inside its element (<a>##key##</a>) is matched by that parent.
  const rangeAt = (x: number, y: number, target: EventTarget | null) => {
    const node = document.caretRangeFromPoint?.(x, y)?.startContainer ?? (target as Node | null)
    const el = target instanceof Element ? target : null
    return ranges.find((r) => !isList(r) && ((node && domRange(r).isPointInRange(node, 0)) || (!isBlockKey(r.key) && !isPageBody(r) && el && r.start.parentNode === el)))
  }
  document.addEventListener('dblclick', (e) => {
    if (e.target instanceof Element && e.target.closest('.cms-overlay')) return
    const r = rangeAt(e.clientX, e.clientY, e.target)
    if (r) {
      e.preventDefault()
      openEditor(r.key)
    }
  })
  let pendingNav: number | undefined
  document.addEventListener(
    'click',
    (e) => {
      const a = e.target instanceof Element ? e.target.closest('a') : null
      // Modified clicks (new tab, new window) are left to the browser.
      if (!a || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || !rangeAt(e.clientX, e.clientY, a)) return
      e.preventDefault()
      window.clearTimeout(pendingNav)
      if (e.detail > 1) return // second click of a double-click: the dblclick handler edits
      const href = a.href
      const newTab = a.target === '_blank'
      pendingNav = window.setTimeout(() => (newTab ? window.open(href, '_blank', 'noopener') : location.assign(href)), NAV_DELAY)
    },
    true,
  )
}
