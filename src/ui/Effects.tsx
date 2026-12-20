// Plays (still, slow motion, zoom), green screen, masks and the camera in a corner. The settings of one clip, shown in the Inspector.
import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { canKey, colorAt, guessKey, onChroma } from '../engine/chroma'
import { player } from '../engine/player'
import { fitRects } from '../engine/render'
import { tr } from '../i18n'
import { CAMERA_SHAPES, cameraIn, type CameraShape, type Corner } from '../model/camera'
import { clipEnd, defaultChroma, defaultMask, findClip, valueAt } from '../model/ops'
import { freezeFrame, slowMotion, zoomOn } from '../model/time'
import { MASKS, type Clip, type Mask, type Project } from '../model/types'
import { edit, endMerge, select, usePlayback } from '../store/editor'
import { getAsset } from '../store/library'
import { srcDur } from './act'
import { turn } from './arrange'
import { Check, Color, Icon, Num, Pick, Range, Section, toast } from './bits'

/* ---------- tapping a point of the canvas ---------- */
interface Tap { id: string; hint: string; run: (x: number, y: number) => void }
const useTap = create<{ tap: Tap | null }>(() => ({ tap: null }))
const stopTap = () => useTap.setState({ tap: null })
/** Covers the canvas while the person is asked for a point. Lives inside the screen, so it follows its zoom. */
export function TapPoint({ k }: { k: number }) {
  const tap = useTap(s => s.tap), box = useRef<HTMLDivElement>(null), [at, setAt] = useState<{ x: number; y: number } | null>(null)
  useEffect(() => {
    if (!tap) return
    setAt(null)
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); stopTap() } }
    addEventListener('keydown', key, true)
    return () => removeEventListener('keydown', key, true)
  }, [tap])
  if (!tap) return null
  const point = (e: React.PointerEvent) => { const r = box.current!.getBoundingClientRect(); return { x: (e.clientX - r.left) / k, y: (e.clientY - r.top) / k } }
  // the point counts when the finger leaves, so it can be corrected before that
  return <><div className="tap-point" ref={box} onPointerDown={e => { if (e.button) return; e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); setAt(point(e)) }} onPointerMove={e => setAt(point(e))} onPointerLeave={() => setAt(null)} onPointerCancel={() => setAt(null)}
    onPointerUp={e => { e.stopPropagation(); if (e.button) return; const q = point(e); stopTap(); tap.run(q.x, q.y) }}>{at && <i style={{ left: at.x * k, top: at.y * k }} />}</div>
    <div className="tap-hint" role="status"><span>{tap.hint}</span><button type="button" className="btn small" onClick={stopTap}>{tr('Cancel', 'Cancelar')}</button></div></>
}
/** True while the canvas waits for the point of this clip. */
function useAsk(id: string) {
  const waiting = useTap(s => s.tap?.id === id ? s.tap.hint : '')
  useEffect(() => () => { if (useTap.getState().tap?.id === id) stopTap() }, [id])
  return { waiting, ask: (hint: string, run: Tap['run']) => { if (waiting === hint) { stopTap(); return } player.pause(); useTap.setState({ tap: { id, hint, run } }) } }
}

