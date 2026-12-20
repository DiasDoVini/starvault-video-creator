import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { brandParams, readBrand } from '../src/model/brand'
import { clipEnd, insertClip, newClip, newProject, patchClip, projectDuration, readProject, structuredCloneSafe } from '../src/model/ops'
import { emptySlots, fillSlot, slotAt, slotsOf } from '../src/model/slots'
import { TEMPLATES, applyTemplate, updateScene } from '../src/model/templates'
import { FORMATS, type Asset, type Clip, type Project } from '../src/model/types'
import { toFormat, toLanguage } from '../src/model/variants'
import { VIDEOS, buildVideo, insertVideo, readValues } from '../src/model/videos'

const kit = JSON.parse(readFileSync('public/kit/manifest.json', 'utf8')), lib = { assets: kit.assets as Asset[], heroes: kit.heroes as { id: string; name: string }[] }
const look = (ref?: string) => lib.assets.find(a => `kit:${a.id}` === ref), all = (p: Project) => p.tracks.flatMap(t => t.clips), words = (p: Project) => all(p).flatMap(c => (c.text ? [c.text.text] : []))
const sizes = FORMATS.filter(f => f.kind === 'video'), wide = { width: 1920, height: 1080 }
const overlaps = (p: Project) => p.tracks.flatMap(t => t.clips.filter((c, i) => i && clipEnd(t.clips[i - 1]) > c.start + 1e-3).map(c => `${t.name} ${c.name}`))
/** Moments where nothing but the background would be on screen. */
const holes = (p: Project) => { const end = projectDuration(p), seen = p.tracks.filter(t => t.kind === 'visual').flatMap(t => t.clips); return Array.from({ length: Math.floor(end * 10) }, (_, i) => i / 10 + 0.05).filter(t => t < end && !seen.some(c => c.start <= t && clipEnd(c) > t && c.w >= p.width * 0.98 && c.h >= p.height * 0.98)) }

