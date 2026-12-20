// Records a narration over the timeline. It covers the timeline while it is open, so the preview stays in sight.
import { useEffect, useRef, useState } from 'react'
import { download, keepAwake } from '../engine/export'
import { player } from '../engine/player'
import { MicError, microphones, openMic, saveTake, type Mic, type MicProblem } from '../engine/record'
import { tr } from '../i18n'
import { findClip, newClip, projectDuration } from '../model/ops'
import { DUCK, placeVoice } from '../model/voice'
import { edit, endMerge, select, useEditor, usePlayback } from '../store/editor'
import { refOf, useLibrary } from '../store/library'
import { Check, Icon, IconButton, Pick, Range, toast } from './bits'

type Phase = 'opening' | 'ready' | 'count' | 'rec' | 'saving' | 'done' | 'error' | 'lost'
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const help = (k: MicProblem) => ({
  denied: tr('The microphone is blocked for this site. Allow it in the browser, in the site settings beside the address, then try again.', 'O microfone está bloqueado para este site. Libere no navegador, nas permissões do site ao lado do endereço, e tente de novo.'),
  none: tr('No microphone was found. Connect one and try again.', 'Nenhum microfone foi encontrado. Conecte um e tente de novo.'),
  busy: tr('The microphone is being used by another app. Close that app and try again.', 'O microfone está em uso por outro aplicativo. Feche o aplicativo e tente de novo.'),
  unsupported: tr('This browser cannot record sound. Open the site in a recent Chrome, Edge, Firefox or Safari.', 'Este navegador não consegue gravar som. Abra o site em um Chrome, Edge, Firefox ou Safari recente.'),
}[k])

/** How far the other sounds go down while the narration talks. One value for the whole project. */
export function DuckRange() {
  const v = useEditor(s => s.project?.duck ?? DUCK)
  return <Range label={tr('Lower other sounds', 'Baixar outros sons')} value={v} step={0.05} show={n => (n ? `${Math.round(n * 100)}%` : tr('Off', 'Não'))} onChange={n => edit(p => { p.duck = n }, 'duck')} onEnd={endMerge} />
}

function Meter({ mic }: { mic: Mic }) {
  const bar = useRef<HTMLElement>(null), [quiet, setQuiet] = useState(false)
  useEffect(() => {
    let raf = 0, shown = 0, heard = performance.now()
    const look = () => {
      const l = mic.level(), now = performance.now()
      shown = Math.max(l, shown * 0.88); if (l > 0.01) heard = now
      const at = Math.min(1, Math.sqrt(shown)), el = bar.current // the square root makes normal speech fill most of the bar
      if (el) { el.style.width = `${at * 100}%`; el.className = shown > 0.97 ? 'hot' : '' }
      setQuiet(now - heard > 2500)
      raf = requestAnimationFrame(look)
    }
    look()
    return () => cancelAnimationFrame(raf)
  }, [mic])
  return <><div className="meter" role="img" aria-label={tr('Microphone level', 'Nível do microfone')}><i ref={bar} /></div>{quiet && <p className="hint">{tr('No sound is coming from this microphone.', 'Não está chegando som deste microfone.')}</p>}</>
}

