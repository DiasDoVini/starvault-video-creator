// Scenes that people make: some clips saved as a template, the parts that can be filled in, and how they become clips again.
// Reading one from a file or a link, which is data from a stranger, is in scene-file.ts.
import { NO_BRAND, hasBrand, paint, toHex, type Brand } from './brand'
import { BOARD } from './board'
import { clipEnd, insertClip, newProject, pace, projectDuration, structuredCloneSafe, uid, valueAt } from './ops'
import { applyBrand } from './rebrand'
import { slotsOf } from './slots'
import { COUNTDOWN } from './scene-tournament'
import { EM, TEMPLATES, applyTemplate, updateScene, type TemplateLibrary } from './templates'
import { hadId, isItem, type Asset, type Clip, type Project } from './types'
import { toFormat } from './variants'

/** What a scene is for, as [id, English, Portuguese]. */
export const SCENE_TAGS = [['opening', 'Opening', 'Abertura'], ['caption', 'Caption', 'Legenda'], ['hero', 'Hero', 'Herói'], ['item', 'Item', 'Item'], ['versus', 'Comparison', 'Comparação'], ['footage', 'Gameplay', 'Gameplay'], ['tournament', 'Tournament', 'Torneio'], ['ending', 'Ending', 'Encerramento'], ['cover', 'Cover or post', 'Capa ou post'], ['other', 'Other', 'Outra']] as const
export type SceneTag = (typeof SCENE_TAGS)[number][0]
export const FIELD_KINDS = ['hero', 'skill', 'item', 'text', 'image', 'place', 'color'] as const
export type FieldKind = (typeof FIELD_KINDS)[number]
/** Something that can be filled in. It changes the listed clips, and the listed choices of ready-made scenes inside this one. */
export interface SceneField {
  key: string; kind: FieldKind; name: string; namePt?: string
  /** What it is now: words, a hero, an item, the number of a skill, a picture or a colour. */
  def: string; defPt?: string
  clips: string[]; params?: [group: string, key: string][]
  /** For a skill: the field with its hero. */
  hero?: string
}
export interface SceneTemplate {
  id: string; name: string; namePt?: string; author: string; about: string; aboutPt?: string; tag: SceneTag
  /** Only the clips of the scene, starting at 0, in the size it was made in. */
  project: Project; fields: SceneField[]
}
export type Values = Record<string, string>
export type Find = (ref?: string) => Asset | undefined
/** A scene with more than this is a project. */
export const MAX_SECONDS = 180, MAX_CLIPS = 150, MAX_FIELDS = 60

export const clipsOf = (p: Project) => p.tracks.flatMap(t => t.clips)
export const isReady = (c: Clip) => !!c.group && !!c.tpl && TEMPLATES.some(t => t.id === c.tpl!.id)
const kitBy = (lib: TemplateLibrary) => { const m = new Map<string, Asset>(lib.assets.flatMap(a => [a.id, ...(a.was ?? [])].map(k => [`kit:${k}`, a] as const))); return (ref?: string) => (ref ? m.get(ref) : undefined) }
/** The moment that shows a scene best. A scene animates in, so its beginning is empty. */
export const showTime = (p: Project) => (p.kind === 'image' ? 0 : projectDuration(p) * 0.6)

/* ---------- what can be filled in ---------- */
export interface FoundField extends SceneField { /** Offered, but left out until the person turns it on. */ on: boolean; /** A place with nothing in it cannot stop being one. */ must?: boolean }
const COLORS = (c: Clip): string[] => [c.borderWidth ? c.border : '', c.glowSize ? c.glow : '', ...(c.shape ? [c.shape.fill, c.shape.fill2, c.shape.strokeWidth ? c.shape.stroke : ''] : []), ...(c.text ? [c.text.color, c.text.color2, c.text.strokeWidth ? c.text.stroke : '', c.text.glowSize ? c.text.glow : '', c.text.bgShape !== 'none' ? c.text.bg : ''] : [])]
/** White, black and the greys around them are not worth a question. */
const vivid = (hex: string) => { const v = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)), hi = Math.max(...v), lo = Math.min(...v); return hi > 60 && lo < 190 && hi - lo > 60 }
/** Pictures that belong to one hero and have a twin for the others. */
const heroOf = (a?: Asset) => (a && ['render', 'portrait', 'skill'].includes(a.cat) && a.heroes.length === 1 ? a.heroes[0] : '')
const skillsOf = (lib: TemplateLibrary, hero: string) => lib.assets.filter(a => a.cat === 'skill' && a.heroes.includes(hero))

