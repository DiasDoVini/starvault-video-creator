// How the person looks at the canvas: zoom, pan, and whether taps add to the selection. None of it is saved or exported.
import { create } from 'zustand'
import { useEditor } from '../store/editor'

/** Zoom 1 is the whole canvas fitted into the space. x and y move its centre, in pixels of the screen. */
export interface Look { z: number; x: number; y: number }
/** The fitted canvas (w, h) inside the space there is for it (W, H). */
export interface Room { w: number; h: number; W: number; H: number }
export const ZOOM = { min: 0.5, max: 12 }, FIT: Look = { z: 1, x: 0, y: 0 }
/** Some air past the edges, so the handles there can be reached. */
const AIR = 48
export function keepIn(v: Look, r: Room): Look {
  const z = Math.max(ZOOM.min, Math.min(ZOOM.max, v.z)), far = (a: number, A: number) => (z > 1 ? Math.max(0, (a * z - A) / 2 + AIR) : 0), hold = (n: number, m: number) => Math.max(-m, Math.min(m, n)) + 0
  return { z, x: hold(v.x, far(r.w, r.W)), y: hold(v.y, far(r.h, r.H)) }
}
/** Changes the zoom so that what is under a point stays there. The point is measured from the centre of the space. */
export function zoomAt(v: Look, z: number, px: number, py: number, r: Room): Look {
  const to = Math.max(ZOOM.min, Math.min(ZOOM.max, z)), f = to / v.z
  return keepIn({ z: to, x: px - (px - v.x) * f, y: py - (py - v.y) * f }, r)
}
/** The part of the canvas that can be seen, in fractions of it. Only this part is painted. */
export function seen(v: Look, r: Room) {
  const cut = (a: number, A: number, o: number) => { const full = a * v.z, from = A / 2 + o - full / 2, s = Math.max(0, Math.min(1, -from / full)), e = Math.max(0, Math.min(1, (A - from) / full)); return full <= A || e - s < 0.001 ? [0, 1] : [s, e - s] }
  if (v.z <= 1 || !r.w) return { x: 0, y: 0, w: 1, h: 1 }
  const [x, w] = cut(r.w, r.W, v.x), [y, h] = cut(r.h, r.H, v.y)
  return { x, y, w, h }
}

interface ViewState extends Look { room: Room; /** Taps add and remove instead of picking one. */ multi: boolean; /** The space bar is held: dragging moves the view. */ hand: boolean }
export const useView = create<ViewState>(() => ({ ...FIT, room: { w: 0, h: 0, W: 0, H: 0 }, multi: false, hand: false }))
const get = useView.getState, set = useView.setState
export const look = (v: Look) => set(keepIn(v, get().room))
export const fitView = () => set(FIT)
export const setRoom = (room: Room) => set(s => ({ room, ...keepIn(s, room) }))
export const zoomBy = (f: number, px = 0, py = 0) => { const s = get(), z = s.z * f; set(zoomAt(s, (s.z < 0.99 && z > 1) || (s.z > 1.01 && z < 1) ? 1 : z, px, py, s.room)) } // always stops at fit on the way
export const setMulti = (multi: boolean) => set({ multi })
export const isMulti = () => get().multi
// another project starts fitted, with the normal way of picking things
useEditor.subscribe((s, o) => { if (s.project?.id !== o.project?.id) set({ ...FIT, multi: false, hand: false }) })

/** Moves the view with the pointer from a pointerdown. `end` hears whether it moved. */
export function pan(e: React.PointerEvent, end?: (moved: boolean) => void) {
  const v = get(), x = e.clientX, y = e.clientY; let on = false
  const go = (ev: PointerEvent) => { if (ev.pointerId !== e.pointerId) return; const dx = ev.clientX - x, dy = ev.clientY - y; if (!on && Math.hypot(dx, dy) < 3) return; on = true; look({ z: v.z, x: v.x + dx, y: v.y + dy }) }
  const off = () => { removeEventListener('pointermove', go); removeEventListener('pointerup', stop); removeEventListener('pointercancel', stop) }
  const stop = (ev: PointerEvent) => { if (ev.pointerId !== e.pointerId) return; off(); end?.(on) }
  addEventListener('pointermove', go); addEventListener('pointerup', stop); addEventListener('pointercancel', stop)
  return () => { off(); return on }
}
