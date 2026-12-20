import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { activeItems } from '../engine/render'
import { download, fileName, renderStill } from '../engine/export'
import { player } from '../engine/player'
import { tr } from '../i18n'
import { findClip, fmtTime, projectDuration, setAnimated, valueAt } from '../model/ops'
import { distance } from '../model/route'
import type { Clip, Project } from '../model/types'
import { edit, endMerge, select, useEditor, usePlayback } from '../store/editor'
import { DrawLayer, RouteHandles, useDraw } from './Route'
import { BoardLayer, useTactics } from './Tactics'
import { FloatTools, SeveralBar, ViewTools, useViewInput } from './ViewTools'
import { TapPoint } from './Effects'
import { drag, pickClip, shift, touch } from './act'
import { around, boxOf, caught, mates, turn, type Area, type Box } from './arrange'
import { SlotSpot } from './Slots'
import { IconButton, oops } from './bits'
import { isPhone, useTouch } from './screen'
import { fitView, isMulti, look, pan, seen, setRoom, useView, zoomAt } from './view'

let serial = 0
/** Goes to the settings of a clip. Text is ready to be typed over. */
function open(c: Clip) {
  select([c.id]); useEditor.setState({ pane: 'inspector' })
  if (c.type === 'text') setTimeout(() => { const el = document.getElementById('clip-text') as HTMLTextAreaElement | null; el?.focus(); el?.select() }, 50)
}

export function Stage() {
  const board = useTactics(s => !!s.group), draw = useDraw(s => s.on)
  const p = useEditor(s => s.project)!, guides = useEditor(s => s.guides), wrap = useRef<HTMLDivElement>(null), view = useView(), { room } = view, fingers = useTouch(), moved = useRef(false), outside = useRef<(e: React.PointerEvent) => void>(undefined)
  const canvas = useCallback((el: HTMLCanvasElement | null) => player.attach(el), [])
  useEffect(() => {
    const fit = () => { const r = wrap.current!.getBoundingClientRect(), pad = isPhone() ? 8 : 16, k = Math.min((r.width - pad * 2) / p.width, (r.height - pad * 2) / p.height); setRoom({ w: Math.max(40, p.width * k), h: Math.max(40, p.height * k), W: r.width, H: r.height }) }
    const ro = new ResizeObserver(fit); ro.observe(wrap.current!); fit()
    return () => ro.disconnect()
  }, [p.width, p.height])
  const w = room.w * view.z, h = room.h * view.z, k = w / p.width, wide = !fingers && room.W >= 760, part = seen(view, room)
  useLayoutEffect(() => { player.look(part) }, [w, part.x, part.y, part.w, part.h]) // eslint-disable-line
  useViewInput(wrap, moved)
  /** The middle button, or any button while the space bar is held, moves the view wherever it is pressed. */
  const grip = (e: React.PointerEvent) => { if ((e.target as HTMLElement).closest('.view-float, .several-bar') || !(e.button === 1 || (view.hand && e.button === 0))) return; e.preventDefault(); e.stopPropagation(); moved.current = true; pan(e) }
  return <section className="stage" aria-label={tr('Preview', 'Prévia')}>
    <div className={`stage-area ${view.hand ? 'hand' : ''}`} ref={wrap} onPointerDownCapture={grip} onMouseDown={e => { if (e.button === 1) e.preventDefault() }} onPointerDown={e => { if (e.target === e.currentTarget && !board && !draw) outside.current?.(e) }}>
      <div className="screen" style={{ width: w, height: h, marginLeft: view.x - w / 2, marginTop: view.y - h / 2 }}><canvas ref={canvas} />{guides && <Guides p={p} />}{board ? <BoardLayer p={p} k={k} /> : draw ? <DrawLayer k={k} /> : <><Overlay p={p} k={k} outside={outside} /><SlotSpot p={p} /><TapPoint k={k} /></>}</div>
      {!wide && <FloatTools scale={k} fingers={fingers} />}<SeveralBar />
    </div>
    <Transport p={p} tools={wide && <ViewTools scale={k} />} />
  </section>
}

