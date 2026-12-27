// The strategies, teams and range views here are made up by hand. Only their shape follows what the calculator saves.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { LIMITS } from '../src/model/board'
import { addFromCalculator, planBoard, readPlan, readRange, readTeams, storedPlans, PLAN_KEY, RANGE_KEY, TEAMS_KEY } from '../src/model/calc-plan'
import { newProject } from '../src/model/ops'
import { boardGroups, findBoard, knowPortraits, tag } from '../src/model/tactics'
import type { Asset, Project } from '../src/model/types'

const kit = JSON.parse(readFileSync('public/kit/manifest.json', 'utf8')), lib = { assets: kit.assets as Asset[], heroes: kit.heroes as { id: string; name: string }[] }
knowPortraits(h => lib.assets.some(a => a.id === `portrait-${h}`))
const BLUE = ['marte', 'dr-j-stern', 'caleo', 'nitro', 'kali'], RED = ['artheya', 'nemesis', 'hbv', 'ten-c-jones', 'zara-lex']
const ids = [0, 1].flatMap(t => [0, 1, 2, 3, 4].map(i => `${t}-${i}`))
const at = (dx = 0) => Object.fromEntries(ids.map((id, k) => [id, [Math.min(1, 0.1 + k * 0.08 + dx), 0.5]]))
const plan = (steps: unknown[], extra = {}) => ({ on: true, teams: [BLUE, RED].map(l => ({ level: 10, sl: 3, credits: 14000, siege: 0, heroes: l.map(hero => ({ hero, kit: 'sim' })) })), steps, routes: {}, calm: [], ...extra })
const clips = (p: Project) => p.tracks.flatMap(t => t.clips)

describe('strategy from the calculator', () => {
  const raw = plan([{ name: 'Start', pos: at(), arrows: [] }, { name: 'Push top', pos: { ...at(), '0-0': [0.4, 0.2] }, arrows: [{ t: 1, a: [0.9, 0.1], b: [0.5, 0.5] }] }, { name: 'Take the tower', pos: { ...at(), '0-0': [0.6, 0.1] }, arrows: [] }])
  it('reads both teams, matching the kit and keeping the hero it lacks by name', () => {
    const p = readPlan(raw, lib)!
    expect(p.teams[0].map(h => h.hero)).toEqual(['mars', 'stern', 'caleo', 'nitro', 'kali']); expect(p.teams[0][3]).toMatchObject({ name: 'Nitro', inKit: false })
    expect(p.steps.map(s => s.name)).toEqual(['Start', 'Push top', 'Take the tower']); expect(p.leftOut[0]).toMatch(/Nitro/)
  })
  it('becomes a board where only who moved walks, and the arrows keep their team', () => {
    const b = planBoard(readPlan(raw, lib)!) as { tokens: { id: string; hero: string; side: string }[]; steps: { lines: { token?: string; side?: string; points: number[][] }[] }[] }
    expect(b.tokens).toHaveLength(10); expect(b.tokens.filter(t => t.side === 'order')).toHaveLength(5)
    expect(b.steps[0].lines).toEqual([]); expect(b.steps[1].lines.filter(l => l.token).map(l => l.token)).toEqual(['b1']); expect(b.steps[1].lines.find(l => !l.token)).toMatchObject({ side: 'chaos', points: [[0.9, 0.1], [0.5, 0.5]] })
    expect(b.steps[2].lines[0].points).toEqual([[0.4, 0.2], [0.6, 0.1]])
  })
  it('makes a tactical board on a video, with a name tag for the hero without a picture', () => {
    const p = newProject(), r = addFromCalculator(p, lib, 'plan', { plan: readPlan(raw, lib), teams: null, range: null }, 2)
    const g = boardGroups(p)[0], f = findBoard(p, g)!
    expect(f.board.steps.map(s => s.text)).toEqual(['Start', 'Push top', 'Take the tower']); expect(f.start).toBe(2); expect(r.end).toBeGreaterThan(2)
    const nitro = clips(p).find(c => c.tpl?.v.k === 'token:b4')!
    expect(nitro.type).toBe('text'); expect(nitro.text!.text).toBe('NITRO'); expect(clips(p).find(c => c.tpl?.v.k === 'token:b1')!.asset).toBe('kit:portrait-mars')
    // what was read back from the clips is the same board, so editing it later works
    expect(f.board.tokens.find(t => t.id === 'b4')).toMatchObject({ hero: 'nitro', side: 'order' })
  })
  it('keeps to the limits of a board and says what it left out', () => {
    const many = plan(Array.from({ length: 30 }, (_, i) => ({ name: `s${i}`, pos: at(i / 100), arrows: Array.from({ length: 40 }, () => ({ t: 0, a: [0, 0], b: [1, 1] })) })), { routes: { '0-0': [{ k: 'go', p: [0.5, 0.5] }] } })
    const p = readPlan(many, lib)!
    expect(p.steps).toHaveLength(LIMITS.steps); expect(p.steps.every(s => s.arrows.length <= LIMITS.lines - 10)).toBe(true)
    expect(p.leftOut.join(' | ')).toMatch(/Steps after the 12th: 18.*Arrows over 14 in one step.*planned routes/)
    const q = newProject(); addFromCalculator(q, lib, 'plan', { plan: p, teams: null, range: null }); expect(findBoard(q, boardGroups(q)[0])!.board.steps).toHaveLength(LIMITS.steps)
  })
  it('refuses what is not a strategy, and survives hostile data', () => {
    for (const bad of [null, 1, 'x', [], {}, { teams: [], steps: [] }, { teams: 'a', steps: [{}] }, plan([]), { teams: [{ heroes: [{ hero: '../../x' }, { hero: { a: 1 } }] }], steps: [{ pos: {} }] }]) expect(readPlan(bad, lib)).toBeNull()
    const odd = readPlan({ teams: [{ heroes: [{ hero: 'marte' }, { hero: '__proto__' }, { hero: 'x'.repeat(500) }] }, { heroes: 7 }], steps: [{ name: 5, pos: { '0-0': [1e309, -1e309], constructor: [0.5, 0.5] }, arrows: [{ a: [NaN, 1], b: [0, 0] }, { a: ['0.2', '0.3'], b: [2, -3] }, null] }] }, lib)!
    expect(odd.teams[0][0].hero).toBe('mars'); expect(odd.steps[0].name).toBe(''); expect(odd.steps[0].arrows).toEqual([{ side: 'order', a: [0.2, 0.3], b: [1, 0] }])
    expect(odd.teams[0][1].hero).toBe(''); expect(odd.teams[0]).toHaveLength(3)
    const p = newProject(); expect(() => addFromCalculator(p, lib, 'plan', { plan: odd, teams: null, range: null })).not.toThrow()
  })
})

