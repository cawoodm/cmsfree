// Image uploads: decode, resize to the sizes of cmsfree.json (`images.sizes`), encode WebP with the browser's own encoder
// (OffscreenCanvas, no library). Browsers that cannot encode WebP (Safari) get no upload UI (canEncodeWebp). No storage, no GitHub.
import { MEDIA_DIR, slugify } from './format'
import type { ImageConfig } from './format'

let webp: Promise<boolean> | null = null

// Whether this browser encodes WebP. One that cannot returns a PNG instead of failing, so the result's type is checked.
export function canEncodeWebp(): Promise<boolean> {
  webp ??= (async () => {
    try {
      if (typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') return false
      const c = new OffscreenCanvas(1, 1)
      c.getContext('2d')!.fillRect(0, 0, 1, 1)
      return (await c.convertToBlob({ type: 'image/webp' })).type === 'image/webp'
    } catch {
      return false
    }
  })()
  return webp
}

// A free image name for an uploaded file: "Team Photo.JPG" -> "team-photo" (then "team-photo-2", …).
export function uploadName(fileName: string, taken: Set<string>): string {
  const base = slugify(fileName.replace(/\.[^.]+$/, '')) || 'image'
  let name = base
  for (let n = 2; taken.has(name); n++) name = `${base}-${n}`
  return name
}

const isSvg = (file: File) => file.type === 'image/svg+xml' || /\.svg$/i.test(file.name)

// The files for image `name`: static/media/<name>-<size>.webp per configured size (an SVG is kept as one sanitised <name>.svg).
// Never upscales: sizes wider than the original are made once, at the original width. Crop sizes ({ w, h }) cover their box, centred.
// Re-encoding drops all metadata (EXIF, GPS); the EXIF orientation is applied first.
export async function processImage(file: File, name: string, cfg: ImageConfig): Promise<{ files: Map<string, Uint8Array>; width: number; height: number }> {
  if (file.size > cfg.maxInputMB * 1024 * 1024) throw new Error(`${file.name} is larger than ${cfg.maxInputMB} MB`)
  if (isSvg(file)) {
    const svg = sanitizeSvg(await file.text())
    return { files: new Map([[`${MEDIA_DIR}/${name}.svg`, new TextEncoder().encode(svg)]]), width: 0, height: 0 }
  }
  let bmp: ImageBitmap
  try {
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw new Error(`${file.name} is not an image this browser can read`)
  }
  const W = bmp.width
  const H = bmp.height
  const files = new Map<string, Uint8Array>()
  let full = false // a size at the original width is made
  try {
    for (const size of cfg.sizes) {
      let [sx, sy, sw, sh] = [0, 0, W, H]
      let w: number
      let h: number
      if (size.h) {
        const aspect = size.w / size.h
        if (W / H > aspect) {
          sw = Math.round(H * aspect)
          sx = Math.round((W - sw) / 2)
        } else {
          sh = Math.round(W / aspect)
          sy = Math.round((H - sh) / 2)
        }
        w = Math.min(size.w, sw)
        h = Math.max(1, Math.round(w / aspect))
      } else {
        if (size.w >= W) {
          if (full) continue
          full = true
          w = W
        } else w = size.w
        h = Math.max(1, Math.round((H * w) / W))
      }
      files.set(`${MEDIA_DIR}/${name}-${size.name}.webp`, await encode(bmp, sx, sy, sw, sh, w, h, cfg.quality))
    }
  } finally {
    bmp.close()
  }
  return { files, width: W, height: H }
}

// Draws the source box scaled to w × h and encodes WebP. Big reductions go in halving steps: one step from a large image aliases.
async function encode(src: ImageBitmap, sx: number, sy: number, sw: number, sh: number, w: number, h: number, quality: number): Promise<Uint8Array> {
  let cur: ImageBitmap | OffscreenCanvas = src
  while (sw / 2 >= w && sh / 2 >= h) {
    const c = new OffscreenCanvas(Math.round(sw / 2), Math.round(sh / 2))
    const g = c.getContext('2d')!
    g.imageSmoothingQuality = 'high'
    g.drawImage(cur, sx, sy, sw, sh, 0, 0, c.width, c.height)
    ;[cur, sx, sy, sw, sh] = [c, 0, 0, c.width, c.height]
  }
  const c = new OffscreenCanvas(w, h)
  const g = c.getContext('2d')!
  g.imageSmoothingQuality = 'high'
  g.drawImage(cur, sx, sy, sw, sh, 0, 0, w, h)
  const blob = await c.convertToBlob({ type: 'image/webp', quality })
  if (blob.type !== 'image/webp') throw new Error('This browser cannot encode WebP images')
  return new Uint8Array(await blob.arrayBuffer())
}

// Removes scripts, event handlers and external references from an SVG (an <img> would not run them, but the file can be opened directly).
export function sanitizeSvg(text: string): string {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml')
  if (doc.querySelector('parsererror') || doc.documentElement.nodeName.toLowerCase() !== 'svg') throw new Error('Not a valid SVG file')
  for (const el of [...doc.querySelectorAll('script, foreignObject')]) el.remove()
  for (const el of doc.querySelectorAll('*')) {
    for (const a of [...el.attributes]) {
      const v = a.value.trim()
      if (/^on/i.test(a.name) || (/href$/i.test(a.name) && !v.startsWith('#') && !/^data:image\/(png|jpe?g|gif|webp);/i.test(v))) el.removeAttribute(a.name)
    }
  }
  return new XMLSerializer().serializeToString(doc)
}
