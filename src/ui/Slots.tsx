// The places a ready-made video keeps for the person's footage: the button on the canvas, the list, the dialog and dropping files on them.
import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { player } from '../engine/player'
import { nameOf, tr } from '../i18n'
import { findClip, fmtTime, projectDuration } from '../model/ops'
import { emptySlots, fillSlot, slotAt, slotsOf } from '../model/slots'
import type { Asset, Clip, Project } from '../model/types'
import { edit, endMerge, select, useEditor, usePlayback } from '../store/editor'
import { getAsset, importMedia, mediaType, refOf, useLibrary } from '../store/library'
import { Dialog, Icon, oops, toast } from './bits'

/** The place being filled, and the footage picked for it when only its starting point is missing. */
const useSlot = create<{ id: string; asset: Asset | null }>(() => ({ id: '', asset: null }))
export const openSlot = (id: string, asset: Asset | null = null) => { player.pause(); useSlot.setState({ id, asset }) }
const shut = () => useSlot.setState({ id: '', asset: null })
/** "Your footage: play 5" without the first part, for places where that is already said. */
const short = (c: Clip) => { const s = c.slot ?? '', i = s.indexOf(': '); return i < 0 ? s : s[i + 2].toUpperCase() + s.slice(i + 3) }

function put(id: string, a: Asset, from = 0) {
  let ok = false
  endMerge(); edit(d => { ok = fillSlot(d, id, { ref: refOf(a), type: a.type, name: nameOf(a), duration: a.duration }, from) }); endMerge()
  if (!ok) { toast(tr('That place is no longer in the project.', 'Esse lugar não está mais no projeto.'), { bad: true }); return }
  select([id]); shut()
  const c = findClip(useEditor.getState().project!, id)!.clip, left = emptySlots(useEditor.getState().project!).length
  toast([c.loop && tr('It is shorter than the place, so it repeats.', 'É mais curto que o lugar, então repete.'), left ? (left === 1 ? tr('1 place is still empty.', 'Falta 1 lugar vazio.') : tr(`${left} places are still empty.`, `Faltam ${left} lugares vazios.`)) : tr('Your footage is in place.', 'Seu vídeo está no lugar.')].filter(Boolean).join(' '))
}
const need = (id: string) => { const c = findClip(useEditor.getState().project!, id)?.clip; return c ? c.duration * c.speed : 0 }
/** Long footage needs a starting point. Anything else goes straight in. */
const choose = (id: string, a: Asset) => (a.type === 'video' && (a.duration ?? 0) > need(id) + 0.3 ? openSlot(id, a) : put(id, a))
/** Imports files into places. Several files fill this place and the next empty ones, in order. */
export async function filesToSlots(id: string, files: File[]) {
  const p = useEditor.getState().project, good = files.filter(f => ['video', 'image'].includes(mediaType(f) ?? ''))
  if (!p) return
  if (!good.length) { toast(tr('Use a video or an image here', 'Use um vídeo ou uma imagem aqui'), { bad: true }); return }
  const list = slotsOf(p), first = list.findIndex(c => c.id === id), ids = [id, ...list.slice(first + 1).filter(c => !c.asset).map(c => c.id), ...list.slice(0, Math.max(0, first)).filter(c => !c.asset).map(c => c.id)]
  shut()
  for (const [i, f] of good.slice(0, ids.length).entries()) {
    toast(tr(`Importing ${f.name}`, `Importando ${f.name}`))
    try { const a = await importMedia(f, f.name); if (useEditor.getState().project?.id !== p.id) return; if (good.length === 1) choose(ids[i], a); else put(ids[i], a) } catch (e) { oops(new Error(`${f.name}: ${(e as Error).message}`)) }
  }
  if (good.length > ids.length) toast(tr(`${good.length - ids.length} files had no place left`, `${good.length - ids.length} arquivos ficaram sem lugar`), { bad: true })
}
/** Takes a drop that landed on a place, on the canvas or on the timeline. Says whether it did. */
export function dropOnSlot(e: React.DragEvent): boolean {
  if (e.isDefaultPrevented()) return true // the timeline took it already, and the editor around it still has to hide its drop message
  const p = useEditor.getState().project, on = e.target as HTMLElement, files = [...e.dataTransfer.files], a = getAsset(e.dataTransfer.getData('text/x-starvault'))
  if (!p || p.kind === 'image' || !(files.length ? files.some(f => ['video', 'image'].includes(mediaType(f) ?? '')) : a?.type === 'video')) return false
  const t = usePlayback.getState().t, id = on.closest<HTMLElement>('[data-slot]')?.dataset.slot ?? (on.closest('.screen') ? slotAt(p, t)?.id : undefined)
  if (!id) return false
  e.preventDefault()
  if (files.length) void filesToSlots(id, files); else choose(id, a!)
  return true
}

