// Assembles the GitHub Pages site of this repo in _site/: each built sample (samples/<name>/dist, from npm run build:samples)
// in its own folder, plus an index page that links them. Run after npm run build and npm run build:samples.
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.join(repoRoot, '_site')
const samples = [
  { name: 'example-site', title: 'Bakery (one language)', start: '' },
  { name: 'example-site-multilingual', title: 'Bakery (English and German)', start: 'en/' },
  { name: 'blog', title: 'Blog (home, about, posts)', start: '' },
  { name: 'unfolding', title: 'Unfolding (English and German, Tailwind)', start: 'en/' },
]

rmSync(out, { recursive: true, force: true })
mkdirSync(out)
for (const s of samples) {
  const dist = path.join(repoRoot, 'samples', s.name, 'dist')
  if (!existsSync(dist)) throw new Error(`${dist} is missing: run npm run build:samples first`)
  cpSync(dist, path.join(out, s.name), { recursive: true })
}
// Edit link: cmsfree's setup link (settings in the fragment) for the sample's folder in this repo, no token. Anyone can pull and edit
// in their browser; publishing asks for a token with write access.
const setup = (name) => Buffer.from(JSON.stringify({ v: 1, owner: 'cawoodm', repo: 'cmsfree', branch: 'main', subdir: `samples/${name}`, token: '' })).toString('base64url')
const items = samples.map((s) => `    <li><a href="${s.name}/${s.start}">${s.title}</a> · <a href="${s.name}/${s.start}?edit#cmsfree=${setup(s.name)}">edit</a></li>`).join('\n')
writeFileSync(
  path.join(out, 'index.html'),
  `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>cmsfree samples</title>
  <style>body{font:16px/1.5 system-ui,sans-serif;max-width:40rem;margin:3rem auto;padding:0 1rem}li{margin:.4rem 0}</style>
</head>
<body>
  <h1>cmsfree samples</h1>
  <p>Static sites built with Eleventy from <a href="https://github.com/cawoodm/cmsfree/tree/main/samples">samples/</a>. Open <b>edit</b> to try cmsfree: it pulls the sample from this public repo, no token needed. Your edits stay in your browser; publishing needs a GitHub token with write access.</p>
  <ul>
${items}
  </ul>
</body>
</html>
`,
)
console.log(`_site: ${samples.map((s) => s.name).join(', ')}`)