describe('ready-made videos', () => {
  for (const v of VIDEOS) for (const f of sizes) for (const lang of ['en', 'pt'] as const) it(`builds ${v.id} in ${f.id}, ${lang}`, () => {
    const { project: p, beats } = buildVideo(lib, v.id, { width: f.w, height: f.h, lang })
    expect([p.width, p.height, p.kind]).toEqual([f.w, f.h, 'video']); expect(overlaps(p)).toEqual([]); expect(holes(p)).toEqual([])
    expect(readProject(structuredCloneSafe(p)).tracks).toEqual(structuredCloneSafe(p.tracks)) // it survives being saved
    const end = projectDuration(p); expect(all(p).every(c => c.start >= 0 && c.duration > 0.1)).toBe(true); expect(beats.every(b => b.t < end)).toBe(true); expect(beats.filter(b => b.slot)).toHaveLength(slotsOf(p).length)
    expect(all(p).filter(c => c.asset).every(c => look(c.asset))).toBe(true); expect(all(p).filter(c => c.type === 'video' && !c.loop && c.asset).every(c => c.in + c.duration <= look(c.asset)!.duration! + 0.01)).toBe(true)
    const music = p.tracks.find(t => t.name === 'Music')!; expect(clipEnd(music.clips.at(-1)!)).toBeGreaterThan(end - 0.2); expect(Math.max(...all(p).map(clipEnd))).toBeLessThan(end + 0.01)
    expect(toLanguage(p, lib, lang === 'en' ? 'pt' : 'en').left).toEqual([]) // every word it writes exists in both languages
  })
  it('makes a hero guide of about 30 seconds for every hero', () => {
    for (const h of lib.heroes) {
      const p = buildVideo(lib, 'hero-guide', { ...wide, values: { hero: h.id } }).project, d = projectDuration(p), own = lib.assets.some(a => a.cat === 'gameplay' && a.type === 'video' && a.heroes.includes(h.id))
      expect(d, h.id).toBeGreaterThan(26); expect(d, h.id).toBeLessThan(34); expect(words(p)).toContain(h.name)
      // never a clip of somebody else: without one of this hero the places stay empty
      expect(slotsOf(p).every(c => (own ? look(c.asset)!.heroes.includes(h.id) : !c.asset)), h.id).toBe(true)
    }
  })
  it('leaves five empty places in a top 5, in countdown order', () => {
    const p = buildVideo(lib, 'top-plays', { ...wide, values: { play1: 'Triple kill', secs: '12' } }).project
    expect(emptySlots(p).map(c => c.slot!.slice(-1))).toEqual(['5', '4', '3', '2', '1']); expect(slotsOf(p).every(c => c.duration === 12)).toBe(true)
    expect(words(p)).toContain('Triple kill'); expect(words(p).filter(w => /^[1-5]$/.test(w))).toEqual(expect.arrayContaining(['1', '2', '3', '4', '5']))
  })
  it('puts each change of the patch in its own scene', () => {
    const p = buildVideo(lib, 'patch-notes', { ...wide, lang: 'pt', values: { what1: 'item:item-berserk', line1: 'Preço: 1500 -> 1300; Tempo: 4 s -> 5 s', what2: '', what3: 'hero:kali' } }).project, scenes = new Set(all(p).filter(c => c.tpl?.id === 'before-after').map(c => c.group))
    expect(scenes.size).toBe(2); expect(words(p)).toEqual(expect.arrayContaining(['Berserk', '1500 → 1300', '4 s → 5 s', 'Kali']))
  })
  it('names the winner of a match and leaves the score out when there is none', () => {
    const v = { team1: 'Alpha', team2: 'Beta', winner: '2', moments: '2' }, p = buildVideo(lib, 'match-recap', { ...wide, values: v }).project
    expect(all(p).filter(c => c.tpl?.id === 'victory').map(c => c.text?.text)).toContain('Beta'); expect(slotsOf(p)).toHaveLength(2); expect(words(p)).not.toContain('Final score')
    expect(words(buildVideo(lib, 'match-recap', { ...wide, values: { ...v, score: '2 x 1' } }).project)).toContain('2 x 1')
  })
  it('shows the official price of the build', () => {
    const p = buildVideo(lib, 'build-guide', { ...wide, values: { item1: 'Null Field', item2: 'fury-glyph', item3: '', item4: '', copies: '1,3' } }).project
    expect(words(p)).toEqual(expect.arrayContaining(['Total price 7,000', '×3', 'Null Field', 'Fury Glyph'])); expect(all(p).filter(c => c.tpl?.id === 'item' && c.type === 'image')).toHaveLength(2)
  })
  it('uses the channel brand, and no sample channel without one', () => {
    const b = readBrand({ name: 'Nova', handle: '@nova', color: '#00aa88' }), brand = (s: string) => brandParams(b, s)
    expect(words(buildVideo(lib, 'hero-guide', { ...wide, brand }).project)).toContain('@nova'); expect(words(buildVideo(lib, 'hero-guide', { ...wide, brand, values: { channel: '@other' } }).project)).toEqual(expect.not.arrayContaining(['@nova']))
    expect(JSON.stringify(buildVideo(lib, 'hero-guide', { ...wide, brand }).project)).toContain('#00aa88'); for (const v of VIDEOS) expect(words(buildVideo(lib, v.id, wide).project).join()).not.toContain('@')
  })
  it('refuses what it does not know', () => {
    expect(() => buildVideo(lib, 'nope', wide)).toThrow(/Use one of hero-guide/); expect(() => buildVideo(lib, 'hero-guide', { ...wide, values: { hero: 'nobody' } })).toThrow(/Unknown hero/)
    expect(() => buildVideo(lib, 'hero-guide', { ...wide, values: { colour: 'x' } })).toThrow(/has no "colour"/); expect(() => buildVideo(lib, 'patch-notes', { ...wide, values: { what1: 'item:mars' } })).toThrow(/Unknown hero or item/)
    expect(readValues(VIDEOS[0], lib, { hero: 'Lt. C. Jones', item1: 'kit:item-berserk', item2: "pathfinder's eye" })).toMatchObject({ hero: 'jones', item1: 'item-berserk', item2: 'item-pathfinders-eye' })
  })
  it('can go without music', () => expect(buildVideo(lib, 'top-plays', { ...wide, music: false }).project.tracks.some(t => t.name === 'Music')).toBe(false))
  it('is laid out again in other sizes, with its places', () => {
    const p = buildVideo(lib, 'hero-guide', wide).project, v = toFormat(p, lib, look, 1080, 1920), n = slotsOf(p).length
    expect(slotsOf(v)).toHaveLength(n); const c = slotsOf(v)[1]; fillSlot(v, c.id, { ref: 'user:mine', type: 'video', name: 'Mine', duration: 60 }, 10)
    expect(all(v).filter(x => x.asset === 'user:mine').map(x => [x.in, x.duration, x.slot])).toEqual([[10, c.duration, undefined], [10, c.duration, undefined]]); expect(slotsOf(v)).toHaveLength(n - 1) // the blurred copy behind it too
  })
})

