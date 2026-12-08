// UI chrome: injected edit CSS, the top bar (status + buttons), dialog helper,
// the view-mode re-entry launcher, and edit-mode detection/entry/exit. Imports
// only state. The bar's buttons call injected handlers (`barActions`) that the
// entry registers, so this module never imports the store/github/page modules.
import { EDITOR_FLAG } from './state'

// package.json version, injected by Vite (`define` in vite.config.ts).
declare const __CMSFREE_VERSION__: string

const BAR_HEIGHT = 40
const REPO_URL = 'https://github.com/cawoodm/cmsfree'

// Sites ship no cms CSS: everything the editor needs is injected here, namespaced with "cms-".
const CSS = `
.cms-bar{position:fixed;top:0;left:0;right:0;height:${BAR_HEIGHT}px;z-index:2147483000;display:flex;align-items:center;gap:10px;padding:0 12px;box-sizing:border-box;background:#22262b;color:#e8eaed;font:13px/1 system-ui,sans-serif;box-shadow:0 1px 4px rgba(0,0,0,.35)}
.cms-bar *{box-sizing:border-box}
.cms-msg{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cms-actions{display:flex;gap:6px}
.cms-spacer{flex:1}
.cms-btn{font:inherit;padding:6px 12px;border:1px solid #5a6270;border-radius:6px;background:transparent;color:inherit;cursor:pointer}
.cms-btn:hover:not(:disabled){background:#33383f}
.cms-btn:disabled{opacity:.45;cursor:default}
.cms-btn.cms-primary{background:#3b82f6;border-color:#3b82f6;color:#fff}
.cms-btn.cms-primary:hover:not(:disabled){background:#2f6fd6}
.cms-icon{padding:6px 9px}
.cms-btn svg{display:block}
.cms-icon:has(svg){padding:5px 8px}
.cms-btn.cms-copy{flex:none;padding:3px;border:none;opacity:.6}
.cms-btn.cms-copy:hover{opacity:1}
.cms-btn.cms-alert{background:#d97706;border-color:#d97706;color:#fff}
.cms-btn.cms-alert:hover:not(:disabled){background:#b45f05}
.cms-launch{position:fixed;top:0;left:0;z-index:2147483000;width:26px;height:26px;padding:0;border:none;border-bottom-right-radius:8px;cursor:pointer;background:#22262b;color:#e8eaed;font:14px/26px system-ui,sans-serif;opacity:.35;transition:opacity .15s}
.cms-launch:hover{opacity:1}
.cms-overlay{position:absolute;top:0;left:0;width:0;height:0;z-index:2147482000}
.cms-pencil{position:absolute;width:26px;height:26px;padding:0;border:none;border-radius:50%;background:#3b82f6;color:#fff;font:14px/26px system-ui,sans-serif;cursor:pointer;box-shadow:0 1px 4px rgba(0,0,0,.4);opacity:.66}
.cms-pencil:hover{opacity:1}
.cms-pencil.cms-wide{white-space:nowrap;width:auto;padding:0 10px;border-radius:13px;font:600 12px/26px system-ui,sans-serif}
.cms-pencil.cms-trash{background:#b42318}
.cms-dialog{margin:auto;width:min(720px,92vw);max-height:86vh;padding:18px;border:none;border-radius:10px;background:#fff;color:#1b1f24;font:14px/1.4 system-ui,sans-serif;box-shadow:0 10px 40px rgba(0,0,0,.4);overflow:auto}
.cms-dialog::backdrop{background:rgba(0,0,0,.45)}
.cms-dialog h2{margin:0 0 10px;font:600 16px/1.3 system-ui,sans-serif}
.cms-dialog h3{margin:16px 0 6px;font:600 13px/1.3 system-ui,sans-serif;text-transform:uppercase;letter-spacing:.04em;color:#59626d}
.cms-dialog p{margin:0 0 10px;color:#59626d}
.cms-dialog label{display:block;margin:0 0 10px;font-weight:600}
.cms-dialog label span{display:block;font-weight:400;color:#59626d;font-size:12px}
.cms-dialog textarea,.cms-dialog input{display:block;width:100%;margin-top:4px;padding:8px;border:1px solid #c3c9d0;border-radius:6px;font:14px/1.4 system-ui,sans-serif;color:#1b1f24;background:#fff}
.cms-dialog textarea{min-height:46vh;font:13px/1.5 ui-monospace,Consolas,monospace;resize:vertical}
.cms-dialog .cms-row{display:flex;gap:8px;justify-content:flex-end;margin-top:12px}
.cms-dialog .cms-btn{border-color:#c3c9d0;color:#1b1f24}
.cms-dialog .cms-btn:hover:not(:disabled){background:#eef0f3}
.cms-dialog .cms-btn.cms-primary{background:#3b82f6;border-color:#3b82f6;color:#fff}
.cms-dialog.cms-pageeditor{margin:auto 16px auto auto;width:min(460px,92vw)}
.cms-dialog.cms-pageeditor::backdrop{background:rgba(0,0,0,.18)}
.cms-dialog.cms-pageeditor textarea{min-height:30vh}
.cms-dialog label.cms-check{display:flex;align-items:center;gap:8px}
.cms-dialog label.cms-check input{display:inline-block;width:auto;margin:0}
.cms-dialog .cms-pagerow{display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid #eef0f3}
.cms-dialog .cms-pagerow .cms-grow{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cms-dialog .cms-pagerow small{color:#59626d}
.cms-dialog .cms-badge{display:inline-block;margin-left:4px;padding:1px 6px;border-radius:8px;background:#eef0f3;color:#59626d;font-size:11px}
.cms-dialog .cms-newpage{display:flex;gap:8px;align-items:flex-end}
.cms-dialog .cms-newpage label{margin:0}
.cms-dialog .cms-newpage input,.cms-dialog .cms-newpage select{margin-top:4px}
.cms-dialog .cms-list{display:flex;flex-wrap:wrap;gap:6px}
.cms-dialog [hidden]{display:none}
.cms-dialog .cms-copy-link{margin-right:auto}
.cms-dialog label .cms-field{display:flex;gap:6px;font-size:inherit;color:inherit}
.cms-dialog .cms-field input{flex:1;min-width:0}
.cms-dialog .cms-field .cms-btn{margin-top:4px}
.cms-dialog h2 .cms-gh{display:inline-block;margin-left:6px;color:#59626d;vertical-align:-2px}
.cms-dialog h2 .cms-gh:hover{color:#1b1f24}
.cms-dialog .cms-invalid input{border-color:#dc2626;background:#fef2f2}
.cms-dialog .cms-warn input{border-color:#d97706}
.cms-dialog label .cms-problem{margin-top:2px;color:#dc2626}
.cms-dialog label.cms-warn .cms-problem{color:#b45309}
.cms-dialog p.cms-problem-note{color:#dc2626}
.cms-dialog.cms-about{width:min(420px,92vw);text-align:center}
.cms-dialog.cms-about h2{font-size:22px;margin-bottom:2px}
.cms-dialog.cms-about .cms-version{font-size:12px}
.cms-dialog.cms-about a{color:#3b82f6}
.cms-dialog.cms-about .cms-row{justify-content:center}
.cms-dialog .cms-insert-image{margin-right:auto}
img[data-cms-missing]{display:inline-block;min-width:160px;min-height:100px;background:#eef0f3;outline:2px dashed #c3c9d0;outline-offset:-2px}
.cms-dialog .cms-drop{margin:0 0 12px;padding:14px;border:2px dashed #c3c9d0;border-radius:8px;text-align:center;color:#59626d}
.cms-dialog .cms-drop.cms-over{border-color:#3b82f6;background:#eff6ff}
.cms-dialog .cms-drop .cms-btn{margin-left:4px}
.cms-dialog .cms-media{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px}
.cms-dialog .cms-card{display:flex;flex-direction:column;gap:4px;min-width:0;padding:6px;border:1px solid #e3e6ea;border-radius:8px;font-size:12px}
.cms-dialog .cms-card img{width:100%;height:100px;object-fit:contain;border-radius:4px;background:repeating-conic-gradient(#f1f2f4 0 25%,#fff 0 50%) 0 0/16px 16px}
.cms-dialog .cms-card .cms-name{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cms-dialog .cms-card small{color:#59626d}
.cms-dialog .cms-card-row{display:flex;flex-wrap:wrap;gap:4px}
.cms-dialog .cms-card-row .cms-btn{padding:3px 8px;font-size:12px}
.cms-dialog .cms-card.cms-pickable{cursor:pointer}
.cms-dialog .cms-card.cms-pickable:hover{border-color:#3b82f6;background:#eff6ff}
.cms-dialog img.cms-preview{display:block;max-width:100%;max-height:50vh;margin:0 auto 10px;border-radius:6px}
.cms-dialog img.cms-preview[hidden]{display:none}
`

