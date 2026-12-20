import { BOARD, hubs, readBoard } from './board'
import { tr } from '../i18n'
import { readSaid } from './captions'
import { LINE, readRoute } from './route'
import { ANIMS, BLENDS, FONTS, MASKS, SHAPES, TRANSITIONS } from './types'
import type { Chroma, Clip, ClipType, Ease, Filters, Key, KeyProp, Mask, Project, ShapeStyle, TextStyle, Track } from './types'

export const uid = (p = '') => p + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4)
export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
export const MIN_DUR = 0.05
const EPS = 1e-4

export const defaultFilters = (): Filters => ({ brightness: 1, contrast: 1, saturation: 1, hue: 0, blur: 0 })
export const defaultText = (): TextStyle => ({
  text: 'STARVAULT', font: 'Teko', size: 120, weight: 600, italic: false, upper: true, color: '#ffffff', color2: '', align: 'center', spacing: 0, lineHeight: 0.95,
  stroke: '#0b0718', strokeWidth: 0, glow: '', glowSize: 0, bg: '#6a24d8', bgShape: 'none', bgPad: 24, perLine: false,
})
export const defaultShape = (): ShapeStyle => ({ kind: 'slant', fill: '#7a2bff', fill2: '', stroke: '', strokeWidth: 0 })

export const defaultChroma = (): Chroma => ({ color: '#00b140', tolerance: 0.35, softness: 0.15, spill: 0.6 })
export const defaultMask = (): Mask => ({ kind: 'circle', x: 0.5, y: 0.5, w: 1, h: 1, radius: 0.15, feather: 0 })

/** Goes up when a project can hold something that an older version of the editor would throw away. */
export const FORMAT = 2
export function newProject(p: Partial<Project> = {}): Project {
  const now = Date.now(), kind = p.kind ?? 'video'
  return {
    format: FORMAT, id: uid('p'), name: 'Untitled', kind, width: 1920, height: 1080, fps: 30, background: '#0b0718',
    tracks: kind === 'video' ? [newTrack('visual', 'V1'), newTrack('audio', 'A1')] : [newTrack('visual', 'L1')],
    created: now, updated: now, ...p,
  }
}
export const newTrack = (kind: Track['kind'], name: string): Track => ({ id: uid('t'), name, kind, muted: false, hidden: false, locked: false, clips: [] })

export function newClip(type: ClipType, project: Pick<Project, 'width' | 'height'>, p: Partial<Clip> = {}): Clip {
  return {
    id: uid('c'), type, name: type, start: 0, duration: type === 'video' || type === 'audio' ? 5 : 4, in: 0, speed: 1, loop: false,
    x: project.width / 2, y: project.height / 2, w: project.width, h: project.height, scale: 1, rotation: 0, opacity: 1, fit: 'cover', panX: 0.5, panY: 0.5,
    flipH: false, radius: 0, blend: 'source-over', filters: defaultFilters(), border: '', borderWidth: 0, glow: '', glowSize: 0,
    animIn: { type: 'none', dur: 0.4 }, animOut: { type: 'none', dur: 0.4 }, transition: { type: 'none', dur: 0.5 }, keys: {},
    volume: 1, fadeIn: 0, fadeOut: 0,
    ...(type === 'text' ? { text: defaultText() } : {}), ...(type === 'shape' ? { shape: defaultShape() } : {}), ...p,
  }
}

export const clipEnd = (c: Clip) => c.start + c.duration
/** Seconds of the source that pass in one second of the clip. */
export const pace = (c: Clip) => (c.freeze ? 0 : c.speed)
export const projectDuration = (p: Project) => (p.kind === 'image' ? 1 : p.tracks.reduce((m, t) => t.clips.reduce((n, c) => Math.max(n, clipEnd(c)), m), 0))
export const trackKindFor = (t: ClipType): Track['kind'] => (t === 'audio' ? 'audio' : 'visual')
export function findClip(p: Project, id: string): { track: Track; clip: Clip; index: number } | undefined {
  for (const track of p.tracks) { const index = track.clips.findIndex(c => c.id === id); if (index >= 0) return { track, clip: track.clips[index], index } }
}
export const isFree = (t: Track, start: number, dur: number, ignore: Set<string> = new Set()) =>
  t.clips.every(c => ignore.has(c.id) || clipEnd(c) <= start + EPS || c.start >= start + dur - EPS)

