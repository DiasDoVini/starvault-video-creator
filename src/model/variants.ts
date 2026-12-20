// Copies of a project: the same thing in another size, or with its words in the other language. The original never changes.
import { LOGO_SLOT } from './brand'
import { insertClip, newProject, projectDuration, resizeProject, structuredCloneSafe, uid } from './ops'
import { readLine } from './scene-patch'
import { relayBoards } from './tactics'
import { COUNTDOWN, TOURNAMENT_WORDS } from './scene-tournament'
import { EM, TEMPLATES, applyTemplate, updateScene, type TemplateLibrary } from './templates'
import { FORMATS, ITEM_KINDS, type Asset, type Clip, type Project, type TextStyle, type Track } from './types'

/** What happens to full-frame footage that has another shape: shown whole over a blurred copy of itself, or cropped to fill the frame. */
export type Footage = 'whole' | 'crop'
export type Look = (ref?: string) => Pick<Asset, 'w' | 'h' | 'alpha'> | undefined
const all = (p: Project) => p.tracks.flatMap(t => t.clips)
const near = (a: number, b: number, e = 1.5) => Math.abs(a - b) <= e

/* ---------- other sizes ---------- */
/** The presets a project can be copied to: same kind, another size. */
export const otherFormats = (p: Pick<Project, 'kind' | 'width' | 'height'>) => FORMATS.filter(f => f.kind === p.kind && (f.w !== p.width || f.h !== p.height))
const lost = (a: { w: number; h: number }, w: number, h: number) => { const r = (a.w * h) / (a.h * w); return 1 - Math.min(r, 1 / r) }
/** Footage that would lose more of its picture in the new shape than it does now. Scene backgrounds and overlays are not footage. */
export function croppedFootage(p: Project, look: Look, w: number, h: number): Clip[] {
  return p.tracks.filter(t => t.kind === 'visual').flatMap(t => t.clips).filter(c => {
    if ((c.type !== 'video' && c.type !== 'image') || c.tpl || c.chroma || c.mask || c.fit !== 'cover' || c.blend !== 'source-over' || c.opacity < 0.99 || c.filters.blur || c.w < p.width * 0.98 || c.h < p.height * 0.98) return false
    const a = look(c.asset)
    if (!a?.w || !a.h || a.alpha) return false
    const then = lost({ w: a.w, h: a.h }, w, h)
    return then > 0.1 && then > lost({ w: a.w, h: a.h }, p.width, p.height) + 0.02
  })
}
/** Shows the clips whole, each over a blurred and darkened copy of itself on a track right below. */
function backdrops(p: Project, ids: Set<string>) {
  const u = Math.min(p.width, p.height) / 1080
  p.tracks = p.tracks.flatMap((t): Track[] => {
    const back = t.clips.filter(c => ids.has(c.id)).map((c): Clip => {
      c.group ??= uid('g')
      return {
        ...structuredCloneSafe(c), id: uid('c'), x: p.width / 2, y: p.height / 2, scale: 1.14, rotation: 0, panX: 0.5, panY: 0.5, radius: 0, border: '', borderWidth: 0, glow: '', glowSize: 0, volume: 0,
        filters: { ...c.filters, brightness: c.filters.brightness * 0.45, blur: 30 * u }, keys: c.keys.opacity ? { opacity: structuredCloneSafe(c.keys.opacity) } : {}, transition: { ...c.transition, type: c.transition.type === 'none' ? 'none' : 'fade' },
      }
    })
    for (const c of t.clips) if (ids.has(c.id)) c.fit = 'contain'
    return back.length ? [{ ...t, id: uid('t'), name: `${t.name} BG`.slice(0, 40), muted: true, clips: back }, t] : [t]
  })
}

