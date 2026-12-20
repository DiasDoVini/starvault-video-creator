import { describe, expect, it } from 'vitest'
import { sourceTime } from '../src/engine/render'
import { CORNERS, cameraIn } from '../src/model/camera'
import { addMark, highlightCut } from '../src/model/marks'
import { MIN_DUR, addTrack, clipEnd, findClip, insertClip, newClip, newProject, patchClip, readProject, resizeProject, setKey, setSpeed, splitClip, trimClip, valueAt } from '../src/model/ops'
import { follows, freezeFrame, keyAt, slowMotion, zoomOn } from '../src/model/time'
import { toFormat } from '../src/model/variants'
import type { Clip, Project } from '../src/model/types'

const SRC = 20
const film = (over: Partial<Clip> = {}) => { const p = newProject(), c = insertClip(p, newClip('video', p, { asset: 'user:v', start: 2, duration: 10, in: 1, ...over }), p.tracks[0].id); return { p, c, id: c.id } }
const row = (p: Project) => p.tracks[0].clips
/** The source second that the first layer shows at a moment. */
const shown = (p: Project, t: number) => { const c = row(p).find(c => c.start <= t + 1e-9 && t < clipEnd(c) - 1e-9); return c ? sourceTime(c, t - c.start, SRC) : NaN }
const solid = (p: Project) => row(p).every((c, i, l) => !i || Math.abs(clipEnd(l[i - 1]) - c.start) < 1e-6)
const at = (p: Project, prop: 'x' | 'y' | 'scale', t: number) => { const c = row(p).find(c => c.start <= t + 1e-9 && t < clipEnd(c) - 1e-9)!; return valueAt(c, prop, t - c.start) }

describe('freeze frame', () => {
  it('holds the exact frame and goes on from it', () => {
    const { p, id } = film(), s = freezeFrame(p, id, 5, { seconds: 1.5, srcDur: SRC })!
    expect(row(p).map(c => [c.start, c.duration, c.in, !!c.freeze])).toEqual([[2, 3, 1, false], [5, 1.5, 4, true], [6.5, 7, 4, false]])
    expect([4.9, 5, 6, 6.49, 6.5, 7.5].map(t => +shown(p, t).toFixed(3))).toEqual([3.9, 4, 4, 4, 4, 5])
    expect(findClip(p, s)!.clip.name).toContain('still'); expect(row(p)[0].id).toBe(id)
  })
  it('uses the speed, the edges and a looped source', () => {
    const a = film({ speed: 2 }); freezeFrame(a.p, a.id, 4, { seconds: 1 }); expect(row(a.p)[1].in).toBe(5)
    const b = film({ animIn: { type: 'fade', dur: 1 }, transition: { type: 'fade', dur: 1 } }); freezeFrame(b.p, b.id, 2, { seconds: 1 })
    expect(row(b.p).map(c => [c.start, !!c.freeze, c.animIn.type, c.transition.type])).toEqual([[2, true, 'fade', 'fade'], [3, false, 'none', 'none']])
    const c = film({ animOut: { type: 'fade', dur: 1 } }); freezeFrame(c.p, c.id, 12, { seconds: 1 })
    expect(row(c.p).map(c => [c.start, !!c.freeze, c.animOut.type])).toEqual([[2, false, 'none'], [12, true, 'fade']]); expect(row(c.p)[1].in).toBeCloseTo(10.999)
    const d = film({ loop: true, in: 18 }); freezeFrame(d.p, d.id, 6, { seconds: 1, srcDur: SRC }); expect(row(d.p)[1].in).toBe(2); expect(solid(d.p)).toBe(true)
  })
  it('keeps a running zoom where it was', () => {
    const { p, c, id } = film(); setKey(c, 'scale', 1, 1); setKey(c, 'scale', 3, 2); const was = [0.5, 1.4, 2, 2.3, 2.9, 5].map(t => valueAt(c, 'scale', t))
    freezeFrame(p, id, 4, { seconds: 1 }); expect(at(p, 'scale', 4.5)).toBeCloseTo(was[2])
    expect([2.5, 3.4, 5, 5.3, 5.9, 8].map(t => at(p, 'scale', t)).every((v, i) => Math.abs(v - was[i]) < 0.02)).toBe(true)
  })
  it('moves what comes later, on other layers too, and leaves what is playing', () => {
    const { p, id } = film(), sfx = insertClip(p, newClip('audio', p, { start: 7, duration: 1 }), p.tracks[1].id), song = insertClip(p, newClip('audio', p, { start: 0, duration: 30 })), next = insertClip(p, newClip('video', p, { start: 12, duration: 3 }), p.tracks.find(t => t.clips.some(c => c.id === id))!.id)
    const top = addTrack(p, 'visual'), a = insertClip(p, newClip('text', p, { start: 4.5, duration: 1, group: 'g', tpl: { id: 'x', i: 0, v: {} } }), top.id), b = insertClip(p, newClip('text', p, { start: 5.6, duration: 1, group: 'g', tpl: { id: 'x', i: 1, v: {} } }), top.id)
    addMark(p, 3); addMark(p, 8); freezeFrame(p, id, 5, { seconds: 2 })
    expect([sfx, song, next, a, b].map(c => findClip(p, c.id)!.clip.start)).toEqual([9, 0, 14, 4.5, 5.6]); expect(p.marks!.map(m => m.t)).toEqual([3, 10])
    const q = film(), s2 = insertClip(q.p, newClip('audio', q.p, { start: 7, duration: 1 })); freezeFrame(q.p, q.id, 5, { seconds: 2, others: false }); expect(findClip(q.p, s2.id)!.clip.start).toBe(7)
  })
  it('survives trimming, splitting, speed, the highlight cut and saving', () => {
    const { p, id } = film(), s = freezeFrame(p, id, 5, { seconds: 2, srcDur: SRC })!
    setSpeed(p, s, 2); expect(findClip(p, s)!.clip.duration).toBe(2)
    const r = splitClip(p, s, 6)!; expect(findClip(p, r)!.clip.in).toBe(4)
    trimClip(p, r, 'start', 6.5, SRC); expect(findClip(p, r)!.clip).toMatchObject({ in: 4, start: 6.5, freeze: true })
    trimClip(p, s, 'end', 5.5, 4.5); expect(findClip(p, s)!.clip.duration).toBe(0.5)
    const q = film(); freezeFrame(q.p, q.id, 5, { seconds: 2 }); highlightCut(q.p, [[6, 8]], [q.p.tracks[0].id]); expect(row(q.p).map(c => [c.start, c.duration, c.in])).toEqual([[0, 1, 4], [1, 1, 4]])
    expect(row(readProject(JSON.parse(JSON.stringify(q.p))))[0].freeze).toBe(true)
  })
  it('says no to what cannot stop', () => {
    const { p, id } = film(); expect(freezeFrame(p, id, 1, { seconds: 1 })).toBe(null); const t = insertClip(p, newClip('text', p)); expect(freezeFrame(p, t.id, 1, { seconds: 1 })).toBe(null)
    const s = freezeFrame(p, id, 5, { seconds: 1 })!; expect(freezeFrame(p, s, 5.5, { seconds: 1 })).toBe(null)
  })
})

