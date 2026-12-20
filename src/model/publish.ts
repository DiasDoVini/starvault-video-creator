// What to write when a video is published: title, description, chapters and hashtags, all taken from the project itself.
import { clipEnd, projectDuration } from './ops'
import { TEMPLATES, type TemplateLibrary } from './templates'
import { FORMATS, ITEM_KINDS, hadId, isItem, type Asset, type Clip, type Post, type Project } from './types'

export type PostLang = 'en' | 'pt'
export interface PostLibrary extends TemplateLibrary { find?: (ref?: string) => Asset | undefined }
/** A written text and the moment it starts, whole seconds. */
export interface Chapter { t: number; text: string }
export interface Draft { lang: PostLang; title: string; description: string; chapters: string; tags: string }
export interface Facts { heroes: { id: string; name: string }[]; skills: Asset[]; items: Asset[]; scenes: Scene[] }
interface Scene { tpl: string; start: number; end: number; words: string[]; v: Record<string, string>; hero?: string }

/**
 * Limits of each network, in one place so they are easy to correct. Only limits that the networks publish themselves are here:
 * a missing number means "not checked", not "no limit". Last review: December 2026.
 * shape: the video it was made for. post: 'full' takes description, chapters and hashtags, 'short' takes one caption.
 */
export const NETWORKS: { id: string; name: string; shape: 'wide' | 'tall' | 'square or tall' | 'any'; post: 'full' | 'short'; title?: number; text?: number; hashtags?: number; seconds?: number; bytes?: number; why?: [string, string] }[] = [
  { id: 'youtube', name: 'YouTube', shape: 'wide', post: 'full', title: 100, text: 5000, hashtags: 60, seconds: 900, why: ['longer videos need an account verified by phone', 'vídeos maiores precisam de uma conta verificada por telefone'] },
  { id: 'shorts', name: 'YouTube Shorts', shape: 'square or tall', post: 'full', title: 100, text: 5000, hashtags: 60, seconds: 180 },
  { id: 'tiktok', name: 'TikTok', shape: 'tall', post: 'short' },
  { id: 'reels', name: 'Instagram Reels', shape: 'tall', post: 'short', text: 2200, hashtags: 5 },
  { id: 'x', name: 'X', shape: 'any', post: 'short', text: 280, seconds: 140, bytes: 512e6, why: ['on a free account', 'em uma conta gratuita'] },
  { id: 'discord', name: 'Discord', shape: 'any', post: 'short', text: 2000, bytes: 20e6, why: ['on a free account', 'em uma conta gratuita'] },
]
/** Parts of a vertical video that the apps cover, as shares of the height. The same as the guides over the canvas. */
export const COVERED = { top: 0.07, bottom: 0.18 }
export const CHAPTERS = { least: 3, seconds: 10 }