export function injectStyles(): void {
  if (document.getElementById('cms-style')) return
  const style = document.createElement('style')
  style.id = 'cms-style'
  style.textContent = CSS
  document.head.append(style)
}

// ---------------------------------------------------------------------------
// Edit-mode detection + entry/exit
// ---------------------------------------------------------------------------
export function isEditMode(): boolean {
  return new URLSearchParams(location.search.toLowerCase()).has('edit')
}

// Leaves edit mode: same page without `?edit` (and without `cms-url`: the page this URL serves). The beforeunload handler still warns while a save is pending.
export function exitEditMode(): void {
  const url = new URL(location.href)
  for (const key of [...url.searchParams.keys()]) if (key.toLowerCase() === 'edit' || key === 'cms-url') url.searchParams.delete(key)
  location.href = url.toString()
}

// Re-enter edit mode on the CURRENT page: add `?edit` (keeping path + hash).
export function enterEditMode(): void {
  location.href = location.pathname + location.search + (location.search ? '&' : '?') + 'edit' + location.hash
}

// A small fixed pencil at the top-left corner (view mode, returning editors).
export function showEditLauncher(): void {
  if (document.getElementById('cms-launch')) return
  injectStyles()
  const btn = document.createElement('button')
  btn.id = 'cms-launch'
  btn.className = 'cms-launch'
  btn.type = 'button'
  btn.title = 'Edit this site'
  btn.setAttribute('aria-label', 'Edit this site')
  btn.textContent = '✎'
  btn.addEventListener('click', enterEditMode)
  document.body.appendChild(btn)
}

