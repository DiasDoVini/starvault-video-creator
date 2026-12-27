// Builds and duels saved by the Starvault calculator, which lives on the same site and keeps them in the browser.
// Only its storage format is known here. Names and prices come from our own kit, and whatever does not match is reported.
import type { TemplateLibrary } from './templates'
import { isItem, type Asset } from './types'

export const CALCULATOR = 'https://diasdovini.github.io/starvault-matriz/'
export const SAVED_KEY = 'sv_saved', DUEL_KEY = 'sv_duel'
/** The item build scene has this many places. */
export const BUILD_ITEMS = 10

export interface BuildItem { id: string; name: string; copies: number; price: number }
export interface Build {
  /** Id of the hero in the kit, or empty when the calculator did not say which one, or we do not have it. */
  hero: string; heroName: string; level: number; items: BuildItem[]
  /** Official price of everything, with copies. */
  price: number
  /** Names the kit does not have, as written by the calculator. */
  missing: string[]
}
export interface Saved { id: string; kind: 'matrix' | 'duel'; name: string; at: number; current?: boolean; builds: Build[] }

const bare = (s: string) => s.normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase()
// the calculator spells these heroes in another way
const SPELLING: Record<string, string> = { marte: 'mars', niederhorn: 'neiderhorn', 'cel-george-smith': 'smith', 'dr-j-stern': 'stern', 'ten-c-jones': 'jones' }
const HEROES = ['apex-9', 'artheya', 'caleo', 'cel-george-smith', 'daniel-slater', 'dr-j-stern', 'hbv', 'kali', 'marte', 'niederhorn', 'nitro', 'nemesis', 'r3-prometheus', 'rsd', 'ten-c-jones', 'vael-um', 'zara-lex']
/** Things the calculator can fight that are not heroes. */
const OTHERS = ['torre', 'core', 'creep-lane', 'creep-forest', 'titan', 'titan-team']

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const list = (v: unknown, max: number): unknown[] => (Array.isArray(v) ? v.slice(0, max) : [])
const word = (v: unknown, max = 80) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const whole = (v: unknown, d: number, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : d)
/** A key of the calculator made readable, for what we cannot match. */
export const spell = (key: string) => key.split(/[-_\s]+/).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ')

/** The kit's hero for a key of the calculator, which spells some of them in its own way. */
export function kitHero(key: string, lib: TemplateLibrary) {
  const want = bare(Object.hasOwn(SPELLING, key) ? SPELLING[key] : key)
  return lib.heroes.find(h => bare(h.id) === want || bare(h.name) === want)
}

function reader(lib: TemplateLibrary) {
  const items = new Map<string, Asset>()
  for (const a of lib.assets) if (isItem(a) && a.item && !items.has(bare(a.name))) items.set(bare(a.name), a)
  const heroes = new Map(lib.heroes.flatMap(h => [[bare(h.name), h] as const, [bare(h.id), h] as const]))
  const heroOf = (key: string) => heroes.get(bare(Object.hasOwn(SPELLING, key) ? SPELLING[key] : key))
  const build = (hero: string, level: unknown, cards: unknown): Build => {
    const h = hero ? heroOf(hero) : undefined, missing = hero && !h && !OTHERS.includes(hero) ? [spell(hero)] : [], found = new Map<string, BuildItem>()
    for (const c of list(cards, 100)) {
      const [key, n] = Array.isArray(c) ? c : [c, 1], name = word(key, 60), a = name && items.get(bare(name))
      if (!name) continue
      if (!a) { missing.push(spell(name)); continue }
      const was = found.get(a.id), copies = whole(n, 1, 1, 99)
      if (was) was.copies = Math.min(99, was.copies + copies); else found.set(a.id, { id: a.id, name: a.name, copies, price: a.item!.price })
    }
    const all = [...found.values()]
    return { hero: h?.id ?? '', heroName: h?.name ?? (hero ? spell(hero) : ''), level: whole(level, 0, 0, 99), items: all, price: all.reduce((t, i) => t + i.price * i.copies, 0), missing: [...new Set(missing)] }
  }
  const duel = (raw: unknown) => list(obj(raw).sides, 2).map(obj).filter(s => typeof s.hero === 'string').map(s => build(word(s.hero, 60), s.level, s.cards))
  /** The matrix compares every hero that was not hidden. Only when a single one is left do we know whose build it is. */
  const matrix = (raw: unknown) => {
    const d = obj(raw), only = (hidden: unknown) => { const off = list(hidden, 100), left = HEROES.filter(k => !off.includes(k)); return left.length === 1 ? left[0] : '' }
    return [build(only(d.hideRows), d.la, d.ac), build(only(d.hideCols), d.lt, d.tc)].filter(b => b.items.length || b.missing.length)
  }
  return (raw: unknown): Pick<Saved, 'kind' | 'builds'> | null => {
    const d = obj(raw)
    if (Array.isArray(d.sides)) { const builds = duel(d); return builds.length ? { kind: 'duel', builds } : null }
    if (Array.isArray(d.ac) || Array.isArray(d.tc)) { const builds = matrix(d); return builds.length ? { kind: 'matrix', builds } : null }
    return null
  }
}