describe('slow motion', () => {
  it('slows down and back up without skipping a frame', () => {
    const { p, id } = film(), next = insertClip(p, newClip('video', p, { start: 12, duration: 3 }), p.tracks[0].id), s = slowMotion(p, id, 6, { speed: 0.25, seconds: 2, ease: 0.4 })!
    const parts = row(p).filter(c => c.asset === 'user:v'), slow = findClip(p, s)!.clip
    expect(parts).toHaveLength(11); expect(parts[0].id).toBe(id); expect(solid(p)).toBe(true); expect(slow.speed).toBeCloseTo(0.25); expect(slow.duration).toBeCloseTo(2)
    expect(parts.every((c, i) => !i || follows(parts[i - 1], c))).toBe(true); expect(parts.every(c => c.duration >= MIN_DUR)).toBe(true)
    expect(parts.reduce((m, c) => m + c.duration * c.speed, 0)).toBeCloseTo(10); expect(parts.at(-1)!.in + parts.at(-1)!.duration).toBeCloseTo(11)
    const speeds = parts.map(c => c.speed), mid = speeds.indexOf(Math.min(...speeds)); expect(speeds.slice(0, mid + 1)).toEqual([...speeds.slice(0, mid + 1)].sort((a, b) => b - a)); expect(speeds.slice(mid)).toEqual([...speeds.slice(mid)].sort((a, b) => a - b))
    expect(sourceTime(slow, 1, SRC)).toBeCloseTo(5, 1) // the moment itself is in the middle of the slow part
    expect(findClip(p, next.id)!.clip.start).toBeCloseTo(clipEnd(parts.at(-1)!))
  })
  it('fits short clips, edges and clips that already run fast', () => {
    for (const [over, t, speed] of [[{ duration: 1 }, 2.1, 0.2], [{ duration: 0.4 }, 2.2, 0.5], [{}, 2, 0.3], [{}, 12, 0.3], [{ speed: 2 }, 6, 0.5], [{ speed: 0.2 }, 6, 0.3], [{ duration: 0.12 }, 2.05, 0.5]] as [Partial<Clip>, number, number][]) {
      const { p, c, id } = film(over), was = c.duration * c.speed, s = slowMotion(p, id, t, { speed, seconds: 1.5 }); expect(s).toBeTruthy()
      expect(solid(p)).toBe(true); expect(row(p).every(c => c.duration >= MIN_DUR - 1e-9 && c.speed >= 0.1 - 1e-9)).toBe(true); expect(row(p).reduce((m, c) => m + c.duration * c.speed, 0)).toBeCloseTo(was)
    }
    const { p, id } = film({ speed: 0.1 }); expect(slowMotion(p, id, 5, { speed: 0.3, seconds: 1 })).toBe(null)
  })
  it('keeps other layers on the same moment of the footage', () => {
    const { p, id } = film(), text = insertClip(p, newClip('text', p, { start: 6.1, duration: 0.2 })), late = insertClip(p, newClip('text', p, { start: 9, duration: 1 }), p.tracks.at(-1)!.id), src = [5.1, 8]
    addMark(p, 9); slowMotion(p, id, 6, { speed: 0.25, seconds: 2 }); expect([text, late].map(c => shown(p, findClip(p, c.id)!.clip.start))).toEqual(src.map(v => expect.closeTo(v, 3))); expect(p.marks![0].t).toBeCloseTo(late.start)
  })
  it('leaves nothing black in a highlight cut through its steps', () => {
    const { p, id } = film(); slowMotion(p, id, 6, { speed: 0.25, seconds: 2 }); const cuts = row(p).map(c => c.start)
    for (const c of cuts.slice(1, 6)) { const q = structuredClone(p); highlightCut(q, [[c - 0.02, c + 1.5], [c + 2.5, c + 3]], [q.tracks[0].id]); expect(row(q)[0].start).toBe(0); expect(solid(q)).toBe(true); expect(clipEnd(row(q).at(-1)!)).toBeCloseTo(2.02) }
  })
})