/** Where the apps put their own buttons over a vertical video, and the usual safe margin elsewhere. */
const Guides = ({ p }: { p: Project }) => p.height > p.width * 1.3
  ? <div className="guides tall"><i className="z top" /><i className="z bottom" /><i className="z side" /><span>{tr('The app covers the shaded parts', 'O app cobre as partes escurecidas')}</span></div>
  : <div className="guides"><i className="safe" /><i className="third v" /><i className="third h" /></div>

function Overlay({ p, k, outside }: { p: Project; k: number; outside: RefObject<((e: React.PointerEvent) => void) | undefined> }) {
  const t = usePlayback(s => (s.playing ? -1 : s.t)), selection = useEditor(s => s.selection), snap = useEditor(s => s.snap), [lines, setLines] = useState<{ x?: number; y?: number }>({}), [over, setOver] = useState<string | null>(null), [rope, setRope] = useState<Area | null>(null), multi = useView(s => s.multi), root = useRef<HTMLDivElement>(null), fingerTouch = useTouch()
  const hand = useRef<{ fingers: Map<number, { x: number; y: number }>; before: string[]; was?: Pick<ReturnType<typeof useEditor.getState>, 'project' | 'past' | 'future'>; since: number; stop?: () => boolean; tap?: { id: string; at: number } }>({ fingers: new Map(), before: [], since: 0 }).current
  const dur = projectDuration(p), at = t >= dur && dur ? dur - 0.001 : t
  const live = t < 0 ? [] : activeItems(p, at).filter(i => !p.tracks.find(x => x.clips.includes(i.clip))?.locked)
  const point = (e: { clientX: number; clientY: number }) => { const r = root.current!.getBoundingClientRect(); return [(e.clientX - r.left) / k, (e.clientY - r.top) / k] }
  const hit = (x: number, y: number) => {
    const inside = (i: (typeof live)[number]) => { const b = boxOf(i.clip, i.lt), [dx, dy] = turn(x - b.x, y - b.y, -b.r), min = 8 / k; if (i.clip.shape?.kind === 'route') return distance(i.clip, (dx / b.s) * (i.clip.flipH ? -1 : 1), dy / b.s) * b.s < Math.max((i.clip.shape.strokeWidth * b.s) / 2, (fingerTouch ? 16 : 8) / k); return Math.abs(dx) <= Math.max(min, b.w / 2) && Math.abs(dy) <= Math.max(min, b.h / 2) }
    const all = live.filter(inside).reverse()
    return all.find(i => selection.includes(i.clip.id) && i === all.find(a => selection.includes(a.clip.id)) && selection.length < 2 && all.indexOf(i) === 0)?.clip ?? all[0]?.clip
  }
  const items = live.filter(i => selection.includes(i.clip.id)), boxes = items.map(i => boxOf(i.clip, i.lt)), one = items.length === 1 && selection.length === 1 ? items[0] : null
  const many = items.length > 1 ? around(boxes) : null

  const read = () => { const [a, b] = [...hand.fingers.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), a: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI } }
  /** With nothing selected, two fingers zoom and move the view. */
  const zoomView = () => {
    const r = root.current!.closest('.stage-area')!.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, from = read(), v = useView.getState()
    const go = () => { if (hand.fingers.size < 2) return; const now = read(), to = zoomAt(v, (v.z * now.d) / from.d, from.x - cx, from.y - cy, { ...v.room, w: 1e6, h: 1e6 }); look({ z: to.z, x: to.x + now.x - from.x, y: to.y + now.y - from.y }) } // the limits apply once, at the end of the sum
    const end = () => { if (hand.fingers.size > 1) return; removeEventListener('pointermove', go); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); if (Math.abs(useView.getState().z - 1) < 0.06) fitView() }
    addEventListener('pointermove', go); addEventListener('pointerup', end); addEventListener('pointercancel', end)
  }
  /** Two fingers move, resize and turn what was selected before they came down. */
  const pinch = () => {
    const moved = hand.stop?.()
    // the first finger of a zoom often lands on something: it did not mean to pick it or move it
    if (!hand.before.length && (!moved || performance.now() - hand.since < 250 || !useEditor.getState().selection.length)) { endMerge(); useEditor.setState({ selection: [], ...(moved && hand.was) }); zoomView(); return }
    if (!moved && hand.before.length) select(hand.before)
    const { project: base, selection: ids } = useEditor.getState(), list = activeItems(base!, at).filter(i => ids.includes(i.clip.id) && !base!.tracks.find(t => t.clips.includes(i.clip))?.locked)
    if (!list.length) return
    const from = read(), key = `pinch${++serial}`, frame = around(list.map(i => boxOf(i.clip, i.lt))), cx = (frame.l + frame.r) / 2, cy = (frame.t + frame.b) / 2, only = list.length === 1 && ids.length === 1 ? list[0] : null
    let turning = false
    const go = () => {
      if (hand.fingers.size < 2) return
      const now = read(), f = now.d / from.d, dx = (now.x - from.x) / k, dy = (now.y - from.y) / k, angle = ((now.a - from.a + 540) % 360) - 180
      if (Math.abs(angle) > 10) turning = true // a plain resize should not tilt the picture
      edit(d => { for (const { clip, lt } of list) {
        const c = findClip(d, clip.id)!.clip
        if (only) {
          setAnimated(c, 'scale', Math.max(0.02, valueAt(clip, 'scale', lt) * f), lt); setAnimated(c, 'x', valueAt(clip, 'x', lt) + dx, lt); setAnimated(c, 'y', valueAt(clip, 'y', lt) + dy, lt)
          if (turning) { let r = ((valueAt(clip, 'rotation', lt) + angle + 540) % 360) - 180; const near = Math.round(r / 45) * 45; if (snap && Math.abs(r - near) < 4) r = near; setAnimated(c, 'rotation', Math.round(r * 10) / 10, lt) }
          continue
        }
        c.scale *= f; c.keys.scale?.forEach(q => (q.v *= f)); c.x = cx + (c.x - cx) * f + dx; c.y = cy + (c.y - cy) * f + dy; c.keys.x?.forEach(q => (q.v = cx + (q.v - cx) * f + dx)); c.keys.y?.forEach(q => (q.v = cy + (q.v - cy) * f + dy))
      } }, key, base!)
    }
    const end = () => { if (hand.fingers.size > 1) return; removeEventListener('pointermove', go); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); endMerge() }
    addEventListener('pointermove', go); addEventListener('pointerup', end); addEventListener('pointercancel', end)
  }
  /** Keeps track of the fingers on the canvas. Says whether this one started a pinch. */
  const finger = (e: React.PointerEvent) => {
    const { fingers } = hand
    if (!fingers.size) { const { project, past, future, selection: ids } = useEditor.getState(); hand.before = ids; hand.was = { project, past, future }; hand.since = performance.now() }
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const go = (ev: PointerEvent) => { if (fingers.has(ev.pointerId) && ev.pointerId === e.pointerId) fingers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY }) }
    const end = (ev: PointerEvent) => { if (ev.pointerId !== e.pointerId) return; fingers.delete(ev.pointerId); removeEventListener('pointermove', go, true); removeEventListener('pointerup', end, true); removeEventListener('pointercancel', end, true) }
    addEventListener('pointermove', go, true); addEventListener('pointerup', end, true); addEventListener('pointercancel', end, true)
    if (fingers.size === 2) pinch()
    return fingers.size > 1
  }
  /** A rectangle drawn on the canvas picks what it touches. `click` is for a press that did not move. */
  const lasso = (e: React.PointerEvent, add: boolean, click?: () => void) => {
    const keep = add ? useEditor.getState().selection : [], [x0, y0] = point(e)
    hand.stop = drag(e, (_x, _y, ev) => {
      const [x, y] = point(ev), m = { l: Math.min(x0, x), t: Math.min(y0, y), r: Math.max(x0, x), b: Math.max(y0, y) }
      setRope(m); select([...new Set([...keep, ...live.filter(i => caught(boxOf(i.clip, i.lt), m, p.width, p.height)).flatMap(i => mates(p, i.clip.id))])])
    }, moved => { setRope(null); if (!moved && hand.fingers.size < 2) click?.() })
  }
  const down = (e: React.PointerEvent, out = false) => {
    if (e.button !== 0) return
    const byTouch = e.pointerType !== 'mouse'
    if (byTouch && finger(e)) return
    hand.stop = undefined
    if (usePlayback.getState().playing) { player.pause(); return }
    const [x, y] = point(e), c = out ? undefined : hit(x, y), several = isMulti(), add = several || e.shiftKey || e.ctrlKey || e.metaKey
    if (!c) {
      if (!byTouch || several) { if (!add) select([]); lasso(e, add) }
      else if (useView.getState().z > 1) hand.stop = pan(e, moved => { if (!moved) select([]) })
      else touch(e, () => select([]))
      return
    }
    // selecting several: a press adds or removes, a drag moves what is picked, and from anywhere else it draws a rectangle
    if (several && !selection.includes(c.id)) { lasso(e, true, () => pickClip(p, c.id, true)); return }
    const had = selection.includes(c.id)
    if (!several) pickClip(p, c.id, add)
    const ids = useEditor.getState().selection, base = useEditor.getState().project!, moving = activeItems(base, at).filter(i => ids.includes(i.clip.id)), key = `move${++serial}`
    const frame = moving.length ? around(moving.map(i => boxOf(i.clip, i.lt))) : null
    hand.stop = drag(e, (px, py, ev) => {
      let dx = px / k, dy = py / k
      if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0 }
      const l: typeof lines = {}
      if (snap && !ev.altKey && frame) {
        const tol = 7 / k
        const best = (marks: number[], mine: number[], d: number) => { let b: { by: number; at: number } | undefined; for (const m of marks) for (const v of mine) { const by = m - (v + d); if (Math.abs(by) < tol && (!b || Math.abs(by) < Math.abs(b.by))) b = { by, at: m } } return b }
        const sx = best([p.width / 2, 0, p.width], [(frame.l + frame.r) / 2, frame.l, frame.r], dx), sy = best([p.height / 2, 0, p.height], [(frame.t + frame.b) / 2, frame.t, frame.b], dy)
        if (sx) { dx += sx.by; l.x = sx.at } if (sy) { dy += sy.by; l.y = sy.at }
      }
      setLines(l)
      edit(d => { for (const id of ids) { const f = findClip(d, id); if (!f || f.track.locked || f.track.kind !== 'visual') continue; if (ids.length === 1) { const b0 = moving[0]; if (dx || f.clip.keys.x) setAnimated(f.clip, 'x', valueAt(b0.clip, 'x', b0.lt) + dx, b0.lt); if (dy || f.clip.keys.y) setAnimated(f.clip, 'y', valueAt(b0.clip, 'y', b0.lt) + dy, b0.lt) } else shift(f.clip, dx, dy) } }, key, base)
    }, moved => { setLines({}); endMerge(); if (several) { if (!moved && hand.fingers.size < 2) pickClip(p, c.id, true); return } if (!moved && had && !add && ids.length > 1) select([c.id])
      if (!byTouch || moved || hand.fingers.size > 1) return
      const last = hand.tap; hand.tap = { id: c.id, at: performance.now() }
      if (last?.id === c.id && hand.tap.at - last.at < 350) { hand.tap = undefined; open(c) } })
  }
  const scaleFrom = (e: React.PointerEvent, cx: number, cy: number) => {
    const base = useEditor.getState().project!, ids = selection, key = `scale${++serial}`, [x0, y0] = point(e), d0 = Math.max(4 / k, Math.hypot(x0 - cx, y0 - cy))
    drag(e, (_x, _y, ev) => {
      const [x, y] = point(ev), f = Math.max(0.02, Math.hypot(x - cx, y - cy) / d0)
      edit(d => { for (const id of ids) { const c = findClip(d, id)?.clip; if (!c || c.type === 'audio') continue
        if (ids.length === 1) { setAnimated(c, 'scale', valueAt(c, 'scale', one!.lt) * f, one!.lt); continue }
        c.scale *= f; c.keys.scale?.forEach(q => (q.v *= f)); c.x = cx + (c.x - cx) * f; c.y = cy + (c.y - cy) * f; c.keys.x?.forEach(q => (q.v = cx + (q.v - cx) * f)); c.keys.y?.forEach(q => (q.v = cy + (q.v - cy) * f)) } }, key, base)
    }, endMerge)
  }
  const rotate = (e: React.PointerEvent) => {
    const base = useEditor.getState().project!, { clip, lt } = one!, b = boxOf(clip, lt), key = `rot${++serial}`
    drag(e, (_x, _y, ev) => { const [x, y] = point(ev); let a = (Math.atan2(y - b.y, x - b.x) * 180) / Math.PI + 90; a = ((a + 540) % 360) - 180; const near = Math.round(a / 45) * 45; if (ev.shiftKey) a = Math.round(a / 15) * 15; else if (snap && Math.abs(a - near) < 3) a = near
      edit(d => setAnimated(findClip(d, clip.id)!.clip, 'rotation', Math.round(a * 10) / 10, lt), key, base) }, endMerge)
  }
  const side = (e: React.PointerEvent, sx: number, sy: number) => {
    const base = useEditor.getState().project!, { clip, lt } = one!, b = boxOf(clip, lt), key = `side${++serial}`
    drag(e, (px, py) => {
      const [lx, ly] = turn(px / k, py / k, -b.r), dw = sx ? Math.max(-b.w + 8, lx * sx) : 0, dh = sy ? Math.max(-b.h + 8, ly * sy) : 0, [mx, my] = turn((dw * sx) / 2, (dh * sy) / 2, b.r)
      edit(d => { const c = findClip(d, clip.id)!.clip
        if (sx) c.w = clip.w + dw / b.s
        if (sy) c.h = clip.h + dh / b.s
        if (c.type !== 'text' && c.fit === 'contain') c.fit = 'cover' // pulling a side crops the picture instead of squashing it
        shift(c, mx, my) }, key, base)
    }, endMerge)
  }
  outside.current = e => down(e, true)
  const css = (b: Box) => ({ left: b.x * k, top: b.y * k, width: b.w * k, height: b.h * k, transform: `translate(-50%, -50%) rotate(${b.r}deg)` })
  // on a small item the side handles would leave nowhere to put the finger
  const sides = !one || !fingerTouch ? [true, true] : [boxes[0].h * k > 90, boxes[0].w * k > 90]
  const tip = over && !selection.includes(over) ? live.find(i => i.clip.id === over) : null
  return <div className="overlay" ref={root} onPointerDown={e => down(e)} onPointerMove={e => { if (e.buttons || e.pointerType !== 'mouse') return; const [x, y] = point(e); setOver(hit(x, y)?.id ?? null) }} onPointerLeave={() => setOver(null)}
    onDoubleClick={e => { if (multi) return; const [x, y] = point(e), c = hit(x, y); if (c) open(c) }} style={{ cursor: over ? 'move' : 'default' }}>
    {tip && <div className="hover-box" style={css(boxOf(tip.clip, tip.lt))} />}
    {one?.clip.shape?.kind === 'route' && <RouteHandles clip={one.clip} box={boxes[0]} k={k} point={point} />}
    {items.map((i, n) => one?.clip.shape?.kind === 'route' ? null : <div key={i.clip.id} className={`sel-box ${one ? '' : 'part'}`} style={css(boxes[n])}>
      {one && <>{[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => <i key={`${x}${y}`} className="h corner" style={{ left: `${50 + x * 50}%`, top: `${50 + y * 50}%`, cursor: x * y > 0 ? 'nwse-resize' : 'nesw-resize' }} onPointerDown={e => scaleFrom(e, boxes[0].x, boxes[0].y)} />)}
        {([[1, 0], [-1, 0], ...(one.clip.type === 'text' ? [] : [[0, 1], [0, -1]])] as number[][]).filter(([x]) => sides[x ? 0 : 1]).map(([x, y]) => <i key={`s${x}${y}`} className={`h ${x ? 'vert' : 'horz'}`} style={{ left: `${50 + x * 50}%`, top: `${50 + y * 50}%` }} onPointerDown={e => side(e, x, y)} />)}
        <i className="h turn" onPointerDown={rotate} /></>}</div>)}
    {many && <div className="sel-box" style={css({ x: (many.l + many.r) / 2, y: (many.t + many.b) / 2, w: many.r - many.l, h: many.b - many.t, r: 0, s: 1 })}>{[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => <i key={`${x}${y}`} className="h corner" style={{ left: `${50 + x * 50}%`, top: `${50 + y * 50}%`, cursor: x * y > 0 ? 'nwse-resize' : 'nesw-resize' }} onPointerDown={e => scaleFrom(e, (many.l + many.r) / 2, (many.t + many.b) / 2)} />)}</div>}
    {rope && <i className="lasso" style={{ left: rope.l * k, top: rope.t * k, width: (rope.r - rope.l) * k, height: (rope.b - rope.t) * k }} />}
    {lines.x !== undefined && <i className="line-x" style={{ left: lines.x * k }} />}{lines.y !== undefined && <i className="line-y" style={{ top: lines.y * k }} />}
  </div>
}