/** Looks through the clips for everything worth asking about, in the order it is asked. */
export function findFields(p: Project, lib: TemplateLibrary): FoundField[] {
  const out: FoundField[] = [], find = kitBy(lib), all = clipsOf(p), used = new Map<string, number>(), loose = all.filter(c => !c.tpl)
  const key = (pre: string) => { const n = (used.get(pre) ?? 0) + 1; used.set(pre, n); return n > 1 ? `${pre}${n}` : pre }
  const scenes = [...new Map(all.filter(isReady).map(c => [c.group!, c.tpl!]))].map(([group, tpl]) => {
    const params = TEMPLATES.find(t => t.id === tpl.id)!.params.filter(q => !q.when || q.when.slice(1).includes(tpl.v[q.when[0]]))
    let words = new Map<number, string | undefined>()
    try { const s = newProject({ kind: p.kind, width: p.width, height: p.height }); applyTemplate(s, lib, tpl.id, 0, tpl.v); words = new Map(clipsOf(s).map(c => [c.tpl!.i, c.text?.text])) } catch { /* a hero or item that no longer exists */ }
    return { group, tpl, params, words }
  })
  type Pick = { clips: string[]; params: [string, string][]; names: [string, string][] }
  const picks = (type: 'hero' | 'item') => {
    const m = new Map<string, Pick>(), at = (id: string) => m.get(id) ?? (m.set(id, { clips: [], params: [], names: [] }), m.get(id)!)
    for (const s of scenes) for (const q of s.params) if (q.type === type && s.tpl.v[q.key]) { const x = at(s.tpl.v[q.key]); x.params.push([s.group, q.key]); x.names.push([q.name, q.namePt]) }
    for (const c of loose) if (c.type === 'image') { const a = find(c.asset), id = type === 'hero' ? heroOf(a) : a && isItem(a) ? a.id : ''; if (id) at(id).clips.push(c.id) }
    return [...m]
  }
  const heroes = picks('hero'), items = picks('item'), title = (x: Pick, i: number, n: number, en: string, pt: string): [string, string] => (x.names.length === 1 && !x.clips.length ? x.names[0] : n > 1 ? [`${en} ${i + 1}`, `${pt} ${i + 1}`] : [en, pt])
  heroes.forEach(([def, x], i) => { const [name, namePt] = title(x, i, heroes.length, 'Hero', 'Herói'); out.push({ key: key('hero'), kind: 'hero', name, namePt, def, clips: x.clips, params: x.params, on: true }) })
  const heroKey = (id: string) => out.find(f => f.kind === 'hero' && f.def === id)?.key
  for (const s of scenes) for (const q of s.params) if (q.type === 'skill' && heroKey(s.tpl.v.hero)) out.push({ key: key('skill'), kind: 'skill', name: q.name, namePt: q.namePt, def: s.tpl.v[q.key], clips: [], params: [[s.group, q.key]], hero: heroKey(s.tpl.v.hero), on: true })
  for (const c of loose) { const a = find(c.asset); if (a?.cat === 'skill' && heroOf(a)) { const n = used.get('skill') ?? 0; out.push({ key: key('skill'), kind: 'skill', name: `Skill ${n + 1}`, namePt: `Habilidade ${n + 1}`, def: String(skillsOf(lib, a.heroes[0]).indexOf(a) + 1), clips: [c.id], hero: heroKey(a.heroes[0]), on: true }) } }
  items.forEach(([def, x], i) => { const [name, namePt] = title(x, i, items.length, 'Item', 'Item'); out.push({ key: key('item'), kind: 'item', name, namePt, def, clips: x.clips, params: x.params, on: true }) })

  // the same words on two layers are one question. Words a scene wrote by itself, such as the name of the hero, follow their hero
  const follow = new Set([...heroes.map(([id]) => lib.heroes.find(h => h.id === id)?.name ?? id), ...items.flatMap(([id]) => { const a = find(`kit:${id}`); return a ? [a.name, a.namePt ?? '', a.item?.text ?? '', a.item?.textPt ?? ''] : [] })].map(x => x.toLowerCase()))
  const texts = new Map<string, FoundField>()
  for (const c of all.filter(c => c.text?.text.trim() && c.tpl?.id !== BOARD).sort((a, b) => a.start - b.start || a.y - b.y || a.x - b.x)) {
    const t = c.text!.text, had = texts.get(t), s = scenes.find(s => s.group === c.group && c.tpl), q = s?.params.find(q => q.type === 'text' && s.tpl.v[q.key] === t), own = s && s.words.get(c.tpl!.i) === t && !q
    if (had) { had.clips.push(c.id); had.on ||= !!q; continue }
    texts.set(t, { key: '', kind: 'text', name: q?.name ?? '', namePt: q?.namePt, def: t, clips: [c.id], on: !!q || (!own && !t.includes(COUNTDOWN) && !follow.has(t.toLowerCase()) && /\p{L}{2}/u.test(t)) })
  }
  const words = [...texts.values()], plain = words.filter(f => !f.name)
  plain.forEach((f, i) => { f.name = plain.length > 1 ? `Text ${i + 1}` : 'Text'; f.namePt = plain.length > 1 ? `Texto ${i + 1}` : 'Texto' })
  for (const f of words) out.push({ ...f, key: key('text') })

  const pictures = new Map<string, Clip[]>()
  for (const c of loose) if (c.type === 'image' && c.asset && !c.slot) { const a = find(c.asset); if (!heroOf(a) && !(a && isItem(a))) pictures.set(c.asset, [...(pictures.get(c.asset) ?? []), c]) }
  let n = 0
  for (const [def, list] of pictures) { const a = find(def); n++; out.push({ key: key('image'), kind: 'image', name: pictures.size > 1 ? `Picture ${n}` : 'Picture', namePt: pictures.size > 1 ? `Imagem ${n}` : 'Imagem', def, clips: list.map(c => c.id), on: !a || ['screenshot', 'keyart', 'concept'].includes(a.cat) }) }

  const places = slotsOf(p), films = loose.filter(c => c.type === 'video' && !c.slot && !places.some(x => x.group && x.group === c.group && x.start === c.start))
  places.forEach(c => out.push({ key: key('place'), kind: 'place', name: c.slot!, def: '', clips: [c.id], on: true, ...(!c.asset && { must: true }) }))
  films.forEach((c, i) => out.push({ key: key('place'), kind: 'place', name: films.length > 1 ? `Your footage ${i + 1}` : 'Your footage', namePt: films.length > 1 ? `Seu vídeo ${i + 1}` : 'Seu vídeo', def: '', clips: [c.id], on: false }))

  const colors = new Map<string, Set<string>>()
  for (const c of all) if (c.tpl?.id !== BOARD) for (const v of COLORS(c)) { const hex = toHex(v); if (hex && vivid(hex)) colors.set(hex, (colors.get(hex) ?? new Set()).add(c.id)) }
  const top = [...colors].sort((a, b) => b[1].size - a[1].size).slice(0, 6)
  top.forEach(([def, ids], i) => out.push({ key: key('color'), kind: 'color', name: top.length > 1 ? `Color ${i + 1}` : 'Color', namePt: top.length > 1 ? `Cor ${i + 1}` : 'Cor', def, clips: [...ids], on: i < 2 }))
  return out.slice(0, MAX_FIELDS * 2)
}

