import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { player } from '../engine/player'
import { tr } from '../i18n'
import { addTrack, clamp, clipEnd, dropClip, findClip, fmtTime, moveClips, pace, projectDuration, trimClip } from '../model/ops'
import type { Clip, Project, Track } from '../model/types'
import { edit, endMerge, select, useEditor, usePlayback } from '../store/editor'
import { getAsset } from '../store/library'
import { addAsset } from './Library'
import { drag, duplicate, pickClip, remove, split, srcDur, touch } from './act'
import { Dialog, Icon, IconButton, Menu } from './bits'
import { usePhone, useTouch } from './screen'
import { mates } from './arrange'
import { isMulti, useView } from './view'
import { HighlightDialog, MarkButton, MarkFlags } from './Marks'
import { openCaptions } from './Captions'
import { Recorder } from './Record'
import { dropOnSlot } from './Slots'
import { BeatDialog, BeatRuler, BeatSnapButton, ClipWave, openCut, toBeat } from './Beats'

let serial = 0
/** Top layer first, sound below. */
export const rows = (p: Project) => [...p.tracks.filter(t => t.kind === 'visual').reverse(), ...p.tracks.filter(t => t.kind === 'audio').reverse()]
const setZoom = (z: number) => useEditor.setState({ zoom: clamp(z, 3, 400) })

