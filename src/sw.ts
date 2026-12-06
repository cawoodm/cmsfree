// Local preview: a service worker that serves the site from the browser's last live build (OPFS sites/<site>/.cmsfree/build/,
// mirrored by build.ts) instead of the deployed pages, so unpublished edits and new pages show at their real URLs without a push.
// Registered by cms.js (Preview in the edit bar) with the folder of cms.js as its scope and `?site=<OPFS folder>`; unregistering
// it ends the preview. Anything the build does not have (static/ files, cms.js, other origins) comes from the network as usual.
// Self-contained on purpose (no imports): the dev server compiles this one file as it is.
declare const self: ServiceWorkerGlobalScope

const site = new URL(self.location.href).searchParams.get('site') || ''
const scope = new URL(self.registration.scope).pathname // "/repo/" when the site is served from a folder

const TYPES: Record<string, string> = {
  html: 'text/html',
  xml: 'application/xml',
  json: 'application/json',
  txt: 'text/plain',
  css: 'text/css',
  js: 'text/javascript',
  svg: 'image/svg+xml',
  webmanifest: 'application/manifest+json',
}

self.addEventListener('install', () => void self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))

async function buildDir(): Promise<FileSystemDirectoryHandle> {
  let dir = await navigator.storage.getDirectory()
  for (const part of ['sites', site, '.cmsfree', 'build']) dir = await dir.getDirectoryHandle(part)
  return dir
}

async function readBuilt(path: string): Promise<File | null> {
  try {
    let dir = await buildDir()
    const parts = path.split('/')
    const name = parts.pop()!
    for (const part of parts) dir = await dir.getDirectoryHandle(part)
    return await (await dir.getFileHandle(name)).getFile()
  } catch {
    return null
  }
}

// Build paths for a URL path below the scope, as scripts/build-11ty.mjs writes them: /posts/x/ -> posts/x/index.html;
// /posts/x also tries posts/x/index.html (a link without the trailing slash).
function candidates(pathname: string): string[] {
  let rel: string
  try {
    rel = decodeURIComponent(pathname.slice(scope.length))
  } catch {
    return []
  }
  if (rel.split('/').includes('..')) return []
  if (rel === '' || rel.endsWith('/')) return [rel + 'index.html']
  return /\.[A-Za-z0-9]+$/.test(rel) ? [rel] : [rel, rel + '/index.html']
}

async function serve(request: Request): Promise<Response> {
  const url = new URL(request.url)
  for (const path of candidates(url.pathname)) {
    const file = await readBuilt(path)
    if (!file) continue
    const ext = path.split('.').pop()!.toLowerCase()
    const type = TYPES[ext] ?? 'application/octet-stream'
    return new Response(file, { headers: { 'Content-Type': type.startsWith('text/') || ext === 'xml' || ext === 'json' ? `${type}; charset=utf-8` : type, 'Cache-Control': 'no-store' } })
  }
  return fetch(request)
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.startsWith(scope) || !site) return
  e.respondWith(serve(e.request))
})