/** The pieces a scene is made of at a given canvas size, by piece number. */
function pieces(p: Project, lib: TemplateLibrary, tpl: NonNullable<Clip['tpl']>, start: number, long: number, w: number, h: number): Clip[] {
  const s = newProject({ kind: p.kind, width: w, height: h })
  applyTemplate(s, lib, tpl.id, start, tpl.v, long)
  return all(s).sort((a, b) => a.tpl!.i - b.tpl!.i)
}
/** Scenes have a layout of their own for tall frames, so they are laid out again. What the person moved, restyled or wrote is kept.
 * Returns the clips it took care of. A scene that was rearranged by hand is left as resizeProject made it. */
function relayout(p: Project, was: Project, lib: TemplateLibrary): Set<string> {
  const done = new Set<string>(), groups = new Map<string, Clip[]>(), kx = p.width / was.width, ky = p.height / was.height, u = Math.min(p.width, p.height) / Math.min(was.width, was.height)
  for (const c of all(was)) if (c.group && c.tpl) groups.set(c.group, [...(groups.get(c.group) ?? []), c])
  for (const [group, clips] of groups) {
    const tpl = clips[0].tpl!, from = Math.min(...clips.map(c => c.start)), long = Math.max(...clips.filter(c => c.type !== 'audio').map(c => c.start + c.duration)) - from
    let a: Clip[], b: Clip[]
    try { a = pieces(p, lib, tpl, from, long, was.width, was.height); b = pieces(p, lib, tpl, from, long, p.width, p.height) } catch { continue } // a hero or item that no longer exists
    const nth = (list: Clip[], c: Clip) => list.filter(x => x.type === c.type).indexOf(c), twin = (list: Clip[], from: Clip[], c: Clip): Clip | undefined => list.filter(x => x.type === c.type)[nth(from, c)]
    const pairs = clips.filter(c => c.type !== 'audio').map(c => { const o = a.find(x => x.tpl!.i === c.tpl!.i); return { c, o, n: o && twin(b, a, o) } })
    if (pairs.some(q => !q.o || q.o.type !== q.c.type || (!q.n && q.c.type === 'image' && q.o.tpl!.i !== LOGO_SLOT))) continue // never drop a picture, such as a hero of a tier list. The channel logo may have no room in the new shape
    const moved = pairs.filter(q => !near(q.c.x, q.o!.x) || !near(q.c.y, q.o!.y)), one = moved[0]
    const together = moved.length === pairs.length && moved.every(q => near(q.c.x - q.o!.x, one.c.x - one.o!.x) && near(q.c.y - q.o!.y, one.c.y - one.o!.y))
    if (moved.length > 2 && !together) continue
    for (const { c, o: old, n } of pairs) {
      const t = p.tracks.find(t => t.clips.some(x => x.id === c.id))!, d = t.clips.find(x => x.id === c.id)!, o = old!
      if (!n) { t.clips = t.clips.filter(x => x !== d); continue } // a piece that only the other layout has
      const pick = (v: number, ov: number, nv: number) => (near(v, ov, 0.01 + Math.abs(ov) * 0.002) ? nv : ov && nv ? (v * nv) / ov : v * u)
      const px = (v: number) => n.x + (v - o.x) * kx, py = (v: number) => n.y + (v - o.y) * ky, into = (v: number, max: number) => Math.min(max, Math.max(0, v))
      d.x = near(c.x, o.x) ? n.x : into(px(c.x), p.width); d.y = near(c.y, o.y) ? n.y : into(py(c.y), p.height)
      d.w = n.w * (c.w / o.w); d.h = n.h * (c.h / o.h)
      if (c.keys.x) d.keys.x = c.keys.x.map(k => ({ ...k, v: px(k.v) }))
      if (c.keys.y) d.keys.y = c.keys.y.map(k => ({ ...k, v: py(k.v) }))
      d.radius = pick(c.radius, o.radius, n.radius); d.borderWidth = pick(c.borderWidth, o.borderWidth, n.borderWidth); d.glowSize = pick(c.glowSize, o.glowSize, n.glowSize); d.filters.blur = pick(c.filters.blur, o.filters.blur, n.filters.blur)
      if (d.shape && c.shape && o.shape && n.shape) { if (c.shape.kind === o.shape.kind) d.shape.kind = n.shape.kind; d.shape.strokeWidth = pick(c.shape.strokeWidth, o.shape.strokeWidth, n.shape.strokeWidth) }
      if (d.text && c.text && o.text && n.text) {
        for (const k of ['strokeWidth', 'glowSize', 'bgPad', 'spacing'] as const) d.text[k] = pick(c.text[k], o.text[k], n.text[k])
        if (c.text.align === o.text.align) d.text.align = n.text.align
        d.text.size = c.text.text === o.text.text ? pick(c.text.size, o.text.size, n.text.size) : c.text.size * Math.min(n.text.size / o.text.size, n.w / o.w) // words the person wrote keep fitting their box
      }
      d.tpl = { ...c.tpl!, i: n.tpl!.i }
      done.add(d.id)
    }
    for (const c of clips) if (c.type === 'audio') { const o = a.find(x => x.tpl!.i === c.tpl!.i), n = o && twin(b, a, o), d = all(p).find(x => x.id === c.id); if (n && d) d.tpl = { ...c.tpl!, i: n.tpl!.i } }
    for (const n of b) if (n.type !== 'audio' && !twin(a, b, n)) done.add(insertClip(p, { ...n, group }).id)
  }
  return done
}

