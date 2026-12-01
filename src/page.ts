// Binds the live page to the model: finds the <!--cms:KEY-->…<!--/cms--> ranges,
// overlays edit pencils, opens the editor and Texts dialogs, and re-renders ranges.
import { model, state } from './state'
import { getField, isBlockKey, isListKey, isMarkerClose, isPageKey, parseMarker, parseStrings, renderKeyHtml, setString, splitKey, splitPageKey } from './format'
import { dialog, showPreviewNotice } from './chrome'
import { blockPath, setFile, stringsPath } from './store'
import { canRestore, deletePage, folderPages, openNewPage, openPageEditor, openPagesPanel, restorePage } from './pages'

interface Rng {
  key: string
  start: Comment
  end: Comment
}

let ranges: Rng[] = []
let overlay: HTMLElement | null = null
// Overlay buttons (pencils, list New, item Delete/Undo) and the box each one sits on.
interface Control {
  btn: HTMLButtonElement
  box: () => DOMRect
  above?: boolean
}
let controls: Control[] = []
// Preview items (unpublished pages shown on a list) and the ranges inside them.
const previews = new Set<Element>()
const previewRanges = new Set<Rng>()
// A single click on a link inside a range waits this long (ms) for a possible second click before it navigates.
const NAV_DELAY = 400
// Query parameter that renders an unpublished page file into the page it is opened on.
const PREVIEW_PARAM = 'cms-preview'

// ---------------------------------------------------------------------------
// Content lookup: the page's language, then the default language
// ---------------------------------------------------------------------------
const stringsOf = (lang: string): Record<string, string> => parseStrings(model.get(stringsPath(lang)) ?? '')

// The file a key lives in for a language: block file or i18n yaml.
const fileOf = (key: string, lang: string) => (isBlockKey(key) ? blockPath(lang, splitKey(key).name) : stringsPath(lang))

// The source text for a key, the file it came from and whether that is not the page's own language.
// Blocks come only from the page's language; strings fall back to the default language, like Hugo's T.
// A page key is the file's own path: the text is the whole file, no fallback.
function lookup(key: string): { text: string; file: string; fallback: boolean } | null {
  if (isPageKey(key)) {
    const { path } = splitPageKey(key)
    const text = model.get(path)
    return text === undefined ? null : { text, file: path, fallback: false }
  }
  for (const from of new Set(isBlockKey(key) ? [state.lang] : [state.lang, state.defaultLang])) {
    const text = isBlockKey(key) ? model.get(blockPath(from, splitKey(key).name)) : stringsOf(from)[key]
    if (text !== undefined) return { text, file: fileOf(key, from), fallback: from !== state.lang }
  }
  return null
}

// Page language = <html lang> if it is a language of the site, else the last directory of the URL path if it is a language folder, else the default language.
export function initLang(): void {
  const htmlLang = document.documentElement.lang
  if (state.langs.includes(htmlLang)) {
    state.lang = htmlLang
    return
  }
  const parts = location.pathname.split('/').filter(Boolean)
  if (parts[parts.length - 1] === 'index.html') parts.pop()
  const last = parts[parts.length - 1]
  state.lang = last && state.langs.includes(last) ? last : state.defaultLang
}

// ---------------------------------------------------------------------------
// Ranges
// ---------------------------------------------------------------------------
// Pairs each cms:KEY comment with the next /cms comment that has the same parent.
function pair(root: Node): Rng[] {
  const found: Rng[] = []
  const open = new Map<Node, Comment>()
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_COMMENT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const c = n as Comment
    const parent = c.parentNode!
    if (parseMarker(c.data) !== null) open.set(parent, c)
    else if (isMarkerClose(c.data) && open.has(parent)) {
      const start = open.get(parent)!
      found.push({ key: parseMarker(start.data)!, start, end: c })
      open.delete(parent)
    }
  }
  return found
}

const scan = (): void => {
  ranges = pair(document.documentElement)
}

// A list range (cms-list partial): not rendered, no pencil; it gets New and its items get Delete.
const isList = (r: Rng) => isListKey(r.key)

// A page body range (it gets a pencil); page field ranges and strings open on double-click only.
const isPageBody = (r: Rng) => isPageKey(r.key) && splitPageKey(r.key).field === null

