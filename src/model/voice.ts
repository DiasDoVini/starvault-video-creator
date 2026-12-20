// Narration: where somebody talks, and how far everything else goes down meanwhile. The preview and the export both use this curve.
import { addTrack, clipEnd, insertClip, isFree, removeClips } from './ops'
import type { Clip, Project } from './types'

export type Point = { t: number; v: number }
export type SoundOf = (ref?: string) => { peaks?: number[]; duration?: number } | undefined
/** How much other sounds go down when the project does not say: 0 leaves them alone, 1 silences them. */
export const DUCK = 0.7
/** Goes down just before the voice, stays down through short pauses and comes back slowly. */
const DOWN = 0.15, UP = 0.6, PAUSE = 1

/** The parts of the timeline where a narration has voice, in order and without overlaps. */
export function voiceSpans(p: Project, soundOf: SoundOf): [number, number][] {
  const out: [number, number][] = []
  for (const c of p.tracks.filter(t => !t.muted).flatMap(t => t.clips)) {
    if (!c.voice || c.freeze || c.volume <= 0) continue
    const s = soundOf(c.asset), peaks = s?.peaks, dur = s?.duration
    if (!peaks?.length || !dur) { if (s) out.push([c.start, clipEnd(c)]); continue } // no loudness stored, so the whole clip counts
    const top = Math.max(...peaks), floor = Math.max(0.02, top * 0.12), step = dur / peaks.length
    for (let i = Math.floor(c.in / step); ; i++) {
      const a = c.start + (i * step - c.in) / c.speed
      if (a >= clipEnd(c) - 1e-6 || (!c.loop && i >= peaks.length)) break
      if (peaks[i % peaks.length] >= floor) out.push([Math.max(c.start, a), Math.min(clipEnd(c), a + step / c.speed)])
    }
  }
  return out.sort((a, b) => a[0] - b[0]).reduce<[number, number][]>((l, [a, b]) => { const z = l.at(-1); if (z && a - z[1] < PAUSE) z[1] = Math.max(z[1], b); else l.push([a, b]); return l }, [])
}
/** Volume of every sound that is not a narration, as straight lines between points. Empty when nothing changes. */
export function duckCurve(p: Project, soundOf: SoundOf): Point[] {
  const low = 1 - (p.duck ?? DUCK)
  return low >= 1 ? [] : voiceSpans(p, soundOf).flatMap(([a, b]) => [{ t: a - DOWN, v: 1 }, { t: a, v: low }, { t: b, v: low }, { t: b + UP, v: 1 }])
}
export function levelAt(curve: Point[], t: number): number {
  if (!curve.length || t <= curve[0].t) return 1
  let i = 0, j = curve.length - 1
  if (t >= curve[j].t) return 1
  while (j - i > 1) { const m = (i + j) >> 1; if (curve[m].t <= t) i = m; else j = m }
  const a = curve[i], b = curve[j]
  return a.v + ((b.v - a.v) * (t - a.t)) / (b.t - a.t || 1)
}

/** Puts a recording exactly at its own time, on a layer that only has narration. A new take replaces the old one. */
export function placeVoice(p: Project, clip: Clip, name: string, old?: string): string {
  if (old) removeClips(p, [old])
  const own = p.tracks.find(t => t.kind === 'audio' && !t.locked && !t.muted && (t.clips.length ? t.clips.every(c => c.voice) : t.name === name) && isFree(t, clip.start, clip.duration))
  return insertClip(p, { ...clip, voice: true }, (own ?? addTrack(p, 'audio', name)).id).id
}
