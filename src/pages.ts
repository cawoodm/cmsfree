// Page files (content/**/*.md): the page editor dialog (front-matter fields + body + live preview) and the Pages panel (list, new, delete).
// Page-ranges on the live page are re-rendered by the caller through `onChange`.
import { model, state } from './state'
import { getField, isPageFile, pageFileLang, renderPageBody, setField, slugify, splitFrontMatter } from './format'
import { dialog } from './chrome'
import { changedFiles, deleteFile, setFile } from './store'

const FIELDS = [
  { name: 'title', label: 'Title' },
  { name: 'date', label: 'Date' },
  { name: 'description', label: 'Description' },
]

// ---------------------------------------------------------------------------
// Page editor
// ---------------------------------------------------------------------------
// `focus` = the front-matter field to put the cursor in (a field key was opened), else the body.
export function openPageEditor(path: string, focus: string | null, onChange: (path: string) => void): void {
  const text = model.get(path) ?? ''
  const { front, body } = splitFrontMatter(text)
  const crlf = text.includes('\r\n')
  const lf = (s: string) => s.replace(/\r\n/g, '\n')
  const d = dialog()
  d.innerHTML = `
    <h2></h2>
    <div class="cms-fields"></div>
    <label class="cms-check"><input type="checkbox" class="cms-draft" /> Draft (not built)</label>
    <label>Body<textarea spellcheck="true"></textarea></label>
    <h3>Preview</h3>
    <div class="cms-preview"></div>
    <div class="cms-row">
      <button type="button" class="cms-btn cms-cancel">Cancel</button>
      <button type="button" class="cms-btn cms-primary cms-ok">OK</button>
    </div>`
  ;(d.querySelector('h2') as HTMLElement).textContent = path
  const inputs = new Map<string, HTMLInputElement>()
  const box = d.querySelector('.cms-fields') as HTMLElement
  for (const f of FIELDS) {
    const label = document.createElement('label')
    label.textContent = f.label
    const input = document.createElement('input')
    input.value = getField(text, f.name) ?? ''
    label.append(input)
    box.append(label)
    inputs.set(f.name, input)
  }
  const draft = d.querySelector('.cms-draft') as HTMLInputElement
  const wasDraft = getField(text, 'draft') === 'true'
  draft.checked = wasDraft
  const area = d.querySelector('textarea') as HTMLTextAreaElement
  area.value = lf(body)
  const preview = d.querySelector('.cms-preview') as HTMLElement
  const refresh = () => {
    try {
      preview.innerHTML = renderPageBody((front ?? '') + area.value)
    } catch (err) {
      preview.textContent = String(err)
    }
  }
  area.addEventListener('input', refresh)
  refresh()

  d.querySelector('.cms-ok')!.addEventListener('click', () => {
    let next = text
    for (const [name, input] of inputs) if (input.value !== (getField(text, name) ?? '')) next = setField(next, name, input.value)
    if (draft.checked !== wasDraft) next = setField(next, 'draft', draft.checked)
    if (area.value !== lf(body)) next = (splitFrontMatter(next).front ?? '') + (crlf ? area.value.replace(/\n/g, '\r\n') : area.value)
    if (next !== text) {
      setFile(path, next)
      onChange(path)
    }
    d.close()
  })
  d.querySelector('.cms-cancel')!.addEventListener('click', () => d.close())
  d.showModal()
  ;(focus && inputs.get(focus) ? inputs.get(focus)! : area).focus()
}

// ---------------------------------------------------------------------------
// Pages panel
// ---------------------------------------------------------------------------
export const dirOf = (path: string) => path.slice(0, path.lastIndexOf('/'))