/** Nearest start on the track where a clip of this length fits. */
export function nearestFree(t: Track, start: number, dur: number, ignore: Set<string> = new Set()): number {
  start = Math.max(0, start)
  if (isFree(t, start, dur, ignore)) return start
  const others = t.clips.filter(c => !ignore.has(c.id))
  return [0, ...others.map(clipEnd), ...others.map(c => c.start - dur)]
    .filter(s => s >= -EPS && isFree(t, Math.max(0, s), dur, ignore)).map(s => Math.max(0, s))
    .reduce((b, s) => (Math.abs(s - start) < Math.abs(b - start) ? s : b), Infinity)
}

const isKind = (k: Track['kind']) => (t: Track) => t.kind === k
/** Lowest free track that still puts the new clip above everything it overlaps. Adds a track when there is none. */
export function autoTrack(p: Project, kind: Track['kind'], start: number, dur: number): Track {
  let found: Track | undefined
  for (const t of p.tracks.filter(isKind(kind)).reverse()) {
    if (!isFree(t, start, dur)) break
    if (!t.locked) found = t
  }
  return found ?? addTrack(p, kind)
}
export function addTrack(p: Project, kind: Track['kind'], name?: string): Track {
  const prefix = kind === 'audio' ? 'A' : p.kind === 'image' ? 'L' : 'V'
  const used = p.tracks.filter(isKind(kind)).map(t => Number(/\d+$/.exec(t.name)?.[0] ?? 0))
  const t = newTrack(kind, name || prefix + (Math.max(0, ...used) + 1))
  if (kind === 'audio') p.tracks.unshift(t)
  else p.tracks.push(t)
  return p.tracks.find(x => x.id === t.id)!
}
const sortClips = (t: Track) => t.clips.sort((a, b) => a.start - b.start)

export function insertClip(p: Project, clip: Clip, trackId?: string): Clip {
  if (p.kind === 'image') { clip.start = 0; clip.duration = 1 }
  const kind = trackKindFor(clip.type)
  let track = trackId ? p.tracks.find(t => t.id === trackId) : undefined
  if (track && track.kind !== kind) track = undefined
  if (!track || (p.kind === 'image' && track.clips.length)) track = autoTrack(p, kind, clip.start, clip.duration)
  else clip.start = nearestFree(track, clip.start, clip.duration)
  track.clips.push(clip)
  sortClips(track)
  return track.clips.find(c => c.id === clip.id)!
}
export function removeClips(p: Project, ids: string[], ripple = false) {
  const set = new Set(ids)
  for (const t of p.tracks) {
    if (ripple) for (const c of t.clips.filter(c => set.has(c.id)).sort((a, b) => b.start - a.start))
      for (const o of t.clips) if (!set.has(o.id) && o.start >= clipEnd(c) - EPS) o.start -= c.duration
    t.clips = t.clips.filter(c => !set.has(c.id))
  }
  if (p.kind === 'image') p.tracks = p.tracks.filter((t, i) => t.clips.length || i === 0)
}
export const shiftKeys = (keys: Clip['keys'], by: number): Clip['keys'] => {
  const out: Clip['keys'] = {}
  for (const [prop, list] of Object.entries(keys) as [KeyProp, Key[]][]) {
    if (!list.length) continue
    const v = sampleKeys(list, by), rest = list.filter(k => k.t > by + EPS).map(k => ({ ...k, t: k.t - by }))
    const before = [...list].reverse().find(k => k.t <= by + EPS)
    out[prop] = [{ t: 0, v, ease: before?.ease }, ...rest]
  }
  return out
}
/** The second half of a piece of a tactical board is an ordinary clip: the board has one clip for each piece, and would take the others away when it changes. */
export function leaveBoard(c: Clip, part: string) {
  delete c.board
  if (c.tpl?.id !== BOARD) return
  delete c.tpl
  if (c.group) c.group = `${c.group.slice(0, 50)}-${part}`
}
/** Cuts a clip at a timeline time. Returns the id of the right half. */
export function splitClip(p: Project, id: string, at: number): string | null {
  const f = findClip(p, id)
  if (!f || at <= f.clip.start + MIN_DUR || at >= clipEnd(f.clip) - MIN_DUR) return null
  const left = f.clip, cut = at - left.start
  const right: Clip = { ...structuredCloneSafe(left), id: uid('c'), start: at, duration: left.duration - cut, in: left.in + cut * pace(left), fadeIn: 0 }
  right.keys = shiftKeys(left.keys, cut)
  right.animIn = { ...right.animIn, type: 'none' }
  right.transition = { ...right.transition, type: 'none' }
  if (right.shape?.route) right.shape.route.delay -= cut // the arrow goes on drawing from where it was
  right.said?.list.forEach(w => { w.t -= cut })
  leaveBoard(right, '2')
  if (left.text) left.text.after = (left.text.after ?? 0) + right.duration
  left.duration = cut; left.fadeOut = 0
  left.animOut = { ...left.animOut, type: 'none' }
  f.track.clips.splice(f.index + 1, 0, right)
  return right.id
}
export const structuredCloneSafe = <T,>(v: T): T => JSON.parse(JSON.stringify(v))