/** Over the canvas while the playhead is on a place. */
export function SlotSpot({ p }: { p: Project }) {
  const t = usePlayback(s => (s.playing ? -1 : s.t)), end = projectDuration(p), c = t < 0 || p.kind === 'image' ? undefined : slotAt(p, t >= end && end ? end - 0.001 : t)
  if (!c) return null
  return <button type="button" className={`slot-spot ${c.asset ? 'sample' : ''}`} data-slot={c.id} onClick={() => openSlot(c.id)}><Icon name="plus" size={17} />{c.asset ? tr('Put your footage', 'Colocar seu vídeo') : tr('Put your footage here', 'Coloque seu vídeo aqui')}</button>
}
/** In the panel of a selected clip. */
export const SlotCard = ({ c }: { c: Clip }) => <div className="slot-card"><strong>{short(c)}</strong><p>{c.asset ? tr('This is an official clip holding the place. Put your own footage here: time and size stay.', 'Este é um clipe oficial guardando o lugar. Coloque seu vídeo aqui: tempo e tamanho continuam.') : tr('This place is empty. Put your footage here: time and size stay.', 'Este lugar está vazio. Coloque seu vídeo aqui: tempo e tamanho continuam.')}</p>
  <button type="button" className="btn primary" onClick={() => openSlot(c.id)}><Icon name="plus" size={17} />{tr('Put your footage', 'Colocar seu vídeo')}</button></div>
/** Every place left, at the top of the library. */
export function SlotsBar({ p }: { p: Project }) {
  const list = p.kind === 'image' ? [] : slotsOf(p), empty = list.filter(c => !c.asset).length
  if (!list.length) return null
  return <section className="slots-bar"><h3>{tr('Places for your footage', 'Lugares para o seu vídeo')}</h3><p className="hint">{empty ? (empty === 1 ? tr('1 is empty.', '1 está vazio.') : tr(`${empty} are empty.`, `${empty} estão vazios.`)) : tr('Official clips are holding them.', 'Clipes oficiais estão guardando os lugares.')} {tr('Pick one, or drop several files on the first.', 'Escolha um, ou solte vários arquivos no primeiro.')}</p>
    <ul>{list.map(c => <li key={c.id}><button type="button" data-slot={c.id} className={c.asset ? 'sample' : ''} onClick={() => { player.pause(); player.jump(c.start + c.duration / 2); openSlot(c.id) }}><span>{short(c)}</span><small>{fmtTime(c.start).slice(0, 5)}</small></button></li>)}</ul></section>
}
/** Said before exporting, because an empty place shows in the video. */
export function EmptyNote({ p }: { p: Project }) {
  const n = emptySlots(p).length
  return n ? <p className="banner bad">{n === 1 ? tr('1 place for your footage is still empty and will show in the video.', '1 lugar para o seu vídeo ainda está vazio e vai aparecer no vídeo.') : tr(`${n} places for your footage are still empty and will show in the video.`, `${n} lugares para o seu vídeo ainda estão vazios e vão aparecer no vídeo.`)}</p> : null
}

