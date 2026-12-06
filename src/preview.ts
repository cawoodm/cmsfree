// Local preview: registers the service worker (src/sw.ts, shipped as cms-sw.js next to cms.js) that serves the site from the
// browser's last live build, and the badge that view mode shows while it is on. Unregistering the worker ends the preview.
import { injectStyles } from './chrome'

export const SW_FILE = 'cms-sw.js'

// The registered preview worker of this site (scope = folder of cms.js), if any.
async function registration(base: string): Promise<ServiceWorkerRegistration | undefined> {
  const reg = await navigator.serviceWorker?.getRegistration(base)
  const sw = reg?.active ?? reg?.waiting ?? reg?.installing
  return reg && sw && new URL(reg.scope).pathname === base && isPreviewWorker(sw.scriptURL) ? reg : undefined
}

const isPreviewWorker = (scriptURL: string) => new URL(scriptURL).pathname.endsWith('/' + SW_FILE)

// Is this page served by the preview worker?
export const inPreview = (): boolean => !!navigator.serviceWorker?.controller && isPreviewWorker(navigator.serviceWorker.controller.scriptURL)

// Registers the worker for `base` (the folder of cms.js, "/" or "/repo/") reading OPFS sites/<siteFolder>/.cmsfree/build/,
// and waits until it is active. Throws with a readable message when the site does not ship cms-sw.js.
export async function startPreview(base: string, siteFolder: string): Promise<void> {
  if (!('serviceWorker' in navigator)) throw new Error('this browser has no service workers (or the page is not served over HTTPS)')
  const url = `${base}${SW_FILE}?site=${encodeURIComponent(siteFolder)}`
  let reg: ServiceWorkerRegistration
  try {
    reg = await navigator.serviceWorker.register(url, { scope: base })
  } catch (err) {
    throw new Error(`could not install ${base}${SW_FILE} (${(err as Error).message}). The site must serve ${SW_FILE} next to cms.js`)
  }
  const sw = reg.installing ?? reg.waiting ?? reg.active
  if (sw && sw.state !== 'activated')
    await new Promise<void>((resolve, reject) =>
      sw.addEventListener('statechange', () => {
        if (sw.state === 'activated') resolve()
        else if (sw.state === 'redundant') reject(new Error('the preview worker failed to start'))
      }),
    )
}

export async function stopPreview(base: string): Promise<void> {
  await (await registration(base))?.unregister()
}

// View mode in the preview: a small badge (Edit, Exit preview) instead of the plain re-entry pencil.
export function showPreviewBadge(base: string, onEdit: () => void): void {
  if (document.getElementById('cms-preview')) return
  injectStyles()
  const box = document.createElement('div')
  box.id = 'cms-preview'
  box.className = 'cms-preview'
  box.title = 'This page comes from the build in your browser (unpublished edits included), not from the deployed site.'
  const label = document.createElement('span')
  label.textContent = 'Local preview'
  const edit = document.createElement('button')
  edit.type = 'button'
  edit.textContent = '✎ Edit'
  edit.addEventListener('click', onEdit)
  const exit = document.createElement('button')
  exit.type = 'button'
  exit.textContent = '× Exit'
  exit.title = 'Show the deployed site again'
  exit.addEventListener('click', () => void stopPreview(base).then(() => location.reload()))
  box.append(label, edit, exit)
  document.body.append(box)
}
