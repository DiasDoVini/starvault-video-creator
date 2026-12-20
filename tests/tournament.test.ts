import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { timeLeft } from '../src/engine/render'
import { insertClip, newClip, newProject, projectDuration, readProject } from '../src/model/ops'
import { fillScene, sceneValues, spreadLines } from '../src/model/scene-form'
import { COUNTDOWN, matches, tournamentScenes } from '../src/model/scene-tournament'
import { TEMPLATES, applyTemplate } from '../src/model/templates'
import type { Project } from '../src/model/types'
import { toLanguage } from '../src/model/variants'

const kit = JSON.parse(readFileSync('public/kit/manifest.json', 'utf8')), lib = { assets: kit.assets, heroes: kit.heroes }
const all = (p: Project) => p.tracks.flatMap(t => t.clips), words = (p: Project) => all(p).flatMap(c => (c.text ? [c.text.text] : [])), group = (p: Project) => all(p).find(c => c.tpl)!.group!
const scene = (id: string, v: Record<string, string> = {}) => { const p = newProject(); applyTemplate(p, lib, id, 0, v); return p }
const times = (p: Project, word: string) => words(p).filter(w => w === word).length

describe('bracket', () => {
  it('sends the winners on, and waits for both scores', () => {
    const v = { size: '8', t1: 'A', t2: 'B', t3: 'C', t4: 'D', t5: 'E', t6: 'F', t7: 'G', t8: 'H', s1: '2', s2: '0', s3: '1', s4: '2', s5: '1', s6: '1', s7: '2', s8: '', f1: '0', f2: '10' }
    const [q, s, f] = matches(v); expect(q.map(m => m.a + m.b)).toEqual(['AB', 'CD', 'EF', 'GH']); expect(s.map(m => [m.a, m.b])).toEqual([['A', 'D'], ['', '']]); expect([f[0].a, f[0].b]).toEqual(['D', ''])
    expect(matches({ ...v, size: '4' }).map(r => r.length)).toEqual([2, 1])
  })
  it('a score typed in the form changes every later round, in the same pieces', () => {
    const p = scene('bracket'), g = group(p), ids = all(p).map(c => c.id); expect(times(p, 'Red Wolves')).toBe(4); expect(times(p, 'Night Owls')).toBe(1)
    fillScene(p, lib, g, { s2: '3' }); expect(times(p, 'Red Wolves')).toBe(1); expect(times(p, 'Night Owls')).toBe(4); expect(all(p).map(c => c.id)).toEqual(ids)
    fillScene(p, lib, g, { g1: '' }); expect(times(p, 'To be decided')).toBe(1); expect(words(toLanguage(p, lib, 'pt').project)).toEqual(expect.arrayContaining(['A definir', 'Quartas de final', 'Corujas da Noite']))
  })
  it('a name written on the canvas moves on too, and shows in the form', () => {
    const p = scene('bracket', { t1: 'Mine', t2: 'Other' }), g = group(p); all(p).find(c => c.text?.text === 'Other')!.text!.text = 'Second'
    expect(sceneValues(p, lib, g).t2).toBe('Second'); fillScene(p, lib, g, { s2: '5' }); expect(times(p, 'Second')).toBe(4); expect(times(p, 'Other')).toBe(0); expect(all(p)[0].tpl!.v.t2).toBe('Second')
  })
})

describe('forms', () => {
  for (const t of tournamentScenes) it(`${t.id}: every field is in the form once, and nothing else`, () => {
    for (const choice of ([{}, { size: '4' }, { count: '3' }, { count: '1' }] as Record<string, string>[]).filter(c => Object.entries(c).every(([k, x]) => t.params.find(q => q.key === k)?.options?.some(o => o[0] === x)))) {
      const v = { ...Object.fromEntries(t.params.map(q => [q.key, q.def])), ...choice }, keys = t.form!(v).flatMap(x => x.rows.flatMap(r => r.keys)), shown = t.params.filter(q => !q.when || q.when.slice(1).includes(v[q.when[0]])).map(q => q.key)
      expect([...keys].sort()).toEqual([...shown].sort())
    }
  })
  for (const t of tournamentScenes) it(`${t.id}: fields may be emptied and filled without rebuilding the scene`, () => {
    const p = scene(t.id), n = all(p).length, g = group(p), text = t.params.filter(q => q.type === 'text'), was = words(p)
    fillScene(p, lib, g, Object.fromEntries(text.map(q => [q.key, '']))); expect(all(p)).toHaveLength(n); fillScene(p, lib, g, Object.fromEntries(text.map(q => [q.key, q.def]))); expect(words(p)).toEqual(was)
  })
  it('spreads a pasted list over the fields', () => { expect(spreadLines('One\r\n\n Two \nThree', 'b', ['a', 'b', 'c'])).toEqual({ b: 'One', c: 'Two' }); expect(spreadLines('One', 'a', ['a'])).toEqual({}) })
})

describe('overlays', () => {
  it('have nothing that covers the frame', () => {
    const list = TEMPLATES.filter(t => t.overlay); expect(list.length).toBe(4)
    for (const t of list) for (const [width, height] of [[1920, 1080], [1080, 1920]]) { const p = newProject({ width, height }); applyTemplate(p, lib, t.id); for (const c of all(p)) expect(c.w * c.h, `${t.id} ${c.name}`).toBeLessThan(width * height * 0.35) }
  })
  it('a countdown shows the time left until its end', () => { expect([60, 59.97, 59, 1, 0.4, 0, 600, 3725].map(timeLeft)).toEqual(['01:00', '01:00', '00:59', '00:01', '00:01', '00:00', '10:00', '1:02:05']) })
  it('another length moves the end of the whole scene, around what comes after it', () => {
    const p = scene('starting-soon'), g = group(p); expect(projectDuration(p)).toBe(60); const token = all(p).find(c => c.text?.text === COUNTDOWN)!, next = newClip('shape', p, { start: 60, duration: 5 }); insertClip(p, next, p.tracks.find(t => t.clips.includes(token))!.id)
    fillScene(p, lib, g, { length: '120' }); for (const c of all(p)) if (c.tpl) expect(c.start + c.duration).toBeCloseTo(120); for (const t of p.tracks) for (let i = 1; i < t.clips.length; i++) expect(t.clips[i].start).toBeGreaterThanOrEqual(t.clips[i - 1].start + t.clips[i - 1].duration - 1e-3)
    fillScene(p, lib, g, { title: 'Soon' }); expect(projectDuration(p)).toBeCloseTo(120); fillScene(p, lib, g, { length: '30' }); expect(all(p).filter(c => c.tpl).every(c => c.start + c.duration < 30.01)).toBe(true)
    expect(words(readProject(JSON.parse(JSON.stringify(p))))).toContain(COUNTDOWN)
  })
})
