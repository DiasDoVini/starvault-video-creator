// Ready-made videos: whole sequences built from the ordinary scenes, with places for the person's footage. The result is plain, editable clips.
import { addTrack, clipEnd, insertClip, newClip, newProject, newTrack, projectDuration, splitClip, uid } from './ops'
import { applyTemplate, samplesPt, type TemplateLibrary } from './templates'
import { isItem, type Asset, type Clip, type Project, type Transition } from './types'
import { samples, type VideoLang } from './variants'

export interface Field {
  key: string; name: string; namePt: string; def: string; defPt?: string
  /** A subject is a hero or an item, written hero:mars or item:item-berserk. */
  type: 'text' | 'hero' | 'item' | 'subject' | 'choice'
  opt?: boolean; options?: [value: string, en: string, pt: string][]
  /** An example shown in the empty field. */
  hint?: string; hintPt?: string
}
export interface VideoInput { width: number; height: number; lang?: VideoLang; values?: Record<string, unknown>; /** What the channel brand adds to a scene. */ brand?: (scene: string) => Record<string, string>; /** Start with official clips where the kit has them, or leave every place empty. The default depends on the video. */ samples?: boolean; music?: boolean }
/** A moment worth a picture in the preview. */
export interface Beat { t: number; name: string; slot?: boolean }
export interface ReadyVideo { id: string; name: string; namePt: string; about: string; aboutPt: string; /** The scene that stands for it in lists. */ scene: string; samples: boolean; fields: Field[]; build: (m: Maker) => string }

const T = (key: string, name: string, namePt: string, def = '', defPt = '', hint = '', hintPt = ''): Field => ({ key, name, namePt, type: 'text', def, opt: true, ...(defPt && { defPt }), ...(hint && { hint, hintPt }) })
const H = (key: string, name: string, namePt: string, def: string): Field => ({ key, name, namePt, type: 'hero', def })
const I = (n: number, def = ''): Field => ({ key: `item${n}`, name: `Item ${n}`, namePt: `Item ${n}`, type: 'item', def, opt: true })
const CHANNEL = T('channel', 'Your channel', 'Seu canal', '', '', '@yourchannel', '@seucanal')
const KINDS: Field['options'] = [['buff', 'Buff', 'Buff'], ['nerf', 'Nerf', 'Nerf'], ['change', 'Change', 'Ajuste']]

/** Every word these videos write by themselves, in both languages. Registered, so a copy in the other language translates them. */
const WORDS = {
  howTo: ['How to play', 'Como jogar de'], bestBuild: ['Best build for', 'Melhor build de'], guide: ['Hero guide', 'Guia de herói'], skills: ['Know the skills', 'Conheça as habilidades'], inFight: ['In a real fight', 'Em uma luta de verdade'],
  changes: ['What changed', 'O que mudou'], opinion: ['My opinion', 'Minha opinião'], score: ['Final score', 'Placar final'], recap: ['Match recap', 'Resumo da partida'],
  yBest: ['Your footage: best moment', 'Seu vídeo: melhor momento'], yFight: ['Your footage: a fight', 'Seu vídeo: uma luta'], yPatch: ['Your footage: playing', 'Seu vídeo: jogando'], yOpinion: ['Your footage: your opinion', 'Seu vídeo: sua opinião'], yEnd: ['Your footage: the final play', 'Seu vídeo: a jogada final'],
} satisfies Record<string, [string, string]>
const many = (n: number, en: (i: number) => string, pt: (i: number) => string) => Array.from({ length: n }, (_, i) => [en(i + 1), pt(i + 1)] as [string, string])
const SKILL = many(6, i => `Skill ${i}`, i => `Habilidade ${i}`), Y_SKILL = many(6, i => `Your footage: skill ${i}`, i => `Seu vídeo: habilidade ${i}`), Y_PLAY = many(5, i => `Your footage: play ${i}`, i => `Seu vídeo: jogada ${i}`), Y_MOMENT = many(6, i => `Your footage: key moment ${i}`, i => `Seu vídeo: momento ${i}`), MOMENT = many(6, i => `Moment ${i}`, i => `Momento ${i}`), Y_BUILD = many(6, i => `Your footage: the build, part ${i}`, i => `Seu vídeo: a build, parte ${i}`)

