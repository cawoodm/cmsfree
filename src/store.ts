// The model and its persistence: load the site files (content, layouts, data, i18n/*.yaml, cmsfree.json) from the storage root
// into memory, autosave changed files after 1 s, replace them after a pull, compare to the base.
import { media, model, state, META_PATH } from './state'
import type { ChangedFile, Meta } from './state'
import { inBatches, listFiles, readBytesOrNull, readTextOrNull, removePath, writeText } from './disk'
import { MEDIA_DIR, SITE_CONFIG, SITE_ROOTS, blobSha, blockFile, imageSize, isMediaPath, isSitePath } from './format'
import type { MediaInfo } from './format'
import { setButtons, setStatus } from './chrome'

const SAVE_DELAY = 1000
let timer: number | undefined
let queue: Promise<void> = Promise.resolve()

// Paths in the model: blocks in content/blocks/ as NAME.md (default language) or NAME.<lang>.md,
// strings in i18n/<lang>.yaml (a single-language site uses its default language).
export const blockPath = (lang: string, name: string) => blockFile(name, lang, state.defaultLang)
export const stringsPath = (lang: string) => `i18n/${lang}.yaml`

// Languages and default language from cmsfree.json: { "languages": [...], "defaultLang": "en" }.
function detectSite(): void {
  let c: { languages?: unknown; defaultLang?: unknown } = {}
  try {
    c = JSON.parse(model.get(SITE_CONFIG) ?? '{}')
  } catch {
    /* keep the defaults */
  }
  state.langs = Array.isArray(c.languages) ? c.languages.map(String).sort() : []
  state.defaultLang = typeof c.defaultLang === 'string' ? c.defaultLang : (state.langs[0] ?? 'en')
}

export async function loadModel(): Promise<void> {
  model.clear()
  state.dirty.clear()
  const paths = [...(await listFiles('content')), ...(await listFiles('i18n')), ...(await listFiles('layouts')), ...(await listFiles('data')), SITE_CONFIG].filter(isSitePath)
  for (const p of paths) {
    const text = await readTextOrNull(p)
    if (text !== null) model.set(p, text)
  }
  media.clear()
  for (const p of (await listFiles(MEDIA_DIR)).filter(isMediaPath)) {
    const bytes = await readBytesOrNull(p)
    if (bytes) media.set(p, bytes)
  }
  detectSite()
}

// Git blob SHA of a media file, computed once per byte array (images are hashed on every status update).
const shas = new WeakMap<Uint8Array, string>()
export async function mediaSha(bytes: Uint8Array): Promise<string> {
  let sha = shas.get(bytes)
  if (!sha) shas.set(bytes, (sha = await blobSha(bytes)))
  return sha
}

// Width, height and version of every media file, for the templates (cms_image, cms_img).
const infos = new WeakMap<Uint8Array, MediaInfo>()
export async function mediaInfo(): Promise<Record<string, MediaInfo>> {
  const out: Record<string, MediaInfo> = {}
  for (const [p, bytes] of media) {
    let info = infos.get(bytes)
    if (!info) {
      const size = imageSize(bytes) ?? { w: 0, h: 0 }
      infos.set(bytes, (info = { ...size, v: (await mediaSha(bytes)).slice(0, 8) }))
    }
    out[p] = info
  }
  return out
}

export async function readMeta(): Promise<Meta | null> {
  const raw = await readTextOrNull(META_PATH)
  try {
    return raw ? (JSON.parse(raw) as Meta) : null
  } catch {
    return null
  }
}

export async function writeMeta(meta: Meta): Promise<void> {
  state.base = meta
  await writeText(META_PATH, JSON.stringify(meta))
}

// Browser mode: replace the local site files (content/, layouts/, data/, i18n/, cmsfree.json, static/media/) entirely with pulled files and store the new base.
export async function replaceContent(files: Record<string, string>, mediaFiles: Record<string, Uint8Array>, meta: Meta): Promise<void> {
  clearTimeout(timer)
  state.dirty.clear()
  state.savePending = false
  for (const p of [...SITE_ROOTS, MEDIA_DIR]) await removePath(p)
  await inBatches(Object.keys(files), 8, (p) => writeText(p, files[p]))
  await inBatches(Object.keys(mediaFiles), 8, (p) => writeText(p, mediaFiles[p]))
  await writeMeta(meta)
  await loadModel()
  state.remoteChanged = false
}

// ---------------------------------------------------------------------------
// Edits + autosave
// ---------------------------------------------------------------------------
export function setFile(path: string, text: string): void {
  model.set(path, text)
  detectSite()
  state.dirty.add(path)
  state.savePending = true
  clearTimeout(timer)
  timer = window.setTimeout(() => void flush(), SAVE_DELAY)
  void updateStatus()
}

// Adds or replaces a media file (static/media/); saved and published like a text file.
export function setMedia(path: string, bytes: Uint8Array): void {
  media.set(path, bytes)
  markDirty(path)
}

function markDirty(path: string): void {
  state.dirty.add(path)
  state.savePending = true
  clearTimeout(timer)
  timer = window.setTimeout(() => void flush(), SAVE_DELAY)
  void updateStatus()
}

// Removes a file (text or media) from the model; it is written (deleted) on disk with the next save and published as a deletion.
export function deleteFile(path: string): void {
  model.delete(path)
  media.delete(path)
  state.dirty.add(path)
  state.savePending = true
  clearTimeout(timer)
  timer = window.setTimeout(() => void flush(), SAVE_DELAY)
  void updateStatus()
}

// Writes the changed files now (serialised, so calls never overlap).
export function flush(): Promise<void> {
  clearTimeout(timer)
  queue = queue.then(async () => {
    const paths = [...state.dirty]
    state.dirty.clear()
    try {
      await inBatches(paths, 8, (p) => (model.has(p) ? writeText(p, model.get(p)!) : media.has(p) ? writeText(p, media.get(p)!) : removePath(p)))
    } catch (err) {
      for (const p of paths) state.dirty.add(p)
      setStatus('Saving failed: ' + (err as Error).message)
      return
    } finally {
      state.savePending = state.dirty.size > 0
    }
    await updateStatus()
  })
  return queue
}

// Files whose git blob sha differs from the base (new files included), plus deletions: in the base, missing from the model.
export async function changedFiles(): Promise<ChangedFile[]> {
  const out: ChangedFile[] = []
  for (const [path, text] of model) {
    const sha = await blobSha(text)
    if (sha !== state.base?.files[path]) out.push({ path, text, sha })
  }
  for (const [path, bytes] of media) {
    const sha = await mediaSha(bytes)
    if (sha !== state.base?.files[path]) out.push({ path, text: '', bytes, sha })
  }
  for (const path of Object.keys(state.base?.files ?? {})) if ((isSitePath(path) && !model.has(path)) || (isMediaPath(path) && !media.has(path))) out.push({ path, text: '', sha: '', deleted: true })
  return out
}

// Status line: unpublished changes, plus a note when GitHub has newer commits.
export async function updateStatus(): Promise<void> {
  const n = (await changedFiles()).length
  const local = state.savePending ? 'Saving…' : n ? `${n} unpublished change${n > 1 ? 's' : ''}` : 'No unpublished changes'
  setStatus(state.remoteChanged ? `${local} · Newer changes on GitHub: pull them with ↓` : local)
  setButtons({ publishEnabled: n > 0, remoteChanged: state.remoteChanged })
}
