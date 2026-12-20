// Captions: text clips on the CC layer, with the moment each word is said. What people hear and what they read stay together through edits.
import { fixNames, misheard } from './glossary'
import { GOLD, INK, VIOLET } from './palette'
import { addTrack, clamp, clipEnd, findClip, insertClip, isColor, newClip, patchClip, uid } from './ops'
import type { Clip, Project, Said, TextStyle, Track, Word } from './types'

export const LOOKS = ['none', 'color', 'box', 'pop', 'fill', 'show'] as const
const r3 = (v: number) => Math.round(v * 1000) / 1000
const key = (w: string) => w.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]/gu, '')
export const split = (text: string) => text.split(/\s+/).filter(Boolean)

/** Rebuilds the word times of a clip from storage or from an agent. */
export function readSaid(raw: unknown, d?: Said): Said | undefined {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>, fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
  const list = !Array.isArray(o.list) ? d?.list ?? [] : o.list.slice(0, 600).flatMap((x: unknown): Word[] => {
    const w = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>
    if (typeof w.w !== 'string' || !w.w.trim() || !fin(w.t)) return []
    return [{ t: clamp(r3(w.t), -1e5, 1e5), d: fin(w.d) ? clamp(r3(w.d), 0, 600) : 0.3, w: w.w.trim().slice(0, 120), ...(fin(w.p) && { p: clamp(w.p, 0, 1) }), ...(typeof w.was === 'string' && { was: w.was.slice(0, 120) }) }]
  }).sort((a, b) => a.t - b.t)
  if (!list.length) return undefined
  const look = LOOKS.includes(o.look as never) ? (o.look as Said['look']) : d?.look ?? 'color', color = isColor(o.color) && o.color ? o.color : d?.color ?? GOLD
  return { look, color, list, ...((typeof o.rough === 'boolean' ? o.rough : d?.rough) && { rough: true }) }
}

/** How long a word takes to say, more or less. */
const weight = (w: string) => 2 + [...w].length
/** Shares a stretch of time between words, by their length. */
export function share(words: string[], t: number, end: number): { t: number; d: number }[] {
  const all = words.reduce((n, w) => n + weight(w), 0) || 1; let at = t
  return words.map(w => { const d = (Math.max(0, end - t) * weight(w)) / all, o = { t: at, d }; at += d; return o })
}
/** The time of each word of a text, from words whose times are known. Words that are the same keep their time. Words changed by hand share the time of the ones they replaced. */
export function follow(text: string, list: Word[]): { t: number; d: number; p?: number; was?: string }[] {
  const now = split(text), old = list.flatMap(x => { const parts = split(x.w); return parts.length < 2 ? [x] : share(parts, x.t, x.t + x.d).map((q, i) => ({ ...q, w: parts[i], p: x.p, was: i && x.was !== undefined ? '' : x.was })) })
  if (!now.length || !old.length) return now.map(() => ({ t: 0, d: 0 }))
  const a = now.map(key), b = old.map(x => key(x.w)), n = a.length, m = b.length
  if (n === m && a.every((x, i) => x === b[i])) return old.map(({ t, d, p, was }) => ({ t, d, p, was }))
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
  const out: { t: number; d: number; p?: number; was?: string }[] = [], end = (j: number) => old[j].t + old[j].d
  for (let i = 0, j = 0; i < n || j < m;) {
    if (i < n && j < m && a[i] === b[j]) { const { t, d, p, was } = old[j]; out.push({ t, d, p, was }); i++; j++; continue }
    let i2 = i, j2 = j // up to the next word that both have
    while ((i2 < n || j2 < m) && !(i2 < n && j2 < m && a[i2] === b[j2])) { if (i2 < n && (j2 >= m || L[i2 + 1][j2] >= L[i2][j2 + 1])) i2++; else j2++ }
    if (i2 > i) {
      const before = j > 0 ? end(j - 1) : old[0].t, after = j2 < m ? old[j2].t : end(m - 1)
      let from = j2 > j ? old[j].t : before, to = j2 > j ? end(j2 - 1) : after
      if (to - from < 0.06 * (i2 - i) && out.length && j2 === j) { const last = out.at(-1)!; from = last.t + last.d / 2; last.d /= 2; to = Math.max(to, from + last.d) } // a new word between two others takes part of the one before
      out.push(...share(now.slice(i, i2), from, Math.max(from, to)))
    }
    i = i2; j = j2
  }
  return out
}
const memo = new WeakMap<Word[], { text: string; times: ReturnType<typeof follow> }>()
/** The same, remembered, because every frame asks. */
export function timesOf(text: string, s: Said) {
  const had = memo.get(s.list)
  if (had?.text === text) return had.times
  const times = follow(text, s.list); memo.set(s.list, { text, times })
  return times
}
/** Which word is being said at a moment of the clip, or -1 in a pause. `told` counts the words that were already begun. */
export function wordAt(times: { t: number; d: number }[], lt: number): { now: number; told: number } {
  let told = 0; while (told < times.length && times[told].t <= lt + 1e-6) told++
  const last = times[told - 1]
  return { told, now: last && lt < last.t + last.d + 0.35 ? told - 1 : -1 }
}

