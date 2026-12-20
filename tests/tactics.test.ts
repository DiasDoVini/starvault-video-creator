import { describe, expect, it } from 'vitest'
import { addLabel, addLine, addStep, addToken, addZone, moveToken, newBoard, placeOf, readBoard, removeStep, removeThing } from '../src/model/board'
import { clipEnd, findClip, insertClip, newClip, newProject, patchClip, projectDuration, readProject, resizeProject, splitClip, trimClip, valueAt } from '../src/model/ops'
import { along, distance, drawn, fitRoute, inner, length, MAX_POINTS, onCanvas, pace, putPoints, readRoute, simplify, smooth, stretch, type Pt } from '../src/model/route'
import { boardLength, createBoard, findBoard, frameFor, stepShown, toCanvas, toMap, updateBoard } from '../src/model/tactics'
import { shift } from '../src/ui/arrange'
import { toFormat, toLanguage } from '../src/model/variants'
import type { Clip, Project } from '../src/model/types'

const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v)), all = (p: Project) => p.tracks.flatMap(t => t.clips), LIB = { assets: [], heroes: [] }
const arrow = (p: Project, pts: Pt[], thick = 10): Clip => { const { points, ...box } = fitRoute(pts, thick); return insertClip(p, patchClip(newClip('shape', p, box), { shape: { kind: 'route', strokeWidth: thick, route: { points, draw: 1 } } })) }
const round = (pts: Pt[], d = 1) => pts.map(p => p.map(v => +v.toFixed(d) + 0))

describe('route shape', () => {
  it('keeps its points inside the box and finds them again', () => {
    const p = newProject(), pts: Pt[] = [[100, 900], [500, 300], [1500, 200]], c = arrow(p, pts)
    expect(c.shape!.route!.points.flat().every(v => v >= 0 && v <= 1)).toBe(true); expect(round(onCanvas(c, { x: c.x, y: c.y, s: 1, r: 0 }))).toEqual(pts)
    const flat = arrow(p, [[100, 500], [900, 500]]); expect([flat.w, flat.h, flat.y]).toEqual([800, 10, 500]); expect(round(onCanvas(flat, { x: flat.x, y: flat.y, s: 1, r: 0 }))).toEqual([[100, 500], [900, 500]])
  })
  it('moves one point of a turned and scaled arrow without moving the others', () => {
    const p = newProject(), c = arrow(p, [[400, 400], [600, 300], [900, 700]]), b = { x: c.x, y: c.y, s: 1.5, r: 30 }; c.scale = 1.5; c.rotation = 30
    const pts = onCanvas(c, b); pts[1] = [200, 100]; const [dx, dy] = putPoints(c, b, pts); shift(c, dx, dy)
    expect(round(onCanvas(c, { x: c.x, y: c.y, s: 1.5, r: 30 }), 0)).toEqual(round(pts, 0))
  })
  it('refuses bad points and bad numbers', () => {
    const r = readRoute({ points: [[0, 0], ['x', 1], [2, -1], null, [0.5, 0.5]], arrow: 'left', draw: -3, label: 'x'.repeat(90), delay: NaN })
    expect(r.points).toEqual([[0, 0], [1, 0], [0.5, 0.5]]); expect(r.arrow).toBe('end'); expect(r.draw).toBe(0); expect(r.label).toHaveLength(24); expect(r.delay).toBe(0)
    expect(readRoute({ points: [[0, 0]] }).points.length).toBeGreaterThan(1); expect(readRoute({ points: Array.from({ length: 900 }, (_, i) => [i / 900, 0]) }).points).toHaveLength(MAX_POINTS)
  })
  it('survives saving, and old projects open unchanged', () => {
    const p = newProject(); arrow(p, [[100, 100], [300, 300]]); expect(readProject(copy(p)).tracks).toEqual(copy(p).tracks)
    const old = newProject(); insertClip(old, newClip('shape', old)); const back = readProject(copy(old)); expect('route' in all(back)[0].shape!).toBe(false); expect('board' in all(back)[0]).toBe(false)
  })
  it('draws itself over time, also after a cut and after a trim', () => {
    const r = readRoute({ draw: 2, delay: 1 }); expect([0, 1, 2, 3, 9].map(t => drawn(r, t))).toEqual([0, 0, 0.5, 1, 1]); expect(drawn(readRoute({ draw: 0 }), 0)).toBe(1); expect(drawn(r, Infinity)).toBe(1)
    const p = newProject(), c = arrow(p, [[0, 0], [100, 0]]), at = (x: Clip, t: number) => drawn(x.shape!.route!, t - x.start), before = at(c, 0.7), right = findClip(p, splitClip(p, c.id, 0.5)!)!.clip
    expect(at(right, 0.7)).toBeCloseTo(before); trimClip(p, right.id, 'start', 0.6); expect(at(right, 0.7)).toBeCloseTo(before)
  })
  it('scales with the canvas', () => {
    const p = newProject(), c = arrow(p, [[860, 540], [1060, 540]]); resizeProject(p, 960, 540); expect([c.w, c.shape!.strokeWidth, c.x]).toEqual([100, 5, 480])
  })
  it('measures lines', () => {
    const line: Pt[] = [[0, 0], [10, 0], [10, 10]]; expect(length(line)).toBe(20); expect(along(line, 15)).toEqual([10, 5]); expect(along(line, 99)).toEqual([10, 10]); expect(stretch(line, 5, 15)).toEqual([[5, 0], [10, 0], [10, 5]])
    expect(smooth(line, false)).toBe(line); const s = smooth(line, true); expect(s[0]).toEqual([0, 0]); expect(s.at(-1)).toEqual([10, 10]); expect(pace(0.5)).toBe(0.5)
    const p = newProject(), c = arrow(p, [[0, 0], [100, 100]]); expect(distance(c, 0, 0)).toBeCloseTo(0); expect(distance(c, 50, -50)).toBeGreaterThan(60); expect(inner(c)[0]).toEqual([-50, -50])
  })
  it('simplifies a drawing and keeps its ends', () => {
    const hand: Pt[] = Array.from({ length: 300 }, (_, i) => [i, Math.sin(i / 30) * 40 + (i % 2)]), s = simplify(hand, 3)
    expect(s.length).toBeLessThanOrEqual(24); expect(s.length).toBeGreaterThan(5); expect([s[0], s.at(-1)]).toEqual([hand[0], hand.at(-1)])
  })
})

