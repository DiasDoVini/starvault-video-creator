import { colorMatrix } from '../src/engine/filters'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { clipEnd, dropClip, findClip, insertClip, moveClips, newClip, newProject, parseSrt, patchClip, projectDuration, readProject, removeClips, resizeProject, sampleKeys, setKey, setSpeed, splitClip, trimClip, valueAt } from '../src/model/ops'
import { drawFrame } from '../src/engine/render'
import { TEMPLATES, applyTemplate, updateScene } from '../src/model/templates'
import type { Clip, Project } from '../src/model/types'

const kit = JSON.parse(readFileSync('public/kit/manifest.json', 'utf8'))
const row = (...spans: [number, number][]) => { const p = newProject(), t = p.tracks[0]; const ids = spans.map(([start, duration]) => insertClip(p, newClip('shape', p, { start, duration }), t.id).id); return { p, t, ids } }
const order = (p: Project) => p.tracks[0].clips.map(c => [c.start, c.duration])
const noOverlap = (p: Project) => { for (const t of p.tracks) for (let i = 1; i < t.clips.length; i++) expect(t.clips[i].start).toBeGreaterThanOrEqual(clipEnd(t.clips[i - 1]) - 1e-3) }

describe('timeline', () => {
  it('splits a clip without changing what plays', () => {
    const p = newProject(), c = insertClip(p, newClip('video', p, { start: 2, duration: 6, in: 1, speed: 2 }), p.tracks[0].id)
    setKey(c, 'x', 0, 0, 'linear'); setKey(c, 'x', 6, 600)
    const r = findClip(p, splitClip(p, c.id, 4)!)!.clip
    expect([c.duration, r.start, r.duration, r.in]).toEqual([2, 4, 4, 5])
    expect(valueAt(r, 'x', 0)).toBeCloseTo(200); expect(valueAt(r, 'x', 4)).toBe(600)
    expect(splitClip(p, c.id, 2)).toBeNull()
  })
  it('never overlaps clips when inserting or moving', () => {
    const { p, t, ids } = row([0, 2], [3, 2])
    insertClip(p, newClip('shape', p, { start: 1, duration: 1 }), t.id); noOverlap(p)
    moveClips(p, [ids[0]], 2.5); noOverlap(p)
    expect(moveClips(p, ids, -100) || true).toBe(true); noOverlap(p)
    expect(Math.min(...t.clips.map(c => c.start))).toBeGreaterThanOrEqual(0)
  })
  it('reorders a run of clips by dropping one over another', () => {
    const { p, t, ids } = row([0, 2], [2, 3], [5, 4])
    dropClip(p, ids[2], t.id, 0.2, 0.5)
    expect(p.tracks[0].clips.map(c => c.id)).toEqual([ids[2], ids[0], ids[1]])
    expect(order(p)).toEqual([[0, 4], [4, 2], [6, 3]])
    dropClip(p, ids[2], t.id, 7, 8.5)
    expect(p.tracks[0].clips.map(c => c.id)).toEqual([ids[0], ids[1], ids[2]]); noOverlap(p)
    expect(projectDuration(p)).toBeCloseTo(9)
  })
  it('trims inside the source and the neighbours', () => {
    const p = newProject(), t = p.tracks[0].id, a = insertClip(p, newClip('video', p, { start: 0, duration: 3 }), t), b = insertClip(p, newClip('video', p, { start: 5, duration: 3, in: 1 }), t)
    trimClip(p, a.id, 'end', 99, 10); expect(clipEnd(a)).toBe(5)
    trimClip(p, b.id, 'start', 0, 10); expect([b.start, b.in, b.duration]).toEqual([5, 1, 3])
    trimClip(p, a.id, 'end', 2, 10); trimClip(p, b.id, 'start', 0, 10); expect([b.start, b.in, b.duration]).toEqual([4, 0, 4])
    trimClip(p, b.id, 'end', 99, 6); expect(b.duration).toBe(6)
  })
  it('keeps the source range when the speed changes and pushes what follows', () => {
    const { p, ids } = row([0, 4], [4, 2]); setSpeed(p, ids[0], 0.5)
    expect(order(p)).toEqual([[0, 8], [8, 2]]); setSpeed(p, ids[0], 2); expect(order(p)).toEqual([[0, 2], [2, 2]])
  })
  it('closes the gap when asked', () => { const { p, ids } = row([0, 2], [2, 3], [5, 1]); removeClips(p, [ids[1]], true); expect(order(p)).toEqual([[0, 2], [2, 1]]) })
  it('samples keyframes', () => { expect(sampleKeys([{ t: 0, v: 0, ease: 'linear' }, { t: 2, v: 10 }], 1)).toBe(5); expect(sampleKeys([{ t: 0, v: 0, ease: 'hold' }, { t: 2, v: 10 }], 1.9)).toBe(0) })
})

