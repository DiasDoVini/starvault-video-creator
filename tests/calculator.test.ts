// The entries here are made up by hand. Only their shape follows what the calculator saves.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { BUILD_ITEMS, buildParams, parseSaved, readSaved, shownItems, storedBuilds, versusParams } from '../src/model/calculator'
import { newProject } from '../src/model/ops'
import { applyTemplate } from '../src/model/templates'
import type { Asset } from '../src/model/types'

const kit = JSON.parse(readFileSync('public/kit/manifest.json', 'utf8')), lib = { assets: kit.assets as Asset[], heroes: kit.heroes as { id: string; name: string }[] }
const price = (id: string) => lib.assets.find(a => a.id === id)!.item!.price
const side = (hero: string, cards: unknown = [], level = 10) => ({ hero, level, sl: 3, hp: 100, cards, mast: [null, null, null], plan: [] })
const duel = (a: unknown, b: unknown) => ({ sides: [a, b], dist: 10, maxTime: 60, abil: {}, rules: {}, v: 2 })
const HEROES = ['apex-9', 'artheya', 'caleo', 'cel-george-smith', 'daniel-slater', 'dr-j-stern', 'hbv', 'kali', 'marte', 'niederhorn', 'nitro', 'nemesis', 'r3-prometheus', 'rsd', 'ten-c-jones', 'vael-um', 'zara-lex']
const saved = (...list: unknown[]) => ({ v: 1, list })

