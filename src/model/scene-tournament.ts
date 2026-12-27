// Scenes for tournaments: bracket, score, line-up, schedule, and the overlays that go over a stream.
import { defaultFilters } from './ops'
import { CHAOS, DEEP, GOLD, INK, LILAC, ORDER, VIOLET } from './palette'
import type { FormPart, Param, Template } from './templates'
import type { Clip } from './types'

type C = Parameters<Template['build']>[0]
type Pair = [en: string, pt: string]
type When = [key: string, ...values: string[]]
const QUARTERS: Pair = ['Quarterfinals', 'Quartas de final'], SEMIS: Pair = ['Semifinals', 'Semifinais'], FINAL: Pair = ['Final', 'Final'], CHAMPION: Pair = ['Champion', 'Campeão'], TBD: Pair = ['To be decided', 'A definir'], bestOf = (n: string): Pair => [`Best of ${n}`, `Melhor de ${n}`]
const BEST: NonNullable<Param['options']> = ['1', '3', '5', '7'].map(n => [n, ...bestOf(n)])
/** Words the scenes write by themselves. Copies in the other language look them up. */
export const TOURNAMENT_WORDS: Pair[] = [QUARTERS, SEMIS, FINAL, CHAMPION, TBD, ...BEST.map(([n]) => bestOf(n))]
/** Text that a video shows as the time left until the end of its clip. */
export const COUNTDOWN = '{countdown}'

const T = (key: string, name: string, namePt: string, def = '', defPt = ''): Param => ({ key, name, namePt, type: 'text', def, ...(defPt && { defPt }) })
const pick = (key: string, name: string, namePt: string, def: string, options: NonNullable<Param['options']>): Param => ({ key, name, namePt, type: 'choice', def, options })
const score = (key: string, of: string, ofPt: string, def: string) => T(key, `Score, ${of}`, `Placar, ${ofPt}`, def)
const TEAMS: Pair[] = [['Red Wolves', 'Lobos Vermelhos'], ['Night Owls', 'Corujas da Noite'], ['Iron Titans', 'Titãs de Ferro'], ['Storm Riders', 'Trovões'], ['Blue Comets', 'Cometas Azuis'], ['Wild Foxes', 'Raposas'], ['Void Hunters', 'Caçadores'], ['Sky Pirates', 'Piratas do Céu']]
const EVENT: Pair = ['Community Cup', 'Copa da Comunidade'], event = T('event', 'Tournament', 'Torneio', ...EVENT)
const nums = (n: number) => Array.from({ length: n }, (_, i) => i + 1)
const count = (what: string, whatPt: string, def: string) => pick('count', what, whatPt, def, ['3', '4', '5'].map(n => [n, n, n]))
/** Only matters when at least this many are shown. */
const from = (i: number) => (i > 3 ? { when: ['count', ...nums(5).filter(n => n >= i).map(String)] as unknown as When } : {})

const at = (start: number, type: Clip['animIn']['type'] = 'fade', dur = 0.4) => ({ start, animIn: { type, dur } }), leave = { animOut: { type: 'fade' as const, dur: 0.3 } }
const shapeOf = ({ w, h }: C) => (w > h * 1.3 ? 'wide' : h > w * 1.5 ? 'tall' : 'square')
const say = (c: C) => (p: Pair) => p[c.v.lang === 'pt' ? 1 : 0]
const DIM = '#9a8fc0', mid = (a: number, b: number) => (a + b) / 2
function backdrop(c: C, art: string) {
  c.full(art, { scale: 1.06, filters: { ...defaultFilters(), brightness: 0.45, saturation: 0.8, blur: 9 * c.u }, ...at(0) })
  c.shape('rect', c.w / 2, c.h / 2, c.w, c.h, 'rgba(26,8,66,0.55)', { fill2: 'rgba(11,7,24,0.9)' })
}
const title = (c: C, main: string, small: string, y = 0) => {
  c.text(main || ' ', c.w / 2, y + 84 * c.u, c.w - 470 * c.u, 112 * c.u, { lines: 1, weight: 700 }, at(0.1, 'slide-down'))
  c.text(small || ' ', c.w / 2, y + 152 * c.u, c.w - 470 * c.u, 28 * c.u, { lines: 1, font: 'Orbitron', weight: 600, color: LILAC }, at(0.25))
}

