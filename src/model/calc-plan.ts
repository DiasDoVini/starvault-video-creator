// The strategy board, the teams and the range view of the Starvault calculator, which keeps them in this same browser.
// Only their storage format is known here, and the strategy board there is still changing, so everything is read
// defensively: what is not understood is left out and reported, and nothing here throws.
import { kitHero, spell } from './calculator'
import { LIMITS, readBoard } from './board'
import { applyTemplate, type TemplateLibrary } from './templates'
import { createBoard, MAP } from './tactics'
import type { Project, Side } from './types'

export const PLAN_KEY = 'sv_plan', TEAMS_KEY = 'sv_teams', RANGE_KEY = 'sv_range'
/** A board before readBoard checks it: what each step of the calculator becomes. */
export type RawBoard = Record<string, unknown>
export type CalcKind = 'plan' | 'teams' | 'range'

/** A hero of the calculator: the kit's id when the kit has it, and the calculator's own key otherwise. */
export interface CalcHero { key: string; hero: string; name: string; inKit: boolean }
export interface CalcPlan { teams: [CalcHero[], CalcHero[]]; steps: { name: string; pos: Record<string, [number, number]>; arrows: { side: Side; a: [number, number]; b: [number, number] }[] }[]; leftOut: string[] }
export interface CalcTeams { teams: [CalcHero[], CalcHero[]]; leftOut: string[] }
export interface CalcRange { heroes: { who: CalcHero; at: [number, number]; aim: [number, number] }[]; leftOut: string[] }

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const list = (v: unknown, max: number): unknown[] => (Array.isArray(v) ? v.slice(0, max) : [])
const pt = (v: unknown): [number, number] | null => {
  if (!Array.isArray(v) || v.length < 2) return null
  const [x, y] = [Number(v[0]), Number(v[1])]
  return Number.isFinite(x) && Number.isFinite(y) ? [Math.round(Math.min(1, Math.max(0, x)) * 1e4) / 1e4, Math.round(Math.min(1, Math.max(0, y)) * 1e4) / 1e4] : null
}
/** Order is the blue team of the calculator and starts at the bottom left of the official map; Chaos is the red one, at the top right. */
const SIDE: [Side, Side] = ['order', 'chaos']
const TEAM = 5

function heroOf(raw: unknown, lib: TemplateLibrary): CalcHero | null {
  if (typeof raw !== 'string' || !/^[a-z0-9][a-z0-9-]{0,39}$/i.test(raw)) return null
  const key = raw.toLowerCase(), h = kitHero(key, lib)
  return h ? { key, hero: h.id, name: h.name, inKit: lib.assets.some(a => a.id === `portrait-${h.id}`) } : { key, hero: key, name: spell(key), inKit: false }
}
const notInKit = (heroes: CalcHero[]) => [...new Set(heroes.filter(h => !h.inKit).map(h => h.name))]
const say = (heroes: CalcHero[]) => { const out = notInKit(heroes); return out.length ? [`Not in the kit, shown with the name only: ${out.join(', ')}`] : [] }

/** The strategy board: ten heroes on the map, moved step by step, with arrows. Null when there is none. */
export function readPlan(raw: unknown, lib: TemplateLibrary): CalcPlan | null {
  const d = obj(raw), rawSteps = Array.isArray(d.steps) ? d.steps : []
  if (!Array.isArray(d.teams) || !rawSteps.length) return null
  const teams = [0, 1].map(t => list(obj(list(d.teams, 2)[t]).heroes, TEAM).map(h => heroOf(obj(h).hero, lib))) as (CalcHero | null)[][]
  const ids = teams.flatMap((l, t) => l.flatMap((h, i) => (h ? [`${t}-${i}`] : [])))
  if (!ids.length) return null
  let arrowsOut = 0
  const steps = rawSteps.slice(0, LIMITS.steps).map(s => {
    const o = obj(s), pos: Record<string, [number, number]> = {}, where = obj(o.pos)
    for (const id of ids) { const p = Object.hasOwn(where, id) ? pt(where[id]) : null; if (p) pos[id] = p }
    const all = list(o.arrows, 200).map(obj).flatMap(a => { const from = pt(a.a), to = pt(a.b); return from && to ? [{ side: SIDE[a.t === 1 ? 1 : 0], a: from, b: to }] : [] })
    const room = Math.max(0, LIMITS.lines - TEAM * 2), arrows = all.slice(0, room)
    arrowsOut += all.length - arrows.length
    return { name: typeof o.name === 'string' ? o.name.replace(/\s+/g, ' ').trim().slice(0, 80) : '', pos, arrows }
  })
  const heroes = teams.flat().filter((h): h is CalcHero => !!h), leftOut = [...say(heroes)]
  if (rawSteps.length > LIMITS.steps) leftOut.push(`Steps after the ${LIMITS.steps}th: ${rawSteps.length - LIMITS.steps}`)
  if (arrowsOut) leftOut.push(`Arrows over ${LIMITS.lines - TEAM * 2} in one step: ${arrowsOut}`)
  if (Object.keys(obj(d.routes)).length) leftOut.push('The heroes’ planned routes and the creep waves')
  return { teams: teams.map(l => l.map(h => h ?? { key: '', hero: '', name: '', inKit: false })) as CalcPlan['teams'], steps, leftOut }
}