/** Rendered once by the editor. */
export function SlotHost() {
  const { id, asset } = useSlot(), p = useEditor(s => s.project), c = p && id ? findClip(p, id)?.clip : undefined
  useEffect(() => { if (id && !c?.slot) shut() }, [id, c?.slot])
  useEffect(() => shut, [])
  if (!c?.slot) return null
  return asset ? <Start key={asset.id} c={c} a={asset} /> : <Choose c={c} />
}
function Choose({ c }: { c: Clip }) {
  const { kit, user } = useLibrary(), file = useRef<HTMLInputElement>(null), mine = user.filter(a => a.type !== 'audio'), clips = kit.filter(a => a.type === 'video' && a.cat === 'gameplay')
  const grid = (list: Asset[]) => <ul className="assets swap">{list.map(a => <li key={refOf(a)} className="asset"><button type="button" onClick={() => choose(c.id, a)}><span className="pic">{a.thumb && <img src={a.thumb} alt="" loading="lazy" />}{a.duration && <b>{fmtTime(a.duration).slice(0, 5)}</b>}</span><span className="name">{nameOf(a)}</span></button></li>)}</ul>
  return <Dialog title={short(c)} wide onClose={shut}><div className="slot-choose">
    <p>{tr(`This place is ${+c.duration.toFixed(1)} seconds long. Your footage takes its time and size.`, `Este lugar tem ${String(+c.duration.toFixed(1)).replace('.', ',')} segundos. Seu vídeo assume o tempo e o tamanho dele.`)}</p>
    <div className="row"><button type="button" className="btn primary" onClick={() => file.current?.click()}><Icon name="folder" size={17} />{tr('Choose from this device', 'Escolher neste aparelho')}</button><span className="hint">{tr('Several files fill the next empty places too.', 'Vários arquivos preenchem também os próximos lugares vazios.')}</span></div>
    <input ref={file} type="file" multiple hidden accept="video/*,image/*,.mkv" onChange={e => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) void filesToSlots(c.id, f) }} />
    {mine.length > 0 && <><h3>{tr('My files', 'Meus arquivos')}</h3>{grid(mine)}</>}
    <h3>{tr('Official clips', 'Clipes oficiais')}</h3>{grid(clips)}
  </div></Dialog>
}
/** Picks which part of long footage goes in, playing just that part. */
function Start({ c, a }: { c: Clip; a: Asset }) {
  const long = c.duration * c.speed, max = Math.max(0, a.duration! - long), [from, setFrom] = useState(0), video = useRef<HTMLVideoElement>(null), at = useRef(0)
  const go = (v: number) => { at.current = v; setFrom(v); if (video.current) video.current.currentTime = v }
  return <Dialog title={tr('Where does it start?', 'Onde começa?')} onClose={shut}>
    <video ref={video} className="slot-video" src={a.src} muted autoPlay playsInline onTimeUpdate={e => { const v = e.currentTarget; if (v.currentTime > at.current + long || v.currentTime < at.current - 0.5) { v.currentTime = at.current; void v.play().catch(() => {}) } }} onEnded={e => { e.currentTarget.currentTime = at.current; void e.currentTarget.play().catch(() => {}) }} />
    <label className="field range"><span>{tr('Start', 'Início')}</span><input type="range" min={0} max={max} step={0.1} value={from} style={{ ['--fill' as string]: `${max ? (from / max) * 100 : 0}%` }} onChange={e => go(+e.target.value)} autoFocus /><output>{fmtTime(from).slice(0, 5)}</output></label>
    <p className="hint">{tr(`The place takes ${+long.toFixed(1)} seconds of ${fmtTime(a.duration!).slice(0, 5)}. You can also move the cut later on the timeline.`, `O lugar usa ${String(+long.toFixed(1)).replace('.', ',')} segundos de ${fmtTime(a.duration!).slice(0, 5)}. Dá para ajustar o corte depois na linha do tempo.`)}</p>
    <footer><button type="button" className="btn" onClick={() => openSlot(c.id)}>{tr('Choose another', 'Escolher outro')}</button><button type="button" className="btn primary" onClick={() => put(c.id, a, from)}>{tr('Use this part', 'Usar esta parte')}</button></footer>
  </Dialog>
}