/* ---------- bracket ---------- */
interface Match { a: string; b: string; sa: string; sb: string }
/** Who goes on. Nobody does until both scores are in and one is higher. */
const won = (m: Match) => { const x = parseFloat(m.sa), y = parseFloat(m.sb); return x > y ? m.a : y > x ? m.b : '' }
/** Every match of the bracket, round by round. */
export function matches(v: Record<string, string>): Match[][] {
  const pairs = (names: string[], s: string): Match[] => names.flatMap((a, i) => (i % 2 ? [] : [{ a, b: names[i + 1], sa: v[`${s}${i + 1}`] ?? '', sb: v[`${s}${i + 2}`] ?? '' }])), teams = (n: number) => nums(n).map(i => v[`t${i}`] ?? '')
  const first = v.size === '4' ? [] : [pairs(teams(8), 's')], semis = pairs(first.length ? first[0].map(won) : teams(4), 'f')
  return [...first, semis, pairs(semis.map(won), 'g')]
}
type Spot = [x: number, y: number, w: number, row: number]
/** Where each card goes (centre, width, height of a row), the names of the rounds and the champion. */
function places(c: C, eight: boolean): { spots: Spot[][]; labels: [number, number][]; champ: [x: number, y: number, w: number] } {
  const { w, h, u } = c, kind = shapeOf(c), top = 250 * u, area = h - top - 40 * u
  if (kind === 'tall') {
    const two = [0.265, 0.735].map(x => x * w), cw = w * 0.45
    return {
      spots: eight ? [two.flatMap(x => [0.225, 0.325].map((y): Spot => [x, y * h, cw, 76 * u])), two.map((x): Spot => [x, h * 0.495, cw, 76 * u]), [[w / 2, h * 0.665, w * 0.62, 92 * u]]] : [[0.27, 0.41].map((y): Spot => [w / 2, y * h, w * 0.8, 104 * u]), [[w / 2, h * 0.62, w * 0.8, 104 * u]]],
      labels: (eight ? [0.16, 0.415, 0.585] : [0.185, 0.525]).map(y => [w / 2, y * h]), champ: [w / 2, h * 0.845, w * 0.9],
    }
  }
  const wide = kind === 'wide', xs = (wide ? (eight ? [0.13, 0.375, 0.62] : [0.17, 0.5]) : eight ? [0.175, 0.5, 0.825] : [0.26, 0.74]).map(x => x * w), cw = w * (wide ? (eight ? 0.21 : 0.28) : eight ? 0.3 : 0.45), n = eight ? 4 : 2, row = Math.min((eight ? 64 : 96) * u, (area / n) * 0.36), centre = top + area / 2
  const ys = nums(n).map(i => top + (area * (i - 0.5)) / n), semis = [mid(ys[0], ys[1]), mid(ys[2], ys[3])]
  return { spots: (eight ? [ys, semis, [centre]] : [ys, [centre]]).map((list, r) => list.map((y): Spot => [xs[r], y, cw, row])), labels: xs.map((x, r) => [x, wide || r < n / 2 ? top - 24 * u : centre - row - 34 * u]), champ: wide ? [w * (eight ? 0.872 : 0.84), centre, w * (eight ? 0.22 : 0.28)] : [xs.at(-1)!, top + area * 0.17, cw] }
}
const bracket: Template = {
  id: 'bracket', name: 'Tournament bracket', namePt: 'Chave de torneio', about: '4 or 8 teams. Type the scores and the winners move on', aboutPt: '4 ou 8 times. Digite os placares e os vencedores avançam', for: 'any', dur: 8,
  params: [
    T('title', 'Title', 'Título', ...EVENT), T('note', 'Line below', 'Linha de baixo', 'Playoffs', 'Mata-mata'), pick('size', 'Teams', 'Times', '8', [['8', '8 teams', '8 times'], ['4', '4 teams', '4 times']]),
    ...TEAMS.flatMap(([en, pt], i): Param[] => { const when: When = ['size', '8']; return [{ ...T(`t${i + 1}`, `Team ${i + 1}`, `Time ${i + 1}`, en, pt), ...(i > 3 && { when }) }, { ...score(`s${i + 1}`, `team ${i + 1} in the quarterfinals`, `time ${i + 1} nas quartas`, '20122021'[i]), when }] }),
    ...nums(4).map(i => score(`f${i}`, `semifinal ${Math.ceil(i / 2)}, ${i % 2 ? 'first' : 'second'} team`, `semifinal ${Math.ceil(i / 2)}, ${i % 2 ? 'primeiro' : 'segundo'} time`, '2120'[i - 1])), ...nums(2).map(i => score(`g${i}`, `final, ${i === 1 ? 'first' : 'second'} team`, `final, ${i === 1 ? 'primeiro' : 'segundo'} time`, '31'[i - 1])),
  ],
  form: v => {
    const four = v.size === '4', names: Pair[] = [...(four ? [] : [['Quarterfinal', 'Quartas'] as Pair]), ['Semifinal', 'Semifinal'], FINAL], keys = four ? 'fg' : 'sfg'
    return [{ rows: [{ keys: ['title'] }, { keys: ['note'] }, { keys: ['size'] }] }, ...matches(v).flatMap((round, r) => round.map((m, i): FormPart => ({
      title: round.length > 1 ? [`${names[r][0]} ${i + 1}`, `${names[r][1]} ${i + 1}`] : names[r],
      rows: [m.a, m.b].map((name, k) => { const n = i * 2 + k + 1, s = `${keys[r]}${n}`; return r ? { label: name ? [name, name] : TBD, keys: [s] } : { keys: [`t${n}`, s] } }),
    })))]
  },
  build: c => {
    const { w, u, v } = c, tall = shapeOf(c) === 'tall', word = say(c), rounds = matches(v), eight = rounds.length > 2, names = eight ? [QUARTERS, SEMIS, FINAL] : [SEMIS, FINAL], { spots, labels, champ } = places(c, eight)
    backdrop(c, 'concept-arena'); title(c, v.title, v.note, tall ? 60 * u : 0)
    // a tinted block ties two matches to the one their winners play
    spots.slice(0, -1).forEach((list, r) => list.forEach(([x, y, cw], i) => {
      if (i % 2) return
      const [x2, y2] = list[i + 1], [nx, ny, nw] = spots[r + 1][i / 2], thin = x === x2 ? cw * 0.12 : 0
      const [left, right, bottom] = tall ? [Math.min(x, x2) - thin, Math.max(x, x2) + thin, ny] : [x - cw / 2, nx - nw / 2 + 12 * u, y2]
      c.shape('rect', mid(left, right), mid(y, bottom), right - left, bottom - y, 'rgba(122,43,255,0.38)', at(0.5 + r * 0.5))
    }))
    names.forEach((n, i) => c.text(word(n), ...labels[i], w * 0.3, 26 * u, { lines: 1, font: 'Orbitron', weight: 700, color: LILAC }, at(0.35 + i * 0.5)))
    rounds.forEach((round, r) => round.forEach((m, i) => {
      const [x, y, cw, row] = spots[r][i], t = 0.3 + r * 0.5 + i * 0.08, sw = row * 1.1, best = won(m), size = row * 0.78
      c.shape('notch', x, y, cw, row * 2 + 14 * u, INK, { fill2: DEEP, stroke: VIOLET, sw: 3 * u, ...at(t, 'slide-left', 0.35) })
      for (const [name, dy] of [[m.a, -0.5], [m.b, 0.5]] as const) c.text(name || word(TBD), x - sw / 2 + 6 * u, y + dy * row, cw - sw - 44 * u, size, { lines: 1, weight: 600, align: 'left', color: !name || (best && name !== best) ? DIM : '#ffffff' }, at(t + 0.15))
      c.text(`${m.sa || '–'}\n${m.sb || '–'}`, x + cw / 2 - sw / 2 - 10 * u, y, sw, size, { weight: 700, lineHeight: row / size, color: GOLD }, at(t + 0.15))
    }))
    const big = tall ? 190 * u : Math.min(120 * u, champ[2] * 0.3), end = 0.5 + rounds.length * 0.5
    c.shape('slant', champ[0], champ[1], champ[2], big * 1.25, GOLD, at(end, 'pop'))
    c.text(word(CHAMPION), champ[0], champ[1] - big * 0.9, champ[2], 30 * u, { lines: 1, font: 'Orbitron', weight: 700, color: GOLD }, at(end + 0.1))
    c.text(won(rounds.at(-1)![0]) || word(TBD), champ[0], champ[1] + big * 0.04, champ[2] * 0.84, big * 0.86, { lines: 1, weight: 700, color: INK }, at(end + 0.1, 'pop'))
    c.sound('sfx-whoosh', 0, 0.4); c.sound('sfx-impact', end, 0.6)
  },
}

