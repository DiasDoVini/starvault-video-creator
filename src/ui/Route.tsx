// Arrows and routes on their own: points that can be pulled on the canvas, drawing one by hand, and their settings.
import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { addArrow } from '../board-commands'
import { tr } from '../i18n'
import { findClip } from '../model/ops'
import { MAX_POINTS, middles, onCanvas, putPoints, routeOf, simplify, smooth, type Pt } from '../model/route'
import type { Clip, Project } from '../model/types'
import { edit, endMerge, select, useEditor, usePlayback } from '../store/editor'
import { drag, shift } from './act'
import type { Box } from './arrange'
import { Check, Color, Num, Pick } from './bits'
import { useTwoFingers } from './fingers'

type Press = (e: { clientX: number; clientY: number }) => number[]
let serial = 0
/** The second point in line with the first, every 45 degrees, for a drag with Shift. */
export const straight = ([x0, y0]: Pt, [x, y]: Pt): Pt => { const d = Math.hypot(x - x0, y - y0), a = Math.round(Math.atan2(y - y0, x - x0) / (Math.PI / 4)) * (Math.PI / 4); return [x0 + Math.cos(a) * d, y0 + Math.sin(a) * d] }

export function RouteHandles({ clip, box, k, point }: { clip: Clip; box: Box; k: number; point: Press }) {
  const r = routeOf(clip.shape!), pts = onCanvas(clip, box), last = useRef({ i: -1, at: 0 }), partly = usePlayback(s => useEditor.getState().project?.kind !== 'image' && s.t < clip.start + r.delay + r.draw)
  const put = (id: string, list: Pt[], key: string, base?: Project) => edit(d => { const c = findClip(d, id)?.clip; if (c?.shape) { const [dx, dy] = putPoints(c, box, list); shift(c, dx, dy) } }, key, base)
  /** Pulls a point, or makes one on the way between two. */
  const pull = (e: React.PointerEvent, i: number, made: boolean) => {
    const base = useEditor.getState().project!, key = `point${++serial}`, near = made ? pts[i - 1] : pts[i ? i - 1 : 1]
    drag(e, (_x, _y, ev) => { const at = point(ev) as Pt, q = ev.shiftKey ? straight(near, at) : at; put(clip.id, made ? [...pts.slice(0, i), q, ...pts.slice(i)] : pts.map((p, n) => (n === i ? q : p)), key, base) }, moved => {
      endMerge()
      if (moved || made) return
      const now = performance.now(), twice = last.current.i === i && now - last.current.at < 400
      last.current = { i, at: twice ? 0 : now }
      if (twice && pts.length > 2) { put(clip.id, pts.filter((_p, n) => n !== i), ''); endMerge() }
    })
  }
  // an arrow that has not drawn itself yet still shows its way, or the points would hang in the air
  return <>{partly && <svg className="trace way"><polyline points={smooth(pts, r.curve).map(q => `${q[0] * k},${q[1] * k}`).join(' ')} /></svg>}
    {pts.length < 30 && pts.length < MAX_POINTS && middles(pts, r.curve).map((q, i) => <i key={`m${i}`} className="h point mid" title={tr('Pull to bend', 'Puxe para curvar')} style={{ left: q[0] * k, top: q[1] * k }} onPointerDown={e => pull(e, i + 1, true)} />)}
    {pts.map((q, i) => <i key={i} className="h point" title={tr('Pull to move. Press twice to remove', 'Puxe para mover. Toque duas vezes para remover')} style={{ left: q[0] * k, top: q[1] * k }} onPointerDown={e => pull(e, i, false)} />)}</>
}

/* ---------- drawing one by hand ---------- */
export const useDraw = create<{ on: boolean }>(() => ({ on: false }))
export const startDrawing = () => { select([]); useDraw.setState({ on: true }); useEditor.setState({ pane: 'stage' }) }
useEditor.subscribe((s, o) => { if (s.project?.id !== o.project?.id) useDraw.setState({ on: false }) })
/** The line under the finger, before it becomes a clip. */
export const Trace = ({ pts, k, color }: { pts: Pt[]; k: number; color: string }) => <svg className="trace"><polyline points={pts.map(q => `${q[0] * k},${q[1] * k}`).join(' ')} stroke="#0b0718" strokeWidth={7} /><polyline points={pts.map(q => `${q[0] * k},${q[1] * k}`).join(' ')} stroke={color} strokeWidth={4} /></svg>

