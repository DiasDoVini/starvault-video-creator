// What an agent can do with arrows and tactical boards.
import { clamp, insertClip, isColor, newClip, patchClip } from './model/ops'
import { GOLD, INK } from './model/palette'
import { fitRoute, readPoints, readRoute } from './model/route'
import { boardGroups, boardLength, createBoard, findBoard, frameFor, updateBoard } from './model/tactics'
import { readBoard } from './model/board'
import type { Board, Project } from './model/types'
import { getAsset, useLibrary } from './store/library'

type P = Record<string, any>
export function addArrow(p: Project, q: P): string {
  const raw = readPoints(q.points ?? [q.from, q.to], n => (typeof n === 'number' && Number.isFinite(n) ? n : null))
  if (raw.length < 2) throw new Error('An arrow needs from and to, or at least 2 points as [x, y] in canvas pixels')
  for (const k of ['color', 'edge']) if (q[k] !== undefined && !isColor(q[k])) throw new Error(`${k} must be a colour like #ffc53d`)
  const thick = clamp(Number(q.width) || Math.min(p.width, p.height) * 0.012, 1, 500), { points, ...box } = fitRoute(raw, thick)
  const c = patchClip(newClip('shape', p, { name: 'arrow', ...box }), { name: q.name, start: q.start, duration: q.duration, opacity: q.opacity, animOut: { type: 'fade', dur: 0.3 }, shape: { kind: 'route', fill: q.color || GOLD, stroke: q.edge ?? INK, strokeWidth: thick, route: readRoute({ curve: raw.length > 2, ...q, points }) } })
  return insertClip(p, c, q.track).id
}
const heroId = (v: unknown) => { const { heroes } = useLibrary.getState(), s = String(v).toLowerCase(), h = heroes.find(h => h.id === s || h.name.toLowerCase() === s); if (!h) throw new Error(`Unknown hero "${v}". Use one of ${heroes.map(h => h.id).join(', ')}`); return h.id }
export function buildBoard(p: Project, q: P): string {
  const old = q.id === undefined ? null : findBoard(p, String(q.id))
  if (q.id !== undefined && !old) throw new Error(`No tactical board with id "${q.id}". get_board lists them`)
  const map = q.map === undefined ? undefined : getAsset(q.map)
  if (q.map !== undefined && map?.type !== 'image') throw new Error(`"${q.map}" is not an image. Use kit:map-top for the official map, or import_media first`)
  const tokens = Array.isArray(q.tokens) ? q.tokens.map((t: P) => ({ ...t, hero: heroId(t?.hero) })) : old?.board.tokens, names = new Map((tokens ?? []).map((t: P) => [t.hero, t.hero]))
  const named = (v: unknown) => { if (typeof v !== 'string' || tokens?.some((t: P) => t.id === v)) return v; const id = heroId(v); if (!names.has(id)) throw new Error(`"${v}" is not on the board. Add it to tokens first`); return id }
  const steps = Array.isArray(q.steps) ? q.steps.map((s: P) => ({ ...s, lines: (Array.isArray(s?.lines) ? s.lines : []).map((l: P) => ({ ...l, ...(l?.token !== undefined && { token: named(l.token) }) })) })) : old?.board.steps
  const board: Board = readBoard({ size: q.size ?? old?.board.size, keep: q.keep ?? old?.board.keep, tokens, steps }), ratio = map?.w && map.h ? map.w / map.h : undefined
  if (old) { updateBoard(p, old.group, { board, asset: q.map, ...(map && { rect: frameFor(p, ratio) }) }); return old.group }
  return createBoard(p, { board, start: Math.max(0, Number(q.start) || 0), asset: q.map, ratio })
}
export const listBoards = (p: Project) => ({ boards: boardGroups(p).map(g => findBoard(p, g)!).map(f => ({ id: f.group, map: f.map.asset, start: f.start, seconds: boardLength(f.board), area: { x: f.rect.x, y: f.rect.y, w: f.rect.w * f.rect.s, h: f.rect.h * f.rect.s }, ...f.board })) })
