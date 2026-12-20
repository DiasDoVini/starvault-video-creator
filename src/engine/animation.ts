// GIFs, animated PNGs and PNG frames, painted by the same code as the video.
import { projectDuration } from '../model/ops'
import { animSize, ladder, type AnimOptions } from '../model/outputs'
import type { Project } from '../model/types'
import type { AnimatorOptions } from './animator'
import type { Answer, Ask } from './animator.worker'
import { paintFrames } from './export'
import { zip } from './png'
import { loadFonts } from './render'

export interface AnimFile { blob: Blob; ext: string; codec: string; width: number; height: number; fps: number; colors: number }
type Progress = (done: number, info: { frame: number; frames: number }) => void

class Packer {
  private w = new Worker(new URL('./animator.worker.ts', import.meta.url), { type: 'module' })
  async ask(m: Ask, move: Transferable[] = []): Promise<Answer> {
    const r = await new Promise<Answer>((ok, fail) => { this.w.onmessage = e => ok(e.data); this.w.onerror = e => fail(new Error(e.message || 'The packer stopped')); this.w.postMessage(m, move) })
    if (r.error) throw new Error(r.error)
    return r
  }
  close() { this.w.terminate() }
}
const range = (p: Project, o: AnimOptions) => { const total = projectDuration(p), from = Math.max(0, Math.min(o.from, total)), to = Math.min(total, o.to); if (!(to > from)) throw new Error('There is nothing in that part of the timeline'); return { from, to } }
const spread = (a: number, b: number, n: number) => Array.from({ length: n }, (_, i) => a + ((b - a) * (i + 0.5)) / n)

/** Paints at the project's shape, then puts the result in the middle of the final picture. */
function studio(p: Project, o: AnimOptions) {
  const s = animSize(p.width, p.height, o), cv = new OffscreenCanvas(s.w, s.h), out = s.W === s.w && s.H === s.h ? cv : new OffscreenCanvas(s.W, s.H)
  const place = () => { if (out === cv) return; const c = out.getContext('2d')!; c.clearRect(0, 0, s.W, s.H); if (!o.transparent) { c.fillStyle = p.background || '#000'; c.fillRect(0, 0, s.W, s.H) } c.drawImage(cv, (s.W - s.w) / 2, (s.H - s.h) / 2) }
  return { ...s, cv, place, pixels: () => { place(); return out.getContext('2d')!.getImageData(0, 0, s.W, s.H).data.buffer as ArrayBuffer }, file: () => { place(); return out.convertToBlob({ type: 'image/png' }) } }
}
async function start(p: Project, o: AnimOptions, from: number, to: number, s: ReturnType<typeof studio>, pack: Packer, signal?: AbortSignal) {
  const opts: AnimatorOptions = { kind: o.kind as 'gif', w: s.W, h: s.H, fps: o.fps, plays: o.plays, colors: o.kind === 'gif' ? Math.min(256, o.colors || 256) : o.colors, dither: o.dither, transparent: o.transparent }
  await pack.ask({ start: opts })
  if (opts.colors) for (const t of spread(from, to, Math.min(16, Math.max(1, Math.ceil((to - from) * o.fps))))) await paintFrames(p, s.cv, { from: t, to: t + 0.5 / o.fps, fps: o.fps, transparent: o.transparent }, () => { const b = s.pixels(); return pack.ask({ sample: b }, [b]) }, signal)
}

async function once(p: Project, o: AnimOptions, onProgress?: Progress, signal?: AbortSignal): Promise<AnimFile> {
  const { from, to } = range(p, o), s = studio(p, o), end = (blob: Blob, ext: string, codec: string): AnimFile => ({ blob, ext, codec, width: s.W, height: s.H, fps: o.fps, colors: o.colors })
  const told = (i: number, frames: number) => onProgress?.((i + 1) / frames, { frame: i + 1, frames })
  if (o.kind === 'frames') {
    const files: { name: string; blob: Blob }[] = []
    await paintFrames(p, s.cv, { from, to, fps: o.fps, transparent: o.transparent }, async (i, _t, frames) => { files.push({ name: `frame-${String(i + 1).padStart(Math.max(4, String(frames).length), '0')}.png`, blob: await s.file() }); told(i, frames) }, signal)
    return end(await zip(files), 'zip', 'png')
  }
  const pack = new Packer()
  try {
    await start(p, o, from, to, s, pack, signal)
    await paintFrames(p, s.cv, { from, to, fps: o.fps, transparent: o.transparent }, async (i, _t, frames) => { const b = s.pixels(); await pack.ask({ frame: b }, [b]); told(i, frames) }, signal)
    const { bytes } = await pack.ask({ finish: true })
    return end(new Blob([bytes!], { type: o.kind === 'gif' ? 'image/gif' : 'image/png' }), o.kind === 'gif' ? 'gif' : 'png', o.kind)
  } finally { pack.close() }
}
/** Makes the file. With a size limit, it tries again with fewer colours and frames until it fits, and returns the last try if nothing does. */
export async function exportAnimation(p: Project, o: AnimOptions, onProgress?: Progress, signal?: AbortSignal): Promise<AnimFile> {
  await loadFonts()
  if (!o.bytes || o.kind === 'frames') return once(p, o, onProgress, signal)
  let r!: AnimFile
  for (const x of ladder(o)) { r = await once(p, x, onProgress, signal); if (r.blob.size < o.bytes) break }
  return r
}
/** About how large the file will be, from a few pairs of frames spread over it. */
export async function estimateAnimation(p: Project, o: AnimOptions, signal?: AbortSignal): Promise<number> {
  await loadFonts()
  const { from, to } = range(p, o), s = studio(p, o), frames = Math.max(1, Math.round((to - from) * o.fps)), at = spread(from, Math.max(from, to - 2 / o.fps), Math.min(5, frames)), mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0)
  const paint = (t: number, n: number, each: () => Promise<unknown>) => paintFrames(p, s.cv, { from: t, to: t + (n - 0.5) / o.fps, fps: o.fps, transparent: o.transparent }, each, signal)
  if (o.kind === 'frames') { const sizes: number[] = []; for (const t of at) await paint(t, 1, async () => { sizes.push((await s.file()).size + 120) }); return mean(sizes) * frames }
  const pack = new Packer(), first: number[] = [], rest: number[] = []
  try {
    await start(p, o, from, to, s, pack, signal)
    for (const t of at) { await paint(t, 3, () => { const b = s.pixels(); return pack.ask({ frame: b }, [b]) }); const { sizes } = await pack.ask({ finish: true }); first.push(sizes![0]); rest.push(...[0, 1].map(i => sizes![i + 1] ?? 0)) }
    return 800 + mean(first) + mean(rest) * (frames - 1)
  } finally { pack.close() }
}
