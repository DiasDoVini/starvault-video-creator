// The shape of the sound on its clips, the beat of the music, and the cuts that follow it.
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { create } from 'zustand'
import { WAVE_RATE, type Heard } from '../engine/beats'
import { beatsOf, fit, isHeard, ready, soundOf, useHeard, want } from '../engine/listen'
import { player } from '../engine/player'
import { tr } from '../i18n'
import { MAX_BPM, MIN_BPM, beatClips, clipBeats, cutOnBeat, cutTarget, gridOf, nearBeat, setTempo, tapped, tempoOf, type Grid } from '../model/beats'
import { clipEnd, projectDuration, structuredCloneSafe } from '../model/ops'
import type { Clip, Project, Tempo } from '../model/types'
import { edit, endMerge, select, useEditor, usePlayback } from '../store/editor'
import { getAsset } from '../store/library'
import { srcDur } from './act'
import { Check, Dialog, IconButton, Num, Pick, toast } from './bits'
import { Peaks } from './Library'
import './beats.css'

/* ---------- snapping to the beat, with its own switch ---------- */
const KEY = 'starvault-beat-snap'
export const useBeatUi = create<{ snap: boolean; cut: boolean; layer?: string }>(() => ({ snap: (() => { try { return localStorage.getItem(KEY) !== 'off' } catch { return true } })(), cut: false }))
export const setBeatSnap = (snap: boolean) => { useBeatUi.setState({ snap }); try { localStorage.setItem(KEY, snap ? 'on' : 'off') } catch { /* private mode */ } }
/** The beats to snap to now. None while the magnet or the beat switch is off. `skip` are the clips being moved, which cannot follow themselves. */
export const snapBeats = (p: Project, skip: string[] = []) => (useEditor.getState().snap && useBeatUi.getState().snap ? beatsOf(p, skip) : [])
/** The closest beat, on a whole frame, when it is within reach. Beats that are close together on the screen pull less, so there is room between them. */
export function toBeat(p: Project, t: number, zoom: number, skip: string[] = [], px = 8): number | undefined {
  const n = nearBeat(snapBeats(p, skip), t), at = n && Math.round(n.beat.t * p.fps) / p.fps
  return n && Math.abs(at! - t) <= Math.min(px / zoom, n.gap * 0.3) ? at : undefined
}
export function BeatSnapButton({ p }: { p: Project }) {
  const on = useBeatUi(s => s.snap), magnet = useEditor(s => s.snap), by = useHeard(s => s.by), has = useMemo(() => beatsOf(p).length > 1, [p.tracks, p.tempo, by]) // eslint-disable-line
  return has ? <IconButton data-wide icon="beat" on={on && magnet} disabled={!magnet} label={tr('Snap to the beat', 'Encaixar na batida')} onClick={() => setBeatSnap(!on)} /> : null
}