/** Reads anything the calculator saves: the whole list, one entry of it, or what is inside an entry. Never throws: what is not a build is left out. */
export function readSaved(raw: unknown, lib: TemplateLibrary): Saved[] {
  const read = reader(lib), d = obj(raw), entries = Array.isArray(raw) ? raw.slice(0, 300) : Array.isArray(d.list) ? d.list.slice(0, 300) : [raw], seen = new Set<string>()
  return entries.flatMap((e, i): Saved[] => {
    const o = obj(e), r = read(o.data ?? o)
    if (!r) return []
    let id = word(o.id, 40) || `n${i + 1}`
    while (seen.has(id)) id += '-2'
    seen.add(id)
    return [{ ...r, id, name: word(o.name), at: whole(o.at, 0, 0, 8.64e15) }]
  })
}
/** Text a person pasted. Throws when it is not JSON or has nothing of the calculator in it. */
export function parseSaved(text: string, lib: TemplateLibrary): Saved[] {
  let raw: unknown
  if (text.length > 3e6) throw new Error('That text is too long')
  try { raw = JSON.parse(text) } catch { throw new Error('That is not the text of a saved build') }
  if (typeof raw === 'string') try { raw = JSON.parse(raw) } catch { /* it was not wrapped twice */ }
  const out = readSaved(raw, lib)
  if (!out.length) throw new Error('There is no build in that text')
  return out
}
/** What the calculator left in this browser, newest first, with the duel that is open there now. */
export function storedBuilds(read: (key: string) => string | null, lib: TemplateLibrary): Saved[] {
  const get = (key: string) => { try { return JSON.parse(read(key) ?? 'null') as unknown } catch { return null } }
  const saved = readSaved(get(SAVED_KEY), lib).sort((a, b) => b.at - a.at), open = readSaved(get(DUEL_KEY), lib).filter(d => d.builds.some(b => b.items.length)).map(d => ({ ...d, id: 'current-duel', current: true }))
  return [...open, ...saved]
}

/** What the scene can show of a build. The most expensive items stay when there are too many. */
export function shownItems(b: Build) {
  const keep = new Set([...b.items].sort((x, y) => y.price * y.copies - x.price * x.copies).slice(0, BUILD_ITEMS))
  return { shown: b.items.filter(i => keep.has(i)), left: b.items.filter(i => !keep.has(i)) }
}
/** Params of the item build scene. The total is the official price of what the scene shows. */
export function buildParams(b: Build, title: string, hero = b.hero): Record<string, string> {
  const { shown } = shownItems(b)
  return {
    hero, title, copies: shown.map(i => i.copies).join(','), total: 'yes',
    ...Object.fromEntries(Array.from({ length: BUILD_ITEMS }, (_, i) => [`item${i + 1}`, shown[i]?.id ?? ''])),
  }
}
/** Params of the versus scene, or null when the kit does not have both heroes. */
export const versusParams = (s: Saved): Record<string, string> | null => (s.kind === 'duel' && s.builds.length === 2 && s.builds.every(b => b.hero) ? { hero: s.builds[0].hero, hero2: s.builds[1].hero, left: '', right: '' } : null)
