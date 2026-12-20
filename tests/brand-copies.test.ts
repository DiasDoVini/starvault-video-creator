import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { LOGO_SLOT, brandParams } from '../src/model/brand'
import { newProject } from '../src/model/ops'
import { TEMPLATES, applyTemplate } from '../src/model/templates'
import { FORMATS, type Asset, type Project } from '../src/model/types'
import { otherFormats, toFormat, toLanguage } from '../src/model/variants'

// the brand, the copies and the before/after scene were made apart; this is where they meet
const kit = JSON.parse(readFileSync('public/kit/manifest.json', 'utf8')), lib = { assets: kit.assets as Asset[], heroes: kit.heroes }, look = (ref?: string) => lib.assets.find(a => `kit:${a.id}` === ref)
const all = (p: Project) => p.tracks.flatMap(t => t.clips), brand = { name: 'Canal do Teste', handle: '@teste', logo: 'user:logo1', color: '#00aa88', color2: '#ff8800' }
const scene = (id: string, f: (typeof FORMATS)[number], lang?: string) => { const p = newProject({ kind: f.kind, width: f.w, height: f.h }); applyTemplate(p, lib, id, 0, { ...brandParams(brand, id, 2), ...(lang && { lang }) }); return p }

describe('branded scenes copied to other sizes', () => {
  for (const t of TEMPLATES) it(t.id, () => {
    for (const f of FORMATS.filter(f => t.for === 'any' || t.for === f.kind)) for (const g of otherFormats({ kind: f.kind, width: f.w, height: f.h })) {
      const made = toFormat(scene(t.id, f), lib, look, g.w, g.h), fresh = scene(t.id, g), logos = (p: Project) => all(p).filter(c => c.tpl?.i === LOGO_SLOT).map(c => [Math.round(c.x), Math.round(c.y), Math.round(c.w)])
      if (t.id !== 'tier-list') expect(logos(made), `${t.id} ${f.id} > ${g.id}`).toEqual(logos(fresh))
      expect(all(made).filter(c => c.text).map(c => c.text!.color), `${t.id} ${f.id} > ${g.id}`).toEqual(all(fresh).filter(c => c.text).map(c => c.text!.color))
    }
  })
})
describe('branded scenes in the other language', () => {
  it('does not ask to translate the channel name', () => { for (const id of ['lower-third', 'end']) expect(toLanguage(scene(id, FORMATS[0]), lib, 'pt').left.map(l => l.text)).toEqual([]) })
  it('translates the before and after scene in both directions', () => {
    const pt = toLanguage(scene('before-after', FORMATS[0]), lib, 'pt'), words = all(pt.project).flatMap(c => (c.text ? [c.text.text] : []))
    expect(words).toContain('Primeiro atributo'); expect(words).toContain('Ajuste'); expect(words).toContain('Versão antiga → Versão nova'); expect(pt.left).toEqual([])
    const en = toLanguage(pt.project, lib, 'en'); expect(all(en.project).flatMap(c => (c.text ? [c.text.text] : []))).toContain('First stat'); expect(en.left).toEqual([])
    expect(toLanguage(en.project, lib, 'en').left).toEqual([])
  })
})
