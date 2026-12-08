// Images (static/media/): the Images panel (upload, replace, delete, copy a reference), the image picker for the page and block editors,
// and the dialog behind the pencil of a cms_image. Uploads are resized and encoded in image.ts; the page behind is rendered again
// through the `onChange` callback from page.ts, so this module never touches the page's DOM.
import { media, model, state } from './state'
import { SITE_CONFIG, imageConfig, imageSize, mediaImages, mediaUrl } from './format'
import { dialog, setStatus } from './chrome'
import { changedFiles, deleteFile, setMedia, updateStatus } from './store'
import { canEncodeWebp, processImage, uploadName } from './image'
import { mediaBlobUrl } from './live'

export interface MediaHooks {
  onChange: () => Promise<void> | void
}

const config = () => imageConfig(model.get(SITE_CONFIG))
const images = () => mediaImages(media.keys(), config().sizes)

// Uploads files as new images, or as new content of image `replace` (its old sizes that the upload does not make are removed).
// Returns the names of the images made; failures are reported in the status line.
export async function upload(files: File[], hooks: MediaHooks, replace?: string): Promise<string[]> {
  const cfg = config()
  const taken = new Set(images().keys())
  const done: string[] = []
  const failed: string[] = []
  for (const file of files) {
    const name = replace ?? uploadName(file.name, taken)
    taken.add(name)
    setStatus(`Resizing ${file.name}…`)
    try {
      const out = await processImage(file, name, cfg)
      for (const v of images().get(name) ?? []) if (!out.files.has(v.path)) deleteFile(v.path)
      for (const [p, bytes] of out.files) setMedia(p, bytes)
      done.push(name)
    } catch (err) {
      failed.push((err as Error).message)
    }
  }
  if (done.length) await hooks.onChange()
  await updateStatus()
  if (failed.length) setStatus('Upload failed: ' + failed.join('; '))
  return done
}

// Files of image `name`, with sizes and bytes, for display.
function describe(name: string): { thumb: string | null; text: string } {
  const list = images().get(name) ?? []
  const sizes = list.map((v) => imageSize(media.get(v.path)!)).filter(Boolean) as { w: number; h: number }[]
  const big = sizes.reduce((a, b) => (b.w > (a?.w ?? 0) ? b : a), null as { w: number; h: number } | null)
  const bytes = list.reduce((n, v) => n + (media.get(v.path)?.length ?? 0), 0)
  const kb = bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return {
    thumb: list.length ? mediaBlobUrl(list[0].path) : null,
    text: [big ? `${big.w}×${big.h}` : '', list.length > 1 ? `${list.length} sizes` : '', kb].filter(Boolean).join(' · '),
  }
}

// The source files that mention image `name`: in a quoted string ("team-photo"), a front-matter value or a /media/ URL.
export function usedIn(name: string): string[] {
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(`["']${esc}["']|:\\s*${esc}\\s*$|/media/${esc}[-.]`, 'm')
  return [...model].filter(([, text]) => re.test(text)).map(([p]) => p)
}

// Bytes of images deleted in this session, so a delete can be undone (lost on reload).
const deleted = new Map<string, Map<string, Uint8Array>>()

async function deleteImage(name: string, hooks: MediaHooks): Promise<boolean> {
  const users = usedIn(name)
  const warn = users.length ? `\n\nIt is used in:\n${users.join('\n')}\n\nThose places will show no image.` : ''
  if (!confirm(`Delete the image "${name}"?${warn}\n\nThe files are removed from GitHub with the next push.`)) return false
  const files = new Map<string, Uint8Array>()
  for (const v of images().get(name) ?? []) {
    files.set(v.path, media.get(v.path)!)
    deleteFile(v.path)
  }
  deleted.set(name, files)
  await hooks.onChange()
  await updateStatus()
  setStatus(`Deleted the image ${name}.`, { label: 'Undo', onClick: () => void restoreImage(name, hooks) })
  return true
}

async function restoreImage(name: string, hooks: MediaHooks): Promise<void> {
  const files = deleted.get(name)
  if (!files || images().has(name)) return
  for (const [p, bytes] of files) setMedia(p, bytes)
  deleted.delete(name)
  await hooks.onChange()
}