/* ---------- score ---------- */
const sides: Param[] = [T('a', 'Left team', 'Time da esquerda', ...TEAMS[0]), score('s1', 'left team', 'time da esquerda', '2'), T('b', 'Right team', 'Time da direita', ...TEAMS[4]), score('s2', 'right team', 'time da direita', '1')]
const teamRows: FormPart = { title: ['Teams and score', 'Times e placar'], rows: [{ keys: ['a', 's1'] }, { keys: ['b', 's2'] }, { keys: ['best'] }] }
const scoreboard: Template = {
  id: 'scoreboard', name: 'Match score', namePt: 'Placar da partida', about: 'Two teams, the score and the wins still needed', aboutPt: 'Dois times, o placar e as vitórias que faltam', for: 'any', dur: 6,
  params: [T('stage', 'Stage', 'Fase', 'Grand final', 'Grande final'), event, ...sides, pick('best', 'Series', 'Série', '5', BEST), { key: 'hero', name: 'Left hero', namePt: 'Herói da esquerda', type: 'hero', def: 'caleo' }, { key: 'hero2', name: 'Right hero', namePt: 'Herói da direita', type: 'hero', def: 'nemesis' }],
  form: () => [{ rows: [{ keys: ['stage'] }, { keys: ['event'] }] }, teamRows, { title: ['Heroes', 'Heróis'], rows: [{ keys: ['hero'] }, { keys: ['hero2'] }] }],
  build: c => {
    const { w, h, u, v } = c, tall = shapeOf(c) === 'tall', wide = shapeOf(c) === 'wide', word = say(c), need = Math.ceil(Number(v.best) / 2)
    backdrop(c, 'concept-titan-arena')
    const side = [
      { name: v.a, score: v.s1, hero: v.hero, color: CHAOS, soft: 'rgba(227,38,61,0.5)', k: -1, from: 'slide-right' as const }, { name: v.b, score: v.s2, hero: v.hero2, color: ORDER, soft: 'rgba(31,123,255,0.5)', k: 1, from: 'slide-left' as const },
    ].map((s, i) => tall
      ? { ...s, pane: [w / 2, h * (i ? 0.715 : 0.315), w, h * 0.4], pic: [w * (i ? 0.73 : 0.27), h * (i ? 0.68 : 0.28), w * 0.56], num: [w * (i ? 0.27 : 0.73), h * (i ? 0.665 : 0.265), 430 * u], bar: [w / 2, h * (i ? 0.855 : 0.455), w * 0.92, 150 * u], pip: [w * (i ? 0.27 : 0.73), h * (i ? 0.775 : 0.375)] }
      : { ...s, pane: [w / 2 + (s.k * w) / 4, h / 2, w / 2, h], pic: [w / 2 + s.k * w * 0.345, h * 0.5, wide ? h * 0.72 : w * 0.4], num: [w / 2 + s.k * w * (wide ? 0.125 : 0.14), h * 0.48, (wide ? 360 : 290) * u], bar: [w / 2 + s.k * w * 0.245, h * 0.785, w * 0.455, (wide ? 140 : 120) * u], pip: [w / 2 + s.k * w * 0.245, h * 0.895] })
    for (const s of side) c.shape('rect', s.pane[0], s.pane[1], s.pane[2], s.pane[3], s.soft, { fill2: 'rgba(11,7,24,0.2)', ...at(0, s.from, 0.5) })
    for (const s of side) c.img(c.hero(s.hero), s.pic[0], s.pic[1], s.pic[2], { glow: s.color, glowSize: 34 * u, ...at(0.2, s.from, 0.5) })
    title(c, v.stage, v.event, tall ? 40 * u : 0)
    for (const s of side) {
      c.text(s.score || '0', s.num[0], s.num[1], w * (tall ? 0.4 : 0.22), s.num[2], { lines: 1, weight: 700, stroke: INK, strokeWidth: 10 * u }, at(0.6, 'pop'))
      c.shape('slant', s.bar[0], s.bar[1], s.bar[2], s.bar[3], s.color, at(0.35, s.from))
      c.text(s.name || ' ', s.bar[0], s.bar[1] + 5 * u, s.bar[2] * 0.86, s.bar[3] * 0.88, { lines: 1, weight: 700 }, at(0.5))
      for (const i of nums(need)) c.shape('diamond', s.pip[0] + (i - (need + 1) / 2) * 66 * u, s.pip[1], 48 * u, 48 * u, i <= (parseInt(s.score) || 0) ? GOLD : 'rgba(255,255,255,0.22)', { stroke: INK, sw: 3 * u, ...at(0.8 + i * 0.1, 'pop', 0.3) })
    }
    c.text('VS', w / 2, h * (tall ? 0.52 : 0.48), w * 0.16, (tall ? 110 : 84) * u, { lines: 1, weight: 700, italic: true, color: LILAC }, at(0.7, 'pop'))
    c.text(word(bestOf(v.best)), w / 2, h * (tall ? 0.93 : 0.957), w * 0.5, (tall ? 34 : 26) * u, { lines: 1, font: 'Orbitron', weight: 700, color: LILAC }, at(0.9))
    c.sound('sfx-whoosh-heavy', 0, 0.5); c.sound('sfx-impact', 0.6, 0.6)
  },
}

