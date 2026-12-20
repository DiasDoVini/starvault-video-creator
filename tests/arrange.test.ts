import { describe, expect, it } from 'vitest'
import { findClip, insertClip, newClip, newProject, setKey } from '../src/model/ops'
import type { Project } from '../src/model/types'
import { align, around, boxOf, caught, distribute, group, mates, ungroup, units, wholeGroup } from '../src/ui/arrange'
import { keepIn, seen, zoomAt, ZOOM } from '../src/ui/view'

/** An image project with one shape per layer. */
const scene = (...at: [number, number, number, number][]) => { const p = newProject({ kind: 'image', width: 1000, height: 500 }); return { p, ids: at.map(([x, y, w, h]) => insertClip(p, newClip('shape', p, { x, y, w, h })).id) } }
const edges = (p: Project, id: string) => { const c = findClip(p, id)!.clip, a = around([boxOf(c, 0)]); return [a.l, a.t, a.r, a.b].map(n => Math.round(n * 100) / 100 + 0) }

describe('several items', () => {
  it('lines items up with each other and with the canvas', () => {
    const { p, ids } = scene([100, 100, 100, 50], [400, 200, 200, 100], [700, 300, 50, 50])
    align(p, ids, 'left', 'selection', 0); expect(ids.map(i => edges(p, i)[0])).toEqual([50, 50, 50])
    align(p, ids, 'bottom', 'selection', 0); expect(ids.map(i => edges(p, i)[3])).toEqual([325, 325, 325])
    align(p, ids, 'right', 'canvas', 0); expect(ids.map(i => edges(p, i)[2])).toEqual([1000, 1000, 1000])
    align(p, ids, 'middle', 'canvas', 0); expect(ids.map(i => findClip(p, i)!.clip.y)).toEqual([250, 250, 250])
  })
  it('uses the turned and scaled size, and moves keyframes along', () => {
    const { p, ids } = scene([300, 250, 200, 100], [600, 250, 100, 100]), c = findClip(p, ids[0])!.clip
    c.rotation = 90; c.scale = 2; setKey(c, 'x', 0, 300); setKey(c, 'x', 1, 500)
    align(p, ids, 'left', 'canvas', 0); expect(edges(p, ids[0])[0]).toBe(0); expect(c.keys.x!.map(k => k.v)).toEqual([100, 300])
  })
  it('leaves the same space between items, whatever their size', () => {
    const { p, ids } = scene([50, 100, 100, 10], [180, 100, 40, 10], [900, 100, 200, 10], [300, 100, 60, 10])
    distribute(p, ids, 'x', 0); const s = ids.map(i => edges(p, i)).sort((a, b) => a[0] - b[0]), gaps = s.slice(1).map((e, i) => e[0] - s[i][2])
    expect(gaps[1]).toBeCloseTo(gaps[0], 1); expect(gaps[2]).toBeCloseTo(gaps[0], 1); expect(s[0][0]).toBe(0); expect(s[3][2]).toBe(1000)
    const two = scene([50, 0, 10, 10], [500, 0, 10, 10]), was = JSON.stringify(two.p); distribute(two.p, two.ids, 'x', 0); expect(JSON.stringify(two.p)).toBe(was)
  })
  it('keeps a group together and leaves locked layers alone', () => {
    const { p, ids } = scene([100, 100, 100, 100], [300, 100, 100, 100], [600, 300, 100, 100])
    group(p, ids.slice(0, 2)); expect(wholeGroup(p, ids.slice(0, 2))).toBe(true); expect(mates(p, ids[0]).sort()).toEqual(ids.slice(0, 2).sort()); expect(units(p, ids, 0)).toHaveLength(2)
    align(p, ids, 'right', 'selection', 0); expect(ids.map(i => edges(p, i)[2])).toEqual([450, 650, 650])
    align(p, ids.slice(0, 2), 'left', 'canvas', 0); expect(ids.slice(0, 2).map(i => edges(p, i)[0])).toEqual([0, 200])
    align(p, ids.slice(0, 2), 'left', 'selection', 0); expect(ids.slice(0, 2).map(i => edges(p, i)[0])).toEqual([0, 0])
    ungroup(p, [ids[0]]); expect(units(p, ids, 0)).toHaveLength(3); expect(mates(p, ids[0])).toEqual([ids[0]])
    findClip(p, ids[2])!.track.locked = true; align(p, ids, 'top', 'canvas', 0); expect(ids.map(i => edges(p, i)[1])).toEqual([0, 0, 250])
  })
  it('turns scene pieces into ordinary items when they join another group', () => {
    const { p, ids } = scene([100, 100, 100, 100], [300, 100, 100, 100]), c = findClip(p, ids[0])!.clip
    c.group = 'scene'; c.tpl = { id: 'x', i: 0, v: {} }; expect(mates(p, ids[0])).toEqual([ids[0]])
    group(p, ids); expect(c.tpl).toBeUndefined(); expect(findClip(p, ids[1])!.clip.group).toBe(c.group); expect(c.group).not.toBe('scene')
  })
  it('picks with a rectangle what it touches, not what lies behind it', () => {
    const box = (x: number, y: number, w: number, h: number, r = 0) => ({ x, y, w, h, r, s: 1 }), m = { l: 100, t: 100, r: 200, b: 200 }
    expect(caught(box(210, 150, 50, 50), m, 1000, 500)).toBe(true); expect(caught(box(260, 150, 50, 50), m, 1000, 500)).toBe(false)
    expect(caught(box(150, 150, 400, 400), m, 1000, 500)).toBe(false); expect(caught(box(500, 250, 1000, 500), m, 1000, 500)).toBe(false)
    expect(caught(box(500, 250, 1000, 500), { l: -10, t: -10, r: 1010, b: 510 }, 1000, 500)).toBe(true)
    expect(caught(box(260, 260, 100, 100), m, 1000, 500)).toBe(false); expect(caught(box(250, 250, 200, 4, 45), m, 1000, 500)).toBe(true); expect(caught(box(250, 250, 200, 4, -45), m, 1000, 500)).toBe(false)
  })
})

describe('preview zoom', () => {
  const room = { w: 800, h: 450, W: 800, H: 600 }
  it('keeps what is under the pointer in place', () => {
    const v = zoomAt({ z: 1, x: 0, y: 0 }, 4, 200, -100, room); expect([v.x, v.y]).toEqual([-600, 300])
    const u = zoomAt(v, 2, 200, -100, room); expect([u.x, u.y]).toEqual([-200, 100])
  })
  it('never loses the canvas, and fitted means centred', () => {
    expect(keepIn({ z: 2, x: 9999, y: -9999 }, room)).toEqual({ z: 2, x: 448, y: -198 }); expect(keepIn({ z: 0.8, x: 50, y: 50 }, room)).toEqual({ z: 0.8, x: 0, y: 0 }); expect(keepIn({ z: 99, x: 0, y: 0 }, room).z).toBe(ZOOM.max)
  })
  it('paints only the part that can be seen', () => {
    expect(seen({ z: 1, x: 0, y: 0 }, room)).toEqual({ x: 0, y: 0, w: 1, h: 1 })
    const s = seen({ z: 4, x: 0, y: 0 }, room); expect(s.w).toBeCloseTo(0.25); expect(s.x).toBeCloseTo(0.375); expect(s.h).toBeCloseTo(1 / 3)
    const e = seen({ z: 4, x: 1200, y: 0 }, room); expect(e.x).toBe(0); expect(e.w).toBeCloseTo(0.25)
  })
})
