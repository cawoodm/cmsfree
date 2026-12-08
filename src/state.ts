// Shared state + core types + constants for the cmsfree engine.
// Everything else imports from here; this module imports nothing.

export type Entries = AsyncIterable<[string, FileSystemHandle]>

export const EDITOR_FLAG = 'cmsfree:editor'
export const SETTINGS_PREFIX = 'cmsfree:github:'
export const META_PATH = '.cmsfree/meta.json'

export interface Settings {
  owner: string
  repo: string
  branch: string
  subdir: string // folder of the site inside the repo; '' = repo root
  token: string
}

// The base: what the repo looked like at the last pull or publish.
export interface Meta {
  commit: string
  tree: string
  files: Record<string, string> // site path -> git blob sha
}

// A file that differs from the base: new or edited (text + git blob sha), or deleted here (in the base, missing from the model).
export interface ChangedFile {
  path: string
  text: string
  bytes?: Uint8Array // a media file (static/media/): its content instead of `text`
  sha: string
  deleted?: boolean
}

// site path ("content/index.md", "content/blocks/HERO.md", "layouts/home.liquid", "i18n/en.yaml", "cmsfree.json") -> raw file text
export const model = new Map<string, string>()

// media path ("static/media/team-photo-md.webp") -> file bytes. Images live next to the text model: they are pulled, saved and published like it.
export const media = new Map<string, Uint8Array>()

export const state = {
  root: null as FileSystemDirectoryHandle | null, // OPFS site folder
  siteKey: '', // per-site key for the settings (host + folder of cms.js; see siteKey in github.ts)
  langs: [] as string[], // `languages` of cmsfree.json (sorted). [] = single-language site
  defaultLang: 'en', // `defaultLang` of cmsfree.json
  lang: 'en', // language of the page being edited (the default language on a single-language site)
  base: null as Meta | null,
  dirty: new Set<string>(), // model paths not yet written to storage
  savePending: false,
  remoteChanged: false, // the branch on GitHub has commits that are not pulled yet
}
