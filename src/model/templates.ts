import { defaultFilters, defaultShape, defaultText, insertClip, newClip, uid } from './ops'
import { LOGO_SLOT, isBrandKey, keepBrand, logoSpot, paint } from './brand'
import { CHAOS, DEEP, GOLD, INK, LILAC, ORDER, VIOLET } from './palette'
import { patchScene } from './scene-patch'
import { COUNTDOWN, tournamentScenes } from './scene-tournament'
import { ITEM_KINDS, hadId, isItem, type Asset, type Clip, type Project, type ShapeStyle, type TextStyle } from './types'

export interface Param {
  key: string; name: string; namePt: string; type: 'text' | 'hero' | 'item' | 'skill' | 'choice'; def: string; defPt?: string
  /** For a choice: value, name in English, name in Portuguese. */
  options?: [value: string, en: string, pt: string][]
  /** May be left out: an empty value is accepted and nothing is drawn for it. */
  opt?: boolean
  /** Only matters while another param has one of these values. */
  when?: [key: string, ...values: string[]]
}
interface Ctx {
  w: number; h: number; u: number; tall: boolean; start: number; dur: number; image: boolean; v: Record<string, string>
  hero: (id: string) => Asset | undefined; heroName: (id: string) => string; asset: (id: string) => Asset | undefined; skills: (id: string) => Asset[]; items: Asset[]; portraits: Asset[]
  text: (text: string, x: number, y: number, w: number, size: number, style?: Partial<TextStyle> & { lines?: number }, clip?: Partial<Clip>) => void
  img: (a: Asset | undefined, x: number, y: number, box: number, clip?: Partial<Clip> & { by?: 'h' | 'w' | 'fit' }) => void
  shape: (kind: ShapeStyle['kind'], x: number, y: number, w: number, h: number, fill: string, clip?: Partial<Clip> & { fill2?: string; stroke?: string; sw?: number }) => void
  full: (assetId: string, clip?: Partial<Clip>) => void
  sound: (id: string, at: number, volume?: number) => void
}
/** Fields side by side, the first one wide. With a label, the label takes the wide place. */
export interface FormPart { title?: [en: string, pt: string]; rows: { keys: string[]; label?: [en: string, pt: string] }[] }
export interface Template { id: string; name: string; namePt: string; about: string; aboutPt: string; for: 'any' | 'video' | 'image'; dur: number; params: Param[]; build: (c: Ctx) => void
  /** Has no background: it goes over a game or a stream. */
  overlay?: true
  /** Has many fields, so it is filled in with a form that has these parts. */
  form?: (v: Record<string, string>) => FormPart[]
  /** Seconds it lasts with these choices, for a countdown. */
  length?: (v: Record<string, string>) => number
}

/** Sample words for people using the editor in Portuguese. */
const PT: Record<string, string> = {
  'When the tank': 'Quando o tank', 'reaches you': 'chega em você', 'John Smith': 'João Silva', Shotcaller: 'Capitão', 'Hero guide': 'Guia de herói', 'Blocks every shot from the front': 'Bloqueia todos os tiros que vêm de frente',
  'Bridge ambush': 'Emboscada na ponte', 'Full damage build': 'Build de dano total', 'Team name': 'Nome do time', Victory: 'Vitória', 'Thanks for watching': 'Valeu por assistir', '@yourchannel': '@seucanal',
  'Play free on Meta Quest': 'Jogue grátis no Meta Quest', Unstoppable: 'Imparável', 'Caleo build': 'Build de Caleo', 'Hero tier list': 'Tier list de heróis',
}
const P = (key: string, name: string, namePt: string, def: string, type: Param['type'] = 'text'): Param => ({ key, name, namePt, def, type, defPt: PT[def] })
const at = (s: number, type: Clip['animIn']['type'], dur = 0.45) => ({ start: s, animIn: { type, dur } })
const out = (type: Clip['animOut']['type'], dur = 0.3) => ({ animOut: { type, dur } })