describe('zoom on the play', () => {
  it('goes to the point and back, and never shows the border of the footage', () => {
    for (const point of [{ x: 1500, y: 300 }, { x: 5, y: 1075 }, { x: 960, y: 540 }]) {
      const { p, c, id } = film(); expect(zoomOn(p, id, 6, point, { strength: 2, seconds: 1 })).toBe(1)
      expect(c.keys.scale!.map(k => [+k.t.toFixed(2), +k.v.toFixed(2)])).toEqual([[3.65, 1], [4, 2], [5, 2], [5.46, 1]])
      for (let t = 2; t < 12; t += 0.03) { const s = at(p, 'scale', t), x = at(p, 'x', t), y = at(p, 'y', t); expect(x - 960 * s).toBeLessThan(0.01); expect(x + 960 * s).toBeGreaterThan(1919.99); expect(y - 540 * s).toBeLessThan(0.01); expect(y + 540 * s).toBeGreaterThan(1079.99) }
      const X = at(p, 'x', 6.5) + (point.x - 960) * 2; if (point.x === 1500) { expect(X).toBe(960 + 120); expect(at(p, 'y', 6.5) + (point.y - 540) * 2).toBe(540) } // as close to the middle as the edge allows
      expect([at(p, 'x', 11), at(p, 'y', 11), at(p, 'scale', 11)]).toEqual([960, 540, 1])
    }
  })
  it('keeps a small clip over the point, and fits the start and the end of a clip', () => {
    const { p, id } = film({ w: 400, h: 300, x: 300, y: 300 }); zoomOn(p, id, 6, { x: 200, y: 250 }, { strength: 2, seconds: 1 }); expect([at(p, 'x', 6.5), at(p, 'y', 6.5)]).toEqual([400, 350])
    const a = film(); zoomOn(a.p, a.id, 2, { x: 0, y: 0 }, { strength: 2, seconds: 1 }); expect([at(a.p, 'scale', 2), at(a.p, 'scale', 2.5), at(a.p, 'scale', 8)]).toEqual([1, 2, 1])
    const b = film(); zoomOn(b.p, b.id, 11.95, { x: 0, y: 0 }, { strength: 2, seconds: 1 }); expect(at(b.p, 'scale', 11.97)).toBe(2)
  })
  it('works over a slow motion and over an older zoom', () => {
    const { p, id } = film(), one = film(), s = slowMotion(p, id, 6, { speed: 0.3, seconds: 1.5 })!, mid = findClip(p, s)!.clip, t = mid.start + mid.duration / 2, long = structuredClone(one.p)
    expect(zoomOn(p, s, t, { x: 1500, y: 300 }, { strength: 2, seconds: 1.5 })).toBeGreaterThan(3); row(long)[0].duration = 30; zoomOn(long, one.id, t, { x: 1500, y: 300 }, { strength: 2, seconds: 1.5 })
    for (let q = 2; q < 11; q += 0.037) for (const k of ['x', 'y', 'scale'] as const) expect(Math.abs(at(p, k, q) - at(long, k, q))).toBeLessThan(k === 'scale' ? 0.02 : 12)
    const z = film(); zoomOn(z.p, z.id, 4, { x: 0, y: 0 }, { strength: 2, seconds: 0.5 }); const first = structuredClone(z.p); zoomOn(z.p, z.id, 9, { x: 1900, y: 0 }, { strength: 3, seconds: 1 })
    expect(z.c.keys.scale).toHaveLength(8); for (let q = 2; q < 6; q += 0.05) expect(at(z.p, 'x', q)).toBeCloseTo(at(first, 'x', q)); expect(at(z.p, 'scale', 9.5)).toBe(3)
  })
  it('puts a key anywhere without changing the movement', () => {
    const { c } = film(); setKey(c, 'x', 0, 0, 'out'); setKey(c, 'x', 2, 100, 'hold'); setKey(c, 'x', 3, 50, 'back'); setKey(c, 'x', 4, 0)
    for (const t of [0.7, 2.5, 3.3, 5, 0]) { const n = { ...c, keys: { x: keyAt(c.keys.x!, t) } }; for (let q = 0; q < 5; q += 0.021) expect(Math.abs(valueAt(n, 'x', q) - valueAt(c, 'x', q))).toBeLessThan(0.6) }
  })
})