// Marker ranges found by the last scan: blocks and page bodies (they get pencils), and strings and page fields.
export function rangeCounts(): { blocks: number; pages: number; strings: number } {
  const blocks = ranges.filter((r) => isBlockKey(r.key)).length
  const pages = ranges.filter(isPageBody).length
  return { blocks, pages, strings: ranges.length - blocks - pages - ranges.filter(isList).length }
}

function domRange(r: Rng): Range {
  const range = document.createRange()
  range.setStartAfter(r.start)
  range.setEndBefore(r.end)
  return range
}

// Replaces what sits between the markers; parsed via <template> so <li> works.
function render(r: Rng): void {
  if (isList(r)) return
  const found = lookup(r.key)
  if (!found) return
  while (r.start.nextSibling && r.start.nextSibling !== r.end) r.start.nextSibling.remove()
  const tpl = document.createElement('template')
  try {
    tpl.innerHTML = renderKeyHtml(r.key, found.text)
  } catch (err) {
    tpl.innerHTML = ''
    console.warn('cmsfree: cannot render ' + r.key, err)
  }
  r.end.parentNode!.insertBefore(tpl.content, r.end)
}

function renderName(name: string): void {
  for (const r of ranges) if (splitKey(r.key).name === name) render(r)
  placePencils()
}

// Re-render every range of a page file: its body and all its fields (a title can occur on cards and in the heading).
function renderFile(path: string): void {
  for (const r of ranges) if (isPageKey(r.key) && splitPageKey(r.key).path === path) render(r)
  refreshLists()
}

// Re-render every range (after a pull replaced the content).
export function renderAll(): void {
  for (const r of ranges) render(r)
  refreshLists()
}

// ---------------------------------------------------------------------------
// Lists: items, unpublished state, New and Delete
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

// Points every page marker (body and #field) of file `from` below `root` to file `to`.
function rewriteKeys(root: Node, from: string, to: string): void {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_COMMENT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const c = n as Comment
    const key = parseMarker(c.data)
    if (key && isPageKey(key) && splitPageKey(key).path === from) c.data = 'cms:' + to + key.slice(from.length)
  }
}

// A copy of an item for an unpublished file: its marker keys point to the new file; its links lead to the source's
// page with ?cms-preview=<file>, which renders the new file into that page (Hugo has not built it yet).
function makePreview(src: Element, from: string, to: string): Element {
  const el = src.cloneNode(true) as Element
  el.classList.remove('cms-deleted')
  el.classList.add('cms-new')
  rewriteKeys(el, from, to)
  // Text outside the markers (a date, a summary) still belongs to the copied item: clear it.
  const inside: Range[] = []
  const open = new Map<Node, Comment>()
  const comments = document.createTreeWalker(el, NodeFilter.SHOW_COMMENT)
  for (let n = comments.nextNode(); n; n = comments.nextNode()) {
    const c = n as Comment
    if (parseMarker(c.data) !== null) open.set(c.parentNode!, c)
    else if (isMarkerClose(c.data) && open.has(c.parentNode!)) {
      const r = document.createRange()
      r.setStartAfter(open.get(c.parentNode!)!)
      r.setEndBefore(c)
      inside.push(r)
      open.delete(c.parentNode!)
    }
  }
  const loose: Text[] = []
  const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  for (let n = texts.nextNode(); n; n = texts.nextNode()) if (!inside.some((r) => r.isPointInRange(n!, 0))) loose.push(n as Text)
  for (const t of loose) t.data = ''
  for (const a of [el, ...el.querySelectorAll('a')]) {
    if (!(a instanceof HTMLAnchorElement) || !a.getAttribute('href') || a.getAttribute('href')!.startsWith('#')) continue
    const url = new URL(a.href, location.href)
    if (url.origin !== location.origin) continue
    const query = new URLSearchParams(url.search.toLowerCase()).has('edit') ? url.search : url.search ? url.search + '&edit' : '?edit'
    url.search = query + '&' + PREVIEW_PARAM + '=' + encodeURIComponent(to)
    a.setAttribute('href', url.toString())
  }
  return el
}

// ---------------------------------------------------------------------------
// Preview page: ?cms-preview=<file> renders an unpublished file into this (template) page
// ---------------------------------------------------------------------------
const previewUrl = (): string => {
  const url = new URL(location.href)
  url.searchParams.delete(PREVIEW_PARAM)
  return url.toString()
}

