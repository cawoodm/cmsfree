// Builds an Eleventy-format site (src/eleventy/site.ts) with Node: node scripts/build-11ty.mjs <siteDir> [outDir]
// The same setup as the editor's live preview, so the deployed HTML matches what editors saw.
// Writes every page to <outDir>/<url>/index.html and copies <siteDir>/static/ as is. outDir defaults to <siteDir>/dist.
import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export async function buildSite(siteDir, outDir = path.join(siteDir, 'dist')) {
  const tmp = mkdtempSync(path.join(tmpdir(), 'cmsfree-11ty-'))
  try {
    // The shared setup is TypeScript: bundle it for Node first.
    const mod = path.join(tmp, 'site.mjs')
    await build({ entryPoints: [path.join(repoRoot, 'src/eleventy/site.ts')], bundle: true, platform: 'node', format: 'esm', outfile: mod, logLevel: 'error' })
    const { configureSite, imageSize, isMediaPath, isSitePath } = await import(pathToFileURL(mod).href)
    const { Eleventy } = await import('@11ty/eleventy')

    const files = {}
    const walk = (dir) => {
      for (const e of readdirSync(path.join(siteDir, dir), { withFileTypes: true })) {
        const rel = dir ? `${dir}/${e.name}` : e.name
        if (e.isDirectory()) {
          if (!['static', 'dist', 'node_modules', '.git'].includes(rel)) walk(rel)
        } else if (isSitePath(rel)) files[rel] = readFileSync(path.join(siteDir, rel), 'utf8')
      }
    }
    walk('')
    if (!files['cmsfree.json']) throw new Error(`${siteDir}: no cmsfree.json (not an Eleventy-format site)`)

    // Images in static/media/: size from the file header, version = first 8 of the git blob SHA (as the editor computes it).
    const media = {}
    const mediaDir = path.join(siteDir, 'static', 'media')
    if (existsSync(mediaDir))
      for (const name of readdirSync(mediaDir)) {
        const rel = `static/media/${name}`
        if (!isMediaPath(rel)) continue
        const bytes = readFileSync(path.join(mediaDir, name))
        const v = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex').slice(0, 8)
        media[rel] = { ...(imageSize(new Uint8Array(bytes)) ?? { w: 0, h: 0 }), v }
      }

    // Input is an empty folder: every template comes from `files` (virtual templates), as in the browser.
    const input = path.join(tmp, 'input')
    mkdirSync(input)
    const elev = new Eleventy(input, undefined, { quietMode: true, config: (cfg) => configureSite(cfg, files, media) })
    const pages = await elev.toJSON()

    rmSync(outDir, { recursive: true, force: true })
    mkdirSync(outDir, { recursive: true })
    if (existsSync(path.join(siteDir, 'static'))) cpSync(path.join(siteDir, 'static'), outDir, { recursive: true })
    for (const p of pages) {
      if (!p.url) continue
      const file = path.join(outDir, p.url.endsWith('/') ? p.url + 'index.html' : p.url)
      mkdirSync(path.dirname(file), { recursive: true })
      writeFileSync(file, p.content)
    }
    return pages
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [siteDir, outDir] = process.argv.slice(2)
  if (!siteDir) {
    console.error('usage: node scripts/build-11ty.mjs <siteDir> [outDir]')
    process.exit(1)
  }
  const pages = await buildSite(path.resolve(siteDir), outDir && path.resolve(outDir))
  console.log(`${siteDir}: ${pages.filter((p) => p.url).length} pages`)
}
