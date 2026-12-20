// The geometry of arrows and hand-drawn routes: a list of points inside the box of the clip, so moving and resizing the clip is enough.
import type { Clip, Route, ShapeStyle } from './types'

export type Pt = [number, number]
export const MAX_POINTS = 200, LINE = 12
const unit = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(1, Math.max(0, v)) * 1e5) / 1e5 : null)
const secs = (v: unknown, d: number, a: number, b: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : d)
export const defaultRoute = (): Route => ({ points: [[0, 1], [0.3, 0.35], [1, 0]], curve: true, arrow: 'end', dash: false, draw: 0.8, delay: 0, label: '' })
const FALLBACK = defaultRoute()
export const routeOf = (s: ShapeStyle): Route => s.route ?? FALLBACK
/** Reads pairs of numbers. Anything else is left out. */
export const readPoints = (v: unknown, read: (n: unknown) => number | null = unit): Pt[] => (Array.isArray(v) ? v : []).slice(0, MAX_POINTS).flatMap(q => { const x = Array.isArray(q) ? read(q[0]) : null, y = Array.isArray(q) ? read(q[1]) : null; return x === null || y === null ? [] : [[x, y] as Pt] })
/** Bad values keep the old one, like every other field of a clip. */
export function readRoute(raw: unknown, d: Route = defaultRoute()): Route {
  const r = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>, points = readPoints(r.points)
  return {
    points: points.length > 1 ? points : d.points, curve: typeof r.curve === 'boolean' ? r.curve : d.curve, arrow: r.arrow === 'none' || r.arrow === 'end' || r.arrow === 'both' ? r.arrow : d.arrow, dash: typeof r.dash === 'boolean' ? r.dash : d.dash,
    draw: secs(r.draw, d.draw, 0, 60), delay: secs(r.delay, d.delay, -600, 600), label: typeof r.label === 'string' ? r.label.slice(0, 24) : d.label,
  }
}

/** Slow, fast, slow: a token that walks along a route and the line behind it use the same pace. It is the 'inout' ease of the keyframes. */
export const pace = (p: number) => (p <= 0 ? 0 : p >= 1 ? 1 : p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2)
/** How much of the line is there, from 0 to 1, t seconds after the clip began. */
export const drawn = (r: Route, t: number) => (r.draw <= 0 ? (t >= r.delay ? 1 : 0) : pace((t - r.delay) / r.draw))

/** A smooth line through the points (Catmull-Rom), as short straight pieces. */
export function smooth(pts: Pt[], curve: boolean): Pt[] {
  if (!curve || pts.length < 3) return pts
  const out: Pt[] = [pts[0]]
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i - 1] ?? pts[i], b = pts[i], c = pts[i + 1], d = pts[i + 2] ?? c, n = pts.length > 60 ? 4 : 14
    for (let k = 1; k <= n; k++) { const t = k / n, q = (j: 0 | 1) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3); out.push([q(0), q(1)]) }
  }
  return out
}
const far = (a: Pt, b: Pt) => Math.hypot(b[0] - a[0], b[1] - a[1])
export const length = (line: Pt[]) => line.reduce((n, p, i) => n + (i ? far(line[i - 1], p) : 0), 0)
/** The point this far along a line. */
export function along(line: Pt[], d: number): Pt {
  for (let i = 1; i < line.length; i++) { const s = far(line[i - 1], line[i]); if (d <= s && s) { const f = Math.max(0, d) / s, a = line[i - 1], b = line[i]; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f] } d -= s }
  return line[line.length - 1]
}
/** The stretch of a line between two distances. */
export function stretch(line: Pt[], from: number, to: number): Pt[] {
  const out = [along(line, from)]; let at = 0
  for (let i = 1; i < line.length; i++) { at += far(line[i - 1], line[i]); if (at > from && at < to) out.push(line[i]) }
  return [...out, along(line, to)]
}
/** Fewer points for the same line, so a route drawn by hand can be corrected point by point. */
export function simplify(pts: Pt[], tolerance: number, most = 24): Pt[] {
  const walk = (a: number, b: number, tol: number): Pt[] => {
    let worst = 0, at = -1; const [x1, y1] = pts[a], [x2, y2] = pts[b], len = Math.hypot(x2 - x1, y2 - y1)
    for (let i = a + 1; i < b; i++) { const [x, y] = pts[i], f = len ? Math.max(0, Math.min(1, ((x - x1) * (x2 - x1) + (y - y1) * (y2 - y1)) / len ** 2)) : 0, d = Math.hypot(x - x1 - f * (x2 - x1), y - y1 - f * (y2 - y1)); if (d > worst) { worst = d; at = i } }
    return worst > tol ? [...walk(a, at, tol), ...walk(at, b, tol).slice(1)] : [pts[a], pts[b]]
  }
  if (pts.length < 3) return pts
  let out = walk(0, pts.length - 1, tolerance)
  for (let t = tolerance * 1.4, i = 0; out.length > most && i < 40; i++, t *= 1.4) out = walk(0, pts.length - 1, t)
  return out
}

