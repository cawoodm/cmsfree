import { defineConfig, transformWithEsbuild } from 'vite'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = dirname(fileURLToPath(import.meta.url))
const { version } = JSON.parse(readFileSync(resolve(repoRoot, 'package.json'), 'utf8'))
// Absolute, forward-slashed path to the CMS entry for Vite's /@fs/ dev URL.
const cmsEntry = resolve(repoRoot, 'src/cms.ts').replace(/\\/g, '/')
// The sample sites in samples/ (sources + built dist/) are dev data, not engine source: chokidar
// must see them so Vite's static-file cache stays valid, but they must never trigger HMR/reload.
const samplesDir = resolve(repoRoot, 'samples')
const engineEntry = resolve(repoRoot, 'src/eleventy/browser.ts').replace(/\\/g, '/')

// `vite --mode <name>` serves samples/<sample>/dist; no mode serves samples/example-site (`npm run build:samples` builds them).
const sampleByMode: Record<string, string> = { multilingual: 'example-site-multilingual', blog: 'blog', unfolding: 'unfolding' }
const sampleName = (mode: string) => sampleByMode[mode] ?? 'example-site'
const sampleDir = (mode: string) => resolve(samplesDir, sampleName(mode))

// IMPORTANT: nothing here is required at RUNTIME. Sites copy the built dist/cms.js
// into their own repo (static/cms.js). Vite is only a dev convenience (serves the
// rendered example, hot-swaps cms.ts) and the cms.js bundler.
export default defineConfig(({ mode }) => mode === 'engine' ? engineBuild : mode === 'sw' ? swBuild : ({
  root: resolve(sampleDir(mode), 'dist'),
  publicDir: false,
  // Shown in the editor's "?" dialog (src/chrome.ts).
  define: { __CMSFREE_VERSION__: JSON.stringify(version), __CMSFREE_ENGINE_DEV__: JSON.stringify(engineEntry) },

  // esbuild's dev pre-bundling breaks @11ty/client ("missing or invalid `config` argument"): serve its ES modules as they are.
  optimizeDeps: { exclude: ['@11ty/client'] },

  server: {
    // Allow importing src/cms.ts, which lives OUTSIDE the dev root.
    fs: { allow: [repoRoot] },
  },

  plugins: [
    {
      // DEV ONLY: hot-swap the template's `<script src="cms.js">` (any path, e.g. `/cms.js` from `relURL`) for the TypeScript
      // entry so editing src/ hot-reloads. A real site keeps its real cms.js.
      name: 'cms-dev-inject',
      apply: 'serve',
      transformIndexHtml(html) {
        const mod = `<script type="module" src="/@fs/${cmsEntry}"></script>`
        return html.replace(/<script\s+src="[^"]*cms\.js"><\/script>/g, mod)
      },
      // Writes under samples/ (rebuilds, autosave in folder mode) must not trigger HMR/full reload.
      // Returning [] swallows the update; src/cms.ts is not under samples/, so it keeps normal HMR.
      // ctx.file uses "/" on every OS, resolve() uses "\" on Windows.
      handleHotUpdate(ctx) {
        if (ctx.file.startsWith(samplesDir.replace(/\\/g, '/') + '/')) return []
      },
      configureServer(server) {
        // The preview service worker (src/sw.ts, self-contained) compiled on request, as the site would serve cms-sw.js.
        server.middlewares.use(async (req, res, next) => {
          if (!/\/cms-sw\.js(\?|$)/.test(req.url ?? '')) return next()
          const file = resolve(repoRoot, 'src/sw.ts')
          const { code } = await transformWithEsbuild(readFileSync(file, 'utf8'), file, { loader: 'ts' })
          res.setHeader('Content-Type', 'text/javascript')
          res.setHeader('Cache-Control', 'no-store')
          res.end(code)
        })
        // A page that adds cms.js from a script (the loader that skips it for visitors) gets the TypeScript entry too.
        server.middlewares.use((req, res, next) => {
          if (!/\/cms\.js(\?|$)/.test(req.url ?? '')) return next()
          res.setHeader('Content-Type', 'text/javascript')
          res.end(`import(${JSON.stringify('/@fs/' + cmsEntry)})`)
        })
      },
    },
    {
      // BUILD ONLY: "/* CMSFree vX.Y.Z */" as the first line of cms.js, so a site's copy shows its version.
      // Added in generateBundle, after minification, which would strip a rollup `banner`.
      name: 'cms-version-banner',
      apply: 'build',
      generateBundle(_, bundle) {
        for (const chunk of Object.values(bundle)) if (chunk.type === 'chunk') chunk.code = `/* CMSFree v${version} */\n${chunk.code}`
      },
    },
  ],

  build: {
    // A single self-contained IIFE: dist/cms.js
    outDir: resolve(repoRoot, 'dist'),
    emptyOutDir: false,
    copyPublicDir: false,
    lib: {
      entry: resolve(repoRoot, 'src/cms.ts'),
      name: 'cmsfree',
      fileName: () => 'cms.js',
      formats: ['iife'],
    },
  },
}))

// `vite build --mode engine`: the Eleventy engine for live rendering, dist/cms-engine.js (an ES module that cms.js imports
// in edit mode only). Sites copy it next to cms.js.
const engineBuild = defineConfig({
  publicDir: false,
  // Eleventy checks class names (constructor.name === "TemplateConfig"): minification must keep them.
  esbuild: { keepNames: true },
  build: {
    outDir: resolve(repoRoot, 'dist'),
    emptyOutDir: false,
    copyPublicDir: false,
    lib: { entry: resolve(repoRoot, 'src/eleventy/browser.ts'), formats: ['es'], fileName: () => 'cms-engine.js' },
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
})

// `vite build --mode sw`: the local preview's service worker, dist/cms-sw.js (src/sw.ts). Sites copy it next to cms.js.
const swBuild = defineConfig({
  publicDir: false,
  build: {
    outDir: resolve(repoRoot, 'dist'),
    emptyOutDir: false,
    copyPublicDir: false,
    lib: { entry: resolve(repoRoot, 'src/sw.ts'), name: 'cmsfreeSw', formats: ['iife'], fileName: () => 'cms-sw.js' },
  },
})