const today = () => {
  const n = new Date()
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`
}

// The page files of the page's language: the default language's are those without a .<lang>.md suffix.
function pageFiles(): string[] {
  return [...model.keys()].filter((p) => isPageFile(p) && pageFileLang(p, state.langs, state.defaultLang) === state.lang)
}

// The page files directly in a folder (no subfolders, no _index) in the page's language.
export const folderPages = (folder: string): string[] => pageFiles().filter((p) => dirOf(p) === folder && !/^_index\./.test(p.slice(folder.length + 1)))

// Text of pages deleted in this session, so a delete can be undone (lost on reload).
const deletedText = new Map<string, string>()
export const canRestore = (path: string): boolean => deletedText.has(path) && !model.has(path)

// Asks, then removes the file (GitHub follows with the next push). Returns whether it was deleted.
export function deletePage(path: string): boolean {
  if (!confirm(`Delete ${path}?\n\nThe file is removed from GitHub with the next push.`)) return false
  deletedText.set(path, model.get(path) ?? '')
  deleteFile(path)
  return true
}

export function restorePage(path: string): void {
  const text = deletedText.get(path)
  if (text !== undefined) setFile(path, text)
}

// Creates a new page file in a folder (content/… without a trailing slash) with title, today's date and draft: false; returns its path.
export function createPage(folder: string, title: string): string {
  const path = newPagePath(folder, title)
  setFile(path, setField(setField(setField('', 'title', title), 'date', today()), 'draft', false) + '\n')
  return path
}

// Small dialog for a new page in a list's folder; creates it, calls onChange, then opens the page editor.
export function openNewPage(folder: string, onChange: (path: string) => void): void {
  const d = dialog()
  d.innerHTML = `
    <h2></h2>
    <label>Title<input /></label>
    <div class="cms-row">
      <button type="button" class="cms-btn cms-cancel">Cancel</button>
      <button type="button" class="cms-btn cms-primary cms-create">Create</button>
    </div>`
  ;(d.querySelector('h2') as HTMLElement).textContent = `New page in ${folder}/`
  const title = d.querySelector('input') as HTMLInputElement
  const create = () => {
    const t = title.value.trim()
    if (!t) return title.focus()
    const path = createPage(folder, t)
    onChange(path)
    d.close()
    openPageEditor(path, 'title', onChange)
  }
  d.querySelector('.cms-create')!.addEventListener('click', create)
  d.querySelector('.cms-cancel')!.addEventListener('click', () => d.close())
  title.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      e.stopPropagation()
      create()
    }
  })
  d.showModal()
  title.focus()
}

// Folders that can take a new page: the content root and every folder with an _index.md.
function sectionFolders(): string[] {
  const dirs = new Set(['content'])
  for (const p of model.keys()) if (isPageFile(p) && /^_index(\.[A-Za-z0-9_-]+)?\.md$/.test(p.slice(p.lastIndexOf('/') + 1))) dirs.add(dirOf(p))
  return [...dirs].sort((a, b) => (a === 'content' ? -1 : b === 'content' ? 1 : a.localeCompare(b)))
}

function newPagePath(folder: string, title: string): string {
  const slug = slugify(title)
  const suffix = state.lang === state.defaultLang ? '' : `.${state.lang}`
  for (let n = 1; ; n++) {
    const path = `${folder}/${n === 1 ? slug : `${slug}-${n}`}${suffix}.md`
    if (!model.has(path)) return path
  }
}

export function openPagesPanel(onChange: (path: string) => void): void {
  const d = dialog()
  d.innerHTML = `
    <h2></h2>
    <p>New pages and changes to dates, drafts and lists appear on the site after Push and the build.</p>
    <div class="cms-pagelist"></div>
    <h3>New page</h3>
    <div class="cms-newpage">
      <label>Folder<select></select></label>
      <label style="flex:1">Title<input /></label>
      <button type="button" class="cms-btn cms-primary cms-create">Create</button>
    </div>
    <div class="cms-row"><button type="button" class="cms-btn cms-close">Close</button></div>`
  ;(d.querySelector('h2') as HTMLElement).textContent = state.langs.length ? `Pages (${state.lang})` : 'Pages'

  const select = d.querySelector('select') as HTMLSelectElement
  for (const f of sectionFolders()) select.add(new Option(f === 'content' ? 'content/' : f + '/', f))
  const title = d.querySelector('.cms-newpage input') as HTMLInputElement
  const create = () => {
    const t = title.value.trim()
    if (!t) return title.focus()
    const path = createPage(select.value, t)
    onChange(path)
    d.close()
    openPageEditor(path, 'title', onChange)
  }
  d.querySelector('.cms-create')!.addEventListener('click', create)
  title.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      e.stopPropagation()
      create()
    }
  })
  d.querySelector('.cms-close')!.addEventListener('click', () => d.close())

  const list = d.querySelector('.cms-pagelist') as HTMLElement
  const fill = async () => {
    const changed = new Set((await changedFiles()).filter((f) => !f.deleted).map((f) => f.path))
    const info = (p: string) => ({ p, title: getField(model.get(p) ?? '', 'title') || p.slice(p.lastIndexOf('/') + 1), date: getField(model.get(p) ?? '', 'date') ?? '' })
    const groups = new Map<string, ReturnType<typeof info>[]>()
    for (const p of pageFiles()) groups.set(dirOf(p), [...(groups.get(dirOf(p)) ?? []), info(p)])
    list.textContent = ''
    const folders = [...groups.keys()].sort((a, b) => (a === 'content' ? -1 : b === 'content' ? 1 : a.localeCompare(b)))
    if (!folders.length) list.textContent = 'No pages yet.'
    for (const folder of folders) {
      const h = document.createElement('h3')
      h.textContent = folder === 'content' ? 'content/' : folder + '/'
      list.append(h)
      for (const row of groups.get(folder)!.sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title))) {
        const text = model.get(row.p) ?? ''
        const el = document.createElement('div')
        el.className = 'cms-pagerow'
        const label = document.createElement('span')
        label.className = 'cms-grow'
        label.textContent = row.title
        const small = document.createElement('small')
        small.textContent = row.date ? ' ' + row.date : ''
        label.append(small)
        const badges: [boolean, string][] = [
          [getField(text, 'draft') === 'true', 'draft'],
          [!state.base?.files[row.p], 'new'],
          [changed.has(row.p) && !!state.base?.files[row.p], 'changed'],
        ]
        for (const [on, name] of badges) {
          if (!on) continue
          const b = document.createElement('span')
          b.className = 'cms-badge'
          b.textContent = name
          label.append(b)
        }
        label.title = row.p
        const edit = document.createElement('button')
        edit.type = 'button'
        edit.className = 'cms-btn'
        edit.textContent = 'Edit'
        edit.addEventListener('click', () =>
          openPageEditor(row.p, null, (p) => {
            onChange(p)
            void fill()
          }),
        )
        const del = document.createElement('button')
        del.type = 'button'
        del.className = 'cms-btn'
        del.textContent = 'Delete'
        del.addEventListener('click', () => {
          if (!deletePage(row.p)) return
          onChange(row.p)
          void fill()
        })
        el.append(label, edit, del)
        list.append(el)
      }
    }
  }
  void fill()
  d.showModal()
}