export const TEMPLATES: Template[] = [
  {
    id: 'hook', name: 'Hook caption', namePt: 'Legenda de gancho', about: 'Two-line opener in the style of the official shorts', aboutPt: 'Abertura em duas linhas, no estilo dos shorts oficiais', for: 'any', dur: 3,
    params: [P('line1', 'First line', 'Primeira linha', 'When the tank'), P('line2', 'Second line', 'Segunda linha', 'reaches you')],
    build: c => {
      const y = c.tall ? c.h * 0.2 : c.h * 0.16, s = c.tall ? 118 : 120
      c.text(c.v.line1, c.w / 2, y, c.w * 0.94, s * c.u, { lines: 1, weight: 700, italic: true, bg: '#000000', bgShape: 'slant', bgPad: 26 * c.u }, { ...at(0, 'pop', 0.3), ...out('fade', 0.2) })
      c.text(c.v.line2, c.w / 2, y + s * 1.12 * c.u, c.w * 0.94, s * 0.82 * c.u, { lines: 1, weight: 700, italic: true, color: INK, bg: GOLD, bgShape: 'slant', bgPad: 22 * c.u }, { ...at(0.35, 'pop', 0.3), ...out('fade', 0.2) })
      c.sound('sfx-impact', 0.35, 0.5)
    },
  },
  {
    id: 'lower-third', name: 'Lower third', namePt: 'Tarja de nome', about: 'Name and role, like the tournament broadcast', aboutPt: 'Nome e função, como na transmissão do torneio', for: 'any', dur: 4,
    params: [P('name', 'Name', 'Nome', 'John Smith'), P('role', 'Role', 'Função', 'Shotcaller')],
    build: c => {
      const w = Math.min(680 * c.u, c.w * 0.8), x = c.tall ? c.w / 2 : w / 2 + 90 * c.u, y = c.tall ? c.h * 0.72 : c.h - 170 * c.u
      c.shape('slant', x + 14 * c.u, y - 62 * c.u, w * 0.72, 52 * c.u, '#4a17b0', { fill2: VIOLET, ...at(0.12, 'slide-right'), ...out('slide-left') })
      c.shape('slant', x, y + 14 * c.u, w, 104 * c.u, '#ffffff', { ...at(0, 'slide-right'), ...out('slide-left') })
      c.text(c.v.role, x + 14 * c.u, y - 60 * c.u, w * 0.62, 25 * c.u, { lines: 1, font: 'Orbitron', weight: 600 }, { ...at(0.22, 'slide-right'), ...out('slide-left') })
      c.text(c.v.name, x, y + 20 * c.u, w * 0.86, 88 * c.u, { lines: 1, color: INK, weight: 600 }, { ...at(0.15, 'slide-right'), ...out('slide-left') })
      c.sound('sfx-whoosh', 0, 0.4)
    },
  },
  {
    id: 'hero-intro', name: 'Hero intro', namePt: 'Apresentação de herói', about: 'Render, name and the hero’s skill icons', aboutPt: 'Render, nome e os ícones de habilidade do herói', for: 'any', dur: 5,
    params: [P('hero', 'Hero', 'Herói', 'mars', 'hero'), P('label', 'Label', 'Rótulo', 'Hero guide'), P('title', 'Name', 'Nome', '')],
    build: c => {
      const { w, h, u } = c, tx = c.tall ? w / 2 : w * 0.3, hx = c.tall ? w / 2 : w * 0.72, align = c.tall ? 'center' as const : 'left' as const, tw = c.tall ? w * 0.9 : w * 0.46
      c.full('concept-valley-illustration', { scale: 1.06, filters: { ...defaultFilters(), brightness: 0.32, saturation: 0.8, blur: 14 * u }, ...at(0, 'fade') })
      c.shape('slant', hx, h * (c.tall ? 0.36 : 0.5), c.tall ? w * 0.9 : w * 0.42, c.tall ? h * 0.5 : h * 1.1, DEEP, { fill2: VIOLET, opacity: 0.9, ...at(0.05, 'slide-left', 0.6) })
      c.img(c.hero(c.v.hero), hx, h * (c.tall ? 0.36 : 0.52), c.tall ? h * 0.5 : h * 0.92, { by: 'fit', glow: VIOLET, glowSize: 40 * u, ...at(0.25, 'slide-left', 0.6) })
      c.text(c.v.label, tx, h * (c.tall ? 0.665 : 0.34), tw, 34 * u, { font: 'Orbitron', weight: 600, align, color: LILAC }, at(0.5, 'fade'))
      c.text(c.v.title || c.heroName(c.v.hero), tx, h * (c.tall ? 0.735 : 0.465), tw, (c.tall ? 200 : 210) * u, { lines: 1, align, weight: 700, lineHeight: 0.8 }, at(0.4, 'slide-right'))
      const sk = c.skills(c.v.hero).slice(0, 4), s = 170 * u, gap = s * 1.06, x0 = c.tall ? w / 2 - ((sk.length - 1) * gap) / 2 : tx - tw / 2 + s / 2
      sk.forEach((a, i) => c.img(a, x0 + i * gap, h * (c.tall ? 0.84 : 0.69), s, at(0.8 + i * 0.12, 'pop', 0.35)))
      c.sound('sfx-whoosh-heavy', 0, 0.6); c.sound('sfx-impact', 0.45, 0.6)
    },
  },
  {
    id: 'versus', name: 'Versus', namePt: 'Versus', about: 'Chaos on the left, Order on the right', aboutPt: 'Chaos à esquerda, Order à direita', for: 'any', dur: 3.5,
    params: [P('hero', 'Left hero', 'Herói da esquerda', 'smith', 'hero'), P('hero2', 'Right hero', 'Herói da direita', 'artheya', 'hero'), P('left', 'Left name', 'Nome da esquerda', ''), P('right', 'Right name', 'Nome da direita', '')],
    build: c => {
      const { w, h, u } = c
      const halves = c.tall ? [[w / 2, h * 0.25, w * 1.2, h * 0.5], [w / 2, h * 0.75, w * 1.2, h * 0.5]] : [[w * 0.2, h / 2, w * 0.82, h], [w * 0.8, h / 2, w * 0.82, h]]
      const sides = [[c.v.hero, c.v.left, '#4d0612', CHAOS, 'slide-right'], [c.v.hero2, c.v.right, ORDER, '#071c52', 'slide-left']] as const
      c.shape('rect', w / 2, h / 2, w, h, INK)
      sides.forEach(([, , a, b, dir], i) => { const [x, y, sw, sh] = halves[i]; c.shape(c.tall ? 'rect' : 'slant', x, y, sw, sh, a, { fill2: b, ...at(0, dir, 0.4) }) })
      sides.forEach(([id, name, , , dir], i) => {
        const x = c.tall ? w / 2 : w * (i ? 0.76 : 0.24), y = c.tall ? h * (i ? 0.72 : 0.2) : h * 0.45
        c.img(c.hero(id), x, y, c.tall ? h * 0.36 : h * 0.8, { by: 'fit', flipH: !!i, glow: i ? '#59a5ff' : '#ff6a6a', glowSize: 34 * u, ...at(0.15, dir, 0.45) })
        c.text(name || c.heroName(id), x, c.tall ? h * (i ? 0.94 : 0.395) : h * 0.88, w * (c.tall ? 0.9 : 0.46), 130 * u, { lines: 1, weight: 700, stroke: INK, strokeWidth: 10 * u }, at(0.35, dir, 0.4))
      })
      c.shape('diamond', w / 2, h / 2, 250 * u, 250 * u, '#160b35', { fill2: VIOLET, stroke: '#ffffff', sw: 7 * u, glow: VIOLET, glowSize: 50 * u, ...at(0.45, 'zoom', 0.3) })
      c.text('VS', w / 2, h / 2 + 8 * u, 240 * u, 130 * u, { weight: 700 }, at(0.5, 'zoom', 0.3))
      c.sound('sfx-whoosh-heavy', 0, 0.6); c.sound('sfx-impact', 0.45, 0.9)
    },
  },
  {
    id: 'skill', name: 'Skill callout', namePt: 'Destaque de habilidade', about: 'Icon, skill name and a short explanation', aboutPt: 'Ícone, nome da habilidade e uma explicação curta', for: 'any', dur: 4,
    params: [P('hero', 'Hero', 'Herói', 'jones', 'hero'), P('index', 'Skill number', 'Habilidade', '1', 'skill'), P('title', 'Name', 'Nome', ''), P('text', 'Explanation', 'Explicação', 'Blocks every shot from the front')],
    build: c => {
      const { w, h, u } = c, list = c.skills(c.v.hero), a = list[Math.max(0, (parseInt(c.v.index) || 1) - 1) % Math.max(1, list.length)]
      const pw = Math.min(900 * u, w * 0.92), x = c.tall ? w / 2 : pw / 2 + 80 * u, y = c.tall ? h * 0.7 : h - 210 * u, il = x - pw / 2 + 120 * u, tx = x + 105 * u, tw = pw - 270 * u
      c.shape('notch', x, y, pw, 210 * u, 'rgba(18,9,42,0.92)', { stroke: VIOLET, sw: 4 * u, ...at(0, 'slide-up'), ...out('fade') })
      c.img(a, il, y, 235 * u, { ...at(0.15, 'pop'), ...out('fade') })
      c.text(c.v.title || a?.name.split(': ')[1] || '', tx, y - 42 * u, tw, 80 * u, { lines: 1, align: 'left', weight: 600 }, { ...at(0.2, 'slide-right'), ...out('fade') })
      c.text(c.v.text, tx, y + 42 * u, tw, 36 * u, { font: 'Saira', weight: 500, align: 'left', upper: false, color: LILAC, lineHeight: 1.15 }, { ...at(0.3, 'fade'), ...out('fade') })
      c.sound('sfx-power-up', 0.1, 0.45)
    },
  },
  {
    id: 'item', name: 'Item card', namePt: 'Carta de item', about: 'An upgrade with its official type, price and description', aboutPt: 'Um upgrade com tipo, preço e descrição oficiais', for: 'any', dur: 4,
    params: [P('item', 'Item', 'Item', 'item-phoenix-stone', 'item'), P('text', 'Effect, leave empty for the official description', 'Efeito, vazio usa a descrição oficial', '')],
    build: c => {
      const { w, h, u } = c, a = c.asset(c.v.item), pt = c.v.lang === 'pt', tint = { blue: '#2f8dff', green: '#4be04b', red: '#ff3b4e', yellow: GOLD, purple: '#a05cff' }[a?.tags.find(t => ['blue', 'green', 'red', 'yellow', 'purple'].includes(t)) ?? 'purple']!
      const cw = 570 * u, ch = 800 * u, x = c.tall ? w / 2 : w - cw / 2 - 100 * u, y = c.tall ? h * 0.46 : h / 2, i = a?.item
      c.shape('notch', x, y, cw, ch, 'rgba(12,6,30,0.94)', { stroke: tint, sw: 7 * u, glow: tint, glowSize: 46 * u, ...at(0, 'slide-up'), ...out('slide-down') })
      for (let k = 0; k < 4; k++) c.shape('rect', x + (k - 1.5) * 110 * u, y - ch / 2 + 46 * u, 96 * u, 12 * u, tint, { opacity: k < 3 ? 1 : 0.3, ...at(0.25 + k * 0.07, 'fade', 0.15), ...out('fade', 0.15) })
      c.img(a, x, y - 160 * u, 350 * u, { ...at(0.2, 'pop'), ...out('fade') })
      c.text(a?.name ?? '', x, y + 70 * u, cw * 0.88, 80 * u, { lines: 1, weight: 600, color: '#ffffff' }, { ...at(0.3, 'fade'), ...out('fade') })
      c.text(c.v.text || (pt ? i?.textPt : i?.text) || ' ', x, y + 270 * u, cw * 0.86, 38 * u, { font: 'Saira', weight: 500, upper: false, color: LILAC, lineHeight: 1.15, lines: 6 }, { ...at(0.4, 'fade'), ...out('fade') })
      c.sound('sfx-select', 0.2, 0.5)
      // last, so that scenes made before this line existed keep matching their pieces
      if (i) c.text([pt ? ITEM_KINDS.find(k => k[0] === i.kind)?.[1] ?? i.kind : i.kind, i.price && i.price.toLocaleString(pt ? 'pt-BR' : 'en-US')].filter(Boolean).join(' · '), x, y + 128 * u, cw * 0.86, 30 * u, { lines: 1, font: 'Orbitron', weight: 600, color: tint }, { ...at(0.35, 'fade'), ...out('fade') })
    },
  },
  {
    id: 'rank', name: 'Top plays number', namePt: 'Número do ranking', about: 'Countdown card for a top 5 or top 10', aboutPt: 'Cartela para top 5 ou top 10', for: 'any', dur: 2.5,
    params: [P('number', 'Number', 'Número', '5'), P('title', 'Play', 'Jogada', 'Bridge ambush')],
    build: c => {
      const { w, h, u } = c
      c.shape('rect', w / 2, h / 2, w, h, INK, { fill2: DEEP, ...out('fade', 0.25) })
      c.shape('diamond', w / 2, h * 0.44, 620 * u, 620 * u, '#12082c', { fill2: VIOLET, stroke: '#ffffff', sw: 10 * u, glow: VIOLET, glowSize: 70 * u, ...at(0, 'zoom', 0.35), ...out('zoom', 0.25) })
      c.text(c.v.number, w / 2, h * 0.44 + 24 * u, 600 * u, 430 * u, { lines: 1, weight: 700 }, { ...at(0.12, 'zoom', 0.3), ...out('zoom', 0.25) })
      c.text(c.v.title, w / 2, h * 0.44 + 420 * u, w * 0.9, 110 * u, { lines: 1, weight: 600, bg: '#ffffff', color: INK, bgShape: 'slant', bgPad: 24 * u }, { ...at(0.4, 'slide-up', 0.3), ...out('fade', 0.2) })
      c.sound('sfx-impact', 0.05, 0.9)
    },
  },
  {
    id: 'build', name: 'Item build', namePt: 'Build de itens', about: 'Hero portrait with the upgrades you recommend', aboutPt: 'Retrato do herói com os upgrades que você recomenda', for: 'any', dur: 5,
    params: [
      P('hero', 'Hero', 'Herói', 'nemesis', 'hero'), P('title', 'Title', 'Título', 'Full damage build'),
      ...['item-overcharge', 'item-fury-glyph', 'item-berserk', 'item-vampirism', '', '', '', '', '', ''].map((id, i) => ({ ...P(`item${i + 1}`, `Item ${i + 1}`, `Item ${i + 1}`, id, 'item'), opt: true })),
      P('copies', 'Copies of each item, such as 1,3,1,2', 'Cópias de cada item, como 1,3,1,2', ''),
      { ...P('total', 'Total price', 'Preço total', 'no', 'choice'), options: [['no', 'Hide', 'Esconder'], ['yes', 'Show', 'Mostrar']] },
    ],
    build: c => {
      const { w, h, u, v } = c, times = v.copies.split(',').map(x => Math.min(99, Math.max(1, parseInt(x) || 1)))
      const items = Object.keys(v).filter(k => /^item\d+$/.test(k)).flatMap((k, i) => (v[k] ? [{ a: c.asset(v[k]), n: times[i] ?? 1 }] : [])), n = items.length, total = v.total === 'yes'
      const wide = w > h * 1.3, high = h > w * 1.5, few = n < 5 && (wide || high)
      // up to four items have big cards. More of them, or a frame close to a square, share the room under the title
      const top = h * (wide ? 0.34 : high ? 0.27 : 0.345), low = h * (total ? 0.9 : 0.965), room = Math.min(w * 0.94, 1700 * u)
      const fit = (k: number) => Math.min(room / (k * 1.1 - 0.1), (low - top) / (Math.ceil(n / k) * 1.232 - 0.112), 400 * u)
      const cols = few ? (high ? 2 : 4) : Math.max(1, ...Array.from({ length: n }, (_, i) => i + 1).sort((a, b) => fit(b) - fit(a)).slice(0, 1)), rows = Math.ceil(n / cols)
      const s = few ? (high ? 380 : 340) * u : fit(cols), gap = s * 1.1, y0 = few ? (high ? h * 0.5 : h * 0.66) : (top + low) / 2 - ((rows - 1) * gap * 1.12) / 2
      const [px, py, pic] = few ? [high ? w / 2 : w / 2 - 640 * u, high ? h * 0.15 : h * 0.25, 330 * u] : [wide ? w / 2 - 640 * u : w / 2, h * (wide ? 0.17 : high ? 0.11 : 0.115), wide ? 250 * u : h * (high ? 0.15 : 0.18)]
      c.shape('rect', w / 2, h / 2, w, h, INK, { fill2: DEEP })
      c.img(c.asset(`portrait-${v.hero}`) ?? c.hero(v.hero), px, py, pic, { radius: 30 * u, border: VIOLET, borderWidth: 6 * u, ...at(0.1, 'pop') })
      c.text(v.title, wide ? w / 2 + 190 * u : w / 2, h * (few ? (high ? 0.315 : 0.26) : wide ? 0.18 : high ? 0.225 : 0.275), wide ? 1240 * u : w * 0.92, (few ? (high ? 140 : 170) : wide ? 150 : 120) * u, { lines: few ? 2 : 1, weight: 700, align: wide ? 'left' : 'center', lineHeight: 0.82 }, at(0.2, 'slide-right'))
      const where = (i: number) => { const row = Math.floor(i / cols), inRow = Math.min(cols, n - row * cols); return [w / 2 + ((i % cols) - (inRow - 1) / 2) * gap, y0 + row * gap * 1.12, 0.5 + i * (n > 4 ? 1.1 / n : 0.25)] as const }
      items.forEach(({ a }, i) => {
        const [x, y, s0] = where(i)
        c.shape('notch', x, y, s, s * 1.12, 'rgba(255,255,255,0.06)', { stroke: VIOLET, sw: 4 * u, ...at(s0, 'fade', 0.2) })
        c.img(a, x, y - 22 * u, s * 0.74, at(s0, 'pop', 0.35))
        c.text(a?.name ?? '', x, y + s * 0.45, s * 0.92, Math.min(44 * u, s * 0.14), { lines: 1, weight: 600 }, at(s0 + 0.1, 'fade', 0.2))
        c.sound('sfx-select', s0, 0.4)
      })
      // last, so that scenes made before these existed keep matching their pieces
      items.forEach(({ n: k }, i) => { const [x, y, s0] = where(i); if (k > 1) c.text(`×${k}`, x + s * 0.33, y - s * 0.4, s * 0.36, s * 0.22, { lines: 1, weight: 700, color: INK, bg: GOLD, bgShape: 'slant', bgPad: s * 0.04 }, at(s0 + 0.15, 'pop', 0.25)) })
      const sum = items.reduce((t, { a, n: k }) => t + (a?.item?.price ?? 0) * k, 0), pt = v.lang === 'pt'
      if (total && sum) c.text(`${pt ? 'Preço total' : 'Total price'} ${sum.toLocaleString(pt ? 'pt-BR' : 'en-US')}`, w / 2, h * (few ? (high ? 0.895 : 0.925) : 0.943), w * 0.9, 44 * u, { lines: 1, font: 'Orbitron', weight: 700, color: GOLD }, at(1.7, 'fade'))
    },
  },
  patchScene,
  {
    id: 'victory', name: 'Victory', namePt: 'Vitória', about: 'Winner screen with the MVP hero', aboutPt: 'Tela de vencedor com o herói MVP', for: 'any', dur: 4,
    params: [P('team', 'Winner', 'Vencedor', 'Team name'), P('hero', 'MVP hero', 'Herói MVP', 'neiderhorn', 'hero'), P('word', 'Headline', 'Chamada', 'Victory')],
    build: c => {
      const { w, h, u } = c
      c.shape('rect', w / 2, h / 2, w, h, '#5c0714', { fill2: '#0a2a7a' })
      const hx = c.tall ? w / 2 : w * 0.73, tx = c.tall ? w / 2 : w * 0.3, tw = c.tall ? w * 0.94 : w * 0.54
      c.shape('diamond', hx, h * (c.tall ? 0.46 : 0.5), h * (c.tall ? 0.62 : 0.98), h * (c.tall ? 0.62 : 0.98), 'rgba(255,197,61,0.12)', { stroke: GOLD, sw: 5 * u, ...at(0.05, 'zoom', 0.5) })
      c.img(c.hero(c.v.hero), hx, h * (c.tall ? 0.5 : 0.52), c.tall ? h * 0.48 : h * 0.92, { by: 'fit', glow: GOLD, glowSize: 60 * u, ...at(0.15, 'slide-up', 0.5) })
      c.text(`${c.v.word}!`, tx, h * (c.tall ? 0.2 : 0.4), tw, (c.tall ? 270 : 300) * u, { lines: 1, weight: 700, italic: true, color: '#fff6c9', color2: GOLD, stroke: '#3a1400', strokeWidth: 10 * u, glow: GOLD, glowSize: 40 * u }, at(0.35, 'pop', 0.4))
      c.text(c.v.team, tx, h * (c.tall ? 0.8 : 0.66), tw, 140 * u, { lines: 1, weight: 700, bg: INK, bgShape: 'slant', bgPad: 26 * u }, at(0.6, 'slide-up'))
      c.sound('sfx-riser', 0, 0.25); c.sound('sfx-impact', 0.35, 0.9); c.sound('sfx-power-up', 0.6, 0.5)
    },
  },
  {
    id: 'logo', name: 'Logo opener', namePt: 'Abertura com logo', about: 'STARVAULT logo with impact', aboutPt: 'Logo do STARVAULT com impacto', for: 'any', dur: 2.6,
    params: [P('tagline', 'Line below', 'Linha abaixo', '')],
    build: c => {
      const { w, h, u } = c
      c.shape('rect', w / 2, h / 2, w, h, '#05030c', { fill2: '#1d0b45', ...out('fade', 0.3) })
      c.shape('diamond', w / 2, h / 2, 900 * u, 900 * u, 'rgba(122,43,255,0.14)', { stroke: VIOLET, sw: 3 * u, ...at(0, 'zoom', 0.8), ...out('zoom') })
      c.img(c.asset('logo-starvault-metal'), w / 2, h / 2 - (c.v.tagline ? 30 * u : 0), w * (c.tall ? 0.88 : 0.62), { by: 'w', glow: VIOLET, glowSize: 60 * u, ...at(0.25, 'zoom', 0.45), ...out('blur') })
      if (c.v.tagline) c.text(c.v.tagline, w / 2, h / 2 + 130 * u, w * 0.9, 46 * u, { font: 'Orbitron', weight: 600, color: LILAC, spacing: 4 * u }, { ...at(0.7, 'fade'), ...out('fade') })
      c.sound('sfx-whoosh-heavy', 0, 0.7); c.sound('sfx-impact', 0.4, 1)
    },
  },
  {
    id: 'end', name: 'End card', namePt: 'Tela final', about: 'Closing with a call to action and room for YouTube cards', aboutPt: 'Encerramento com chamada e espaço para os cards do YouTube', for: 'any', dur: 8,
    params: [P('title', 'Headline', 'Chamada', 'Thanks for watching'), P('channel', 'Your channel', 'Seu canal', '@yourchannel'), P('cta', 'Invitation', 'Convite', 'Play free on Meta Quest')],
    build: c => {
      const { w, h, u } = c
      c.full('art-open-beta-empty-arena', { scale: 1.04, filters: { ...defaultFilters(), brightness: 0.38, saturation: 1.1, blur: 6 * u }, ...at(0, 'fade') })
      const mid = c.tall && h < w * 1.5 // a 4:5 post has less height for the same words
      c.img(c.asset('logo-starvault'), w / 2, h * (mid ? 0.085 : c.tall ? 0.125 : 0.11), w * (mid ? 0.5 : c.tall ? 0.7 : 0.3), { by: 'w', ...at(0.1, 'fade') })
      c.text(c.v.title, w / 2, h * (c.tall ? 0.25 : 0.265), w * 0.94, (c.tall ? (mid ? 130 : 150) : w < h * 1.3 ? 104 : 130) * u, { weight: 700, ...(!c.tall && w < h * 1.3 && { lines: 1 }) }, at(0.2, 'slide-up')) // in a square a second line would cover the channel
      if (!c.tall) for (const x of [0.27, 0.73]) c.shape('notch', w * x, h * 0.625, w * 0.34, h * 0.34, 'rgba(11,7,24,0.7)', { stroke: VIOLET, sw: 4 * u, ...at(0.35, 'zoom') })
      c.text(c.v.channel, w / 2, h * (mid ? 0.59 : c.tall ? 0.55 : 0.365), w * 0.9, (c.tall ? 120 : 72) * u, { lines: 1, weight: 600, color: LILAC, upper: false }, at(0.5, 'fade'))
      c.text(c.v.cta, w / 2, h * 0.9, w * 0.9, 74 * u, { lines: 1, weight: 600, bg: VIOLET, bgShape: 'slant', bgPad: 26 * u }, at(0.7, 'slide-up'))
    },
  },
  {
    id: 'thumb-hero', name: 'Hero thumbnail', namePt: 'Thumbnail de herói', about: 'Big headline, hero cutout and arena behind', aboutPt: 'Título grande, recorte do herói e arena ao fundo', for: 'image', dur: 4,
    params: [P('hero', 'Hero', 'Herói', 'caleo', 'hero'), P('line1', 'Headline', 'Título', 'Unstoppable'), P('line2', 'Highlight', 'Destaque', 'Caleo build')],
    build: c => {
      const { w, h, u } = c, tx = c.tall ? w / 2 : w * 0.31, align = c.tall ? 'center' as const : 'left' as const, tw = c.tall ? w * 0.94 : w * 0.53
      c.full('art-open-beta-empty-arena-fire', { scale: 1.04, filters: { ...defaultFilters(), brightness: 0.62, contrast: 1.15, saturation: 1.35, blur: 5 * u } })
      c.shape('slant', c.tall ? w / 2 : w * 0.16, h / 2, c.tall ? w * 1.4 : w * 0.95, h * 1.02, 'rgba(26,8,66,0.94)', { fill2: 'rgba(122,43,255,0.55)' })
      c.img(c.hero(c.v.hero), c.tall ? w / 2 : w * 0.74, h * (c.tall ? 0.36 : 0.52), h * (c.tall ? 0.6 : 1.04), { by: 'fit', glow: '#ffffff', glowSize: 26 * u })
      c.text(c.v.line1, tx, h * (c.tall ? 0.72 : 0.36), tw, 270 * u, { lines: 2, align, weight: 700, italic: true, lineHeight: 0.8, stroke: INK, strokeWidth: 16 * u })
      c.text(c.v.line2, tx, h * (c.tall ? 0.87 : 0.68), tw, 170 * u, { lines: 1, align, weight: 700, italic: true, color: INK, bg: GOLD, bgShape: 'slant', bgPad: 26 * u })
      c.img(c.asset('logo-starvault'), c.tall ? w / 2 : w * 0.17, h * (c.tall ? 0.05 : 0.09), w * (c.tall ? 0.5 : 0.24), { by: 'w' })
    },
  },
  {
    id: 'tier-list', name: 'Tier list', namePt: 'Tier list', about: 'Five rows with every hero, ready to drag around', aboutPt: 'Cinco linhas com todos os heróis, prontas para arrastar', for: 'image', dur: 5,
    params: [P('title', 'Title', 'Título', 'Hero tier list')],
    build: c => {
      const { w, h, u } = c, top = 150 * u, rh = (h - top - 40 * u) / 5, colors = ['#ff3b4e', '#ff8a3d', GOLD, '#4be04b', '#2f8dff'], lab = 190 * u
      c.shape('rect', w / 2, h / 2, w, h, INK, { fill2: DEEP })
      c.text(c.v.title, w / 2, top / 2 + 12 * u, w * 0.9, 120 * u, { weight: 700 })
      const per = Math.max(1, Math.floor((w - lab - 90 * u) / (rh * 0.98))), byRow = Math.ceil(c.portraits.length / 5)
      'SABCD'.split('').forEach((l, i) => {
        const y = top + rh * (i + 0.5)
        c.shape('rect', w / 2 + lab / 2, y, w - lab - 60 * u, rh - 12 * u, 'rgba(255,255,255,0.07)')
        c.shape('notch', lab / 2 + 30 * u, y, lab, rh - 12 * u, colors[i])
        c.text(l, lab / 2 + 30 * u, y + 8 * u, lab, rh * 0.86, { weight: 700, color: INK })
      })
      c.portraits.forEach((a, i) => { const row = Math.floor(i / byRow), col = i % byRow; if (row < 5 && col < per) c.img(a, lab + 50 * u + rh * (0.5 + col * 0.98), top + rh * (row + 0.5), rh - 24 * u, { radius: 10 * u }) })
    },
  },
  ...tournamentScenes,
]