const width = (t: TextStyle, size: number, text: string) => text.length * size * (EM[t.font] ?? 0.6) * (t.upper ? 1 : 0.92)
const lines = (t: TextStyle, size: number, w: number) => t.text.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(width(t, size, l) / w)), 0)
/** resizeProject makes everything smaller when the shape changes a lot, which leaves captions too small to read on a phone. Words get as much of their old size back as the new frame has room for. */
function growText(p: Project, was: Project, skip: Set<string>) {
  const k = Math.min(p.width / was.width, p.height / was.height), u = Math.min(p.width, p.height) / Math.min(was.width, was.height), ky = p.height / was.height
  if (u <= k * 1.02) return
  const shapes = all(was).filter(c => c.type === 'shape' && c.w < was.width * 0.98), texts = all(was).filter(c => c.text)
  const tall = (c: Clip) => lines(c.text!, c.text!.size, c.w) * c.text!.size * c.text!.lineHeight * c.scale, meet = (a: Clip, b: Clip) => a.start < b.start + b.duration && b.start < a.start + a.duration
  for (const c of all(was)) {
    const d = c.text && !skip.has(c.id) ? all(p).find(x => x.id === c.id) : undefined
    if (!d?.text || !c.text || c.keys.x || c.keys.scale || c.rotation) continue
    if (shapes.some(s => Math.abs(s.x - c.x) < s.w / 2 && Math.abs(s.y - c.y) < s.h / 2 && meet(s, c))) continue // words on a plate stay the size of the plate
    const t = c.text, room = p.width * 0.92, before = lines(t, t.size, c.w), long = Math.max(...t.text.split(/\s+/).map(x => width(t, t.size, x)))
    const pad = t.bgShape !== 'none' ? (2 * t.bgPad + t.size * 0.4) : 0, s = c.scale || 1
    // words with nothing above or below may take more height than their share
    const alone = !texts.some(x => x.id !== c.id && meet(x, c) && Math.abs(x.y - c.y) < (tall(x) + tall(c)) * 0.9), high = alone ? Math.max(before * Math.max(ky, k), (p.height * 0.2) / (t.size * t.lineHeight * s)) : before * Math.max(ky, k)
    for (let f = u; f > k; f -= (u - k) / 24) {
      const w = Math.min(room / s, c.w * f), inner = w - pad * f
      if (long * f > inner || lines(t, t.size * f, inner) * f > high + 1e-6) continue
      const g = f / k
      d.w = w; d.h *= g; d.text.size *= g; d.text.strokeWidth *= g; d.text.glowSize *= g; d.text.bgPad *= g; d.text.spacing *= g
      const half = (w * s) / 2, side = p.width * 0.04
      d.x = Math.min(Math.max(d.x, side + half), p.width - side - half)
      if (c.y > 0 && c.y < was.height) { const h = Math.min(p.height, lines(t, t.size * f, inner) * t.size * f * t.lineHeight * s) / 2; d.y = Math.min(Math.max(d.y, h), p.height - h) }
      break
    }
  }
}

