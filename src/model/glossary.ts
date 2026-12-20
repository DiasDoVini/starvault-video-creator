// Names of the game that a speech model has never heard. What it wrote instead is close in sound, so that is how they are found.
import type { Asset, Hero, Word } from './types'

/** How the names of the kit are said, when that is not how they are written. */
const SPOKEN: Record<string, string[]> = { jones: ['Lieutenant Jones'], smith: ['Colonel Smith'], prometheus: ['Prometheus'], slater: ['Daniel Slater', 'Slater'] }
const GAME = ['STARVAULT', 'Meta Quest']
/** Wrong ways already seen, with the sound they stand for. */
const KNOWN: Record<string, string[]> = {
  Artheya: ['arthia', 'arteia', 'artheia', 'arthea', 'artea', 'ateia', 'artheon', 'archaea', 'arteya', 'art hea'], Neiderhorn: ['niederhorn', 'meter horn', 'meterhorn', 'needer horn', 'nider horn', 'nidahorn'], Nemesis: ['anemezes', 'anemezis', 'anemesis', 'nem meses', 'nemises'],
  'Vael Um': ['vale um', 'vile um', 'veil um', 'vaelum', 'vale oom'], 'Zara Lex': ['sarah lex', 'zara lacks', 'sara lex', 'zaralex'], Caleo: ['kaleo', 'caleu', 'galeo'], Kali: ['callie', 'cali', 'kaley'], 'Apex-9': ['apex nine', 'apex 9', 'apex nove', 'ape x9'],
  'Haste Rune': ['haste broom', 'haste room', 'hastroon', 'haste run', 'haste ruin'], 'Void Shield': ['void shielded', 'voice shield', 'avoid shield'],
  HBV: ['h b v', 'agabeve', 'h.b.v.'], RSD: ['r s d', 'erre esse de', 'r.s.d.'], STARVAULT: ['star vault', 'star volt', 'starvolt', 'estar volt', 'star fault'],
}
/** Words that people really say, so a name is never put in their place. */
const PLAIN = new Set('stern mars haste thorn smith jones master marks void wisdom desperate desperado overcharge oblivion vitality respawn underdog berserk harvest version nemesis column colony collie party partia marta martha artery arena'.split(' '))

/** Two spellings with the same sound become the same letters. */
export function sound(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]/gu, '').replace(/ph/g, 'f').replace(/th/g, 't').replace(/sh|ch/g, 'x').replace(/ck|[cq]/g, 'k').replace(/ee|ea|ie|ei|ey|y/g, 'i').replace(/oo|ou|u/g, 'o').replace(/z/g, 's').replace(/w/g, 'v').replace(/h/g, '').replace(/(.)\1+/g, '$1')
}
export function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next }
  return row[b.length]
}
/** Heroes first, then their skills and the items, then what the person added. */
export function terms(lib: { heroes: Hero[]; assets: Asset[] }, own: string[] = []): string[] {
  const heroes = lib.heroes.flatMap(h => SPOKEN[h.id] ?? (/\./.test(h.name) ? [] : [h.name.replace(/^R3-/, '')]))
  const skills = lib.assets.filter(a => a.cat === 'skill').map(a => a.name.split(': ')[1] ?? ''), items = lib.assets.filter(a => a.cat === 'item' && a.item).map(a => a.name)
  return [...new Set([...own.map(x => x.trim()), ...heroes, ...GAME, ...items, ...skills].filter(x => x.length > 1))]
}
/** What the model is told before it listens. It only has room for the names that matter most. */
export const hintOf = (list: string[], max = 18) => `STARVAULT: ${list.filter(x => !GAME.includes(x)).slice(0, max).join(', ')}.`

const bare = (w: string) => /^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/su.exec(w)!.slice(1) as [string, string, string]
export interface Fix { at: number; count: number; from: string; to: string }
/** Where a name was most likely misheard. A word the model was sure of is only changed for a known mistake or a very near sound. */
export function misheard(words: Word[], list: string[]): Fix[] {
  const want = list.map(to => ({ to, n: to.split(/[\s-]+/).length, s: sound(to), known: new Set((KNOWN[to] ?? []).map(sound)) })).sort((a, b) => b.s.length - a.s.length), out: Fix[] = []
  for (let i = 0; i < words.length; i++) {
    let best: (Fix & { off: number }) | undefined
    for (const t of want) for (let n = Math.max(1, t.n - 1); n <= Math.min(3, t.n + 1, words.length - i); n++) {
      const run = words.slice(i, i + n), parts = run.map(w => bare(w.w)), from = parts.map(x => x[1]).join(' ')
      if (!from || parts.slice(0, -1).some(x => x[2]) || parts.slice(1).some(x => x[0])) continue // a comma between them
      if (run.some((w, j) => j && w.t - (run[j - 1].t + run[j - 1].d) > 0.5)) continue
      const near = (x: string) => t.known.has(x) ? 0 : distance(x, t.s) / Math.max(x.length, t.s.length), s = sound(from), off = near(s)
      if (n > 1 && [parts.slice(1), parts.slice(0, -1)].some(x => near(sound(x.map(y => y[1]).join(' '))) <= off)) continue // "a arteia" is "a Artheya"
      if (n === 1 && t.n === 1 && s === t.s && from !== t.to && PLAIN.has(from.toLowerCase())) continue
      const sure = run.every(w => (w.p ?? 1) >= 0.5), low = n === 1 && from === from.toLowerCase()
      const room = from === t.to || t.known.has(s) ? 1 : t.s.length < 4 ? 0 : n === 1 && PLAIN.has(from.toLowerCase()) ? 0 : t.n > 1 ? 0.22 : t.s.length < 6 ? 0 : sure ? (low ? 0.13 : 0.26) : 0.3
      const score = off - 0.15 * (t.n - 1) // "Haste Roon" is the Haste Rune, not a Haste and something else
      if (off <= room && (!best || score < best.off)) best = { at: i, count: n, from, to: t.to, off: score }
    }
    if (best) { const { off: _, ...fix } = best; if (fix.from !== fix.to) out.push(fix); i += best.count - 1 }
  }
  return out
}
/** Puts the names in. Each one remembers what was heard, so it can be undone. */
export function fixNames(words: Word[], fixes: Fix[]): Word[] {
  const out: Word[] = []
  for (let i = 0; i < words.length;) {
    const f = fixes.find(x => x.at === i)
    if (!f) { out.push(words[i++]); continue }
    const run = words.slice(i, i + f.count), last = run.at(-1)!, a = bare(run[0].w)[0], z = bare(last.w)[2]
    const to = (a + f.to + z).split(' '), size = to.reduce((n, w) => n + w.length + 2, 0); let t = run[0].t
    to.forEach((w, j) => { const d = ((last.t + last.d - run[0].t) * (w.length + 2)) / size; out.push({ t, d, w, was: j ? '' : run.map(x => x.w).join(' ') }); t += d })
    i += f.count
  }
  return out
}
