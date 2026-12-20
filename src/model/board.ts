// The play of a tactical board: who is where, and what happens in each step. Only data and rules, tactics.ts turns it into clips.
import { readPoints, type Pt } from './route'
import type { Board, BoardLabel, BoardLine, BoardStep, BoardToken, BoardZone, Project, Side } from './types'

/** The template id of everything a board puts on the timeline. The map is always piece 0. */
export const BOARD = 'tactics'
export const LIMITS = { tokens: 24, steps: 12, lines: 24, zones: 12, labels: 12 }
export const SIDES: Side[] = ['chaos', 'order', 'neutral']
export const STEP = 3
export const newBoard = (): Board => ({ size: 0.075, keep: true, tokens: [], steps: [newStep('s1')] })
export const newStep = (id: string): BoardStep => ({ id, text: '', dur: STEP, lines: [], zones: [], labels: [] })

/** Where the middle of each board is, by group. Changing the canvas keeps everything else around it. */
export const hubs = (p: Project) => new Map(p.tracks.flatMap(t => t.clips).flatMap(c => (c.group && c.board && c.tpl?.id === BOARD ? [[c.group, c.y] as const] : [])))

type Raw = Record<string, unknown>
const obj = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {}), list = (v: unknown, n: number) => (Array.isArray(v) ? v : []).slice(0, n).map(obj)
const num = (v: unknown, d: number, a = 0, b = 1) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : d)
const side = (v: unknown, d: Side = 'neutral'): Side => (SIDES.includes(v as Side) ? (v as Side) : d)
/** Rebuilds a board from anything. An id that is missing or repeated gets a new one, and what has no place is left out. */
export function readBoard(raw: unknown): Board {
  const r = obj(raw), seen = new Set<string>()
  const id = (v: unknown, pre: string) => { let s = typeof v === 'string' && /^[\w-]{1,24}$/.test(v) ? v : ''; for (let i = 1; !s || seen.has(s); i++) s = `${pre}${i}`; seen.add(s); return s }
  const tokens: BoardToken[] = list(r.tokens, LIMITS.tokens).filter(t => typeof t.hero === 'string' && /^[\w-]{1,40}$/.test(t.hero)).map(t => ({ id: id(t.id, 't'), hero: t.hero as string, side: side(t.side, 'order'), x: num(t.x, 0.5), y: num(t.y, 0.5) }))
  const who = (v: unknown) => tokens.find(t => t.id === v) ?? tokens.find(t => t.hero === v)
  const steps = list(r.steps, LIMITS.steps).map((s): BoardStep => ({
    id: id(s.id, 's'), text: typeof s.text === 'string' ? s.text.slice(0, 400) : '', dur: num(s.dur, STEP, 0.5, 60),
    lines: list(s.lines, LIMITS.lines).flatMap((l): BoardLine[] => {
      const t = who(l.token), points = readPoints(l.points)
      // a way for a token may leave out its first point, which is always where the token stands
      if (t && points.length === 1) points.unshift([t.x, t.y])
      return points.length < 2 ? [] : [{ id: id(l.id, 'l'), ...(t && { token: t.id }), side: t?.side ?? side(l.side), points, curve: l.curve === true, dash: l.dash === true }]
    }),
    zones: list(s.zones, LIMITS.zones).map((z): BoardZone => ({ id: id(z.id, 'z'), side: side(z.side), kind: z.kind === 'rect' ? 'rect' : 'ellipse', x: num(z.x, 0.5), y: num(z.y, 0.5), w: num(z.w, 0.2, 0.01), h: num(z.h, 0.2, 0.01) })),
    labels: list(s.labels, LIMITS.labels).filter(l => typeof l.text === 'string' && l.text.trim()).map((l): BoardLabel => ({ id: id(l.id, 'b'), side: side(l.side), x: num(l.x, 0.5), y: num(l.y, 0.5), text: (l.text as string).slice(0, 400) })),
  }))
  return settle({ size: num(r.size, 0.075, 0.03, 0.2), keep: r.keep !== false, tokens, steps: steps.length ? steps : [newStep(id('s1', 's'))] })
}

/** Where a token is after a step. Step -1 is the beginning. */
export function placeOf(b: Board, token: string, step: number): Pt {
  for (let i = Math.min(step, b.steps.length - 1); i >= 0; i--) { const l = b.steps[i].lines.find(l => l.token === token); if (l) return l.points[l.points.length - 1] }
  const t = b.tokens.find(t => t.id === token)
  return t ? [t.x, t.y] : [0.5, 0.5]
}
/** Every way begins where its token stands, has the colour of its token, and a token has one way in each step. */
export function settle(b: Board): Board {
  const known = new Map(b.tokens.map(t => [t.id, t]))
  b.steps.forEach((s, i) => {
    const walked = new Set<string>()
    s.lines = s.lines.filter(l => { if (!l.token) return true; if (!known.has(l.token) || walked.has(l.token)) return false; walked.add(l.token); return true })
    for (const l of s.lines) if (l.token) { l.side = known.get(l.token)!.side; const [x, y] = placeOf(b, l.token, i - 1); if (l.points[0][0] !== x || l.points[0][1] !== y) l.points = [[x, y], ...l.points.slice(1)] }
  })
  return b
}