describe('teams from the calculator', () => {
  const raw = { teams: [BLUE, [...RED.slice(0, 2), null, null, 'not-a-hero']], at: 3 }
  it('reads both teams, without empty places', () => {
    const t = readTeams(raw, lib)!
    expect(t.teams[0].map(h => h.hero)).toEqual(['mars', 'stern', 'caleo', 'nitro', 'kali']); expect(t.teams[1].map(h => h.name)).toEqual(['Artheya', 'Nemesis', 'Not A Hero'])
    expect(readTeams({ teams: [[], [null]] }, lib)).toBeNull(); expect(readTeams('nope', lib)).toBeNull()
  })
  it('makes a versus and a line-up for each team in a video', () => {
    const p = newProject(), r = addFromCalculator(p, lib, 'teams', { plan: null, teams: readTeams(raw, lib), range: null }, 0, 'pt')
    const scenes = [...new Set(clips(p).map(c => c.tpl?.id))]
    expect(scenes).toEqual(['versus', 'lineup']); expect(r.end).toBeCloseTo(3.5 + 7 + 7)
    const words = clips(p).filter(c => c.text).map(c => c.text!.text)
    expect(words).toEqual(expect.arrayContaining(['Time azul', 'Time vermelho', 'Nitro', 'Jogador 1']))
  })
  it('puts both teams on the map in a picture', () => {
    const p = newProject({ kind: 'image', width: 1080, height: 1350 }); addFromCalculator(p, lib, 'teams', { plan: null, teams: readTeams(raw, lib), range: null })
    expect(findBoard(p, boardGroups(p)[0])!.board.tokens).toHaveLength(8)
  })
})

describe('range view from the calculator', () => {
  it('becomes a still board with an arrow to where each hero aims, and says the reach is missing', () => {
    const r = readRange({ on: true, list: [{ hero: 'daniel-slater', at: [0.3, 0.6], aim: [0.6, 0.6] }, { hero: 'nitro', at: [0.5, 0.5], aim: [0.5, 0.5] }, { hero: 'marte', at: 'x', aim: [0, 0] }], sel: 0, sl: 3, hide: [] }, lib)!
    expect(r.heroes.map(h => h.who.hero)).toEqual(['slater', 'nitro']); expect(r.leftOut.join()).toMatch(/How far each attack reaches/)
    const p = newProject({ kind: 'image', width: 1280, height: 720 }); addFromCalculator(p, lib, 'range', { plan: null, teams: null, range: r })
    const b = findBoard(p, boardGroups(p)[0])!.board
    expect(b.tokens).toHaveLength(2); expect(b.steps[0].lines).toHaveLength(1); expect(b.steps[0].lines[0]).toMatchObject({ dash: true })
  })
})

describe('what the calculator left in this browser', () => {
  it('reads all three and never throws on broken storage', () => {
    const store: Record<string, string> = { [PLAN_KEY]: JSON.stringify(plan([{ pos: at() }])), [TEAMS_KEY]: '{not json', [RANGE_KEY]: JSON.stringify({ list: [{ hero: 'kali', at: [0.5, 0.5], aim: [0.6, 0.5] }] }) }
    const f = storedPlans(k => store[k] ?? null, lib)
    expect(f.plan?.steps).toHaveLength(1); expect(f.teams).toBeNull(); expect(f.range?.heroes).toHaveLength(1)
    expect(storedPlans(() => { throw new Error('blocked') }, lib)).toEqual({ plan: null, teams: null, range: null })
    expect(storedPlans(() => 'x'.repeat(4e6), lib)).toEqual({ plan: null, teams: null, range: null })
  })
  it('writes short names in full and long ones as initials', () => {
    expect(tag('nitro')).toBe('NITRO'); expect(tag('apex-9')).toBe('APEX 9'); expect(tag('daniel-slater')).toBe('DS'); expect(tag('lich')).toBe('LICH')
  })
})