/** How long a scene and what comes after it are on screen together. */
const OVER = 0.4
/** The kit has no music files. These parts of the official trailers are only music and effects, start and length in seconds. */
const MUSIC: [asset: string, from: number, long: number][] = [['trailer-2026', 26.4, 27.2], ['trailer-apex9', 14.4, 13.4]]
const VOLUME = 0.35

/** Puts scenes and footage one after the other. */
export class Maker {
  readonly p: Project; readonly beats: Beat[] = []
  private t = 0; private last: Clip | null = null; private used = new Map<string, number>(); private bed: string
  constructor(private lib: TemplateLibrary, readonly v: Record<string, string>, private o: VideoInput, private official: boolean) {
    const base = newProject({ width: o.width, height: o.height }), bed = newTrack('visual', 'Footage')
    this.p = { ...base, tracks: [newTrack('audio', 'A1'), bed] }; this.bed = bed.id
  }
  get pt() { return this.o.lang === 'pt' }
  say = (w: [string, string]) => w[this.pt ? 1 : 0]
  heroName = (id: string) => this.lib.heroes.find(h => h.id === id)?.name ?? id
  subject = (s: string) => (s.startsWith('hero:') ? this.heroName(s.slice(5)) : this.lib.assets.find(a => a.id === s.slice(5))?.name ?? s)
  skills = (hero: string) => this.lib.assets.filter(a => a.cat === 'skill' && a.heroes.includes(hero))
  private put(id: string, at: number, params: Record<string, string>, long?: number): Clip[] {
    const bed = this.p.tracks.find(t => t.id === this.bed)!
    bed.locked = true // scenes stay on layers of their own, above the footage
    // without a channel the end card has no name on it, instead of a sample one that somebody could forget there
    const brand = this.o.brand?.(id) ?? {}, nobody: Record<string, string> = id === 'end' && !brand.channel ? { channel: '' } : {}, ids = new Set(applyTemplate(this.p, this.lib, id, at, { ...(this.pt && samplesPt(id)), ...brand, ...nobody, ...params }, long))
    bed.locked = false
    return this.p.tracks.flatMap(t => t.clips).filter(c => ids.has(c.id))
  }
  /** A scene that fills the frame. It fades into what comes next. */
  scene(id: string, params: Record<string, string>, long: number, name: string, end = false) {
    const from = this.t, made = this.put(id, from, params, long)
    if (!end) for (const c of made) if (c.type !== 'audio' && c.animOut.type === 'none' && clipEnd(c) > from + long - 0.05) c.animOut = { type: 'fade', dur: OVER }
    this.beats.push({ t: from + long * 0.62, name }); this.last = null; this.t += end ? long : long - OVER
  }
  /** A place for footage. With `hero`, it starts with an official clip of that hero, when the kit has one. */
  footage(name: string, long: number, look: { hero?: string; any?: boolean; cut?: Transition['type'] } = {}) {
    const was = this.last, start = was ? clipEnd(was) : this.t, spot = this.official ? this.clip(look, long) : null
    const c = insertClip(this.p, newClip('video', this.p, { name: spot?.a.name ?? name, start, duration: long, group: uid('g'), slot: name, volume: 0.7, ...(spot && { asset: `kit:${spot.a.id}`, in: spot.from, loop: spot.a.duration! < long }) }), this.bed)
    if (was) c.transition = { type: look.cut ?? 'glitch', dur: 0.5 }
    this.beats.push({ t: start + long * 0.5, name, slot: true }); this.last = c; this.t = start + long - OVER
    return c
  }
  /** A scene over the footage that was put last. */
  over(id: string, params: Record<string, string>, from = 0.4, long?: number) { if (this.last) this.put(id, this.last.start + from, params, Math.min(long ?? 99, this.last.duration - from - OVER)) }
  /** The same clip is used again only from another moment of it. */
  private clip({ hero, any }: { hero?: string; any?: boolean }, long: number): { a: Asset; from: number } | null {
    const all = this.lib.assets.filter(a => a.type === 'video' && a.cat === 'gameplay' && (a.duration ?? 0) > 5 && a.id !== 'titan-capture'), own = hero ? all.filter(a => a.heroes.includes(hero)) : [], list = own.length ? own : any ? all.filter(a => !a.heroes.length) : []
    // a clip of another hero would show the wrong thing, so without one the place stays empty
    const a = [...list].sort((x, y) => (this.used.get(x.id) ?? 0) / x.duration! - (this.used.get(y.id) ?? 0) / y.duration!)[0]
    if (!a) return null
    const was = this.used.get(a.id) ?? 0.5, from = was + long <= a.duration! ? was : Math.max(0, a.duration! - long)
    this.used.set(a.id, was + long + 0.5)
    return { a, from: Math.round(from * 100) / 100 }
  }
  finish(name: string): Project {
    const end = this.p.tracks.reduce((m, t) => t.clips.reduce((n, c) => (c.type === 'audio' ? n : Math.max(n, clipEnd(c))), m), 0)
    if (this.o.music !== false) {
      const t = addTrack(this.p, 'audio', 'Music')
      for (let at = 0, i = 0; at < end - 0.1; i++) {
        const [id, from, long] = MUSIC[i % MUSIC.length], a = this.lib.assets.find(x => x.id === id), dur = Math.min(long, end - at)
        if (!a) break
        insertClip(this.p, newClip('audio', this.p, { name: this.pt ? 'Música do trailer oficial' : 'Music from the official trailer', asset: `kit:${id}`, start: at, duration: dur, in: from, volume: VOLUME, fadeIn: at ? 0.3 : 0.1, fadeOut: at + dur > end - 0.1 ? 1.5 : 0.3 }), t.id)
        at += dur
      }
    }
    return { ...this.p, name: name.slice(0, 120), tracks: this.p.tracks.filter(t => t.clips.length) }
  }
}

