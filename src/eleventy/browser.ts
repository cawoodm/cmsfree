// The Eleventy engine for the browser (edit mode only). Built as its own file, dist/cms-engine.js, which cms.js
// imports on demand, so visitors who only view the site never download it.
// @ts-expect-error: the package ships no types
import { Eleventy } from '@11ty/client'
// @ts-expect-error: the package ships no types
import { Liquid } from '@11ty/client/liquid'
// @ts-expect-error: the package ships no types
import { Markdown } from '@11ty/client/md'
import { configureSite } from './site'
import type { MediaInfo } from './site'

export interface BuiltPage {
  url: string | false
  inputPath: string
  content: string
}

// Renders the whole site from the given files (site path -> text) and images (static/media/ path -> size + version). Throws on template errors.
export async function buildSite(files: Record<string, string>, media: Record<string, MediaInfo> = {}): Promise<BuiltPage[]> {
  const elev = new Eleventy(undefined, undefined, {
    quietMode: true,
    config(cfg: any) {
      cfg.addEngine('liquid', Liquid)
      cfg.addEngine('md', Markdown)
      configureSite(cfg, files, media)
    },
  })
  return (await elev.toJSON()) as BuiltPage[]
}
