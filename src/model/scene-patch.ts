import { DEEP, INK, LILAC, VIOLET } from './palette'
import type { Param, Template } from './templates'

const KINDS: NonNullable<Param['options']> = [['buff', 'Buff', 'Buff'], ['nerf', 'Nerf', 'Nerf'], ['change', 'Change', 'Ajuste'], ['none', 'No line', 'Sem linha']]
const TINT: Record<string, string> = { buff: '#4be04b', nerf: '#ff5261', change: '#59a5ff' }
// The samples have no digits on purpose: the kit has no patch history, and nothing here may pass for real balance data
const row = (n: number, def: string, defPt: string, kind: string): Param[] => [
  { key: `line${n}`, name: `Line ${n}, as “stat: before → after”`, namePt: `Linha ${n}, como “atributo: antes → depois”`, type: 'text', def, defPt },
  { key: `kind${n}`, name: `Line ${n}`, namePt: `Linha ${n}`, type: 'choice', def: kind, options: KINDS },
]
/** Splits "stat: before → after". The arrow may be typed as ->. */
export function readLine(s: string): [stat: string, values: string] {
  const i = s.indexOf(':'), tidy = (t: string) => t.replace(/\s*(?:->|=>|→)\s*/g, ' → ').trim()
  return i < 0 ? [tidy(s), ''] : [s.slice(0, i).trim(), tidy(s.slice(i + 1))]
}

export const patchScene: Template = {
  id: 'before-after', name: 'Before and after', namePt: 'Antes e depois', about: 'A hero, skill or item between two versions. You type the numbers', aboutPt: 'Um herói, habilidade ou item entre duas versões. Você digita os números', for: 'any', dur: 6,
  params: [
    { key: 'show', name: 'Compare', namePt: 'Comparar', type: 'choice', def: 'hero', options: [['hero', 'A hero', 'Um herói'], ['skill', 'A skill', 'Uma habilidade'], ['item', 'An item', 'Um item']] },
    { key: 'hero', name: 'Hero', namePt: 'Herói', type: 'hero', def: 'mars', when: ['show', 'hero', 'skill'] }, { key: 'index', name: 'Skill number', namePt: 'Habilidade', type: 'skill', def: '1', when: ['show', 'skill'] }, { key: 'item', name: 'Item', namePt: 'Item', type: 'item', def: 'item-phoenix-stone', when: ['show', 'item'] },
    { key: 'title', name: 'Name', namePt: 'Nome', type: 'text', def: '' }, { key: 'versions', name: 'Versions', namePt: 'Versões', type: 'text', def: 'Old version → New version', defPt: 'Versão antiga → Versão nova' },
    ...row(1, 'First stat: ? → ?', 'Primeiro atributo: ? → ?', 'buff'), ...row(2, 'Second stat: ? → ?', 'Segundo atributo: ? → ?', 'nerf'), ...row(3, 'Third stat: ? → ?', 'Terceiro atributo: ? → ?', 'change'),
  ],
  build: c => {
    const { w, h, u, v } = c, wide = w > h * 1.3, tall = h > w * 1.5, pt = v.lang === 'pt', hero = v.show === 'hero'
    const list = c.skills(v.hero), skill = list[Math.max(0, (parseInt(v.index) || 1) - 1) % Math.max(1, list.length)], a = hero ? c.hero(v.hero) : v.show === 'item' ? c.asset(v.item) : skill
    const name = v.title || (hero ? c.heroName(v.hero) : v.show === 'item' ? a?.name : a?.name.split(': ')[1] ?? a?.name) || ''
    // wide: picture on the left, words on the right. tall: one under the other. In between, the picture sits beside the name and the lines go below
    const cx = wide ? w * 0.69 : tall ? w / 2 : w * 0.63, cw = wide ? w * 0.52 : tall ? w * 0.9 : w * 0.64, rx = wide ? cx : w / 2, rw = wide ? cw : w * 0.9
    const [px, py, pic] = wide ? [w * 0.22, h * 0.52, hero ? h * 0.86 : 480 * u] : tall ? [w / 2, h * 0.22, (hero ? 640 : 460) * u] : [w * 0.17, h * 0.175, (hero ? 300 : 260) * u]
    c.shape('rect', w / 2, h / 2, w, h, INK, { fill2: DEEP })
    c.shape('slant', px, wide ? h / 2 : py, wide ? w * 0.34 : tall ? w * 0.82 : w * 0.25, wide ? h * 1.1 : tall ? 520 * u : h * 0.26, DEEP, { fill2: VIOLET, opacity: 0.9, ...slide(0.05, 0.5) })
    c.img(a, px, py, pic, { by: 'fit', glow: VIOLET, glowSize: 36 * u, start: 0.2, animIn: { type: 'pop', dur: 0.45 } })
    c.text(name, cx, h * (wide ? 0.165 : tall ? 0.435 : 0.13), cw, (wide ? 190 : tall ? 180 : 150) * u, { lines: 1, weight: 700, align: tall ? 'center' : 'left' }, slide(0.3))
    c.text(v.versions, cx, h * (wide ? 0.275 : tall ? 0.495 : 0.225), cw, 40 * u, { lines: 1, font: 'Orbitron', weight: 600, color: LILAC, align: tall ? 'center' : 'left' }, { start: 0.45, animIn: { type: 'fade', dur: 0.4 } })
    const rows = [1, 2, 3].flatMap(n => (TINT[v[`kind${n}`]] ? [{ line: readLine(v[`line${n}`]), kind: v[`kind${n}`] }] : [])), gap = (wide ? 218 : tall ? 214 : (h * 0.68) / u / 3) * u, rh = gap - 26 * u, top = h * (wide ? 0.64 : tall ? 0.69 : 0.645)
    rows.forEach(({ line, kind }, i) => {
      const y = top + (i - (rows.length - 1) / 2) * gap, at = 0.7 + i * 0.35, tint = TINT[kind], in2 = { start: at + 0.12, animIn: { type: 'fade' as const, dur: 0.25 } }, left = rx - rw / 2, word = KINDS.find(k => k[0] === kind)!, long = line[0].length * 0.47 * 46 * u > rw * 0.42
      c.shape('notch', rx, y, rw, rh, 'rgba(255,255,255,0.07)', { stroke: tint, sw: 4 * u, ...slide(at, 0.35) })
      c.text(line[0] || ' ', left + rw * 0.25, y - 24 * u, rw * 0.42, (long ? 46 : 76) * u, { lines: long ? 2 : 1, weight: 600, align: 'left', lineHeight: 0.85 }, in2)
      c.text(word[pt ? 2 : 1], left + rw * 0.25, y + 50 * u, rw * 0.42, 28 * u, { lines: 1, font: 'Orbitron', weight: 700, color: tint, align: 'left' }, in2)
      c.text(line[1] || ' ', left + rw * 0.715, y + 8 * u, rw * 0.49, 88 * u, { lines: 1, weight: 700, color: tint, align: 'right', lineHeight: 0.85 }, { ...in2, start: at + 0.22 })
      c.sound('sfx-select', at, 0.45)
    })
    c.sound('sfx-whoosh', 0, 0.45)
  },
}
const slide = (start: number, dur = 0.4) => ({ start, animIn: { type: 'slide-left' as const, dur } })