export function rememberEditor(): void {
  try {
    localStorage.setItem(EDITOR_FLAG, '1')
  } catch {
    /* storage blocked */
  }
}

export function isReturningEditor(): boolean {
  try {
    return localStorage.getItem(EDITOR_FLAG) === '1'
  } catch {
    return false
  }
}

// ---------------------------------------------------------------------------
// Top edit bar:  [ status ] [ transient actions ] ........ [ Pages ] [ Images ] [ Texts ] [ ↓ ] [ ↑ ] [ ⤓ ] [ ⚙ ] [ ? ] [ × ]
// ↓ pulls from GitHub, ↑ pushes (publishes); both only in browser mode. ⤓ downloads the built site as a .zip.
// ---------------------------------------------------------------------------
export const barActions = {
  onPull: () => {},
  onPublish: () => {},
  onDownloadSite: () => {},
  onTexts: () => {},
  onPages: () => {},
  onMedia: () => {},
  onSettings: () => {},
}

export interface BarAction {
  label: string
  onClick: () => void
}

const svg = (body: string) =>
  `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`
const ICON_COG = svg(
  '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
)
const ICON_COPY = svg('<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>')
const ICON_CHECK = svg('<polyline points="20 6 9 17 4 12"/>')

// Copies the whole status message (the bar may cut it off) and shows a tick for a moment.
async function copyStatus(btn: HTMLButtonElement): Promise<void> {
  const text = (document.querySelector('#cms-bar .cms-msg') as HTMLElement | null)?.textContent ?? ''
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    return
  }
  btn.innerHTML = ICON_CHECK
  setTimeout(() => (btn.innerHTML = ICON_COPY), 1200)
}

function button(label: string, cls: string, onClick: () => void, title?: string): HTMLButtonElement {
  const b = document.createElement('button')
  b.type = 'button'
  b.className = 'cms-btn ' + cls
  b.textContent = label
  if (title) {
    b.title = title
    b.setAttribute('aria-label', title)
  }
  b.addEventListener('click', onClick)
  return b
}

export function ensureBar(): HTMLElement {
  let bar = document.getElementById('cms-bar')
  if (bar) return bar
  injectStyles()
  bar = document.createElement('div')
  bar.id = 'cms-bar'
  bar.className = 'cms-bar'
  const msg = document.createElement('span')
  msg.className = 'cms-msg'
  const actions = document.createElement('span')
  actions.className = 'cms-actions'
  const spacer = document.createElement('span')
  spacer.className = 'cms-spacer'
  const pagesBtn = button('Pages', 'cms-pages', () => barActions.onPages(), 'Pages: list, edit, view, create and delete')
  const mediaBtn = button('Images', 'cms-media-btn', () => barActions.onMedia(), 'Images: upload, replace and delete')
  const texts = button('Texts', 'cms-texts', () => barActions.onTexts())
  const pull = button('↓', 'cms-pull cms-icon', () => barActions.onPull(), 'Pull: get the latest changes from GitHub')
  const publish = button('↑', 'cms-publish cms-icon cms-primary', () => barActions.onPublish(), 'Push: publish your changes to GitHub')
  const site = button('⤓', 'cms-download-site cms-icon', () => barActions.onDownloadSite(), 'Download the site: the built pages (unpublished edits included) plus static/ from GitHub, as a .zip')
  const gear = button('', 'cms-gear cms-icon', () => barActions.onSettings(), 'GitHub settings')
  gear.innerHTML = ICON_COG
  const copy = button('', 'cms-copy', () => void copyStatus(copy), 'Copy the full message')
  copy.innerHTML = ICON_COPY
  copy.style.display = 'none'
  const help = button('?', 'cms-help cms-icon', showAbout, 'About cmsfree')
  const done = button('×', 'cms-done cms-icon', exitEditMode, 'Exit edit mode')
  for (const b of [pagesBtn, mediaBtn, texts, pull, publish, site]) b.style.display = 'none'
  bar.append(msg, copy, actions, spacer, pagesBtn, mediaBtn, texts, pull, publish, site, gear, help, done)
  document.body.prepend(bar)
  document.body.style.paddingTop = `${BAR_HEIGHT}px` // push the page down below the fixed bar
  return bar
}