const plain = (s: string) => s.replace(/\s+/g, ' ').trim()
const cut = (s: string, n: number) => { const c = [...s]; return c.length <= n ? s : `${c.slice(0, n - 1).join('').replace(/\s+\S*$/, '')}…` }
export const count = (s: string) => [...s].length
const say = (lang: PostLang) => (en: string, pt: string) => (lang === 'pt' ? pt : en)
const list = (a: string[], lang: PostLang) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} ${lang === 'pt' ? 'e' : 'and'} ${a.at(-1)}`)
export const stamp = (s: number) => { const n = Math.floor(s), p = (v: number) => String(v).padStart(2, '0'); return `${n >= 3600 ? `${Math.floor(n / 3600)}:` : ''}${p(Math.floor(n / 60) % 60)}:${p(n % 60)}` }

/** Sample words of a scene, in both languages. They are not what the video is about. */
const samples = (ids: string[], keys?: string[]) => new Set(TEMPLATES.filter(t => ids.includes(t.id)).flatMap(t => t.params.filter(q => q.type === 'text' && (!keys || keys.includes(q.key))).flatMap(q => [q.def, q.defPt ?? ''])).filter(Boolean))
const FORGOTTEN = samples(['lower-third', 'victory', 'end'], ['name', 'team', 'channel']), HOOK = samples(['hook'])
const DEFAULT_NAMES = new Set([...FORMATS.flatMap(f => [f.name, f.namePt]), 'Untitled'].map(s => s.toLowerCase()))

const seen = (p: Project) => p.tracks.filter(t => t.kind === 'visual' && !t.hidden)
const texts = (p: Project) => seen(p).filter(t => t.name !== 'CC').flatMap(t => t.clips).filter(c => c.type === 'text' && plain(c.text?.text ?? ''))

/** What is really on screen. Heroes come first when they stay longer. */
export function readFacts(p: Project, lib: PostLibrary): Facts {
  const ids = new Map(lib.assets.map(a => [`kit:${a.id}`, a])), find = lib.find ?? ((r?: string) => (r ? ids.get(r) ?? lib.assets.find(a => hadId(a, r.slice(4))) : undefined))
  const clips = seen(p).flatMap(t => t.clips).sort((a, b) => a.start - b.start), time = new Map<string, number>(), assets = new Set<Asset>(), groups = new Map<string, Clip[]>()
  // the art behind a scene shows heroes too, but the scene is not about them
  const who = (c: Clip) => { const a = find(c.asset); return a && !(c.tpl && ['keyart', 'concept', 'screenshot'].includes(a.cat)) ? a.heroes : [] }
  for (const c of clips) {
    if (c.group && c.tpl) groups.set(c.group, [...(groups.get(c.group) ?? []), c])
    const a = find(c.asset)
    if (!a || c.tpl?.id === 'tier-list') continue // a tier list shows everyone and is about no one
    assets.add(a)
    for (const h of who(c)) time.set(h, (time.get(h) ?? 0) + c.duration)
  }
  const name = (id: string) => lib.heroes.find(h => h.id === id)?.name ?? id, all = [...assets]
  return {
    heroes: [...time].sort((a, b) => b[1] - a[1]).map(([id]) => ({ id, name: name(id) })), skills: all.filter(a => a.cat === 'skill'), items: all.filter(isItem),
    scenes: [...groups.values()].map(g => ({
      tpl: g[0].tpl!.id, v: g[0].tpl!.v, start: Math.min(...g.map(c => c.start)), end: Math.max(...g.map(clipEnd)), hero: g.flatMap(who)[0],
      words: g.filter(c => c.type === 'text').sort((a, b) => a.tpl!.i - b.tpl!.i).map(c => plain(c.text!.text)).filter(Boolean),
    })).sort((a, b) => a.start - b.start),
  }
}

/** The name of a scene, from the words a person sees in it. A high rank wins when two scenes are too close for two chapters. */
function sceneLabel(s: Scene, lang: PostLang): [string, number] {
  const t = say(lang), w = s.words, join = (sep: string) => w.slice(0, 2).join(sep)
  switch (s.tpl) {
    case 'hook': return [join(' '), 1]
    case 'lower-third': return ['', 0]
    case 'logo': return ['', 0]
    case 'hero-intro': return [w.length > 1 ? `${w[1]}: ${w[0]}` : join(''), 3]
    case 'versus': return [w.filter(x => x !== 'VS').slice(0, 2).join(' vs '), 3]
    case 'rank': return [w.length > 1 ? `#${w[0].replace(/^#/, '')} ${w[1]}` : join(''), 3]
    case 'victory': return [FORGOTTEN.has(w[1]) ? w[0] ?? '' : join(' '), 3]
    case 'end': return [t('Ending', 'Final'), 2]
    case 'skill': case 'item': return [w[0] ?? '', 2]
    default: return [w[0] ?? '', 3]
  }
}

