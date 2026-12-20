// Scenes that travel: the .starscene file, the link and the list of the gallery. All of them come from strangers, so sizes are checked
// before anything is opened, and a scene is rebuilt field by field by the same validation as a project. Only names and text are shown, as text.
import { isBrandKey } from './brand'
import { BOARD } from './board'
import { FIELD_KINDS, MAX_CLIPS, MAX_FIELDS, MAX_SECONDS, SCENE_TAGS, clipsOf, type SceneField, type SceneTag, type SceneTemplate } from './myscenes'
import { defaultChroma, defaultMask, defaultShape, defaultText, newClip, projectDuration, readProject, uid } from './ops'
import { TEMPLATES, type TemplateLibrary } from './templates'
import type { Clip } from './types'

export const LIMITS = {
  /** Bytes of the file, of one picture, and of the description of the scene. */
  file: 16e6, picture: 4e6, json: 600e3,
  pictures: 12, side: 4096, tracks: 80, keys: 3000, text: 1000,
  /** Pixels of all the pictures together, because they take memory as if they were not compressed. */
  pixels: 48e6,
  /** How much there is to draw: each word counts, and more when it glows or is blurred. */
  work: 3000,
  /** Characters of a link, and bytes it may become when it is opened. */
  link: 8000, linkJson: 250e3,
  /** Scenes in the gallery's list. */
  gallery: 2000,
}
export type Trouble = 'not-a-scene' | 'damaged' | 'too-big' | 'too-long' | 'picture' | 'empty' | 'newer'
const SAYS: Record<Trouble, string> = { 'not-a-scene': 'This is not a Starvault scene', damaged: 'This scene is incomplete or damaged', 'too-big': 'This scene is larger than what the editor accepts', 'too-long': `A scene can have at most ${MAX_SECONDS} seconds`, picture: 'A picture in this scene cannot be used', empty: 'There is nothing in this scene', newer: 'This scene was made with a newer version of the editor' }
export class SceneError extends Error { constructor(public code: Trouble) { super(SAYS[code]); this.name = 'SceneError' } }
const fail = (code: Trouble): never => { throw new SceneError(code) }

/* ---------- reading ---------- */
type Raw = Record<string, unknown>
const obj = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {}), list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
/** Words from outside: one line, without invisible characters that could disguise them. */
export const plain = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max * 4).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '')
const words = (s: string, max: number) => s.slice(0, max).replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '')
const tagOf = (v: unknown): SceneTag => SCENE_TAGS.find(t => t[0] === v)?.[0] ?? 'other'
const opt = <K extends string>(k: K, v: string) => (v ? ({ [k]: v } as Record<K, string>) : {})