/* ---------- what is heard ---------- */
export interface Bit { asset: string; /** Seconds of the source at the start of the part. */ from: number; speed: number; gain: number }
/** A part of the timeline with the same sounds from start to end. `at` is its place in the tape, and `rate` how many seconds of tape one second of timeline takes. */
export interface Part { at: number; start: number; end: number; rate: number; bits: Bit[] }
export interface Tape { parts: Part[]; length: number }
const PAUSE = 0.6
const audible = (p: Project, sound: (ref?: string) => boolean) => p.tracks.filter(t => !t.muted).flatMap(t => t.clips.filter(c => (c.type === 'audio' || c.type === 'video') && c.volume > 0 && !c.freeze && sound(c.asset)).map(clip => ({ clip, track: t })))
export const heardClips = (p: Project, sound: (ref?: string) => boolean) => audible(p, sound).map(x => x.clip)
/** The places words can come from: the narration, each layer with sound, or the chosen clips. */
export function sources(p: Project, sound: (ref?: string) => boolean, selection: string[] = []): { id: string; kind: 'voice' | 'clips' | 'track' | 'all'; name: string; clips: string[] }[] {
  const all = audible(p, sound), ids = (l: typeof all) => l.map(x => x.clip.id), voice = all.filter(x => x.clip.voice), picked = all.filter(x => selection.includes(x.clip.id)), tracks = p.tracks.filter(t => all.some(x => x.track === t))
  return [
    ...(picked.length ? [{ id: 'clips', kind: 'clips' as const, name: picked[0].clip.name, clips: ids(picked) }] : []), ...(voice.length ? [{ id: 'voice', kind: 'voice' as const, name: '', clips: ids(voice) }] : []),
    ...tracks.map(t => ({ id: t.id, kind: 'track' as const, name: t.name, clips: ids(all.filter(x => x.track === t)) })), ...(tracks.length > 1 ? [{ id: 'all', kind: 'all' as const, name: '', clips: ids(all) }] : []),
  ]
}
/** Where the person most likely speaks: what they chose, the narration, or a file of their own. The clips of the kit only have the game in them. */
export function likely(p: Project, list: ReturnType<typeof sources>): ReturnType<typeof sources>[number] | undefined {
  const own = new Set(p.tracks.flatMap(t => t.clips.filter(c => c.asset?.startsWith('user:')).map(c => c.id))), mine = (s: { clips: string[] }) => s.clips.some(id => own.has(id))
  return list.find(s => s.kind === 'clips' && mine(s)) ?? list.find(s => s.kind === 'voice') ?? list.find(s => s.kind === 'track' && mine(s)) ?? list[0]
}
/** Puts what is heard of some clips one after the other, at the speed it was recorded, so that slowed or hurried speech can be understood. Silence between them is left out. */
export function makeTape(p: Project, ids: string[], lasts: (ref: string) => number | undefined): Tape {
  const want = new Set(ids), pieces: { a: number; b: number; bit: Bit }[] = []
  for (const c of heardClips(p, () => true)) {
    if (!want.has(c.id) || !c.asset) continue
    const dur = lasts(c.asset)
    for (let t = c.start, n = 0; t < clipEnd(c) - 1e-4 && n < 2000; n++) { // a clip that repeats is heard again each time
      let src = c.in + (t - c.start) * c.speed
      if (dur && c.loop) src %= dur
      if (dur && src >= dur - 1e-3) break
      const b = Math.min(clipEnd(c), dur ? t + (dur - src) / c.speed : Infinity)
      pieces.push({ a: t, b, bit: { asset: c.asset, from: src, speed: c.speed, gain: c.volume } }); t = b
    }
  }
  const cuts = [...new Set(pieces.flatMap(x => [x.a, x.b]))].sort((x, y) => x - y), parts: Part[] = []
  let at = 0
  for (let i = 1; i < cuts.length; i++) {
    const a = cuts[i - 1], b = cuts[i], on = pieces.filter(x => x.a <= a + 1e-6 && x.b >= b - 1e-6)
    if (b - a < 1e-3 || !on.length) continue
    const last = parts.at(-1), rate = on.every(x => x.bit.speed === on[0].bit.speed) ? on[0].bit.speed : 1
    if (last && a - last.end > 1e-3) at += PAUSE
    parts.push({ at, start: a, end: b, rate, bits: on.map(x => ({ ...x.bit, from: x.bit.from + (a - x.a) * x.bit.speed })) })
    at += (b - a) * rate
  }
  return { parts, length: at }
}
/** Brings words from the tape back to the timeline. A word belongs to the part where its middle is, and never leaves it. */
export function toTimeline(tape: Tape, words: { start: number; end: number; text: string; p?: number }[]): Word[] {
  const out: Word[] = []
  for (const w of words) {
    const mid = (w.start + w.end) / 2, part = tape.parts.findLast(x => x.at <= mid) ?? tape.parts[0]
    if (!part) continue
    const put = (s: number) => clamp(part.start + (s - part.at) / part.rate, part.start, part.end), t = Math.max(put(w.start), out.at(-1)?.t ?? 0), e = Math.max(put(w.end), t)
    out.push({ t: r3(t), d: r3(e - t), w: w.text, ...(w.p !== undefined && w.p < 0.5 && { p: Math.round(w.p * 100) / 100 }) })
  }
  return out
}

