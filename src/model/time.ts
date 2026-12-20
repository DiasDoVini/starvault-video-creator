// Freeze frame, slow motion and zoom on a play.
//
// Slow motion is made of several short clips, each one with a constant speed, and not of a speed curve inside one clip. With a
// constant speed the source time is still `in + t * speed` everywhere, so the preview, the export, the sound, trimming, splitting,
// the highlight cut, copies and old versions of the editor need nothing new and cannot disagree. A curve would have to be
// integrated in each of those places. The price is a few more clips on the timeline, and the steps are too small to see.
import { EASES, MIN_DUR, clamp, clipEnd, findClip, pace, sampleKeys, structuredCloneSafe, uid, valueAt } from './ops'
import type { Anim, Clip, Key, KeyProp, Project, Track } from './types'

const EPS = 1e-4, STEP = 1 / 20
const none = (a: Anim): Anim => ({ ...a, type: 'none' })
const list = (c: Clip) => Object.entries(c.keys) as [KeyProp, Key[]][]

/** The same movement with a key exactly at t. The eased stretch around it becomes short straight ones, so cutting there changes nothing. */
export function keyAt(keys: Key[], t: number): Key[] {
  const i = keys.findIndex(k => k.t > t - EPS)
  if (i <= 0 || keys[i].t < t + EPS) return keys // nothing moves before the first key or after the last one
  const a = keys[i - 1], b = keys[i], ease = a.ease ?? 'inout'
  if (a.v === b.v || ease === 'hold' || ease === 'linear') return [...keys.slice(0, i), { t, v: sampleKeys(keys, t), ease }, ...keys.slice(i)]
  const n = Math.ceil((b.t - a.t) / STEP), at = [...Array.from({ length: n - 1 }, (_, j) => a.t + ((b.t - a.t) * (j + 1)) / n).filter(q => Math.abs(q - t) > 0.004), t].sort((x, y) => x - y)
  return [...keys.slice(0, i - 1), { ...a, ease: 'linear' }, ...at.map((q): Key => ({ t: q, v: sampleKeys(keys, q), ease: 'linear' })), ...keys.slice(i)]
}
const cutKeys = (c: Clip, a: number, b: number): Clip['keys'] => Object.fromEntries(list(c).filter(e => e[1].length).map(([prop, keys]) => {
  const inside = keyAt(keyAt(keys, a), b).filter(k => k.t > a - EPS && k.t < b + EPS).map(k => ({ ...k, t: Math.max(0, k.t - a) }))
  return [prop, inside.length ? inside : [{ t: 0, v: sampleKeys(keys, a) }]]
}))
/** The part of a clip between two of its own times. The part with the beginning keeps the id. */
function piece(c: Clip, a: number, b: number): Clip {
  const n: Clip = { ...structuredCloneSafe(c), start: c.start + a, duration: b - a, in: c.in + a * pace(c), keys: cutKeys(c, a, b) }
  if (a > EPS) { n.id = uid('c'); n.fadeIn = 0; n.animIn = none(n.animIn); n.transition = { ...n.transition, type: 'none' } }
  if (c.duration - b > EPS) { n.fadeOut = 0; n.animOut = none(n.animOut) }
  return n
}
/** `to` says where each moment of the timeline goes. What already plays stays where it is, and the pieces of a scene move together. */
function makeRoom(p: Project, own: Track, from: number, to: (t: number) => number, others: boolean) {
  const first = new Map<string, number>()
  // a caption goes with the voice it shows: a narration that keeps playing, or the sound of the clip that changes
  const moved = (t: number) => (t < from - EPS ? t : to(t)), voices = p.tracks.filter(t => t !== own && !t.muted).flatMap(t => t.clips.filter(c => c.voice).map(c => ({ a: c.start, b: clipEnd(c), by: !t.locked && c.start >= from - EPS ? to(c.start) - c.start : 0 })))
  const spoken = new Map<Clip, (t: number) => number>()
  for (const c of p.tracks.flatMap(t => t.clips)) if (c.said) {
    const v = voices.find(v => v.a < c.start + c.duration / 2 && v.b > c.start + c.duration / 2)
    spoken.set(c, v ? t => t + v.by : moved)
  }
  for (const c of p.tracks.flatMap(t => t.clips)) if (c.group) first.set(c.group, Math.min(first.get(c.group) ?? Infinity, c.start))
  for (const t of p.tracks) {
    if (t !== own && (!others || t.locked)) continue
    let end = 0
    for (const c of t.clips) {
      const follow = t !== own && spoken.get(c)
      if (follow) {
        const at = Math.max(follow(c.start), end), stop = follow(clipEnd(c))
        for (const w of c.said!.list) { const a = follow(c.start + w.t), b = follow(c.start + w.t + w.d); w.t = a - at; w.d = b - a }
        c.start = at; c.duration = Math.max(MIN_DUR, stop - at); end = clipEnd(c)
        continue
      }
      const lead = t !== own && c.group ? first.get(c.group)! : c.start
      if (lead >= from - EPS) c.start += to(lead) - lead
      c.start = Math.max(c.start, end); end = clipEnd(c)
    }
  }
  if (others) for (const m of p.marks ?? []) if (m.t > from + EPS) m.t = to(m.t)
}
const media = (p: Project, id: string, at: number) => {
  const f = findClip(p, id)
  if (!f) return null
  const lt = at - f.clip.start
  return p.kind === 'image' || f.clip.type === 'audio' || lt < -EPS || lt > f.clip.duration + EPS ? null : { ...f, lt: clamp(lt, 0, f.clip.duration) }
}