const workOf = (c: Clip) => (c.text ? Math.max(1, c.text.text.split(/\s+/).length) * (1 + (c.text.glow && c.text.glowSize ? 2 : 0) + (c.filters.blur || [c.animIn.type, c.animOut.type].some(a => a === 'blur' || a === 'glitch') ? 5 : 0)) : 1)
/** Rebuilds a scene from anything. `own` are the pictures that came with it. With the library, media that is not in the kit is left out. */
export function readScene(raw: unknown, own: Set<string> = new Set(), lib?: TemplateLibrary): SceneTemplate {
  const r = obj(raw), rp = obj(r.project), tracks = list(rp.tracks).map(obj)
  if (!Array.isArray(rp.tracks)) fail('not-a-scene')
  const rawClips = tracks.flatMap(t => list(t.clips)).map(obj)
  if (tracks.length > LIMITS.tracks || rawClips.length > MAX_CLIPS || rawClips.reduce((n, c) => n + Object.values(obj(c.keys)).reduce((m: number, k) => m + list(k).length, 0), 0) > LIMITS.keys) fail('too-big')
  const project = readProject({ kind: rp.kind, width: rp.width, height: rp.height, fps: rp.fps, background: rp.background, tracks }), kit = lib && new Map(lib.assets.flatMap(a => [a.id, ...(a.was ?? [])].map(k => [k, a.type] as const)))
  project.name = plain(r.name, 80) || 'Scene'
  for (const t of project.tracks) {
    t.name = plain(t.name, 20); t.hidden = t.locked = t.muted = false
    t.clips = t.clips.filter(c => {
      const [from, id] = (c.asset ?? ':').split(/:(.*)/s)
      if (c.asset && (from === 'user' ? c.type !== 'image' || !own.has(id) : kit && kit.get(id) !== c.type)) delete c.asset
      c.name = plain(c.name, 80); if (c.slot) c.slot = plain(c.slot, 80)
      if (c.text) c.text.text = words(c.text.text, LIMITS.text)
      if (c.tpl && (!c.group || !(c.tpl.id === BOARD || TEMPLATES.some(x => x.id === c.tpl!.id)))) delete c.tpl
      if (c.tpl) c.tpl.v = Object.fromEntries(Object.entries(c.tpl.v).filter(([k]) => !isBrandKey(k))) // a brand belongs to who uses the scene
      return c.asset || c.slot || c.type === 'text' || c.type === 'shape'
    })
  }
  project.tracks = project.tracks.filter(t => t.clips.length)
  const all = clipsOf(project)
  if (!all.length) fail('empty')
  if (all.reduce((n, c) => n + workOf(c), 0) > LIMITS.work) fail('too-big')
  const first = Math.min(...all.map(c => c.start)); for (const c of all) c.start -= first
  if (project.kind === 'video' && projectDuration(project) > MAX_SECONDS) fail('too-long')
  return { id: typeof r.id === 'string' && /^[\w-]{1,40}$/.test(r.id) ? r.id : uid('s'), name: project.name, ...opt('namePt', plain(r.namePt, 80)), author: plain(r.author, 60), about: plain(r.about, 200), ...opt('aboutPt', plain(r.aboutPt, 200)), tag: tagOf(r.tag), project, fields: readFields(r.fields, all) }
}
function readFields(raw: unknown, all: Clip[]): SceneField[] {
  const seen = new Set<string>(), by = new Map(all.map(c => [c.id, c])), groups = new Set(all.flatMap(c => (c.group && c.tpl ? [c.group] : []))), out: SceneField[] = []
  const fits: Record<SceneField['kind'], (c: Clip) => boolean> = { text: c => !!c.text, hero: c => c.type === 'image', skill: c => c.type === 'image', item: c => c.type === 'image', image: c => c.type === 'image', place: c => !!c.slot, color: () => true }
  for (const f of list(raw).slice(0, MAX_FIELDS).map(obj)) {
    const key = typeof f.key === 'string' && /^[a-z][a-z\d]{0,23}$/.test(f.key) && !(f.key in Object.prototype) ? f.key : '', kind = FIELD_KINDS.find(k => k === f.kind)
    if (!key || !kind || seen.has(key)) continue
    const clips = [...new Set(list(f.clips).slice(0, MAX_CLIPS))].filter((id): id is string => typeof id === 'string' && !!by.get(id) && fits[kind](by.get(id)!))
    const params = list(f.params).slice(0, 40).flatMap((q): [string, string][] => (Array.isArray(q) && groups.has(q[0] as string) && typeof q[1] === 'string' && /^\w{1,40}$/.test(q[1]) && !isBrandKey(q[1]) ? [[q[0] as string, q[1]]] : []))
    const def = kind === 'text' && typeof f.def === 'string' ? words(f.def, LIMITS.text) : plain(f.def, 80)
    if ((!clips.length && !params.length) || (kind === 'color' && !/^#[\da-f]{6}$/.test(def)) || (kind !== 'place' && !def)) continue
    seen.add(key)
    out.push({ key, kind, name: plain(f.name, 60) || key, ...opt('namePt', plain(f.namePt, 60)), def, ...opt('defPt', kind === 'text' && typeof f.defPt === 'string' ? words(f.defPt, LIMITS.text) : ''), clips, ...(params.length && { params }), ...(kind === 'skill' && typeof f.hero === 'string' && { hero: f.hero.slice(0, 24) }) })
  }
  return out.filter(f => f.kind !== 'skill' || out.some(h => h.kind === 'hero' && h.key === f.hero))
}

/* ---------- writing ---------- */
/** Times keep more digits, so clips that touch each other still do after they are read back. */
const short = (v: unknown, k = ''): unknown => (typeof v === 'number' ? +v.toFixed(['start', 'duration', 'in', 't'].includes(k) ? 5 : Math.abs(v) <= 4 ? 4 : 2) : Array.isArray(v) ? v.map(x => short(x)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([q, x]) => [q, short(x, q)])) : v)
/** Only what is different from a clip that was just made, because reading puts the rest back. */
function diff(v: Raw, d: Raw): Raw {
  return Object.fromEntries(Object.entries(v).flatMap(([k, x]): [string, unknown][] => {
    const was = d[k]
    if (x === undefined || JSON.stringify(short(x, k)) === JSON.stringify(short(was, k))) return []
    return [[k, x && was && typeof x === 'object' && typeof was === 'object' && !Array.isArray(x) && k !== 'keys' ? diff(x as Raw, was as Raw) : x]]
  }))
}
const slimClip = (c: Clip, s: SceneTemplate) => short({ type: c.type, ...diff(c as unknown as Raw, { ...newClip(c.type, s.project), text: defaultText(), shape: defaultShape(), mask: defaultMask(), chroma: defaultChroma() } as unknown as Raw), ...(c.mask && { mask: diff(c.mask as unknown as Raw, defaultMask() as unknown as Raw) }), ...(c.chroma && { chroma: diff(c.chroma as unknown as Raw, defaultChroma() as unknown as Raw) }) })
export const slimScene = (s: SceneTemplate) => ({
  id: s.id, name: s.name, ...opt('namePt', s.namePt ?? ''), ...opt('author', s.author), ...opt('about', s.about), ...opt('aboutPt', s.aboutPt ?? ''), tag: s.tag,
  project: { kind: s.project.kind, width: s.project.width, height: s.project.height, fps: s.project.fps, background: s.project.background, tracks: s.project.tracks.map(t => ({ kind: t.kind, clips: t.clips.map(c => slimClip(c, s)) })) },
  fields: s.fields.map(({ clips, ...f }) => ({ ...f, ...(clips.length && { clips }) })),
})

/* ---------- pictures ---------- */
export interface ScenePicture { id: string; name: string; type: string; blob: Blob }
/** Says what a picture is and its size from its first bytes, without opening it: a small file can hold an enormous picture. */
export function sniff(b: Uint8Array): { type: string; w: number; h: number } | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), tag = (at: number, n = 4) => String.fromCharCode(...b.subarray(at, at + n)), u24 = (at: number) => b[at] | (b[at + 1] << 8) | (b[at + 2] << 16)
  if (b.length > 24 && v.getUint32(0) === 0x89504e47 && tag(12) === 'IHDR') return { type: 'image/png', w: v.getUint32(16), h: v.getUint32(20) }
  if (b.length > 30 && tag(0) === 'RIFF' && tag(8) === 'WEBP') {
    const k = tag(12)
    if (k === 'VP8X') return { type: 'image/webp', w: u24(24) + 1, h: u24(27) + 1 }
    if (k === 'VP8L') { const n = v.getUint32(21, true); return { type: 'image/webp', w: (n & 0x3fff) + 1, h: ((n >>> 14) & 0x3fff) + 1 } }
    if (k === 'VP8 ') return { type: 'image/webp', w: v.getUint16(26, true) & 0x3fff, h: v.getUint16(28, true) & 0x3fff }
    return null
  }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) for (let i = 2; i + 9 < b.length;) {
    if (b[i] !== 0xff) return null
    const m = b[i + 1]
    if (m === 0xff) { i++; continue }
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { type: 'image/jpeg', w: v.getUint16(i + 7), h: v.getUint16(i + 5) }
    i += 2 + (m === 0x01 || (m >= 0xd0 && m <= 0xd9) ? 0 : v.getUint16(i + 2))
  }
  return null
}
export const goodSize = (p: { w: number; h: number }) => p.w > 0 && p.h > 0 && p.w <= LIMITS.side && p.h <= LIMITS.side
/** The name of a picture comes from its content, so a file cannot pretend to be another picture that is already here. */
export async function pictureId(b: BufferSource) { return `p${[...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].slice(0, 12).map(x => x.toString(16).padStart(2, '0')).join('')}` }