/* ---------- drawing ---------- */
/** A canvas over a part of the timeline, redrawn only when something it shows changes. Widths are in screen pixels. */
function Strip({ className, from, to, draw, deps }: { className: string; from: number; to: number; draw: (g: CanvasRenderingContext2D, w: number, h: number, dpr: number) => void; deps: unknown[] }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!, dpr = Math.min(3, devicePixelRatio || 1), w = Math.max(1, Math.round((to - from) * dpr)), h = Math.max(1, Math.round(el.clientHeight * dpr)), g = el.getContext('2d')
    el.width = w; el.height = h; if (g) draw(g, w, h, dpr)
  }, [from, to, ...deps]) // eslint-disable-line
  return <canvas ref={ref} className={className} style={{ left: from, width: to - from }} aria-hidden="true" />
}
function ticks(g: CanvasRenderingContext2D, beats: { t: number; strong: boolean }[], x: (t: number) => number, gap: number, h: number, dpr: number, weak: number, strong: number, colors: [string, string]) {
  if (gap * 4 < 7) return // too close to tell apart
  for (const b of beats) { if (!b.strong && gap < 7) continue; const len = (b.strong ? strong : weak) * dpr; g.fillStyle = colors[+b.strong]; g.fillRect(Math.round(x(b.t) * dpr - dpr / 2), h - len, Math.max(1, Math.round(dpr * (b.strong ? 1.5 : 1))), len) }
}
function drawWave(g: CanvasRenderingContext2D, W: number, h: number, dpr: number, c: Clip, heard: Heard, dur: number, zoom: number, from: number) {
  const { wave } = heard, n = Math.min(wave.length, Math.max(1, Math.round(dur * WAVE_RATE))), step = (c.speed / zoom / dpr) * WAVE_RATE, first = (c.in + (from / zoom) * c.speed) * WAVE_RATE, mid = h / 2
  g.beginPath()
  for (let x = 0; x < W; x++) {
    const t = (from + x / dpr) / zoom, a = first + x * step; let v = 0
    if (t > c.duration) break
    if (step >= 1) { for (let i = Math.floor(a), e = Math.min(i + n, Math.ceil(a + step)); i < e; i++) v = Math.max(v, wave[c.loop ? i % n : i] ?? 0) }
    else { const i = Math.floor(a), k = a - i, at = (j: number) => wave[c.loop ? j % n : j] ?? 0; v = at(i) * (1 - k) + at(i + 1) * k }
    const gain = c.volume * Math.min(1, c.fadeIn ? t / c.fadeIn : 1) * Math.min(1, c.fadeOut ? Math.max(0, c.duration - t) / c.fadeOut : 1), y = Math.max(dpr * 0.5, (v / 255) * gain * (mid - dpr))
    g.rect(x, mid - y, 1, y * 2)
  }
  g.fill()
}
/** The sound of a clip between two places on the screen, with its beats. */
export const ClipWave = memo(function ClipWave({ c, zoom, from, to }: { c: Clip; zoom: number; from: number; to: number }) {
  from = Math.round(from); const a = getAsset(c.asset), h = useHeard(s => s.by[c.asset!]), own = useEditor(s => s.project?.tempo?.[c.asset!]), heard = isHeard(h) ? h : undefined, grid = useMemo(() => gridOf(heard, own), [heard, own]), dur = a?.duration ?? heard?.duration ?? 0, seen = to > from
  useEffect(() => { if (seen) want(c.asset) }, [seen, c.asset])
  if (!seen) return null
  if (!heard) return a?.peaks ? <Peaks peaks={a.peaks} from={Math.min(1, c.in / dur)} to={Math.min(1, (c.in + c.duration * c.speed) / dur)} /> : null
  return <Strip className="wave" from={from} to={to} deps={[c, heard, grid, zoom, dur]} draw={(g, w, h, dpr) => {
    g.fillStyle = c.type === 'audio' ? '#8df0a3' : '#ffffffb3'; drawWave(g, w, h, dpr, c, heard, dur, zoom, from)
    if (grid && !c.voice) ticks(g, clipBeats(c, grid, dur, c.start + from / zoom, c.start + to / zoom), t => (t - c.start) * zoom - from, (60 / grid.bpm / c.speed) * zoom, h, dpr, c.type === 'audio' ? 6 : 4, c.type === 'audio' ? 13 : 9, ['#ffffffd0', '#ffc53d'])
  }} />
})
/** The beat that the whole timeline follows, on the ruler. */
export function BeatRuler({ p, head, zoom, from, to }: { p: Project; head: number; zoom: number; from: number; to: number }) {
  const by = useHeard(s => s.by), beats = useMemo(() => beatsOf(p), [p.tracks, p.tempo, by]) // eslint-disable-line
  // the sounds that can lead are heard even when they are out of sight
  useEffect(() => { for (const { c } of beatClips(p)) if (c.type === 'audio') want(c.asset) }, [p.tracks]) // eslint-disable-line
  if (beats.length < 2 || to <= from) return null
  const seen = beats.filter(b => b.t * zoom >= from - 4 && b.t * zoom <= to + 4), gap = seen.length > 1 ? ((seen[seen.length - 1].t - seen[0].t) / (seen.length - 1)) * zoom : 99
  return <div className="beat-ruler" style={{ left: head }}><Strip className="wave" from={Math.max(0, from)} to={to} deps={[beats, zoom]} draw={(g, _w, h, dpr) => ticks(g, seen, t => t * zoom - Math.max(0, from), gap, h, dpr, 6, 10, ['#d9ccff', '#ffc53d'])} /></div>
}