export function DrawLayer({ k }: { k: number }) {
  const root = useRef<HTMLDivElement>(null), [pts, setPts] = useState<Pt[]>([]), stop = useRef<(() => void) | undefined>(undefined), two = useTwoFingers(root, stop), off = () => useDraw.setState({ on: false })
  useEffect(() => { const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); off() } }; addEventListener('keydown', key, true); return () => removeEventListener('keydown', key, true) }, [])
  const down = (e: React.PointerEvent) => {
    if (two(e) || e.button !== 0) return
    const r = root.current!.getBoundingClientRect(), at = (ev: { clientX: number; clientY: number }): Pt => [(ev.clientX - r.left) / k, (ev.clientY - r.top) / k], list: Pt[] = [at(e)]; let gone = false
    const end = drag(e, (_x, _y, ev) => { if (ev.shiftKey) list.splice(1, list.length, straight(list[0], at(ev))); else list.push(at(ev)); setPts([...list]) }, moved => {
      setPts([]); if (gone || !moved) return
      let id = ''; endMerge(); edit(d => { id = addArrow(d, { points: simplify(list, 5 / k), start: usePlayback.getState().t, duration: 3, draw: 0.8 }) }); endMerge(); off(); select([id])
    })
    stop.current = () => { gone = true; end() }
  }
  return <><div className="overlay drawing" ref={root} onPointerDown={down}>{pts.length > 1 && <Trace pts={pts} k={k} color="#ffc53d" />}</div>
    {!pts.length && <div className="draw-hint" role="status"><span>{tr('Draw the arrow on the picture', 'Desenhe a seta na imagem')}</span><button type="button" className="btn small" onClick={off}>{tr('Cancel', 'Cancelar')}</button></div>}</>
}

/** The settings of an arrow, inside the Shape section. */
export function RouteFields({ c, video, set }: { c: Clip; video: boolean; set: (fn: (x: Clip) => void, key?: string) => void }) {
  const s = c.shape!, r = routeOf(s), end = { onEnd: endMerge }, put = (v: Partial<typeof r>, key = '') => set(x => { x.shape!.route = { ...routeOf(x.shape!), ...v } }, key)
  return <>
    <Color label={tr('Color', 'Cor')} value={s.fill} onChange={v => set(x => { x.shape!.fill = v }, 'sf')} {...end} />
    <Num label={tr('Thickness', 'Espessura')} unit="px" value={s.strokeWidth} min={1} max={500} onChange={v => set(x => { x.shape!.strokeWidth = v }, 'ssw')} {...end} />
    <Pick label={tr('Arrowhead', 'Ponta')} value={r.arrow} options={[['end', tr('At the end', 'No fim')], ['both', tr('At both ends', 'Nas duas pontas')], ['none', tr('None', 'Nenhuma')]]} onChange={arrow => put({ arrow })} />
    <div className="row"><Check label={tr('Curved', 'Curva')} value={r.curve} onChange={curve => put({ curve })} /><Check label={tr('Dashed', 'Tracejada')} value={r.dash} onChange={dash => put({ dash })} /></div>
    {video && <div className="pair"><Num label={tr('Draws itself in', 'Desenha-se em')} unit="s" value={r.draw} step={0.1} digits={1} min={0} max={60} onChange={draw => put({ draw }, 'rdraw')} {...end} /><Num label={tr('Wait before', 'Espera antes')} unit="s" value={r.delay} step={0.1} digits={1} min={-600} max={600} onChange={delay => put({ delay }, 'rwait')} {...end} /></div>}
    <label className="field"><span>{tr('Number or word on it', 'Número ou palavra nela')}</span><input value={r.label} maxLength={24} onChange={e => put({ label: e.target.value }, 'rlabel')} onBlur={endMerge} /></label>
    <Color label={tr('Edge', 'Borda')} value={s.stroke} none onChange={v => set(x => { x.shape!.stroke = v }, 'ss')} {...end} />
    <div className="row"><button type="button" className="btn small" onClick={() => set(x => { const q = routeOf(x.shape!); x.shape!.route = { ...q, points: [...q.points].reverse() } })}>{tr('Turn it around', 'Inverter')}</button></div>
    <p className="hint">{tr('Pull the points on the picture to change the way. Press a point twice to remove it.', 'Puxe os pontos na imagem para mudar o caminho. Toque duas vezes em um ponto para remover.')}</p>
  </>
}
