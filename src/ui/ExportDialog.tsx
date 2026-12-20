import { useEffect, useRef, useState, type ReactNode } from 'react'
import { canExport, canExportClear, canShare, download, exportVideo, fileName, keepAwake, renderStill, share, type ExportOptions } from '../engine/export'
import { player } from '../engine/player'
import { tr } from '../i18n'
import { projectDuration } from '../model/ops'
import type { Project } from '../model/types'
import { useEditor } from '../store/editor'
import { AnimExport, GoalPick, firstGoal, type Goal } from './AnimExport'
import { Check, Dialog, Icon, Pick, Range, oops } from './bits'
import { Publish, ThumbPreview } from './Publish'
import { EmptyNote } from './Slots'
import { useTouch } from './screen'

export const mb = (n: number) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : `${(n / 1e6).toFixed(1)} MB`)
export const clock = (s: number) => (s < 60 ? `${Math.ceil(s)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`)
/** Phones get the share sheet first, because that is where the gallery and the video apps are. */
export function Save({ blob, name, label }: { blob: Blob; name: string; label: string }) {
  const sheet = useTouch() && canShare(blob, name)
  return <>{sheet && <button type="button" className="btn" onClick={() => download(blob, name)}>{tr('Download', 'Baixar')}</button>}
    <button type="button" className="btn primary" onClick={() => (sheet ? share(blob, name).catch(oops) : download(blob, name))}>{sheet && <Icon name="share" size={17} />}{sheet ? tr('Share or save', 'Enviar ou salvar') : label}</button></>
}
export function Progress({ title, run, onStop, onClose }: { title: string; run: { done: number; frame: number; frames: number; left: number }; onStop: () => void; onClose: () => void }) {
  return <Dialog title={title} onClose={onClose}>
    <div className="progress" role="progressbar" aria-valuenow={Math.round(run.done * 100)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${run.done * 100}%` }} /><b>{Math.round(run.done * 100)}%</b></div>
    <p>{tr(`Frame ${run.frame} of ${run.frames}`, `Quadro ${run.frame} de ${run.frames}`)}{run.done > 0.02 && `, ${tr(`about ${clock(run.left)} left`, `faltam cerca de ${clock(run.left)}`)}`}</p>
    <p className="hint">{tr('Keep this page open and on screen. The video is made on this device.', 'Mantenha esta página aberta e na tela. O vídeo é feito neste aparelho.')}</p>
    <footer><button type="button" className="btn" onClick={onStop}>{tr('Cancel export', 'Cancelar exportação')}</button></footer>
  </Dialog>
}
export function ExportDialog({ onClose }: { onClose: () => void }) {
  const [p] = useState(() => useEditor.getState().project!), [goal, setGoal] = useState<Goal>(() => firstGoal(p)), head = <><EmptyNote p={p} /><GoalPick value={goal} onChange={setGoal} /></>
  if (p.kind === 'image') return <ImageExport p={p} onClose={onClose} />
  return goal === 'video' || goal === 'clear' ? <VideoExport p={p} clear={goal === 'clear'} head={head} onFrames={() => setGoal('frames')} onClose={onClose} /> : <AnimExport key={goal} p={p} goal={goal} head={head} onClose={onClose} />
}

function VideoExport({ p, clear, head, onFrames, onClose }: { p: Project; clear: boolean; head: ReactNode; onFrames: () => void; onClose: () => void }) {
  const short = Math.min(p.width, p.height), sizes = [...new Set([480, 720, 1080, 1440, 2160, short])].sort((a, b) => a - b), side = (n: number, h: number) => Math.round((n * h) / short / 2) * 2
  const [height, setHeight] = useState(short), [fps, setFps] = useState(p.fps), [quality, setQuality] = useState<NonNullable<ExportOptions['quality']>>('standard'), [format, setFormat] = useState<'mp4' | 'webm'>('mp4')
  const [run, setRun] = useState<{ done: number; frame: number; frames: number; left: number } | null>(null), [file, setFile] = useState<{ blob: Blob; ext: string; url: string; took: number; silent?: boolean } | null>(null), stop = useRef<AbortController | null>(null)
  const dur = projectDuration(p), w = side(p.width, height), h = side(p.height, height), size = (w * h * Math.min(60, fps) * { draft: 0.05, standard: 0.1, high: 0.18 }[quality] * dur) / 8
  useEffect(() => { player.pause(); return () => stop.current?.abort() }, [])
  useEffect(() => () => { if (file) URL.revokeObjectURL(file.url) }, [file])
  const go = async () => {
    const began = performance.now(), ac = (stop.current = new AbortController())
    let shown = 0
    const rest = await keepAwake()
    setRun({ done: 0, frame: 0, frames: 1, left: 0 })
    try {
      const r = await exportVideo(p, { height, fps, quality, format, transparent: clear }, (done, i) => { const now = performance.now(); if (now - shown < 120 && done < 1) return; shown = now; setRun({ done, ...i, left: ((now - began) / 1000 / done) * (1 - done) }) }, ac.signal)
      setFile({ ...r, url: URL.createObjectURL(r.blob), took: (performance.now() - began) / 1000 })
    } catch (e) { if (!ac.signal.aborted) oops(e) }
    rest(); setRun(null)
  }
  const [post, setPost] = useState(false), [able, setAble] = useState(true)
  useEffect(() => { if (clear) void canExportClear(w, h).then(setAble, () => setAble(false)) }, [clear, w, h])
  if (file && post) return <Publish bytes={file.blob.size} onClose={() => setPost(false)} />
  const title = file ? tr('Your video is ready', 'Seu vídeo está pronto') : tr('Export video', 'Exportar vídeo')
  if (file) return <Dialog title={title} onClose={onClose}>
    <video className={`result ${clear ? 'checker' : ''}`} src={file.url} controls playsInline />
    {file.silent && <p className="banner bad">{tr('This video has no sound: the browser cannot encode audio. Update the system or export on a computer with Chrome or Edge.', 'Este vídeo está sem som: o navegador não consegue gerar áudio. Atualize o sistema ou exporte em um computador com Chrome ou Edge.')}</p>}
    <p className="hint">{w} × {h}, {fps} fps, {file.ext.toUpperCase()}, {mb(file.blob.size)}. {tr(`Took ${clock(file.took)}.`, `Levou ${clock(file.took)}.`)}</p>
    {clear ? <p className="hint">{tr('In OBS, add it as a Media Source.', 'No OBS, adicione como Fonte de mídia.')}</p> : <button type="button" className="btn" onClick={() => setPost(true)}><Icon name="doc" size={17} />{tr('Title, description and checks', 'Título, descrição e conferência')}</button>}
    <footer><button type="button" className="btn" onClick={() => setFile(null)}>{tr('Change settings', 'Mudar ajustes')}</button><Save blob={file.blob} name={fileName(p, file.ext)} label={tr('Download video', 'Baixar vídeo')} /></footer>
  </Dialog>
  if (run) return <Progress title={title} run={run} onStop={() => stop.current?.abort()} onClose={onClose} />
  return <Dialog title={title} onClose={onClose}>
    {head}
    <div className="pair"><Pick label={tr('Size', 'Tamanho')} value={String(height)} options={sizes.map(s => [String(s), `${s}p (${side(p.width, s)} × ${side(p.height, s)})`] as const)} onChange={v => setHeight(+v)} />
      <Pick label={tr('Frames per second', 'Quadros por segundo')} value={String(fps)} options={[...new Set([24, 30, 60, p.fps])].sort((a, b) => a - b).map(f => [String(f), String(f)] as const)} onChange={v => setFps(+v)} /></div>
    <div className="pair"><Pick label={tr('Quality', 'Qualidade')} value={quality} options={[['draft', tr('Draft, small file', 'Rascunho, arquivo menor')], ['standard', tr('Standard', 'Padrão')], ['high', tr('High, large file', 'Alta, arquivo maior')]]} onChange={setQuality} />
      {!clear && <Pick label={tr('File type', 'Tipo de arquivo')} value={format} options={[['mp4', 'MP4'], ['webm', 'WebM']]} onChange={setFormat} />}</div>
    {!dur ? <p className="banner">{tr('The timeline is empty. Add a clip first.', 'A linha do tempo está vazia. Adicione um clipe primeiro.')}</p>
      : !canExport() ? <p className="banner bad">{tr('This browser cannot encode video. Open the site in a recent Chrome or Edge.', 'Este navegador não consegue gerar vídeo. Abra o site em uma versão recente do Chrome ou Edge.')}</p>
        : clear && !able ? <div className="banner bad"><p>{tr('This browser cannot make transparent video. Chrome on a computer can. PNG frames work everywhere.', 'Este navegador não gera vídeo transparente. O Chrome no computador gera. Os quadros em PNG funcionam em qualquer lugar.')}</p><button type="button" className="btn small" onClick={onFrames}>{tr('Make PNG frames', 'Gerar quadros em PNG')}</button></div>
        : <p className="hint">{clear && `${tr('A WebM without a background. Text, shapes and cutouts stay, full-screen pictures still cover it.', 'Um WebM sem fundo. Textos, formas e recortes ficam, imagens de tela cheia continuam cobrindo.')} `}{tr(`${clock(dur)} of video, up to about ${mb(size)}.`, `${clock(dur)} de vídeo, até cerca de ${mb(size)}.`)}</p>}
    <footer><button type="button" className="btn primary" disabled={!dur || !canExport() || (clear && !able)} onClick={go}>{tr('Export', 'Exportar')}</button></footer>
  </Dialog>
}

function ImageExport({ p, onClose }: { p: Project; onClose: () => void }) {
  const [type, setType] = useState<'image/png' | 'image/jpeg' | 'image/webp'>('image/png'), [k, setK] = useState('1'), [quality, setQuality] = useState(0.92), [clear, setClear] = useState(false), [out, setOut] = useState<{ blob: Blob; url: string } | null>(null)
  const alpha = clear && type !== 'image/jpeg', exts: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }, ext = exts[out?.blob.type ?? type] ?? 'png' // some browsers answer a WebP request with a PNG
  useEffect(() => {
    let live = true
    const timer = setTimeout(() => renderStill(p, 0, { width: Math.round(p.width * +k), type, quality, transparent: alpha }).then(blob => { if (live) setOut({ blob, url: URL.createObjectURL(blob) }) }).catch(oops), 150)
    return () => { live = false; clearTimeout(timer) }
  }, [p, type, k, quality, alpha])
  useEffect(() => () => { if (out) URL.revokeObjectURL(out.url) }, [out])
  const cover = Math.abs(p.width / p.height - 16 / 9) < 0.01
  return <Dialog title={tr('Export image', 'Exportar imagem')} wide={cover} onClose={onClose}>
    {out && <img className={`result ${alpha ? 'checker' : ''}`} src={out.url} alt={p.name} />}
    <div className="pair"><Pick label={tr('File type', 'Tipo de arquivo')} value={type} options={[['image/png', 'PNG'], ['image/jpeg', 'JPG'], ['image/webp', 'WebP']]} onChange={setType} /><Pick label={tr('Size', 'Tamanho')} value={k} options={['0.5', '1', '2'].filter(s => p.width * +s <= 7680 && p.height * +s <= 7680).map(s => [s, `${Math.round(p.width * +s)} × ${Math.round(p.height * +s)}`] as const)} onChange={setK} /></div>
    {type !== 'image/png' && <Range label={tr('Quality', 'Qualidade')} min={0.4} max={1} value={quality} onChange={setQuality} />}
    {type !== 'image/jpeg' && <Check label={tr('Transparent background', 'Fundo transparente')} value={clear} onChange={setClear} />}
    <p className="hint">{out ? `${mb(out.blob.size)}.` : tr('Preparing the image.', 'Preparando a imagem.')}{out && out.blob.size > 2e6 && cover && ` ${tr('YouTube may refuse thumbnails over 2 MB. JPG makes a smaller file.', 'O YouTube pode recusar thumbnails acima de 2 MB. Em JPG o arquivo fica menor.')}`}</p>
    {out && cover && <ThumbPreview p={p} url={out.url} />}
    <footer>{out ? <Save blob={out.blob} name={fileName(p, ext)} label={tr('Download image', 'Baixar imagem')} /> : <button type="button" className="btn primary" disabled>{tr('Download image', 'Baixar imagem')}</button>}</footer>
  </Dialog>
}
