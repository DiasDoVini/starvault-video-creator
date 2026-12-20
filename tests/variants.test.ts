import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { clipEnd, insertClip, newClip, newProject, patchClip, readProject, setKey, structuredCloneSafe } from '../src/model/ops'
import { TEMPLATES, applyTemplate, samplesPt } from '../src/model/templates'
import type { Asset, Project } from '../src/model/types'
import { copyName, croppedFootage, otherFormats, otherLanguage, toFormat, toLanguage } from '../src/model/variants'

const kit = JSON.parse(readFileSync('public/kit/manifest.json', 'utf8')), lib = { assets: kit.assets as Asset[], heroes: kit.heroes }
const look = (ref?: string) => lib.assets.find(a => `kit:${a.id}` === ref), all = (p: Project) => p.tracks.flatMap(t => t.clips), words = (p: Project) => all(p).flatMap(c => (c.text ? [c.text.text] : []))
const footage = (p: Project, start = 0, extra = {}) => insertClip(p, newClip('video', p, { asset: 'kit:jumppad', start, duration: 3, ...extra }), p.tracks.find(t => t.kind === 'visual')!.id)
const frozen = (p: Project) => { const was = JSON.stringify(p); return () => expect(JSON.stringify(p)).toBe(was) }
const item = (id: string) => lib.assets.find(a => a.id === id)!.item!