/** Moments with a name: scenes, then titles written on screen, then clips from the kit. Too close together, the more important one stays. */
export function draftChapters(p: Project, lib: PostLibrary, lang: PostLang, facts = readFacts(p, lib)): Chapter[] {
  const end = projectDuration(p), gap = CHAPTERS.seconds
  if (end < gap * CHAPTERS.least) return []
  const found: { t: number; text: string; rank: number }[] = facts.scenes.map(s => { const [text, rank] = sceneLabel(s, lang); return { t: s.start, text, rank } })
  for (const c of texts(p)) if (!c.tpl) found.push({ t: c.start, text: plain(c.text!.text), rank: 1 })
  for (const c of seen(p).flatMap(t => t.clips)) { const a = c.type === 'video' && c.asset?.startsWith('kit:') ? lib.assets.find(a => hadId(a, c.asset!.slice(4))) : undefined; if (a) found.push({ t: c.start, text: lang === 'pt' ? a.namePt || a.name : a.name, rank: 0.5 }) }
  const order = found.filter(f => f.text).map(f => ({ ...f, t: Math.floor(f.t + 1e-3), text: cut(f.text, 60) })).sort((a, b) => b.rank - a.rank || a.t - b.t)
  const first = order.find(f => f.t < gap), kept: Chapter[] = [{ t: 0, text: first?.text ?? say(lang)('Intro', 'Início') }]
  for (const f of order) if (f !== first && f.t <= end - gap && kept.every(k => Math.abs(k.t - f.t) >= gap)) kept.push({ t: f.t, text: f.text })
  const out = kept.sort((a, b) => a.t - b.t).filter((c, i, a) => c.text !== a[i - 1]?.text)
  return out.length >= CHAPTERS.least ? out : []
}
export const writeChapters = (c: Chapter[]) => c.map(x => `${stamp(x.t)} ${x.text}`).join('\n')
export const readChapters = (s: string): Chapter[] => s.split('\n').flatMap(l => { const m = /^\W*(?:(\d+):)?(\d{1,2}):(\d{2})\b\W*(.*)$/.exec(l); return m ? [{ t: +(m[1] ?? 0) * 3600 + +m[2] * 60 + +m[3], text: m[4].trim() }] : [] })
/** Why YouTube would not show these chapters. Empty when they work. */
export function chapterProblems(text: string, end: number, lang: PostLang): string[] {
  const t = say(lang), c = readChapters(text), { least, seconds } = CHAPTERS, out: string[] = []
  if (!text.trim()) return out
  if (c.length < least) out.push(t(`YouTube needs at least ${least} chapters, and there ${c.length === 1 ? 'is 1' : `are ${c.length}`}.`, `O YouTube pede pelo menos ${least} capítulos, e aqui ${c.length === 1 ? 'há 1' : `há ${c.length}`}.`))
  if (c.length && c[0].t) out.push(t('The first chapter must start at 00:00.', 'O primeiro capítulo precisa começar em 00:00.'))
  for (const [i, x] of c.entries()) {
    const next = c[i + 1]?.t ?? end
    if (x.t >= end) out.push(t(`${stamp(x.t)} is after the end of the video.`, `${stamp(x.t)} fica depois do fim do vídeo.`))
    else if (next < x.t) out.push(t(`${stamp(next)} comes after ${stamp(x.t)}. Put the chapters in order.`, `${stamp(next)} vem depois de ${stamp(x.t)}. Coloque os capítulos em ordem.`))
    else if (next - x.t < seconds) out.push(t(`The chapter at ${stamp(x.t)} is shorter than ${seconds} seconds.`, `O capítulo em ${stamp(x.t)} tem menos de ${seconds} segundos.`))
  }
  return out
}

/** Titles from the scenes, the best guess first. */
export function draftTitles(p: Project, lib: PostLibrary, lang: PostLang, facts = readFacts(p, lib)): string[] {
  const t = say(lang), { scenes, heroes, items, skills } = facts, of = (id: string) => scenes.filter(s => s.tpl === id), out: string[] = [], hero = (id?: string) => lib.heroes.find(h => h.id === id)?.name
  const ranks = of('rank').map(s => parseInt(s.words[0]?.replace(/\D/g, ''))).filter(n => n > 0), top = Math.max(0, ...ranks), hook = of('hook').map(s => s.words.slice(0, 2)).find(w => w.length && !w.every(x => HOOK.has(x)))?.join(' ')
  const tall = p.height > p.width, own = plain(p.name), names = heroes.slice(0, 2).map(h => h.name)
  if (tall && hook) out.push(hook)
  for (const s of of('build')) if (s.words[0]) { const h = hero(s.hero); out.push(!h || s.words[0].toLowerCase().includes(h.toLowerCase()) ? s.words[0] : `${h}: ${s.words[0]}`) }
  if (top >= 3) out.push(t(`Top ${top} STARVAULT plays`, `Top ${top} jogadas de STARVAULT`))
  for (const id of ['versus', 'tier-list', 'hero-intro', 'thumb-hero']) for (const s of of(id)) out.push(id === 'thumb-hero' ? s.words.slice(0, 2).join(': ') : sceneLabel(s, lang)[0])
  for (const s of of('victory')) if (s.words[1] && !FORGOTTEN.has(s.words[1])) out.push(t(`${s.words[1]} wins`, `${s.words[1]} vence`))
  if (!tall && hook) out.push(hook)
  if (own && !DEFAULT_NAMES.has(own.toLowerCase())) out.push(own)
  if (items.length && !of('build').length) out.push(items.length > 1 ? t(`${items.length} STARVAULT upgrades explained`, `${items.length} upgrades de STARVAULT explicados`) : t(`${items[0].name}: what this upgrade does`, `${items[0].name}: o que esse upgrade faz`))
  if (of('skill').length && skills[0]) out.push(skills[0].name)
  if (names.length) out.push(t(`${list(names, lang)} gameplay`, `Gameplay de ${list(names, lang)}`))
  if (!out.length) out.push('STARVAULT gameplay')
  return [...new Set(out.map(plain).filter(Boolean))].slice(0, 5).map(s => (/starvault/i.test(s) ? cut(s, 100) : `${cut(s, 88)} | STARVAULT`))
}