// A hidden file input that calls `onFiles` with the chosen files.
function filePicker(multiple: boolean, onFiles: (files: File[]) => void): HTMLInputElement {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'image/*'
  input.multiple = multiple
  input.hidden = true
  input.addEventListener('change', () => {
    if (input.files?.length) onFiles([...input.files])
    input.value = ''
  })
  return input
}

function button(label: string, onClick: () => void, cls = ''): HTMLButtonElement {
  const b = document.createElement('button')
  b.type = 'button'
  b.className = ('cms-btn ' + cls).trim()
  b.textContent = label
  b.addEventListener('click', onClick)
  return b
}

// The Images panel. With `pick`, a click on an image resolves with its name (null when closed without one).
export function openMediaPanel(hooks: MediaHooks, pick = false): Promise<string | null> {
  return new Promise((resolve) => {
    void canEncodeWebp().then((canUpload) => {
      const cfg = config()
      const d = dialog()
      d.innerHTML = `
        <h2>${pick ? 'Choose an image' : 'Images'}</h2>
        <p class="cms-note"></p>
        <div class="cms-drop" hidden>Drop images here, paste one, or </div>
        <div class="cms-media"></div>
        <div class="cms-deleted-images"></div>
        <div class="cms-row"><button type="button" class="cms-btn cms-primary cms-close">Close</button></div>`
      const note = d.querySelector('.cms-note') as HTMLElement
      note.textContent = canUpload
        ? `Uploads are resized to ${cfg.sizes.map((s) => `${s.name} ${s.w}${s.h ? '×' + s.h : ''} px`).join(', ')} and saved as WebP without metadata (location, camera). They go to GitHub with the next push.`
        : 'This browser cannot convert images to WebP: upload and replace in Chrome, Edge or Firefox.'
      const grid = d.querySelector('.cms-media') as HTMLElement
      const gone = d.querySelector('.cms-deleted-images') as HTMLElement
      let chosen: string | null = null
      const take = async (files: File[]) => {
        const names = await upload(files, hooks)
        void fill()
        if (pick && names.length === 1) {
          chosen = names[0]
          d.close()
        }
      }
      if (canUpload) {
        const drop = d.querySelector('.cms-drop') as HTMLElement
        drop.hidden = false
        const input = filePicker(true, (files) => void take(files))
        drop.append(
          button('Choose files', () => input.click()),
          input,
        )
        drop.addEventListener('dragover', (e) => {
          e.preventDefault()
          drop.classList.add('cms-over')
        })
        drop.addEventListener('dragleave', () => drop.classList.remove('cms-over'))
        drop.addEventListener('drop', (e) => {
          e.preventDefault()
          drop.classList.remove('cms-over')
          const files = [...(e.dataTransfer?.files ?? [])].filter((f) => f.type.startsWith('image/'))
          if (files.length) void take(files)
        })
        d.addEventListener('paste', (e) => {
          const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'))
          if (files.length) void take(files)
        })
      }
      const fill = async () => {
        const changed = new Set((await changedFiles()).map((f) => f.path))
        grid.textContent = ''
        const all = images()
        if (!all.size) grid.textContent = 'No images yet.'
        for (const [name, list] of all) {
          const card = document.createElement('div')
          card.className = 'cms-card'
          const info = describe(name)
          const img = document.createElement('img')
          img.alt = ''
          if (info.thumb) img.src = info.thumb
          const title = document.createElement('div')
          title.className = 'cms-name'
          title.textContent = name
          title.title = list.map((v) => v.path).join('\n')
          const isNew = list.every((v) => !state.base?.files[v.path])
          for (const [on, badge] of [
            [isNew, 'new'],
            [!isNew && list.some((v) => changed.has(v.path)), 'changed'],
          ] as [boolean, string][]) {
            if (!on) continue
            const b = document.createElement('span')
            b.className = 'cms-badge'
            b.textContent = badge
            title.append(b)
          }
          const small = document.createElement('small')
          small.textContent = info.text
          card.append(img, title, small)
          if (pick) {
            card.classList.add('cms-pickable')
            card.addEventListener('click', () => {
              chosen = name
              d.close()
            })
          } else {
            const row = document.createElement('div')
            row.className = 'cms-card-row'
            const copy = button('Copy', () => {
              const ref = list.some((v) => v.size) ? `{% cms_image "${name}", "" %}` : `![](${mediaUrl(list[0].path)})`
              void navigator.clipboard?.writeText(ref).then(() => {
                copy.textContent = 'Copied'
                setTimeout(() => (copy.textContent = 'Copy'), 1200)
              })
            })
            copy.title = 'Copy a reference for a template ({% cms_image %})'
            row.append(copy)
            if (canUpload) {
              const input = filePicker(false, (files) => void upload(files, hooks, name).then(() => fill()))
              row.append(
                button('Replace', () => input.click()),
                input,
              )
            }
            row.append(button('Delete', () => void deleteImage(name, hooks).then(() => fill())))
            card.append(row)
          }
          grid.append(card)
        }
        gone.textContent = ''
        const restorable = [...deleted.keys()].filter((n) => !all.has(n))
        if (restorable.length && !pick) {
          const h = document.createElement('h3')
          h.textContent = 'Deleted in this session'
          gone.append(h)
          for (const n of restorable) {
            const row = document.createElement('div')
            row.className = 'cms-pagerow'
            const label = document.createElement('span')
            label.className = 'cms-grow'
            label.textContent = n
            row.append(
              label,
              button('Undo', () => void restoreImage(n, hooks).then(() => fill())),
            )
            gone.append(row)
          }
        }
      }
      d.querySelector('.cms-close')!.addEventListener('click', () => d.close())
      d.addEventListener('close', () => resolve(chosen))
      void fill()
      d.showModal()
    })
  })
}

