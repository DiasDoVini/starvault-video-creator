// Turns a tactical board into normal clips, and keeps those clips up to date while the board changes.
// The clips are the truth: what a person moved, rewrote or deleted on the timeline is read back before the next change.
import { BOARD, readBoard, settle } from './board'
import { addTrack, defaultShape, defaultText, insertClip, isFree, newClip, structuredCloneSafe, uid } from './ops'
import { CHAOS, GOLD, INK, ORDER, VIOLET } from './palette'
import { along, fitRoute, length, onCanvas, pace, smooth, type Pt } from './route'
import { fitSize } from './templates'
import type { Board, BoardLine, Clip, Key, Project, ShapeStyle, Side, TextStyle, Track } from './types'

export const MAP = 'kit:map-top'
/** Which heroes have a portrait in the kit. The library says so once it has loaded; until then every hero does. */
let pictured: (hero: string) => boolean = () => true
export const knowPortraits = (f: (hero: string) => boolean) => { pictured = f }
/** What a hero without a portrait shows: its name when short, or its initials. */
export const tag = (hero: string) => { const s = hero.replace(/[-_]+/g, ' ').trim().toUpperCase(); return s.length <= 6 ? s : s.split(/\s+/).map(w => w[0]).join('').slice(0, 3) || s.slice(0, 2) }
export const COLORS: Record<Side, string> = { chaos: CHAOS, order: ORDER, neutral: GOLD }
/** Seconds the finished play stays on screen. */
const TAIL = 1
const FADED = 0.35
/** A step moves first, and then there is time to see where everyone ended up. */
export const walk = (dur: number) => Math.max(0.3, dur * 0.7)
export const stepStart = (b: Board, i: number) => b.steps.slice(0, i).reduce((n, s) => n + s.dur, 0)
export const boardLength = (b: Board) => stepStart(b, b.steps.length) + TAIL
/** A moment that shows a step when all of it has happened. */
export const stepShown = (b: Board, i: number) => stepStart(b, i) + walk(b.steps[i].dur) + (b.steps[i].dur - walk(b.steps[i].dur)) * 0.6

/** The map on the canvas: its middle, its size before scale, and its scale. */
export interface Rect { x: number; y: number; w: number; h: number; s: number }
type Frame = Pick<Project, 'width' | 'height' | 'kind'>
/** Where a new board goes: beside the words of the steps in a wide frame, above them in the others. */
export function frameFor({ width: W, height: H }: Frame, ratio = 1): Rect {
  const fit = (bw: number, bh: number) => { const w = Math.min(bw, bh * ratio); return { w, h: w / ratio } }
  const side = fit(W * 0.6, H * 0.94), pile = fit(W * 0.94, H * (H > W * 1.5 ? 0.62 : 0.76)), m = H * 0.03
  if (W > H * 1.25 && side.w >= pile.w * 0.95) return { ...side, x: W - m - side.w / 2, y: H / 2, s: 1 }
  // phones cover the bottom of a tall video, so the map goes near the top
  return { ...pile, x: W / 2, y: (H > W * 1.5 ? H * 0.09 : m) + pile.h / 2, s: 1 }
}
export const toCanvas = (r: Rect, [x, y]: readonly [number, number]): Pt => [r.x + (x - 0.5) * r.w * r.s, r.y + (y - 0.5) * r.h * r.s]
export const toMap = (r: Rect, [x, y]: readonly [number, number]): Pt => { const f = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 1e4) / 1e4; return [f((x - r.x) / (r.w * r.s) + 0.5), f((y - r.y) / (r.h * r.s) + 0.5)] }
const rectOf = (c: Clip): Rect => ({ x: c.x, y: c.y, w: c.w, h: c.h, s: c.scale })