/* ---------- line-up and schedule ---------- */
const SQUAD = ['mars', 'stern', 'caleo', 'artheya', 'nemesis']
const lineup: Template = {
  id: 'lineup', name: 'Team line-up', namePt: 'Escalação do time', about: 'Player names with the hero each one plays', aboutPt: 'Nomes dos jogadores com o herói de cada um', for: 'any', dur: 7,
  params: [
    T('team', 'Team', 'Time', ...TEAMS[0]), T('note', 'Line below', 'Linha de baixo', 'Starting line-up', 'Escalação titular'), count('Players', 'Jogadores', '5'),
    ...nums(5).flatMap((i): Param[] => [{ ...T(`p${i}`, `Player ${i}`, `Jogador ${i}`, `Player ${i}`, `Jogador ${i}`), ...from(i) }, { key: `h${i}`, name: `Hero of player ${i}`, namePt: `Herói do jogador ${i}`, type: 'hero', def: SQUAD[i - 1], opt: true, ...from(i) }]),
  ],
  form: v => [{ rows: [{ keys: ['team'] }, { keys: ['note'] }, { keys: ['count'] }] }, { title: ['Players', 'Jogadores'], rows: nums(Number(v.count)).map(i => ({ keys: [`p${i}`, `h${i}`] })) }],
  build: c => {
    const { w, h, u, v } = c, n = Number(v.count), tall = shapeOf(c) === 'tall', top = (tall ? 330 : 215) * u, area = h - top - 50 * u
    backdrop(c, 'concept-spawn'); title(c, v.team, v.note, tall ? 70 * u : 0)
    for (const i of nums(n)) {
      const t = 0.3 + i * 0.14, face = c.asset(`portrait-${v[`h${i}`]}`), name = v[`p${i}`] || ' ', hero = c.heroName(v[`h${i}`])
      if (shapeOf(c) === 'wide') {
        const step = Math.min((w * 0.94) / n, w * 0.235), cw = step - 26 * u, x = w / 2 + (i - (n + 1) / 2) * step, y = top + area / 2, pic = Math.min(cw - 30 * u, area * 0.68), ch = Math.min(area, pic + 260 * u), low = y + ch / 2
        c.shape('rect', x, y, cw, ch, DEEP, { fill2: VIOLET, ...at(t, 'slide-up') })
        c.img(face, x, y - ch / 2 + pic / 2 + 15 * u, pic, at(t + 0.1, 'slide-up'))
        c.text(name, x, low - 138 * u, cw * 0.88, 88 * u, { lines: 1, weight: 700 }, at(t + 0.2))
        c.text(hero, x, low - 62 * u, cw * 0.86, 28 * u, { lines: 1, font: 'Orbitron', weight: 600, color: LILAC }, at(t + 0.25))
      } else {
        const step = Math.min(area / n, 330 * u), rh = step - 22 * u, y = top + area / 2 + (i - (n + 1) / 2) * step, cw = w * 0.92, left = w * 0.04, tx = left + rh + 40 * u, tw = cw - rh - 80 * u
        c.shape('rect', w / 2, y, cw, rh, DEEP, { fill2: VIOLET, ...at(t, 'slide-left') })
        c.img(face, left + rh / 2, y, rh - 16 * u, at(t + 0.1, 'slide-left'))
        c.text(name, tx + tw / 2, y - rh * 0.1, tw, Math.min(130 * u, rh * 0.55), { lines: 1, weight: 700, align: 'left' }, at(t + 0.2))
        c.text(hero, tx + tw / 2, y + rh * 0.27, tw, Math.min(34 * u, rh * 0.17), { lines: 1, font: 'Orbitron', weight: 600, color: LILAC, align: 'left' }, at(t + 0.25))
      }
    }
    c.sound('sfx-whoosh', 0, 0.45)
  },
}
const HOURS = ['18:00', '19:00', '20:00', '21:00', '22:00'], GAMES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 4]]
const schedule: Template = {
  id: 'schedule', name: 'Match schedule', namePt: 'Agenda de partidas', about: 'Up to five matches with their times', aboutPt: 'Até cinco partidas com os horários', for: 'any', dur: 7,
  params: [
    T('title', 'Title', 'Título', 'Match schedule', 'Próximas partidas'), T('day', 'Day', 'Dia', 'Saturday', 'Sábado'), count('Matches', 'Partidas', '4'),
    ...GAMES.flatMap(([a, b], k): Param[] => { const i = k + 1; return [T(`time${i}`, `Time of match ${i}`, `Horário da partida ${i}`, HOURS[k]), T(`a${i}`, `Match ${i}, first team`, `Partida ${i}, primeiro time`, ...TEAMS[a]), T(`b${i}`, `Match ${i}, second team`, `Partida ${i}, segundo time`, ...TEAMS[b])].map(q => ({ ...q, ...from(i) })) }),
  ],
  form: v => [{ rows: [{ keys: ['title'] }, { keys: ['day'] }, { keys: ['count'] }] }, ...nums(Number(v.count)).map((i): FormPart => ({ title: [`Match ${i}`, `Partida ${i}`], rows: [{ keys: [`a${i}`, `time${i}`] }, { keys: [`b${i}`] }] }))],
  build: c => {
    const { w, h, u, v } = c, n = Number(v.count), tall = shapeOf(c) === 'tall', top = (tall ? 330 : 215) * u, area = h - top - 50 * u, step = Math.min(area / n, (tall ? 380 : 250) * u), rh = step - 24 * u, cw = Math.min(w * 0.92, 1560 * u), left = (w - cw) / 2, tw = Math.min(cw * 0.24, 250 * u)
    const x = left + tw, room = cw - tw - 30 * u, vs = 110 * u, nw = tall ? room - vs - 40 * u : (room - vs) / 2 - 30 * u, size = Math.min(100 * u, rh * (tall ? 0.42 : 0.66))
    backdrop(c, 'concept-bridge'); title(c, v.title, v.day, tall ? 70 * u : 0)
    for (const i of nums(n)) {
      const y = top + area / 2 + (i - (n + 1) / 2) * step, t = 0.3 + i * 0.16
      c.shape('notch', w / 2, y, cw, rh, INK, { fill2: DEEP, stroke: VIOLET, sw: 3 * u, ...at(t, 'slide-left') })
      c.shape(tall ? 'notch' : 'slant', left + tw / 2 + 8 * u, y, tw, rh - 18 * u, VIOLET, at(t + 0.1, 'slide-left'))
      c.text(v[`time${i}`] || ' ', left + tw / 2 + 8 * u, y + 3 * u, tw * 0.74, 80 * u, { lines: 1, weight: 700 }, at(t + 0.2))
      c.text(v[`a${i}`] || ' ', x + 30 * u + nw / 2, tall ? y - rh * 0.22 : y, nw, size, { lines: 1, weight: 600, align: tall ? 'left' : 'right' }, at(t + 0.2))
      c.text('VS', tall ? left + cw - vs / 2 - 20 * u : x + room / 2 + 15 * u, y, vs * 0.8, 44 * u, { lines: 1, weight: 700, italic: true, color: GOLD }, at(t + 0.25))
      c.text(v[`b${i}`] || ' ', tall ? x + 30 * u + nw / 2 : x + room - nw / 2, tall ? y + rh * 0.22 : y, nw, size, { lines: 1, weight: 600, align: 'left' }, at(t + 0.2))
    }
    c.sound('sfx-whoosh', 0, 0.45)
  },
}

