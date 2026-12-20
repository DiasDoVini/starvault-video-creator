// Where things are on the canvas, and how several of them are lined up, spread out and grouped. No state in here.
import { clipBox } from '../engine/render'
import { clamp, findClip, uid, valueAt } from '../model/ops'
import type { Clip, Project } from '../model/types'

export interface Box { x: number; y: number; w: number; h: number; r: number; s: number }
export interface Area { l: number; t: number; r: number; b: number }
export const boxOf = (c: Clip, lt: number): Box => { const b = clipBox(c), s = valueAt(c, 'scale', lt); return { x: valueAt(c, 'x', lt), y: valueAt(c, 'y', lt), w: b.w * s, h: b.h * s, r: valueAt(c, 'rotation', lt), s } }
export const turn = (x: number, y: number, deg: number) => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [x * c - y * s, x * s + y * c] }
const corners = (b: Box) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => { const [x, y] = turn((sx * b.w) / 2, (sy * b.h) / 2, b.r); return [b.x + x, b.y + y] })
export function around(boxes: Box[]): Area {
  const all = boxes.flatMap(corners), xs = all.map(c => c[0]), ys = all.map(c => c[1])
  return { l: Math.min(...xs), r: Math.max(...xs), t: Math.min(...ys), b: Math.max(...ys) }
}
/** Moves a clip together with its keyframes. */
export function shift(c: Clip, dx: number, dy: number) { c.x += dx; c.y += dy; c.keys.x?.forEach(k => (k.v += dx)); c.keys.y?.forEach(k => (k.v += dy)) }

/** Does a selection rectangle pick this item? It has to touch it, but a backdrop only counts when all of it on the canvas is inside,
 * and something that lies around the whole rectangle is behind what the person is circling. */
export function caught(b: Box, m: Area, W: number, H: number) {
  const a = around([b])
  if (a.l <= 1 && a.t <= 1 && a.r >= W - 1 && a.b >= H - 1) return m.l <= 1 && m.t <= 1 && m.r >= W - 1 && m.b >= H - 1
  if (a.r < m.l || a.l > m.r || a.b < m.t || a.t > m.b) return false
  // the same test along the sides of the item, for turned ones
  const own = [[m.l, m.t], [m.r, m.t], [m.r, m.b], [m.l, m.b]].map(([x, y]) => turn(x - b.x, y - b.y, -b.r)), xs = own.map(q => q[0]), ys = own.map(q => q[1]), l = Math.min(...xs), r = Math.max(...xs), t = Math.min(...ys), d = Math.max(...ys)
  if (r < -b.w / 2 || l > b.w / 2 || d < -b.h / 2 || t > b.h / 2) return false
  return !(l > -b.w / 2 && r < b.w / 2 && t > -b.h / 2 && d < b.h / 2)
}

/** The clip with the ones that always go with it. The pieces of a scene can be picked one by one, a group made by hand cannot. */
export function mates(p: Project, id: string) {
  const c = findClip(p, id)?.clip
  return c?.group && !c.tpl ? p.tracks.flatMap(t => t.clips).filter(x => x.group === c.group && !x.tpl).map(x => x.id) : [id]
}

export type Side = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom'
interface Unit { ids: string[]; a: Area }
const chosen = (p: Project, ids: string[]) => ids.map(id => findClip(p, id)).filter(f => !!f && !f.track.locked && f.clip.type !== 'audio').map(f => f!.clip)
/** True when the selection is one group, all of it and nothing else. */
export function wholeGroup(p: Project, ids: string[]) { const g = findClip(p, ids[0] ?? '')?.clip.group; return !!g && ids.length > 1 && ids.every(id => findClip(p, id)?.clip.group === g) && p.tracks.flatMap(t => t.clips).filter(c => c.group === g).length === ids.length }
/** What is moved as one thing: a group that is picked whole next to something else, or every item on its own. */
export function units(p: Project, ids: string[], t: number, together = false): Unit[] {
  const list = chosen(p, ids), all = p.tracks.flatMap(k => k.clips), by = new Map<string, Clip[]>(), one = wholeGroup(p, ids) && !together
  for (const c of list) { const g = c.group, key = g && !one && all.every(x => x.group !== g || ids.includes(x.id)) ? `g:${g}` : c.id; by.set(key, [...(by.get(key) ?? []), c]) }
  return [...by.values()].map(cs => ({ ids: cs.map(c => c.id), a: around(cs.map(c => boxOf(c, clamp(t - c.start, 0, c.duration)))) }))
}
const move = (p: Project, u: Unit, dx: number, dy: number) => { if (dx || dy) for (const id of u.ids) shift(findClip(p, id)!.clip, dx, dy) }
/** Lines things up with each other, or with the edges and the centre of the canvas. */
export function align(p: Project, ids: string[], side: Side, to: 'selection' | 'canvas', t: number) {
  const list = units(p, ids, t, to === 'canvas')
  if (!list.length) return
  const f: Area = to === 'canvas' ? { l: 0, t: 0, r: p.width, b: p.height } : { l: Math.min(...list.map(u => u.a.l)), t: Math.min(...list.map(u => u.a.t)), r: Math.max(...list.map(u => u.a.r)), b: Math.max(...list.map(u => u.a.b)) }
  for (const u of list) {
    const { a } = u
    move(p, u, side === 'left' ? f.l - a.l : side === 'right' ? f.r - a.r : side === 'center' ? (f.l + f.r - a.l - a.r) / 2 : 0, side === 'top' ? f.t - a.t : side === 'bottom' ? f.b - a.b : side === 'middle' ? (f.t + f.b - a.t - a.b) / 2 : 0)
  }
}
/** Leaves the same space between things. The first and the last stay where they are. */
export function distribute(p: Project, ids: string[], axis: 'x' | 'y', t: number) {
  const [from, to] = axis === 'x' ? (['l', 'r'] as const) : (['t', 'b'] as const), list = units(p, ids, t).sort((u, v) => u.a[from] + u.a[to] - v.a[from] - v.a[to])
  if (list.length < 3) return
  const gap = (list.at(-1)!.a[to] - list[0].a[from] - list.reduce((n, u) => n + u.a[to] - u.a[from], 0)) / (list.length - 1)
  let at = list[0].a[from]
  list.forEach((u, i) => { const d = i && i < list.length - 1 ? at - u.a[from] : 0; move(p, u, axis === 'x' ? d : 0, axis === 'y' ? d : 0); at += u.a[to] - u.a[from] + gap })
}

/** Scene pieces that join another group become ordinary items, because the choices of a scene only work on the scene itself. */
export function group(p: Project, ids: string[]) { if (ids.length < 2 || wholeGroup(p, ids)) return; const g = uid('g'); for (const id of ids) { const c = findClip(p, id)?.clip; if (c) { c.group = g; delete c.tpl } } }
export function ungroup(p: Project, ids: string[]) { const gone = new Set(ids.map(id => findClip(p, id)?.clip.group)); for (const c of p.tracks.flatMap(t => t.clips)) if (c.group && gone.has(c.group)) delete c.group }
