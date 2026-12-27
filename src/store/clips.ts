// Building a clip from a short description: used by agents, templates and the library panel.
import { clamp, newClip, patchClip } from '../model/ops'
import type { Clip, ClipType, Project } from '../model/types'
import { getAsset } from './library'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type P = Record<string, any>
/** Builds a clip from agent input. Media keeps its proportions unless a full size is given. */
export function buildClip(p: Project, q: P): Clip {
  const a = getAsset(q.asset), type = (q.type ?? a?.type) as ClipType
  if (!['video', 'image', 'audio', 'text', 'shape'].includes(type)) throw new Error('type must be video, image, audio, text or shape, or give an asset')
  if (['video', 'image', 'audio'].includes(type)) {
    if (!a) throw new Error(`Unknown asset "${q.asset}". Use search_assets to find one`)
    if (a.type !== type) throw new Error(`"${q.asset}" is ${a.type}, not ${type}`)
  }
  const base = newClip(type, p, { name: a?.name ?? type, asset: q.asset })
  if (a?.duration) base.duration = Math.max(0.1, (a.duration - (Number(q.in) || 0)) / clamp(Number(q.speed) || 1, 0.1, 8))
  if (type === 'shape') { base.w = p.width * 0.4; base.h = p.height * 0.2 }
  if (type === 'text') base.w = p.width * 0.9
  if (type === 'image' && a?.w && a.h) {
    const r = a.w / a.h, scene = !a.alpha && ['keyart', 'screenshot', 'concept', 'stream'].includes(a.cat)
    if (scene) { /* backgrounds fill the frame */ } else { const k = Math.min((p.width * 0.6) / a.w, (p.height * 0.6) / a.h); base.w = a.w * k; base.h = a.h * k; base.fit = 'contain' }
    if (q.w && !q.h) q = { ...q, h: q.w / r }
    if (q.h && !q.w) q = { ...q, w: q.h * r }
  }
  const c = patchClip(base, q)
  if (a && ['video', 'audio'].includes(type) && a.duration && !c.loop && !c.freeze) c.duration = Math.min(c.duration, Math.max(0.1, (a.duration - c.in) / c.speed))
  return c
}
