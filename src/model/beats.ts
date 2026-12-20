// The beats of the music on the timeline, and the cuts that land on them.
import { SURE, gridTimes, type Heard } from '../engine/beats'
import { MIN_DUR, clamp, clipEnd, findClip, projectDuration } from './ops'
import { mainTrack } from './marks'
import type { Clip, Project, Tempo, Track } from './types'

export const MIN_BPM = 20, MAX_BPM = 400
/** The beats of one sound, in seconds of the source. `bar` is the first strong one; every fourth from there is strong too. */
export interface Grid { bpm: number; times: number[]; bar: number; at: number; steady: boolean; mine: boolean }
/** What a project knows about a clip's sound. Nothing when it has no sound, or while it was not heard yet. */
export type Sound = (c: Clip) => { grid?: Grid; duration: number } | undefined
export interface BeatAt { t: number; strong: boolean; track: string }

/** A tempo given by the person wins. Without one, the beat that was heard counts only when it is clear. `always` shows an unclear one too. */
export function gridOf(h: Heard | undefined, own?: Tempo, always = false): Grid | undefined {
  if (!h || own?.bpm === 0) return
  const b = h.beat, heard = b.times.length > 1
  if (own && !(own.follow && heard)) {
    const bpm = clamp(own.bpm, MIN_BPM, MAX_BPM), times = gridTimes(bpm, own.at, h.duration), p = 60 / bpm
    return { bpm, times, bar: ((Math.round((own.at - times[0]) / p) % 4) + 4) % 4, at: own.at, steady: true, mine: true }
  }
  if (!heard || (!own && !always && b.sure < SURE)) return
  let times = b.times, bpm = b.bpm
  if (own) { // music that speeds up and slows down keeps its own beats, twice as many or half of them, a little earlier or later
    for (; own.bpm > bpm * 1.5 && bpm < MAX_BPM; bpm *= 2) times = times.flatMap((t, i) => (i + 1 < times.length ? [t, (t + times[i + 1]) / 2] : [t]))
    const near = (l: number[]) => l.reduce((m, t, i) => (Math.abs(t - own.at) < Math.abs(l[m] - own.at) ? i : m), 0)
    for (; own.bpm < bpm / 1.5 && times.length > 3; bpm /= 2) { const k = near(times) % 2; times = times.filter((_, i) => i % 2 === k) }
    const i = near(times), by = own.at - times[i]
    return { bpm, times: times.map(t => t + by).filter(t => t >= 0 && t <= h.duration), bar: i % 4, at: own.at, steady: false, mine: true }
  }
  return { bpm, times, bar: b.bar, at: times[b.bar] ?? times[0], steady: b.steady, mine: false }
}
/** What to save when the person starts to correct the beat that was heard. */
export const tempoOf = (g: Grid): Tempo => ({ bpm: g.bpm, at: g.at, ...(!g.steady && { follow: true }) })
const firstFrom = (l: number[], v: number) => { let a = 0, b = l.length; while (a < b) { const m = (a + b) >> 1; if (l[m] < v) a = m + 1; else b = m } return a }

/** The beats of a sound where they are heard on the timeline: after the trim, the speed and the repeats of its clip. */
export function clipBeats(c: Clip, g: Grid, srcDur: number, from = c.start, to = clipEnd(c)): { t: number; strong: boolean }[] {
  const out: { t: number; strong: boolean }[] = [], a = Math.max(from, c.start), b = Math.min(to, clipEnd(c)), src = (t: number) => c.in + (t - c.start) * c.speed
  if (b < a || !g.times.length || !(srcDur > 0)) return out
  for (let lap = c.loop ? Math.floor(src(a) / srcDur) : 0; lap * srcDur < src(b) && out.length < 50000; lap++) {
    const base = lap * srcDur
    for (let i = firstFrom(g.times, src(a) - base - 1e-6); i < g.times.length && g.times[i] < srcDur && g.times[i] + base <= src(b) + 1e-6; i++) out.push({ t: c.start + (g.times[i] + base - c.in) / c.speed, strong: (i - g.bar) % 4 === 0 })
    if (!c.loop) break
  }
  return out
}
/** The sounds a person could be hearing the beat from, the leading one first: music files before videos, longer before shorter. */
export const beatClips = (p: Project, skip: string[] = []): { c: Clip; t: Track }[] => p.tracks.filter(t => !t.muted).flatMap(t => t.clips.filter(c => (c.type === 'audio' || c.type === 'video') && c.volume > 0 && !c.voice && !c.freeze && !skip.includes(c.id)).map(c => ({ c, t })))
  .sort((a, b) => +(b.c.type === 'audio') - +(a.c.type === 'audio') || b.c.duration - a.c.duration)
