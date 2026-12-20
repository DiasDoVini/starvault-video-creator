// Marked moments: the key and button that make them, their flags on the ruler, and the highlight cut.
import { useEffect, useState } from 'react'
import { player } from '../engine/player'
import { tr } from '../i18n'
import { fmtTime, projectDuration } from '../model/ops'
import { addMark, highlightCut, highlightRanges, mainTrack, moveMark, nearMark, otherTracks, removeMark } from '../model/marks'
import type { Project } from '../model/types'
import { edit, endMerge, select, useEditor, usePlayback } from '../store/editor'
import { beatsOf, ready, soundOf, useHeard } from '../engine/listen'
import { beatRanges } from '../model/beats'
import { toBeat } from './Beats'
import { drag } from './act'
import { Check, Dialog, IconButton, Range, toast } from './bits'

const at = (p: Project, t: number) => nearMark(p, t, 0.6 / p.fps)
/** Marks the playhead. When the preview stands still on a mark, removes it. */
export function toggleMark() {
  const p = useEditor.getState().project, { t, playing } = usePlayback.getState()
  if (!p || p.kind === 'image' || !projectDuration(p)) return
  const hit = playing ? nearMark(p, t, 0.2) : at(p, t)
  if (hit && playing) return // a double press
  endMerge(); edit(d => { if (hit) removeMark(d, hit.id); else addMark(d, t) }); endMerge()
  if (!hit && !p.marks?.length) toast(tr('Moment marked. Mark the others too, then use Highlight cut to keep only those parts.', 'Momento marcado. Marque os outros e use Cortar destaques para ficar só com essas partes.'))
}
export function MarkButton({ p }: { p: Project }) {
  const on = usePlayback(s => !s.playing && !!at(p, s.t))
  return <IconButton icon="flag" on={on} className="mark-btn" label={on ? tr('Remove this mark (M)', 'Remover esta marca (M)') : tr('Mark this moment (M)', 'Marcar este momento (M)')} onClick={toggleMark} disabled={!projectDuration(p)} />
}
let serial = 0
/** The flags on the ruler. A click goes to the moment, and dragging moves the mark. */
export function MarkFlags({ p, head, zoom }: { p: Project; head: number; zoom: number }) {
  const here = usePlayback(s => (s.playing ? undefined : at(p, s.t)?.id))
  return <>{p.marks?.map(m => <button type="button" key={m.id} className={`mark ${here === m.id ? 'on' : ''}`} style={{ left: head + m.t * zoom }} aria-label={tr(`Mark at ${fmtTime(m.t, p.fps)}`, `Marca em ${fmtTime(m.t, p.fps)}`)} title={tr('Click to go there, drag to move', 'Clique para ir até ela, arraste para mover')}
    onClick={e => { if (!e.detail) { player.pause(); player.jump(m.t) } }} onPointerDown={e => {
      const base = useEditor.getState().project!, key = `mark${++serial}`
      player.pause(); player.jump(m.t)
      drag(e, (dx, _y, ev) => { const to = Math.round((m.t + dx / zoom) * p.fps) / p.fps, t = Math.max(0, Math.min(projectDuration(base), (ev.altKey ? undefined : toBeat(base, to, zoom)) ?? to)); edit(d => moveMark(d, m.id, t), key, base); player.jump(t) }, endMerge)
    }} />)}</>
}