const closing = (m: Maker, long = 5) => {
  const { channel } = m.v
  m.scene('end', channel ? { channel } : {}, long, m.pt ? 'Tela final' : 'End card', true)
}
const buildOf = (v: Record<string, string>, n: number) => Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`item${i + 1}`, i < n ? v[`item${i + 1}`] ?? '' : '']))

export const VIDEOS: ReadyVideo[] = [
  {
    id: 'hero-guide', name: 'Hero guide', namePt: 'Guia de herói', about: 'Who the hero is, each skill, a build and a fight, in about 30 seconds', aboutPt: 'Quem é o herói, cada habilidade, uma build e uma luta, em cerca de 30 segundos', scene: 'hero-intro', samples: true,
    fields: [
      H('hero', 'Hero', 'Herói', 'mars'), T('skill1', 'What skill 1 does', 'O que a habilidade 1 faz', '', '', 'When you use it', 'Quando você usa'), T('skill2', 'What skill 2 does', 'O que a habilidade 2 faz', '', '', 'When you use it', 'Quando você usa'), T('skill3', 'What skill 3 does', 'O que a habilidade 3 faz', '', '', 'When you use it', 'Quando você usa'),
      T('build', 'Name of the build', 'Nome da build', 'My build', 'Minha build'), I(1, 'item-overcharge'), I(2, 'item-fury-glyph'), I(3, 'item-berserk'), I(4, 'item-vampirism'), CHANNEL,
    ],
    build: m => {
      const { v } = m, name = m.heroName(v.hero), skills = m.skills(v.hero).slice(0, 3), each = skills.length > 2 ? 4.2 : 4.8
      m.footage(m.say(WORDS.yBest), 3.2, { hero: v.hero }); m.over('hook', { line1: m.say(WORDS.howTo), line2: name }, 0.15, 2.8)
      m.scene('hero-intro', { hero: v.hero, label: m.say(WORDS.guide), title: '' }, 4, name)
      skills.forEach((_, i) => { m.footage(m.say(Y_SKILL[i]), each, { hero: v.hero, cut: 'flash' }); m.over('skill', { hero: v.hero, index: String(i + 1), title: '', text: v[`skill${i + 1}`] || m.say(SKILL[i]) }, 0.45) })
      if (Object.values(buildOf(v, 4)).some(Boolean)) m.scene('build', { hero: v.hero, title: v.build || name, ...buildOf(v, 4) }, 4.4, v.build || 'Build')
      m.footage(m.say(WORDS.yFight), skills.length > 2 ? 4.4 : 5.6, { hero: v.hero })
      closing(m)
      return `${m.say(WORDS.guide)}: ${name}`
    },
  },
  {
    id: 'top-plays', name: 'Top 5 plays', namePt: 'Top 5 jogadas', about: 'A countdown with a place for each of your five plays', aboutPt: 'Uma contagem regressiva com um lugar para cada uma das suas cinco jogadas', scene: 'rank', samples: false,
    fields: [
      T('title', 'Title', 'Título', 'Top 5 plays', 'Top 5 jogadas'), ...[5, 4, 3, 2, 1].map(n => T(`play${n}`, `Play ${n}`, `Jogada ${n}`, '', '', n === 5 ? 'Bridge ambush' : '', n === 5 ? 'Emboscada na ponte' : '')),
      { key: 'secs', name: 'Length of each play', namePt: 'Duração de cada jogada', type: 'choice', def: '8', options: [['5', '5 seconds', '5 segundos'], ['8', '8 seconds', '8 segundos'], ['12', '12 seconds', '12 segundos'], ['20', '20 seconds', '20 segundos']] }, CHANNEL,
    ],
    build: m => {
      const { v } = m, title = v.title || m.say(['Top 5 plays', 'Top 5 jogadas'])
      m.scene('logo', { tagline: title }, 2.6, title)
      for (const n of [5, 4, 3, 2, 1]) { m.scene('rank', { number: String(n), title: v[`play${n}`] }, n === 1 ? 2.4 : 1.9, v[`play${n}`] || `${n}`); m.footage(m.say(Y_PLAY[n - 1]), Number(v.secs) || 8, { any: true }) }
      closing(m, 6)
      return title
    },
  },
  {
    id: 'patch-notes', name: 'Patch notes', namePt: 'Notas da atualização', about: 'Up to three changes, before and after, and your opinion. You type the numbers', aboutPt: 'Até três mudanças, antes e depois, e a sua opinião. Você digita os números', scene: 'before-after', samples: true,
    fields: [
      T('title', 'Title', 'Título', 'Patch notes', 'Notas da atualização'), T('versions', 'Versions', 'Versões', 'Old version → New version', 'Versão antiga → Versão nova'),
      ...[['hero:mars', 'buff'], ['item:item-phoenix-stone', 'nerf'], ['', 'change']].flatMap(([def, kind], i): Field[] => [
        { key: `what${i + 1}`, name: `Change ${i + 1}`, namePt: `Mudança ${i + 1}`, type: 'subject', def, opt: true }, { key: `kind${i + 1}`, name: 'Type', namePt: 'Tipo', type: 'choice', def: kind, options: KINDS },
        T(`line${i + 1}`, 'What changed, up to three with ;', 'O que mudou, até três com ;', 'First stat: ? → ?', 'Primeiro atributo: ? → ?', 'Damage: ? → ?', 'Dano: ? → ?'),
      ]), CHANNEL,
    ],
    build: m => {
      const { v } = m, title = v.title || m.say(['Patch notes', 'Notas da atualização'])
      m.footage(m.say(WORDS.yPatch), 3.4, { any: true }); m.over('hook', { line1: title, line2: m.say(WORDS.changes) }, 0.15, 3)
      for (const i of [1, 2, 3]) {
        const [type, id] = [v[`what${i}`].split(':')[0], v[`what${i}`].slice(5)], lines = v[`line${i}`].split(';').map(s => s.trim()).filter(Boolean).slice(0, 3)
        if (!id) continue
        const row = Object.fromEntries([1, 2, 3].flatMap(n => [[`line${n}`, lines[n - 1] ?? ''], [`kind${n}`, lines[n - 1] ? v[`kind${i}`] : 'none']]))
        m.scene('before-after', { show: type, [type]: id, title: '', versions: v.versions || ' ', ...row }, 4.6 + Math.max(0, lines.length - 1) * 0.7, m.subject(v[`what${i}`]))
      }
      m.footage(m.say(WORDS.yOpinion), 6, { any: true }); m.over('hook', { line1: m.say(WORDS.opinion), line2: title }, 0.3, 2.6)
      closing(m)
      return title
    },
  },
  {
    id: 'match-recap', name: 'Match recap', namePt: 'Resumo da partida', about: 'Two teams, the key moments, the score and the winner', aboutPt: 'Dois times, os momentos decisivos, o placar e o vencedor', scene: 'victory', samples: false,
    fields: [
      T('event', 'Tournament or match', 'Torneio ou partida', '', '', 'Grand final', 'Grande final'), T('team1', 'Team 1', 'Time 1', 'Team 1', 'Time 1'), H('hero1', 'Hero of team 1', 'Herói do time 1', 'smith'), T('team2', 'Team 2', 'Time 2', 'Team 2', 'Time 2'), H('hero2', 'Hero of team 2', 'Herói do time 2', 'artheya'),
      { key: 'moments', name: 'Key moments', namePt: 'Momentos decisivos', type: 'choice', def: '3', options: [['2', '2', '2'], ['3', '3', '3'], ['4', '4', '4'], ['6', '6', '6']] }, T('score', 'Score', 'Placar', '', '', '2 x 1', '2 x 1'),
      { key: 'winner', name: 'Winner', namePt: 'Vencedor', type: 'choice', def: '1', options: [['1', 'Team 1', 'Time 1'], ['2', 'Team 2', 'Time 2']] }, H('mvp', 'Best player’s hero', 'Herói do melhor jogador', 'smith'), CHANNEL,
    ],
    build: m => {
      const { v } = m, name = v.event || m.say(WORDS.recap), [a, b] = [v.team1 || m.say(['Team 1', 'Time 1']), v.team2 || m.say(['Team 2', 'Time 2'])]
      m.scene('logo', { tagline: name }, 2.4, name)
      m.scene('versus', { hero: v.hero1, hero2: v.hero2, left: a, right: b }, 3.6, `${a} × ${b}`)
      for (let i = 0; i < (Number(v.moments) || 3); i++) { m.footage(m.say(Y_MOMENT[i]), 6, { any: true, cut: i % 2 ? 'glitch' : 'clash' }); m.over('lower-third', { name: m.say(MOMENT[i]), role: `${a} × ${b}` }, 0.5, 3.2) }
      if (v.score) { m.footage(m.say(WORDS.yEnd), 4.5, { any: true }); m.over('hook', { line1: m.say(WORDS.score), line2: v.score }, 0.5, 3.4) }
      m.scene('victory', { team: v.winner === '2' ? b : a, hero: v.mvp }, 4, v.winner === '2' ? b : a)
      closing(m)
      return `${name}: ${a} × ${b}`
    },
  },
  {
    id: 'build-guide', name: 'Build guide', namePt: 'Guia de build', about: 'The whole build with its price, then each item with the official description', aboutPt: 'A build inteira com o preço, depois cada item com a descrição oficial', scene: 'build', samples: true,
    fields: [H('hero', 'Hero', 'Herói', 'nemesis'), T('title', 'Name of the build', 'Nome da build', 'Full damage build', 'Build de dano total'), I(1, 'item-overcharge'), I(2, 'item-fury-glyph'), I(3, 'item-berserk'), I(4, 'item-vampirism'), I(5), I(6), T('copies', 'Copies of each item, in order', 'Cópias de cada item, na ordem', '', '', '1,3,1,1', '1,3,1,1'), CHANNEL],
    build: m => {
      const { v } = m, name = m.heroName(v.hero), items = [1, 2, 3, 4, 5, 6].map(i => v[`item${i}`]).filter(Boolean)
      m.footage(m.say(WORDS.yBest), 3.2, { hero: v.hero }); m.over('hook', { line1: m.say(WORDS.bestBuild), line2: name }, 0.15, 2.8)
      if (items.length) m.scene('build', { hero: v.hero, title: v.title || name, total: 'yes', copies: v.copies, ...buildOf(v, 6) }, 5, v.title || name)
      // two items share each place, so there are fewer of them to fill
      for (let i = 0; i < items.length; i += 2) {
        const pair = items.slice(i, i + 2)
        m.footage(m.say(Y_BUILD[i / 2]), pair.length * 3.4 + 0.6, { hero: v.hero, cut: 'flash' })
        pair.forEach((item, k) => m.over('item', { item, text: '' }, 0.3 + k * 3.3, 3.2))
      }
      m.footage(m.say(WORDS.yFight), 5, { hero: v.hero })
      closing(m)
      return `${v.title || 'Build'}: ${name}`
    },
  },
]
samples.push(['Team 1 × Team 2', 'Time 1 × Time 2'], ...Object.values(WORDS) as [string, string][], ...SKILL, ...Y_SKILL, ...Y_PLAY, ...Y_MOMENT, ...MOMENT, ...Y_BUILD, ...VIDEOS.flatMap(r => [[r.name, r.namePt] as [string, string], ...r.fields.flatMap(f => (f.type === 'text' && f.def && f.defPt ? [[f.def, f.defPt] as [string, string]] : []))]))