/* ---------- plays ---------- */
const usePlays = create(() => ({ still: 1.5, slow: 0.3, long: 1.5, strength: 1.8, close: 1.2, others: true }))
const secs = (v: number) => `${v.toFixed(1)} s`
export function Plays({ p, c }: { p: Project; c: Clip }) {
  const o = usePlays(), set = usePlays.setState, t = usePlayback(s => s.t), { waiting, ask } = useAsk(c.id), inside = t >= c.start - 1e-6 && t < clipEnd(c), moves = c.type === 'video' && !c.freeze, locked = !!findClip(p, c.id)?.track.locked
  const layers = p.tracks.some(k => !k.locked && k.clips.length && !k.clips.some(x => x.id === c.id))
  const at = () => usePlayback.getState().t
  const run = (fn: (d: Project) => string | null, bad: string) => { let id: string | null = null; player.pause(); endMerge(); edit(d => { id = fn(d) }); endMerge(); if (id) select([id]); else toast(bad, { bad: true }) }
  const still = () => run(d => freezeFrame(d, c.id, at(), { seconds: o.still, others: o.others, srcDur: srcDur(c), name: `${c.name} (${tr('still', 'parado')})` }), tr('Put the playhead on a video first', 'Coloque o cursor em um vídeo primeiro'))
  const slow = () => run(d => slowMotion(d, c.id, at(), { speed: o.slow, seconds: o.long, others: o.others }), tr('This part is too short, or already as slow as it can be', 'Este trecho é curto demais ou já está no mais lento possível'))
  const hint = tr('Tap the play on the picture', 'Toque no lance na imagem')
  const zoom = () => ask(hint, (x, y) => { const when = at(); endMerge(); edit(d => { zoomOn(d, c.id, when, { x, y }, { strength: o.strength, seconds: o.close }) }); endMerge() })
  return <Section title={tr('On the play', 'No lance')} open={false}>
    {locked ? <p className="hint">{tr('This layer is locked', 'Esta camada está bloqueada')}</p> : !inside && <p className="hint">{tr('Put the playhead on the moment, inside this clip', 'Coloque o cursor no momento do lance, dentro deste clipe')}</p>}
    {moves && <div className="play-tool"><Range label={tr('Still for', 'Parado por')} min={0.3} max={5} step={0.1} value={o.still} show={secs} onChange={still => set({ still })} />
      <button type="button" className="btn small" disabled={!inside || locked} onClick={still}><Icon name="pause" size={16} />{tr('Freeze this frame', 'Congelar este quadro')}</button></div>}
    {moves && <div className="play-tool"><Range label={tr('Speed', 'Velocidade')} min={0.1} max={0.8} step={0.05} value={o.slow} onChange={slow => set({ slow })} /><Range label={tr('Slow for', 'Lento por')} min={0.3} max={6} step={0.1} value={o.long} show={secs} onChange={long => set({ long })} />
      <button type="button" className="btn small" disabled={!inside || locked} onClick={slow}><Icon name="play" size={16} />{tr('Slow motion here', 'Câmera lenta aqui')}</button></div>}
    {moves && layers && <Check label={tr('Move what comes later on the other layers too', 'Mover também o que vem depois nas outras camadas')} value={o.others} onChange={others => set({ others })} />}
    <div className="play-tool"><Range label={tr('Zoom', 'Zoom')} min={1.2} max={4} step={0.1} value={o.strength} show={v => `${v.toFixed(1)}×`} onChange={strength => set({ strength })} /><Range label={tr('Stay close for', 'Ficar perto por')} min={0.2} max={6} step={0.1} value={o.close} show={secs} onChange={close => set({ close })} />
      <button type="button" className={`btn small ${waiting ? 'primary' : ''}`} aria-pressed={!!waiting} disabled={!inside || locked} onClick={zoom}><Icon name="search" size={16} />{waiting || tr('Zoom on the play', 'Zoom no lance')}</button></div>
  </Section>
}

