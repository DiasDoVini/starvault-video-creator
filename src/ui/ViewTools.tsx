import { useEffect, type RefObject } from 'react'
import { player } from '../engine/player'
import { tr } from '../i18n'
import { edit, endMerge, useEditor } from '../store/editor'
import { group, ungroup } from './arrange'
import { IconButton } from './bits'
import { fitView, isMulti, setMulti, useView, zoomAt, zoomBy } from './view'

const Several = () => { const multi = useView(s => s.multi); return <IconButton icon="several" on={multi} label={tr('Select several', 'Selecionar vários')} onClick={() => setMulti(!multi)} /> }
/** On a wide screen these sit in the bar under the preview. `scale` is screen pixels per canvas pixel. */
export const ViewTools = ({ scale }: { scale: number }) => { const z = useView(s => s.z); return <><Several />
  <IconButton icon="minus" label={tr('Zoom the preview out', 'Afastar a prévia')} onClick={() => zoomBy(1 / 1.25)} /><output className="view-zoom" aria-label={tr('Preview zoom', 'Zoom da prévia')}>{Math.round(scale * 100)}%</output><IconButton icon="plus" label={tr('Zoom the preview in', 'Aproximar a prévia')} onClick={() => zoomBy(1.25)} />
  <button type="button" className="btn small" disabled={z === 1} onClick={fitView} aria-label={tr('Fit the preview', 'Ajustar a prévia')}>{tr('Fit', 'Ajustar')}</button></> }
/** Elsewhere they float over a corner of the preview. Fingers zoom by pinching, so they only need the way back. */
export const FloatTools = ({ scale, fingers }: { scale: number; fingers: boolean }) => { const z = useView(s => s.z); return <div className="view-float">{fingers ? <>{z !== 1 && <button type="button" className="btn small" onClick={fitView} aria-label={tr('Fit the preview', 'Ajustar a prévia')}>{tr('Fit', 'Ajustar')}</button>}<Several /></> : <ViewTools scale={scale} />}</div> }

/** Says that taps now add up, how many things are picked, and how to stop. */
export function SeveralBar() {
  const multi = useView(s => s.multi), n = useEditor(s => s.selection.length)
  return !multi ? null : <div className="several-bar"><span role="status">{n ? (n === 1 ? tr('1 selected', '1 selecionado') : tr(`${n} selected`, `${n} selecionados`)) : tr('Tap what you want to select', 'Toque no que quer selecionar')}</span><button type="button" className="btn small primary" onClick={() => setMulti(false)}>{tr('Done', 'Pronto')}</button></div>
}

/** Wheel zoom, the space bar as a hand, and the keys that belong to selecting several things. */
export function useViewInput(area: RefObject<HTMLDivElement | null>, moved: RefObject<boolean>) {
  useEffect(() => {
    const el = area.current!
    const wheel = (e: WheelEvent) => {
      const s = useView.getState(), r = el.getBoundingClientRect()
      if (e.buttons) { e.preventDefault(); return } // not in the middle of a drag
      if (e.ctrlKey || e.metaKey) { e.preventDefault(); const step = Math.max(-120, Math.min(120, e.deltaY)); useView.setState(zoomAt(s, s.z * Math.exp(-step * (Math.abs(step) < 30 ? 0.01 : 0.002)), e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2, s.room)) } // small steps come from a touchpad
      else if (s.z > 1) { e.preventDefault(); const across = e.shiftKey && !e.deltaX; useView.setState(zoomAt({ z: s.z, x: s.x - (across ? e.deltaY : e.deltaX), y: s.y - (across ? 0 : e.deltaY) }, s.z, 0, 0, s.room)) }
    }
    const busy = (e: Event) => { const t = e.target as HTMLElement; return !!t.matches?.('input:not([type=range]):not([type=checkbox]):not([type=color]), textarea, select') || !!document.querySelector('dialog[open]') }
    const own = (e: Event) => { e.preventDefault(); e.stopImmediatePropagation() }
    const down = (e: KeyboardEvent) => {
      if (busy(e)) return
      const { project: p, selection } = useEditor.getState(), t = e.target as HTMLElement
      if (e.key === ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (useView.getState().hand) { own(e); return }
        // over the preview the bar waits: a drag moves the view, a plain press still plays
        if (el.matches(':hover') && !t.matches?.(':is(button, summary, a, input):focus-visible')) { own(e); t.blur?.(); moved.current = false; useView.setState({ hand: true }) }
      } else if (e.key === 'Escape' && isMulti()) { own(e); setMulti(false) }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'g' && p) { own(e); if (selection.length) { endMerge(); edit(d => (e.shiftKey ? ungroup : group)(d, selection)); endMerge() } }
    }
    const up = (e: KeyboardEvent) => { if (e.key !== ' ' || !useView.getState().hand) return; own(e); useView.setState({ hand: false }); if (!moved.current) player.toggle() }
    const blur = () => useView.setState({ hand: false })
    el.addEventListener('wheel', wheel, { passive: false }); addEventListener('keydown', down, true); addEventListener('keyup', up, true); addEventListener('blur', blur)
    return () => { el.removeEventListener('wheel', wheel); removeEventListener('keydown', down, true); removeEventListener('keyup', up, true); removeEventListener('blur', blur) }
  }, []) // eslint-disable-line
}