const last = { before: 4, after: 2, beat: false }
export function HighlightDialog({ p, onClose }: { p: Project; onClose: () => void }) {
  const [before, setBefore] = useState(last.before), [after, setAfter] = useState(last.after), others = otherTracks(p), main = mainTrack(p), [keep, setKeep] = useState<string[]>([]), [beat, setBeat] = useState(last.beat), rhythm = useHeard(() => beatsOf(p).length > 1)
  useEffect(() => { void ready(p) }, []) // eslint-disable-line
  const cutting = [main?.id ?? '', ...others.filter(t => !keep.includes(t.id)).map(t => t.id)], plain = highlightRanges(p, before, after), ranges = beat && rhythm ? beatRanges(p, plain, soundOf(p), cutting) : plain, len = ranges.reduce((n, [a, b]) => n + b - a, 0), n = p.marks?.length ?? 0, locked = p.tracks.some(t => t.locked && t.clips.length), sec = (v: number) => `${v.toFixed(1)} s`
  const cut = () => {
    if (!main) return
    Object.assign(last, { before, after, beat }); player.pause()
    endMerge(); edit(d => { highlightCut(d, ranges, cutting) }); endMerge()
    select([]); player.jump(0); onClose()
    toast(tr(`Highlight cut made, ${sec(len)} long. Undo brings everything back.`, `Destaques cortados, com ${sec(len)}. Desfazer traz tudo de volta.`))
  }
  return <Dialog title={tr('Highlight cut', 'Cortar destaques')} onClose={onClose}>
    <p>{tr('Keeps the seconds around each mark, removes the rest and joins the parts.', 'Mantém os segundos em volta de cada marca, remove o resto e junta as partes.')}</p>
    <div><Range label={tr('Before', 'Antes')} value={before} min={0} max={20} step={0.5} show={sec} onChange={setBefore} /><Range label={tr('After', 'Depois')} value={after} min={0} max={20} step={0.5} show={sec} onChange={setAfter} />{rhythm && <Check label={tr('Round the parts to the beat of the music', 'Arredondar as partes para a batida da música')} value={beat} onChange={setBeat} />}</div>
    {others.length > 0 && <div className="cut-layers"><h3>{tr(`Layer ${main?.name} is cut. Cut these too?`, `A camada ${main?.name} será cortada. Cortar estas também?`)}</h3>
      {others.map(t => <Check key={t.id} label={`${t.name}: ${t.clips.length === 1 ? t.clips[0].name.slice(0, 40) : tr(`${t.clips.length} clips`, `${t.clips.length} clipes`)}`} value={!keep.includes(t.id)} onChange={v => setKeep(v ? keep.filter(k => k !== t.id) : [...keep, t.id])} />)}
      <p className="hint">{tr('Ticked layers stay in sync. The others, such as background music, are not cut: they only stop where the new video ends.', 'As camadas marcadas continuam sincronizadas. As outras, como a música de fundo, não são cortadas: só param onde o novo vídeo termina.')}</p></div>}
    {locked && <p className="hint">{tr('Locked layers are not touched.', 'Camadas bloqueadas não são alteradas.')}</p>}
    <div className="mark-list">{p.marks?.map(m => <span key={m.id}>{fmtTime(m.t, p.fps)}<IconButton icon="close" label={tr(`Delete the mark at ${fmtTime(m.t, p.fps)}`, `Excluir a marca em ${fmtTime(m.t, p.fps)}`)} onClick={() => { endMerge(); edit(d => removeMark(d, m.id)); endMerge() }} /></span>)}
      {n > 1 && <button type="button" className="link" onClick={() => { endMerge(); edit(d => { d.marks = [] }); endMerge() }}>{tr('Delete all', 'Excluir todas')}</button>}</div>
    <p className="banner">{!main ? tr('Every layer with clips is locked. Unlock one first.', 'Todas as camadas com clipes estão bloqueadas. Desbloqueie uma primeiro.') : !len ? tr('Nothing would be left. Add a mark or more seconds.', 'Não sobraria nada. Adicione uma marca ou mais segundos.') : tr(`${ranges.length === 1 ? '1 part' : `${ranges.length} parts`}, ${sec(len)} of ${sec(projectDuration(p))}.`, `${ranges.length === 1 ? '1 parte' : `${ranges.length} partes`}, ${sec(len)} de ${sec(projectDuration(p))}.`)}</p>
    <footer><button type="button" className="btn" onClick={onClose}>{tr('Cancel', 'Cancelar')}</button><button type="button" className="btn primary" disabled={!len || !main} onClick={cut}>{tr('Make the cut', 'Cortar')}</button></footer>
  </Dialog>
}
