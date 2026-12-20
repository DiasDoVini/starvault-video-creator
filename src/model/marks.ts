// Marked moments, and the highlight cut that keeps only what is around them.
import { MIN_DUR, clamp, clipEnd, leaveBoard, pace, projectDuration, shiftKeys, structuredCloneSafe, uid } from './ops'
import type { Clip, Project, Track } from './types'

const sort = (p: Project) => p.marks!.sort((a, b) => a.t - b.t)
export const addMark = (p: Project, t: number) => { const m = { id: uid('k'), t: clamp(t, 0, projectDuration(p)) }; (p.marks ??= []).push(m); sort(p); return m.id }
export const removeMark = (p: Project, id: string) => { p.marks = (p.marks ?? []).filter(m => m.id !== id) }
export function moveMark(p: Project, id: string, t: number) { const m = p.marks?.find(m => m.id === id); if (m) { m.t = clamp(t, 0, projectDuration(p)); sort(p) } }
export const nearMark = (p: Project, t: number, within: number) => p.marks?.filter(m => Math.abs(m.t - t) <= within).sort((a, b) => Math.abs(a.t - t) - Math.abs(b.t - t))[0]

/** What stays: the seconds around each mark, on whole frames, with overlaps joined. */
export function highlightRanges(p: Project, before: number, after: number): [number, number][] {
  const dur = projectDuration(p), f = (t: number) => Math.round(t * p.fps) / p.fps
  return (p.marks ?? []).map(m => [Math.max(0, f(m.t - before)), Math.min(dur, f(m.t + after))] as [number, number]).filter(([a, b]) => b - a >= 1 / p.fps).sort((a, b) => a[0] - b[0])
    .reduce<[number, number][]>((l, [a, b]) => { const z = l.at(-1); if (z && a <= z[1] + 1e-6) z[1] = Math.max(z[1], b); else l.push([a, b]); return l }, [])
}
/** The layer the cut is about: the unlocked one with the most video, or with the most of anything. */
export function mainTrack(p: Project): Track | undefined {
  const size = (t: Track, video: boolean) => t.clips.reduce((n, c) => n + (!video || c.type === 'video' ? c.duration : 0), 0), open = p.tracks.filter(t => !t.locked && t.clips.length)
  const best = (l: Track[], video: boolean) => l.reduce<Track | undefined>((b, t) => (size(t, video) > (b ? size(b, video) : 0) ? t : b), undefined)
  return best(open.filter(t => t.kind === 'visual'), true) ?? best(open.filter(t => t.kind === 'visual'), false) ?? best(open, false)
}
/** Other layers that have something on them. The person decides which of them are cut too. */
export const otherTracks = (p: Project) => { const main = mainTrack(p); return p.tracks.filter(t => t.clips.length && !t.locked && t !== main) }

/** The part of a clip between two timeline times, still at its old place. */
function slice(c: Clip, a: number, b: number): Clip | null {
  const from = Math.max(a, c.start), to = Math.min(b, clipEnd(c)), cut = from - c.start
  if (to - from < MIN_DUR - 1e-6) return null
  const n = structuredCloneSafe(c)
  n.start = from; n.duration = to - from
  if (cut > 1e-4) { n.in = c.in + cut * pace(c); n.keys = shiftKeys(c.keys, cut); n.fadeIn = 0; n.animIn.type = 'none'; n.transition.type = 'none'; if (n.shape?.route) n.shape.route.delay -= cut; n.said?.list.forEach(w => { w.t -= cut }) }
  if (clipEnd(c) - to > 1e-4) { if (n.text) n.text.after = (n.text.after ?? 0) + clipEnd(c) - to; n.fadeOut = 0; n.animOut.type = 'none' }
  return n
}
/** A cut a few hundredths of a second inside a clip leaves a piece too short to exist. The piece next to it covers the hole, so nothing black flashes. */
function mend(list: Clip[], whole: Clip[], a: number, b: number) {
  const first = list[0], last = list.at(-1), g = first ? first.start - a : 0, h = last ? b - clipEnd(last) : 0
  if (g > 1e-4 && g < MIN_DUR && whole.some(c => Math.abs(clipEnd(c) - first.start) < 1e-3)) { first.start = a; first.duration += g; first.in = Math.max(0, first.in - g * pace(first)); for (const l of Object.values(first.keys)) for (const k of l) k.t += g; if (first.shape?.route) first.shape.route.delay += g; first.said?.list.forEach(w => { w.t += g }) }
  if (h > 1e-4 && h < MIN_DUR && whole.some(c => Math.abs(c.start - clipEnd(last!)) < 1e-3)) { last!.duration += h; if (last!.text?.after) last!.text.after = Math.max(0, last!.text.after - h) }
  return list
}
/** Cuts the chosen layers down to the ranges and closes the gaps. All of them use the same times, so sound stays in sync.
 * Unlocked layers that are not chosen keep their place and only stop where the new video ends. */
export function highlightCut(p: Project, ranges: [number, number][], tracks: string[]): number {
  const starts: number[] = []; let len = 0
  for (const [a, b] of ranges) { starts.push(len); len += b - a }
  for (const t of p.tracks) {
    if (t.locked) continue
    if (!tracks.includes(t.id)) { t.clips = t.clips.flatMap(c => slice(c, 0, len) ?? []); continue }
    const used = new Set<string>()
    t.clips = ranges.flatMap(([a, b], i) => mend(t.clips.flatMap(c => slice(c, a, b) ?? []), t.clips, a, b).map(n => {
      if (used.has(n.id)) { n.id = uid('c'); leaveBoard(n, String(i + 1)) }
      used.add(n.id); n.start = starts[i] + n.start - a
      return n
    }))
  }
  if (p.marks) p.marks = p.marks.flatMap(m => { const i = ranges.findIndex(([a, b]) => m.t >= a - 1e-6 && m.t <= b + 1e-6); return i < 0 ? [] : [{ ...m, t: starts[i] + m.t - ranges[i][0] }] })
  return len
}
