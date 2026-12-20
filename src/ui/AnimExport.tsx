import { useEffect, useRef, useState, type ReactNode } from 'react'
import { estimateAnimation, exportAnimation, type AnimFile } from '../engine/animation'
import { fileName, keepAwake } from '../engine/export'
import { player } from '../engine/player'
import { tr } from '../i18n'
import { projectDuration } from '../model/ops'
import { GIF_FPS, PRESETS, SIDES, animSize, type AnimKind, type AnimOptions, type Preset } from '../model/outputs'
import { TEMPLATES } from '../model/templates'
import type { Project } from '../model/types'
import { usePlayback } from '../store/editor'
import { Check, Dialog, Num, Pick, oops } from './bits'
import { Progress, Save, clock, mb } from './ExportDialog'

export type Goal = 'video' | 'clear' | AnimKind | Preset
const goals = (): [Goal, string][] => [
  ['video', tr('Video', 'Vídeo')], ['clear', tr('Transparent video, for OBS', 'Vídeo transparente, para OBS')], ['gif', 'GIF'], ['apng', tr('Animated PNG', 'PNG animado')], ['frames', tr('PNG frames, in a ZIP', 'Quadros em PNG, em um ZIP')],
  ['emoji', tr('Discord emoji', 'Emoji do Discord')], ['sticker', tr('Discord sticker', 'Figurinha do Discord')],
]
export const GoalPick = ({ value, onChange }: { value: Goal; onChange: (g: Goal) => void }) => <Pick label={tr('What to make', 'O que gerar')} value={value} options={goals()} onChange={onChange} />
/** A project made only of stream overlays starts as a transparent video. */
export function firstGoal(p: Project): Goal {
  const seen = p.tracks.flatMap(t => t.clips).filter(c => c.type !== 'audio')
  return seen.length && seen.every(c => TEMPLATES.find(t => t.id === c.tpl?.id)?.overlay) ? 'clear' : 'video'
}
const WHERE: Record<AnimKind | Preset, () => string> = {
  gif: () => tr('A GIF has no sound and at most 256 colors. Edges are hard when the background is transparent.', 'Um GIF não tem som e usa no máximo 256 cores. Com fundo transparente, as bordas ficam duras.'),
  apng: () => tr('Keeps soft edges and transparency, without sound. Browsers play it. In a Discord chat it stays still.', 'Mantém bordas suaves e transparência, sem som. Navegadores reproduzem. No chat do Discord ele fica parado.'),
  frames: () => tr('One picture per frame, without sound, for any video editor.', 'Uma imagem por quadro, sem som, para qualquer editor de vídeo.'),
  emoji: () => tr('Upload it in your server settings, under Emoji.', 'Envie nas configurações do servidor, em Emoji.'),
  sticker: () => tr('Upload it in your server settings, under Stickers.', 'Envie nas configurações do servidor, em Figurinhas.'),
}