describe('other sizes', () => {
  it('offers the other presets of the same kind', () => {
    expect(otherFormats(newProject()).map(f => f.id)).toEqual(['vertical', 'square'])
    expect(otherFormats(newProject({ kind: 'image', width: 1280, height: 720 })).map(f => f.id)).toEqual(['post', 'cover', 'banner'])
  })
  it('shows footage whole over a blurred, silent copy of itself', () => {
    const p = newProject(), a = footage(p, 0, { in: 2, speed: 1.5 }), b = footage(p, 3, { transition: { type: 'clash', dur: 0.5 } }); setKey(a, 'scale', 0, 1); setKey(a, 'scale', 2, 1.3)
    const before = frozen(p), v = toFormat(p, lib, look, 1080, 1920), t = v.tracks.findIndex(t => t.clips.some(c => c.id === a.id)), [back, front] = [v.tracks[t - 1].clips, v.tracks[t].clips]
    before()
    expect([v.width, v.height]).toEqual([1080, 1920]); expect(front.map(c => [c.id, c.fit, c.w, c.h])).toEqual([[a.id, 'contain', 1080, 1920], [b.id, 'contain', 1080, 1920]])
    expect(back.map(c => [c.start, c.duration, c.in, c.speed, c.asset, c.fit, c.volume])).toEqual(front.map(c => [c.start, c.duration, c.in, c.speed, c.asset, 'cover', 0]))
    expect(back.every(c => c.filters.blur > 20 && c.filters.brightness < 0.6 && !c.keys.scale)).toBe(true); expect(back[1].transition.type).toBe('fade'); expect(v.tracks[t - 1].muted).toBe(true); expect(front[0].keys.scale).toHaveLength(2)
    expect(new Set(all(v).map(c => c.id)).size).toBe(all(v).length); expect(readProject(structuredCloneSafe(v)).tracks).toEqual(structuredCloneSafe(v.tracks))
  })
  it('crops when asked, and never doubles what already fits', () => {
    const p = newProject(); footage(p)
    expect(all(toFormat(p, lib, look, 1080, 1920, 'crop')).map(c => c.fit)).toEqual(['cover'])
    const tall = toFormat(p, lib, look, 1080, 1920), wide = toFormat(tall, lib, look, 1920, 1080)
    expect(all(wide)).toHaveLength(2) // the copy of a copy does not get a second background
    expect(croppedFootage(newProject(), look, 1080, 1920)).toEqual([])
    const v = newProject({ width: 1080, height: 1920 }); footage(v, 0, { panX: 0.8 }); expect(croppedFootage(v, look, 1080, 1080)).toEqual([]); expect(all(toFormat(v, lib, look, 1080, 1080))[0].panX).toBe(0.8)
  })
  it('leaves overlays, cutouts, unknown media and scene backgrounds alone', () => {
    const p = newProject(); footage(p, 0, { blend: 'screen' }); footage(p, 3, { asset: 'user:gone' }); insertClip(p, newClip('image', p, { asset: 'kit:render-mars', start: 6 })); applyTemplate(p, lib, 'end', 10)
    expect(croppedFootage(p, look, 1080, 1920)).toEqual([])
  })
  for (const t of TEMPLATES) for (const [from, to] of [[[1920, 1080], [1080, 1920]], [[1080, 1920], [1920, 1080]], [[1080, 1920], [1080, 1080]]]) it(`lays out ${t.id} again from ${from.join('×')} to ${to.join('×')}`, () => {
    const p = newProject({ width: from[0], height: from[1], kind: t.for === 'image' ? 'image' : 'video' }), q = newProject({ width: to[0], height: to[1], kind: p.kind }); applyTemplate(p, lib, t.id, 2); applyTemplate(q, lib, t.id, 2)
    const same = frozen(p), v = toFormat(p, lib, look, to[0], to[1]), place = (x: Project) => all(x).filter(c => c.type !== 'audio').map(c => [c.type, c.text?.text ?? c.asset ?? '', Math.round(c.x), Math.round(c.y), Math.round(c.w), Math.round(c.text?.size ?? c.h)].join()).sort()
    same(); if (t.id !== 'tier-list') expect(place(v)).toEqual(place(q)) // a tier list keeps all its heroes instead
    expect(all(v).filter(c => c.type === 'image').length).toBeGreaterThanOrEqual(all(p).filter(c => c.type === 'image').length)
    for (const k of v.tracks) for (let i = 1; i < k.clips.length; i++) expect(k.clips[i].start).toBeGreaterThanOrEqual(clipEnd(k.clips[i - 1]) - 1e-3)
  })
  it('keeps what the person changed in a scene', () => {
    const p = newProject(); applyTemplate(p, lib, 'hero-intro', 0, { hero: 'mars' }); const label = all(p).find(c => c.text?.text === 'Hero guide')!; label.text!.text = 'My guide to Mars'; label.text!.color = '#ff0000'; label.y -= 100; label.start += 0.5; label.duration -= 0.5
    const v = all(toFormat(p, lib, look, 1080, 1920)), l = v.find(c => c.id === label.id)!, q = newProject({ width: 1080, height: 1920 }); applyTemplate(q, lib, 'hero-intro', 0, { hero: 'mars' }); const fresh = all(q).find(c => c.text?.text === 'Hero guide')!
    expect([l.text!.text, l.text!.color, l.start]).toEqual(['My guide to Mars', '#ff0000', label.start]); expect(l.x).toBeCloseTo(540); expect(l.y).toBeCloseTo(fresh.y - 100 * (1920 / 1080), 0)
    expect(v.find(c => c.asset === 'kit:render-mars')!.x).toBeCloseTo(540)
    const moved = newProject(); applyTemplate(moved, lib, 'versus', 0); for (const [i, c] of all(moved).entries()) c.x += i * 7; expect(all(toFormat(moved, lib, look, 1080, 1920))).toHaveLength(all(moved).length)
  })
  it('keeps captions readable and inside the frame', () => {
    const p = newProject(); const c = insertClip(p, patchClip(newClip('text', p), { w: 1651, y: 929, text: { text: 'A normal sentence from the subtitles', font: 'Saira', size: 58, upper: false } }))
    const v = all(toFormat(p, lib, look, 1080, 1920))[0]; expect(v.text!.size).toBeGreaterThan(48); expect(v.x - v.w / 2).toBeGreaterThanOrEqual(0); expect(v.x + v.w / 2).toBeLessThanOrEqual(1080); expect(c.text!.size).toBe(58)
    const back = all(toFormat(toFormat(p, lib, look, 1080, 1920), lib, look, 1920, 1080))[0]; expect(back.text!.size).toBeGreaterThan(48); expect(back.y).toBeLessThan(1060)
    const stack = newProject({ width: 1080, height: 1920 }); for (const [y, text] of [[400, 'First line'], [520, 'Second line']] as const) insertClip(stack, patchClip(newClip('text', stack), { w: 1000, y, text: { text, size: 110 } })); const [l1, l2] = all(toFormat(stack, lib, look, 1920, 1080)); expect(l2.y - l1.y).toBeGreaterThan((l1.text!.size + l2.text!.size) * 0.45) // stacked lines do not run into each other
    const side = insertClip(p, patchClip(newClip('text', p), { x: 1500, w: 700, text: { text: 'Right side', size: 120 } })), s = all(toFormat(p, lib, look, 1080, 1920)).find(x => x.id === side.id)!; expect(s.x + s.w / 2).toBeLessThanOrEqual(1080)
    // words on a plate stay the size of the plate
    insertClip(p, newClip('shape', p, { x: 1500, w: 720, h: 200 })); const k = all(toFormat(p, lib, look, 1080, 1920)).find(x => x.id === side.id)!; expect(k.text!.size).toBeCloseTo(120 * 0.5625, 1)
  })
  it('names copies without piling up', () => { expect(copyName('Match 3', 'Square video')).toBe('Match 3 (Square video)'); expect(copyName('Match 3 (Square video)', 'Short vertical')).toBe('Match 3 (Short vertical)'); expect(copyName('x'.repeat(200), 'Post')).toHaveLength(120) })
})