/* ---------- changes: each one works on a copy that the caller owns ---------- */
let n = 0
const fresh = (b: Board, pre: string) => { const used = new Set([...b.tokens, ...b.steps, ...b.steps.flatMap(s => [...s.lines, ...s.zones, ...s.labels])].map(x => x.id)); let s = ''; do s = `${pre}${(++n).toString(36)}`; while (used.has(s)); return s }
/** A free place near the base of a side: Chaos comes from the top right of the official map, Order from the bottom left. */
export function freePlace(b: Board, who: Side): Pt {
  const taken = b.tokens.map(t => [t.x, t.y]), gap = b.size * 1.15
  for (let ring = 0; ring < 12; ring++) for (let i = 0; i <= ring * 2; i++) {
    const a = ring - Math.max(0, i - ring), c = Math.min(i, ring), from = 0.12, p: Pt = who === 'chaos' ? [1 - from - a * gap, from + c * gap] : who === 'order' ? [from + a * gap, 1 - from - c * gap] : [0.5 + (a - ring / 2) * gap, 0.5 + (c - ring / 2) * gap]
    if (p.every(v => v > 0.03 && v < 0.97) && taken.every(([x, y]) => Math.hypot(x - p[0], y - p[1]) > gap * 0.9)) return p
  }
  return [0.5, 0.5]
}
export function addToken(b: Board, hero: string, who: Side): string | null { if (b.tokens.length >= LIMITS.tokens) return null; const [x, y] = freePlace(b, who), id = fresh(b, 't'); b.tokens.push({ id, hero, side: who, x, y }); return id }
/** Moves a token to where it should be at the end of a step: its start, when it has not walked yet, or the end of its last way. */
export function moveToken(b: Board, id: string, step: number, [x, y]: Pt) {
  for (let i = Math.min(step, b.steps.length - 1); i >= 0; i--) { const l = b.steps[i].lines.find(l => l.token === id); if (l) { l.points = [...l.points.slice(0, -1), [x, y]]; settle(b); return } }
  const t = b.tokens.find(t => t.id === id); if (t) { t.x = x; t.y = y } settle(b)
}
/** Adds an arrow. For a token that already walks in this step the way goes on from where it ends, unless it is drawn again from the start. */
export function addLine(b: Board, step: number, line: Omit<BoardLine, 'id'>, again = false): string | null {
  const s = b.steps[step], old = line.token ? s?.lines.find(l => l.token === line.token) : undefined
  if (!s || line.points.length < 2) return null
  if (old) { old.points = [...(again ? [] : old.points), ...line.points.slice(again ? 0 : 1)].slice(0, 200); old.curve = old.curve || line.curve; settle(b); return old.id }
  if (s.lines.length >= LIMITS.lines) return null
  const id = fresh(b, 'l'); s.lines.push({ id, ...line }); settle(b); return id
}
export const addZone = (b: Board, step: number, z: Omit<BoardZone, 'id'>) => { const s = b.steps[step]; if (!s || s.zones.length >= LIMITS.zones) return null; const id = fresh(b, 'z'); s.zones.push({ id, ...z }); return id }
export const addLabel = (b: Board, step: number, l: Omit<BoardLabel, 'id'>) => { const s = b.steps[step]; if (!s || s.labels.length >= LIMITS.labels) return null; const id = fresh(b, 'b'); s.labels.push({ id, ...l }); return id }
export const addStep = (b: Board, after: number) => { if (b.steps.length >= LIMITS.steps) return false; b.steps.splice(after + 1, 0, newStep(fresh(b, 's'))); return true }
export const removeStep = (b: Board, i: number) => { if (b.steps.length < 2) return false; b.steps.splice(i, 1); settle(b); return true }
/** Takes out a token with its ways, an arrow, a zone or a label. */
export function removeThing(b: Board, id: string) {
  b.tokens = b.tokens.filter(t => t.id !== id)
  for (const s of b.steps) { s.lines = s.lines.filter(l => l.id !== id && l.token !== id); s.zones = s.zones.filter(z => z.id !== id); s.labels = s.labels.filter(l => l.id !== id) }
  settle(b)
}
