import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { NO_BRAND, brandParams, contrast, logoSpot, readBrand, toHex, type Brand } from '../src/model/brand'
import { newProject, readProject } from '../src/model/ops'
import { applyBrand } from '../src/model/rebrand'
import { readLine } from '../src/model/scene-patch'
import { TEMPLATES, applyTemplate, samplesPt, updateScene } from '../src/model/templates'
import { FORMATS, type Project } from '../src/model/types'

const kit = JSON.parse(readFileSync('public/kit/manifest.json', 'utf8')), lib = { assets: kit.assets, heroes: kit.heroes }
const MINE: Brand = { name: 'Vault Talk', handle: '@vaulttalk', logo: 'user:mlogo', color: '#00a878', color2: '#ff7a00' }
const all = (p: Project) => p.tracks.flatMap(t => t.clips), words = (p: Project) => all(p).flatMap(c => c.text?.text ?? []), logos = (p: Project) => all(p).filter(c => c.asset === MINE.logo)
const colors = (p: Project) => JSON.stringify(all(p).map(c => [c.glow, c.border, c.shape, c.text && [c.text.color, c.text.color2, c.text.bg, c.text.glow]]))
const bare = (p: Project) => all(p).map(({ id: _, group: _g, ...c }) => c)

describe('channel brand', () => {
  it('cleans what comes from storage or an agent', () => {
    expect(readBrand(null)).toEqual(NO_BRAND)
    expect(readBrand({ name: '  A \n B ', handle: 4, logo: 'https://evil.example/x.png', color: 'url(x)', color2: 'rgb(255, 0, 10)' })).toEqual({ ...NO_BRAND, name: 'A B', color2: '#ff000a' })
    expect([toHex('#FA0'), toHex('#11223344'), toHex('#12'), toHex('red')]).toEqual(['#ffaa00', '#112233', '', ''])
  })
  it('changes nothing in a scene when there is no brand', () => {
    for (const t of TEMPLATES) { const a = newProject(), b = newProject(); applyTemplate(a, lib, t.id); applyTemplate(b, lib, t.id, 0, brandParams(NO_BRAND, t.id)); expect(bare(b)).toEqual(bare(a)); expect(Object.keys(all(a)[0].tpl!.v).some(k => k.startsWith('brand'))).toBe(false); expect(applyBrand(b, lib, NO_BRAND)).toEqual([]) }
  })
  it('fills in the words, colours and logo of a new scene', () => {
    const p = newProject(); applyTemplate(p, lib, 'end', 0, brandParams(MINE, 'end', 2)); applyTemplate(p, lib, 'lower-third', 9, brandParams(MINE, 'lower-third', 2))
    expect(words(p)).toEqual(expect.arrayContaining(['@vaulttalk', 'Vault Talk'])); expect(words(p)).not.toContain('@yourchannel'); expect(words(p)).not.toContain('John Smith')
    expect(colors(p)).not.toContain('#7a2bff'); expect(colors(p)).toContain(MINE.color); expect(logos(p)).toHaveLength(2); expect(logos(p)[0].w / logos(p)[0].h).toBeCloseTo(2)
    expect(readProject(JSON.parse(JSON.stringify(p))).tracks).toEqual(JSON.parse(JSON.stringify(p.tracks)))
  })
  it('keeps gold where it means something', () => {
    const gold = (id: string, params = {}) => { const p = newProject(); applyTemplate(p, lib, id, 0, { ...brandParams(MINE, id), ...params }); return colors(p).includes('#ffc53d') }
    expect(gold('hook')).toBe(false); expect(gold('tier-list')).toBe(true); expect(gold('item', { item: kit.assets.find((a: { cat: string; tags: string[] }) => a.cat === 'item' && a.tags.includes('yellow')).id })).toBe(true)
  })
  it('stays readable with any colour', () => {
    for (const color of ['#ffffff', '#ffee00', '#000000', '#00a878', '#ff0000']) for (const t of TEMPLATES) {
      const p = newProject(); applyTemplate(p, lib, t.id, 0, brandParams({ ...MINE, color, color2: color }, t.id))
      for (const c of all(p)) { if (c.text && c.text.bg === color) expect(contrast(c.text.color, color), `${t.id} ${color}`).toBeGreaterThan(4.2); if (c.shape && t.id === 'lower-third' && c.shape.fill2) expect(contrast('#ffffff', c.shape.fill2), color).toBeGreaterThanOrEqual(3) }
    }
  })
  it('reaches the scenes of an old project and keeps what a person did', () => {
    const p = newProject(); applyTemplate(p, lib, 'end', 0); applyTemplate(p, lib, 'lower-third', 8, samplesPt('lower-third')); applyTemplate(p, lib, 'end', 20, { channel: '@guest' })
    const name = all(p).find(c => c.text?.text === 'João Silva')!, cta = all(p).find(c => c.text?.text === 'Play free on Meta Quest')!
    name.text!.text = 'Ana'; name.x = 333; cta.text!.bg = '#123456'
    expect(applyBrand(p, lib, MINE, 1)).toHaveLength(3)
    expect(words(p)).toEqual(expect.arrayContaining(['Ana', '@vaulttalk', '@guest'])); expect(words(p)).not.toContain('@yourchannel'); expect(name.x).toBe(333); expect(cta.text!.bg).toBe('#123456'); expect(logos(p)).toHaveLength(3)
    expect(applyBrand(p, lib, MINE, 1)).toEqual([])
  })
  it('moves from one brand to another, and back to none', () => {
    const p = newProject(), q = newProject(); applyTemplate(p, lib, 'end', 0, brandParams(MINE, 'end')); applyTemplate(q, lib, 'end', 0)
    applyBrand(p, lib, { ...MINE, handle: '@new', logo: 'user:other', color: '#aa0000' }, 1); expect(words(p)).toContain('@new'); expect(all(p).filter(c => c.asset === 'user:other')).toHaveLength(1); expect(logos(p)).toHaveLength(0); expect(colors(p)).not.toContain(MINE.color)
    applyBrand(p, lib, NO_BRAND); expect(bare(p)).toEqual(bare(q))
  })
  it('does not bring back a logo that was removed, and survives a rebuild', () => {
    const p = newProject(); applyTemplate(p, lib, 'hero-intro', 0, brandParams(MINE, 'hero-intro')); const g = all(p)[0].group!
    updateScene(p, lib, g, { hero: 'artheya' }); expect(logos(p)).toHaveLength(1); expect(colors(p)).toContain(MINE.color)
    for (const t of p.tracks) t.clips = t.clips.filter(c => c.asset !== MINE.logo)
    updateScene(p, lib, g, { hero: 'mars' }); expect(logos(p)).toHaveLength(0); applyBrand(p, lib, { ...MINE, color: '#aa0000' }, 1); expect(logos(p)).toHaveLength(0)
  })
  it('keeps the logo inside the picture', () => {
    for (const t of TEMPLATES) for (const f of FORMATS) { const s = logoSpot(t.id, f.w, f.h); if (s) { const [x, y, b] = s; expect(Math.min(x, y, f.w - x, f.h - y), `${t.id} ${f.id}`).toBeGreaterThanOrEqual(b / 2) } }
  })
})