export interface FreezeOptions { seconds: number; /** Also move what comes later on the other layers. */ others?: boolean; srcDur?: number; name?: string }
/** Stops the picture at a timeline moment for a while, then goes on from the same frame. The sound of the clip waits too. Returns the id of the still. */
export function freezeFrame(p: Project, id: string, at: number, o: FreezeOptions): string | null {
  const f = media(p, id, at)
  if (!f || f.clip.type !== 'video' || f.clip.freeze) return null
  const { clip: c, track, lt } = f, secs = clamp(o.seconds, MIN_DUR, 600), cut = lt <= MIN_DUR ? 0 : lt >= c.duration - MIN_DUR ? c.duration : lt, where = c.start + cut
  const src = c.in + Math.min(lt, c.duration - 0.001) * c.speed, still: Clip = {
    ...structuredCloneSafe(c), id: uid('c'), name: o.name ?? `${c.name} (still)`, start: where, duration: secs, in: o.srcDur ? (c.loop ? src % o.srcDur : Math.min(src, Math.max(0, o.srcDur - 0.04))) : src, speed: 1, loop: false, freeze: true, keys: {},
    animIn: none(c.animIn), animOut: none(c.animOut), transition: { ...c.transition, type: 'none' }, fadeIn: 0, fadeOut: 0,
  }
  for (const k of Object.keys(c.keys) as KeyProp[]) still[k] = valueAt(c, k, lt)
  delete still.tpl; delete still.voice
  makeRoom(p, track, where, t => t + secs, o.others !== false)
  const i = track.clips.findIndex(x => x.id === id), now = track.clips[i]
  if (!cut) { still.animIn = now.animIn; still.transition = now.transition; now.animIn = none(now.animIn); now.transition = { ...now.transition, type: 'none' }; track.clips.splice(i, 0, still) }
  else if (cut === c.duration) { still.animOut = now.animOut; now.animOut = none(now.animOut); track.clips.splice(i + 1, 0, still) }
  else { const right = piece(now, cut, now.duration); right.start += secs; track.clips.splice(i, 1, piece(now, 0, cut), still, right) }
  return still.id
}

