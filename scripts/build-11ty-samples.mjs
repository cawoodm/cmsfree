// Builds the Eleventy-format samples (samples/*) into <site>/dist and copies dist/cms.js, dist/cms-engine.js and dist/cms-sw.js next to the pages.
import { copyFileSync, existsSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildSite } from './build-11ty.mjs'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const root = path.join(repoRoot, 'samples')
for (const name of readdirSync(root)) {
  const site = path.join(root, name)
  if (!existsSync(path.join(site, 'cmsfree.json'))) continue
  const pages = await buildSite(site)
  for (const f of ['cms.js', 'cms-engine.js', 'cms-sw.js']) if (existsSync(path.join(repoRoot, 'dist', f))) copyFileSync(path.join(repoRoot, 'dist', f), path.join(site, 'dist', f))
  console.log(`samples/${name}: ${pages.filter((p) => p.url).length} pages`)
}