/* ---------- from the board to clips ---------- */
/** Where the words of the steps go: in the free space beside the map or under it, or over its lower edge. */
function wordsArea({ width: W, height: H }: Frame, r: Rect) {
  const gap = Math.min(W, H) * 0.035, left = r.x - (r.w * r.s) / 2, bottom = r.y + (r.h * r.s) / 2, below = H - bottom
  if (left > W * 0.22) return { x: left / 2, w: (left - gap * 2) * 0.84, y: H / 2, h: Math.min(H - gap * 2, r.h * r.s), lines: 4, size: 0.12 }
  if (below > H * 0.1) { const h = Math.min(below - gap * 1.5, H * 0.24); return { x: W / 2, w: W * 0.84, y: bottom + gap * 0.75 + h / 2, h, lines: 2, size: 0.085 } }
  return { x: W / 2, w: W * 0.84, y: bottom - H * 0.09, h: H * 0.14, lines: 1, size: 0.07 }
}
const walkKeys = (b: Board, token: string, r: Rect): Clip['keys'] => {
  const x: Key[] = [], y: Key[] = [], put = (t: number, [px, py]: Pt, ease: Key['ease']) => { t = Math.round(t * 1000) / 1000; x.push({ t, v: px, ease }); y.push({ t, v: py, ease }) }
  b.steps.forEach((s, i) => {
    const l = s.lines.find(l => l.token === token), t = stepStart(b, i), long = walk(s.dur)
    if (!l) return
    const line = smooth(l.points.map(q => toCanvas(r, q)), l.curve), d = length(line), n = line.length < 3 ? 1 : 20
    for (let k = 0; k <= n; k++) put(t + (long * k) / n, along(line, d * pace(k / n)), n === 1 && !k ? 'inout' : 'linear')
  })
  return x.length ? { x, y } : {}
}
interface Piece { key: string; layer: number; clip: Clip }
/** Every clip of a board, bottom first. */
export function pieces(p: Frame, b: Board, r: Rect, start: number, asset: string, group: string): Piece[] {
  const image = p.kind === 'image', long = boardLength(b), u = Math.min(r.w, r.h), out: Piece[] = [], many = b.steps.length > 1
  const add = (type: Clip['type'], key: string, layer: number, q: Partial<Clip>, from = 0, to = long) => {
    const anim = { animIn: { type: 'fade' as const, dur: 0.3 }, animOut: { type: 'none' as const, dur: 0.3 } }
    out.push({ key, layer, clip: newClip(type, p, { scale: r.s, ...anim, ...q, group, tpl: { id: BOARD, i: out.length, v: { k: key } }, start: image ? 0 : start + from, duration: image ? 1 : to - from }) })
  }
  const drawnIn = (i: number): [Partial<Clip>, number, number] => {
    const from = stepStart(b, i), end = from + b.steps[i].dur, last = i === b.steps.length - 1
    if (image || last) return [{}, from, long]
    if (!b.keep) return [{ animOut: { type: 'fade', dur: 0.3 } }, from, end]
    return [{ keys: { opacity: [{ t: end - from, v: 1, ease: 'linear' }, { t: end - from + 0.4, v: FADED, ease: 'linear' }] } }, from, long]
  }
  const each = (layer: number, fn: (s: Board['steps'][number], i: number, put: (type: Clip['type'], key: string, q: Partial<Clip>) => void) => void) => b.steps.forEach((s, i) => { const [extra, from, to] = drawnIn(i); fn(s, i, (type, key, q) => add(type, key, layer, { ...extra, ...q }, from, to)) })
  const at = (q: readonly [number, number]) => { const [x, y] = toCanvas(r, q); return { x, y } }
  add('image', 'map', 0, { name: 'Map', asset, x: r.x, y: r.y, w: r.w, h: r.h, fit: 'cover', radius: u * 0.02, board: b })
  each(1, (s, _i, put) => { for (const z of s.zones) put('shape', `zone:${z.id}`, { name: 'Zone', ...at([z.x, z.y]), w: z.w * r.w, h: z.h * r.h, shape: { ...defaultShape(), kind: z.kind, fill: `${COLORS[z.side]}40`, stroke: COLORS[z.side], strokeWidth: u * 0.006 } }) })
  each(2, (s, i, put) => { for (const l of s.lines) put('shape', `line:${l.id}`, line(l, r, u, many ? String(i + 1) : '', walk(s.dur))) })
  for (const t of b.tokens) {
    const w = u * b.size, keys = image ? {} : walkKeys(b, t.id, r), name = t.hero.charAt(0).toUpperCase() + t.hero.slice(1), common = { name, ...at([t.x, t.y]), w, keys, animIn: { type: 'pop' as const, dur: 0.35 } }
    if (pictured(t.hero)) { add('image', `token:${t.id}`, 3, { ...common, asset: `kit:portrait-${t.hero}`, h: w, radius: w / 2, border: COLORS[t.side], borderWidth: w * 0.09, glow: INK, glowSize: w * 0.12 }); continue }
    // a hero the kit has no picture of still stands on the map, as its name in the colour of its side
    const text = tag(t.hero), style: Partial<TextStyle> = { font: 'Teko', weight: 700 }, size = fitSize(text, w * 0.5, w * 0.8, style, 1)
    add('text', `token:${t.id}`, 3, { ...common, h: size, text: { ...defaultText(), ...style, text, size, color: t.side === 'neutral' ? INK : '#ffffff', bg: COLORS[t.side], bgShape: 'box', bgPad: w * 0.12, stroke: '', strokeWidth: 0 } })
  }
  each(4, (s, _i, put) => { for (const l of s.labels) { const size = u * 0.055, w = l.text.length * size * 0.5 + size * 1.4; put('text', `label:${l.id}`, { name: l.text, ...at([l.x, l.y]), w, h: size, text: { ...defaultText(), text: l.text, size, weight: 700, italic: true, color: l.side === 'neutral' ? INK : '#ffffff', bg: COLORS[l.side], bgShape: 'slant', bgPad: size * 0.25 } }) } })
  const said = b.steps.map((s, i) => ({ s, i })).filter(q => q.s.text.trim()), area = wordsArea(p, r), row = image ? Math.min(area.h / said.length, Math.min(p.width, p.height) * 0.15) : area.h
  said.forEach(({ s, i }, k) => {
    const text = many ? `${i + 1}  ${s.text}` : s.text, lines = image && area.lines < 4 ? 1 : image ? 2 : area.lines, style: Partial<TextStyle> = { font: 'Teko', weight: 700, italic: true, upper: true, bgShape: 'slant' }
    const want = Math.min(Math.min(p.width, p.height) * area.size, (row / lines) * 0.8), size = fitSize(text, want, area.w * 0.94, { ...style, bgPad: want * 0.45 }, lines)
    add('text', `words:${s.id}`, 5, { name: s.text.slice(0, 40), scale: 1, x: area.x, y: image ? area.y + (k - (said.length - 1) / 2) * row : area.y, w: area.w, h: size, text: { ...defaultText(), ...style, text, size, color: '#ffffff', bg: VIOLET, bgPad: size * 0.45 }, animOut: { type: 'none', dur: 0.3 } }, stepStart(b, i), i === b.steps.length - 1 ? long : stepStart(b, i + 1))
  })
  return out
}
function line(l: BoardLine, r: Rect, u: number, label: string, draw: number): Partial<Clip> {
  const thick = u * 0.011, { points, x, y, w, h } = fitRoute(l.points.map(([a, b]) => [(a - 0.5) * r.w, (b - 0.5) * r.h]), thick), shape: ShapeStyle = { ...defaultShape(), kind: 'route', fill: COLORS[l.side], stroke: INK, strokeWidth: thick, route: { points, curve: l.curve, arrow: 'end', dash: l.dash, draw, delay: 0, label } }
  return { name: l.token ? 'Route' : 'Arrow', x: r.x + x * r.s, y: r.y + y * r.s, w, h, shape, animIn: { type: 'none', dur: 0.3 } }
}