/** Two tokens and two steps: Mars walks in both, with an arrow, a zone and a label. */
const play = () => {
  const b = newBoard(), mars = addToken(b, 'mars', 'chaos')!, zara = addToken(b, 'zara', 'order')!
  b.steps[0].text = 'Take the middle'; addLine(b, 0, { token: mars, side: 'neutral', points: [[0, 0], [0.5, 0.5]], curve: false, dash: false }); addZone(b, 0, { side: 'order', kind: 'ellipse', x: 0.5, y: 0.5, w: 0.3, h: 0.2 })
  addStep(b, 0); b.steps[1].text = 'Go around'; addLine(b, 1, { token: mars, side: 'chaos', points: [[0, 0], [0.4, 0.8], [0.2, 0.9]], curve: true, dash: false }); addLine(b, 1, { side: 'neutral', points: [[0.1, 0.1], [0.9, 0.1]], curve: false, dash: true }); addLabel(b, 1, { side: 'order', x: 0.3, y: 0.2, text: 'Flank' })
  return { b, mars, zara }
}
const on = (p: Project, key: string) => all(p).find(c => c.tpl?.v.k === key)!

describe('the play', () => {
  it('starts every way where the token stands', () => {
    const { b, mars } = play(); expect(b.steps[0].lines[0].points[0]).toEqual([b.tokens[0].x, b.tokens[0].y]); expect(b.steps[1].lines[0].points[0]).toEqual([0.5, 0.5]); expect(b.steps[0].lines[0].side).toBe('chaos')
    moveToken(b, mars, 0, [0.6, 0.4]); expect(b.steps[1].lines[0].points[0]).toEqual([0.6, 0.4]); expect(placeOf(b, mars, 1)).toEqual([0.2, 0.9]); expect(placeOf(b, mars, -1)).toEqual([b.tokens[0].x, b.tokens[0].y])
  })
  it('goes on with the way of a token that walks in this step already', () => { const { b, mars } = play(); addLine(b, 0, { token: mars, side: 'chaos', points: [[0.5, 0.5], [0.6, 0.6]], curve: false, dash: false }); expect(b.steps[0].lines).toHaveLength(1); expect(b.steps[0].lines[0].points).toHaveLength(3) })
  it('takes the ways of a token out with it, and joins the ways when a step goes', () => {
    const { b, mars, zara } = play(), c = copy(b); removeThing(c, mars); expect(c.steps.map(s => s.lines.length)).toEqual([0, 1]); expect(c.tokens.map(t => t.id)).toEqual([zara])
    removeStep(b, 0); expect(b.steps[0].lines[0].points[0]).toEqual([b.tokens[0].x, b.tokens[0].y]); expect(removeStep(b, 0)).toBe(false)
  })
  it('reads what an agent sends and leaves out nonsense', () => {
    const b = readBoard({ size: 9, tokens: [{ hero: 'mars', side: 'chaos', x: 0.2, y: 0.2 }, { hero: '../x' }, 5], steps: [{ lines: [{ token: 'mars', points: [[0.5, 0.5]] }, { points: [[0, 0]] }, { token: 'mars', points: [[1, 1], [0, 0]] }], labels: [{ text: ' ' }], dur: 999 }, ...Array(30).fill({})] })
    expect(b.size).toBe(0.2); expect(b.tokens).toHaveLength(1); expect(b.steps).toHaveLength(12); expect(b.steps[0].dur).toBe(60); expect(b.steps[0].lines.map(l => l.points)).toEqual([[[0.2, 0.2], [0.5, 0.5]]]); expect(b.steps[0].labels).toEqual([])
    expect(readBoard(null).steps).toHaveLength(1); expect(readBoard(copy(b))).toEqual(b)
  })
})

