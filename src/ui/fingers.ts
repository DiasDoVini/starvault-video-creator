// Two fingers zoom and move the view while one finger draws.
import { useRef, type RefObject } from 'react'
import { useEditor } from '../store/editor'
import { look, useView, zoomAt } from './view'

/** Returns what to call first on every pointerdown. It says whether this press only moves the view, and takes back what the first finger was doing. */
export function useTwoFingers(root: RefObject<HTMLElement | null>, stop: RefObject<(() => void) | undefined>) {
  const at = useRef(new Map<number, { x: number; y: number }>()).current, was = useRef<Pick<ReturnType<typeof useEditor.getState>, 'project' | 'past' | 'future'>>(undefined)
  return (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse') return false
    if (!at.size) { const { project, past, future } = useEditor.getState(); was.current = { project, past, future } }
    at.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const go = (ev: PointerEvent) => { if (ev.pointerId === e.pointerId) at.set(ev.pointerId, { x: ev.clientX, y: ev.clientY }) }
    const end = (ev: PointerEvent) => { if (ev.pointerId !== e.pointerId) return; at.delete(ev.pointerId); removeEventListener('pointermove', go, true); removeEventListener('pointerup', end, true); removeEventListener('pointercancel', end, true) }
    addEventListener('pointermove', go, true); addEventListener('pointerup', end, true); addEventListener('pointercancel', end, true)
    if (at.size !== 2) return at.size > 1
    const now = useEditor.getState().project; stop.current?.(); if (was.current && now !== was.current.project) useEditor.setState(was.current)
    const read = () => { const [a, b] = [...at.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)) } }
    const r = root.current!.closest('.stage-area')!.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, from = read(), v = useView.getState()
    const zoom = () => { if (at.size < 2) return; const q = read(), to = zoomAt(v, (v.z * q.d) / from.d, from.x - cx, from.y - cy, { ...v.room, w: 1e6, h: 1e6 }); look({ z: to.z, x: to.x + q.x - from.x, y: to.y + q.y - from.y }) }
    const off = () => { if (at.size > 1) return; removeEventListener('pointermove', zoom); removeEventListener('pointerup', off); removeEventListener('pointercancel', off) }
    addEventListener('pointermove', zoom); addEventListener('pointerup', off); addEventListener('pointercancel', off)
    return true
  }
}