describe('before and after', () => {
  const made = (params: Record<string, string> = {}, f = FORMATS[0]) => { const p = newProject({ width: f.w, height: f.h, kind: f.kind }); applyTemplate(p, lib, 'before-after', 0, params); return p }
  it('reads a line', () => { expect(readLine('Damage: 10 -> 12')).toEqual(['Damage', '10 → 12']); expect(readLine('Range: 1:2→3')).toEqual(['Range', '1:2 → 3']); expect(readLine('Reworked')).toEqual(['Reworked', '']) })
  it('has samples without any number', () => { for (const p of [made(), made(samplesPt('before-after'))]) { expect(words(p).length).toBeGreaterThan(8); expect(words(p).join(' ')).not.toMatch(/\d/) } })
  it('shows a hero, a skill or an item in every format', () => {
    for (const f of FORMATS) for (const [params, asset] of [[{ show: 'hero', hero: 'jones' }, 'kit:render-jones'], [{ show: 'skill', hero: 'jones', index: '2' }, /jones/], [{ show: 'item', item: 'item-berserk' }, 'kit:item-berserk']] as const) {
      const p = made(params, f), img = all(p).find(c => c.type === 'image')!; if (typeof asset === 'string') expect(img.asset).toBe(asset); else expect(img.asset).toMatch(asset)
      for (const c of all(p)) if (c.type === 'text') { expect(c.x - c.w / 2, `${f.id} ${c.name}`).toBeGreaterThanOrEqual(0); expect(c.x + c.w / 2, `${f.id} ${c.name}`).toBeLessThanOrEqual(f.w); expect(c.y + c.text!.size / 2).toBeLessThan(f.h) }
    }
  })
  it('colours each line by its kind, and drops a line without losing the rest', () => {
    const p = made({ line1: 'Damage: 10 -> 12' }), g = all(p)[0].group!, color = () => all(p).find(c => c.text?.text === '10 → 12')!.text!.color, buff = color()
    updateScene(p, lib, g, { kind1: 'nerf' }); expect(color()).not.toBe(buff); expect(words(p)).not.toContain('Buff')
    const title = all(p).find(c => c.text?.text === 'Mars')!; title.text!.text = 'My name'
    updateScene(p, lib, g, { kind2: 'none' }); expect(words(p)).toEqual(expect.arrayContaining(['My name', '10 → 12', 'Third stat'])); expect(words(p)).not.toContain('Second stat')
    expect(() => made({ show: 'npc' })).toThrow(/hero, skill, item/)
  })
  it('keeps typed lines when a line above them is dropped', () => {
    const p = made(), g = all(p)[0].group!; all(p).find(c => c.text?.text === 'Third stat')!.text!.text = 'Cooldown'
    updateScene(p, lib, g, { kind1: 'none' }); expect(words(p)).toContain('Cooldown'); expect(words(p)).not.toContain('Third stat'); expect(words(p)).toContain('Second stat')
    updateScene(p, lib, g, { kind3: 'none' }); expect(words(p)).not.toContain('Cooldown')
  })
})