/** Moves clips together by a time delta, optionally to another track. Refuses a move that would overlap. */
export function moveClips(p: Project, ids: string[], dt: number, toTrack?: string): boolean {
  const set = new Set(ids), items = ids.map(id => findClip(p, id)).filter(f => !!f)
  if (!items.length) return false
  dt = Math.max(dt, -Math.min(...items.map(f => f.clip.start)))
  const plan = items.map(f => {
    const t = items.length === 1 && toTrack ? p.tracks.find(t => t.id === toTrack) : f.track
    return { clip: f.clip, from: f.track, to: t && t.kind === f.track.kind && !t.locked ? t : f.track }
  })
  if (items.length === 1) { const { clip, to } = plan[0]; const s = nearestFree(to, clip.start + dt, clip.duration, set); if (!Number.isFinite(s)) return false; dt = s - clip.start }
  else if (plan.some(m => !isFree(m.to, m.clip.start + dt, m.clip.duration, set))) return false
  for (const m of plan) {
    m.clip.start += dt
    if (m.from !== m.to) { m.from.clips = m.from.clips.filter(c => c.id !== m.clip.id); m.to.clips.push(m.clip) }
    sortClips(m.to)
  }
  return true
}

/** Puts one clip where the pointer dropped it. Over another clip it is inserted before or after it, and the clips behind make room. */
export function dropClip(p: Project, id: string, trackId: string, start: number, at: number): boolean {
  const f = findClip(p, id), to = p.tracks.find(t => t.id === trackId)
  if (!f || !to || to.kind !== f.track.kind || to.locked) return false
  const c = f.clip, next = f.track.clips[f.index + 1], was = c.start, gap = next && Math.abs(next.start - clipEnd(c)) < 0.01
  start = Math.max(0, start)
  if (p.kind !== 'image' && isFree(to, start, c.duration, new Set([id]))) {
    c.start = start
    if (to !== f.track) { f.track.clips.splice(f.index, 1); to.clips.push(c) }
    sortClips(to)
    return true
  }
  const over = to.clips.find(o => o.id !== id && o.start <= at && at < clipEnd(o)) ?? to.clips.filter(o => o.id !== id).sort((a, b) => Math.abs(a.start + a.duration / 2 - at) - Math.abs(b.start + b.duration / 2 - at))[0]
  if (!over) return false
  const before = at < over.start + over.duration / 2 // decided before the hole closes, in the coordinates the person sees
  f.track.clips.splice(f.index, 1)
  if (gap) for (const o of f.track.clips) if (o.start > was) o.start -= c.duration // close the hole it leaves in a run of clips
  let b = before ? over.start : clipEnd(over)
  const prev = to.clips.filter(o => o.start < b - EPS).at(-1)
  if (prev) b = Math.max(b, clipEnd(prev))
  const behind = to.clips.filter(o => o.start >= b - EPS), push = behind.length ? Math.max(0, b + c.duration - Math.min(...behind.map(o => o.start))) : 0
  for (const o of behind) o.start += push
  c.start = b; to.clips.push(c); sortClips(to)
  return true
}
/** Moves one edge of a clip. Stops at the neighbours and at the ends of the source. */
export function trimClip(p: Project, id: string, edge: 'start' | 'end', t: number, srcDur?: number) {
  const f = findClip(p, id)
  if (!f) return
  const c = f.clip, media = (c.type === 'video' || c.type === 'audio') && !c.freeze, prev = f.track.clips[f.index - 1], next = f.track.clips[f.index + 1]
  if (edge === 'end') {
    let max = next ? next.start : Infinity
    if (media && srcDur && !c.loop) max = Math.min(max, c.start + (srcDur - c.in) / c.speed)
    c.duration = Math.max(MIN_DUR, Math.min(t, max) - c.start)
    return
  }
  let min = prev ? clipEnd(prev) : 0
  if (media) min = Math.max(min, c.start - c.in / c.speed)
  const d = clamp(t, min, clipEnd(c) - MIN_DUR) - c.start
  c.start += d; c.duration -= d
  if (media) c.in = Math.max(0, c.in + d * c.speed)
  for (const list of Object.values(c.keys)) for (const k of list) k.t -= d
  if (c.shape?.route) c.shape.route.delay -= d
  c.said?.list.forEach(w => { w.t -= d })
}
/** Changes the speed and keeps the same piece of the source, so the clip gets longer or shorter. */
export function setSpeed(p: Project, id: string, speed: number) {
  const f = findClip(p, id)
  if (!f || f.clip.freeze) return
  const c = f.clip, end = clipEnd(c), k = c.speed / clamp(speed, 0.1, 8), rest = f.track.clips.slice(f.index + 1), joined = rest[0] && Math.abs(rest[0].start - end) < 0.01
  c.duration = Math.max(MIN_DUR, c.duration * k); c.speed = clamp(speed, 0.1, 8)
  for (const list of Object.values(c.keys)) for (const q of list) q.t *= k
  const by = joined ? clipEnd(c) - end : rest[0] ? Math.max(0, clipEnd(c) - rest[0].start) : 0
  for (const o of rest) o.start += by
}

