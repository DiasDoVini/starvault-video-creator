import { useEffect, useRef, useState } from 'react'
import { canExport, download, exportVideo, fileName, renderStill, type ExportOptions } from '../engine/export'
import { player } from '../engine/player'
import { tr } from '../i18n'
import { projectDuration } from '../model/ops'
import type { Project } from '../model/types'
import { useEditor } from '../store/editor'
import { Check, Dialog, Pick, Range, oops } from './bits'

const mb = (n: number) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : `${(n / 1e6).toFixed(1)} MB`)
const clock = (s: number) => (s < 60 ? `${Math.ceil(s)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`)
export function ExportDialog({ onClose }: { onClose: () => void }) {
  const [p] = useState(() => useEditor.getState().project!)
  return p.kind === 'image' ? <ImageExport p={p} onClose={onClose} /> : <VideoExport p={p} onClose={onClose} />
}

function VideoExport({ p, onClose }: { p: Project; onClose: () => void }) {
  const short = Math.min(p.width, p.height), sizes = [...new Set([480, 720, 1080, 1440, 2160, short])].sort((a, b) => a - b), side = (n: number, h: number) => Math.round((n * h) / short / 2) * 2
  const [height, setHeight] = useState(short), [fps, setFps] = useState(p.fps), [quality, setQuality] = useState<NonNullable<ExportOptions['quality']>>('standard'), [format, setFormat] = useState<'mp4' | 'webm'>('mp4')
  const [run, setRun] = useState<{ done: number; frame: number; frames: number; left: number } | null>(null), [file, setFile] = useState<{ blob: Blob; ext: string; url: string; took: number } | null>(null), stop = useRef<AbortController | null>(null)
  const dur = projectDuration(p), w = side(p.width, height), h = side(p.height, height), size = (w * h * Math.min(60, fps) * { draft: 0.05, standard: 0.1, high: 0.18 }[quality] * dur) / 8
  useEffect(() => { player.pause(); return () => stop.current?.abort() }, [])
  useEffect(() => () => { if (file) URL.revokeObjectURL(file.url) }, [file])
  const go = async () => {
    const began = performance.now(), ac = (stop.current = new AbortController())
    let shown = 0
    setRun({ done: 0, frame: 0, frames: 1, left: 0 })
    try {
      const r = await exportVideo(p, { height, fps, quality, format }, (done, i) => { const now = performance.now(); if (now - shown < 120 && done < 1) return; shown = now; setRun({ done, ...i, left: ((now - began) / 1000 / done) * (1 - done) }) }, ac.signal)
      setFile({ ...r, url: URL.createObjectURL(r.blob), took: (performance.now() - began) / 1000 })
    } catch (e) { if (!ac.signal.aborted) oops(e) }
    setRun(null)
  }
  const title = file ? tr('Your video is ready', 'Seu vídeo está pronto') : tr('Export video', 'Exportar vídeo')
  if (file) return <Dialog title={title} onClose={onClose}>
    <video className="result" src={file.url} controls playsInline />
    <p className="hint">{w} × {h}, {fps} fps, {file.ext.toUpperCase()}, {mb(file.blob.size)}. {tr(`Took ${clock(file.took)}.`, `Levou ${clock(file.took)}.`)}</p>
    <footer><button type="button" className="btn" onClick={() => setFile(null)}>{tr('Change settings', 'Mudar ajustes')}</button><button type="button" className="btn primary" onClick={() => download(file.blob, fileName(p, file.ext))}>{tr('Download video', 'Baixar vídeo')}</button></footer>
  </Dialog>
  if (run) return <Dialog title={title} onClose={onClose}>
    <div className="progress" role="progressbar" aria-valuenow={Math.round(run.done * 100)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${run.done * 100}%` }} /><b>{Math.round(run.done * 100)}%</b></div>
    <p>{tr(`Frame ${run.frame} of ${run.frames}`, `Quadro ${run.frame} de ${run.frames}`)}{run.done > 0.02 && `, ${tr(`about ${clock(run.left)} left`, `faltam cerca de ${clock(run.left)}`)}`}</p>
    <p className="hint">{tr('Keep this tab open. The video is made on this computer.', 'Mantenha esta aba aberta. O vídeo é feito neste computador.')}</p>
    <footer><button type="button" className="btn" onClick={() => stop.current?.abort()}>{tr('Cancel export', 'Cancelar exportação')}</button></footer>
  </Dialog>
  return <Dialog title={title} onClose={onClose}>
    <div className="pair"><Pick label={tr('Size', 'Tamanho')} value={String(height)} options={sizes.map(s => [String(s), `${s}p (${side(p.width, s)} × ${side(p.height, s)})`] as const)} onChange={v => setHeight(+v)} />
      <Pick label={tr('Frames per second', 'Quadros por segundo')} value={String(fps)} options={[...new Set([24, 30, 60, p.fps])].sort((a, b) => a - b).map(f => [String(f), String(f)] as const)} onChange={v => setFps(+v)} /></div>
    <div className="pair"><Pick label={tr('Quality', 'Qualidade')} value={quality} options={[['draft', tr('Draft, small file', 'Rascunho, arquivo menor')], ['standard', tr('Standard', 'Padrão')], ['high', tr('High, large file', 'Alta, arquivo maior')]]} onChange={setQuality} />
      <Pick label={tr('File type', 'Tipo de arquivo')} value={format} options={[['mp4', 'MP4'], ['webm', 'WebM']]} onChange={setFormat} /></div>
    {!dur ? <p className="banner">{tr('The timeline is empty. Add a clip first.', 'A linha do tempo está vazia. Adicione um clipe primeiro.')}</p>
      : !canExport() ? <p className="banner bad">{tr('This browser cannot encode video. Open the site in a recent Chrome or Edge.', 'Este navegador não consegue gerar vídeo. Abra o site em uma versão recente do Chrome ou Edge.')}</p>
        : <p className="hint">{tr(`${clock(dur)} of video, up to about ${mb(size)}.`, `${clock(dur)} de vídeo, até cerca de ${mb(size)}.`)}</p>}
    <footer><button type="button" className="btn primary" disabled={!dur || !canExport()} onClick={go}>{tr('Export', 'Exportar')}</button></footer>
  </Dialog>
}

function ImageExport({ p, onClose }: { p: Project; onClose: () => void }) {
  const [type, setType] = useState<'image/png' | 'image/jpeg' | 'image/webp'>('image/png'), [k, setK] = useState('1'), [quality, setQuality] = useState(0.92), [clear, setClear] = useState(false), [out, setOut] = useState<{ blob: Blob; url: string } | null>(null)
  const alpha = clear && type !== 'image/jpeg', ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[type]
  useEffect(() => {
    let live = true
    const timer = setTimeout(() => renderStill(p, 0, { width: Math.round(p.width * +k), type, quality, transparent: alpha }).then(blob => { if (live) setOut({ blob, url: URL.createObjectURL(blob) }) }).catch(oops), 150)
    return () => { live = false; clearTimeout(timer) }
  }, [p, type, k, quality, alpha])
  useEffect(() => () => { if (out) URL.revokeObjectURL(out.url) }, [out])
  return <Dialog title={tr('Export image', 'Exportar imagem')} onClose={onClose}>
    {out && <img className={`result ${alpha ? 'checker' : ''}`} src={out.url} alt={p.name} />}
    <div className="pair"><Pick label={tr('File type', 'Tipo de arquivo')} value={type} options={[['image/png', 'PNG'], ['image/jpeg', 'JPG'], ['image/webp', 'WebP']]} onChange={setType} /><Pick label={tr('Size', 'Tamanho')} value={k} options={['0.5', '1', '2'].filter(s => p.width * +s <= 7680 && p.height * +s <= 7680).map(s => [s, `${Math.round(p.width * +s)} × ${Math.round(p.height * +s)}`] as const)} onChange={setK} /></div>
    {type !== 'image/png' && <Range label={tr('Quality', 'Qualidade')} min={0.4} max={1} value={quality} onChange={setQuality} />}
    {type !== 'image/jpeg' && <Check label={tr('Transparent background', 'Fundo transparente')} value={clear} onChange={setClear} />}
    <p className="hint">{out ? `${mb(out.blob.size)}.` : tr('Preparing the image.', 'Preparando a imagem.')}{out && out.blob.size > 2e6 && Math.abs(p.width / p.height - 16 / 9) < 0.01 && ` ${tr('YouTube may refuse thumbnails over 2 MB. JPG makes a smaller file.', 'O YouTube pode recusar thumbnails acima de 2 MB. Em JPG o arquivo fica menor.')}`}</p>
    <footer><button type="button" className="btn primary" disabled={!out} onClick={() => out && download(out.blob, fileName(p, ext))}>{tr('Download image', 'Baixar imagem')}</button></footer>
  </Dialog>
}