/* ---------- over the stream ---------- */
const casters: Template = {
  id: 'casters', name: 'Casters', namePt: 'Narradores', about: 'Names at the bottom of a stream, without a background', aboutPt: 'Nomes na parte de baixo da transmissão, sem fundo', for: 'any', dur: 8, overlay: true,
  params: [
    pick('count', 'People', 'Pessoas', '2', [['2', '2', '2'], ['1', '1', '1']]), T('n1', 'First name', 'Primeiro nome', 'Caster one', 'Narrador um'), T('r1', 'First handle or role', 'Primeiro canal ou função', '@caster_one'),
    { ...T('n2', 'Second name', 'Segundo nome', 'Caster two', 'Narrador dois'), when: ['count', '2'] }, { ...T('r2', 'Second handle or role', 'Segundo canal ou função', '@caster_two'), when: ['count', '2'] },
  ],
  form: v => [{ rows: [{ keys: ['count'] }] }, ...nums(Number(v.count)).map((i): FormPart => ({ title: [`Person ${i}`, `Pessoa ${i}`], rows: [{ keys: [`n${i}`] }, { keys: [`r${i}`] }] }))],
  build: c => {
    const { w, h, u, v } = c, n = Number(v.count), bw = Math.min(640 * u, w * (n > 1 ? 0.46 : 0.8)), side = Math.max(w * 0.025, w > h ? 80 * u : 0), y = shapeOf(c) === 'tall' ? h * 0.74 : h - 130 * u
    for (const i of nums(n)) {
      const x = i === 1 ? side + bw / 2 : w - side - bw / 2, dir = i === 1 ? 'slide-right' as const : 'slide-left' as const, t = i * 0.12
      c.shape('slant', x, y - 66 * u, bw * 0.74, 54 * u, '#4a17b0', { fill2: VIOLET, ...at(t + 0.1, dir), ...leave })
      c.shape('slant', x, y + 12 * u, bw, 104 * u, '#ffffff', { ...at(t, dir), ...leave })
      c.text(v[`r${i}`] || ' ', x, y - 64 * u, bw * 0.62, 25 * u, { lines: 1, font: 'Orbitron', weight: 600, upper: false }, { ...at(t + 0.25, dir), ...leave })
      c.text(v[`n${i}`] || ' ', x, y + 18 * u, bw * 0.84, 88 * u, { lines: 1, color: INK, weight: 600 }, { ...at(t + 0.15, dir), ...leave })
    }
  },
}
const scoreBar: Template = {
  id: 'score-bar', name: 'Score bar', namePt: 'Barra de placar', about: 'A thin score for the top of a stream, without a background', aboutPt: 'Um placar fino para o topo da transmissão, sem fundo', for: 'any', dur: 8, overlay: true,
  params: [T('stage', 'In the middle', 'No meio', 'Game 4', 'Partida 4'), ...sides, pick('best', 'Series', 'Série', '5', BEST)],
  form: () => [{ rows: [{ keys: ['stage'] }] }, teamRows],
  build: c => {
    const { w, h, u, v } = c, full = Math.min(1500 * u, w * 0.96), y = shapeOf(c) === 'tall' ? h * 0.11 : 70 * u, bh = 88 * u, centre = Math.min(290 * u, full * 0.24), box = 110 * u, bar = (full - centre) / 2 - box + 22 * u, word = say(c)
    for (const [name, points, color, k] of [[v.a, v.s1, CHAOS, -1], [v.b, v.s2, ORDER, 1]] as const) {
      const bx = w / 2 + k * (centre / 2 + box + bar / 2 - 22 * u), sx = w / 2 + k * (centre / 2 + box / 2 - 8 * u)
      c.shape('slant', bx, y, bar, bh, color, { ...at(0.2, k < 0 ? 'slide-left' : 'slide-right'), ...leave })
      c.text(name || ' ', bx + k * 6 * u, y + 4 * u, bar * 0.8, 66 * u, { lines: 1, weight: 700 }, { ...at(0.35), ...leave })
      c.shape('slant', sx, y, box, bh, '#ffffff', { ...at(0.1), ...leave })
      c.text(points || '0', sx, y + 4 * u, box * 0.62, 84 * u, { lines: 1, weight: 700, color: INK }, { ...at(0.4, 'pop'), ...leave })
    }
    c.shape('slant', w / 2, y, centre, bh + 20 * u, INK, { fill2: DEEP, stroke: VIOLET, sw: 3 * u, ...at(0), ...leave })
    c.text(v.stage || ' ', w / 2, y - 14 * u, centre * 0.74, 54 * u, { lines: 1, weight: 700 }, { ...at(0.2), ...leave })
    c.text(word(bestOf(v.best)), w / 2, y + 28 * u, centre * 0.72, 19 * u, { lines: 1, font: 'Orbitron', weight: 600, color: LILAC }, { ...at(0.25), ...leave })
  },
}
const wait = (id: string, name: Pair, words: Pair, line: Pair): Template => ({
  id, name: name[0], namePt: name[1], about: 'A countdown to put over a stream, without a background', aboutPt: 'Uma contagem regressiva para a transmissão, sem fundo', for: 'video', dur: 60, overlay: true, length: v => Number(v.length),
  params: [T('title', 'Title', 'Título', ...words), T('line', 'Line below', 'Linha de baixo', ...line), pick('length', 'Countdown', 'Contagem', '60', [['30', '30 seconds', '30 segundos'], ['60', '1 minute', '1 minuto'], ['120', '2 minutes', '2 minutos'], ['300', '5 minutes', '5 minutos'], ['600', '10 minutes', '10 minutos']])],
  form: () => [{ rows: [{ keys: ['title'] }, { keys: ['line'] }, { keys: ['length'] }] }],
  build: c => {
    const { w, h, u, v } = c, pw = Math.min(1180 * u, w * 0.92), y = h / 2 + 20 * u
    c.shape('notch', w / 2, y, pw, 500 * u, 'rgba(11,7,24,0.9)', { stroke: VIOLET, sw: 5 * u, ...at(0, 'zoom'), ...leave })
    c.img(c.asset('logo-starvault-metal'), w / 2, y - 350 * u, Math.min(760 * u, w * 0.7), { by: 'w', ...at(0.2, 'slide-down'), ...leave })
    c.text(v.title || ' ', w / 2, y - 140 * u, pw * 0.86, 140 * u, { lines: 1, weight: 700 }, { ...at(0.2), ...leave })
    c.text(COUNTDOWN, w / 2, y + 30 * u, pw * 0.86, 170 * u, { lines: 1, font: 'Orbitron', weight: 700, color: LILAC }, { ...at(0), ...leave })
    c.text(v.line || ' ', w / 2, y + 172 * u, pw * 0.86, 46 * u, { lines: 1, weight: 500, spacing: 2 * u }, { ...at(0.4), ...leave })
  },
})

/** Names of teams are bold capitals, wider than the usual estimate. They get a little more room, so they never break into a second line. */
const roomy = (t: Template): Template => ({ ...t, build: c => t.build({ ...c, text: (text, x, y, w, size, st, clip) => c.text(text, x, y, w, st?.lines === 1 && !st.font ? Math.min(size, w / (text.length * 0.54)) : size, st, clip) }) })

export const tournamentScenes: Template[] = [
  bracket, scoreboard, lineup, schedule, casters, scoreBar,
  wait('starting-soon', ['Starting soon', 'Já vai começar'], ['Starting soon', 'Já vai começar'], ['Get ready for the first match', 'Prepare-se para a primeira partida']), wait('be-right-back', ['Be right back', 'Voltamos já'], ['We’ll be right back', 'Voltamos já'], ['The next match is coming up', 'A próxima partida já vem']),
].map(roomy)