/* ---------- the tempo of one sound ---------- */
const show = (bpm: number) => `${+bpm.toFixed(1)} BPM`
export function BeatPanel({ c }: { c: Clip }) {
  const ref = c.asset!, h = useHeard(s => s.by[ref]), own = useEditor(s => s.project?.tempo?.[ref]), heard = isHeard(h) ? h : undefined, g = useMemo(() => gridOf(heard, own), [heard, own]), guess = useMemo(() => gridOf(heard, undefined, true), [heard]), snap = useBeatUi(s => s.snap), dur = srcDur(c) ?? heard?.duration ?? 0
  const taps = useRef<number[]>([]), timer = useRef(0), [count, setCount] = useState(0)
  useEffect(() => { want(ref) }, [ref]); useEffect(() => () => { clearTimeout(timer.current); endMerge() }, [ref])
  const put = (t: Tempo | undefined, key = '') => { if (!key) endMerge(); edit(p => setTempo(p, ref, t), key); if (!key) endMerge() }
  const key = `tempo${ref}`
  /** Puts what was typed or tapped on the music, unless the person changed it again in the meantime. */
  const settle = (reach: number) => { const t = useEditor.getState().project?.tempo?.[ref]; if (!heard || !t?.bpm || t.follow) { endMerge(); return } void fit(heard, t.bpm, t.at, reach).then(r => { if (useEditor.getState().project?.tempo?.[ref] === t) put({ bpm: r.bpm, at: wrap(r.at, r.bpm) }, key) }).catch(() => {}).finally(endMerge) }
  const wrap = (at: number, bpm: number) => { const bar = 240 / bpm; let a = at; while (a < 0) a += bar; return a }
  const change = (g: Grid, d: Partial<Tempo>) => { const t = { ...tempoOf(g), ...(own ?? {}), bpm: g.bpm, at: g.at, ...d }; put({ ...t, at: wrap(t.at, t.bpm) }) }
  const tap = () => {
    const { playing, t } = usePlayback.getState(), inside = t >= c.start && t < clipEnd(c) - 0.05
    if (!playing || !inside) { taps.current = []; setCount(0); if (!inside) player.jump(c.start); player.play(); toast(tr('Tap along with the music, at least 4 times.', 'Toque no botão junto com a música, pelo menos 4 vezes.')); return }
    const s = c.in + (t - c.start) * c.speed, at = c.loop && dur ? s % dur : s, l = taps.current
    if (l.length && (at <= l[l.length - 1] || at - l[l.length - 1] > 3 * c.speed)) l.length = 0
    l.push(at); setCount(l.length)
    const r = tapped(l); clearTimeout(timer.current)
    if (r) { put({ bpm: r.bpm, at: wrap(r.at, r.bpm) }, key); timer.current = setTimeout(() => settle(0.025), 1300) as unknown as number }
  }
  const tapButton = <button type="button" className="btn small" onPointerDown={e => { if (e.button === 0) tap() }} onClick={e => { if (!e.detail) tap() }}>{tr('Tap', 'Marcar')}{count > 0 && count < 4 ? ` ${count}/4` : ''}</button>
  const off = <button type="button" className="link" onClick={() => put({ bpm: 0, at: 0 })}>{tr('No beat in this sound', 'Este som não tem batida')}</button>, back = own && <button type="button" className="link" onClick={() => put(undefined)}>{tr('Go back to the automatic beat', 'Voltar à batida automática')}</button>
  const moved = (by: number) => { const i = g!.times.reduce((m, t, i) => (Math.abs(t - g!.at) < Math.abs(g!.times[m] - g!.at) ? i : m), 0); return g!.times[i + by] ?? g!.at }
  if (!heard) return <div className="beat-box"><h4>{tr('Beat', 'Batida')}</h4><p className="hint">{h && 'error' in h ? tr('The beat of this sound could not be found.', 'Não foi possível encontrar a batida deste som.') : tr('Listening to the sound…', 'Ouvindo o som…')}{h && 'p' in h && h.p > 0 && ` ${Math.round(h.p * 100)}%`}</p></div>
  return <div className="beat-box"><h4>{tr('Beat', 'Batida')}</h4>
    {!g ? <><p className="hint">{own ? tr('The beat of this sound is turned off.', 'A batida deste som está desligada.') : tr('No clear beat here. If it is music, tap along with it.', 'Nenhuma batida clara aqui. Se for música, marque junto com ela.')}</p>
      <div className="row">{own ? back : <>{tapButton}{guess && <button type="button" className="btn small" onClick={() => change(guess, {})}>{tr(`Try ${show(guess.bpm)}`, `Tentar ${show(guess.bpm)}`)}</button>}</>}</div></>
      : <><p className="hint">{g.mine ? tr('Set by hand.', 'Ajustada à mão.') : tr('Found automatically. Correct it if it is off.', 'Encontrada automaticamente. Corrija se estiver errada.')}{!g.steady && ` ${tr('The speed of this music changes, and the beats follow it.', 'A velocidade desta música muda, e as batidas acompanham.')}`}</p>
        <div className="beat-tempo"><Num label={tr('Tempo', 'Andamento')} unit="BPM" value={g.bpm} digits={1} min={MIN_BPM} max={MAX_BPM} onChange={v => put({ bpm: v, at: g.at }, key)} onEnd={() => settle(0.006)} />
          <button type="button" className="btn small" aria-label={tr('Half the tempo', 'Metade do andamento')} disabled={g.bpm / 2 < MIN_BPM} onClick={() => change(g, { bpm: g.bpm / 2 })}>÷2</button><button type="button" className="btn small" aria-label={tr('Double the tempo', 'Dobro do andamento')} disabled={g.bpm * 2 > MAX_BPM} onClick={() => change(g, { bpm: g.bpm * 2 })}>×2</button>{tapButton}</div>
        <div className="row"><button type="button" className="btn small" aria-label={tr('Beats 10 ms earlier', 'Batidas 10 ms antes')} onClick={() => change(g, { at: g.at - 0.01 })}>−10 ms</button><button type="button" className="btn small" aria-label={tr('Beats 10 ms later', 'Batidas 10 ms depois')} onClick={() => change(g, { at: g.at + 0.01 })}>+10 ms</button>
          <button type="button" className="btn small" title={tr('The strong beats are the gold ones, one in every four', 'As batidas fortes são as douradas, uma a cada quatro')} onClick={() => change(g, { at: moved(1) })}>{tr('Move the strong beat', 'Mudar a batida forte')}</button>
          <PlayheadBeat c={c} dur={dur} set={at => change(g, { at })} /></div>
        <Check label={tr('Snap to the beat', 'Encaixar na batida')} value={snap} onChange={setBeatSnap} />
        <div className="row"><button type="button" className="btn small" onClick={() => openCut()}>{tr('Cut on the beat', 'Cortar na batida')}</button></div>
        <div className="row">{back}{off}</div></>}
  </div>
}
function PlayheadBeat({ c, dur, set }: { c: Clip; dur: number; set: (at: number) => void }) {
  const inside = usePlayback(s => !s.playing && s.t >= c.start && s.t <= clipEnd(c))
  return <button type="button" className="btn small" disabled={!inside} onClick={() => { const s = c.in + (usePlayback.getState().t - c.start) * c.speed; set(c.loop && dur ? s % dur : s) }}>{tr('Strong beat at the playhead', 'Batida forte no cursor')}</button>
}

