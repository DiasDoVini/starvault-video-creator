import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { deflateRawSync, gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { packBackup, readBackup } from '../src/model/backup'
import { NO_BRAND } from '../src/model/brand'
import { MAX_CLIPS, buildScene, captureScene, clipsOf, contents, findFields, finishScene, insertScene, reviewFields, sceneProblem, setWords, type SceneTemplate } from '../src/model/myscenes'
import { defaultText, insertClip, newClip, newProject, projectDuration, readProject, structuredCloneSafe } from '../src/model/ops'
import { LIMITS, SceneError, galleryEntry, packScene, pictureId, plain, readCode, readGallery, readScene, readSceneFile, sceneCode, slimScene, sniff, unsqueeze, zipScene, type ScenePicture } from '../src/model/scene-file'
import { TEMPLATES, applyTemplate } from '../src/model/templates'
import type { Asset, Clip, Project } from '../src/model/types'

const kit = JSON.parse(readFileSync('public/kit/manifest.json', 'utf8')), lib = { assets: kit.assets as Asset[], heroes: kit.heroes as { id: string; name: string; accent: string }[] }
const look = (ref?: string) => lib.assets.find(a => `kit:${a.id}` === ref), info = { name: 'Mine', author: 'Someone', about: 'A test', tag: 'opening' as const }, wide = { kind: 'video' as const, width: 1920, height: 1080 }
const text = (p: Project, t: string, extra: Partial<Clip> = {}) => insertClip(p, newClip('text', p, { start: 2, duration: 3, ...extra, text: { ...defaultText(), text: t, color: '#7a2bff', ...extra.text } as Clip['text'] }))
const image = (p: Project, asset: string, extra: Partial<Clip> = {}) => insertClip(p, newClip('image', p, { asset, start: 2, duration: 3, ...extra }))
const save = (p: Project, ids: string[] | null = null) => finishScene(captureScene(p, ids, lib), info), words = (p: Project) => clipsOf(p).flatMap(c => (c.text ? [c.text.text] : []))
const simple = () => { const p = newProject(); image(p, 'kit:render-mars'); text(p, 'Mars'); text(p, 'Plays like this', { y: 900 }); return save(p) }
const png = (w: number, h: number, extra = 0) => { const b = new Uint8Array(33 + extra), v = new DataView(b.buffer); b.set([0x89, 0x50, 0x4e, 0x47, 0xd, 0xa, 0x1a, 0xa, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]); v.setUint32(16, w); v.setUint32(20, h); return b }
const picture = async (b: Uint8Array<ArrayBuffer>): Promise<ScenePicture> => ({ id: await pictureId(b), name: 'Pic', type: 'image/png', blob: new Blob([b], { type: 'image/png' }) })
/** A file with any description, the way somebody with bad intentions would write it. */
const forge = (head: unknown, ...tail: Uint8Array<ArrayBuffer>[]) => { const h = new TextEncoder().encode(typeof head === 'string' ? head : JSON.stringify(head)), n = new DataView(new ArrayBuffer(4)); n.setUint32(0, h.length); return new Blob(['SVSCENE1\n', n.buffer, h, ...tail]) }
const code = async (p: Promise<unknown>) => { try { await p } catch (e) { return e instanceof SceneError ? e.code : `other: ${e}` } return 'opened' }
const codeOf = (fn: () => unknown) => { try { fn() } catch (e) { return e instanceof SceneError ? e.code : `other: ${e}` } return 'opened' }

describe('saving a scene', () => {
  it('takes the picked clips, starts them at zero and leaves the project alone', () => {
    const p = newProject(), a = text(p, 'Keep this'), b = text(p, 'Not this', { start: 9 }), was = JSON.stringify(p), s = save(p, [a.id])
    expect(JSON.stringify(p)).toBe(was); expect(words(s.project)).toEqual(['Keep this']); expect(clipsOf(s.project)[0].start).toBe(0); expect(s.project.id).not.toBe(p.id)
    expect(words(save(p).project)).toEqual(expect.arrayContaining(['Keep this', b.text!.text]))
  })
  it('turns own videos into places, and leaves own sounds and the brand out', () => {
    const p = newProject(); insertClip(p, newClip('video', p, { asset: 'user:m1', start: 0, duration: 4, in: 3, speed: 2 })); insertClip(p, newClip('audio', p, { asset: 'user:m2', start: 0, duration: 4 }))
    applyTemplate(p, lib, 'hook', 4, { brandName: 'My channel', brandColor: '#00ff88', brandColor2: '#ff0088' })
    const c = captureScene(p, null, lib), s = finishScene(c, info), v = clipsOf(s.project).find(x => x.type === 'video')!
    expect(c.left).toEqual({ videos: 1, sounds: 1 }); expect([v.asset, v.slot, v.in, v.speed]).toEqual([undefined, 'Your footage', 0, 1]); expect(JSON.stringify(s)).not.toMatch(/user:|00ff88|ff0088|My channel/); expect(s.fields.find(f => f.kind === 'place')?.clips).toEqual([v.id])
  })
  it('finds what can be filled in', () => {
    const p = newProject(); image(p, 'kit:render-mars'); text(p, 'Mars'); text(p, 'Big play', { y: 900 }); text(p, 'Big play', { y: 100 })
    const item = lib.assets.find(a => a.item)!; image(p, `kit:${item.id}`); image(p, 'kit:shot-battle'); applyTemplate(p, lib, 'skill', 6, { hero: 'zara', index: '2' })
    const f = findFields(p, lib), on = f.filter(x => x.on).map(x => x.kind)
    expect(f.filter(x => x.kind === 'hero').map(x => x.def)).toEqual(['zara', 'mars']); expect(f.find(x => x.kind === 'item')?.def).toBe(item.id); expect(f.find(x => x.kind === 'skill')).toMatchObject({ def: '2', hero: f.find(x => x.def === 'zara')!.key })
    expect(f.find(x => x.def === 'Big play')).toMatchObject({ on: true }); expect(f.find(x => x.def === 'Big play')!.clips).toHaveLength(2); expect(f.find(x => x.def === 'Mars')?.on).toBe(false)
    expect(on).toEqual(expect.arrayContaining(['hero', 'skill', 'item', 'text', 'image', 'color'])); expect(new Set(f.map(x => x.key)).size).toBe(f.length)
  })
  it('keeps ready-made scenes usable: each one can be saved, travel and come back the same', async () => {
    for (const t of TEMPLATES) {
      const p = newProject(t.for === 'image' ? { kind: 'image', width: 1280, height: 720 } : {}); applyTemplate(p, lib, t.id, 0, {})
      const s = save(p), back = readScene(JSON.parse(JSON.stringify(slimScene(s))), undefined, lib); expect(sceneProblem(s.project), t.id).toBe('')
      expect(clipsOf(back.project).length, t.id).toBe(clipsOf(s.project).length); expect(back.fields, t.id).toEqual(JSON.parse(JSON.stringify(s.fields)))
      const near = (a: Clip[], b: Clip[]) => a.forEach((c, i) => { for (const k of ['x', 'y', 'w', 'h', 'start', 'duration', 'opacity'] as const) expect(Math.abs(c[k] - b[i][k]), `${t.id} ${k}`).toBeLessThan(0.01); expect(c.text?.text).toBe(b[i].text?.text); expect(c.asset).toBe(b[i].asset); expect(c.tpl).toEqual(b[i].tpl) }); near(clipsOf(back.project), clipsOf(s.project))
    }
  })
  it('says when the clips are not a scene', () => {
    const p = newProject(); expect(sceneProblem(p)).toBe('empty'); text(p, 'a', { start: 0, duration: 200 }); expect(sceneProblem(p)).toBe('long')
    const q = newProject(); for (let i = 0; i <= MAX_CLIPS; i++) text(q, `t${i}`, { start: i, duration: 1 }); expect(sceneProblem(q)).toBe('many')
  })
  it('lets the fields be chosen again later', () => {
    const c = captureScene((() => { const p = newProject(); image(p, 'kit:render-mars'); text(p, 'One'); text(p, 'Two', { y: 900 }); return p })(), null, lib), s = finishScene({ ...c, found: c.found.map(f => ({ ...f, on: f.def === 'Two', name: f.def === 'Two' ? 'Title' : f.name })) }, info)
    expect(s.fields.map(f => f.name)).toEqual(['Title']); const r = reviewFields(s, lib); expect(r.filter(f => f.on).map(f => f.name)).toEqual(['Title']); expect(r).toHaveLength(c.found.length); expect(new Set(r.map(f => f.key)).size).toBe(r.length)
  })
})

describe('using a scene', () => {
  it('fills in words, hero, item, picture and colour', () => {
    const p = newProject(), item = lib.assets.filter(a => a.item && a.item.text !== ''), [a, b] = item; image(p, 'kit:render-mars'); text(p, 'Mars'); text(p, 'Title', { y: 900 }); image(p, `kit:${a.id}`); image(p, 'kit:shot-battle')
    const s = save(p), key = (k: string) => s.fields.find(f => f.kind === k)!.key, was = JSON.stringify(s), shot = lib.assets.find(x => x.cat === 'screenshot' && x.id !== 'shot-battle')!
    const out = buildScene(s, lib, look, wide, { [s.fields.find(f => f.def === 'Title')!.key]: 'New title', [key('hero')]: 'nemesis', [key('item')]: b.id, [key('image')]: `kit:${shot.id}`, [key('color')]: '#12ab34' }), assets = clipsOf(out).map(c => c.asset)
    expect(JSON.stringify(s)).toBe(was); expect(words(out)).toEqual(expect.arrayContaining(['New title', 'Nemesis'])); expect(assets).toEqual(expect.arrayContaining(['kit:render-nemesis', `kit:${b.id}`, `kit:${shot.id}`])); expect(assets).not.toContain('kit:render-mars'); expect(clipsOf(out).filter(c => c.text).every(c => c.text!.color === '#12ab34')).toBe(true)
  })
  it('passes a new hero to the ready-made scene inside', () => {
    const p = newProject(); applyTemplate(p, lib, 'hero-intro', 0, { hero: 'mars' }); const s = save(p), hero = s.fields.find(f => f.kind === 'hero')!, out = buildScene(s, lib, look, wide, { [hero.key]: 'zara' })
    expect(clipsOf(out).every(c => c.tpl?.v.hero === 'zara')).toBe(true); expect(words(out).join(' ')).toMatch(/zara/i); expect(() => buildScene(s, lib, look, wide, { [hero.key]: 'nobody' })).toThrow(/not a hero/)
  })
  it('makes long words smaller, and empty ones go away', () => {
    const s = simple(), f = s.fields.find(f => f.def === 'Plays like this')!, size = (p: Project) => clipsOf(p).filter(c => c.text).at(-1)!.text!.size, long = buildScene(s, lib, look, wide, { [f.key]: 'A title that is so much longer than the one it was made with, for the whole width of the screen and then some more words' })
    expect(size(long)).toBeLessThan(size(s.project)); expect(words(buildScene(s, lib, look, wide, { [f.key]: ' ' }))).toEqual(['Mars'])
    const c = newClip('text', newProject(), { text: { ...defaultText(), text: 'Hi', size: 100 } as Clip['text'] }); setWords(c, 'Yo'); expect(c.text!.size).toBe(100)
  })
  it('fits other sizes and both kinds of project', () => {
    const p = newProject(); applyTemplate(p, lib, 'versus', 0, {}); text(p, 'Extra', { start: 1 }); const s = save(p)
    for (const [kind, width, height] of [['video', 1080, 1920], ['video', 1080, 1080], ['image', 1280, 720], ['image', 1080, 1350]] as const) {
      const out = buildScene(s, lib, look, { kind, width, height }); expect([out.kind, out.width, out.height]).toEqual([kind, width, height]); expect(clipsOf(out).length).toBeGreaterThan(3)
      for (const c of clipsOf(out).filter(c => c.text)) { expect(c.x).toBeGreaterThan(0); expect(c.x).toBeLessThan(width) }
      if (kind === 'image') expect(clipsOf(out).every(c => c.start === 0 && c.duration === 1 && !Object.keys(c.keys).length)).toBe(true)
    }
    const thumb = newProject({ kind: 'image', width: 1280, height: 720 }); text(thumb, 'Still'); expect(projectDuration(buildScene(save(thumb), lib, look, wide))).toBe(4)
  })
  it('takes the colours of the channel that uses it', () => {
    const out = buildScene((() => { const p = newProject(); insertClip(p, newClip('shape', p, { border: '#7a2bff', borderWidth: 4 })); return save(p) })(), lib, look, wide, {}, { ...NO_BRAND, color: '#00ff88' }); expect(clipsOf(out)[0].border).toBe('#00ff88')
  })
  it('goes into a project as one group with new names, and twice without trouble', () => {
    const p = newProject(), s = simple(), a = insertScene(p, buildScene(s, lib, look, p), 5), b = insertScene(p, buildScene(s, lib, look, p), 5), all = clipsOf(p)
    expect(new Set(all.map(c => c.id)).size).toBe(a.length + b.length); expect(new Set(all.map(c => c.group)).size).toBe(2); expect(Math.min(...all.map(c => c.start))).toBe(5); expect(readProject(structuredCloneSafe(p)).tracks).toEqual(structuredCloneSafe(p.tracks))
    const order = (ids: string[]) => ids.map(id => p.tracks.findIndex(t => t.clips.some(c => c.id === id))); expect(order(a)).toEqual([...order(a)].sort((x, y) => x - y))
  })
})

describe('files', () => {
  it('carry the scene and its pictures', async () => {
    const pic = await picture(png(640, 360, 200)), p = newProject(); image(p, `user:${pic.id}`); text(p, 'Hello'); const s = save(p), f = packScene({ scene: s, pictures: [pic] }), o = await readSceneFile(f, lib)
    expect(o.scene.name).toBe('Mine'); expect(o.pictures.map(x => [x.id, x.blob.size, x.type])).toEqual([[pic.id, 233, 'image/png']]); expect(clipsOf(o.scene.project)[0].asset).toBe(`user:${pic.id}`)
    expect(slimScene((await readSceneFile(await zipScene(f), lib)).scene)).toEqual(slimScene(o.scene)); expect(contents(o.scene)).toMatchObject({ layers: 2, texts: 1, pictures: 1 })
  })
  it('that are something else, cut or from the future are refused with a reason', async () => {
    const f = packScene({ scene: simple(), pictures: [] })
    expect(await code(readSceneFile(new Blob(['hello there, this is text'])))).toBe('not-a-scene'); expect(await code(readSceneFile(new Blob([])))).toBe('not-a-scene'); expect(await code(readSceneFile(f.slice(0, 60)))).toBe('damaged')
    expect(await code(readSceneFile(forge('{"scene":')))).toBe('damaged'); expect(await code(readSceneFile(forge({ v: 2, scene: {} })))).toBe('newer'); expect(await code(readSceneFile(forge({ v: 1, scene: null })))).toBe('not-a-scene'); expect(await code(readSceneFile(forge([])))).toBe('not-a-scene')
  })
  it('cannot be a bomb', async () => {
    const bomb = new Blob([gzipSync(new Uint8Array(60e6))]); expect(bomb.size).toBeLessThan(100e3); expect(await code(readSceneFile(bomb))).toBe('too-big')
    expect(await code(unsqueeze(new Blob([deflateRawSync(new Uint8Array(5e6))]), 'deflate-raw', 1e6))).toBe('too-big'); expect(await code(readSceneFile({ size: LIMITS.file + 1 } as Blob))).toBe('too-big')
    const lying = new Uint8Array(20); lying.set(new TextEncoder().encode('SVSCENE1\n')); lying.set([255, 255, 255, 255], 9); expect(await code(readSceneFile(new Blob([lying])))).toBe('too-big')
  })
  it('with bad pictures are refused', async () => {
    const scene = { project: { tracks: [{ kind: 'visual', clips: [{ type: 'image', asset: 'user:a' }] }] } }, one = (size: number, ...b: Uint8Array<ArrayBuffer>[]) => code(readSceneFile(forge({ v: 1, scene, pictures: [{ id: 'a', size }] }, ...b)))
    expect(await one(33, png(640, 360))).toBe('opened'); expect(await one(33, png(60000, 60000))).toBe('picture'); expect(await one(33, png(0, 10))).toBe('picture'); expect(await one(500, png(64, 64))).toBe('damaged'); expect(await one(-1, png(64, 64))).toBe('damaged')
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>'); expect(await one(svg.length, svg)).toBe('picture')
    expect(await code(readSceneFile(forge({ v: 1, scene, pictures: Array.from({ length: LIMITS.pictures + 1 }, () => ({ id: 'a', size: 33 })) })))).toBe('too-big')
  })
  it('name pictures after their content, so they cannot pass for one that is already here', async () => {
    const b = png(64, 64), o = await readSceneFile(forge({ v: 1, scene: { project: { tracks: [{ kind: 'visual', clips: [{ type: 'image', asset: 'user:mine' }] }] } }, pictures: [{ id: 'mine', name: 'x', type: 'text/html', size: 33 }] }, b))
    expect(o.pictures[0].id).toBe(await pictureId(b)); expect(o.pictures[0].type).toBe('image/png'); expect(clipsOf(o.scene.project)[0].asset).toBe(`user:${await pictureId(b)}`)
  })
  it('know a picture by its bytes', () => {
    expect(sniff(png(800, 600))).toEqual({ type: 'image/png', w: 800, h: 600 }); const w = readFileSync('public/kit/img/shot-battle.webp'), a = look('kit:shot-battle')!; expect(sniff(new Uint8Array(w))).toEqual({ type: 'image/webp', w: a.w, h: a.h })
    expect(sniff(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 1, 0, 2, 0, 3, 0, 0, 0, 0]))).toEqual({ type: 'image/jpeg', w: 512, h: 256 })
    expect(sniff(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBeNull(); expect(sniff(new Uint8Array(0))).toBeNull()
  })
})

describe('what a stranger can put in a scene', () => {
  const make = (clips: unknown[], extra: object = {}) => ({ name: 'x', project: { kind: 'video', width: 1920, height: 1080, tracks: [{ kind: 'visual', clips }] }, ...extra }), t = (x: string) => ({ type: 'text', text: { text: x } })
  it('reaches no other address and no file of the person', () => {
    const s = readScene(make([t('ok'), ...['https://evil.example/a.png', 'javascript:alert(1)', 'data:image/png;base64,AA', 'kit:../../x', 'user:private', 'kit:not-in-the-kit', '//evil.example'].map(asset => ({ type: 'image', asset })), { type: 'video', asset: 'user:m1', slot: 'Your footage' }]), new Set(), lib)
    expect(clipsOf(s.project).map(c => [c.type, c.asset, c.slot])).toEqual([['text', undefined, undefined], ['video', undefined, 'Your footage']]); expect(JSON.stringify(s)).not.toMatch(/evil|javascript|data:|private/)
  })
  it('has limits', () => {
    expect(codeOf(() => readScene(make(Array.from({ length: MAX_CLIPS + 1 }, () => t('a')))))).toBe('too-big'); expect(codeOf(() => readScene({ project: { tracks: Array.from({ length: LIMITS.tracks + 1 }, () => ({})) } }))).toBe('too-big')
    expect(codeOf(() => readScene(make([{ ...t('a'), keys: { x: Array.from({ length: LIMITS.keys + 1 }, (_, i) => ({ t: i, v: 0 })) } }])))).toBe('too-big'); expect(codeOf(() => readScene(make([{ ...t('a'), duration: 5000 }])))).toBe('too-long')
    expect(codeOf(() => readScene(make([])))).toBe('empty'); for (const x of [null, 5, 'x', [], {}, { project: [] }, { project: { tracks: 'x' } }]) expect(codeOf(() => readScene(x))).toBe('not-a-scene')
    const s = readScene(make([t('a'.repeat(9000))], { name: 'n'.repeat(500), about: 'b'.repeat(900), author: 'c'.repeat(300) })); expect([words(s.project)[0].length, s.name.length, s.about.length, s.author.length]).toEqual([LIMITS.text, 80, 200, 60])
  })
  it('shows names without hidden characters', () => {
    expect(plain('A\u202Egnp.exe\u0000\n  B\u200b', 80)).toBe('A gnp.exe B'); expect(plain({ toString: () => 'x' }, 9)).toBe(''); const s = readScene(make([t('one\n\u202Etwo\u0007')], { name: '<img src=x onerror=alert(1)>' })); expect(words(s.project)).toEqual(['one\ntwo']); expect(s.name).toBe('<img src=x onerror=alert(1)>') // React writes it as text
  })
  it('cannot ask about what is not there, or touch the prototype', () => {
    const s = readScene(make([{ id: 'c1', ...t('a') }], { fields: [{ key: '__proto__', kind: 'text', def: 'a', clips: ['c1'] }, { key: 'constructor', kind: 'text', def: 'a', clips: ['c1'] }, { key: 'text', kind: 'text', def: 'a', clips: ['c1', 'c9'] }, { key: 'text', kind: 'text', def: 'b', clips: ['c1'] }, { key: 'hero', kind: 'hero', def: 'mars', clips: ['c1'] }, { key: 'skill', kind: 'skill', def: '1', clips: [], hero: 'hero' }, { key: 'color', kind: 'color', def: 'url(x)', clips: ['c1'] }, { key: 'odd', kind: 'script', def: 'a', clips: ['c1'] }, 7, null] }))
    expect(s.fields.filter(f => f.key !== 'constructor')).toEqual([{ key: 'text', kind: 'text', name: 'text', def: 'a', clips: ['c1'] }]); expect(buildScene(s, lib, look, wide, {}).tracks).toHaveLength(1); expect(({} as { polluted?: string }).polluted).toBeUndefined()
    readScene(JSON.parse('{"__proto__":{"polluted":"yes"},"project":{"__proto__":{"polluted":"yes"},"tracks":[{"kind":"visual","clips":[{"type":"text","__proto__":{"polluted":"yes"}}]}]}}')); expect(({} as { polluted?: string }).polluted).toBeUndefined()
  })
  it('brings no brand and no unknown scenes', () => {
    const s = readScene(make([{ ...t('a'), group: 'g1', tpl: { id: 'hook', i: 0, v: { line1: 'a', brandColor: '#ff0000', 'brand.name': 'Ad' } } }, { ...t('b'), group: 'g2', tpl: { id: 'other', i: 0, v: {} } }]), undefined, lib)
    expect(clipsOf(s.project).map(c => c.tpl)).toEqual([{ id: 'hook', i: 0, v: { line1: 'a' } }, undefined])
  })
})

describe('links', () => {
  it('hold the whole scene and fit a message when it is simple', async () => {
    const s = simple(), c = (await sceneCode(s))!; expect(c).toMatch(/^1[\w-]+$/); expect(c.length).toBeLessThan(1900); expect(slimScene(await readCode(c, lib))).toEqual(slimScene(readScene(JSON.parse(JSON.stringify(slimScene(s))), undefined, lib)))
  })
  it('are refused when broken, cut, hostile or too long', async () => {
    const c = (await sceneCode(simple()))!, made = (x: string | Uint8Array) => `1${deflateRawSync(x).toString('base64url')}`
    expect(await code(readCode(c.slice(0, -30)))).toBe('damaged'); expect(await code(readCode('1<script>'))).toBe('damaged'); expect(await code(readCode(''))).toBe('damaged'); expect(await code(readCode(`2${c.slice(1)}`))).toBe('newer'); expect(await code(readCode('1' + 'A'.repeat(LIMITS.link)))).toBe('too-big')
    expect(await code(readCode(made('not json')))).toBe('damaged'); expect(await code(readCode(made('{"project":{}}')))).toBe('not-a-scene'); const bomb = made(new Uint8Array(5e6)); expect(bomb.length).toBeLessThan(LIMITS.link); expect(await code(readCode(bomb))).toBe('too-big')
  })
  it('are not made for a scene that is too big', async () => {
    const p = newProject(); let n = 1; const noise = () => Array.from({ length: 300 }, () => String.fromCharCode(97 + (n = (n * 16807) % 2147483647) % 26)).join(''); for (let i = 0; i < 60; i++) text(p, noise(), { start: i, duration: 1 }); expect(await sceneCode(save(p))).toBeNull()
  })
})

describe('the gallery', () => {
  it('reads its list with care', () => {
    const ok = { id: 'good-one', name: 'Good', author: 'A', about: 'b', tag: 'hero', kind: 'video', width: 1080, height: 1920, seconds: 4, asks: ['text', 'bad'], bytes: 900, added: '2026-01-02' }
    const l = readGallery({ scenes: [ok, ok, { ...ok, id: '../../x' }, { ...ok, id: 'https://evil.example/x' }, { ...ok, id: 'b', name: '' }, { ...ok, id: 'c', tag: 'x', width: 'a', seconds: 1e9, added: '<b>' }, null] })
    expect(l.map(x => x.id)).toEqual(['good-one', 'c']); expect(l[0].asks).toEqual(['text']); expect(l[1]).toMatchObject({ tag: 'other', width: 1920, added: '' }); expect(readGallery('x')).toEqual([])
  })
  it('has a valid file and a picture for each scene, and nothing more', async () => {
    const raw = JSON.parse(readFileSync('public/gallery/index.json', 'utf8')), l = readGallery(raw); expect(l.length).toBeGreaterThan(3); expect(l).toEqual(raw.scenes)
    for (const e of l) {
      const f = new Blob([readFileSync(`public/gallery/${e.id}.starscene`)]), o = await readSceneFile(f, lib), p = clipsOf(o.scene.project)
      expect(galleryEntry(e.id, o.scene, f.size, e.added), e.id).toEqual(e); expect(e.author).not.toBe(''); expect(statSync(`public/gallery/${e.id}.webp`).size).toBeGreaterThan(1500)
      for (const c of p) if (c.asset) expect(look(c.asset) ?? o.pictures.find(x => `user:${x.id}` === c.asset), `${e.id} ${c.asset}`).toBeTruthy()
      const values = Object.fromEntries(o.scene.fields.flatMap(q => (q.defPt ? [[q.key, q.defPt]] : []))); for (const [width, height] of [[1920, 1080], [1080, 1920], [1080, 1080]]) expect(clipsOf(buildScene(o.scene, lib, look, { kind: 'video', width, height }, values)).length).toBeGreaterThan(1)
    }
    expect(readdirSync('public/gallery').sort()).toEqual(['index.json', ...l.flatMap(e => [`${e.id}.starscene`, `${e.id}.webp`])].sort()); expect(existsSync('.github/ISSUE_TEMPLATE/scene.yml')).toBe(true)
  })
})

it('a backup brings the scenes back, and one without scenes still opens', async () => {
  const s: SceneTemplate = simple(), file = packScene({ scene: s, pictures: [] }), b = await readBackup(packBackup({ made: 1, brand: null, projects: [], media: [], scenes: [{ file, cover: new Blob(['c']) }] }))
  expect(b.scenes).toHaveLength(1); expect((await readSceneFile(b.scenes![0].file, lib)).scene.name).toBe('Mine'); expect((await readBackup(packBackup({ made: 1, brand: null, projects: [], media: [] }))).scenes ?? []).toEqual([])
})