describe('the board on the timeline', () => {
  it('makes clips that walk, draw and fade', () => {
    const { b, mars } = play(), p = newProject(), g = createBoard(p, { board: b, start: 2 }), f = findBoard(p, g)!, token = on(p, `token:${mars}`)
    expect(projectDuration(p)).toBe(2 + boardLength(b)); expect(f.board).toEqual(b)
    const at = (t: number) => toMap(f.rect, [valueAt(token, 'x', t), valueAt(token, 'y', t)]); expect(at(0)).toEqual([b.tokens[0].x, b.tokens[0].y]); expect(at(stepShown(b, 0))).toEqual([0.5, 0.5]); expect(at(stepShown(b, 1))).toEqual([0.2, 0.9])
    const way = on(p, `line:${b.steps[0].lines[0].id}`); expect(way.start).toBe(2); expect(way.shape!.route!.label).toBe('1'); expect(valueAt(way, 'opacity', 1)).toBe(1); expect(valueAt(way, 'opacity', 5)).toBeLessThan(0.5)
    expect(on(p, `words:${b.steps[1].id}`).text!.text).toBe('2  Go around');
    for (const t of p.tracks) t.clips.forEach((c, i) => i && expect(c.start).toBeGreaterThanOrEqual(clipEnd(t.clips[i - 1]) - 1e-6))
    expect(copy(readProject(copy(p)))).toEqual(copy(p))
  })
  it('draws the line at the pace of the token', () => {
    const { b, mars } = play(), p = newProject(), f = findBoard(p, createBoard(p, { board: b }))!, l = on(p, `line:${b.steps[1].lines[0].id}`), token = on(p, `token:${mars}`), line = smooth(onCanvas(l, { ...f.rect, x: l.x, y: l.y, r: 0 }), true)
    for (const t of [0.4, 1, 1.6]) { const q = along(line, length(line) * drawn(l.shape!.route!, t)), x = valueAt(token, 'x', 3 + t), y = valueAt(token, 'y', 3 + t); expect(Math.hypot(q[0] - x, q[1] - y)).toBeLessThan(12) }
  })
  it('changes only what changed, and keeps ids, colours and places set by hand', () => {
    const { b, mars, zara } = play(), p = newProject(), g = createBoard(p, { board: b }), ids = all(p).map(c => c.id).sort(), z = on(p, `token:${zara}`), way = on(p, `line:${b.steps[0].lines[0].id}`)
    way.shape!.fill = '#00ff00'; z.border = '#123456'; shift(z, 100, 50); const at = findBoard(p, g)!, moved = at.board.tokens[1]; expect(moved.x).toBeGreaterThan(b.tokens[1].x)
    at.board.tokens[0].x = 0.7; updateBoard(p, g, { board: at.board }); expect(all(p).map(c => c.id).sort()).toEqual(ids)
    expect(way.shape!.fill).toBe('#00ff00'); expect(z.border).toBe('#123456'); expect(findBoard(p, g)!.board.tokens[1].x).toBeCloseTo(moved.x, 3); expect(findBoard(p, g)!.board.steps[0].lines[0].points[0][0]).toBeCloseTo(0.7, 3); expect(on(p, `token:${mars}`).keys.x![0].v).toBeCloseTo(toCanvas(at.rect, [0.7, 0])[0], 1)
  })
  it('reads words, and forgets what was deleted on the timeline', () => {
    const { b, zara } = play(), p = newProject(), g = createBoard(p, { board: b }); on(p, `words:${b.steps[0].id}`).text!.text = '1  Hold'; const gone = on(p, `token:${zara}`).id; for (const t of p.tracks) t.clips = t.clips.filter(c => c.id !== gone)
    const f = findBoard(p, g)!; expect(f.board.steps[0].text).toBe('Hold'); expect(f.board.tokens).toHaveLength(1); updateBoard(p, g, { board: f.board }); expect(all(p).some(c => c.id === gone)).toBe(false)
  })
  it('leaves the other layers where they are', () => {
    const p = newProject(), low = insertClip(p, newClip('shape', p, { duration: 30 })), g = createBoard(p, { board: play().b }), top = insertClip(p, newClip('text', p, { duration: 30 })), order = () => p.tracks.filter(t => t.kind === 'visual').map(t => (t.clips.some(c => c.id === low.id) ? 'low' : t.clips.some(c => c.id === top.id) ? 'top' : 'b')).join(' ').replace(/(b ?)+/, 'board ')
    expect(order()).toBe('low board top'); const { board } = findBoard(p, g)!; addToken(board, 'kali', 'order'); updateBoard(p, g, { board }); expect(order()).toBe('low board top'); board.tokens = []; board.steps = [board.steps[0]]; updateBoard(p, g, { board }); expect(order()).toBe('low board top')
    const lanes = p.tracks.find(t => t.clips.some(c => c.board))!; expect(lanes.clips).toHaveLength(1)
  })
  it('shows the whole play in an image', () => {
    const { b, mars } = play(), p = newProject({ kind: 'image', width: 1080, height: 1350 }), g = createBoard(p, { board: b }); expect(all(p).every(c => c.start === 0 && c.duration === 1 && !Object.keys(c.keys).length)).toBe(true); expect(p.tracks.every(t => t.clips.length <= 1)).toBe(true)
    const f = findBoard(p, g)!; expect(f.board).toEqual(b); expect(toMap(f.rect, [on(p, `token:${mars}`).x, on(p, `token:${mars}`).y])).toEqual([b.tokens[0].x, b.tokens[0].y]); expect(all(p).every(c => c.y + c.h / 2 <= 1350)).toBe(true)
  })
  it('keeps its proportions when the canvas changes, and fills copies', () => {
    for (const kind of ['video', 'image'] as const) for (const [w, h] of [[1080, 1920], [1080, 1080], [1280, 720], [1080, 1350]]) {
      const { b } = play(), p = newProject({ kind }), g = createBoard(p, { board: b }), r = copy(p); resizeProject(r, w, h); const near = (x: typeof b) => x.tokens.forEach((t, i) => { expect(t.x).toBeCloseTo(b.tokens[i].x, 2); expect(t.y).toBeCloseTo(b.tokens[i].y, 2) })
      const f = findBoard(r, g)!; near(f.board); expect(f.rect.w / f.rect.h).toBeCloseTo(1)
      const c = toFormat(p, LIB, () => ({ w: 1920, h: 1920 }), w, h), n = findBoard(c, g)!, want = frameFor(c); near(n.board); expect([n.rect.w, n.rect.x, n.rect.y].map(Math.round)).toEqual([want.w, want.x, want.y].map(Math.round)); expect(all(c)).toHaveLength(all(p).length); expect(n.rect.w).toBeGreaterThan(Math.min(w, h) * 0.6)
      for (const t of all(c).filter(x => x.tpl?.v.k?.startsWith('words'))) { expect(t.x - t.w / 2).toBeGreaterThanOrEqual(0); expect(t.y).toBeLessThan(h); expect(Math.abs(t.x - n.rect.x) > n.rect.w / 2 || t.y > n.rect.y + n.rect.h / 2).toBe(true) }
    }
  })
  it('follows the map when the whole board is moved and resized', () => {
    const { b } = play(), p = newProject(), g = createBoard(p, { board: b }); for (const c of all(p)) { shift(c, 40, -30); c.scale *= 0.5; const go = (v: number, m: number) => m + (v - m) * 0.5, put = (k: 'x' | 'y', m: number) => { c[k] = go(c[k], m); c.keys[k]?.forEach(q => (q.v = go(q.v, m))) }; put('x', 960); put('y', 540) }
    const f = findBoard(p, g)!; f.board.tokens.forEach((t, i) => expect(t.x).toBeCloseTo(b.tokens[i].x, 2)); addToken(f.board, 'kali', 'order'); updateBoard(p, g, { board: f.board }); const made = all(p).filter(c => c.tpl?.v.k?.startsWith('token')); expect(new Set(made.map(c => Math.round(c.w * c.scale * 100))).size).toBe(1)
  })
  it('gets a place for a wide picture, and never loses the board in a translation', () => { const r = frameFor({ width: 1920, height: 1080, kind: 'video' }, 16 / 9); expect(r.w).toBeGreaterThan(1300); const p = newProject(), g = createBoard(p, { board: play().b, ratio: 16 / 9, asset: 'user:abc' }), t = toLanguage(p, LIB, 'pt'); expect(findBoard(t.project, g)!.map.asset).toBe('user:abc'); expect(t.left.length).toBe(3) })
})
