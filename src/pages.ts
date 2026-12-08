// Page files (content/**/*.{md,liquid,html}): the page editor dialog (front-matter fields + body), the Pages panel (list, new, delete)
// and page creation / deletion. The page behind a dialog is the preview: after each change the site is rendered again (the callbacks
// come from page.ts), so this module never touches the DOM of the page.
import { media, model, state } from './state'
import { getField, isPageFile, setField, slugify, splitFrontMatter } from './format'
import { dialog, setStatus } from './chrome'
import { changedFiles, deleteFile, setFile, updateStatus } from './store'
import { insertAtCursor, markdownImage, openMediaPanel } from './media'
import { canEncodeWebp } from './image'

// What page.ts hands in: render again after a file changed, and show a page of the site (it may not be deployed yet).
export interface PageHooks {
  onChange: (path: string) => Promise<void> | void
  onView: (path: string) => Promise<void> | void
}

const FIELDS = [
  { name: 'title', label: 'Title' },
  { name: 'date', label: 'Date' },
  { name: 'description', label: 'Description' },
]

const CHANGE_DELAY = 300

// ---------------------------------------------------------------------------
// Page editor
// ---------------------------------------------------------------------------
// `focus` = the front-matter field to put the cursor in (a field key was opened), else the body.
// Edits apply to the model and the page behind the dialog after a short pause; Cancel (or Esc) puts the file back as it was.
export function openPageEditor(path: string, focus: string | null, onChange: PageHooks['onChange']): void {
  const original = model.get(path) ?? ''
  const { body } = splitFrontMatter(original)
  const crlf = original.includes('\r\n')
  const lf = (s: string) => s.replace(/\r\n/g, '\n')
  const d = dialog('cms-pageeditor')
  d.innerHTML = `
    <h2></h2>
    <div class="cms-fields"></div>
    <label class="cms-check"><input type="checkbox" class="cms-draft" /> Draft</label>
    <label>Body<textarea spellcheck="true"></textarea></label>
    <div class="cms-row">
      <button type="button" class="cms-btn cms-insert-image">Image…</button>
      <button type="button" class="cms-btn cms-cancel">Cancel</button>
      <button type="button" class="cms-btn cms-primary cms-ok">OK</button>
    </div>`
  ;(d.querySelector('h2') as HTMLElement).textContent = path
  const inputs = new Map<string, HTMLInputElement>()
  const box = d.querySelector('.cms-fields') as HTMLElement
  // The image field only where the page has one (front matter `image:`, the name of an image: {{ page.image | cms_img }}).
  const imageField = getField(original, 'image') !== undefined
  for (const f of imageField ? [...FIELDS, { name: 'image', label: 'Image' }] : FIELDS) {
    const label = document.createElement('label')
    label.textContent = f.label
    const input = document.createElement('input')
    input.value = getField(original, f.name) ?? ''
    if (f.name === 'image') {
      const wrap = document.createElement('span')
      wrap.className = 'cms-field'
      const choose = document.createElement('button')
      choose.type = 'button'
      choose.className = 'cms-btn'
      choose.textContent = 'Choose…'
      choose.addEventListener(
        'click',
        () =>
          void openMediaPanel({ onChange: () => onChange(path) }, true).then((name) => {
            if (!name) return
            input.value = name
            input.dispatchEvent(new Event('input'))
          }),
      )
      wrap.append(input, choose)
      label.append(wrap)
    } else label.append(input)
    box.append(label)
    inputs.set(f.name, input)
  }
  const draft = d.querySelector('.cms-draft') as HTMLInputElement
  const wasDraft = getField(original, 'draft') === 'true'
  draft.checked = wasDraft
  const area = d.querySelector('textarea') as HTMLTextAreaElement
  area.value = lf(body)
  const insert = d.querySelector('.cms-insert-image') as HTMLButtonElement
  insert.hidden = true
  void canEncodeWebp().then((ok) => (insert.hidden = !ok && !media.size))
  insert.addEventListener('click', () => void openMediaPanel({ onChange: () => onChange(path) }, true).then((n) => n && insertAtCursor(area, markdownImage(n))))

  // The file text the dialog stands for: the original with the changed fields and body put in.
  const compose = (): string => {
    let next = original
    for (const [name, input] of inputs) if (input.value !== (getField(original, name) ?? '')) next = setField(next, name, input.value)
    if (draft.checked !== wasDraft) next = setField(next, 'draft', draft.checked)
    if (area.value !== lf(body)) next = (splitFrontMatter(next).front ?? '') + (crlf ? area.value.replace(/\n/g, '\r\n') : area.value)
    return next
  }
  let timer: number | undefined
  const apply = () => {
    clearTimeout(timer)
    const next = compose()
    if (next === model.get(path)) return
    setFile(path, next)
    void onChange(path)
  }
  const later = () => {
    clearTimeout(timer)
    timer = window.setTimeout(apply, CHANGE_DELAY)
  }
  for (const el of [...inputs.values(), draft, area]) el.addEventListener('input', later)

  let accepted = false
  d.querySelector('.cms-ok')!.addEventListener('click', () => {
    accepted = true
    apply()
    d.close()
  })
  d.querySelector('.cms-cancel')!.addEventListener('click', () => d.close())
  d.addEventListener('close', () => {
    clearTimeout(timer)
    if (accepted || !model.has(path) || model.get(path) === original) return
    setFile(path, original)
    void onChange(path)
  })
  d.showModal()
  ;(focus && inputs.get(focus) ? inputs.get(focus)! : area).focus()
}