/** Two teams of five, as the teams page keeps them. Null when both are empty. */
export function readTeams(raw: unknown, lib: TemplateLibrary): CalcTeams | null {
  const d = obj(raw), teams = [0, 1].map(t => list(list(d.teams, 2)[t], TEAM).map(h => heroOf(h, lib)).filter((h): h is CalcHero => !!h)) as [CalcHero[], CalcHero[]]
  if (!teams[0].length && !teams[1].length) return null
  return { teams, leftOut: say(teams.flat()) }
}

/** Heroes placed on the map with where each one aims. The calculator does not save the size of the attacks. */
export function readRange(raw: unknown, lib: TemplateLibrary): CalcRange | null {
  const heroes = list(obj(raw).list, 10).map(obj).flatMap(p => { const who = heroOf(p.hero, lib), at = pt(p.at), aim = pt(p.aim); return who && at && aim ? [{ who, at, aim }] : [] })
  if (!heroes.length) return null
  return { heroes, leftOut: [...say(heroes.map(h => h.who)), 'How far each attack reaches: the calculator does not save it'] }
}

export interface CalcFound { plan: CalcPlan | null; teams: CalcTeams | null; range: CalcRange | null }
/** What the calculator left in this browser. Never throws. */
export function storedPlans(read: (key: string) => string | null, lib: TemplateLibrary): CalcFound {
  const get = (key: string) => { try { const s = read(key); return s && s.length < 3e6 ? JSON.parse(s) as unknown : null } catch { return null } }
  const safe = <T,>(f: () => T | null) => { try { return f() } catch { return null } }
  return { plan: safe(() => readPlan(get(PLAN_KEY), lib)), teams: safe(() => readTeams(get(TEAMS_KEY), lib)), range: safe(() => readRange(get(RANGE_KEY), lib)) }
}