export function AnimExport({ p, goal, head, onClose }: { p: Project; goal: AnimKind | Preset; head: ReactNode; onClose: () => void }) {
  const preset = goal in PRESETS ? PRESETS[goal as Preset] : null, kind: AnimKind = preset?.kind ?? (goal as AnimKind), total = projectDuration(p), long = Math.max(p.width, p.height)
  const [o, setO] = useState<AnimOptions>(() => {
    const most = preset ? preset.seconds : kind === 'frames' ? total : 10, from = preset ? Math.max(0, Math.min(usePlayback.getState().t, total - most)) : 0
    return { kind, side: preset?.side ?? (kind === 'frames' ? long : Math.min(480, long)), fps: kind === 'frames' ? p.fps : preset?.fps ?? 15, plays: 0, colors: kind === 'gif' ? 256 : 0, dither: 'pattern', transparent: !!preset || kind !== 'gif', from, to: Math.min(total, from + most), ...(preset && { square: 'fit' as const, bytes: preset.bytes }) }
  })
  const put = (c: Partial<AnimOptions>) => setO(x => ({ ...x, ...c })), key = JSON.stringify(o)
  const [guess, setGuess] = useState<number | null>(null), [run, setRun] = useState<{ done: number; frame: number; frames: number; left: number } | null>(null), [file, setFile] = useState<(AnimFile & { url: string }) | null>(null), stop = useRef<AbortController | null>(null), busy = !!run || !!file
  useEffect(() => { player.pause(); return () => stop.current?.abort() }, [])
  useEffect(() => () => { if (file) URL.revokeObjectURL(file.url) }, [file])
  useEffect(() => {
    if (busy || !(o.to > o.from)) return
    const ac = new AbortController(), timer = setTimeout(() => estimateAnimation(p, o, ac.signal).then(n => { if (!ac.signal.aborted) setGuess(n) }).catch(e => { if (!ac.signal.aborted) oops(e) }), 400)
    setGuess(null)
    return () => { clearTimeout(timer); ac.abort() }
  }, [p, key, busy])
  const go = async () => {
    const ac = (stop.current = new AbortController()), rest = await keepAwake()
    let began = performance.now(), shown = 0
    setRun({ done: 0, frame: 0, frames: 1, left: 0 })
    try {
      const r = await exportAnimation(p, o, (done, i) => { const now = performance.now(); if (i.frame === 1) began = now; if (now - shown < 120 && done < 1) return; shown = now; setRun({ done, ...i, left: ((now - began) / 1000 / done) * (1 - done) }) }, ac.signal)
      setFile({ ...r, url: URL.createObjectURL(r.blob) })
    } catch (e) { if (!ac.signal.aborted) oops(e) }
    rest(); setRun(null)
  }
  const title = file ? tr('Your file is ready', 'Seu arquivo está pronto') : tr('Export', 'Exportar'), limit = preset && mb(preset.bytes)
  if (file) {
    const less = preset && (file.fps < o.fps || (file.colors && file.colors < (o.colors || 257))), over = preset && file.blob.size >= preset.bytes
    return <Dialog title={title} onClose={onClose}>
      {kind === 'frames' ? <p>{tr('The ZIP has one PNG per frame, numbered in order.', 'O ZIP tem um PNG por quadro, numerados em ordem.')}</p> : <img className="result checker anim" src={file.url} alt={p.name} />}
      {over && <p className="banner bad">{tr(`Discord accepts up to ${limit} here. Choose a shorter part or a calmer moment.`, `O Discord aceita até ${limit} aqui. Escolha um trecho mais curto ou com menos movimento.`)}</p>}
      <p className="hint">{file.width} × {file.height}, {file.fps} fps, {file.ext.toUpperCase()}, {mb(file.blob.size)}.{less && !over && ` ${tr(`Made with ${file.colors} colors and ${file.fps} fps to fit in ${limit}.`, `Feito com ${file.colors} cores e ${file.fps} fps para caber em ${limit}.`)}`} {WHERE[goal]()}</p>
      <footer><button type="button" className="btn" onClick={() => setFile(null)}>{tr('Change settings', 'Mudar ajustes')}</button><Save blob={file.blob} name={fileName(p, file.ext)} label={tr('Download file', 'Baixar arquivo')} /></footer>
    </Dialog>
  }
  if (run) return <Progress title={title} run={run} onStop={() => stop.current?.abort()} onClose={onClose} />
  const label = (side: number) => { const s = animSize(p.width, p.height, { side }); return `${s.W} × ${s.H}` }, sides = [...new Set([...SIDES.filter(s => s < long), long])].filter(s => kind === 'frames' || s <= 1080 || s === o.side), colors = [256, 128, 64, 32, 16].map(n => [String(n), tr(`${n} colors`, `${n} cores`)] as const)
  return <Dialog title={title} onClose={onClose}>
    {head}
    {!total ? <p className="banner">{tr('The timeline is empty. Add a clip first.', 'A linha do tempo está vazia. Adicione um clipe primeiro.')}</p> : <>
      <div className="pair"><Num label={tr('From second', 'Do segundo')} value={o.from} digits={1} step={0.1} min={0} max={Math.max(0, o.to - 0.1)} onChange={from => put({ from })} /><Num label={tr('To second', 'Até o segundo')} value={o.to} digits={1} step={0.1} min={o.from + 0.1} max={total} onChange={to => put({ to })} /></div>
      <div className="pair">{preset ? <Pick label={tr('In the square', 'No quadrado')} value={o.square!} options={[['fit', tr('Show all', 'Mostrar tudo')], ['crop', tr('Fill it', 'Preencher')]]} onChange={square => put({ square })} /> : <Pick label={tr('Size', 'Tamanho')} value={String(o.side)} options={sides.map(s => [String(s), label(s)] as const)} onChange={v => put({ side: +v })} />}
        <Pick label={tr('Frames per second', 'Quadros por segundo')} value={String(o.fps)} options={[...new Set([...(kind === 'frames' ? [24, 30, 60, p.fps] : GIF_FPS), o.fps])].sort((a, b) => a - b).map(f => [String(f), String(f)] as const)} onChange={v => put({ fps: +v })} /></div>
      {kind !== 'frames' && <div className="pair"><Pick label={tr('Colors', 'Cores')} value={String(o.colors)} options={kind === 'gif' ? colors : [['0', tr('All colors', 'Todas as cores')], ...colors]} onChange={v => put({ colors: +v })} />
        <Pick label={tr('Plays', 'Repetição')} value={String(o.plays)} options={[['0', tr('Forever', 'Sem parar')], ['1', tr('Once', 'Uma vez')], ['3', tr('3 times', '3 vezes')]]} onChange={v => put({ plays: +v })} /></div>}
      {kind !== 'frames' && (!!o.colors || !!preset) && <Pick label={tr('Smooth colors', 'Suavizar cores')} value={o.dither} options={[['pattern', tr('Pattern, smaller file', 'Padrão regular, arquivo menor')], ['fine', tr('Fine dots, larger file', 'Pontos finos, arquivo maior')], ['none', tr('Off, flat colors', 'Desligado, cores chapadas')]]} onChange={dither => put({ dither })} />}
      <Check label={tr('Transparent background', 'Fundo transparente')} value={o.transparent} onChange={transparent => put({ transparent })} />
      <p className="hint" aria-live="polite">{tr(`${clock(o.to - o.from)}, `, `${clock(o.to - o.from)}, `)}{guess === null ? tr('measuring the size.', 'medindo o tamanho.') : tr(`about ${mb(guess)}.`, `cerca de ${mb(guess)}.`)}{preset && guess !== null && guess >= preset.bytes * 0.9 && ` ${tr(`Colors and frames are reduced until it fits in ${limit}.`, `Cores e quadros são reduzidos até caber em ${limit}.`)}`} {WHERE[goal]()}</p>
    </>}
    <footer><button type="button" className="btn primary" disabled={!total} onClick={go}>{tr('Export', 'Exportar')}</button></footer>
  </Dialog>
}