/* ---------- on the timeline ---------- */
const all = (p: Project) => p.tracks.flatMap(t => t.clips), mine = (group: string) => (c: Clip) => c.group === group && c.tpl?.id === BOARD, key = (c: Clip) => c.tpl?.v.k ?? ''
export interface Found { group: string; board: Board; map: Clip; rect: Rect; start: number; clips: Map<string, Clip> }
export const boardGroups = (p: Project) => all(p).filter(c => c.board && c.group && c.tpl?.id === BOARD).map(c => c.group!)
/** The board of a group, with what was changed by hand on its clips. */
export function findBoard(p: Project, group: string | undefined): Found | null {
  const own = group ? all(p).filter(mine(group)) : [], map = own.find(c => c.board)
  if (!group || !map) return null
  const clips = new Map<string, Clip>(), rect = rectOf(map), b = structuredCloneSafe(map.board!)
  for (const c of own) if (!clips.has(key(c))) clips.set(key(c), c)
  const first = (c: Clip): Pt => [c.keys.x?.[0]?.v ?? c.x, c.keys.y?.[0]?.v ?? c.y], near = ([x, y]: Pt, [a, d]: readonly [number, number]) => Math.hypot(x - a, y - d) < 5e-4
  const there = <T extends { id: string }>(list: T[], kind: string, read: (x: T, c: Clip) => void) => list.filter(x => { const c = clips.get(`${kind}:${x.id}`); if (c) read(x, c); return c })
  const move = (x: { x: number; y: number }, c: Clip) => { const q = toMap(rect, first(c)); if (!near(q, [x.x, x.y])) [x.x, x.y] = q }
  b.tokens = there(b.tokens, 'token', move)
  for (const s of b.steps) {
    s.lines = there(s.lines, 'line', (l, c) => { const pts = c.shape?.kind === 'route' ? onCanvas(c, { x: c.x, y: c.y, s: c.scale, r: c.rotation }).map(q => toMap(rect, q)) : l.points; if (pts.length !== l.points.length || pts.some((q, i) => !near(q, l.points[i]))) l.points = pts })
    s.zones = there(s.zones, 'zone', (z, c) => { move(z, c); const w = c.w / rect.w, h = c.h / rect.h; if (Math.abs(w - z.w) + Math.abs(h - z.h) > 1e-3) { z.w = w; z.h = h } })
    s.labels = there(s.labels, 'label', (l, c) => { move(l, c); if (c.text) l.text = c.text.text })
    const words = clips.get(`words:${s.id}`); s.text = words?.text ? words.text.text.replace(/^\d+\s\s/, '') : ''
  }
  return { group, board: settle(b), map, rect, start: map.start, clips }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
/** Changes only what is different between two versions of a piece, so a colour or a size set by hand stays. */
function merge(cur: Clip, old: Clip, next: Clip) {
  const c = cur as unknown as Record<string, any>, o = old as unknown as Record<string, any>, n = next as unknown as Record<string, any>
  const apply = (to: Record<string, any>, a: Record<string, any> = {}, b: Record<string, any> = {}) => { for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!same(a[k], b[k])) { if (b[k] === undefined) delete to[k]; else to[k] = b[k] } }
  for (const k of ['shape', 'text', 'keys'] as const) if (c[k] && n[k]) apply(c[k], o[k], n[k])
  const flat = (x: Record<string, any>) => { const { id, group, shape, text, keys, ...rest } = x; return rest }
  apply(c, flat(o), flat(n))
}
/** Puts the pieces on lanes of their own, where the map is. Pieces of the same kind share a lane when they are not seen together. */
function lay(p: Project, group: string, list: Piece[]) {
  const own = mine(group), spare: Track[] = [], made: Track[] = [], home = p.tracks.find(t => t.clips.some(c => own(c) && c.board)), before = home ? p.tracks.slice(0, p.tracks.indexOf(home)) : p.tracks
  const left = p.tracks.filter(t => { const had = t.clips.some(own); if (had) t.clips = t.clips.filter(c => !own(c)); if (had && !t.clips.length) { spare.push(t); return false } return true })
  let lanes: Track[] = [], layer = -1
  const shared = home && left.includes(home) ? home : undefined, at = left.filter(t => before.includes(t)).length + (shared ? 1 : 0)
  p.tracks = left
  for (const { clip, layer: l } of list) {
    if (l !== layer) { lanes = []; layer = l }
    let lane = p.kind === 'image' ? undefined : clip.board && shared && isFree(shared, clip.start, clip.duration) ? shared : lanes.find(t => isFree(t, clip.start, clip.duration))
    if (!lane) { lane = spare.shift() ?? { ...addTrack(p, 'visual'), clips: [] }; p.tracks = p.tracks.filter(t => t.id !== lane!.id); made.push(lane); lanes.push(lane); p.tracks = [...p.tracks, lane] }
    lane.clips = [...lane.clips, clip].sort((a, b) => a.start - b.start)
  }
  const ids = new Set(made.map(t => t.id)), rest = p.tracks.filter(t => !ids.has(t.id))
  p.tracks = [...rest.slice(0, at), ...made, ...rest.slice(at)]
}
export interface Change { board?: Board; rect?: Rect; asset?: string }
/** Applies a new version of the board. Clips keep their ids and what was changed on them by hand. */
export function updateBoard(p: Project, group: string, { board, rect, asset }: Change): boolean {
  const f = findBoard(p, group)
  if (!f) return false
  const was = f.map.asset ?? MAP, next = readBoard(structuredCloneSafe(board ?? f.board)), old = new Map(pieces(p, f.board, f.rect, f.start, was, group).map(x => [x.key, x.clip]))
  const list = pieces(p, next, rect ?? f.rect, f.start, asset ?? was, group).map(x => {
    const cur = f.clips.get(x.key), o = old.get(x.key)
    if (!cur || !o || cur.type !== x.clip.type) return x
    merge(cur, o, x.clip); cur.tpl = x.clip.tpl; if (x.clip.board) cur.board = x.clip.board
    return { ...x, clip: cur }
  })
  lay(p, group, list)
  return true
}
export interface Start { board?: Board; start?: number; asset?: string; ratio?: number }
/** Puts a new board on the project. Returns its group. */
export function createBoard(p: Project, { board, start = 0, asset = MAP, ratio = 1 }: Start = {}): string {
  const group = uid('g'), list = pieces(p, readBoard(board ?? {}), frameFor(p, ratio), p.kind === 'image' ? 0 : start, asset, group), map = list[0].clip
  // the map finds its layer like any other clip, above what it would cover
  list[0].clip = insertClip(p, map)
  lay(p, group, list)
  return group
}
/** In a copy with another shape, boards that were where they are born are laid out again. Returns every clip of a board, so nothing else touches them. */
export function relayBoards(out: Project, was: Project): Set<string> {
  for (const g of boardGroups(was)) {
    const a = findBoard(was, g)!, ratio = a.rect.w / a.rect.h, home = frameFor(was, ratio), near = (x: number, y: number) => Math.abs(x - y) < 2
    if (near(a.rect.x, home.x) && near(a.rect.y, home.y) && near(a.rect.w, home.w) && a.rect.s === 1) updateBoard(out, g, { rect: frameFor(out, ratio) })
  }
  return new Set(all(out).filter(c => c.group && c.tpl?.id === BOARD).map(c => c.id))
}