const Clock = ({ p }: { p: Project }) => { const t = usePlayback(s => s.t); return <output className="clock" aria-label={tr('Time', 'Tempo')}>{fmtTime(t, p.fps)}<span>{fmtTime(projectDuration(p), p.fps)}</span></output> }
function Transport({ p, tools }: { p: Project; tools?: React.ReactNode }) {
  const playing = usePlayback(s => s.playing), guides = useEditor(s => s.guides), video = p.kind === 'video'
  const step = (n: number) => { player.pause(); player.jump(Math.max(0, Math.round(usePlayback.getState().t * p.fps + n) / p.fps)) }
  return <div className="transport">
    <div>{video && <Clock p={p} />}{!video && <output className="clock">{p.width} × {p.height}</output>}</div>
    {video && <div className="play-set"><IconButton icon="start" label={tr('Go to the start', 'Ir para o início')} onClick={() => player.jump(0)} /><IconButton icon="keyPrev" label={tr('Previous frame', 'Quadro anterior')} onClick={() => step(-1)} />
      <IconButton className="play" icon={playing ? 'pause' : 'play'} label={playing ? tr('Pause', 'Pausar') : tr('Play', 'Reproduzir')} onClick={player.toggle} /><IconButton icon="keyNext" label={tr('Next frame', 'Próximo quadro')} onClick={() => step(1)} /></div>}
    <div className="right">{tools}<IconButton icon="grid" on={guides} label={tr('Guides', 'Guias')} onClick={() => useEditor.setState({ guides: !guides })} />
      {video && <IconButton icon="camera" label={tr('Save this frame as an image', 'Salvar este quadro como imagem')} onClick={() => renderStill(p, Math.min(usePlayback.getState().t, Math.max(0, projectDuration(p) - 0.001))).then(b => download(b, fileName(p, 'png'))).catch(oops)} />}</div>
  </div>
}