/** Changes the canvas and keeps the composition in place. Full-frame media is re-fitted to the new frame. */
export function resizeProject(p: Project, w: number, h: number) {
  const ow = p.width, oh = p.height
  if (w === ow && h === oh) return
  const k = Math.min(w / ow, h / oh), hub = hubs(p)
  for (const c of p.tracks.flatMap(t => t.clips)) {
    const full = c.w >= ow * 0.98 && c.h >= oh * 0.98 && c.type !== 'text' && !hub.has(c.group ?? '')
    const mapX = (v: number) => w / 2 + (v - ow / 2) * k, mid = hub.get(c.group ?? ''), mapY = (v: number) => (mid === undefined ? (v / oh) * h : (mid / oh) * h + (v - mid) * k) // a tactical board keeps its proportions
    c.x = full ? w / 2 + (c.x - ow / 2) * (w / ow) : mapX(c.x); c.y = mapY(c.y)
    if (full) { c.w = w; c.h = h } else { c.w *= k; c.h *= k }
    c.radius *= k; c.borderWidth *= k; c.glowSize *= k; if (c.mask) c.mask.feather *= k
    if (c.text) { c.text.size *= k; c.text.strokeWidth *= k; c.text.glowSize *= k; c.text.bgPad *= k; c.text.spacing *= k }
    if (c.shape) c.shape.strokeWidth *= k
    c.keys.x?.forEach(q => (q.v = mapX(q.v))); c.keys.y?.forEach(q => (q.v = mapY(q.v)))
  }
  p.width = w; p.height = h
}