/** Every beat of the timeline. Where two sounds play together only the leading one counts, so there is one beat to follow. */
export function projectBeats(p: Project, sound: Sound, skip: string[] = [], keep: (t: Track) => boolean = () => true): BeatAt[] {
  const taken: [number, number][] = [], out: BeatAt[] = []
  for (const { c, t } of beatClips(p, skip)) {
    const s = keep(t) ? sound(c) : undefined
    if (!s?.grid) continue
    out.push(...clipBeats(c, s.grid, s.duration).filter(b => !taken.some(([x, y]) => b.t >= x - 1e-6 && b.t < y - 1e-6)).map(b => ({ ...b, track: t.id })))
    taken.push([c.start, clipEnd(c)])
  }
  return out.sort((a, b) => a.t - b.t)
}
/** The closest beat, and how far the beats around it are from each other. */
export function nearBeat<T extends { t: number }>(beats: T[], t: number): { beat: T; gap: number } | undefined {
  if (!beats.length) return
  let a = 0, b = beats.length; while (a < b) { const m = (a + b) >> 1; if (beats[m].t < t) a = m + 1; else b = m }
  const i = a > 0 && (a === beats.length || t - beats[a - 1].t <= beats[a].t - t) ? a - 1 : a, gaps = [beats[i].t - (beats[i - 1]?.t ?? -Infinity), (beats[i + 1]?.t ?? Infinity) - beats[i].t]
  return { beat: beats[i], gap: Math.min(...gaps) }
}

/** A place in the bar for every beat: 0, 4, 8 and so on are strong ones. */
function count(beats: BeatAt[]): (BeatAt & { n: number })[] {
  const s = beats.findIndex(b => b.strong); let n = s < 0 ? 0 : 8 - (s % 8)
  return beats.map((b, i) => { if (i) n++; if (b.strong && n % 4) n += 4 - (n % 4); return { ...b, n } })
}

export interface CutOptions { every: number; /** Every clip gets the same number of beats. Otherwise each one stays close to the length it has. */ even?: boolean }
export interface CutResult { clips: number; onBeat: number; /** Clips without enough footage to reach a beat. */ short: number }
/** How long a clip can get before its footage ends. */
const footage = (c: Clip, srcDur?: number) => ((c.type === 'video' || c.type === 'audio') && !c.loop && !c.freeze ? (srcDur ? Math.max(0, (srcDur - c.in) / c.speed) : c.duration) : Infinity)
/** Puts clips of one layer one after the other, each one ending on a beat. Only the end of a clip changes, and never past its footage. */
export function cutOnBeat(p: Project, ids: string[], all: BeatAt[], o: CutOptions, srcDur: (c: Clip) => number | undefined): CutResult {
  const out: CutResult = { clips: 0, onBeat: 0, short: 0 }, f = (t: number) => Math.round(t * p.fps) / p.fps, beats = count(all).map(b => ({ ...b, t: f(b.t) })), every = Math.max(1, Math.round(o.every))
  if (beats.length < 2) return out
  const gaps = beats.slice(1).map((b, i) => b.t - beats[i].t).filter(g => g > 0).sort((a, b) => a - b), beat = gaps[gaps.length >> 1] ?? 0.5, least = Math.max(MIN_DUR, Math.min(0.15, beat / 2))
  const on = (t: number) => Math.abs((nearBeat(beats, t)?.beat.t ?? Infinity) - t) < 1e-4
  for (const track of p.tracks) {
    if (track.locked) continue
    for (let i = 0; i < track.clips.length; i++) {
      if (!ids.includes(track.clips[i].id)) continue
      let z = i; while (z + 1 < track.clips.length && ids.includes(track.clips[z + 1].id)) z++
      const run = track.clips.slice(i, z + 1), prev = track.clips[i - 1], rest = track.clips.slice(z + 1), end = clipEnd(run[run.length - 1]), joined = rest[0] && rest[0].start - end < 0.01
      // the first one moves to the closest beat, unless it opens the video
      let at = run[0].start; const floor = prev ? clipEnd(prev) : 0
      if (at > 1e-6) { const near = [...beats].filter(b => b.t >= floor - 1e-6).sort((a, b) => Math.abs(a.t - at) - Math.abs(b.t - at))[0]; if (near && Math.abs(near.t - at) <= beat) at = Math.max(near.t, floor) }
      for (const c of run) {
        const max = footage(c, srcDur(c)), aim = at + (o.even ? every * beat : c.duration), room = beats.filter(b => b.t >= at + least && b.t <= at + max + 1e-6)
        const best = (l: typeof beats) => l.reduce<(typeof beats)[0] | undefined>((m, b) => (!m || Math.abs(b.t - aim) < Math.abs(m.t - aim) - 1e-6 ? b : m), undefined)
        // the right beat of the bar first, then any beat the footage reaches. After the last beat there is nothing to land on
        const main = best(room.filter(b => b.n % every === 0)), to = aim > beats.at(-1)!.t + beat / 2 ? undefined : main && Math.abs(main.t - aim) <= (every * beat) / 2 + 2 / p.fps ? main.t : best(room)?.t
        c.start = at; c.duration = Math.max(MIN_DUR, to === undefined ? Math.min(aim - at, max) : to - at)
        at = clipEnd(c); out.clips++
        if (on(at)) out.onBeat++; else if (aim <= beats.at(-1)!.t + beat / 2) out.short++
      }
      const by = joined ? at - end : rest[0] ? Math.max(0, at - rest[0].start) : 0
      for (const c of rest) c.start = Math.max(0, c.start + by)
      i = z
    }
  }
  return out
}
/** The layer and the clips that "Cut on the beat" works on: the picked clips of a layer when there are two or more, or everything on it. */
export function cutTarget(p: Project, selection: string[], track?: string): { track: Track; ids: string[]; picked: boolean } | undefined {
  const picked = (t: Track) => t.clips.filter(c => selection.includes(c.id)).map(c => c.id), open = p.tracks.filter(t => t.kind === 'visual' && !t.locked && t.clips.length)
  const most = open.reduce<Track | undefined>((b, t) => (picked(t).length > (b ? picked(b).length : 1) ? t : b), undefined), main = mainTrack(p), t = open.find(t => t.id === track) ?? most ?? open.find(t => t === main) ?? open[0]
  if (!t) return
  const some = picked(t)
  return some.length > 1 ? { track: t, ids: some, picked: true } : { track: t, ids: t.clips.map(c => c.id), picked: false }
}