function draftDescription(p: Project, lang: PostLang, { heroes, skills, items }: Facts) {
  const t = say(lang), brief = p.height > p.width, parts: string[] = [heroes.length ? t(`${list(heroes.map(h => h.name), lang)} in STARVAULT.`, `${list(heroes.map(h => h.name), lang)} em STARVAULT.`) : t('A STARVAULT video.', 'Um vídeo de STARVAULT.')]
  const by = new Map<string, string[]>()
  for (const s of skills) { const [who, what] = s.name.split(': '); by.set(who, [...(by.get(who) ?? []), what ?? who]) }
  if (by.size) parts.push(`${t('Skills', 'Habilidades')}: ${[...by].map(([who, what]) => `${what.join(', ')} (${who})`).join('; ')}.`)
  if (items.length && brief) parts.push(`Upgrades: ${list(items.map(i => i.name), lang)}.`)
  else if (items.length) parts.push(['Upgrades:', ...items.slice(0, 12).map(({ name, item: i }) => {
    if (!i) return `- ${name}`
    const kind = lang === 'pt' ? ITEM_KINDS.find(k => k[0] === i.kind)?.[1] ?? i.kind : i.kind, facts = [kind, i.price ? i.price.toLocaleString(lang === 'pt' ? 'pt-BR' : 'en-US') : ''].filter(Boolean).join(', ')
    return plain(`- ${name}${facts && ` (${facts})`}: ${lang === 'pt' ? i.textPt || i.text : i.text}`)
  })].join('\n'))
  return parts.join('\n\n')
}
const tag = (name: string) => `#${name.replace(/^(Lt|Col)\.\s*(\w\.\s*)*/, '').replace(/[^\p{L}\p{N}]/gu, '')}`
function draftTags(p: Project, lang: PostLang, { heroes, scenes }: Facts) {
  const has = (...ids: string[]) => scenes.some(s => ids.includes(s.tpl))
  return [...new Set(['#STARVAULT', ...heroes.slice(0, 4).map(h => tag(h.name)), ...(has('build') ? ['#build'] : []), ...(has('tier-list') ? ['#tierlist'] : []), ...(has('hero-intro', 'skill', 'item') ? [lang === 'pt' ? '#guia' : '#guide'] : []), ...(p.kind === 'video' ? ['#gameplay'] : []), '#VR', '#MetaQuest'])].join(' ')
}

/** The draft, with whatever the person wrote in its place. */
export function draftPost(p: Project, lib: PostLibrary, lang: PostLang = 'en'): Draft & { titles: string[]; facts: Facts; auto: Omit<Draft, 'lang'> } {
  const l = p.post?.lang ?? lang, facts = readFacts(p, lib), titles = draftTitles(p, lib, l, facts), own = p.post ?? {}
  const auto = { title: titles[0], description: draftDescription(p, l, facts), chapters: p.kind === 'video' ? writeChapters(draftChapters(p, lib, l, facts)) : '', tags: draftTags(p, l, facts) }
  return { lang: l, titles, facts, auto, title: own.title ?? auto.title, description: own.description ?? auto.description, chapters: own.chapters ?? auto.chapters, tags: own.tags ?? auto.tags }
}
export type PostField = Exclude<keyof Post, 'lang'>
/** undefined goes back to the draft. */
export function setPost(p: Project, key: keyof Post, value: string | undefined) {
  const post: Record<string, string> = { ...p.post }
  if (value === undefined) delete post[key]; else post[key] = value
  if (Object.keys(post).length) p.post = post as Post; else delete p.post
}