/* ---------- saving ---------- */
export interface Captured { project: Project; found: FoundField[]; /** What a scene cannot keep. */ left: { videos: number; sounds: number }; /** Imported pictures it needs. */ pictures: string[] }
/** Takes clips out of a project, as a scene of their own. Without ids it takes everything that is visible. */
export function captureScene(from: Project, ids: string[] | null, lib: TemplateLibrary): Captured {
  const p = structuredCloneSafe(from), set = ids && new Set(ids), left = { videos: 0, sounds: 0 }
  const out: Project = { ...newProject({ kind: p.kind, width: p.width, height: p.height, background: p.background }), fps: p.fps, name: p.name, tracks: [] }
  for (const t of p.tracks) {
    if (t.hidden && !set) continue
    const clips = t.clips.filter(c => !set || set.has(c.id)).flatMap((c): Clip[] => {
      if (t.muted) c.volume = 0
      const own = c.asset?.startsWith('user:')
      if (c.type === 'audio' && own) { left.sounds++; return [] }
      if (c.type === 'video' && own) { left.videos++; delete c.asset; c.slot ||= 'Your footage'; c.name = c.slot; c.in = 0; c.speed = 1; c.loop = false; delete c.freeze }
      delete c.voice
      return [c]
    })
    if (clips.length) out.tracks.push({ ...t, muted: false, hidden: false, locked: false, clips })
  }
  const all = clipsOf(out), start = Math.min(...all.map(c => c.start))
  for (const c of all) c.start -= start
  // the channel brand of who makes the scene stays with them. Whoever uses it gets their own
  applyBrand(out, lib, NO_BRAND)
  const groups = new Map<string, string>(), names = new Map<string, number>()
  out.tracks.forEach(t => { const k = t.kind === 'audio' ? 'A' : out.kind === 'image' ? 'L' : 'V', n = (names.get(k) ?? 0) + 1; names.set(k, n); t.name = `${k}${n}`; t.id = `${k}${n}` })
  clipsOf(out).forEach((c, i) => { c.id = `c${i + 1}`; if (c.group) { if (!groups.has(c.group)) groups.set(c.group, `g${groups.size + 1}`); c.group = groups.get(c.group) } })
  return { project: out, found: findFields(out, lib), left, pictures: [...new Set(clipsOf(out).flatMap(c => (c.asset?.startsWith('user:') ? [c.asset] : [])))] }
}
/** The fields of a saved scene together with the ones that were left out, to choose again. */
export function reviewFields(s: SceneTemplate, lib: TemplateLibrary): FoundField[] {
  const now = new Set(s.fields.map(f => f.key)), twin = (f: SceneField) => s.fields.find(x => x.kind === f.kind && (f.kind === 'place' || f.kind === 'skill' ? x.clips[0] === f.clips[0] && String(x.params) === String(f.params ?? []) || x.clips[0] === f.clips[0] && !x.params?.length && !f.params?.length : x.def === f.def)), keys = new Map<string, string>()
  const rest = findFields(s.project, lib).filter(f => { const t = twin(f); if (t) keys.set(f.key, t.key); return !t }).map(f => { let key = f.key; for (let i = 2; now.has(key); i++) key = f.kind + i; now.add(key); keys.set(f.key, key); return { ...f, key, on: false } })
  return [...s.fields.map(f => ({ ...f, on: true, ...(f.kind === 'place' && clipsOf(s.project).some(c => c.id === f.clips[0] && !c.asset) && { must: true }) })), ...rest.map(f => (f.hero ? { ...f, hero: keys.get(f.hero) ?? f.hero } : f))]
}
/** Why these clips cannot be a scene, if they cannot. */
export const sceneProblem = (p: Project): '' | 'empty' | 'long' | 'many' => (!clipsOf(p).length ? 'empty' : projectDuration(p) > MAX_SECONDS ? 'long' : clipsOf(p).length > MAX_CLIPS ? 'many' : '')
/** Skills can only be asked about together with their hero. */
export const isAsked = (f: FoundField, all: FoundField[]) => !!f.must || (f.on && (f.kind !== 'skill' || all.some(h => h.key === f.hero && h.on)))
/** Puts together what the person chose to ask about. */
export function finishScene(c: Pick<Captured, 'project' | 'found'>, info: Pick<SceneTemplate, 'name' | 'author' | 'about' | 'tag'> & { id?: string }): SceneTemplate {
  const project = structuredCloneSafe(c.project), by = new Map(clipsOf(project).map(x => [x.id, x]))
  for (const f of c.found) if (f.kind === 'place') for (const id of f.clips) { const x = by.get(id); if (!x) continue; if (isAsked(f, c.found)) x.slot = f.name.slice(0, 80) || 'Your footage'; else delete x.slot }
  return { id: info.id ?? uid('s'), name: info.name, author: info.author, about: info.about, tag: info.tag, project, fields: c.found.filter(f => isAsked(f, c.found)).slice(0, MAX_FIELDS).map(({ on: _, must: __, ...f }) => f) }
}