/* ---------- into projects ---------- */
const tokenId = (t: number, i: number) => `${t ? 'r' : 'b'}${i + 1}`
/** The strategy as a tactical board: the heroes start where the first step has them, and each step walks them to the next. */
export function planBoard(plan: CalcPlan): RawBoard {
  const tokens = plan.teams.flatMap((l, t) => l.flatMap((h, i) => { const p = plan.steps[0].pos[`${t}-${i}`]; return h.hero && p ? [{ id: tokenId(t, i), hero: h.hero, side: SIDE[t], x: p[0], y: p[1] }] : [] }))
  const steps = plan.steps.map((s, k) => {
    const walks = k === 0 ? [] : tokens.flatMap(tk => {
      const id = `${tk.side === 'order' ? 0 : 1}-${Number(tk.id.slice(1)) - 1}`, a = plan.steps.slice(0, k).reverse().map(x => x.pos[id]).find(Boolean), b = s.pos[id]
      return a && b && Math.hypot(a[0] - b[0], a[1] - b[1]) > 2e-3 ? [{ id: `w${k}${tk.id}`, token: tk.id, points: [a, b] }] : []
    })
    const arrows = s.arrows.map((a, i) => ({ id: `a${k}x${i}`, side: a.side, points: [a.a, a.b] }))
    return { id: `s${k + 1}`, text: s.name, lines: [...walks, ...arrows] }
  })
  return { size: 0.07, keep: true, tokens, steps }
}
/** The range view as a still board: each hero where it stands, with an arrow to where it aims. */
export function rangeBoard(r: CalcRange): RawBoard {
  const tokens = r.heroes.map((h, i) => ({ id: `h${i + 1}`, hero: h.who.hero, side: 'neutral' as Side, x: h.at[0], y: h.at[1] }))
  const lines = r.heroes.flatMap((h, i) => (Math.hypot(h.at[0] - h.aim[0], h.at[1] - h.aim[1]) > 0.01 ? [{ id: `aim${i + 1}`, side: 'neutral' as Side, points: [h.at, h.aim], dash: true }] : []))
  return { size: 0.07, keep: true, tokens, steps: [{ id: 's1', text: '', lines }] }
}
/** Both teams around their bases, for a picture. */
export function teamsBoard(t: CalcTeams): RawBoard {
  const homes: [number, number][] = [[0.13, 0.87], [0.87, 0.13]]
  const tokens = t.teams.flatMap((l, k) => l.map((h, i) => { const a = (i / Math.max(1, l.length)) * Math.PI * 2 - Math.PI / 4, r = l.length > 1 ? 0.085 : 0; return { id: tokenId(k, i), hero: h.hero, side: SIDE[k], x: homes[k][0] + Math.cos(a) * r, y: homes[k][1] + Math.sin(a) * r } }))
  return { size: 0.075, keep: true, tokens, steps: [{ id: 's1', text: '', lines: [] }] }
}

type Lang = 'en' | 'pt'
const TEAM_NAMES: [string, string][] = [['Blue team', 'Time azul'], ['Red team', 'Time vermelho']]
/** Puts what the calculator saved on a project. Returns the new clips' groups or ids, and where they end. */
export function addFromCalculator(p: Project, lib: TemplateLibrary, kind: CalcKind, found: CalcFound, start = 0, lang: Lang = 'en'): { ids: string[]; end: number } {
  const at = p.kind === 'image' ? 0 : start, clipsOf = (g: string) => p.tracks.flatMap(t => t.clips).filter(c => c.group === g)
  const board = (b: RawBoard) => { const g = createBoard(p, { board: readBoard(b), start: at, asset: MAP }), cs = clipsOf(g); return { ids: cs.map(c => c.id), end: Math.max(at, ...cs.map(c => c.start + c.duration)) } }
  if (kind === 'plan') { if (!found.plan) throw new Error('The calculator has no strategy saved in this browser'); return board(planBoard(found.plan)) }
  if (kind === 'range') { if (!found.range) throw new Error('The calculator has no heroes on its range view in this browser'); return board(rangeBoard(found.range)) }
  const t = found.teams
  if (!t) throw new Error('The calculator has no teams saved in this browser')
  if (p.kind === 'image') return board(teamsBoard(t))
  const name = (k: 0 | 1) => TEAM_NAMES[k][lang === 'pt' ? 1 : 0], ids: string[] = []
  let now = at
  const put = (id: string, params: Record<string, string>, dur: number) => { ids.push(...applyTemplate(p, lib, id, now, { lang, ...params }, dur)); now += dur }
  const face = (k: 0 | 1) => t.teams[k].find(h => h.inKit)?.hero
  if (face(0) && face(1)) put('versus', { hero: face(0)!, hero2: face(1)!, left: name(0), right: name(1) }, 3.5)
  for (const k of [0, 1] as const) {
    const l = t.teams[k]
    if (!l.length) continue
    const params: Record<string, string> = { team: name(k), note: lang === 'pt' ? 'Escalação da calculadora' : 'Line-up from the calculator', count: String(Math.min(5, Math.max(3, l.length))) }
    // the kit's heroes get their picture and a place for the player's name; one the kit lacks keeps at least its name
    for (let i = 0; i < 5; i++) { const h = l[i]; params[`p${i + 1}`] = !h ? '' : h.inKit ? (lang === 'pt' ? `Jogador ${i + 1}` : `Player ${i + 1}`) : h.name; params[`h${i + 1}`] = h?.inKit ? h.hero : '' }
    put('lineup', params, 7)
  }
  return { ids, end: now }
}