describe('untrusted data', () => {
  it('cleans a hostile project', () => {
    const p = readProject({ id: '../x', name: 5, width: 1e9, height: 'a', fps: -3, tracks: [{ kind: 'visual', clips: [{ id: 'a', type: 'video', asset: 'https://evil.example/x', start: NaN, duration: -4, opacity: 9, filters: { blur: 'x' }, keys: { x: [{ t: 'no', v: 1 }], constructor: [] }, tpl: { id: 'hook', i: 1, v: { a: 'b', c: 4 } } }, { id: 'a', type: 'audio' }, null] }, 7] })
    const c = p.tracks[0].clips[0]
    expect(p.id).not.toContain('/'); expect([p.width, p.height, p.fps]).toEqual([7680, 1080, 1])
    expect(c.asset).toBeUndefined(); expect(c.start).toBe(0); expect(c.duration).toBeGreaterThan(0); expect(c.opacity).toBe(1); expect(c.keys).toEqual({}); expect(c.tpl!.v).toEqual({ a: 'b' })
    expect(p.tracks[0].clips).toHaveLength(2)
    expect(() => readProject('x')).toThrow()
  })
  it('survives a round trip', () => { const p = newProject(); applyTemplate(p, { assets: kit.assets, heroes: kit.heroes }, 'versus'); expect(readProject(JSON.parse(JSON.stringify(p))).tracks).toEqual(JSON.parse(JSON.stringify(p.tracks))) })
  it('ignores unknown fields and bad values in a patch', () => { const p = newProject(), c = patchClip(newClip('text', p), { text: { size: 'big', color: 'url(x)' }, evil: 1, scale: 2 }) as Clip & { evil?: number }; expect(c.evil).toBeUndefined(); expect(c.text!.color).toBe('#ffffff'); expect(c.scale).toBe(2) })
})

describe('templates', () => {
  const lib = { assets: kit.assets, heroes: kit.heroes }
  for (const t of TEMPLATES) for (const [w, h] of [[1920, 1080], [1080, 1920], [1080, 1080]]) it(`${t.id} at ${w}×${h}`, () => {
    const p = newProject({ width: w, height: h, kind: t.for === 'image' ? 'image' : 'video' }), ids = applyTemplate(p, lib, t.id, 2)
    expect(ids.length).toBeGreaterThan(0); noOverlap(p)
    for (const c of p.tracks.flatMap(x => x.clips)) if (c.asset) expect(kit.assets.some((a: { id: string }) => `kit:${a.id}` === c.asset), c.asset).toBe(true)
  })
  it('changes the hero of a scene and keeps manual changes', () => {
    const p = newProject(), ids = applyTemplate(p, lib, 'hero-intro', 1, { hero: 'mars' }), all = () => p.tracks.flatMap(t => t.clips), g = all()[0].group!
    const label = all().find(c => c.text?.text === 'Hero guide')!; label.text!.text = 'Meu guia'; label.x = 123
    const after = updateScene(p, lib, g, { hero: 'jones' })
    expect(after).toHaveLength(ids.length); expect(label.text!.text).toBe('Meu guia'); expect(label.x).toBe(123)
    expect(all().some(c => c.asset === 'kit:render-jones')).toBe(true); expect(all().some(c => c.asset === 'kit:render-mars')).toBe(false)
    updateScene(p, lib, g, { hero: 'artheya' }) // two skills, so the scene is rebuilt
    expect(all().some(c => c.asset === 'kit:render-artheya')).toBe(true); expect(all().some(c => c.text?.text === 'Meu guia')).toBe(true); noOverlap(p)
  })
  it('opens scenes made with the old item ids and swaps them', () => {
    const p = newProject(); applyTemplate(p, lib, 'item', 0, { item: 'item-close-target', text: 'Meu texto' })
    const all = () => p.tracks.flatMap(t => t.clips), img = all().find(c => c.type === 'image')!
    expect(img.asset).toBe('kit:item-near-attack-inc')
    for (const c of all()) c.tpl!.v = { ...c.tpl!.v, item: 'item-close-target' }
    img.asset = 'kit:item-close-target'; const g = img.group!
    updateScene(p, lib, g, { item: 'item-vampirism' })
    expect(all().find(c => c.type === 'image')!.asset).toBe('kit:item-vampirism'); expect(all().some(c => c.text?.text === 'Meu texto')).toBe(true)
  })
  it('writes the official description, in the language of the scene', () => {
    const p = newProject(), words = () => p.tracks.flatMap(t => t.clips).map(c => c.text?.text), item = (id: string) => kit.assets.find((a: { id: string }) => a.id === id).item
    applyTemplate(p, lib, 'item', 0, { item: 'Desperado', lang: 'pt' }); expect(words()).toContain(item('item-desperado').textPt)
    updateScene(p, lib, p.tracks[0].clips[0].group!, { item: 'item-berserk' }); expect(words()).toContain(item('item-berserk').textPt); expect(words()).not.toContain(item('item-desperado').textPt)
    const q = newProject(); applyTemplate(q, lib, 'item', 0, { item: 'item-haste' }); expect(q.tracks.flatMap(t => t.clips).map(c => c.text?.text)).toContain(item('item-haste').text)
  })
  it('keeps every id the library ever had', () => {
    const ids = new Set(kit.assets.flatMap((a: { id: string; was?: string[] }) => [a.id, ...(a.was ?? [])]))
    for (const id of ['slowdown', 'distant-target', 'close-target', 'respawn-artefact', 'haste-artefact', 'vitality-artefact', 'shield-path', 'vampire-shield', 'stun-shard', 'silence-glyph', 'beacon-of-unity', 'cyber-vision', 'upgrade-slot-blue']) expect(ids.has(`item-${id}`), id).toBe(true)
    expect(ids.size).toBe(kit.assets.length + 8); expect(kit.assets.filter((a: { item?: unknown }) => a.item)).toHaveLength(39)
  })
  it('names the choices when a hero or item is unknown', () => { const p = newProject(); expect(() => applyTemplate(p, lib, 'versus', 0, { hero: 'nobody' })).toThrow(/jones/); expect(() => applyTemplate(p, lib, 'item', 0, { item: 'nope' })).toThrow(/item/i); expect(applyTemplate(p, lib, 'item', 0, { item: 'Phoenix Stone' }).length).toBeGreaterThan(0) })
})