/** The box and the inner points of a line given in canvas pixels. A flat line still gets a box as thick as it is. */
export function fitRoute(pts: Pt[], thick: number): Pick<Clip, 'x' | 'y' | 'w' | 'h'> & { points: Pt[] } {
  const side = (j: 0 | 1) => { const v = pts.map(p => p[j]), a = Math.min(...v), b = Math.max(...v), size = Math.max(b - a, thick, 1); return { mid: (a + b) / 2, size, from: (a + b) / 2 - size / 2 } }
  const x = side(0), y = side(1)
  return { x: x.mid, y: y.mid, w: x.size, h: y.size, points: pts.map(p => [unit((p[0] - x.from) / x.size)!, unit((p[1] - y.from) / y.size)!] as Pt) }
}
/** The points of a clip from the middle of its box, before scale and rotation. */
export const inner = (c: Clip): Pt[] => routeOf(c.shape!).points.map(([x, y]) => [(x - 0.5) * c.w, (y - 0.5) * c.h])
interface Place { x: number; y: number; s: number; r: number }
const spin = (x: number, y: number, deg: number): Pt => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [x * c - y * s, x * s + y * c] }
/** The points of a clip on the canvas. */
export const onCanvas = (c: Clip, b: Place): Pt[] => inner(c).map(([x, y]) => { const [dx, dy] = spin(x * b.s * (c.flipH ? -1 : 1), y * b.s, b.r); return [b.x + dx, b.y + dy] })
/** Puts the points of a clip at these places of the canvas. Returns how far its middle moved, for the caller to move the clip with its keyframes. */
export function putPoints(c: Clip, b: Place, pts: Pt[]): Pt {
  const local = pts.map(([x, y]) => { const [dx, dy] = spin(x - b.x, y - b.y, -b.r); return [(dx / b.s) * (c.flipH ? -1 : 1), dy / b.s] as Pt }), f = fitRoute(local, c.shape!.strokeWidth || LINE)
  c.w = f.w; c.h = f.h; c.shape!.route = { ...routeOf(c.shape!), points: f.points }
  return spin(f.x * b.s * (c.flipH ? -1 : 1), f.y * b.s, b.r)
}

const lines = new WeakMap<Route, { w: number; h: number; line: Pt[]; long: number }>()
/** The line of a clip as it is drawn, measured from the middle of its box. Kept, because the preview asks for it on every frame. */
export function lineOf(c: Clip) {
  const r = routeOf(c.shape!), old = lines.get(r)
  if (old && old.w === c.w && old.h === c.h && Object.isFrozen(r)) return old
  const line = smooth(inner(c), r.curve), made = { w: c.w, h: c.h, line, long: length(line) }
  lines.set(r, made)
  return made
}
/** How far a place is from the line, measured like lineOf. */
export function distance(c: Clip, x: number, y: number): number {
  const { line } = lineOf(c); let best = Infinity
  for (let i = 1; i < line.length; i++) { const [x1, y1] = line[i - 1], [x2, y2] = line[i], n = (x2 - x1) ** 2 + (y2 - y1) ** 2, f = n ? Math.max(0, Math.min(1, ((x - x1) * (x2 - x1) + (y - y1) * (y2 - y1)) / n)) : 0; best = Math.min(best, Math.hypot(x - x1 - f * (x2 - x1), y - y1 - f * (y2 - y1))) }
  return best
}
/** A shape becomes an arrow, with what an arrow needs. */
export function toRoute(s: ShapeStyle) { s.kind = 'route'; s.route ??= defaultRoute(); if (!s.strokeWidth) s.strokeWidth = LINE }
/** A place on the line between each two points, where a new one can be pulled out. */
export const middles = (pts: Pt[], curve: boolean): Pt[] => { const line = smooth(pts, curve), n = (line.length - 1) / (pts.length - 1); return pts.slice(1).map((p, i) => (n > 1 ? line[Math.round((i + 0.5) * n)] : [(p[0] + pts[i][0]) / 2, (p[1] + pts[i][1]) / 2])) }