export const EM: Record<string, number> = { Teko: 0.47, Orbitron: 0.86, Saira: 0.58, Impact: 0.55, Arial: 0.66 }
/** Shrinks a size until the longest word fits the box and the text needs no more than the given lines. An estimate, so it works without a canvas. */
export function fitSize(text: string, size: number, w: number, st: Partial<TextStyle>, lines = 0) {
  text = text.replace(COUNTDOWN, '00:00')
  const word = Math.max(...text.split(/\s+/).map(t => t.length)), need = lines ? Math.max(word, text.length / (lines > 1 ? lines * 0.8 : 1)) : word
  const room = w - 2 * (st.strokeWidth ?? 0) - (st.bgShape && st.bgShape !== 'none' ? 2 * (st.bgPad ?? 24) + size * 0.4 : 0)
  return Math.max(size * 0.35, Math.min(size, room / (need * EM[st.font ?? 'Teko'] + 1e-6)))
}
/** The sample words of a template in Portuguese, to pass as params. `lang` makes official descriptions Portuguese too, and stays with the scene. */
export const samplesPt = (id: string) => Object.fromEntries([['lang', 'pt'], ...(TEMPLATES.find(t => t.id === id)?.params.flatMap(q => (q.defPt ? [[q.key, q.defPt]] : [])) ?? [])]) as Record<string, string>
export interface TemplateLibrary { assets: Asset[]; heroes: { id: string; name: string }[] }
function make(p: Project, lib: TemplateLibrary, id: string, start: number, params: Record<string, string>, duration?: number, group = uid('g')): Clip[] {
  const tpl = TEMPLATES.find(t => t.id === id)
  if (!tpl) throw new Error(`Unknown template "${id}". Use one of ${TEMPLATES.map(t => t.id).join(', ')}`)
  const w = p.width, h = p.height, made: Clip[] = [], image = p.kind === 'image'
  const by = new Map(lib.assets.flatMap(a => [a.id, ...(a.was ?? [])].map(k => [k, a] as const)))
  const v = Object.fromEntries(tpl.params.map(q => {
    const given = params[q.key] === undefined || params[q.key] === null ? q.def : String(params[q.key]), same = (x: string) => x.toLowerCase() === given.toLowerCase()
    if (q.opt && !given) return [q.key, '']
    if (q.type === 'hero') { const x = lib.heroes.find(o => same(o.id) || same(o.name)); if (!x && lib.heroes.length) throw new Error(`Unknown hero "${given}". Use one of ${lib.heroes.map(o => o.id).join(', ')}`); return [q.key, x?.id ?? given] }
    if (q.type === 'item') { const key = given.toLowerCase().replace(/^kit:/, ''), x = lib.assets.find(o => isItem(o) && (hadId(o, key) || hadId(o, `item-${key}`) || same(o.name))); if (!x && lib.assets.length) throw new Error(`Unknown item "${given}". Search assets with category item`); return [q.key, x?.id ?? given] }
    if (q.type === 'choice') { const x = q.options!.find(o => same(o[0])); if (!x) throw new Error(`Unknown ${q.key} "${given}". Use one of ${q.options!.map(o => o[0]).join(', ')}`); return [q.key, x[0]] }
    return [q.key, given]
  }))
  if (params.lang === 'pt') v.lang = 'pt'
  Object.assign(v, keepBrand(params, v))
  const dur = duration && duration > 0.5 ? duration : tpl.length?.(v) ?? tpl.dur
  const add = (type: Clip['type'], base: Partial<Clip>, extra: Partial<Clip> = {}) => {
    const off = Math.min(extra.start ?? 0, dur - 0.3)
    made.push(newClip(type, p, { group, tpl: { id, i: made.length, v }, ...base, ...extra, start: start + off, duration: base.duration ?? dur - off }))
  }
  tpl.build({
    w, h, u: Math.min(w, h) / 1080, tall: h > w * 1.1, start, dur, image, v,
    asset: id => by.get(id), hero: id => by.get(`render-${id}`) ?? by.get(`cutout-${id}`) ?? by.get(`portrait-${id}`),
    heroName: id => lib.heroes.find(x => x.id === id)?.name ?? id,
    skills: id => lib.assets.filter(a => a.cat === 'skill' && a.heroes.includes(id)),
    items: lib.assets.filter(a => a.cat === 'item'), portraits: lib.assets.filter(a => a.cat === 'portrait'),
    text: (text, x, y, tw, size, { lines, ...style } = {}, clip) => { if (!text) return; size = fitSize(text, size, tw, style, lines); add('text', { name: text.slice(0, 40), x, y, w: tw, h: size, text: { ...defaultText(), ...style, text, size } }, clip) },
    img: (a, x, y, box, { by: mode = 'fit', ...clip } = {}) => {
      if (!a) return
      const r = (a.w ?? 1) / (a.h ?? 1), iw = mode === 'w' ? box : mode === 'h' ? box * r : r > 1 ? box : box * r
      add('image', { name: a.name, asset: `kit:${a.id}`, x, y, w: iw, h: iw / r, fit: 'contain' }, clip)
    },
    shape: (kind, x, y, sw, sh, fill, { fill2 = '', stroke = '', sw: strokeWidth = 0, ...clip } = {}) => add('shape', { name: kind, x, y, w: sw, h: sh, shape: { ...defaultShape(), kind, fill, fill2, stroke, strokeWidth } }, clip),
    full: (assetId, clip) => { const a = by.get(assetId); if (a) add('image', { name: a.name, asset: `kit:${a.id}` }, clip) },
    sound: (sid, off, volume = 1) => { const a = by.get(sid); if (a && !image) add('audio', { name: a.name, asset: `kit:${a.id}`, duration: a.duration, volume }, { start: off }) },
  })
  paint(made, id, v)
  const spot = v.brandLogo && logoSpot(id, w, h)
  if (spot) { const [x, y, box] = spot, r = Number(v.brandRatio); add('image', { name: 'Channel logo', asset: v.brandLogo, x, y, w: r > 1 ? box : box * r, h: r > 1 ? box / r : box, fit: 'contain', tpl: { id, i: LOGO_SLOT, v } }, at(0.5, 'fade')) }
  return made
}
/** Adds a template to the project as ordinary clips. Returns the ids it created, bottom layer first. */
export const applyTemplate = (p: Project, lib: TemplateLibrary, id: string, start = 0, params: Record<string, string> = {}, duration?: number): string[] => make(p, lib, id, start, params, duration).map(c => insertClip(p, c).id)