export interface SlowOptions { /** Part of the clip's own speed, such as 0.3. */ speed: number; /** Seconds at that speed. */ seconds: number; /** Seconds to slow down, and the same to speed up again. */ ease?: number; others?: boolean }
/** Slows the clip down around a timeline moment and back up after it. Returns the id of the slowest part. */
export function slowMotion(p: Project, id: string, at: number, o: SlowOptions): string | null {
  const f = media(p, id, at)
  if (!f || f.clip.type !== 'video' || f.clip.freeze) return null
  const { clip: c, track, lt } = f, r = Math.max(0.1, c.speed * o.speed) / c.speed
  if (!(r < 0.99)) return null
  // the parts, as seconds of the clip before the change and how slow each one gets
  let parts: { was: number; r: number }[] = []
  for (let n = 4; n >= 0; n--) {
    const ramp = Array.from({ length: n }, (_, i) => r ** ((i + 1) / (n + 1))), step = n ? clamp(o.ease ?? 0.4, 0.05, 5) / n : 0, length = clamp(o.seconds, 0.1, 60)
    const total = 2 * ramp.reduce((s, q) => s + q * step, 0) + r * length, k = Math.min(1, c.duration / total)
    parts = [...ramp.map(q => ({ was: q * step * k, r: q })), { was: r * length * k, r }, ...[...ramp].reverse().map(q => ({ was: q * step * k, r: q }))]
    if (parts.every(q => q.was / q.r >= MIN_DUR)) break
    if (!n) return null
  }
  const total = parts.reduce((s, q) => s + q.was, 0); let a = clamp(lt - total / 2, 0, Math.max(0, c.duration - total)), b = c.duration - a - total
  // leftovers too short to be a clip go to the slow part
  if (a < MIN_DUR) { parts[parts.length >> 1].was += a; a = 0 }
  if (b < MIN_DUR) { parts[parts.length >> 1].was += b; b = 0 }
  const all = [{ was: a, r: 1 }, ...parts, { was: b, r: 1 }].filter(q => q.was > 0), steps: { old: number; now: number; was: number; r: number }[] = []
  let old = 0, now = 0
  for (const q of all) { steps.push({ old, now, ...q }); old += q.was; now += q.was / q.r }
  const longer = now - old, end = clipEnd(c), to = (t: number) => { const x = t - c.start, s = steps.findLast(s => s.old <= x + EPS)!; return x < 0 ? t : t >= end ? t + longer : c.start + s.now + (x - s.old) / s.r }
  const made = steps.map((s, i) => {
    const n = piece(c, s.old, i === steps.length - 1 ? c.duration : s.old + s.was)
    n.start = c.start + s.now; n.duration /= s.r; n.speed = c.speed * s.r; n.fadeIn /= s.r; n.fadeOut /= s.r
    for (const [, keys] of list(n)) for (const k of keys) k.t /= s.r
    return n
  })
  makeRoom(p, track, c.start + EPS * 3, to, o.others !== false)
  track.clips.splice(track.clips.findIndex(x => x.id === id), 1, ...made)
  return made.reduce((m, n) => (n.speed < m.speed - 1e-9 ? n : m)).id
}

/** True when b goes on exactly where a stops: two parts of the same footage, with nothing between them. */
export const follows = (a: Clip | undefined, b: Clip) => !!a && a.type === b.type && a.asset === b.asset && !a.loop && !b.loop && b.transition.type === 'none' && Math.abs(clipEnd(a) - b.start) < 0.005 && Math.abs(a.in + a.duration * pace(a) - b.in) < 0.02

export interface ZoomOptions { /** 2 doubles the size. */ strength: number; /** Seconds it stays close. */ seconds: number; ease?: number }
/** Zooms to a point of the canvas and back, with ordinary keyframes. It is all the way in at the given moment.
 * Footage that was cut into parts, such as a slow motion, zooms as one. Returns how many clips got keyframes. */