function applyPreviewParam(): void {
  const path = new URLSearchParams(location.search).get(PREVIEW_PARAM)
  if (!path) return
  const close = previewUrl()
  const text = model.get(path)
  if (text === undefined) {
    showPreviewNotice(`Preview of ${path}: this file does not exist any more (deleted or renamed).`, close)
    return
  }
  // The template page's own file: the first page body that is not inside a list.
  const lists = ranges.filter(isList)
  const own = ranges.find((r) => isPageBody(r) && !lists.some((l) => itemsOf(l).some((el) => el.contains(r.start))))
  if (!own) {
    showPreviewNotice(`Preview of ${path}: this page cannot show a preview.`, close)
    return
  }
  const from = splitPageKey(own.key).path
  rewriteKeys(document.documentElement, from, path)
  const oldTitle = getField(model.get(from) ?? '', 'title')
  const newTitle = getField(text, 'title')
  if (oldTitle && newTitle !== undefined) document.title = document.title.split(oldTitle).join(newTitle)
  scan()
  showPreviewNotice(`Preview of ${path}: this page is not built yet. Text that is not in this file (dates, reading time, lists) comes from ${from}.`, close)
}

// Shows the unpublished state on every list and rebuilds the overlay buttons. Runs after each change, a pull and at bind time.
function refreshLists(): void {
  for (const el of previews) el.remove()
  previews.clear()
  ranges = ranges.filter((r) => !previewRanges.has(r))
  previewRanges.clear()
  for (const list of ranges.filter(isList)) {
    const items = itemsOf(list).map((el) => ({ el, file: itemFile(el) }))
    for (const { el, file } of items) if (file) el.classList.toggle('cms-deleted', !model.has(file))
    const first = items.find((i) => i.file)
    if (!first) continue
    const have = new Set(items.map((i) => i.file))
    const date = (p: string) => getField(model.get(p) ?? '', 'date') ?? ''
    // A page missing from the list is not built yet if it was never pushed, or if it is not older than the oldest item
    // shown (pushed, but the build has not run). Older pages are left out on purpose by a shortened list (e.g. the latest 3).
    const shown = items.map((i) => (i.file ? date(i.file) : '')).filter(Boolean)
    const oldest = shown.length ? shown.reduce((a, b) => (a < b ? a : b)) : null
    const unbuilt = (p: string) => !state.base?.files[p] || (oldest !== null && date(p) >= oldest)
    const fresh = folderPages(list.key.slice(0, -1))
      .filter((p) => !have.has(p) && unbuilt(p) && getField(model.get(p) ?? '', 'draft') !== 'true')
      .sort((a, b) => date(b).localeCompare(date(a)) || a.localeCompare(b))
    for (const path of fresh) {
      const el = makePreview(first.el, first.file!, path)
      first.el.before(el)
      previews.add(el)
      for (const r of pair(el)) {
        previewRanges.add(r)
        ranges.push(r)
        render(r)
      }
    }
  }
  buildOverlay()
}

// ---------------------------------------------------------------------------
// Overlay buttons
// ---------------------------------------------------------------------------
function buildOverlay(): void {
  overlay?.remove()
  controls = []
  overlay = document.createElement('div')
  overlay.className = 'cms-overlay'
  const add = (text: string, title: string, cls: string, box: () => DOMRect, onClick: () => void, above = false) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'cms-pencil ' + cls
    b.textContent = text
    b.title = title
    b.addEventListener('click', onClick)
    overlay!.append(b)
    controls.push({ btn: b, box, above })
  }
  for (const r of ranges.filter((x) => isBlockKey(x.key) || isPageBody(x))) {
    add(
      '✎',
      'Edit ' + (isPageKey(r.key) ? r.key : splitKey(r.key).name),
      '',
      () => domRange(r).getBoundingClientRect(),
      () => openEditor(r.key),
    )
  }
  for (const list of ranges.filter(isList)) {
    const folder = list.key.slice(0, -1)
    // An empty list has no box of its own: use its parent's.
    const listBox = () => {
      const rect = domRange(list).getBoundingClientRect()
      return rect.width || rect.height ? rect : (list.start.parentElement?.getBoundingClientRect() ?? rect)
    }
    add('＋ New', `New page in ${folder}/`, 'cms-wide', listBox, () => openNewPage(folder, renderFile), true)
    for (const item of itemsOf(list)) {
      const file = itemFile(item)
      if (!file) continue
      const box = () => item.getBoundingClientRect()
      if (model.has(file)) add('🗑', 'Delete ' + file, 'cms-trash', box, () => deletePage(file) && renderFile(file))
      else if (canRestore(file)) {
        add('↶', 'Undo delete', 'cms-trash', box, () => {
          restorePage(file)
          renderFile(file)
        })
      }
    }
  }
  document.body.append(overlay)
  placePencils()
}