/* ---------- the file ---------- */
export const SCENE_END = '.starscene'
const MAGIC = 'SVSCENE1\n'
export interface OpenedScene { scene: SceneTemplate; pictures: ScenePicture[] }
export function packScene({ scene, pictures }: OpenedScene): Blob {
  const head = new TextEncoder().encode(JSON.stringify({ v: 1, scene: slimScene(scene), pictures: pictures.map(p => ({ id: p.id, name: p.name, type: p.type, size: p.blob.size })) })), len = new DataView(new ArrayBuffer(4)); len.setUint32(0, head.length)
  return new Blob([MAGIC, len.buffer, head, ...pictures.map(p => p.blob)], { type: 'application/octet-stream' })
}
/** Unpacks at most `max` bytes. A few bytes can unpack to gigabytes, so it stops there. */
export async function unsqueeze(b: Blob, format: CompressionFormat, max: number): Promise<Uint8Array<ArrayBuffer>> {
  const reader = b.stream().pipeThrough(new DecompressionStream(format)).getReader() as ReadableStreamDefaultReader<Uint8Array>, parts: Uint8Array[] = []
  let n = 0
  for (;;) {
    const r = await reader.read().catch(() => fail('damaged'))
    if (r.done) break
    n += r.value.length
    if (n > max) { void reader.cancel().catch(() => {}); fail('too-big') }
    parts.push(r.value)
  }
  const out = new Uint8Array(n); let at = 0
  for (const x of parts) { out.set(x, at); at += x.length }
  return out
}
const squeeze = (b: Blob, format: CompressionFormat) => new Response(b.stream().pipeThrough(new CompressionStream(format))).blob()
/** GitHub does not take .starscene files in an issue, but takes .gz. */
export const zipScene = (b: Blob) => squeeze(b, 'gzip')
export async function readSceneFile(file: Blob, lib?: TemplateLibrary): Promise<OpenedScene> {
  if (file.size > LIMITS.file) fail('too-big')
  let b = file, first = new Uint8Array(await b.slice(0, MAGIC.length + 4).arrayBuffer())
  if (first[0] === 0x1f && first[1] === 0x8b) { b = new Blob([await unsqueeze(file, 'gzip', LIMITS.file)]); first = new Uint8Array(await b.slice(0, MAGIC.length + 4).arrayBuffer()) }
  if (new TextDecoder().decode(first.subarray(0, MAGIC.length)) !== MAGIC || first.length < MAGIC.length + 4) fail('not-a-scene')
  const n = new DataView(first.buffer).getUint32(MAGIC.length), from = MAGIC.length + 4
  if (n > LIMITS.json) fail('too-big')
  let head: Raw = {}, pos = from + n
  try { head = obj(JSON.parse(await b.slice(from, pos).text())) } catch { fail('damaged') }
  if (typeof head.v === 'number' && head.v > 1) fail('newer')
  const rows = list(head.pictures).map(obj), pictures: ScenePicture[] = [], ids = new Map<string, string>(); let pixels = 0
  if (rows.length > LIMITS.pictures) fail('too-big')
  for (const r of rows) {
    const size = r.size as number
    if (!Number.isInteger(size) || size <= 0 || pos + size > b.size) fail('damaged')
    if (size > LIMITS.picture) fail('too-big')
    const data = await b.slice(pos, pos + size).arrayBuffer(), is = sniff(new Uint8Array(data)); pos += size
    if (!is || !goodSize(is)) return fail('picture')
    if ((pixels += is.w * is.h) > LIMITS.pixels) fail('too-big')
    const id = await pictureId(data)
    if (typeof r.id === 'string') ids.set(r.id, id)
    if (!pictures.some(p => p.id === id)) pictures.push({ id, name: plain(r.name, 80) || 'Picture', type: is.type, blob: new Blob([data], { type: is.type }) })
  }
  const scene = readScene(renamePictures(head.scene, ids), new Set(pictures.map(p => p.id)), lib), used = new Set(clipsOf(scene.project).map(c => c.asset))
  return { scene, pictures: pictures.filter(p => used.has(`user:${p.id}`)) }
}
/** The same scene with its pictures called by other names. */
export function renamePictures(raw: unknown, ids: Map<string, string>): unknown {
  const r = obj(raw), p = obj(r.project), to = (v: unknown) => (typeof v === 'string' && v.startsWith('user:') ? `user:${ids.get(v.slice(5)) ?? ''}` : v)
  if (!Array.isArray(p.tracks)) return raw
  return { ...r, project: { ...p, tracks: list(p.tracks).map(obj).map(t => ({ ...t, clips: list(t.clips).map(obj).map(c => ({ ...c, ...(c.asset !== undefined && { asset: to(c.asset) }) })) })) }, fields: list(r.fields).map(obj).map(f => (f.kind === 'image' ? { ...f, def: to(f.def) } : f)) }
}