describe('adding one to a project', () => {
  const started = () => { const p = newProject(), v = p.tracks.find(t => t.kind === 'visual')!, a = insertClip(p, newClip('video', p, { asset: 'kit:jumppad', duration: 8 }), v.id), b = insertClip(p, newClip('video', p, { asset: 'kit:jumppad', start: 8, duration: 2 }), v.id); p.marks = [{ id: 'k1', t: 1 }, { id: 'k2', t: 9 }]; return { p, a: a.id, b: b.id } }
  const video = buildVideo(lib, 'top-plays', wide).project, long = projectDuration(video)
  it('goes to the end', () => {
    const { p } = started(), ids = insertVideo(p, video); expect(projectDuration(p)).toBeCloseTo(10 + long); expect(Math.min(...all(p).filter(c => ids.includes(c.id)).map(c => c.start))).toBe(10)
    expect(new Set(all(p).map(c => c.id)).size).toBe(all(p).length); expect(overlaps(p)).toEqual([]); insertVideo(p, video); expect(overlaps(p)).toEqual([]); expect(emptySlots(p)).toHaveLength(10)
  })
  it('opens room in the middle, cutting what plays there', () => {
    const { p, a, b } = started(); insertVideo(p, video, 3); expect(projectDuration(p)).toBeCloseTo(10 + long); expect(overlaps(p)).toEqual([])
    const at = (id: string) => all(p).find(c => c.id === id)!; expect(at(a).duration).toBe(3); expect(at(b).start).toBeCloseTo(8 + long); expect(p.marks!.map(m => m.t)).toEqual([1, 9 + long])
    const rest = all(p).find(c => c.asset === 'kit:jumppad' && c.in === 3)!; expect([rest.start, rest.duration]).toEqual([3 + long, 5])
  })
  it('keeps the order of the layers', () => {
    const { p } = started(); insertVideo(p, video); const t0 = 10
    const front = (q: Project, t: number) => q.tracks.filter(k => k.kind === 'visual').flatMap(k => k.clips).filter(c => c.start <= t && clipEnd(c) > t).map(c => c.name)
    for (const t of [1, 3.5, 5, 12.3, 20]) expect(front(p, t0 + t)).toEqual(front(video, t))
  })
  it('refuses an image project', () => expect(() => insertVideo(newProject({ kind: 'image' }), video)).toThrow())
})

describe('places for footage', () => {
  const p = () => buildVideo(lib, 'top-plays', wide).project
  it('keeps time, size and transition, and starts where it was asked', () => {
    const q = p(), c = slotsOf(q)[0], was = structuredCloneSafe(c); expect(fillSlot(q, c.id, { ref: 'user:abc', type: 'video', name: 'Mine', duration: 100 }, 42)).toBe(true)
    const now = all(q).find(x => x.id === c.id)!; expect(now).toMatchObject({ start: was.start, duration: was.duration, x: was.x, y: was.y, w: was.w, h: was.h, fit: was.fit, asset: 'user:abc', in: 42, loop: false }); expect(now.slot).toBeUndefined()
    expect(fillSlot(q, c.id, { ref: 'user:abc', type: 'video', name: 'Mine' })).toBe(false) // it is ordinary footage now
  })
  it('never asks for more footage than there is', () => {
    const q = p(), [a, b, c] = slotsOf(q); fillSlot(q, a.id, { ref: 'user:a', type: 'video', name: 'a', duration: 10 }, 9); expect(a.in).toBe(2)
    fillSlot(q, b.id, { ref: 'user:b', type: 'video', name: 'b', duration: 3 }, 2); expect([b.in, b.loop]).toEqual([0, true]); fillSlot(q, c.id, { ref: 'user:c', type: 'image', name: 'c' }); expect([c.type, c.loop]).toEqual(['image', false])
  })
  it('finds the place on screen', () => { const q = p(), c = slotsOf(q)[2]; expect(slotAt(q, c.start + 4)?.id).toBe(c.id); expect(slotAt(q, 1)).toBeUndefined(); q.tracks.find(t => t.clips.includes(c))!.hidden = true; expect(slotAt(q, c.start + 4)).toBeUndefined() })
  it('is kept when a project is read again, only where it makes sense', () => {
    const clip = (type: Clip['type'], slot: unknown) => patchClip(newClip(type, wide), { slot }).slot
    expect(clip('video', 'Play 1')).toBe('Play 1'); expect(clip('video', { a: 1 })).toBeUndefined(); expect(clip('text', 'x')).toBeUndefined(); expect(clip('video', 'x'.repeat(500))).toHaveLength(80); expect('slot' in patchClip(newClip('video', wide), {})).toBe(false)
  })
})

