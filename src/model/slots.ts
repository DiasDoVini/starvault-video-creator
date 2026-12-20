// Places kept for the person's footage in a ready-made video. They are ordinary clips with a `slot`, until footage is put in them.
import { clipEnd, findClip } from './ops'
import type { Asset, Clip, Project } from './types'

const near = (a: number, b: number) => Math.abs(a - b) < 1e-3
/** The other layers of the same place, such as the blurred copy behind footage in another size. */
const twins = (p: Project, c: Clip) => p.tracks.flatMap(t => t.clips).filter(x => x.slot && x !== c && x.group && x.group === c.group && x.slot === c.slot && near(x.start, c.start) && near(x.duration, c.duration))
/** Every place that still waits for footage, in order of time. A place with several layers counts once, by the one in front. */
export function slotsOf(p: Project): Clip[] {
  const all = p.tracks.filter(t => !t.locked).flatMap(t => t.clips).filter(c => c.slot).reverse(), out: Clip[] = []
  for (const c of all) if (!out.some(o => twins(p, o).includes(c))) out.push(c)
  return out.sort((a, b) => a.start - b.start)
}
export const emptySlots = (p: Project) => slotsOf(p).filter(c => !c.asset)
/** The place on screen at a time: the one in front, if several are there. */
export const slotAt = (p: Project, t: number): Clip | undefined => { const list = slotsOf(p); return p.tracks.filter(k => !k.hidden).flatMap(k => k.clips).reverse().find(c => t >= c.start - 1e-6 && t < clipEnd(c) - 1e-6 && list.some(s => s.id === c.id)) }
/** Puts footage in a place. Time, size, look and transition stay. `from` is where the footage starts, in seconds.
 * Footage shorter than the place repeats. Returns false when there is no such place. */
export function fillSlot(p: Project, id: string, a: Pick<Asset, 'type' | 'name' | 'duration'> & { ref: string }, from = 0): boolean {
  const f = findClip(p, id)
  if (!f || !f.clip.slot || f.track.locked || (a.type !== 'video' && a.type !== 'image')) return false
  for (const c of [f.clip, ...twins(p, f.clip)]) {
    const long = a.duration ?? 0, need = c.duration * c.speed
    c.type = a.type; c.asset = a.ref; c.name = a.name.slice(0, 200); c.panX = 0.5; c.panY = 0.5
    c.loop = !!long && long < need - 0.05
    c.in = c.loop || !long ? 0 : Math.min(Math.max(0, from), Math.max(0, long - need))
  }
  for (const c of [f.clip, ...twins(p, f.clip)]) if (c !== f.clip) delete c.slot
  delete f.clip.slot
  return true
}
