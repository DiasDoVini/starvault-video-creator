// Actions shared by the stage, the timeline, the menus and the keyboard.
import { clipEnd, findClip, insertClip, removeClips, splitClip, structuredCloneSafe, uid } from '../model/ops'
import type { Clip, Project } from '../model/types'
import { edit, endMerge, select, useEditor, usePlayback } from '../store/editor'
import { getAsset } from '../store/library'

export const current = () => useEditor.getState().project
const chosen = () => { const { project: p, selection } = useEditor.getState(); return p ? selection.map(id => findClip(p, id)).filter(f => !!f) : [] }
export const srcDur = (c: Clip) => getAsset(c.asset)?.duration

/** A clip that came from a template is picked with its whole scene first, and alone on the next click. */
export function pickClip(p: Project, id: string, add: boolean) {
  const { selection } = useEditor.getState(), g = findClip(p, id)?.clip.group
  if (add) { select(selection.includes(id) ? selection.filter(s => s !== id) : [...selection, id]); return }
  if (selection.includes(id)) return
  const scene = g ? p.tracks.flatMap(t => t.clips).filter(c => c.group === g).map(c => c.id) : []
  // when one piece of this scene is already picked, go straight to the other piece
  select(scene.length > 1 && !(selection.length === 1 && scene.includes(selection[0])) ? scene : [id])
}
export function remove(ripple = false) { const ids = chosen().filter(f => !f.track.locked).map(f => f.clip.id); if (ids.length) { endMerge(); edit(p => removeClips(p, ids, ripple)); endMerge() } }
export function split() {
  const p = current(), { t } = usePlayback.getState()
  if (!p || p.kind === 'image') return
  const inside = (c: Clip) => c.start < t && t < clipEnd(c)
  const picked = chosen().filter(f => !f.track.locked && inside(f.clip)).map(f => f.clip.id)
  const ids = picked.length ? picked : p.tracks.filter(k => !k.locked).flatMap(k => k.clips).filter(inside).map(c => c.id)
  if (!ids.length) return
  const right: string[] = []
  endMerge(); edit(d => { for (const id of ids) { const r = splitClip(d, id, t); if (r) right.push(r) } }); endMerge()
  if (right.length) select(picked.length ? right : [])
}

let board: { clip: Clip; track: string }[] = []
function putIn(list: { clip: Clip; track: string }[], dt: number, nudge: number) {
  const ids: string[] = [], groups = new Map<string, string>()
  endMerge()
  edit(p => {
    for (const { clip, track } of list) {
      const c = structuredCloneSafe(clip); c.id = uid('c'); c.start = Math.max(0, c.start + dt); c.x += nudge; c.y += nudge
      if (c.group) { if (!groups.has(c.group)) groups.set(c.group, uid('g')); c.group = groups.get(c.group) }
      ids.push(insertClip(p, c, p.kind === 'image' ? undefined : track).id)
    }
  })
  endMerge(); select(ids)
}
const inOrder = (p: Project) => chosen().sort((a, b) => p.tracks.indexOf(a.track) - p.tracks.indexOf(b.track)).map(f => ({ clip: f.clip, track: f.track.id }))
export const copy = () => { const p = current(); if (p) { const l = inOrder(p); if (l.length) board = l } }
export const hasCopy = () => board.length > 0
export function paste() { const p = current(); if (p && board.length) putIn(board, p.kind === 'image' ? 0 : usePlayback.getState().t - Math.min(...board.map(b => b.clip.start)), p.kind === 'image' ? p.width * 0.03 : 0) }
export function duplicate() { const p = current(); if (!p) return; const l = inOrder(p); if (l.length) putIn(l, p.kind === 'image' ? 0 : Math.max(...l.map(b => clipEnd(b.clip))) - Math.min(...l.map(b => b.clip.start)), p.kind === 'image' ? p.width * 0.03 : 0) }
export function shift(c: Clip, dx: number, dy: number) { c.x += dx; c.y += dy; c.keys.x?.forEach(k => (k.v += dx)); c.keys.y?.forEach(k => (k.v += dy)) }
export function nudge(dx: number, dy: number) { const ids = chosen().filter(f => !f.track.locked).map(f => f.clip.id); if (ids.length) edit(p => ids.forEach(id => shift(findClip(p, id)!.clip, dx, dy)), 'nudge') }

/** Follows the pointer from a pointerdown. Movement under 3 px counts as a click. Returns a way to stop early. */
export function drag(e: React.PointerEvent, move: (dx: number, dy: number, ev: PointerEvent) => void, end?: (moved: boolean, ev?: PointerEvent) => void) {
  if (e.button !== 0) return () => false
  e.preventDefault(); e.stopPropagation()
  ;(document.activeElement as HTMLElement | null)?.blur?.()
  const x = e.clientX, y = e.clientY; let on = false
  const go = (ev: PointerEvent) => { if (ev.pointerId !== e.pointerId) return; if (!on && Math.hypot(ev.clientX - x, ev.clientY - y) < 3) return; on = true; move(ev.clientX - x, ev.clientY - y, ev) }
  const stop = (ev?: PointerEvent) => { if (ev && ev.pointerId !== e.pointerId) return; removeEventListener('pointermove', go); removeEventListener('pointerup', stop); removeEventListener('pointercancel', stop); end?.(on, ev) }
  addEventListener('pointermove', go); addEventListener('pointerup', stop); addEventListener('pointercancel', stop)
  return () => { stop(); return on }
}
/** Fingers: a swipe scrolls, a tap is a tap, and holding still picks the thing up. */
export function touch(e: React.PointerEvent, tap: () => void, hold?: () => void) {
  const x = e.clientX, y = e.clientY
  const off = () => { clearTimeout(timer); removeEventListener('pointermove', go); removeEventListener('pointerup', up); removeEventListener('pointercancel', off); removeEventListener('pointerdown', off, true) }
  const go = (ev: PointerEvent) => { if (Math.hypot(ev.clientX - x, ev.clientY - y) > 9) off() }, up = () => { off(); tap() }
  const timer = hold ? setTimeout(() => { off(); navigator.vibrate?.(12); hold() }, 320) : undefined
  addEventListener('pointermove', go); addEventListener('pointerup', up); addEventListener('pointercancel', off); addEventListener('pointerdown', off, true)
}