// Positions each button at the top-right of its box, in document coordinates; hidden when the box is not visible.
function placePencils(): void {
  for (const { btn, box, above } of controls) {
    const rect = box()
    if (!rect.width && !rect.height) {
      btn.style.display = 'none'
      continue
    }
    btn.style.display = ''
    btn.style.left = `${Math.round(rect.right + window.scrollX - btn.offsetWidth - 4)}px`
    btn.style.top = `${Math.round(rect.top + window.scrollY + (above ? -btn.offsetHeight - 2 : 4))}px`
  }
}

// ---------------------------------------------------------------------------
// Editor dialog
// ---------------------------------------------------------------------------
export function openEditor(key: string): void {
  if (isPageKey(key)) {
    const { path, field } = splitPageKey(key)
    openPageEditor(path, field, renderFile)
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
      <button type="button" class="cms-btn cms-cancel">Cancel</button>
      <button type="button" class="cms-btn cms-primary cms-ok">OK</button>
    </div>`
  ;(d.querySelector('h2') as HTMLElement).textContent = state.langs.length ? `${name} (${state.lang})` : name
  const note = d.querySelector('.cms-note') as HTMLElement
  if (!found || found.fallback) {
    note.hidden = false
    const shown = found ? ` (shown: ${found.file})` : ''
    note.textContent = `No ${state.lang} text yet${shown}. OK ${block ? 'creates' : `adds "${key}" to`} ${fileOf(key, state.lang)}.`
  }
  const area = d.querySelector('textarea') as HTMLTextAreaElement
  area.value = found?.text ?? ''
  if (!block) area.style.minHeight = '8em'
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
  const { name } = splitKey(key)
  const file = fileOf(key, state.lang)
  setFile(file, isBlockKey(key) ? text : setString(model.get(file) ?? '', key, text))
  renderName(name)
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
    <h3>Strings</h3>
    <p>Strings used in attributes (alt, title, meta description) change on the page only after the next build.</p>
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
  const box = d.querySelector('.cms-strings') as HTMLElement
  for (const k of keys) {
    const label = document.createElement('label')
    label.textContent = k
    const input = document.createElement('input')
    input.value = own[k] ?? ''
    if (fb[k] !== undefined) input.placeholder = fb[k]
    input.addEventListener('change', () => {
      setFile(yaml, setString(model.get(yaml) ?? '', k, input.value))
      renderName(k)
    })
    label.append(input)
    box.append(label)
  }
  d.querySelector('.cms-close')!.addEventListener('click', () => d.close())
  d.showModal()
}

// Pages panel: the page files of the page's language (list, edit, new, delete).
export function openPages(): void {
  openPagesPanel(renderFile)
}

// ---------------------------------------------------------------------------
// Bind
// ---------------------------------------------------------------------------
// Links to other pages of the site keep ?edit: same-origin, not a pure #hash, and no file extension other than .html.
function keepEditInLinks(): void {
  for (const a of document.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    if (a.getAttribute('href')!.startsWith('#')) continue
    const url = new URL(a.href, location.href)
    if (url.origin !== location.origin || (/\.[A-Za-z0-9]+$/.test(url.pathname) && !/\.html$/i.test(url.pathname))) continue
    if (!new URLSearchParams(url.search.toLowerCase()).has('edit')) {
      url.search = url.search ? url.search + '&edit' : '?edit'
      a.href = url.toString()
    }
  }
}

export function bindPage(): void {
  scan()
  applyPreviewParam()
  // The served page shows the last build; show the local drafts instead.
  for (const r of ranges) render(r)
  keepEditInLinks()
  refreshLists()
  window.addEventListener('resize', placePencils)
  window.setInterval(placePencils, 1000)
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