/** What to paste in a network: YouTube takes the long text, the others take one caption. */
/** `most`: for the networks that refuse a post with too many hashtags, only the first ones go. */
export const postFor = (d: Draft, kind: 'full' | 'short', most = Infinity) => (kind === 'full' ? [d.description, d.chapters, d.tags] : [d.title, d.tags.split(/\s+/).slice(0, most).join(' ')]).map(s => s.trim()).filter(Boolean).join('\n\n')

const EM: Record<string, number> = { Teko: 0.42, Orbitron: 0.82, Saira: 0.54, Impact: 0.52, Arial: 0.6 }
/** Where the words of a text clip are, in canvas pixels. An estimate that works without a canvas, and leaves rotation out. */
export function textBox(c: Clip) {
  const t = c.text!, wide = (s: string) => s.length * (t.size * (EM[t.font] ?? 0.55) + t.spacing), rows: number[] = []
  for (const row of t.text.split('\n')) { let line = ''; for (const w of row.split(/\s+/)) { const next = line ? `${line} ${w}` : w; if (line && wide(next) > c.w) { rows.push(wide(line)); line = w } else line = next } rows.push(wide(line)) }
  const pad = t.bgShape === 'none' ? 0 : t.bgPad, w = (Math.min(c.w, Math.max(...rows)) / 2 + pad) * c.scale, h = ((rows.length * t.size * t.lineHeight) / 2 + pad) * c.scale, mid = c.x + (t.align === 'left' ? -1 : t.align === 'right' ? 1 : 0) * ((c.w * c.scale) / 2 - w)
  return { left: mid - w, right: mid + w, top: c.y - h, bottom: c.y + h }
}