/* ---------- using ---------- */
/** Changes words and makes them smaller when they would take more lines than the ones they replace. */
export function setWords(c: Clip, text: string) {
  const t = c.text!, wide = (s: string, size: number) => s.length * (size * (EM[t.font] ?? 0.6) * (t.upper ? 1 : 0.92) + t.spacing), room = Math.max(1, c.w - (t.bgShape !== 'none' ? 2 * t.bgPad + t.size * 0.4 : 0))
  const rows = (s: string, size: number) => s.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(wide(l, size) / room)), 0), before = Math.max(rows(t.text, t.size), text.split('\n').length), word = (s: string) => s.split(/\s+/).reduce((a, b) => (b.length > a.length ? b : a), '')
  const fits = (k: number) => rows(text, t.size * k) <= before && wide(word(text), t.size * k) <= Math.max(room, wide(word(t.text), t.size))
  let k = 1
  while (k > 0.35 && !fits(k)) k -= 0.03
  t.text = text; t.size *= k; c.name = text.replace(/\s+/g, ' ').slice(0, 60) || 'text'
}
/** Another picture in the same place. `whole` keeps its longest side, so a tall hero can give way to a wide one. */
function setPicture(c: Clip, ref: string, a: Asset, whole = false) {
  c.asset = ref; c.name = a.name.slice(0, 200)
  if (c.fit !== 'contain' || !a.w || !a.h) return
  const r = a.w / a.h, box = Math.max(c.w, c.h), w = whole ? (r > 1 ? box : box * r) : Math.min(c.w, c.h * r)
  c.w = w; c.h = w / r
}
/** Repaints exact colours, keeping how transparent each one is. */
function recolor(clips: Clip[], to: Map<string, string>) {
  const put = (v: string) => { const hex = to.get(toHex(v)); if (!hex || !v) return v; const a = /^rgba\(.*[,/\s]([\d.]+%?)\s*\)$/i.exec(v)?.[1]; return a ? `rgba(${[1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(',')},${a})` : v.length === 9 ? hex + v.slice(7) : hex }
  for (const c of clips) {
    c.border = put(c.border); c.glow = put(c.glow)
    if (c.shape) for (const k of ['fill', 'fill2', 'stroke'] as const) c.shape[k] = put(c.shape[k])
    if (c.text) for (const k of ['color', 'color2', 'stroke', 'glow', 'bg'] as const) c.text[k] = put(c.text[k])
  }
}
/** An image has no time: what a video scene shows at its best moment, one layer each. */
function asImage(p: Project) {
  const t = showTime(p), shown = p.tracks.filter(k => k.kind === 'visual').flatMap(k => k.clips).filter(c => t >= c.start - 1e-6 && t < clipEnd(c) - 1e-6)
  for (const c of shown) {
    const lt = t - c.start
    for (const k of ['x', 'y', 'scale', 'rotation', 'opacity'] as const) c[k] = valueAt(c, k, lt)
    c.keys = {}; c.animIn.type = 'none'; c.animOut.type = 'none'; c.transition.type = 'none'
    if (c.type === 'video') c.in += lt * pace(c)
    if (c.shape?.route) { c.shape.route.draw = 0; c.shape.route.delay = 0 }
  }
  p.kind = 'image'; p.tracks = []
  for (const c of shown) insertClip(p, c)
}
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
export interface Target { kind: Project['kind']; width: number; height: number }
/** The scene as clips for a canvas, with its questions answered. Fields without a value stay as they were made. */
export function buildScene(s: SceneTemplate, lib: TemplateLibrary, find: Find, to: Target, values: Values = {}, brand: Brand = NO_BRAND, ratio = 1): Project {
  let p = structuredCloneSafe(s.project)
  const given = s.fields.flatMap(f => (Object.hasOwn(values, f.key) && values[f.key] !== f.def ? [[f, String(values[f.key])] as const] : [])), of = (f: SceneField) => { const set = new Set(f.clips); return clipsOf(p).filter(c => set.has(c.id)) }
  const bad = (f: SceneField, v: string, use: string) => new Error(`"${v}" is not a ${f.kind} for ${f.key}. Use ${use}`), kit = kitBy(lib)
  for (const [f, v] of given) if (f.kind === 'text') for (const c of of(f)) { if (!c.text) continue; if (v.trim()) setWords(c, v.slice(0, 1000)); else for (const t of p.tracks) t.clips = t.clips.filter(x => x !== c) }
  const choose = (f: SceneField, change: string, extra: Record<string, string> = {}) => { for (const [group, key] of f.params ?? []) updateScene(p, lib, group, { ...extra, [key]: change }) }
  const rename = (was: string, name: string) => { for (const c of clipsOf(p)) if (c.text && !c.tpl && same(c.text.text, was)) setWords(c, name) }
  const heroNow = new Map(s.fields.filter(f => f.kind === 'hero').map(f => [f.key, f.def]))
  for (const [f, v] of given) if (f.kind === 'hero') {
    const h = lib.heroes.find(h => same(h.id, v) || same(h.name, v)), skill = s.fields.some(x => x.kind === 'skill' && x.hero === f.key && x.params?.length)
    if (!h) throw bad(f, v, lib.heroes.map(h => h.id).join(', '))
    heroNow.set(f.key, h.id)
    for (const c of of(f)) {
      const a = kit(c.asset); if (!a) continue
      const list = skillsOf(lib, h.id), n = a.cat === 'skill' ? list[Math.max(0, skillsOf(lib, a.heroes[0]).indexOf(a)) % Math.max(1, list.length)] : (a.cat === 'render' ? kit(`kit:render-${h.id}`) ?? kit(`kit:cutout-${h.id}`) : undefined) ?? kit(`kit:portrait-${h.id}`)
      if (n) setPicture(c, `kit:${n.id}`, n, true)
    }
    choose(f, h.id, skill ? { index: '1' } : {})
    rename(lib.heroes.find(x => x.id === f.def)?.name ?? f.def, h.name)
  }
  for (const [f, v] of given) if (f.kind === 'skill') {
    const list = skillsOf(lib, heroNow.get(f.hero ?? '') ?? ''), n = parseInt(v), a = list[n - 1]
    if (!a) throw bad(f, v, `a number from 1 to ${list.length}`)
    for (const c of of(f)) setPicture(c, `kit:${a.id}`, a)
    choose(f, String(n))
  }
  for (const [f, v] of given) if (f.kind === 'item') {
    const id = v.replace(/^kit:/, ''), a = lib.assets.find(a => isItem(a) && (hadId(a, id) || hadId(a, `item-${id}`) || same(a.name, v))), old = kit(`kit:${f.def}`)
    if (!a) throw bad(f, v, 'the id or the name of an item')
    for (const c of of(f)) setPicture(c, `kit:${a.id}`, a)
    choose(f, a.id)
    if (old) { rename(old.name, a.name); if (old.namePt) rename(old.namePt, a.namePt ?? a.name); if (old.item && a.item) { rename(old.item.text, a.item.text); rename(old.item.textPt, a.item.textPt) } }
  }
  for (const [f, v] of given) if (f.kind === 'image') { const a = find(v); if (a?.type !== 'image') throw bad(f, v, 'an image of the library, such as kit:shot-battle or user:m1ab'); for (const c of of(f)) setPicture(c, v, a) }
  const paints = new Map<string, string>()
  for (const [f, v] of given) if (f.kind === 'color') { const hex = toHex(v); if (!hex) throw bad(f, v, 'a colour like #7a2bff'); paints.set(f.def, hex) }
  if (paints.size) { recolor(clipsOf(p), paints); const b = paints.get(toHex(p.background)); if (b) p.background = b }
  if (hasBrand(brand)) { applyBrand(p, lib, brand, ratio); paint(clipsOf(p).filter(c => !c.tpl), 'hook', { brandColor: brand.color, brandColor2: brand.color2 }) } // a hook uses both colours
  if (p.width !== to.width || p.height !== to.height) p = toFormat(p, lib, find, to.width, to.height, 'crop')
  if (p.kind !== to.kind) { if (to.kind === 'image') asImage(p); else { p.kind = 'video'; for (const c of clipsOf(p)) c.duration = 4 } }
  return p
}
/** Puts a built scene in a project, above what is there. Returns the new clips, bottom layer first. */
export function insertScene(p: Project, built: Project, start = 0): string[] {
  const clips = clipsOf(built), special = new Set(clips.filter(c => c.group && (isReady(c) || c.tpl?.id === BOARD)).map(c => c.group!)), names = new Map<string, string>(), name = (g: string) => names.get(g) ?? (names.set(g, uid('g')), names.get(g)!)
  // everything is one group, so it is picked and moved together. Ready-made scenes inside keep their own when there are several, because each has its choices
  const one = special.size === 1 && !clips.some(c => c.board) ? [...special][0] : '+'
  return built.tracks.flatMap(t => t.clips.map(c => insertClip(p, { ...structuredCloneSafe(c), id: uid('c'), start: c.start + start, group: name(c.group && special.has(c.group) ? c.group : one) }).id))
}
/** What is inside, for whoever is about to use it. */
export function contents(s: SceneTemplate) {
  const all = clipsOf(s.project), n = (t: Clip['type']) => all.filter(c => c.type === t).length
  return { layers: all.length, texts: n('text'), pictures: n('image'), videos: n('video'), sounds: n('audio'), seconds: s.project.kind === 'image' ? 0 : projectDuration(s.project), places: slotsOf(s.project).length }
}