// Set the status message plus optional inline action buttons.
export function setStatus(message: string, ...actions: BarAction[]): void {
  const bar = ensureBar()
  const msg = bar.querySelector('.cms-msg') as HTMLElement
  msg.textContent = message
  msg.title = message
  ;(bar.querySelector('.cms-copy') as HTMLElement).style.display = message ? '' : 'none'
  const box = bar.querySelector('.cms-actions') as HTMLElement
  box.textContent = ''
  for (const a of actions) box.append(button(a.label, '', a.onClick))
}

// `publish` shows or hides both ↓ and ↑ (browser mode only). `remoteChanged` highlights ↓.
export function setButtons(b: { texts?: boolean; media?: boolean; publish?: boolean; publishEnabled?: boolean; download?: boolean; gear?: boolean; remoteChanged?: boolean }): void {
  const bar = ensureBar()
  const set = (sel: string, show: boolean | undefined) => {
    if (show !== undefined) (bar.querySelector(sel) as HTMLElement).style.display = show ? '' : 'none'
  }
  set('.cms-pages', b.texts)
  set('.cms-texts', b.texts)
  set('.cms-media-btn', b.media)
  set('.cms-pull', b.publish)
  set('.cms-publish', b.publish)
  set('.cms-download-site', b.download)
  set('.cms-gear', b.gear)
  if (b.publishEnabled !== undefined) (bar.querySelector('.cms-publish') as HTMLButtonElement).disabled = !b.publishEnabled
  if (b.remoteChanged !== undefined) bar.querySelector('.cms-pull')!.classList.toggle('cms-alert', b.remoteChanged)
}

// A fresh modal <dialog> that removes itself when closed.
// Esc and a click outside close it; Ctrl/Cmd+Enter clicks its primary button (OK, Save, Close).
export function dialog(className = ''): HTMLDialogElement {
  injectStyles()
  const d = document.createElement('dialog')
  d.className = ('cms-dialog ' + className).trim()
  // Blur first so a pending input "change" (Texts panel) still fires before the dialog goes away.
  const dismiss = () => {
    ;(document.activeElement as HTMLElement | null)?.blur()
    d.close()
  }
  d.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      dismiss()
    } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      ;(document.activeElement as HTMLElement | null)?.blur()
      d.querySelector<HTMLButtonElement>('.cms-primary')?.click()
    }
  })
  // Outside = on the backdrop. Both press and release must be outside, so a text selection dragged out of the box does not close it.
  const outside = (e: MouseEvent) => {
    const r = d.getBoundingClientRect()
    return e.target === d && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
  }
  let downOutside = false
  d.addEventListener('mousedown', (e) => (downOutside = outside(e)))
  d.addEventListener('click', (e) => {
    if (downOutside && outside(e)) dismiss()
    downOutside = false
  })
  d.addEventListener('close', () => d.remove())
  document.body.append(d)
  return d
}

// An error dialog: a title and one paragraph per line, with Reload and Close.
export function showError(title: string, lines: string[]): void {
  const d = dialog()
  const h = document.createElement('h2')
  h.textContent = title
  d.append(h)
  for (const line of lines) {
    const p = document.createElement('p')
    p.textContent = line
    d.append(p)
  }
  const row = document.createElement('div')
  row.className = 'cms-row'
  row.append(
    button('Reload', '', () => location.reload()),
    button('Close', 'cms-primary', () => d.close()),
  )
  d.append(row)
  d.showModal()
}

// The "?" dialog: name, version, a link to the repo and a short pitch.
export function showAbout(): void {
  const d = dialog('cms-about')
  const title = document.createElement('h2')
  title.textContent = 'CMSFree'
  const version = document.createElement('p')
  version.className = 'cms-version'
  version.textContent = `Version ${__CMSFREE_VERSION__}`
  const pitch = document.createElement('p')
  pitch.textContent = 'A tiny CMS with no backend: edit your static site right on the page and publish straight to GitHub. No server, no database, no lock-in, just your files.'
  const link = document.createElement('a')
  link.href = REPO_URL
  link.target = '_blank'
  link.rel = 'noopener noreferrer'
  link.textContent = 'github.com/cawoodm/cmsfree'
  const linkLine = document.createElement('p')
  linkLine.append(link)
  const row = document.createElement('div')
  row.className = 'cms-row'
  row.append(button('Close', 'cms-primary', () => d.close()))
  d.append(title, version, pitch, linkLine, row)
  d.showModal()
}