/* ---------- from words to lines ---------- */
export interface Line { start: number; end: number; text: string; words: Word[] }
export interface Fit { /** Width of a text in one line. */ width: (text: string) => number; room: number; lines: 1 | 2 }
const ENDS = /[.!?…。！？]["'”»)]*$/, SOFT = /[,;:，、]["'”»)]*$/
const said = (w: Word[]) => w.map(x => x.w).join(' ')
/** A text in one line, or in two of about the same length. null when it does not fit. */
export function wrap(text: string, f: Fit): string | null {
  const w = split(text), one = w.join(' ')
  if (f.width(one) <= f.room || w.length < 2) return f.width(one) <= f.room ? one : null
  if (f.lines < 2) return null
  let best: string | null = null, gap = Infinity
  for (let i = 1; i < w.length; i++) { const a = f.width(w.slice(0, i).join(' ')), b = f.width(w.slice(i).join(' ')), g = Math.abs(a - b) + (SOFT.test(w[i - 1]) ? -f.room * 0.12 : 0); if (a <= f.room && b <= f.room && g < gap) { gap = g; best = `${w.slice(0, i).join(' ')}\n${w.slice(i).join(' ')}` } }
  return best
}
/** Breaks words into captions: at pauses and at the end of sentences first, then into pieces of about the same size. */
export function toLines(words: Word[], f: Fit, longest = 5.5, pause = 0.6): Line[] {
  const phrases: Word[][] = []
  words.forEach((w, i) => { const last = words[i - 1]; if (!last || w.t - (last.t + last.d) > pause || ENDS.test(last.w)) phrases.push([]); phrases.at(-1)!.push(w) })
  // "Jump." and "Jump, look" are easier to read with what comes next
  for (let i = phrases.length - 2; i >= 0; i--) { const a = phrases[i], b = phrases[i + 1], gap = b[0].t - (a.at(-1)!.t + a.at(-1)!.d); if ((a.length < 2 || b.length < 2) && gap < 0.35 && b.at(-1)!.t + b.at(-1)!.d - a[0].t < longest && wrap(said([...a, ...b]), f)) phrases.splice(i, 2, [...a, ...b]) }
  const out: Line[] = []
  for (const ph of phrases) {
    const n = ph.length, whole = f.width(said(ph)), cost = new Float64Array(n + 1).fill(Infinity), from = new Int32Array(n + 1); cost[0] = 0
    const ideal = whole / Math.max(1, Math.ceil(whole / (f.room * f.lines * 0.92)))
    for (let e = 1; e <= n; e++) for (let s = e - 1; s >= 0 && e - s <= 40; s--) {
      if (e < n && ph[e].was === '') break // the second word of a corrected name
      const part = ph.slice(s, e), text = said(part), long = ph[e - 1].t + ph[e - 1].d - ph[s].t
      if (part.length > 1 && (long > longest || !wrap(text, f))) break
      const off = (f.width(text) - ideal) / f.room, end = e === n || SOFT.test(ph[e - 1].w) ? 0 : 0.25, c = cost[s] + off * off + end + 0.3 + (part.length === 1 && n > 1 ? 0.5 : 0)
      if (c < cost[e]) { cost[e] = c; from[e] = s }
    }
    const marks: number[] = []; for (let e = n; e > 0; e = from[e]) marks.unshift(from[e])
    marks.forEach((s, i) => { const w = ph.slice(s, marks[i + 1] ?? n), text = said(w); out.push({ start: w[0].t, end: w.at(-1)!.t + w.at(-1)!.d, text: wrap(text, f) ?? text, words: w }) })
  }
  return settle(out)
}
/** A caption stays a little after the last word, and up to the next one when that is near. */
function settle(l: Line[]): Line[] {
  return l.map((x, i) => { const next = l[i + 1]?.start ?? Infinity, want = Math.max(x.end + 0.25, x.start + 0.7); return { ...x, end: r3(Math.max(x.start + 0.05, next - want < 0.25 ? next : want)) } })
}

/* ---------- looks ---------- */
export interface CaptionStyle { id: string; lines: 1 | 2; look: Said['look']; color: string; place: 'low' | 'middle' | 'top' }
type Make = { name: string; namePt: string; look: Said['look']; text: Partial<TextStyle> }
/** Sizes are for a canvas whose shorter side is 1080. */
export const CAPTIONS: Record<string, Make> = {
  clean: { name: 'Clean', namePt: 'Limpa', look: 'color', text: { font: 'Saira', size: 58, weight: 800, upper: false, strokeWidth: 8, lineHeight: 1.1 } },
  brush: { name: 'Brush', namePt: 'Impacto', look: 'color', text: { font: 'Teko', size: 84, weight: 700, italic: true, upper: true, bg: '#000000', bgShape: 'slant', bgPad: 20, perLine: true, lineHeight: 1.02 } },
  gold: { name: 'Gold tag', namePt: 'Etiqueta dourada', look: 'color', text: { font: 'Teko', size: 80, weight: 700, italic: true, upper: true, color: INK, bg: GOLD, bgShape: 'slant', bgPad: 20, perLine: true, lineHeight: 1.02 } },
  block: { name: 'Word block', namePt: 'Bloco na palavra', look: 'box', text: { font: 'Teko', size: 96, weight: 700, upper: true, strokeWidth: 9, lineHeight: 1.05 } },
  punch: { name: 'Punch', namePt: 'Destaque', look: 'pop', text: { font: 'Teko', size: 128, weight: 700, upper: true, strokeWidth: 12, lineHeight: 0.98 } },
}
export const firstColor = (id: string, brand = '') => brand && !(id === 'gold' && near(brand, GOLD)) ? brand : id === 'gold' || id === 'block' ? VIOLET : GOLD
const rgb = (c: string) => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)), near = (a: string, b: string) => rgb(a).every((v, i) => Math.abs(v - rgb(b)[i]) < 40)
/** Dark words on a light colour, and white ones on a dark colour. */
export const inkOn = (c: string) => { const [r, g, b] = /^#[0-9a-f]{6}/i.test(c) ? rgb(c) : [255, 255, 255]; return r * 0.299 + g * 0.587 + b * 0.114 > 150 ? INK : '#ffffff' }
/** The box and the words of a caption. In a tall video it keeps clear of what the apps draw below and on the right. */
export function captionBox(p: Pick<Project, 'width' | 'height'>, s: CaptionStyle): { w: number; y: number; text: TextStyle; room: number } {
  const u = Math.min(p.width, p.height) / 1080, tall = p.height > p.width * 1.1, t = (CAPTIONS[s.id] ?? CAPTIONS.clean).text, w = p.width * (tall ? 0.76 : 0.86), y = p.height * (s.place === 'top' ? (tall ? 0.18 : 0.14) : s.place === 'middle' ? 0.5 : tall ? 0.68 : 0.86)
  const d = newClip('text', p).text!, text: TextStyle = { ...d, ...t, size: (t.size ?? 58) * u, strokeWidth: (t.strokeWidth ?? 0) * u, bgPad: (t.bgPad ?? 24) * u, text: '' }
  return { w, y, text, room: w - (text.bgShape === 'none' ? 0 : 2 * text.bgPad + text.size * 0.4) }
}
export type Wide = (t: TextStyle, text: string) => number
/** Without a canvas to measure with, letters are about this wide. */
export const guess: Wide = (t, text) => [...text].length * t.size * ({ Teko: 0.4, Orbitron: 0.8, Saira: 0.58, Impact: 0.5, Arial: 0.55 }[t.font]) * (t.upper ? 1.08 : 1)
/** More room between words when the current one grows or has a box. */
const gapFor = (look: Said['look'], size: number) => (look === 'box' || look === 'pop' ? size * 0.14 : 0)
export const gapOf = (c: Clip) => (c.said ? gapFor(c.said.look, c.text!.size) : 0)
const fitOf = (b: ReturnType<typeof captionBox>, s: CaptionStyle, wide: Wide): Fit => ({ width: t => wide(b.text, t) + (t.split(' ').length - 1) * gapFor(s.look, b.text.size), room: b.room, lines: s.lines })

/* ---------- on the timeline ---------- */
export const isCaptions = (t: Track) => t.kind === 'visual' && /^CC\b/i.test(t.name)
/** The caption layer that is worked on: the one asked for, or the topmost. */
export const captionTrack = (p: Project, id?: string) => p.tracks.filter(isCaptions).findLast(t => (id ? t.id === id : t.clips.some(c => c.type === 'text'))) ?? (id ? undefined : p.tracks.findLast(isCaptions))
const label = (text: string) => text.replace(/\s+/g, ' ').slice(0, 40) || 'text'
function captionClip(p: Project, l: Line, s: CaptionStyle, b: ReturnType<typeof captionBox>, rough: boolean): Clip {
  return patchClip(newClip('text', p, { name: label(l.text) }), { start: l.start, duration: l.end - l.start, w: b.w, y: b.y, text: { ...b.text, text: l.text }, said: { look: s.look, color: s.color, rough, list: l.words.map(w => ({ ...w, t: w.t - l.start })) } })
}
/** Writes words as captions. `replace` takes the captions that are already on the layer from the first to the last new word. */
export function placeWords(p: Project, words: Word[], s: CaptionStyle, o: { wide?: Wide; replace?: boolean; track?: string; rough?: [number, number][] } = {}): string[] {
  const b = captionBox(p, s), lines = toLines(words, fitOf(b, s, o.wide ?? guess))
  if (!lines.length) return []
  let t = o.replace ? captionTrack(p, o.track) : undefined
  if (t?.locked) t = undefined
  const [a, z] = [lines[0].start, lines.at(-1)!.end]
  if (t) t.clips = t.clips.filter(c => clipEnd(c) <= a + 1e-3 || c.start >= z - 1e-3)
  t ??= addTrack(p, 'visual', 'CC')
  const on = t.id
  return lines.map(l => insertClip(p, captionClip(p, l, s, b, !!o.rough?.some(r => l.start < r[1] && l.end > r[0])), on).id)
}
export interface Caption { id: string; start: number; end: number; text: string; words: (Word & { known: boolean })[]; rough: boolean; timed: boolean }
/** The captions of a layer, as lines to read and correct. The times of the words are in timeline seconds. */
export function readCaptions(p: Project, track?: string): Caption[] {
  return (captionTrack(p, track)?.clips ?? []).filter(c => c.type === 'text').map(c => ({ id: c.id, start: c.start, end: clipEnd(c), text: c.text!.text, words: spokenIn(c).map(w => ({ ...w, known: !!c.said })), rough: !!c.said?.rough, timed: !!c.said }))
}
/** The words of a caption with their times. Without recorded times they share the time of the clip. */
export function spokenIn(c: Clip): Word[] {
  const w = split(c.text!.text), times: { t: number; d: number; p?: number; was?: string }[] = c.said ? follow(c.text!.text, c.said.list) : share(w, 0, c.duration)
  return w.map((x, i) => ({ ...times[i], t: r3(c.start + times[i].t), d: r3(times[i].d), w: x })).map(x => { const o = { ...x }; if (o.p === undefined) delete o.p; if (o.was === undefined) delete o.was; return o })
}
const keepSaid = (c: Clip, list: Word[], from: Said | undefined) => { if (from) c.said = { ...from, list: list.map(w => ({ ...w, t: r3(w.t - c.start) })) } }
const caption = (p: Project, id: string) => { const f = findClip(p, id); return f && f.clip.type === 'text' && !f.track.locked ? f : undefined }
/** Writes the words of one caption again. The other words keep their time. */
export function rewrite(p: Project, id: string, text: string): boolean {
  const f = caption(p, id); if (!f) return false
  f.clip.text!.text = text.slice(0, 4000); f.clip.name = label(text)
  return true
}
/** Puts other words in the place of some, without touching the rest of the text. */
function swap(c: Clip, at: number, count: number, put: Word[]) {
  const list = spokenIn(c), all = [...c.text!.text.matchAll(/\S+/g)], a = all[at], z = all[at + count - 1]
  if (!a || !z || !put.length) return
  c.text!.text = c.text!.text.slice(0, a.index) + said(put) + c.text!.text.slice(z.index + z[0].length); c.name = label(c.text!.text)
  const next = [...list.slice(0, at), ...put, ...list.slice(at + count)]
  c.said = { look: 'none', color: GOLD, rough: !c.said, ...c.said, list: next.map(w => ({ ...w, t: r3(w.t - c.start) })) }
  if (!c.said.rough) delete c.said.rough
}
/** How many words a corrected name has. It begins at a word with `was`, and the others have an empty one. */
export const fixedRun = (words: Word[], at: number) => { if (!words[at]?.was) return 0; let n = 1; while (words[at + n]?.was === '') n++; return n }
/** Brings back what was heard before a name was corrected. */
export function unfix(p: Project, id: string, at: number): boolean {
  const f = caption(p, id), words = f ? spokenIn(f.clip) : [], n = fixedRun(words, at)
  if (!f || !n) return false
  const old = split(words[at].was!), end = words[at + n - 1].t + words[at + n - 1].d
  swap(f.clip, at, n, share(old, words[at].t, end).map((q, i) => ({ ...q, w: old[i] })))
  return true
}
/** Corrects names in captions that are already there. Returns how many. */
export function fixCaptions(p: Project, names: string[], track?: string): number {
  const t = captionTrack(p, track); let n = 0
  for (const c of t && !t.locked ? t.clips : []) {
    if (c.type !== 'text') continue
    for (const f of misheard(spokenIn(c), names).reverse()) { swap(c, f.at, f.count, fixNames(spokenIn(c).slice(f.at, f.at + f.count), [{ ...f, at: 0 }])); n++ }
  }
  return n
}
/** Cuts a caption in two before one of its words. Returns the new one. */
export function splitCaption(p: Project, id: string, before: number): string | null {
  const f = caption(p, id); if (!f) return null
  const c = f.clip, words = spokenIn(c), end = clipEnd(c)
  if (!Number.isInteger(before) || before < 1 || before >= words.length) return null
  const at = clamp(words[before].t, c.start + 0.05, end - 0.05), was = c.said
  if (end - c.start < 0.12) return null
  const next: Clip = { ...(JSON.parse(JSON.stringify(c)) as Clip), id: uid('c'), start: at, duration: end - at }
  c.duration = at - c.start; c.animOut = { ...c.animOut, type: 'none' }; next.animIn = { ...next.animIn, type: 'none' }; next.transition = { ...next.transition, type: 'none' }
  for (const [x, w] of [[c, words.slice(0, before)], [next, words.slice(before)]] as const) { x.text!.text = said(w); x.name = label(said(w)); keepSaid(x, w, was) }
  f.track.clips.splice(f.index + 1, 0, next)
  return next.id
}
/** Joins a caption with the one after it. */
export function joinCaption(p: Project, id: string): boolean {
  const f = caption(p, id), next = f?.track.clips[f.index + 1]
  if (!f || next?.type !== 'text') return false
  const c = f.clip, words = [...spokenIn(c), ...spokenIn(next)], was = c.said ?? next.said
  c.duration = clipEnd(next) - c.start; c.text!.text = said(words); c.name = label(said(words)); keepSaid(c, words, was); c.animOut = next.animOut
  f.track.clips.splice(f.index + 1, 1)
  return true
}
/** Moves captions in time, all of them or from one on. They keep their order and do not go before zero or over the one before. */
export function shiftCaptions(p: Project, by: number, o: { track?: string; from?: string } = {}): number {
  const t = captionTrack(p, o.track); if (!t || t.locked) return 0
  const i = o.from ? t.clips.findIndex(c => c.id === o.from) : 0, move = i < 0 ? [] : t.clips.slice(i)
  if (!move.length) return 0
  const d = Math.max(by, (i > 0 ? clipEnd(t.clips[i - 1]) : 0) - move[0].start)
  for (const c of move) c.start += d
  return d
}
/** Changes how the current word stands out, the colour or the place, without touching words or lines. */
export function recolor(p: Project, s: CaptionStyle, track?: string) {
  const t = captionTrack(p, track), { y } = captionBox(p, s)
  for (const c of t && !t.locked ? t.clips : []) if (c.type === 'text') { c.y = y; c.said = c.said ? { ...c.said, look: s.look, color: s.color } : { look: s.look, color: s.color, rough: true, list: spokenIn(c).map(w => ({ ...w, t: r3(w.t - c.start) })) } }
}
/** Changes when a caption starts or ends. The words stay where they were said. */
export function timeCaption(p: Project, id: string, start: number, end: number): boolean {
  const f = caption(p, id); if (!f || !(end > start)) return false
  const a = f.track.clips[f.index - 1], b = f.track.clips[f.index + 1], s = Math.max(start, a ? clipEnd(a) : 0), e = Math.min(end, b?.start ?? Infinity)
  if (e - s < 0.05) return false
  f.clip.said?.list.forEach(w => { w.t -= s - f.clip.start })
  f.clip.start = s; f.clip.duration = e - s
  return true
}
/** Gives every caption of a layer a look, and breaks the lines again for it. Words corrected by hand stay. */
export function restyle(p: Project, s: CaptionStyle, o: { wide?: Wide; track?: string } = {}): string[] {
  const t = captionTrack(p, o.track); if (!t || t.locked) return []
  const texts = t.clips.filter(c => c.type === 'text'), words = texts.flatMap(spokenIn), rough = texts.filter(c => !c.said || c.said.rough).map(c => [c.start, clipEnd(c)] as [number, number])
  t.clips = t.clips.filter(c => c.type !== 'text')
  const b = captionBox(p, s), on = t.id
  return toLines(words, fitOf(b, s, o.wide ?? guess)).map(l => insertClip(p, captionClip(p, l, s, b, rough.some(r => l.start < r[1] && l.end > r[0])), on).id)
}
export function toSrt(list: { start: number; end: number; text: string }[]): string {
  const time = (s: number) => { const ms = Math.round(Math.max(0, s) * 1000), two = (v: number) => String(Math.floor(v)).padStart(2, '0'); return `${two(ms / 3600000)}:${two((ms / 60000) % 60)}:${two((ms / 1000) % 60)},${String(ms % 1000).padStart(3, '0')}` }
  return list.filter(l => l.text.trim()).map((l, i) => `${i + 1}\n${time(l.start)} --> ${time(l.end)}\n${l.text.trim().replace(/\n{2,}/g, '\n')}\n`).join('\n')
}