export const EASES: Record<Ease, (p: number) => number> = {
  linear: p => p, in: p => p * p * p, out: p => 1 - (1 - p) ** 3, inout: p => (p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2),
  back: p => 1 + 2.7 * (p - 1) ** 3 + 1.7 * (p - 1) ** 2, hold: () => 0,
}
export function sampleKeys(keys: Key[], t: number): number {
  if (t <= keys[0].t) return keys[0].v
  for (let i = 1; i < keys.length; i++) if (t < keys[i].t) {
    const a = keys[i - 1], b = keys[i]
    return a.v + (b.v - a.v) * EASES[a.ease ?? 'inout']((t - a.t) / (b.t - a.t || 1))
  }
  return keys[keys.length - 1].v
}
export const valueAt = (c: Clip, prop: KeyProp, t: number) => (c.keys[prop]?.length ? sampleKeys(c.keys[prop]!, t) : c[prop])
/** Writes a property the way a person expects: into a key when the property is animated, otherwise directly. */
export function setAnimated(c: Clip, prop: KeyProp, v: number, t: number) {
  if (c.keys[prop]?.length) setKey(c, prop, t, v)
  else c[prop] = v
}
export function setKey(c: Clip, prop: KeyProp, t: number, v: number, ease?: Ease) {
  const list = (c.keys[prop] ??= []), hit = list.find(k => Math.abs(k.t - t) < 0.02)
  if (hit) { hit.v = v; if (ease) hit.ease = ease } else list.push({ t: Math.max(0, t), v, ease: ease ?? 'inout' })
  list.sort((a, b) => a.t - b.t)
}

/* ---------- validation: everything from files, storage and agents goes through here ---------- */
const num = (v: unknown, d: number, a = -1e6, b = 1e6) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, a, b) : d)
const str = (v: unknown, d: string, max = 4000) => (typeof v === 'string' ? v.slice(0, max) : d)
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d)
const one = <T extends string>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d)
const N = '\\d*\\.?\\d+', COLOR = new RegExp(`^(|#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|rgba?\\(\\s*(${N}\\s*,\\s*${N}\\s*,\\s*${N}\\s*(,\\s*${N}%?\\s*)?|${N}\\s+${N}\\s+${N}\\s*(/\\s*${N}%?\\s*)?)\\))$`, 'i')
/** Only colours that a canvas takes: a wrong one in a gradient would stop the whole drawing. Empty means none. */
export const isColor = (v: unknown): v is string => typeof v === 'string' && v.length < 80 && COLOR.test(v)
const color = (v: unknown, d: string) => (isColor(v) ? v : d)
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const EASE_NAMES = Object.keys(EASES) as Ease[]

