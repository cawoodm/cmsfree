import { defineConfig } from 'vite'
import { readFileSync, readdirSync } from 'node:fs'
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

// Eleventy-format samples (proof of concept): `vite --mode 11ty-<name>` serves samples/11ty/<name>/dist.
const eleventySite = (mode: string) => (mode.startsWith('11ty-') ? resolve(samplesDir, '11ty', mode.slice(5)) : null)

// The source files of an Eleventy-format site (what the editor pulls from GitHub), for the dev server.
function siteFiles(dir: string): Record<string, string> {
  const files: Record<string, string> = {}
  const walk = (rel: string) => {
    for (const e of readdirSync(resolve(dir, rel), { withFileTypes: true })) {
      const p = rel ? `${rel}/${e.name}` : e.name
      if (e.isDirectory()) {
        if (!['static', 'dist', 'assets', 'node_modules'].includes(p)) walk(p)
      } else if (/^(cmsfree\.json|content\/.+\.(md|liquid|html|json)|layouts\/.+\.(liquid|html)|data\/[^/]+\.json|i18n\/[^/]+\.ya?ml)$/.test(p))
        files[p] = readFileSync(resolve(dir, p), 'utf8')
    }
  }
  walk('')
  return files
}

// IMPORTANT: nothing here is required at RUNTIME. Sites copy the built dist/cms.js
// into their own repo (static/cms.js). Vite is only a dev convenience (serves the
// rendered example, hot-swaps cms.ts) and the cms.js bundler.
export default defineConfig(({ mode }) => mode === 'engine' ? engineBuild : ({
  // `npm run build:examples` renders the example sites; `--mode multilingual` serves the one with a folder per page (/en/, /de/).
  root: eleventySite(mode) ? resolve(eleventySite(mode)!, 'dist') : resolve(samplesDir, mode === 'multilingual' ? 'example-site-multilingual/dist' : 'example-site/dist'),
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
      // Eleventy samples: the site's source files, so the editor can run without GitHub (src/cms.ts openDevSource).
      configureServer(server) {
        // A page that adds cms.js from a script (the loader that skips it for visitors) gets the TypeScript entry too.
        server.middlewares.use((req, res, next) => {
          if (!/\/cms\.js(\?|$)/.test(req.url ?? '')) return next()
          res.setHeader('Content-Type', 'text/javascript')
          res.end(`import(${JSON.stringify('/@fs/' + cmsEntry)})`)
        })
        const dir = eleventySite(mode)
        if (!dir) return
        server.middlewares.use('/__cmsfree/site.json', (_req, res) => {
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ name: mode.slice(5), files: siteFiles(dir) }))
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