it('keeps the layout when the format changes', () => {
  const p = newProject(); insertClip(p, newClip('video', p, { start: 0 }), p.tracks[0].id); const t = insertClip(p, newClip('text', p, { start: 0, y: 100 }))
  resizeProject(p, 1080, 1920)
  const v = p.tracks[0].clips[0]; expect([v.w, v.h, v.x, v.y]).toEqual([1080, 1920, 540, 960]); expect(t.y).toBeCloseTo(177.8, 0); expect(t.x).toBe(540)
})
it('reads SRT', () => expect(parseSrt('1\r\n00:00:01,500 --> 00:00:03,000\r\n<i>Oi</i>\r\n\r\n2\n00:01:00.5 --> 00:01:02.000\na\nb\n\nbad')).toEqual([{ start: 1.5, end: 3, text: 'Oi' }, { start: 60.5, end: 62, text: 'a\nb' }]))
it('draws entrances and transitions as finished in an image, where time stands still', () => {
  const drawn = (kind: 'image' | 'video') => {
    const p = newProject({ kind }); insertClip(p, newClip('shape', p, { start: 0, duration: 1, animIn: { type: 'fade', dur: 0.4 }, transition: { type: 'fade', dur: 0.4 } }))
    let fills = 0
    const ctx = new Proxy({ globalAlpha: 1 } as Record<string, unknown>, { get: (o, k) => k === 'fill' ? () => { fills++ } : k in o ? o[k as string] : () => ({ a: 1, b: 0, c: 0, d: 1, addColorStop() {} }), set: (o, k, v) => { o[k as string] = v; return true } })
    drawFrame(ctx as never, p, 0, () => null); return fills
  }
  expect(drawn('image')).toBeGreaterThan(0); expect(drawn('video')).toBe(0)
})

it('the colour filters for browsers without canvas filters follow the CSS definitions', () => {
  const plain = { brightness: 1, contrast: 1, saturation: 1, hue: 0 }, on = (f: Partial<typeof plain>, c: number[]) => { const m = colorMatrix({ ...plain, ...f }); return [0, 1, 2].map(r => +(m[r * 4] * c[0] + m[r * 4 + 1] * c[1] + m[r * 4 + 2] * c[2] + m[r * 4 + 3]).toFixed(3)) }
  expect(on({}, [0.2, 0.5, 0.9])).toEqual([0.2, 0.5, 0.9])
  expect(on({ brightness: 0.5 }, [0.2, 0.5, 0.9])).toEqual([0.1, 0.25, 0.45])
  expect(on({ contrast: 2 }, [0.5, 0.25, 0.75])).toEqual([0.5, 0, 1])
  expect(new Set(on({ saturation: 0 }, [1, 0, 0]))).toEqual(new Set([0.213]))
  expect(on({ hue: 360 }, [0.2, 0.5, 0.9])).toEqual([0.2, 0.5, 0.9])
})