/* ---------- cut on the beat ---------- */
export const openCut = (layer?: string) => { player.pause(); useBeatUi.setState({ cut: true, layer }) }
/** In the Inspector when several clips are picked. */
export const CutButton = ({ p, ids }: { p: Project; ids: string[] }) => (cutTarget(p, ids)?.picked ? <div className="row beat-cut"><button type="button" className="btn small" onClick={() => openCut()}>{tr('Cut on the beat', 'Cortar na batida')}</button></div> : null)
const last = { every: 4, even: true }
export function BeatDialog({ p }: { p: Project }) {
  const open = useBeatUi(s => s.cut)
  return open ? <CutDialog p={p} onClose={() => useBeatUi.setState({ cut: false })} /> : null
}
function CutDialog({ p, onClose }: { p: Project; onClose: () => void }) {
  const selection = useEditor(s => s.selection), by = useHeard(s => s.by), [every, setEvery] = useState(last.every), [even, setEven] = useState(last.even), [layer, setLayer] = useState(useBeatUi.getState().layer), [busy, setBusy] = useState(true)
  useEffect(() => { let on = true; void ready(p).finally(() => { if (on) setBusy(false) }); return () => { on = false } }, [p.tracks]) // eslint-disable-line
  const target = cutTarget(p, selection, layer), ids = target?.ids ?? [], layers = p.tracks.filter(t => t.kind === 'visual' && !t.locked && t.clips.length)
  const beats = useMemo(() => beatsOf(p, ids), [p, by, ids.join()]) // eslint-disable-line
  const plan = useMemo(() => { const d = structuredCloneSafe(p), r = cutOnBeat(d, ids, beats, { every, even }, srcDur), l = d.tracks.find(t => t.id === target?.track.id)?.clips.filter(c => ids.includes(c.id)) ?? []; return { ...r, len: l.reduce((n, c) => n + c.duration, 0), was: (target?.track.clips ?? []).filter(c => ids.includes(c.id)).reduce((n, c) => n + c.duration, 0) } }, [p, beats, every, even]) // eslint-disable-line
  const lead = beatClips(p, ids).find(b => soundOf(p)(b.c)?.grid), grid = lead && soundOf(p)(lead.c)?.grid, sec = (v: number) => `${v.toFixed(1)} s`, ok = beats.length > 1 && plan.clips > 0
  const cut = () => {
    Object.assign(last, { every, even })
    endMerge(); edit(d => { cutOnBeat(d, ids, beats, { every, even }, srcDur) }); endMerge(); select([]); onClose()
    const t = usePlayback.getState().t, end = projectDuration(useEditor.getState().project!); if (t > end) player.jump(end)
    toast(tr('The clips now change on the beat. Undo brings everything back.', 'Os clipes agora mudam na batida. Desfazer traz tudo de volta.'))
  }
  return <Dialog title={tr('Cut on the beat', 'Cortar na batida')} onClose={onClose}>
    <p>{tr('Puts the clips one after another and trims the end of each one, so every change lands on a beat.', 'Coloca os clipes em sequência e apara o fim de cada um, para cada troca cair em uma batida.')}</p>
    {!target ? <p className="banner">{tr('Add some videos or images first.', 'Adicione vídeos ou imagens primeiro.')}</p> : beats.length < 2 ? <p className="banner">{busy ? tr('Listening to the music…', 'Ouvindo a música…') : tr('No beat was found. Add music, or pick the music clip and tap its tempo under Sound.', 'Nenhuma batida encontrada. Adicione uma música, ou escolha o clipe da música e marque o andamento em Som.')}</p> : <>
      {layers.length > 1 && <Pick label={tr('Layer', 'Camada')} value={target.track.id} options={layers.map(t => [t.id, `${t.name}: ${t.clips.length === 1 ? t.clips[0].name.slice(0, 30) : tr(`${t.clips.length} clips`, `${t.clips.length} clipes`)}`] as const)} onChange={setLayer} />}
      <div className="field"><span>{tr('Change every', 'Trocar a cada')}</span><div className="seg">{[1, 2, 4, 8].map(n => <button type="button" key={n} aria-pressed={every === n} onClick={() => setEvery(n)}>{n === 1 ? tr('1 beat', '1 batida') : n}</button>)}</div></div>
      <Check label={tr('Same length for every clip', 'Mesma duração para todos os clipes')} value={even} onChange={setEven} />{!even && <p className="hint">{tr('Each clip stays close to the length it has now.', 'Cada clipe fica perto da duração que tem agora.')}</p>}
      <p className="hint">{target.picked ? tr(`Only the ${ids.length} clips you picked on ${target.track.name}.`, `Só os ${ids.length} clipes que você escolheu em ${target.track.name}.`) : tr(`Everything on layer ${target.track.name}.`, `Tudo na camada ${target.track.name}.`)} {lead && grid && tr(`Beat: ${lead.c.name}, ${show(grid.bpm * lead.c.speed)}.`, `Batida: ${lead.c.name}, ${show(grid.bpm * lead.c.speed)}.`)} {layers.length > 1 && tr('Other layers stay where they are.', 'As outras camadas ficam onde estão.')}</p>
      <p className="banner">{tr(`${plan.onBeat} of ${plan.clips} clips end on a beat. ${sec(plan.was)} become ${sec(plan.len)}.`, `${plan.onBeat} de ${plan.clips} clipes terminam em uma batida. ${sec(plan.was)} viram ${sec(plan.len)}.`)}{plan.short > 0 && ` ${tr(`${plan.short === 1 ? '1 clip has' : `${plan.short} clips have`} too little footage to reach a beat.`, `${plan.short === 1 ? '1 clipe tem' : `${plan.short} clipes têm`} pouco material para chegar a uma batida.`)}`}</p></>}
    <footer><button type="button" className="btn" onClick={onClose}>{tr('Cancel', 'Cancelar')}</button><button type="button" className="btn primary" disabled={!ok} onClick={cut}>{tr('Make the cut', 'Cortar')}</button></footer>
  </Dialog>
}