/* ---------- green screen, mask and camera ---------- */
/** The place of a canvas point inside the source of a clip, from 0 to 1, or null outside its picture. */
export function inSource(c: Clip, lt: number, f: { w: number; h: number }, x: number, y: number) {
  const s = valueAt(c, 'scale', lt), [dx, dy] = turn(x - valueAt(c, 'x', lt), y - valueAt(c, 'y', lt), -valueAt(c, 'rotation', lt)), lx = (dx / s) * (c.flipH ? -1 : 1), ly = dy / s, r = fitRects(c, f)
  const u = (lx - r.dx) / r.dw, v = (ly - r.dy) / r.dh
  return u < 0 || u > 1 || v < 0 || v > 1 ? null : { x: (r.sx + u * r.sw) / f.w, y: (r.sy + v * r.sh) / f.h }
}
const shapes = (): Record<Mask['kind'], string> => ({ circle: tr('Circle', 'Círculo'), rect: tr('Rounded', 'Arredondado'), slant: tr('Slanted', 'Inclinado'), notch: tr('Notched', 'Recortado'), diamond: tr('Diamond', 'Losango'), hex: tr('Hexagon', 'Hexágono') })
export function Cutout({ p, c }: { p: Project; c: Clip }) {
  const { waiting, ask } = useAsk(c.id), [picked, setShape] = useState<CameraShape | null>(null), [, again] = useState(0), [open] = useState(!!c.chroma || !!c.mask), end = { onEnd: endMerge }, q = c.chroma, m = c.mask, a = getAsset(c.asset), names = shapes(), shape = picked ?? CAMERA_SHAPES.find(k => k === m?.kind) ?? (q ? 'none' : 'circle')
  useEffect(() => onChroma(() => setTimeout(() => again(n => n + 1), 300)), [])
  const set = (fn: (x: Clip) => void, key = '') => { if (!key) endMerge(); edit(d => { const f = findClip(d, c.id); if (f) fn(f.clip) }, key && `${key}${c.id}`); if (!key) endMerge() }
  const turnOn = (on: boolean) => { const f = on ? player.source(c) : null, color = f && guessKey(f); set(x => { if (on) x.chroma = { ...defaultChroma(), ...(color && { color }) }; else delete x.chroma }) }
  const hint = tr('Tap the background color', 'Toque na cor do fundo')
  const pick = () => ask(hint, (x, y) => {
    const f = player.source(c), at = f && inSource(c, usePlayback.getState().t - c.start, f, x, y)
    if (!f || !at) { toast(tr('Tap inside the picture of this clip', 'Toque dentro da imagem deste clipe'), { bad: true }); return }
    const color = colorAt(f, at.x, at.y); set(n => { n.chroma = { ...(n.chroma ?? defaultChroma()), color } })
  })
  const corner = (at: Corner, label: string) => <button type="button" aria-label={label} title={label} data-at={at} onClick={() => { endMerge(); edit(d => { cameraIn(d, c.id, at, shape, a?.w && a.h ? a.w / a.h : undefined) }); endMerge() }} />
  return <Section title={tr('Green screen, mask, camera', 'Fundo verde, máscara, câmera')} open={open}>
    <Check label={tr('Remove the background color', 'Remover a cor do fundo')} value={!!q} onChange={turnOn} />
    {q && <>
      {!canKey() && <p className="hint bad" role="alert">{tr('The graphics card is not available here, so the background is still showing, and this project cannot be exported. Reload the page, or turn on hardware acceleration in the browser settings.', 'A placa de vídeo não está disponível aqui, então o fundo ainda aparece e este projeto não pode ser exportado. Recarregue a página ou ative a aceleração de hardware nas configurações do navegador.')}</p>}
      <button type="button" className={`btn small ${waiting ? 'primary' : ''}`} aria-pressed={!!waiting} onClick={pick}><Icon name="plus" size={16} />{waiting || tr('Pick the color from the picture', 'Pegar a cor da imagem')}</button>
      <Color label={tr('Background color', 'Cor do fundo')} value={q.color} onChange={v => { if (/^#[0-9a-f]{6}$/i.test(v)) set(x => { x.chroma!.color = v }, 'ckc') }} {...end} />
      <Range label={tr('Tolerance', 'Tolerância')} value={q.tolerance} onChange={v => set(x => { x.chroma!.tolerance = v }, 'ckt')} {...end} />
      <Range label={tr('Soft edge', 'Borda suave')} value={q.softness} onChange={v => set(x => { x.chroma!.softness = v }, 'cks')} {...end} />
      <Range label={tr('Clean reflected color', 'Limpar reflexo da cor')} value={q.spill} onChange={v => set(x => { x.chroma!.spill = v }, 'ckp')} {...end} />
    </>}
    <Pick label={tr('Mask', 'Máscara')} value={m?.kind ?? 'none'} options={[['none', tr('None', 'Nenhuma')], ...MASKS.map(k => [k, names[k]] as const)]} onChange={v => set(x => { if (v === 'none') delete x.mask; else x.mask = { ...(x.mask ?? defaultMask()), kind: v } })} />
    {m && <>
      {m.kind === 'circle' ? <Range label={tr('Size', 'Tamanho')} min={0.1} max={2} value={m.w} onChange={v => set(x => { x.mask!.w = x.mask!.h = v }, 'mks')} {...end} /> : <><Range label={tr('Width', 'Largura')} min={0.05} max={1.5} value={m.w} onChange={v => set(x => { x.mask!.w = v }, 'mkw')} {...end} /><Range label={tr('Height', 'Altura')} min={0.05} max={1.5} value={m.h} onChange={v => set(x => { x.mask!.h = v }, 'mkh')} {...end} /></>}
      <Range label={tr('Across', 'Na horizontal')} value={m.x} onChange={v => set(x => { x.mask!.x = v }, 'mkx')} {...end} /><Range label={tr('Up and down', 'Na vertical')} value={m.y} onChange={v => set(x => { x.mask!.y = v }, 'mky')} {...end} />
      {m.kind === 'rect' && <Range label={tr('Round corners', 'Cantos redondos')} value={m.radius} onChange={v => set(x => { x.mask!.radius = v }, 'mkr')} {...end} />}
      <Num label={tr('Feather', 'Suavizar borda')} unit="px" value={m.feather} min={0} max={500} onChange={v => set(x => { x.mask!.feather = v }, 'mkf')} {...end} />
    </>}
    <div className="camera-set"><Pick label={tr('Camera in a corner', 'Câmera no canto')} value={shape} options={CAMERA_SHAPES.map(k => [k, k === 'none' ? tr('No shape', 'Sem forma') : names[k]] as const)} onChange={setShape} />
      <div className={`corners ${p.height > p.width * 1.3 ? 'tall' : ''}`}>{corner('top-left', tr('Put in the top left corner', 'Pôr no canto superior esquerdo'))}{corner('top-right', tr('Put in the top right corner', 'Pôr no canto superior direito'))}{corner('bottom-left', tr('Put in the bottom left corner', 'Pôr no canto inferior esquerdo'))}{corner('bottom-right', tr('Put in the bottom right corner', 'Pôr no canto inferior direito'))}</div></div>
  </Section>
}