/** Changes a choice in a scene that is already on the timeline, such as its hero. Places, timing and hand-written words stay. */
export function updateScene(p: Project, lib: TemplateLibrary, group: string, change: Record<string, string>): string[] {
  const clips = p.tracks.flatMap(t => t.clips).filter(c => c.group === group && c.tpl), was = clips[0]?.tpl
  if (!was) return []
  const from = Math.min(...clips.map(c => c.start)), now = Math.max(...clips.filter(c => c.type !== 'audio').map(c => c.start + c.duration)) - from, v = Object.fromEntries(Object.entries({ ...was.v, ...change }).filter(([k, x]) => x || !isBrandKey(k)))
  const tpl = TEMPLATES.find(t => t.id === was.id), [then, want] = [tpl?.length?.(was.v) ?? NaN, tpl?.length?.(v) ?? NaN], long = Number.isFinite(then) && Number.isFinite(want) && then !== want ? want : now
  const parts = (choices: Record<string, string>) => { const all = make(p, lib, was.id, from, choices, long, group); return [all.filter(c => c.tpl!.i !== LOGO_SLOT), all.find(c => c.tpl!.i === LOGO_SLOT)] as const }
  const [old, oldLogo] = parts(was.v), [next, logo] = parts(v), shown = clips.find(c => c.tpl!.i === LOGO_SLOT)
  if (old.length !== next.length || old.some((o, i) => o.type !== next[i].type)) { // another number of pieces: build it again
    // typed words go to the piece that had the same sample, which may have moved; or to the same piece, if its sample changed
    const says = (l: Clip[], i: number) => l[i]?.text?.text, has = (l: Clip[], s?: string) => l.findIndex(c => c.text && c.text.text === s)
    const words = new Map(clips.filter(c => c.text && c.tpl!.i !== LOGO_SLOT && says(old, c.tpl!.i) !== c.text.text).map(c => { const i = c.tpl!.i, was = says(old, i); return [says(next, i) === was || (has(next, was) < 0 && has(old, says(next, i)) < 0) ? i : has(next, was), c.text!.text] }))
    for (const t of p.tracks) t.clips = t.clips.filter(c => !clips.includes(c))
    return [...next, ...(logo && (shown || !oldLogo) ? [logo] : [])].map((c, i) => { if (c.text && words.has(i)) c.text.text = words.get(i)!; return insertClip(p, c).id })
  }
  for (const c of clips) {
    const mark = c.tpl!.i === LOGO_SLOT, o = mark ? oldLogo : old[c.tpl!.i], n = mark ? logo : next[c.tpl!.i]
    if (!o || !n) continue
    if (n.asset !== o.asset) { const k = Math.min(c.w / o.w, c.h / o.h); c.asset = n.asset; c.name = n.name; c.w = n.w * k; c.h = n.h * k }
    if (c.text && o.text && n.text && c.text.text === o.text.text && n.text.text !== o.text.text) { c.text.text = n.text.text; c.text.size *= n.text.size / o.text.size; c.name = n.name }
    // a colour follows the scene until somebody picks another one
    for (const k of ['glow', 'border'] as const) if (c[k] === o[k]) c[k] = n[k]
    if (c.text && o.text && n.text) for (const k of ['color', 'color2', 'bg', 'stroke', 'glow'] as const) if (c.text[k] === o.text[k]) c.text[k] = n.text[k]
    if (c.shape && o.shape && n.shape) for (const k of ['fill', 'fill2', 'stroke'] as const) if (c.shape[k] === o.shape[k]) c.shape[k] = n.shape[k]
  }
  if (long !== now) for (const c of clips) if (Math.abs(c.start + c.duration - from - now) < 0.05) { // a countdown with another length ends later or earlier
    c.duration = Math.max(0.3, c.duration + long - now)
    const t = p.tracks.find(t => t.clips.includes(c))!
    if (t.clips.some(x => x !== c && x.start < c.start + c.duration - 1e-3 && c.start < x.start + x.duration - 1e-3)) { t.clips = t.clips.filter(x => x !== c); insertClip(p, c) }
  }
  for (const c of clips) c.tpl = { ...c.tpl!, v }
  const gone = logo ? [] : clips.filter(c => c.tpl!.i === LOGO_SLOT).map(c => c.id), ids = clips.map(c => c.id).filter(id => !gone.includes(id))
  if (gone.length) for (const t of p.tracks) t.clips = t.clips.filter(c => !gone.includes(c.id))
  if (logo && !shown && !oldLogo) ids.push(insertClip(p, logo).id)
  return ids
}