// Behind the pencil of a cms_image: the image, Replace, and the Images panel. A missing image can be uploaded under its name.
export function openImageDialog(name: string, hooks: MediaHooks): void {
  void canEncodeWebp().then((canUpload) => {
    const d = dialog()
    d.innerHTML = `
      <h2></h2>
      <p class="cms-note"></p>
      <img class="cms-preview" alt="" hidden>
      <div class="cms-row"></div>`
    ;(d.querySelector('h2') as HTMLElement).textContent = `Image: ${name}`
    const list = images().get(name)
    const note = d.querySelector('.cms-note') as HTMLElement
    const img = d.querySelector('img') as HTMLImageElement
    if (list) {
      const info = describe(name)
      const largest = mediaBlobUrl(list[list.length - 1].path)
      if (largest) {
        img.src = largest
        img.hidden = false
      }
      note.textContent = `${info.text}. Replace keeps the name, so every page that shows this image shows the new one.`
    } else note.textContent = `There is no image "${name}" yet.${canUpload ? ' Upload one under this name.' : ''}`
    const row = d.querySelector('.cms-row') as HTMLElement
    if (canUpload) {
      const input = filePicker(false, (files) => {
        d.close()
        void upload(files, hooks, name)
      })
      row.append(
        button(list ? 'Replace…' : 'Upload…', () => input.click(), 'cms-primary'),
        input,
      )
    }
    row.append(
      button('All images', () => {
        d.close()
        void openMediaPanel(hooks)
      }),
      button('Close', () => d.close()),
    )
    d.showModal()
  })
}

// Markdown for an image in a block or page body: the size nearest the middle of the configured sizes (Markdown has no srcset).
export function markdownImage(name: string): string {
  const list = images().get(name) ?? []
  if (!list.length) return ''
  const sizes = config().sizes.filter((s) => !s.h)
  const mid = sizes[Math.floor((sizes.length - 1) / 2)]?.name
  const v = list.find((x) => x.size === mid) ?? list.filter((x) => !config().sizes.find((s) => s.name === x.size)?.h).pop() ?? list[0]
  return `![](${mediaUrl(v.path)})`
}

// Inserts text at the cursor of a textarea and reports the change (input event), as typing would.
export function insertAtCursor(area: HTMLTextAreaElement, text: string): void {
  const { selectionStart: a, selectionEnd: b, value } = area
  area.value = value.slice(0, a) + text + value.slice(b)
  area.selectionStart = area.selectionEnd = a + text.length
  area.dispatchEvent(new Event('input'))
  area.focus()
}