describe('the other language', () => {
  for (const t of TEMPLATES) it(`${t.id} goes to Portuguese and back`, () => {
    const p = newProject({ kind: t.for === 'image' ? 'image' : 'video' }), q = newProject({ kind: p.kind }); applyTemplate(p, lib, t.id); applyTemplate(q, lib, t.id, 0, samplesPt(t.id))
    const same = frozen(p), pt = toLanguage(p, lib, 'pt'), en = toLanguage(pt.project, lib, 'en'); same()
    expect(words(pt.project)).toEqual(words(q)); expect(words(en.project)).toEqual(words(p)); expect([pt.left, en.left]).toEqual([[], []]); expect(toLanguage(q, lib, 'pt')).toMatchObject({ changed: 0, left: [] })
    const sizes = (x: Project) => all(x).map(c => Math.round(c.text?.size ?? 0)); expect(sizes(en.project)).toEqual(sizes(p))
  })
  it('keeps what the person wrote and says how much is left', () => {
    const p = newProject(); applyTemplate(p, lib, 'hook', 0, { line1: 'My own words' }); applyTemplate(p, lib, 'item', 4, { item: 'item-berserk' }); applyTemplate(p, lib, 'lower-third', 9); all(p).find(c => c.text?.text === 'Shotcaller')!.text!.text = 'Team captain'
    for (const text of ['@vini', 'VS', '12 · 4', 'Mars', 'Typed by hand']) insertClip(p, patchClip(newClip('text', p, { start: 20 }), { text }))
    const r = toLanguage(p, lib, 'pt'), w = words(r.project)
    expect(r.left.map(l => l.text)).toEqual(['My own words', 'Team captain', 'Typed by hand']); expect(w).toEqual(expect.arrayContaining(['chega em você', 'João Silva', item('item-berserk').textPt, 'Ataque · 1.500', '@vini'])); expect(r.changed).toBe(4)
  })
  it('translates official texts that were added on their own', () => {
    const p = newProject(); insertClip(p, patchClip(newClip('text', p, { name: item('item-haste').text.slice(0, 40) }), { text: item('item-haste').text })); insertClip(p, newClip('video', p, { asset: 'kit:jumppad', name: 'Jump pad launch' }))
    const r = toLanguage(p, lib, 'pt').project; expect(words(r)).toEqual([item('item-haste').textPt]); expect(all(r).map(c => c.name).sort()).toEqual([item('item-haste').textPt.slice(0, 40), 'Salto no jump pad'].sort())
    expect(otherLanguage(p, lib, 'en')).toBe('pt'); expect(otherLanguage(r, lib, 'pt')).toBe('en'); expect(otherLanguage(newProject(), lib, 'pt')).toBe('pt')
  })
  it('survives a scene whose hero no longer exists', () => { const p = newProject(); applyTemplate(p, lib, 'hero-intro'); for (const c of all(p)) c.tpl!.v = { ...c.tpl!.v, hero: 'nobody' }; expect(words(toLanguage(p, lib, 'pt').project)).toContain('Guia de herói'); expect(all(toFormat(p, lib, look, 1080, 1920)).length).toBe(all(p).length) })
})
