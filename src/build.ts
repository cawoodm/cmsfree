// The built site on disk: every successful live build is mirrored into OPFS `.cmsfree/build/` (what the site's own build
// would output, without static/), so "Download the site" can zip it. Writes are serialised and only touch changed files.
import { inBatches, listFiles, removePath, writeText } from './disk'

export const BUILD_DIR = '.cmsfree/build'

// Same path as scripts/build-11ty.mjs: /posts/x/ -> posts/x/index.html, /sitemap.xml -> sitemap.xml.
export const buildPath = (url: string) => url.replace(/^\/+/, '') + (url.endsWith('/') ? 'index.html' : '')

const written = new Map<string, string>() // path -> content as last written in this session
let first = true // the first write also clears files left over from an earlier session
let queue: Promise<void> = Promise.resolve()

// Queues the pages for writing and returns at once; await buildWritten() to wait for the disk.
export function saveBuild(pages: { url: string | false; content: string }[]): void {
  const next = new Map<string, string>()
  for (const p of pages) if (p.url) next.set(buildPath(p.url), p.content)
  queue = queue.then(async () => {
    try {
      const stale = first ? (await listFiles(BUILD_DIR)).map((p) => p.slice(BUILD_DIR.length + 1)) : [...written.keys()]
      first = false
      await inBatches(
        stale.filter((p) => !next.has(p)),
        8,
        async (p) => {
          await removePath(`${BUILD_DIR}/${p}`)
          written.delete(p)
        },
      )
      await inBatches(
        [...next.keys()].filter((p) => written.get(p) !== next.get(p)),
        8,
        async (p) => {
          await writeText(`${BUILD_DIR}/${p}`, next.get(p)!)
          written.set(p, next.get(p)!)
        },
      )
    } catch (err) {
      console.warn('cmsfree: writing the build failed', err)
    }
  })
}

// Resolves when every queued write has finished.
export const buildWritten = (): Promise<void> => queue