describe('green screen, mask and camera', () => {
  it('checks what comes from files and agents, and old projects stay as they were', () => {
    const p = newProject(), c = newClip('video', p), n = patchClip(c, { chroma: { color: 'red', tolerance: 7 }, mask: { kind: 'star', w: -3, feather: 'x' } })
    expect(n.chroma).toEqual({ color: '#00b140', tolerance: 1, softness: 0.15, spill: 0.6 }); expect(n.mask).toMatchObject({ kind: 'circle', w: 0.05, feather: 0 })
    expect(patchClip(n, { mask: { x: 0.2 } }).mask).toMatchObject({ kind: 'circle', x: 0.2, w: 0.05 }); const off = patchClip(n, { mask: null, chroma: null }); expect('mask' in off || 'chroma' in off).toBe(false); expect(patchClip(n, { x: 3 }).chroma).toEqual(n.chroma)
    expect(Object.keys(patchClip(c, {}))).toEqual(Object.keys(patchClip(c, {})).filter(k => !['chroma', 'mask', 'freeze'].includes(k))); expect(patchClip(newClip('text', p), { mask: {}, chroma: {}, freeze: true })).not.toHaveProperty('mask')
  })
  it('puts the camera in every corner, inside the canvas', () => {
    for (const [width, height] of [[1920, 1080], [1080, 1920], [1080, 1080]]) for (const corner of CORNERS) for (const shape of ['circle', 'rect', 'none'] as const) {
      const p = newProject({ width, height }), c = insertClip(p, newClip('video', p)); setKey(c, 'x', 0, 5); expect(cameraIn(p, c.id, corner, shape)).toBe(true)
      expect(c.x - c.w / 2).toBeGreaterThanOrEqual(0); expect(c.x + c.w / 2).toBeLessThanOrEqual(width); expect(c.y - c.h / 2).toBeGreaterThanOrEqual(0); expect(c.y + c.h / 2).toBeLessThanOrEqual(height)
      expect(c.x < width / 2).toBe(corner.endsWith('left')); expect(c.y < height / 2).toBe(corner.startsWith('top')); expect(c.mask?.kind).toBe(shape === 'none' ? undefined : shape); expect(c.keys.x).toBeUndefined()
    }
  })
  it('lifts a camera that is under the gameplay', () => {
    const p = newProject(), cam = insertClip(p, newClip('video', p, { duration: 5 })), game = insertClip(p, newClip('video', p, { duration: 5 })); cameraIn(p, cam.id, 'top-left', 'circle')
    const layer = (id: string) => p.tracks.findIndex(t => t.clips.some(c => c.id === id)); expect(layer(cam.id)).toBeGreaterThan(layer(game.id))
  })
  it('goes to another size whole, without a blurred copy of the camera', () => {
    const p = newProject(), cam = insertClip(p, newClip('video', p, { asset: 'user:cam', duration: 5, chroma: { color: '#00ff00', tolerance: 0.3, softness: 0.1, spill: 0.5 } })); cam.mask = { kind: 'rect', x: 0.5, y: 0.5, w: 0.5, h: 0.5, radius: 0.2, feather: 20 }
    const n = toFormat(p, { assets: [], heroes: [] }, () => ({ w: 1920, h: 1080 }), 1080, 1920), list = n.tracks.flatMap(t => t.clips)
    expect(list).toHaveLength(1); expect(list[0].mask!.feather).toBeCloseTo(11.25); expect(list[0].chroma!.color).toBe('#00ff00')
    const q = newProject(); insertClip(q, newClip('video', q, { mask: { ...cam.mask!, feather: 10 } })); resizeProject(q, 960, 540); expect(q.tracks[0].clips[0].mask!.feather).toBe(5)
  })
})