describe('builds from the calculator', () => {
  it('reads a duel, with copies, official prices and both heroes', () => {
    const [s] = readSaved(saved({ id: 'a1', kind: 'duel', name: 'Mars beats Stern', at: 1700000000000, data: duel(side('marte', [['fury-glyph', 3], ['pathfinder-s-eye', 1]]), side('dr-j-stern', [['omni-ward', 2]])) }), lib)
    expect(s).toMatchObject({ id: 'a1', kind: 'duel', name: 'Mars beats Stern', at: 1700000000000 }); expect(s.builds.map(b => b.hero)).toEqual(['mars', 'stern'])
    expect(s.builds[0].items.map(i => [i.id, i.copies])).toEqual([['item-fury-glyph', 3], ['item-pathfinders-eye', 1]]); expect(s.builds[0].price).toBe(price('item-fury-glyph') * 3 + price('item-pathfinders-eye'))
    expect(versusParams(s)).toMatchObject({ hero: 'mars', hero2: 'stern' })
  })
  it('matches every hero but the one the kit does not have', () => {
    const found = Object.fromEntries(HEROES.map(h => [h, readSaved(duel(side(h), side('kali')), lib)[0].builds[0]]))
    expect(HEROES.filter(h => !found[h].hero)).toEqual(['nitro']); expect(new Set(HEROES.map(h => found[h].hero)).size).toBe(HEROES.length); expect(found.nitro).toMatchObject({ heroName: 'Nitro', missing: ['Nitro'] })
  })
  it('says which items did not match, and does not guess', () => {
    const [s] = readSaved(duel(side('kali', [['purple', 5], ['berserk', 1], ['no-such-thing', 2]]), side('torre')), lib); expect(s.builds[0].missing).toEqual(['Purple', 'No Such Thing']); expect(s.builds[0].items.map(i => i.id)).toEqual(['item-berserk'])
    expect(s.builds[1]).toMatchObject({ hero: '', heroName: 'Torre', missing: [] }); expect(versusParams(s)).toBeNull()
  })
  it('only names the hero of a table when a single one is shown', () => {
    const ac = [['overcharge', 1]], one = readSaved({ ac, tc: [], la: 12, lt: 5, hideRows: HEROES.filter(h => h !== 'caleo'), hideCols: [] }, lib)[0], many = readSaved({ ac, tc: [['omni-ward', 1]], hideRows: [], hideCols: [] }, lib)[0]
    expect(one.builds).toHaveLength(1); expect(one.builds[0]).toMatchObject({ hero: 'caleo', level: 12 }); expect(many.builds.map(b => [b.hero, b.heroName])).toEqual([['', ''], ['', '']]); expect(one.kind).toBe('matrix')
  })
  it('treats what it reads as untrusted', () => {
    for (const bad of [null, 1, 'x', [], {}, { list: 'x' }, { list: [null, 3, { data: null }, { data: { sides: 'x' } }, { data: { sides: [null, { hero: 5 }] } }] }, { ac: [] }, { sides: [] }]) expect(readSaved(bad, lib)).toEqual([])
    const [s] = readSaved(saved({ id: { x: 1 }, kind: 'evil', name: ['no'], at: 'now', data: duel(side('kali', [['berserk', -4], ['berserk', 1e9], [null, 1], ['__proto__', 1], 'overcharge', [{}, {}]], NaN), side('constructor')) }), lib)
    expect(s).toMatchObject({ id: 'n1', kind: 'duel', name: '', at: 0 }); expect(s.builds[0].items.map(i => [i.id, i.copies])).toEqual([['item-berserk', 99], ['item-overcharge', 1]]); expect(s.builds[0].level).toBe(0); expect(s.builds[1].hero).toBe('')
    expect(readSaved({ list: Array.from({ length: 5000 }, () => ({ id: 'same', data: duel(side('kali'), side('mars')) })) }, lib)).toHaveLength(300); expect(new Set(readSaved(saved(...[1, 2, 3].map(() => ({ id: 'same', data: duel(side('kali'), side('rsd')) }))), lib).map(x => x.id)).size).toBe(3)
    expect(readSaved(saved({ name: `${'<b>'.repeat(90)}`, data: duel(side('kali'), side('rsd')) }), lib)[0].name.length).toBeLessThanOrEqual(80)
  })
  it('reads pasted text in any of the shapes, and says no to anything else', () => {
    const d = duel(side('kali', [['berserk', 1]]), side('rsd')), entry = { id: 'x', kind: 'duel', name: 'N', data: d }
    for (const t of [saved(entry), [entry], entry, d]) expect(parseSaved(JSON.stringify(t), lib)[0].builds[0].hero).toBe('kali')
    expect(parseSaved(JSON.stringify(JSON.stringify(saved(entry))), lib)).toHaveLength(1); for (const t of ['', 'hello', '{"a":1}', '[]']) expect(() => parseSaved(t, lib)).toThrow()
  })
  it('lists the open duel first and then the newest, and survives a broken storage', () => {
    const entry = (id: string, at: number) => ({ id, kind: 'duel', name: id, at, data: duel(side('kali'), side('rsd')) }), store: Record<string, string> = { sv_saved: JSON.stringify(saved(entry('old', 1), entry('new', 2))), sv_duel: JSON.stringify(duel(side('mars', [['berserk', 1]]), side('kali'))) }
    expect(storedBuilds(k => store[k] ?? null, lib).map(s => s.id)).toEqual(['current-duel', 'new', 'old']); store.sv_saved = '{broken'; store.sv_duel = JSON.stringify(duel(side('marte'), side('kali'))); expect(storedBuilds(k => store[k] ?? null, lib)).toEqual([]); expect(storedBuilds(() => null, lib)).toEqual([])
  })
  it('fills the item build scene, and the total is the price of what it shows', () => {
    const names = lib.assets.filter(a => a.item?.price).slice(0, 14).map(a => a.id.slice(5)), [s] = readSaved(duel(side('kali', names.map(n => [n, 2])), side('rsd')), lib), b = s.builds[0], { shown, left } = shownItems(b)
    expect([shown.length, left.length]).toEqual([BUILD_ITEMS, 4]); expect(Math.max(...left.map(i => i.price))).toBeLessThanOrEqual(Math.min(...shown.map(i => i.price)))
    const p = newProject(); applyTemplate(p, lib, 'build', 0, buildParams(b, 'Mine')); const words = p.tracks.flatMap(t => t.clips).flatMap(c => (c.text ? [c.text.text] : []))
    expect(words).toContain(`Total price ${shown.reduce((t, i) => t + i.price * 2, 0).toLocaleString('en-US')}`); expect(words.filter(w => w === '×2')).toHaveLength(BUILD_ITEMS); expect(words).toContain('Mine')
  })
})