export function Recorder({ onClose }: { onClose: () => void }) {
  const [phase, setPhase] = useState<Phase>('opening'), [mic, setMic] = useState<Mic | null>(null), [problem, setProblem] = useState<MicProblem>('none'), [list, setList] = useState<MediaDeviceInfo[]>([]), [count, setCount] = useState(3), [time, setTime] = useState(0), [hear, setHear] = useState(false)
  const playing = usePlayback(s => s.playing), head = usePlayback(s => Math.floor(s.t)), from = useRef(0), [take, setTake] = useState<{ id: string; dur: number } | null>(null), kept = useRef<Blob | null>(null)
  const now = useRef<Phase>('opening'), tries = useRef(0), live = useRef(true), open = useRef<Mic | null>(null), timers = useRef<{ tick?: ReturnType<typeof setInterval>; awake?: () => void; began: number }>({ began: 0 })
  const go = (p: Phase) => { now.current = p; if (live.current) setPhase(p) }
  const letGo = () => { open.current?.close(); open.current = null; if (live.current) setMic(null) }
  const still = () => { clearInterval(timers.current.tick); timers.current.awake?.(); timers.current.awake = undefined; if (player.quiet) { player.quiet = null; player.invalidate() } }

  const connect = async (device?: string) => {
    const turn = ++tries.current
    letGo(); go('opening')
    try {
      const m = await openMic(device)
      if (!live.current || turn !== tries.current) { m.close(); return }
      open.current = m; setMic(m); go('ready')
      setList(await microphones().catch(() => []))
    } catch (e) { if (turn !== tries.current) return; setProblem(e instanceof MicError ? e.kind : 'unsupported'); go('error') }
  }
  const begin = async () => {
    if (!take) from.current = usePlayback.getState().t
    const at = from.current, counting = () => live.current && now.current === 'count'
    player.pause(); player.jump(at)
    if (!open.current) { await connect(); if (!open.current) return }
    go('count')
    for (let n = 3; n > 0; n--) { setCount(n); await new Promise(r => setTimeout(r, 1000)); if (!counting()) return }
    const m = open.current, p = useEditor.getState().project
    if (!m || !p) return
    // the take that is being replaced is never heard, and the rest only when asked for
    player.quiet = c => !hear || c.id === take?.id
    try { await m.start(() => void acts.current.finish()) } catch (e) { console.error(e); still(); setProblem('busy'); go('error'); letGo(); return }
    if (!counting()) { still(); return }
    // the recorder has just said that it began, and the picture starts in the same moment
    timers.current.began = performance.now(); setTime(0); go('rec')
    player.jump(at)
    if (at < projectDuration(p) - 0.05) player.play()
    timers.current.tick = setInterval(() => setTime((performance.now() - timers.current.began) / 1000), 200)
    void keepAwake().then(off => { if (now.current === 'rec') timers.current.awake = off; else off() })
  }
  const finish = async () => {
    if (now.current !== 'rec') return
    go('saving')
    const m = open.current!, dur = (performance.now() - timers.current.began) / 1000, n = useLibrary.getState().user.filter(a => a.type === 'audio' && /^(Narration|Narração)/.test(a.name)).length + 1, name = tr(`Narration ${n}`, `Narração ${n}`), id = useEditor.getState().project?.id, at = from.current
    player.pause()
    const blob = await m.stop(); still(); letGo()
    if (dur < 0.4 || !blob.size) { toast(tr('That was too short to keep. Try again.', 'Foi curto demais para guardar. Tente de novo.')); if (take) go('done'); else if (live.current) void connect(); return }
    try {
      const a = await saveTake(blob, name), p = useEditor.getState().project
      if (!p || p.id !== id) return // the project was closed meanwhile. The take is in My files
      const c = newClip('audio', p, { name: a.name, asset: refOf(a), start: at, duration: a.duration! }); let put = ''
      endMerge(); edit(d => { put = placeVoice(d, c, tr('VO', 'VOZ'), take?.id) }); endMerge()
      select([put]); if (live.current) setTake({ id: put, dur: a.duration! }); player.jump(at); go('done')
    } catch (e) { console.error(e); kept.current = blob; go('lost') }
  }
  const cancel = () => { if (now.current === 'count') go(take ? 'done' : 'ready') }
  const acts = useRef({ finish, cancel, onClose }); acts.current = { finish, cancel, onClose }

  useEffect(() => {
    live.current = true; player.pause(); void connect()
    const key = (e: KeyboardEvent) => {
      const p = now.current, busy = p === 'count' || p === 'rec'
      if (p === 'saving') { e.preventDefault(); e.stopPropagation(); return }
      if (!busy) { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) { e.stopPropagation(); acts.current.onClose() } return }
      if (e.key === 'Tab') return
      e.preventDefault(); e.stopPropagation() // no shortcut may change the project during a take
      if (e.repeat) return
      if (![' ', 'Enter', 'Escape'].includes(e.key)) return
      if (p === 'count') acts.current.cancel(); else void acts.current.finish()
    }
    // a hidden page stops the picture, and phones stop the microphone too
    const hide = () => { if (document.hidden) { acts.current.cancel(); void acts.current.finish() } }
    // pausing the preview ends the take. Reaching the end of the timeline does not, so the last sentence can be finished
    const stop = usePlayback.subscribe((s, o) => { if (now.current !== 'rec' || s.playing === o.playing) return; const p = useEditor.getState().project; if (s.playing ? performance.now() - timers.current.began > 300 : !p || s.t < projectDuration(p) - 0.02) void acts.current.finish() })
    addEventListener('keydown', key, true); document.addEventListener('visibilitychange', hide)
    return () => { live.current = false; removeEventListener('keydown', key, true); document.removeEventListener('visibilitychange', hide); stop(); if (now.current === 'rec') void acts.current.finish(); else { still(); letGo() } }
  }, []) // eslint-disable-line
  const here = useEditor(s => !!(take && s.project && findClip(s.project, take.id)))

  return <div className="recorder" role="region" aria-label={tr('Record narration', 'Gravar narração')} data-phase={phase}>
    <header><h2>{phase === 'done' && take ? tr('Narration recorded', 'Narração gravada') : tr('Record narration', 'Gravar narração')}</h2><span className="spacer" />
      {!['count', 'rec', 'saving'].includes(phase) && <IconButton icon="close" label={tr('Close', 'Fechar')} onClick={onClose} />}</header>
    {phase === 'opening' && <p>{tr('Waiting for the microphone. Allow it when the browser asks.', 'Aguardando o microfone. Permita quando o navegador perguntar.')}</p>}
    {phase === 'error' && <><p className="banner bad">{help(problem)}</p><div className="row"><button type="button" className="btn" onClick={() => void connect()}>{tr('Try again', 'Tentar de novo')}</button></div></>}
    {phase === 'ready' && mic && <><Meter mic={mic} />
      <div className="row"><button type="button" className="btn rec-go" onClick={() => void begin()}><i />{tr(`Record from ${clock(head)}`, `Gravar a partir de ${clock(head)}`)}</button></div>
      <Check label={tr('Play the project sound while I record. Use headphones.', 'Tocar o som do projeto enquanto gravo. Use fones.')} value={hear} onChange={setHear} />
      {list.length > 1 && <Pick label={tr('Microphone', 'Microfone')} value={mic.id} options={list.map((d, i) => [d.deviceId, d.label || tr(`Microphone ${i + 1}`, `Microfone ${i + 1}`)] as const)} onChange={id => void connect(id)} />}</>}
    {phase === 'count' && <><output className="count" aria-live="assertive">{count}</output><div className="row"><button type="button" className="btn" autoFocus onClick={cancel}>{tr('Cancel', 'Cancelar')}</button></div></>}
    {phase === 'rec' && mic && <><div className="row"><output className="rec-time"><i />{clock(time)}</output></div><Meter mic={mic} /><div className="row"><button type="button" className="btn rec-go stop" autoFocus onClick={() => void finish()}><i />{tr('Stop', 'Parar')}</button></div></>}
    {phase === 'saving' && <p>{tr('Saving the narration.', 'Salvando a narração.')}</p>}
    {phase === 'done' && <>{take && here && <><p>{tr(`${clock(take.dur)} of voice, placed at ${clock(from.current)}.`, `${clock(take.dur)} de voz, a partir de ${clock(from.current)}.`)}</p><DuckRange /></>}
      <div className="row">{take && here && <button type="button" className="btn" onClick={() => { if (playing) player.pause(); else { player.jump(from.current); player.play() } }}><Icon name={playing ? 'pause' : 'play'} size={16} />{playing ? tr('Pause', 'Pausar') : tr('Listen', 'Ouvir')}</button>}
        <button type="button" className="btn" onClick={() => void begin()}>{tr('Record again', 'Gravar de novo')}</button><button type="button" className="btn primary" onClick={onClose}>{tr('Done', 'Pronto')}</button></div></>}
    {phase === 'lost' && <><p className="banner bad">{tr('The take could not be saved in this browser, probably because it is out of space. Download it so you do not lose it.', 'Não foi possível salvar a gravação neste navegador, provavelmente por falta de espaço. Baixe o arquivo para não perder.')}</p><div className="row"><button type="button" className="btn primary" onClick={() => kept.current && download(kept.current, `${tr('narration', 'narracao')}.${kept.current.type.includes('webm') ? 'webm' : 'm4a'}`)}>{tr('Download the take', 'Baixar a gravação')}</button></div></>}
  </div>
}