export function zoomOn(p: Project, id: string, at: number, point: { x: number; y: number }, o: ZoomOptions): number {
  const f = media(p, id, at)
  if (!f) return 0
  const { clip: c, track, index, lt } = f, all = track.clips, F = clamp(o.strength, 1.05, 10), ease = clamp(o.ease ?? 0.35, 0.05, 5)
  let i = index, j = index
  while (i > 0 && follows(all[i - 1], all[i])) i--
  while (j < all.length - 1 && follows(all[j], all[j + 1])) j++
  const start = all[i].start, end = clipEnd(all[j])
  let t1 = clamp(at, start, end), t0 = t1 - ease, t2 = t1 + Math.max(0, o.seconds), t3 = t2 + ease * 1.3
  if (t0 < start) { t0 = start; t1 = Math.max(t1, Math.min(start + ease, end)); t2 = Math.max(t2, t1); t3 = t2 + ease * 1.3 }
  if (t3 > end) { t3 = end; t2 = Math.max(t1, end - ease * 1.3) }
  const back = t3 - t2 > 0.1, amount = (t: number) => (t <= t0 ? 0 : t < t1 ? EASES.inout((t - t0) / (t1 - t0)) : t <= t2 || !back ? 1 : t < t3 ? 1 - EASES.inout((t - t2) / (t3 - t2)) : 0)
  // the point goes to the middle of the canvas, as far as a picture that covered the canvas still covers it
  const go = (axis: 'x' | 'y', size: number, full: number) => {
    const v = valueAt(c, axis, lt), s = valueAt(c, 'scale', lt), half = (size * s) / 2, still = point[axis] + (v - point[axis]) * F
    if (valueAt(c, 'rotation', lt) || v - half > 1 || v + half < full - 1) return still - v
    return clamp(full / 2 + (v - point[axis]) * F, full - half * F, half * F) - v
  }
  const dx = go('x', c.w, p.width), dy = go('y', c.h, p.height); let n = 0
  for (const q of all.slice(i, j + 1)) {
    const a = t0 - q.start, b = (back ? t3 : end) - q.start
    if (b <= EPS || a >= q.duration - EPS) continue
    n++
    for (const prop of ['scale', 'x', 'y'] as const) {
      const was = q.keys[prop] ?? [], base = (t: number) => (was.length ? sampleKeys(was, t) : q[prop]), want = (t: number) => { const e = amount(q.start + t), v = base(t); return prop === 'scale' ? v * (1 + (F - 1) * e) : v + (prop === 'x' ? dx : dy) * e }
      const from = Math.max(0, a), till = Math.min(q.duration, b), out: Key[] = [], put = (t: number, ease: Key['ease']) => { if (!out.length || t > out.at(-1)!.t + EPS) out.push({ t, v: want(t), ease }); else out.at(-1)!.ease = ease }
      const moving = was.some(k => k.t > from + EPS && k.t < till - EPS) || Math.abs(base(from) - base(till)) > 1e-6
      for (const [s, e, flat] of [[t0, t1, false], [t1, t2, true], ...(back ? [[t2, t3, false]] : [])] as [number, number, boolean][]) {
        const s1 = Math.max(0, s - q.start), e1 = Math.min(q.duration, e - q.start)
        if (e1 - s1 <= EPS) continue
        const whole = s >= q.start - EPS && e <= clipEnd(q) + EPS
        if (moving || (!flat && !whole)) { const m = Math.ceil((e1 - s1) / STEP); for (let x = 0; x < m; x++) put(s1 + ((e1 - s1) * x) / m, 'linear') } else put(s1, flat ? 'linear' : 'inout')
        put(e1, 'linear')
      }
      if (!out.length) continue
      const cut = was.length ? keyAt(keyAt(was, from), till) : []
      q.keys[prop] = [...cut.filter(k => k.t < from - EPS), ...out, ...cut.filter(k => k.t > till + EPS)]
      const after = cut.find(k => Math.abs(k.t - till) < EPS); if (after && out.length) q.keys[prop]!.find(k => Math.abs(k.t - till) < EPS)!.ease = after.ease
    }
  }
  return n
}