// ---------------------------------------------------------------------------
// Create, delete, restore
// ---------------------------------------------------------------------------
export const dirOf = (path: string) => path.slice(0, path.lastIndexOf('/'))

const today = () => {
  const n = new Date()
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`
}

const pageFiles = (): string[] => [...model.keys()].filter(isPageFile)

const folderLabel = (folder: string) => (folder === 'content' ? 'content/' : folder + '/')

// Text of pages deleted in this session, so a delete can be undone (lost on reload).
const deletedText = new Map<string, string>()
const restorable = (): string[] => [...deletedText.keys()].filter((p) => !model.has(p)).sort()

// Asks, then removes the file (GitHub follows with the next push) and renders again. Returns whether it was deleted.
export async function deletePage(path: string, hooks: Pick<PageHooks, 'onChange'>): Promise<boolean> {
  if (!confirm(`Delete ${path}?\n\nThe file is removed from GitHub with the next push.`)) return false
  deletedText.set(path, model.get(path) ?? '')
  deleteFile(path)
  await hooks.onChange(path)
  await updateStatus()
  setStatus(`Deleted ${path}.`, { label: 'Undo', onClick: () => void restorePage(path, hooks) })
  return true
}

export async function restorePage(path: string, hooks: Pick<PageHooks, 'onChange'>): Promise<void> {
  const text = deletedText.get(path)
  if (text === undefined || model.has(path)) return
  setFile(path, text)
  await hooks.onChange(path)
}

// A new page file in a folder (content/… without a trailing slash): title, today's date, and the layout of a page next to it if those set one
// themselves (a folder's data file can set it for all). Returns its path.
export function createPage(folder: string, title: string): string {
  const slug = slugify(title)
  let path = ''
  for (let n = 1; !path || model.has(path); n++) path = `${folder}/${n === 1 ? slug : `${slug}-${n}`}.md`
  let text = setField(setField('', 'title', title), 'date', today())
  const layout = pageFiles()
    .filter((p) => dirOf(p) === folder)
    .map((p) => getField(model.get(p) ?? '', 'layout'))
    .find(Boolean)
  if (layout) text = setField(text, 'layout', layout)
  setFile(path, text + '\n')
  return path
}

// Creates the page, renders again, shows it (it is not deployed yet) and opens its editor on the title.
async function createAndOpen(folder: string, title: string, hooks: PageHooks): Promise<void> {
  const path = createPage(folder, title)
  await hooks.onChange(path)
  await hooks.onView(path)
  openPageEditor(path, 'title', hooks.onChange)
}

// Small dialog for a new page in a list's folder.
export function openNewPage(folder: string, hooks: PageHooks): void {
  const d = dialog()
  d.innerHTML = `
    <h2></h2>
    <label>Title<input /></label>
    <div class="cms-row">
      <button type="button" class="cms-btn cms-cancel">Cancel</button>
      <button type="button" class="cms-btn cms-primary cms-create">Create</button>
    </div>`
  ;(d.querySelector('h2') as HTMLElement).textContent = `New page in ${folderLabel(folder)}`
  const title = d.querySelector('input') as HTMLInputElement
  const create = () => {
    const t = title.value.trim()
    if (!t) return title.focus()
    d.close()
    void createAndOpen(folder, t, hooks)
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

// ---------------------------------------------------------------------------
// Pages panel
// ---------------------------------------------------------------------------
// Folders that can take a new page: the content root and every folder that has pages.
function folders(): string[] {
  const dirs = new Set(['content'])
  for (const p of pageFiles()) dirs.add(dirOf(p))
  return [...dirs].sort((a, b) => (a === 'content' ? -1 : b === 'content' ? 1 : a.localeCompare(b)))
}

export function openPagesPanel(hooks: PageHooks): void {
  const d = dialog()
  d.innerHTML = `
    <h2>Pages</h2>
    <p>New pages and changes appear on the site after Push and the build. Until then View shows them here.</p>
    <div class="cms-pagelist"></div>
    <div class="cms-deleted-pages"></div>
    <h3>New page</h3>
    <div class="cms-newpage">
      <label>Folder<select></select></label>
      <label style="flex:1">Title<input /></label>
      <button type="button" class="cms-btn cms-primary cms-create">Create</button>
    </div>
    <div class="cms-row"><button type="button" class="cms-btn cms-close">Close</button></div>`

  const select = d.querySelector('select') as HTMLSelectElement
  for (const f of folders()) select.add(new Option(folderLabel(f), f))
  const title = d.querySelector('.cms-newpage input') as HTMLInputElement
  const create = () => {
    const t = title.value.trim()
    if (!t) return title.focus()
    d.close()
    void createAndOpen(select.value, t, hooks)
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

  const button = (label: string, onClick: () => void) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'cms-btn'
    b.textContent = label
    b.addEventListener('click', onClick)
    return b
  }
  const list = d.querySelector('.cms-pagelist') as HTMLElement
  const gone = d.querySelector('.cms-deleted-pages') as HTMLElement
  const changeThenFill = async (p: string) => {
    await hooks.onChange(p)
    void fill()
  }
  const fill = async () => {
    const changed = new Set((await changedFiles()).filter((f) => !f.deleted).map((f) => f.path))
    const info = (p: string) => ({ p, title: getField(model.get(p) ?? '', 'title') || p.slice(p.lastIndexOf('/') + 1), date: getField(model.get(p) ?? '', 'date') ?? '' })
    const groups = new Map<string, ReturnType<typeof info>[]>()
    for (const p of pageFiles()) groups.set(dirOf(p), [...(groups.get(dirOf(p)) ?? []), info(p)])
    list.textContent = ''
    const dirs = [...groups.keys()].sort((a, b) => (a === 'content' ? -1 : b === 'content' ? 1 : a.localeCompare(b)))
    if (!dirs.length) list.textContent = 'No pages yet.'
    for (const folder of dirs) {
      const h = document.createElement('h3')
      h.textContent = folderLabel(folder)
      list.append(h)
      for (const row of groups.get(folder)!.sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title))) {
        const el = document.createElement('div')
        el.className = 'cms-pagerow'
        const label = document.createElement('span')
        label.className = 'cms-grow'
        label.textContent = row.title
        const small = document.createElement('small')
        small.textContent = row.date ? ' ' + row.date : ''
        label.append(small)
        const badges: [boolean, string][] = [
          [getField(model.get(row.p) ?? '', 'draft') === 'true', 'draft'],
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
        el.append(
          label,
          button('Edit', () => openPageEditor(row.p, null, changeThenFill)),
          button('View', () => {
            d.close()
            void hooks.onView(row.p)
          }),
          button('Delete', () => void deletePage(row.p, { onChange: changeThenFill })),
        )
        list.append(el)
      }
    }
    gone.textContent = ''
    if (restorable().length) {
      const h = document.createElement('h3')
      h.textContent = 'Deleted in this session'
      gone.append(h)
      for (const p of restorable()) {
        const el = document.createElement('div')
        el.className = 'cms-pagerow'
        const label = document.createElement('span')
        label.className = 'cms-grow'
        label.textContent = p
        el.append(
          label,
          button('Undo', () => void restorePage(p, { onChange: changeThenFill })),
        )
        gone.append(el)
      }
    }
  }
  void fill()
  d.showModal()
}