/* ---------- the link ---------- */
/** The scene as text for the part of an address after #, which browsers never send to a server. Null when it is too big for one. */
export async function sceneCode(s: SceneTemplate): Promise<string | null> {
  const b = new Uint8Array(await (await squeeze(new Blob([JSON.stringify(slimScene(s))]), 'deflate-raw')).arrayBuffer())
  let t = ''; for (const x of b) t += String.fromCharCode(x)
  const code = `1${btoa(t).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`
  return code.length > LIMITS.link ? null : code
}
export async function readCode(code: string, lib?: TemplateLibrary): Promise<SceneTemplate> {
  if (code.length > LIMITS.link) fail('too-big')
  if (/^[2-9]/.test(code)) fail('newer')
  if (!/^1[\w-]{8,}$/.test(code)) fail('damaged')
  let b = new Uint8Array(0), raw: unknown
  try { b = Uint8Array.from(atob(code.slice(1).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)) } catch { fail('damaged') }
  const text = new TextDecoder().decode(await unsqueeze(new Blob([b]), 'deflate-raw', LIMITS.linkJson))
  try { raw = JSON.parse(text) } catch { fail('damaged') }
  return readScene(raw, undefined, lib)
}

/* ---------- the gallery ---------- */
/** One line of the list. Its files are gallery/<id>.starscene and gallery/<id>.webp: the list itself never holds an address. */
export interface GalleryEntry { id: string; name: string; namePt?: string; author: string; about: string; aboutPt?: string; tag: SceneTag; kind: 'video' | 'image'; width: number; height: number; seconds: number; asks: SceneField['kind'][]; bytes: number; added: string }
export const galleryEntry = (id: string, s: SceneTemplate, bytes: number, added: string): GalleryEntry => ({ id, name: s.name, ...opt('namePt', s.namePt ?? ''), author: s.author, about: s.about, ...opt('aboutPt', s.aboutPt ?? ''), tag: s.tag, kind: s.project.kind, width: s.project.width, height: s.project.height, seconds: s.project.kind === 'image' ? 0 : +projectDuration(s.project).toFixed(1), asks: FIELD_KINDS.filter(k => s.fields.some(f => f.kind === k)), bytes, added })
export function readGallery(raw: unknown): GalleryEntry[] {
  const seen = new Set<string>(), num = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(0, v)) : 0)
  return list(obj(raw).scenes).slice(0, LIMITS.gallery).map(obj).flatMap((r): GalleryEntry[] => {
    const id = typeof r.id === 'string' && /^[a-z\d][a-z\d-]{0,59}$/.test(r.id) && !seen.has(r.id) ? r.id : ''
    if (!id || !plain(r.name, 80)) return []
    seen.add(id)
    return [{ id, name: plain(r.name, 80), ...opt('namePt', plain(r.namePt, 80)), author: plain(r.author, 60), about: plain(r.about, 200), ...opt('aboutPt', plain(r.aboutPt, 200)), tag: tagOf(r.tag), kind: r.kind === 'image' ? 'image' : 'video', width: num(r.width, 7680) || 1920, height: num(r.height, 7680) || 1080, seconds: num(r.seconds, MAX_SECONDS), asks: FIELD_KINDS.filter(k => list(r.asks).includes(k)), bytes: num(r.bytes, LIMITS.file), added: /^\d{4}-\d\d-\d\d$/.test(String(r.added)) ? String(r.added) : '' }]
  })
}
export const shapeOf = (s: { width: number; height: number }) => (s.width > s.height * 1.1 ? 'wide' : s.height > s.width * 1.1 ? 'tall' : 'square')