/** The choices of a video, checked. What was not given gets its default, in the language of the video. */
export function readValues(r: ReadyVideo, lib: TemplateLibrary, given: Record<string, unknown> = {}, lang: VideoLang = 'en'): Record<string, string> {
  for (const k of Object.keys(given)) if (!r.fields.some(f => f.key === k)) throw new Error(`${r.id} has no "${k}". It has ${r.fields.map(f => f.key).join(', ')}`)
  const hero = (x: string) => lib.heroes.find(h => [h.id, h.name].some(n => n.toLowerCase() === x))?.id, item = (x: string) => lib.assets.find(a => isItem(a) && [a.id, a.id.replace(/^item-/, ''), a.name, ...(a.was ?? [])].some(n => n.toLowerCase() === x))?.id
  return Object.fromEntries(r.fields.map(f => {
    const raw = given[f.key], def = lang === 'pt' ? f.defPt ?? f.def : f.def, v = raw === undefined || raw === null ? def : String(raw).replace(/\s+/g, ' ').trim().slice(0, 300), low = v.toLowerCase().replace(/^kit:/, '')
    const bad = (what: string) => new Error(`Unknown ${what} "${v}" in ${f.key}`)
    if (!v && f.opt) return [f.key, '']
    if (f.type === 'hero') { const id = hero(low); if (!id) throw bad('hero'); return [f.key, id] }
    if (f.type === 'item') { const id = item(low); if (!id) throw bad('item'); return [f.key, id] }
    if (f.type === 'subject') { const [, kind, rest] = /^(hero|item):(.+)$/.exec(low) ?? ['', '', low], h = kind !== 'item' && hero(rest), i = !h && kind !== 'hero' && item(rest); if (!h && !i) throw bad('hero or item'); return [f.key, h ? `hero:${h}` : `item:${i}`] }
    if (f.type === 'choice') { const o = f.options!.find(o => o[0].toLowerCase() === low); if (!o) throw new Error(`Unknown ${f.key} "${v}". Use one of ${f.options!.map(o => o[0]).join(', ')}`); return [f.key, o[0]] }
    return [f.key, v]
  }))
}
/** Makes a ready-made video as a project of its own. */
export function buildVideo(lib: TemplateLibrary, id: string, o: VideoInput): { project: Project; beats: Beat[] } {
  const r = VIDEOS.find(x => x.id === id)
  if (!r) throw new Error(`Unknown video "${id}". Use one of ${VIDEOS.map(x => x.id).join(', ')}`)
  const m = new Maker(lib, readValues(r, lib, o.values, o.lang), o, o.samples ?? r.samples), name = r.build(m)
  return { project: m.finish(name), beats: m.beats }
}

/** Opens room in a project: what comes after a time moves later, and a clip that is playing then is cut in two. */
function openGap(p: Project, at: number, long: number) {
  for (const t of p.tracks) {
    for (const c of t.clips.filter(c => c.start < at - 0.05 && clipEnd(c) > at + 0.05)) splitClip(p, c.id, at)
    for (const c of t.clips) if (c.start >= at - 0.05) c.start += long
  }
  for (const m of p.marks ?? []) if (m.t >= at) m.t += long
}
/** Puts a ready-made video in a project of the same size. Without a time it goes to the end. Returns the new clips, bottom layer first. */
export function insertVideo(p: Project, video: Project, at?: number): string[] {
  if (p.kind === 'image') throw new Error('A video does not fit in an image project')
  const end = projectDuration(p), start = at === undefined ? end : Math.min(Math.max(0, at), end), ids: string[] = []
  if (start < end - 0.05) openGap(p, start, projectDuration(video))
  for (const t of video.tracks) for (const c of t.clips) ids.push(insertClip(p, { ...structuredClone(c), id: uid('c'), start: c.start + start }).id)
  return ids
}