export function Timeline() {
  const p = useEditor(s => s.project)!, { zoom, snap, selection } = useEditor(), box = useRef<HTMLDivElement>(null), [view, setView] = useState({ left: 0, width: 800 }), [mark, setMark] = useState<number | null>(null), [carry, setCarry] = useState(false), [layer, setLayer] = useState<string | null>(null), [rope, setRope] = useState<{ l: number; t: number; r: number; b: number } | null>(null), several = useView(s => s.multi), [extra, setExtra] = useState<'voice' | 'highlight' | null>(null), marked = !!p.marks?.length
  const phone = usePhone(), byFinger = useTouch(), slim = phone || byFinger, HEAD = slim ? 46 : 128, head = useRef(HEAD); head.current = HEAD
  const dur = projectDuration(p), width = Math.max(view.width - HEAD, (dur + 4) * zoom + 160)
  // scenes pile up many layers: the timeline opens on one that has something at the playhead, not on empty rows
  useEffect(() => {
    const el = box.current!, ro = new ResizeObserver(() => {
      if (!el.clientHeight) return
      ro.disconnect()
      const now = useEditor.getState().project, { t } = usePlayback.getState(), busy = (id?: string) => !!now?.tracks.find(k => k.id === id)?.clips.some(c => c.start <= t + 0.01 && clipEnd(c) > t)
      const rows = [...el.querySelectorAll<HTMLElement>('[data-track]')], top = el.getBoundingClientRect().top, first = rows.find(r => busy(r.dataset.track)), ruler = rows[0] ? rows[0].getBoundingClientRect().top - top : 0
      if (first && first.getBoundingClientRect().bottom - top > el.clientHeight) el.scrollTop += first.getBoundingClientRect().top - top - ruler
    })
    ro.observe(el); return () => ro.disconnect()
  }, [])
  useEffect(() => { const el = box.current!, ro = new ResizeObserver(() => setView({ left: el.scrollLeft, width: el.clientWidth })); ro.observe(el); return () => ro.disconnect() }, [])
  const last = useRef(zoom)
  const fit = () => { if (dur) { const z = clamp((view.width - HEAD - 60) / dur, 3, 400); last.current = z; setZoom(z); box.current!.scrollLeft = 0 } }
  // the first clips set the zoom, so a ten second clip does not start out as a sliver
  const empty = useRef(!dur); useEffect(() => { if (empty.current && dur) { empty.current = false; setZoom(clamp((view.width - HEAD - 60) / dur / 1.6, 8, 120)) } else if (!dur) empty.current = true }, [dur]) // eslint-disable-line
  // zoom around the fingers, or around the playhead
  const pivot = useRef<number | null>(null)
  useLayoutEffect(() => { const el = box.current!, HEAD = head.current; if (last.current !== zoom) { const { t } = usePlayback.getState(), x = t * last.current - el.scrollLeft, anchor = pivot.current ?? (x > 0 && x < el.clientWidth - HEAD ? x : (el.clientWidth - HEAD) / 2), at = (el.scrollLeft + anchor) / last.current; el.scrollLeft = at * zoom - anchor; last.current = zoom } }, [zoom])
  useEffect(() => { const el = box.current!, wheel = (e: WheelEvent) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); setZoom(useEditor.getState().zoom * Math.exp(-e.deltaY * 0.002)) } else if (e.shiftKey) { e.preventDefault(); el.scrollLeft += e.deltaY } }; el.addEventListener('wheel', wheel, { passive: false }); return () => el.removeEventListener('wheel', wheel) }, [])
  // a held clip must not scroll the timeline away, and two fingers change the zoom
  const held = useRef(false)
  useEffect(() => {
    const el = box.current!; let from: { d: number; zoom: number } | null = null
    const gap = (e: TouchEvent) => Math.max(20, Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY))
    const start = (e: TouchEvent) => { from = e.touches.length === 2 && !held.current ? { d: gap(e), zoom: useEditor.getState().zoom } : null }
    const move = (e: TouchEvent) => {
      if ((held.current || from) && e.cancelable) e.preventDefault()
      if (from && e.touches.length === 2) { pivot.current = Math.max(0, (e.touches[0].clientX + e.touches[1].clientX) / 2 - el.getBoundingClientRect().left - head.current); setZoom((from.zoom * gap(e)) / from.d) }
    }
    const end = (e: TouchEvent) => { if (e.touches.length < 2) { from = null; pivot.current = null } }
    el.addEventListener('touchstart', start, { passive: true }); el.addEventListener('touchmove', move, { passive: false }); el.addEventListener('touchend', end); el.addEventListener('touchcancel', end)
    return () => { el.removeEventListener('touchstart', start); el.removeEventListener('touchmove', move); el.removeEventListener('touchend', end); el.removeEventListener('touchcancel', end) }
  }, [])
  useEffect(() => usePlayback.subscribe((s, o) => { const el = box.current, HEAD = head.current; if (!el || s.t === o.t) return; const x = s.t * useEditor.getState().zoom, w = el.clientWidth - HEAD; if (s.playing ? x > el.scrollLeft + w - 40 || x < el.scrollLeft : x > el.scrollLeft + w || x < el.scrollLeft - 1) el.scrollLeft = Math.max(0, x - (s.playing ? 60 : w / 2)) }), [])

  const timeAt = (x: number) => { const el = box.current!, r = el.getBoundingClientRect(); return Math.max(0, (x - r.left - HEAD + el.scrollLeft) / useEditor.getState().zoom) }
  const onFrame = (t: number) => Math.round(t * p.fps) / p.fps
  // what is drawn inside clips covers the screen and a little more, in steps, so a scroll does not redraw it each time
  const seen = [Math.floor((view.left - 80) / 256) * 256, Math.ceil((view.left + view.width + 80) / 256) * 256] as const
  /** Pulls a time to the playhead, to a clip edge or to a mark when it is within 8 px, or else to a beat. */
  const pull = (base: Project, skip: string[], times: number[], off: boolean) => {
    if (!useEditor.getState().snap || off) { setMark(null); return 0 }
    const marks = [0, usePlayback.getState().t, ...(base.marks ?? []).map(m => m.t), ...base.tracks.flatMap(t => t.clips).filter(c => !skip.includes(c.id)).flatMap(c => [c.start, clipEnd(c)])]
    let by = 8 / zoom, at: number | null = null
    for (const m of marks) for (const t of times) if (Math.abs(m - t) < Math.abs(by)) { by = m - t; at = m }
    if (at === null) for (const t of times) { const b = toBeat(base, t, zoom, skip); if (b !== undefined && Math.abs(b - t) < Math.abs(by)) { by = b - t; at = b } }
    setMark(at); return at === null ? 0 : by
  }
  const trackAt = (y: number) => { for (const el of box.current!.querySelectorAll<HTMLElement>('[data-track]')) { const r = el.getBoundingClientRect(); if (y >= r.top && y < r.bottom) return el.dataset.track! } return y < box.current!.querySelector('[data-track]')!.getBoundingClientRect().top ? 'top' : 'bottom' }

  const grab = (e: React.PointerEvent, c: Clip, locked: boolean) => {
    const multi = isMulti(), add = multi || e.shiftKey || e.ctrlKey || e.metaKey, had = selection.includes(c.id)
    if (e.button !== 0) return
    if (e.pointerType !== 'mouse' && !held.current) {
      e.stopPropagation()
      touch(e, () => { pickClip(p, c.id, multi); if (had && !multi && selection.length > 1) select([c.id]) }, locked ? undefined : () => { held.current = true; grab(e, c, locked) })
      return
    }
    // selecting several: what is already picked stays until the pointer comes up, so all of it can be dragged
    if (!(multi && had && !locked)) pickClip(p, c.id, add)
    if (locked) { e.stopPropagation(); return }
    const ids = useEditor.getState().selection, base = useEditor.getState().project!, key = `clip${++serial}`
    const many = ids.map(id => findClip(base, id)!).filter(Boolean)
    drag(e, (dx, _dy, ev) => {
      if (!ids.includes(c.id)) return
      setCarry(true)
      let dt = onFrame(dx / zoom)
      dt += pull(base, ids, many.flatMap(f => [f.clip.start + dt, clipEnd(f.clip) + dt]), ev.altKey)
      if (ids.length > 1) { edit(d => { moveClips(d, ids, dt) }, key, base); return }
      const on = trackAt(ev.clientY), kind = c.type === 'audio' ? 'audio' : 'visual'
      edit(d => {
        let to = d.tracks.find(t => t.id === on)
        if (!to && on === (kind === 'visual' ? 'top' : 'bottom')) to = addTrack(d, kind)
        if (!to || to.kind !== kind || to.locked) to = findClip(d, c.id)!.track
        dropClip(d, c.id, to.id, c.start + dt, timeAt(ev.clientX))
      }, key, base)
    }, moved => { const byMouse = !held.current; held.current = false; if (!moved && multi && had && byMouse) pickClip(p, c.id, true); setMark(null); setCarry(false); endMerge(); if (!moved && had && !add && selection.length > 1) select([c.id]) })
  }
  const trim = (e: React.PointerEvent, c: Clip, edge: 'start' | 'end') => {
    const base = useEditor.getState().project!, key = `trim${++serial}`, from = edge === 'start' ? c.start : clipEnd(c), src = srcDur(c)
    select([c.id])
    drag(e, (dx, _dy, ev) => { let t = onFrame(from + dx / zoom); t += pull(base, [c.id], [t], ev.altKey); edit(d => trimClip(d, c.id, edge, t, src), key, base) }, () => { setMark(null); endMerge() })
  }
  const scrub = (e: React.PointerEvent) => { const was = usePlayback.getState().playing; if (was) player.pause(); const go = (ev: { clientX: number; altKey: boolean }) => { const t = onFrame(timeAt(ev.clientX)); player.jump((ev.altKey ? undefined : toBeat(p, t, zoom, [], 6)) ?? t) }; go(e); drag(e, (_x, _y, ev) => go(ev)) }
  /** A box drawn over the lanes picks every clip it touches. `add` keeps what was picked before. */
  const lasso = (e: React.PointerEvent, add: boolean) => {
    const keep = add ? useEditor.getState().selection : [], body = box.current!.querySelector('.tl-body')!, at = (ev: { clientX: number; clientY: number }) => { const r = body.getBoundingClientRect(); return [ev.clientX - r.left, ev.clientY - r.top] }, [x0, y0] = at(e)
    if (!add) select([])
    drag(e, (_x, _y, ev) => {
      const [x, y] = at(ev), b = { l: Math.max(HEAD, Math.min(x0, x)), t: Math.min(y0, y), r: Math.max(HEAD, x0, x), b: Math.max(y0, y) }, top = body.getBoundingClientRect().top, ids = new Set(keep)
      for (const el of body.querySelectorAll<HTMLElement>('[data-track]')) { const r = el.getBoundingClientRect(), t = p.tracks.find(q => q.id === el.dataset.track); if (!t || t.locked || r.bottom - top < b.t || r.top - top > b.b) continue; for (const c of t.clips) if (HEAD + c.start * zoom < b.r && HEAD + clipEnd(c) * zoom > b.l) mates(p, c.id).forEach(i => ids.add(i)) }
      setRope(b); select([...ids])
    }, () => setRope(null))
  }
  const flag = (t: Track, k: 'muted' | 'hidden' | 'locked') => { endMerge(); edit(d => { const x = d.tracks.find(y => y.id === t.id)!; x[k] = !x[k] }); endMerge() }
  const list = rows(p), hasClip = selection.length > 0

  return <section className="timeline" style={{ ['--lane' as string]: `${HEAD}px` }} aria-label={tr('Timeline', 'Linha do tempo')}>
    <div className="tl-tools">
      <IconButton icon="cut" label={tr('Split at the playhead (S)', 'Dividir no cursor (S)')} onClick={split} disabled={!dur} /><IconButton icon="copy" label={tr('Duplicate (Ctrl+D)', 'Duplicar (Ctrl+D)')} onClick={duplicate} disabled={!hasClip} /><IconButton icon="trash" label={tr('Delete (Del)', 'Excluir (Del)')} onClick={() => remove()} disabled={!hasClip} />
      <button type="button" className="btn small" disabled={!hasClip} onClick={() => remove(true)} title="Shift+Del" data-wide>{tr('Delete and close gap', 'Excluir e fechar o espaço')}</button>
      <MarkButton p={p} />{marked && <button type="button" className="btn small" data-wide onClick={() => setExtra('highlight')}>{tr('Highlight cut', 'Cortar destaques')}</button>}<IconButton icon="mic" label={tr('Record narration', 'Gravar narração')} onClick={() => setExtra('voice')} />
      <span className="spacer" /><IconButton icon="magnet" on={snap} label={tr('Snapping', 'Encaixe')} onClick={() => useEditor.setState({ snap: !snap })} /><BeatSnapButton p={p} />
      <button type="button" className="btn small" onClick={fit} disabled={!dur}>{tr('Fit', 'Ajustar')}</button>
      <input type="range" className="zoom" data-wide aria-label={tr('Zoom', 'Zoom')} min={Math.log(3)} max={Math.log(400)} step="0.01" value={Math.log(zoom)} style={{ ['--fill' as string]: `${((Math.log(zoom) - Math.log(3)) / (Math.log(400) - Math.log(3))) * 100}%` }} onChange={e => setZoom(Math.exp(+e.target.value))} />
    </div>
    <div className={`tl-scroll ${carry ? 'carry' : ''}`} ref={box} onScroll={e => setView({ left: e.currentTarget.scrollLeft, width: e.currentTarget.clientWidth })}
      onDragOver={e => { if (e.dataTransfer.types.includes('text/x-starvault')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy' } }}
      onDrop={e => { if (dropOnSlot(e)) return; const a = getAsset(e.dataTransfer.getData('text/x-starvault')); if (!a) return; e.preventDefault(); e.stopPropagation(); const on = trackAt(e.clientY), t = p.tracks.find(x => x.id === on && !x.locked && x.kind === (a.type === 'audio' ? 'audio' : 'visual')); addAsset(a, { start: onFrame(timeAt(e.clientX)), track: t?.id }) }}>
      <div className="tl-body" style={{ width: width + HEAD }} onPointerDown={e => { if (e.target === e.currentTarget && e.pointerType === 'mouse' && e.button === 0) lasso(e, several || e.shiftKey || e.ctrlKey || e.metaKey) }}>
        <div className="tl-ruler" onPointerDown={scrub}><i className="corner-cell" /><Ruler head={HEAD} zoom={zoom} from={view.left / zoom} to={(view.left + view.width) / zoom} /><BeatRuler p={p} head={HEAD} zoom={zoom} from={seen[0]} to={seen[1]} /><MarkFlags p={p} head={HEAD} zoom={zoom} /><Playhead head={HEAD} zoom={zoom} gem /></div>
        {list.map(t => <div key={t.id} className={`lane ${t.kind} ${t.hidden || (t.kind === 'audio' && t.muted) ? 'off' : ''} ${t.locked ? 'locked' : ''}`} data-track={t.id}>
          {slim ? <button type="button" className="lane-head" aria-label={tr(`Options for layer ${t.name}`, `Opções da camada ${t.name}`)} onClick={() => setLayer(t.id)}><b className={t.name.length > 4 ? 'long' : undefined}>{t.name}</b>{(t.locked || t.hidden || t.muted) && <Icon name={t.locked ? 'lock' : t.hidden ? 'eyeoff' : 'mute'} size={14} />}</button> : <div className="lane-head"><b>{t.name}</b>
            {t.kind === 'visual' && <IconButton icon={t.hidden ? 'eyeoff' : 'eye'} on={t.hidden} label={t.hidden ? tr(`Show ${t.name}`, `Mostrar ${t.name}`) : tr(`Hide ${t.name}`, `Ocultar ${t.name}`)} onClick={() => flag(t, 'hidden')} />}
            <IconButton icon={t.muted ? 'mute' : 'sound'} on={t.muted} label={t.muted ? tr(`Unmute ${t.name}`, `Ativar som de ${t.name}`) : tr(`Mute ${t.name}`, `Silenciar ${t.name}`)} onClick={() => flag(t, 'muted')} />
            <IconButton icon={t.locked ? 'lock' : 'unlock'} on={t.locked} label={t.locked ? tr(`Unlock ${t.name}`, `Desbloquear ${t.name}`) : tr(`Lock ${t.name}`, `Bloquear ${t.name}`)} onClick={() => flag(t, 'locked')} />
          </div>}
          <div className="lane-clips" onPointerDown={e => { if (e.target !== e.currentTarget) return; if (e.pointerType !== 'mouse') touch(e, () => { if (!several) select([]); player.pause(); player.jump(onFrame(timeAt(e.clientX))) }); else if (e.button === 0 && (several || e.shiftKey || e.ctrlKey || e.metaKey)) lasso(e, true); else { select([]); scrub(e) } }}>
            {t.clips.map(c => <ClipView key={c.id} c={c} zoom={zoom} seen={seen} on={selection.includes(c.id)} trims={!several && (!byFinger || (selection.length === 1 && selection[0] === c.id))} grab={e => grab(e, c, t.locked)} trim={(e, edge) => trim(e, c, edge)} locked={t.locked} />)}
            {!dur && t.kind === 'visual' && <p className="tl-empty">{phone ? tr('Tap Add to pick a scene or a clip.', 'Toque em Adicionar e escolha uma cena ou clipe.') : tr('Click a clip in the library, or drop files here.', 'Clique em um clipe da biblioteca ou solte arquivos aqui.')}</p>}
          </div></div>)}
        <div className="add-tracks"><Menu label={tr('Layers', 'Camadas')} items={[
          { label: tr('Add picture layer', 'Adicionar camada de imagem'), run: () => edit(d => { addTrack(d, 'visual') }) }, { label: tr('Add sound layer', 'Adicionar camada de som'), run: () => edit(d => { addTrack(d, 'audio') }) },
          ...(p.kind === 'video' ? [{ label: tr('Captions', 'Legendas'), run: () => openCaptions() }] : []),
          { label: tr('Remove empty layers', 'Remover camadas vazias'), run: () => edit(d => { const keep = d.tracks.filter(t => t.clips.length); d.tracks = keep.some(t => t.kind === 'visual') ? keep : [d.tracks.find(t => t.kind === 'visual')!, ...keep] }) },
          ...(slim ? [] : [{ label: tr('Cut on the beat', 'Cortar na batida'), run: () => openCut() }])]} /></div>
        {rope && <i className="lasso" style={{ left: rope.l, top: rope.t, width: rope.r - rope.l, height: rope.b - rope.t }} />}
        {mark !== null && <i className="snap-mark" style={{ left: HEAD + mark * zoom }} />}
        <Playhead head={HEAD} zoom={zoom} />
      </div>
    </div>
    {phone && marked && !hasClip && extra !== 'voice' && <button type="button" className="btn small cut-chip" onClick={() => setExtra('highlight')}>{tr('Highlight cut', 'Cortar destaques')}</button>}
    {extra === 'voice' && <Recorder onClose={() => setExtra(null)} />}{extra === 'highlight' && <HighlightDialog p={p} onClose={() => setExtra(null)} />}<BeatDialog p={p} />
    {p.tracks.filter(t => t.id === layer).map(t => <Dialog key={t.id} title={tr(`Layer ${t.name}`, `Camada ${t.name}`)} onClose={() => setLayer(null)}><div className="sheet-list">
      {t.kind === 'visual' && <button type="button" aria-pressed={t.hidden} onClick={() => flag(t, 'hidden')}><Icon name={t.hidden ? 'eyeoff' : 'eye'} />{t.hidden ? tr('Hidden. Tap to show', 'Oculta. Toque para mostrar') : tr('Hide this layer', 'Ocultar esta camada')}</button>}
      <button type="button" aria-pressed={t.muted} onClick={() => flag(t, 'muted')}><Icon name={t.muted ? 'mute' : 'sound'} />{t.muted ? tr('Muted. Tap to hear it', 'Sem som. Toque para ouvir') : tr('Mute this layer', 'Silenciar esta camada')}</button>
      <button type="button" aria-pressed={t.locked} onClick={() => flag(t, 'locked')}><Icon name={t.locked ? 'lock' : 'unlock'} />{t.locked ? tr('Locked. Tap to unlock', 'Bloqueada. Toque para liberar') : tr('Lock this layer', 'Bloquear esta camada')}</button>
      {t.kind === 'visual' && !t.locked && t.clips.length > 0 && <button type="button" onClick={() => { setLayer(null); openCut(t.id) }}><Icon name="beat" />{tr('Cut this layer on the beat', 'Cortar esta camada na batida')}</button>}
    </div></Dialog>)}
  </section>
}

const Playhead = ({ head, zoom, gem }: { head: number; zoom: number; gem?: boolean }) => { const t = usePlayback(s => s.t); return <i className={gem ? 'playhead gem-head' : 'playhead'} style={{ transform: `translateX(${head + t * zoom}px)` }} /> }
const STEPS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600]
function Ruler({ head, zoom, from, to }: { head: number; zoom: number; from: number; to: number }) {
  const step = STEPS.find(s => s * zoom >= 76) ?? 600, out = []
  for (let i = Math.max(0, Math.floor(from / step) - 1); i * step <= to; i++) { const t = i * step; out.push(<span key={i} style={{ left: head + t * zoom, width: step * zoom }}>{step < 1 ? `${fmtTime(t).slice(0, 5)}.${Math.round((t % 1) * 10)}` : fmtTime(t).slice(0, 5)}</span>) }
  return <>{out}</>
}

const ClipView = memo(function ClipView({ c, zoom, seen, on, grab, trim, locked, trims }: { seen: readonly [number, number]; trims: boolean; c: Clip; zoom: number; on: boolean; locked: boolean; grab: (e: React.PointerEvent) => void; trim: (e: React.PointerEvent, edge: 'start' | 'end') => void }) {
  const a = getAsset(c.asset), w = Math.max(3, c.duration * zoom), from = a?.duration ? c.in / a.duration : 0, to = a?.duration ? (c.in + c.duration * pace(c)) / a.duration : 1
  const name = c.type === 'text' ? c.text!.text.replace(/\n/g, ' ') : c.name, missing = c.asset && !a
  const tile = 46 * ((a?.w ?? 16) / (a?.h ?? 9)), n = a?.strip ? Math.min(60, Math.ceil(w / tile)) : 0
  const keys = on ? [...new Set(Object.values(c.keys).flat().map(k => Math.round(k.t * 100) / 100))].filter(t => t >= 0 && t <= c.duration) : []
  return <div className={`clip ${c.type} ${on ? 'on' : ''} ${on && trims ? 'solo' : ''} ${missing ? 'missing' : ''}`} data-slot={c.slot ? c.id : undefined} style={{ left: c.start * zoom, width: w }} onPointerDown={grab} title={c.slot || name}>
    {n > 0 && <span className="tiles">{Array.from({ length: n }, (_, i) => { const at = clamp(from + ((i + 0.5) * (to - from)) / Math.max(1, w / tile), 0, 0.999); return <i key={i} style={{ width: tile, backgroundImage: `url("${a!.strip}")`, backgroundPositionX: `${(Math.floor(at * 10) / 9) * 100}%` }} /> })}</span>}
    {c.type === 'image' && a?.thumb && <span className="tiles one"><img src={a.thumb} alt="" /></span>}
    {a && (a.type === 'audio' || a.audio) && c.volume > 0 && !c.freeze && w > 12 && <ClipWave c={c} zoom={zoom} from={Math.max(0, seen[0] - c.start * zoom)} to={Math.min(w, seen[1] - c.start * zoom)} />}
    <b>{missing ? tr('File missing', 'Arquivo ausente') : name}</b>
    {c.transition.type !== 'none' && <i className="trans" style={{ width: Math.max(10, c.transition.dur * zoom) }} />}
    {keys.map(t => <i key={t} className="key" style={{ left: t * zoom }} />)}
    {!locked && w > 14 && trims && <><i className="edge s" onPointerDown={e => trim(e, 'start')} /><i className="edge e" onPointerDown={e => trim(e, 'end')} /></>}
  </div>
})
