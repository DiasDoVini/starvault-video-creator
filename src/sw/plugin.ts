// Vite plugin: after the site is built, lists its files and writes sw.js for exactly that build.
import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'
import { OFFLINE } from './config.ts'
import type { Build } from './rules'

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url))
/** Kit files the first screen needs, and the list of the gallery. The others are saved as they are used. */
const FIRST = ['kit/manifest.json', 'kit/img/logo-starvault.webp', 'kit/img/art-open-beta-empty-arena.webp', 'gallery/index.json']
/** The speech engine, with its .wasm. Only those who ask for captions download it, and it is kept with the model. */
const SPEECH = /^assets\/[cg]pu\.worker-/
export function listBuild(dist: string): Omit<Build, 'version'> {
  const shell: Build['shell'] = {}, kit: Build['kit'] = {}
  for (const f of readdirSync(dist, { recursive: true, withFileTypes: true })) {
    if (!f.isFile()) continue
    const full = join(f.parentPath, f.name), path = relative(dist, full).replaceAll('\\', '/')
    if (path.startsWith('mcp/') || /^(sw\.js|offline\.json|\.nojekyll)$/.test(path) || /\.(map|txt|wasm)$/.test(path) || SPEECH.test(path)) continue
    const data = readFileSync(full), rev = createHash('sha256').update(data).digest('hex').slice(0, 16)
    if (/^(kit|gallery)\//.test(path) && !FIRST.includes(path)) kit[path] = [rev, data.length]; else shell[path] = rev
  }
  return { shell, kit }
}
export async function bundleWorker(b: Build | null): Promise<string> {
  const r = await build({ entryPoints: [here(b ? 'sw.ts' : 'off.ts')], bundle: true, write: false, minify: true, format: 'iife', target: 'es2022', legalComments: 'none', define: b ? { BUILD: '__BUILD' } : {} })
  return `${b ? `const __BUILD=${JSON.stringify(b)};\n` : ''}${r.outputFiles![0].text}`
}
export function offline(): Plugin {
  let dist = ''
  return {
    name: 'starvault-offline', apply: 'build',
    configResolved(c) { dist = join(c.root, c.build.outDir) },
    async closeBundle() {
      const files = listBuild(dist), code = await bundleWorker(OFFLINE ? { version: '', ...files } : null)
      const b: Build = { version: createHash('sha256').update(code).digest('hex').slice(0, 12), ...files }
      writeFileSync(join(dist, 'sw.js'), await bundleWorker(OFFLINE ? b : null))
      writeFileSync(join(dist, 'offline.json'), JSON.stringify(b))
      console.log(OFFLINE ? `Offline: version ${b.version}, ${Object.keys(b.shell).length} files saved on the first visit, ${Object.keys(b.kit).length} as they are used` : 'Offline: switched off. The published worker removes itself')
    },
  }
}