export interface NetworkCheck { id: string; name: string; ok: boolean; notes: string[]; text: string; title?: string }
/** What to fix before publishing, and how the video and its words fit each network. Pass the size of the file when it is known. */
export function checkPost(p: Project, lib: PostLibrary, d: Draft & { facts: Facts }, lang: PostLang = 'en', bytes = 0): { notes: string[]; networks: NetworkCheck[] } {
  const t = say(lang), end = projectDuration(p), ratio = p.width / p.height, notes: string[] = [], all = texts(p), quote = (c: Clip[]) => [...new Set(c.map(x => `“${cut(plain(x.text!.text), 30)}”`))].slice(0, 3).join(', ')
  const left = all.filter(c => FORGOTTEN.has(plain(c.text!.text)))
  if (left.length) notes.push(t(`Sample text is still in the video: ${quote(left)}.`, `Ainda há texto de exemplo no vídeo: ${quote(left)}.`))
  const old = d.facts.items.filter(a => a.cat === 'olditem')
  if (old.length) notes.push(t(`No longer in the game: ${old.map(a => a.name).join(', ')}.`, `Não existe mais no jogo: ${old.map(a => a.name).join(', ')}.`))
  if (ratio < 0.7) {
    const under = all.filter(c => { const b = textBox(c); return c.duration >= 0.5 && (b.top < p.height * COVERED.top - 4 || b.bottom > p.height * (1 - COVERED.bottom) + 4) })
    if (under.length) notes.push(t(`The buttons of the app may cover ${quote(under)}. Turn on Guides under the canvas to see the area.`, `Os botões do app podem cobrir ${quote(under)}. Ligue as Guias embaixo da tela para ver a área.`))
  }
  if (p.kind === 'video') {
    const find = lib.find ?? ((r?: string) => lib.assets.find(a => `kit:${a.id}` === r))
    if (end && !p.tracks.some(k => !k.muted && k.clips.some(c => c.volume > 0 && (c.type === 'audio' || (c.type === 'video' && find(c.asset)?.audio))))) notes.push(t('This video has no sound.', 'Este vídeo está sem som.'))
    if (Math.min(p.width, p.height) < 720) notes.push(t(`The project is ${p.width} × ${p.height}. Below 720p it looks soft on most screens.`, `O projeto tem ${p.width} × ${p.height}. Abaixo de 720p a imagem fica sem nitidez na maioria das telas.`))
  }
  if (p.kind !== 'video') return { notes, networks: [] }
  const size = `${p.width} × ${p.height}`, long = (s: number) => (s < 60 || s % 60 ? `${Math.round(s)} s` : `${s / 60} min`)
  return {
    notes, networks: NETWORKS.map(n => {
      const text = postFor(d, n.post, n.post === 'short' ? n.hashtags : undefined), bad: string[] = [], why = n.why ? ` (${t(...n.why)})` : '', tags = text.match(/#[\p{L}\p{N}_]+/gu)?.length ?? 0
      if (n.shape === 'wide' && ratio <= 1 && end <= 180) bad.push(t('This shape and length are published as a Short.', 'Com esse formato e duração, ele é publicado como Short.'))
      else if (n.shape === 'wide' && ratio < 1.7) bad.push(t(`Made for 16:9, and this video is ${size}.`, `Feito para 16:9, e este vídeo tem ${size}.`))
      if (n.shape === 'tall' && ratio > 0.6) bad.push(t(`Made for vertical 9:16, and this video is ${size}.`, `Feito para vertical 9:16, e este vídeo tem ${size}.`))
      if (n.shape === 'square or tall' && ratio > 1.01) bad.push(t(`Needs a square or vertical video, and this one is ${size}.`, `Precisa de vídeo quadrado ou vertical, e este tem ${size}.`))
      if (n.seconds && end > n.seconds) bad.push(t(`The video has ${stamp(end)}, over ${long(n.seconds)}${why}.`, `O vídeo tem ${stamp(end)}, acima de ${long(n.seconds)}${why}.`))
      if (n.bytes && bytes > n.bytes) bad.push(t(`The file has ${(bytes / 1e6).toFixed(0)} MB, over ${n.bytes / 1e6} MB${why}.`, `O arquivo tem ${(bytes / 1e6).toFixed(0)} MB, acima de ${n.bytes / 1e6} MB${why}.`))
      if (n.title && count(d.title) > n.title) bad.push(t(`The title has ${count(d.title)} characters, over ${n.title}.`, `O título tem ${count(d.title)} caracteres, acima de ${n.title}.`))
      if (n.text && count(text) > n.text) bad.push(t(`The text has ${count(text)} characters, over ${n.text}.`, `O texto tem ${count(text)} caracteres, acima de ${n.text}.`))
      if (n.hashtags && tags > n.hashtags) bad.push(t(`There are ${tags} hashtags, and the limit is ${n.hashtags}.`, `São ${tags} hashtags, e o limite é ${n.hashtags}.`))
      return { id: n.id, name: n.name, ok: !bad.length, notes: bad, text, ...(n.title && { title: d.title }) }
    }),
  }
}

/** Widths of a thumbnail in real use, in screen pixels, and the corner that the length of the video covers. */
export const THUMB = { side: 168, small: 120, readable: 9, corner: { x: 0.77, y: 0.78 } }
/** What goes wrong when a 16:9 cover is shown small. */
export function thumbNotes(p: Project, lang: PostLang): string[] {
  const t = say(lang), all = texts(p), name = (c: Clip) => `“${cut(plain(c.text!.text), 30)}”`, out: string[] = []
  const tiny = all.filter(c => (c.text!.size * c.scale * THUMB.side) / p.width < THUMB.readable), under = all.filter(c => { const b = textBox(c); return b.right > p.width * THUMB.corner.x && b.left < p.width && b.bottom > p.height * THUMB.corner.y && b.top < p.height })
  if (under.length) out.push(t(`The length of the video covers part of ${under.map(name).slice(0, 2).join(', ')}.`, `A duração do vídeo cobre parte de ${under.map(name).slice(0, 2).join(', ')}.`))
  if (tiny.length) out.push(t(`Too small to read next to other videos: ${tiny.map(name).slice(0, 3).join(', ')}.`, `Pequeno demais para ler ao lado de outros vídeos: ${tiny.map(name).slice(0, 3).join(', ')}.`))
  return out
}