describe('the item build scene', () => {
  const make = (w: number, h: number, v: Record<string, string>, kind: 'image' | 'video' = 'image') => { const p = newProject({ kind, width: w, height: h }); applyTemplate(p, lib, 'build', 0, v); return p }
  const ten = Object.fromEntries(lib.assets.filter(a => a.item?.price).slice(0, 10).map((a, i) => [`item${i + 1}`, a.id]))
  const inside = (p: Project) => all(p).filter(c => c.w < p.width * 0.99).every(c => c.x - c.w / 2 > -2 && c.x + c.w / 2 < p.width + 2 && c.y - c.h / 2 > -2 && c.y + c.h / 2 < p.height + 2)
  for (const [w, h] of [[1920, 1080], [1080, 1920], [1080, 1080], [1080, 1350], [1280, 720], [2560, 1440]]) for (const n of [2, 4, 5, 7, 10]) it(`fits ${n} items in ${w}×${h}`, () => {
    const v = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`item${i + 1}`, i < n ? ten[`item${i + 1}`] : ''])), p = make(w, h, { ...v, copies: '5,5,5,5,5,5,5,5,5,5', total: 'yes' }), cards = all(p).filter(c => c.shape?.kind === 'notch')
    expect(cards).toHaveLength(n); expect(inside(p)).toBe(true); expect(words(p).filter(x => x === '×5')).toHaveLength(n)
    for (const a of cards) for (const b of cards) if (a !== b) expect(Math.abs(a.x - b.x) >= a.w - 1 || Math.abs(a.y - b.y) >= a.h - 1).toBe(true)
    const total = all(p).find(c => c.text?.text.startsWith('Total price'))!, low = Math.max(...cards.map(c => c.y + c.h / 2)), title = all(p).find(c => c.text?.text === 'Full damage build')!
    expect(total.y - total.h / 2).toBeGreaterThan(low - 1); expect(Math.min(...cards.map(c => c.y - c.h / 2))).toBeGreaterThan(title.y)
  })
  it('stays as it was for scenes made before', () => {
    const p = make(1920, 1080, {}, 'video'), g = all(p)[0].group!, old = Object.fromEntries(['hero', 'title', 'item1', 'item2', 'item3', 'item4'].map(k => [k, all(p)[0].tpl!.v[k]])), n = all(p).length
    for (const c of all(p)) c.tpl = { ...c.tpl!, v: old }
    const q = readProject(structuredCloneSafe(p)), moved = all(q).find(c => c.type === 'text')!; moved.x += 50; updateScene(q, lib, g, { item2: 'item-omni-ward' })
    expect(all(q)).toHaveLength(n); expect(words(q)).toContain('Omni Ward'); expect(all(q).find(c => c.id === moved.id)!.x).toBe(moved.x)
    updateScene(q, lib, g, { total: 'yes' }); expect(words(q)).toContain(`Total price ${(4000 + 1000 + 1500 + 3000).toLocaleString('en-US')}`)
    expect(all(p).every(c => Object.keys(readProject(structuredCloneSafe(make(1920, 1080, { brandColor: '#112233', brandColor2: '#445566', lang: 'pt' }))).tracks.flatMap(t => t.clips)[0].tpl!.v).length <= 20 && !!c)).toBe(true)
  })
  it('keeps the title of the end card away from the logo in a 4:5 post', () => {
    const p = newProject({ kind: 'image', width: 1080, height: 1350 }); applyTemplate(p, lib, 'end'); const logo = all(p).find(c => c.asset === 'kit:logo-starvault')!, title = all(p).find(c => c.text)!
    expect(title.y - title.text!.size * 0.95).toBeGreaterThan(logo.y + logo.h / 2 + 10)
  })
  it('knows every scene the videos use', () => expect(VIDEOS.every(v => TEMPLATES.some(t => t.id === v.scene))).toBe(true))
})