/** Merges an untrusted patch over a clip. Unknown fields are dropped and bad values keep the old one. */
export function patchClip(c: Clip, raw: unknown): Clip {
  const p = obj(raw), f = obj(p.filters), tx = obj(p.text), sh = obj(p.shape)
  const anim = (v: unknown, d: Clip['animIn']) => { const a = typeof v === 'string' ? { type: v } : obj(v); return { type: one(a.type, ANIMS, d.type), dur: num(a.dur, d.dur, 0, 10) } }
  const tr = typeof p.transition === 'string' ? { type: p.transition } : obj(p.transition)
  const keys: Clip['keys'] = { ...c.keys }
  for (const [k, list] of Object.entries(obj(p.keys))) {
    if (!['x', 'y', 'scale', 'rotation', 'opacity'].includes(k)) continue
    const clean = (Array.isArray(list) ? list : []).map(obj).filter(q => typeof q.t === 'number' && typeof q.v === 'number')
      .map(q => ({ t: num(q.t, 0), v: num(q.v, 0), ease: one(q.ease, EASE_NAMES, 'inout') })).sort((a, b) => a.t - b.t)
    if (clean.length) keys[k as KeyProp] = clean; else delete keys[k as KeyProp]
  }
  const n: Clip = {
    id: c.id, type: c.type, name: str(p.name, c.name, 200), start: num(p.start, c.start, 0), duration: num(p.duration, c.duration, MIN_DUR),
    asset: typeof p.asset === 'string' && /^(kit|user):[\w-]+$/.test(p.asset) ? p.asset : c.asset,
    in: num(p.in, c.in, 0), speed: num(p.speed, c.speed, 0.1, 8), loop: bool(p.loop, c.loop),
    x: num(p.x, c.x), y: num(p.y, c.y), w: num(p.w, c.w, 1, 20000), h: num(p.h, c.h, 1, 20000), scale: num(p.scale, c.scale, 0.01, 50),
    rotation: num(p.rotation, c.rotation), opacity: num(p.opacity, c.opacity, 0, 1), fit: one(p.fit, ['cover', 'contain', 'fill'], c.fit),
    panX: num(p.panX, c.panX, 0, 1), panY: num(p.panY, c.panY, 0, 1), flipH: bool(p.flipH, c.flipH), radius: num(p.radius, c.radius, 0, 10000),
    blend: one(p.blend, BLENDS, c.blend),
    filters: { brightness: num(f.brightness, c.filters.brightness, 0, 4), contrast: num(f.contrast, c.filters.contrast, 0, 4), saturation: num(f.saturation, c.filters.saturation, 0, 4), hue: num(f.hue, c.filters.hue, -360, 360), blur: num(f.blur, c.filters.blur, 0, 200) },
    border: color(p.border, c.border), borderWidth: num(p.borderWidth, c.borderWidth, 0, 500), glow: color(p.glow, c.glow), glowSize: num(p.glowSize, c.glowSize, 0, 500),
    animIn: anim(p.animIn, c.animIn), animOut: anim(p.animOut, c.animOut),
    transition: { type: one(tr.type, TRANSITIONS, c.transition.type), dur: num(tr.dur, c.transition.dur, 0, 10) },
    keys, volume: num(p.volume, c.volume, 0, 1), fadeIn: num(p.fadeIn, c.fadeIn, 0, 60), fadeOut: num(p.fadeOut, c.fadeOut, 0, 60),
  }
  const group = typeof p.group === 'string' ? p.group.slice(0, 60) : c.group
  if (group) n.group = group
  if (bool(p.voice, !!c.voice)) n.voice = true
  const slot = typeof p.slot === 'string' ? p.slot.slice(0, 80) : c.slot
  if (slot && (c.type === 'video' || c.type === 'image')) n.slot = slot
  if (c.type === 'video' && bool(p.freeze, !!c.freeze)) n.freeze = true
  if (c.type === 'video' || c.type === 'image') { // null or false takes them off
    if (p.chroma === undefined ? c.chroma : p.chroma) {
      const q: Record<string, unknown> = typeof p.chroma === 'string' ? { color: p.chroma } : obj(p.chroma), d = c.chroma ?? defaultChroma()
      n.chroma = { color: typeof q.color === 'string' && /^#[0-9a-f]{6}$/i.test(q.color) ? q.color : d.color, tolerance: num(q.tolerance, d.tolerance, 0, 1), softness: num(q.softness, d.softness, 0, 1), spill: num(q.spill, d.spill, 0, 1) }
    }
    if (p.mask === undefined ? c.mask : p.mask) {
      const q: Record<string, unknown> = typeof p.mask === 'string' ? { kind: p.mask } : obj(p.mask), d = c.mask ?? defaultMask()
      n.mask = { kind: one(q.kind, MASKS, d.kind), x: num(q.x, d.x, 0, 1), y: num(q.y, d.y, 0, 1), w: num(q.w, d.w, 0.05, 2), h: num(q.h, d.h, 0.05, 2), radius: num(q.radius, d.radius, 0, 1), feather: num(q.feather, d.feather, 0, 500) }
    }
  }
  const t = obj(p.tpl), tpl = typeof t.id === 'string' && Number.isInteger(t.i) ? { id: t.id.slice(0, 40), i: t.i as number, v: Object.fromEntries(Object.entries(obj(t.v)).filter(e => typeof e[1] === 'string').slice(0, 60).map(([k, v]) => [k.slice(0, 40), (v as string).slice(0, 400)])) } : c.tpl
  if (tpl) n.tpl = tpl
  const board = p.board === undefined ? c.board : readBoard(p.board)
  if (board) n.board = board
  if (c.type === 'text') {
    const d = c.text ?? defaultText(), said = p.said === undefined ? c.said : p.said ? readSaid(p.said, c.said) : undefined
    if (said) n.said = said
    n.text = {
      text: str(typeof p.text === 'string' ? p.text : tx.text, d.text), font: one(tx.font, FONTS, d.font), size: num(tx.size, d.size, 4, 2000), weight: num(tx.weight, d.weight, 100, 900),
      italic: bool(tx.italic, d.italic), upper: bool(tx.upper, d.upper), color: color(tx.color, d.color), color2: color(tx.color2, d.color2), align: one(tx.align, ['left', 'center', 'right'], d.align),
      spacing: num(tx.spacing, d.spacing, -50, 200), lineHeight: num(tx.lineHeight, d.lineHeight, 0.5, 3), stroke: color(tx.stroke, d.stroke), strokeWidth: num(tx.strokeWidth, d.strokeWidth, 0, 200),
      glow: color(tx.glow, d.glow), glowSize: num(tx.glowSize, d.glowSize, 0, 300), bg: color(tx.bg, d.bg), bgShape: one(tx.bgShape, ['none', 'box', 'slant', 'notch'], d.bgShape), bgPad: num(tx.bgPad, d.bgPad, 0, 500), perLine: bool(tx.perLine, d.perLine),
    }
    const after = num(tx.after, d.after ?? 0, 0, 1e6); if (after) n.text.after = after
  }
  if (c.type === 'shape') {
    const d = c.shape ?? defaultShape()
    n.shape = { kind: one(sh.kind, SHAPES, d.kind), fill: color(sh.fill, d.fill), fill2: color(sh.fill2, d.fill2), stroke: color(sh.stroke, d.stroke), strokeWidth: num(sh.strokeWidth, d.strokeWidth, 0, 500) }
    if (n.shape.kind === 'route') { n.shape.route = readRoute(sh.route, d.route); n.shape.strokeWidth ||= LINE }
  }
  return n
}
/** Rebuilds a project from untrusted JSON. Throws when it is not a project at all. */
export function readProject(raw: unknown): Project {
  const p = obj(raw)
  if (!Array.isArray(p.tracks)) throw new Error('Not a Starvault project')
  if (typeof p.format === 'number' && p.format > FORMAT) throw new Error(tr('This was made with a newer version of the editor. Reload the page to update it.', 'Isto foi feito em uma versão mais nova do editor. Recarregue a página para atualizar.'))
  const base = newProject({ kind: p.kind === 'image' ? 'image' : 'video' })
  const out: Project = {
    ...base, id: typeof p.id === 'string' && /^[\w-]{1,40}$/.test(p.id) ? p.id : base.id, name: str(p.name, 'Untitled', 120), width: Math.round(num(p.width, 1920, 16, 7680)), height: Math.round(num(p.height, 1080, 16, 7680)),
    fps: num(p.fps, 30, 1, 120), background: color(p.background, base.background), created: num(p.created, base.created, 0, 1e15), updated: num(p.updated, base.updated, 0, 1e15), tracks: [],
  }
  const post = Object.entries(obj(p.post)).filter(([k, v]) => (k === 'lang' ? v === 'en' || v === 'pt' : ['title', 'description', 'chapters', 'tags'].includes(k) && typeof v === 'string')).map(([k, v]) => [k, (v as string).slice(0, 10000)])
  if (post.length) out.post = Object.fromEntries(post)
  const seen = new Set<string>()
  const id = (v: unknown, pre: string) => { const s = typeof v === 'string' && /^[\w-]{1,40}$/.test(v) && !seen.has(v) ? v : uid(pre); seen.add(s); return s }
  for (const rt of p.tracks.map(obj)) {
    const kind = rt.kind === 'audio' ? 'audio' as const : 'visual' as const
    const t: Track = { id: id(rt.id, 't'), name: str(rt.name, kind === 'audio' ? 'A' : 'V', 40), kind, muted: bool(rt.muted, false), hidden: bool(rt.hidden, false), locked: bool(rt.locked, false), clips: [] }
    for (const rc of (Array.isArray(rt.clips) ? rt.clips : []).map(obj)) {
      const type = one(rc.type, ['video', 'image', 'audio', 'text', 'shape'] as const, 'shape')
      if (trackKindFor(type) !== kind) continue
      t.clips.push({ ...patchClip(newClip(type, out), rc), id: id(rc.id, 'c') })
    }
    sortClips(t)
    out.tracks.push(t)
  }
  if (!out.tracks.length) out.tracks = base.tracks
  const marks = (Array.isArray(p.marks) ? p.marks : []).map(obj).filter(m => typeof m.t === 'number' && Number.isFinite(m.t)).slice(0, 500)
  if (marks.length && out.kind === 'video') out.marks = marks.map(m => ({ id: id(m.id, 'k'), t: num(m.t, 0, 0) })).sort((a, b) => a.t - b.t)
  if (typeof p.duck === 'number') out.duck = num(p.duck, 0.7, 0, 1)
  const tempo = Object.entries(obj(p.tempo)).map(([k, v]) => [k, obj(v)] as const).filter(([k, v]) => /^(kit|user):[\w-]+$/.test(k) && typeof v.bpm === 'number' && Number.isFinite(v.bpm)).slice(0, 500)
  if (tempo.length) out.tempo = Object.fromEntries(tempo.map(([k, v]) => [k, { bpm: v.bpm ? num(v.bpm, 120, 20, 400) : 0, at: num(v.at, 0, 0, 1e5), ...(v.follow === true && { follow: true }) }]))
  return out
}

export function parseSrt(src: string): { start: number; end: number; text: string }[] {
  const time = (s: string) => { const m = /(?:(\d+):)?(\d+):(\d+)[.,](\d{1,3})/.exec(s); return m ? +(m[1] ?? 0) * 3600 + +m[2] * 60 + +m[3] + +m[4].padEnd(3, '0') / 1000 : NaN }
  return src.replace(/\r/g, '').split(/\n{2,}/).flatMap(block => {
    const lines = block.split('\n').filter(Boolean), i = lines.findIndex(l => l.includes('-->'))
    if (i < 0) return []
    const [a, b] = lines[i].split('-->').map(time), text = lines.slice(i + 1).join('\n').replace(/<[^<>]+>/g, '').trim()
    return text && b > a ? [{ start: a, end: b, text }] : []
  })
}
/** The most captions a file can bring. */
export const MAX_CAPTIONS = 5000
/** In order, each one after the one before, so they can share a layer. */
export function inLine<T extends { start: number; end: number }>(list: T[]): T[] {
  if (list.length > MAX_CAPTIONS) throw new Error(tr(`There are too many captions here. The limit is ${MAX_CAPTIONS}.`, `Há legendas demais aqui. O limite é ${MAX_CAPTIONS}.`))
  let end = 0
  return [...list].sort((a, b) => a.start - b.start).map(l => { const start = Math.max(l.start, end); end = Math.max(l.end, start + MIN_DUR); return { ...l, start, end } })
}
export const fmtTime = (s: number, fps = 30) => {
  const f = Math.round(Math.max(0, s) * fps), n = Math.floor(f / fps), p = (v: number) => String(v).padStart(2, '0')
  return `${p(Math.floor(n / 60))}:${p(n % 60)}:${p(Math.round(f - n * fps))}`
}