/** Rounds the pieces of a highlight cut to the beat. When the music is cut too, each piece starts and ends on a beat, so the rhythm goes on.
 * When the music stays whole, it is the new cuts that have to meet its beats. */
export function beatRanges(p: Project, ranges: [number, number][], sound: Sound, cut: string[]): [number, number][] {
  const dur = projectDuration(p), f = (t: number) => Math.round(t * p.fps) / p.fps, stays = projectBeats(p, sound, [], t => !cut.includes(t.id) || t.locked)
  if (stays.length > 1) {
    let len = 0
    return ranges.map(([a, b], i) => {
      const lo = i ? ranges[i - 1][1] : 0, hi = ranges[i + 1]?.[0] ?? dur, want = len + b - a, near = nearBeat(stays, want)
      let x = a, y = b
      if (near && Math.abs(near.beat.t - want) <= 2) {
        const by = (t: number) => f(t) - want, fits = (d: number) => b + d <= hi + 1e-6 && b + d - a > 0.2
        const before = stays.filter(s => s.t < want).at(-1)
        if (fits(by(near.beat.t))) y = b + by(near.beat.t)
        else if (by(near.beat.t) > 0 && a - by(near.beat.t) >= lo - 1e-6) x = a - by(near.beat.t)
        else if (before && fits(by(before.t))) y = b + by(before.t)
      }
      len += y - x
      return [x, y]
    })
  }
  const moves = projectBeats(p, sound, [], t => cut.includes(t.id) && !t.locked), marks = (p.marks ?? []).map(m => m.t)
  if (moves.length < 2) return ranges
  return ranges.map(([a, b]): [number, number] => {
    const on = (t: number, ok: (t: number) => boolean) => { const l = moves.filter(m => ok(f(m.t)) && Math.abs(m.t - t) <= 2).sort((x, y) => Math.abs(x.t - t) - Math.abs(y.t - t))[0]; return l ? f(l.t) : t }
    const inside = marks.filter(m => m >= a - 1e-6 && m <= b + 1e-6), x = a <= 1e-6 ? a : on(a, t => t <= (inside[0] ?? b)), y = b >= dur - 1e-6 ? b : on(b, t => t > x + 0.2 && t >= (inside.at(-1) ?? a))
    return [x, y]
  }).reduce<[number, number][]>((l, [a, b]) => { const z = l.at(-1); if (z && a <= z[1] + 1e-6) z[1] = Math.max(z[1], b); else l.push([a, b]); return l }, [])
}
/** A tempo from taps, in seconds. The line through all of them is steadier than the gaps between them. */
export function tapped(times: number[]): { bpm: number; at: number } | undefined {
  const n = times.length
  if (n < 4) return
  const gaps = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b), mid = gaps[gaps.length >> 1]
  if (!(mid > 0.1 && mid < 3.1)) return
  let i = 0, x = 0, y = 0, xx = 0, xy = 0; const at: number[] = [0] // a tap that was missed still counts as a beat
  for (let k = 1; k < n; k++) at.push((i += Math.max(1, Math.round((times[k] - times[k - 1]) / mid))))
  at.forEach((i, k) => { x += i; y += times[k]; xx += i * i; xy += i * times[k] })
  const p = (n * xy - x * y) / (n * xx - x * x)
  return { bpm: clamp(60 / p, MIN_BPM, MAX_BPM), at: (y - p * x) / n }
}
export const setTempo = (p: Project, ref: string, t: Tempo | undefined) => { if (t) (p.tempo ??= {})[ref] = t; else if (p.tempo) { delete p.tempo[ref]; if (!Object.keys(p.tempo).length) delete p.tempo } }
export const soundRef = (p: Project, id: string) => { const c = findClip(p, id)?.clip; return c && (c.type === 'audio' || c.type === 'video') ? c.asset : undefined }