const cut = (name: string) => name.slice(0, 120)
const SUFFIX = new RegExp(` \\((${[...FORMATS.flatMap(f => [f.name, f.namePt]), 'English', 'Inglês', 'Portuguese', 'Português'].join('|')}|\\d+ × \\d+)\\)$`)
/** "Match 3 (Vertical short)". A copy of a copy does not pile up names. */
export const copyName = (name: string, what: string) => { const base = name.replace(SUFFIX, ''); return cut(`${base.slice(0, 120 - what.length - 3)} (${what})`) }

/** A copy of the project in another size. */
export function toFormat(p: Project, lib: TemplateLibrary, look: Look, w: number, h: number, footage: Footage = 'whole'): Project {
  const out = structuredCloneSafe(p), whole = footage === 'whole' ? new Set(croppedFootage(p, look, w, h).map(c => c.id)) : new Set<string>()
  resizeProject(out, w, h)
  if (w * p.height !== h * p.width) { const scenes = relayout(out, p, lib), boards = relayBoards(out, p); growText(out, p, new Set([...scenes, ...boards])) }
  backdrops(out, whole)
  return out
}

/* ---------- the other language ---------- */
export type VideoLang = 'en' | 'pt'
/** Sample words from elsewhere in the interface, as [English, Portuguese]. The library adds its text styles here. */
export const samples: [string, string][] = []
const price = (n: number, pt: boolean) => n.toLocaleString(pt ? 'pt-BR' : 'en-US')
/** Every official text and sample word, from either language to the one asked for. */
export function phrases(lib: TemplateLibrary, to: VideoLang): Map<string, string> {
  const out = new Map<string, string>(), pair = (en: string, pt?: string) => { if (en && pt) for (const x of [en, pt]) if (!out.has(x)) out.set(x, to === 'pt' ? pt : en) }
  for (const t of TEMPLATES) for (const q of t.params) { pair(q.def, q.defPt); if (q.defPt?.includes(':')) pair(readLine(q.def)[0], readLine(q.defPt)[0]); if (q.key.startsWith('kind')) for (const [, en, pt] of q.options ?? []) pair(en, pt) }
  for (const [en, pt] of [...samples, ...TOURNAMENT_WORDS]) pair(en, pt)
  for (const { item: i } of lib.assets) if (i) {
    const kind = ITEM_KINDS.find(k => k[0] === i.kind)?.[1] ?? i.kind, line = (pt: boolean) => [pt ? kind : i.kind, i.price && `${pt ? 'Preço' : 'Price'} ${price(i.price, pt)}`, i.stack > 1 && `${pt ? 'Até' : 'Up to'} ${i.stack}×`].filter(Boolean).join(' · ')
    pair(i.text, i.textPt)
    pair([i.kind, i.price && price(i.price, false)].filter(Boolean).join(' · '), [kind, i.price && price(i.price, true)].filter(Boolean).join(' · '))
    pair(line(false), line(true))
  }
  for (const a of lib.assets) if (a.namePt) pair(a.name, a.namePt)
  return out
}
const SAME = new Set([COUNTDOWN, 'buff', 'nerf', 'vs', 'mvp', 'gg', 'ez', 'fpv', 'vr', 'pvp', 'ko', 'starvault', 'meta quest', 'youtube', 'tiktok', 'twitch', 'discord', 'teko', 'orbitron'])
/** Words that read the same in both languages: names from the game, numbers, channel handles and links. */
function neutral(lib: TemplateLibrary) {
  const names = new Set([...SAME, ...lib.heroes.flatMap(h => [h.id, h.name]), ...lib.assets.filter(a => !a.namePt || a.namePt === a.name).flatMap(a => [a.name, a.name.split(': ')[1] ?? ''])].map(x => x.toLowerCase()))
  return (text: string) => { const t = text.trim(); return !/\p{L}{2}/u.test(t) || /^(@|#|https?:|www\.)\S+$/i.test(t) || names.has(t.toLowerCase().replace(/[!?.]+$/, '')) }
}
export interface Translated { project: Project; /** Texts that changed. */ changed: number; /** Texts the person wrote, which stay as they are. */ left: { id: string; text: string }[] }
/** A copy with the sample words, official names and descriptions in the other language. What the person wrote stays. */
export function toLanguage(p: Project, lib: TemplateLibrary, to: VideoLang): Translated {
  const out = structuredCloneSafe(p), dict = phrases(lib, to), same = neutral(lib), official = new Set(dict.values()), before = new Map(all(p).map(c => [c.id, c.text?.text]))
  const groups = new Map(all(out).filter(c => c.group && c.tpl).map(c => [c.group!, c.tpl!]))
  for (const [group, tpl] of groups) {
    const change: Record<string, string> = {}
    for (const q of TEMPLATES.find(t => t.id === tpl.id)?.params ?? []) if (q.type === 'text' && dict.has(tpl.v[q.key])) change[q.key] = dict.get(tpl.v[q.key])!
    if (to === 'pt' || tpl.v.lang) change.lang = to
    try { updateScene(out, lib, group, change) } catch { /* a hero or item that no longer exists: the words are still matched one by one below */ }
  }
  const named = new Map(lib.assets.map(a => [`kit:${a.id}`, a]))
  for (const c of all(out)) {
    const a = c.asset ? named.get(c.asset) : undefined, next = c.text && dict.get(c.text.text.trim())
    if (a?.namePt && (c.name === a.name || c.name === a.namePt)) c.name = to === 'pt' ? a.namePt : a.name
    if (c.slot && dict.has(c.slot)) { if (c.name === c.slot) c.name = dict.get(c.slot)!; c.slot = dict.get(c.slot) }
    if (c.text && next && next !== c.text.text) { if (c.name === c.text.text.slice(0, c.name.length)) c.name = next.slice(0, 40); c.text.text = next }
  }
  const title = new Map([...FORMATS, ...TEMPLATES].map(f => [to === 'pt' ? f.name : f.namePt, to === 'pt' ? f.namePt : f.name]))
  out.name = title.get(out.name) ?? out.name
  const branded = (c: Clip) => Object.entries(c.tpl?.v ?? {}).some(([k, v]) => k.startsWith('brand.') && v && c.text!.text.trim() === v) // a channel name is the same everywhere
  const texts = all(out).filter(c => c.text?.text.trim() && !branded(c)), sceneWords = new Set(texts.filter(c => before.get(c.id) !== c.text!.text).map(c => c.id))
  return { project: out, changed: sceneWords.size, left: texts.filter(c => !sceneWords.has(c.id) && !official.has(c.text!.text.trim().replace(/!$/, '')) && !official.has(c.text!.text.trim()) && !same(c.text!.text)).sort((a, b) => a.start - b.start).map(c => ({ id: c.id, text: c.text!.text })) }
}
/** The language to offer first: the one that changes more of this project. */
export function otherLanguage(p: Project, lib: TemplateLibrary, fallback: VideoLang): VideoLang {
  const en = toLanguage(p, lib, 'en').changed, pt = toLanguage(p, lib, 'pt').changed
  return en > pt ? 'en' : pt > en ? 'pt' : fallback
}
export const coverTime = (p: Project) => projectDuration(p) * 0.35
