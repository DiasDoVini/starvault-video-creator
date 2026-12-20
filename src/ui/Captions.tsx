// Captions: the voice of the project becomes lines, and the lines are corrected here while they are seen on the preview.
import { useEffect, useMemo, useRef, useState } from 'react'
import { create } from 'zustand'
import { allNames, cancel, inked, makeCaptions, setPrefs, useJob, usePrefs, wide } from '../captions/job'
import { FROM, device, diedWith, keptBytes, megabytes, memory, missing, removeModels, running, tooWeak, type Device, type ModelId } from '../captions/models'
import { LANGS } from '../captions/words'
import { fileName } from '../engine/export'
import { player } from '../engine/player'
import { tr, useLang } from '../i18n'
import { CAPTIONS, captionTrack, firstColor, fixCaptions, fixedRun, isCaptions, joinCaption, readCaptions, recolor, restyle, rewrite, shiftCaptions, likely, sources, splitCaption, timeCaption, toSrt, unfix, type Caption, type CaptionStyle } from '../model/captions'
import { findClip } from '../model/ops'
import type { Clip, Project, Said } from '../model/types'
import { useBrand } from '../store/brand'
import { edit, endMerge, select, useEditor, usePlayback } from '../store/editor'
import { getAsset } from '../store/library'
import { Check, Color, Icon, IconButton, Num, Pick, Section, oops, toast } from './bits'
import './captions.css'

export const useCaptionPanel = create<{ open: boolean }>(() => ({ open: false }))
export const openCaptions = (open = true) => useCaptionPanel.setState({ open })
useEditor.subscribe((s, o) => { if (s.project?.id !== o.project?.id) openCaptions(false) })

const change = (fn: (p: Project) => void) => { endMerge(); edit(fn); endMerge() }
const clock = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`
/** Whether a file has sound that a person could speak in. */
export const hears = (ref?: string) => { const a = getAsset(ref); return !!a && (a.type === 'audio' || !!a.audio) }
const tongue = (l: string, ui: string) => { try { const n = new Intl.DisplayNames([ui], { type: 'language' }).of(l === 'jw' ? 'jv' : l) ?? l; return n[0].toUpperCase() + n.slice(1) } catch { return l } }
const tell = (n: number) => `${megabytes(n)} MB`

/** The way here from the clip that is selected: a caption, or something where a person speaks. */
export function CaptionLink({ p, c }: { p: Project; c: Clip }) {
  const open = useCaptionPanel(s => s.open), is = c.type === 'text' && !!captionTrack(p) && p.tracks.some(t => isCaptions(t) && t.clips.includes(c))
  if (open || p.kind !== 'video' || (!is && (!(c.type === 'video' || c.type === 'audio') || !hears(c.asset) || c.freeze))) return null
  return <div className="section-in caps-link"><button type="button" className="btn small" onClick={() => openCaptions()}><Icon name="caption" size={16} />{is ? tr('Edit all the captions', 'Editar todas as legendas') : tr('Make captions', 'Criar legendas')}</button></div>
}
export function CaptionsPanel({ p }: { p: Project }) {
  const list = useMemo(() => readCaptions(p), [p.tracks]), busy = useJob(s => !!s.busy), track = captionTrack(p), [make, setMake] = useState(() => !list.length) // eslint-disable-line
  useEffect(() => { void inked() }, [])
  useEffect(() => { if (busy) setMake(true) }, [busy])
  return <section className="caps" aria-label={tr('Captions', 'Legendas')}>
    <header><h2>{tr('Captions', 'Legendas')}</h2><span className="spacer" />{list.length > 0 && !busy && <button type="button" className="btn small" onClick={() => setMake(!make)}>{make ? tr('Back to the lines', 'Voltar às falas') : tr('Listen again', 'Ouvir de novo')}</button>}<IconButton icon="close" label={tr('Close captions', 'Fechar legendas')} onClick={() => openCaptions(false)} /></header>
    {make || !list.length ? <Maker p={p} has={list.length > 0} done={() => setMake(false)} /> : <>
      {track?.locked && <p className="banner">{tr('The caption layer is locked. Unlock it to change the lines.', 'A camada de legendas está bloqueada. Desbloqueie para mudar as falas.')}</p>}
      {!track?.locked && <><Looks p={p} /><Tools p={p} list={list} /></>}<Lines list={list} locked={!!track?.locked} /></>}
  </section>
}

/* ---------- from voice to lines ---------- */
function Maker({ p, has, done }: { p: Project; has: boolean; done: () => void }) {
  const { lang, model, fix, names, style } = usePrefs(), ui = useLang(s => s.lang), busy = useJob(s => s.busy), error = useJob(s => s.error), selection = useEditor(s => s.selection)
  const from = useMemo(() => sources(p, hears, selection), [p.tracks, selection]), [picked, setPicked] = useState(''), src = from.find(s => s.id === picked) ?? likely(p, from) // eslint-disable-line
  const [on, setOn] = useState<Device>(), [need, setNeed] = useState<Partial<Record<ModelId, { left: number; all: number }>>>({}), [kept, setKept] = useState(0), [ask, setAsk] = useState(false), [beside, setBeside] = useState(false), [died, setDied] = useState(diedWith), [problem, setProblem] = useState('')
  const look = async () => { const d = await device(), [light, precise, k] = await Promise.all([missing('light', d), missing('precise', d), keptBytes()]); setOn(d); setNeed({ light, precise }); setKept(k) }
  useEffect(() => { look().catch(e => setProblem((e as Error).message)) }, [!busy]) // eslint-disable-line
  const left = need[model]?.left ?? 0, weak = tooWeak(model), gb = memory()
  const langs = useMemo((): [string, string][] => [['', tr('Find out by itself', 'Descobrir sozinho')], ['en', tongue('en', ui)], ['pt', tongue('pt', ui)], ...LANGS.filter(l => l !== 'en' && l !== 'pt').map((l): [string, string] => [l, tongue(l, ui)]).sort((a, b) => a[1].localeCompare(b[1]))], [ui])
  const go = async () => {
    setAsk(false); setDied(null); running(null); player.pause()
    try {
      const r = await makeCaptions({ clips: src!.clips, model, lang: lang || undefined, names, fix, style, replace: !beside, download: true }), first = findClip(useEditor.getState().project!, r.ids[0])
      done(); if (first) player.jump(first.clip.start + 0.001)
      toast(`${tr(`${r.ids.length} captions in ${tongue(r.lang, ui)}.`, `${r.ids.length} legendas em ${tongue(r.lang, ui)}.`)}${r.fixed ? tr(` Game names corrected: ${r.fixed}.`, ` Nomes do jogo corrigidos: ${r.fixed}.`) : ''}${r.rough ? tr(' In some lines the time of each word is a guess.', ' Em algumas falas, o tempo de cada palavra é estimado.') : ''}`)
      if (r.moved) toast(tr('The timeline changed while the model was listening. Check the times of the captions.', 'A linha do tempo mudou enquanto o modelo ouvia. Confira os tempos das legendas.'), { bad: true })
    } catch (e) { if ((e as Error).name !== 'AbortError') console.warn(e) }
  }
  if (busy) {
    const what = busy.step === 'download' ? tr('Downloading the speech model', 'Baixando o modelo de fala') : busy.step === 'load' ? tr('Starting the speech model', 'Iniciando o modelo de fala') : tr('Listening', 'Ouvindo')
    return <div className="caps-busy"><p role="status">{what}{busy.step === 'listen' && busy.lang && ` · ${tongue(busy.lang, ui)}`}</p><div className="progress" role="progressbar" aria-label={what} aria-valuenow={Math.round(busy.p * 100)}><i style={{ width: `${busy.p * 100}%` }} /><b>{Math.round(busy.p * 100)}%</b></div>
      {busy.last && <p className="hint caps-last">{busy.last}</p>}<p className="hint">{busy.step === 'download' ? tr('This happens once. After it, captions work without internet.', 'Isso acontece uma vez só. Depois, as legendas funcionam sem internet.') : tr('You can keep editing. Keep this tab open.', 'Você pode continuar editando. Deixe esta aba aberta.')}</p>
      <div className="row"><button type="button" className="btn" onClick={cancel}>{tr('Cancel', 'Cancelar')}</button></div></div>
  }
  if (!src) return <p className="empty">{tr('There is no voice on the timeline yet. Record a narration, or add a video or sound where somebody speaks. Muted layers and frozen clips are not heard.', 'Ainda não há voz na linha do tempo. Grave uma narração ou adicione um vídeo ou som em que alguém fala. Camadas sem som e clipes congelados não são ouvidos.')}</p>
  const called = (s: (typeof from)[number]) => s.kind === 'clips' ? (s.clips.length > 1 ? tr(`The ${s.clips.length} selected clips`, `Os ${s.clips.length} clipes selecionados`) : tr(`Selected: ${s.name}`, `Selecionado: ${s.name}`)) : s.kind === 'voice' ? tr('The narration', 'A narração') : s.kind === 'all' ? tr('Everything that is heard', 'Tudo o que se ouve') : tr(`Layer ${s.name}`, `Camada ${s.name}`)
  const choice = (id: ModelId, name: string, about: string) => <label className="caps-model" key={id}><input type="radio" name="caps-model" checked={model === id} disabled={tooWeak(id)} onChange={() => { setPrefs({ model: id }); setAsk(false) }} /><span><strong>{name}</strong><small>{about}</small><small className={need[id]?.left ? '' : 'ok'}>{tooWeak(id) ? tr('Needs more memory than this device has', 'Precisa de mais memória do que este aparelho tem') : !need[id] ? '…' : need[id]!.left ? tr(`${tell(need[id]!.left)} to download once`, `${tell(need[id]!.left)} para baixar uma vez`) : tr('Ready, works offline', 'Pronto, funciona sem internet')}</small></span></label>
  return <div className="caps-make">
    <Pick label={tr('Listen to', 'Ouvir')} value={src.id} options={from.map(s => [s.id, called(s)] as const)} onChange={setPicked} />
    <Pick label={tr('Language', 'Idioma')} value={lang} options={langs} onChange={v => setPrefs({ lang: v })} />
    <div className="caps-models" role="radiogroup" aria-label={tr('Speech model', 'Modelo de fala')}>{choice('light', tr('Fast', 'Rápido'), tr('Good for a clear voice', 'Bom para uma voz clara'))}{choice('precise', tr('Precise', 'Preciso'), tr('Better with game noise and in Portuguese', 'Melhor com barulho do jogo e em português'))}</div>
    <Check label={tr('Correct the names of heroes, skills and items', 'Corrigir nomes de heróis, habilidades e itens')} value={fix} onChange={v => setPrefs({ fix: v })} />
    <label className="field"><span>{tr('Other names you say', 'Outros nomes que você fala')}</span><input value={names} placeholder={tr('Your nick, your team', 'Seu nick, seu time')} maxLength={600} onChange={e => setPrefs({ names: e.target.value })} /></label>
    {has && <Check label={tr('Keep the captions that are there, and write on a new layer', 'Manter as legendas atuais e escrever em uma camada nova')} value={beside} onChange={setBeside} />}
    {died && <p className="banner bad">{tr('The last time, the page closed while the model was working. This device probably ran out of memory.', 'Da última vez, a página fechou enquanto o modelo trabalhava. Provavelmente faltou memória neste aparelho.')} {died === 'precise' ? tr('Try the fast model.', 'Tente o modelo rápido.') : tr('Close other apps and tabs first, or make the captions on a computer.', 'Feche outros apps e abas antes, ou faça as legendas em um computador.')}</p>}
    {(error || problem) && <p className="banner bad" role="alert">{error || problem}</p>}
    {ask ? <div className="caps-ask" role="group" aria-label={tr('Download the speech model', 'Baixar o modelo de fala')}>
      <p><strong>{tr(`The speech model is a download of ${tell(left)}, made once.`, `O modelo de fala é um download de ${tell(left)}, feito uma vez só.`)}</strong></p>
      <p>{tr(`It comes from ${FROM}, a public library of models, and stays in this browser, so captions also work offline. You can remove it here at any time.`, `Ele vem de ${FROM}, uma biblioteca pública de modelos, e fica neste navegador, então as legendas também funcionam sem internet. Você pode removê-lo aqui quando quiser.`)}</p>
      <p>{tr('Your voice never leaves this device: the model works here.', 'Sua voz não sai deste aparelho: o modelo trabalha aqui.')} <a className="link" href={`${import.meta.env.BASE_URL}speech-licenses.txt`} target="_blank" rel="noreferrer">{tr('Licenses', 'Licenças')}</a></p>
      <div className="row"><button type="button" className="btn primary" autoFocus onClick={() => void go()}>{tr(`Download ${tell(left)} and start`, `Baixar ${tell(left)} e começar`)}</button><button type="button" className="btn" onClick={() => setAsk(false)}>{tr('Not now', 'Agora não')}</button></div></div>
      : <div className="row"><button type="button" className="btn primary" disabled={!need[model] || weak} onClick={() => { if (left) setAsk(true); else void go() }}><Icon name="caption" size={18} />{tr('Make captions', 'Criar legendas')}</button></div>}
    <p className="hint">{tr('Your voice never leaves this device.', 'Sua voz não sai deste aparelho.')}{on === 'cpu' && ` ${tr('Here the processor does the work, so it takes a while.', 'Aqui o trabalho é do processador, então demora um pouco.')}`}{gb !== undefined && gb < 4 && ` ${tr('This device has little memory. Close other apps before you start.', 'Este aparelho tem pouca memória. Feche outros apps antes de começar.')}`}</p>
    {kept > 0 && <p className="hint caps-kept">{tr(`Speech models in this browser: ${tell(kept)}.`, `Modelos de fala neste navegador: ${tell(kept)}.`)} <button type="button" className="link" onClick={() => { removeModels().then(look).then(() => toast(tr('The speech model was removed. It can be downloaded again.', 'O modelo de fala foi removido. Ele pode ser baixado de novo.'))).catch(oops) }}>{tr('Remove', 'Remover')}</button></p>}
  </div>
}

/* ---------- how they look ---------- */
function Looks({ p }: { p: Project }) {
  const s = usePrefs(x => x.style), ui = useLang(x => x.lang), b = useBrand(), first = captionTrack(p)?.clips.find(c => c.type === 'text')?.said, now: CaptionStyle = first ? { ...s, look: first.look, color: first.color } : s
  const put = (d: Partial<CaptionStyle>, lines: boolean, key = '') => { const next = { ...now, ...d }; setPrefs({ style: next }); if (key) edit(q => recolor(q, next), key); else change(q => { if (lines) restyle(q, next, { wide }); else recolor(q, next) }) }
  const looks: [Said['look'], string][] = [['color', tr('Another color', 'Outra cor')], ['box', tr('Box behind it', 'Caixa atrás dela')], ['pop', tr('Bigger', 'Maior')], ['fill', tr('Painted as it is said', 'Pintada conforme a fala')], ['show', tr('Appears as it is said', 'Aparece conforme a fala')], ['none', tr('The same as the others', 'Igual às outras')]]
  const colors = [...new Set([b.color, b.color2, '#ffc53d', '#7a2bff', '#1f7bff', '#e3263d', '#4be04b'].filter(Boolean).map(c => c.toLowerCase()))]
  return <Section title={tr('Style', 'Estilo')} open={false}>
    <div className="caps-styles" role="group" aria-label={tr('Caption styles', 'Estilos de legenda')}>{Object.entries(CAPTIONS).map(([id, c]) => <button type="button" key={id} className={`caps-style ${id}`} aria-pressed={s.id === id} onClick={() => put({ id, look: c.look, color: firstColor(id, b.color2 || b.color) }, true)}><span aria-hidden="true">Push <b>core</b></span><small>{ui === 'pt' ? c.namePt : c.name}</small></button>)}</div>
    <div className="caps-pair"><div className="field"><span>{tr('Lines', 'Linhas')}</span><div className="seg">{([1, 2] as const).map(n => <button type="button" key={n} aria-pressed={s.lines === n} onClick={() => put({ lines: n }, true)}>{n}</button>)}</div></div>
      <div className="field"><span>{tr('Position', 'Posição')}</span><div className="seg">{([['low', tr('Low', 'Baixo')], ['middle', tr('Middle', 'Meio')], ['top', tr('Top', 'Topo')]] as const).map(([v, l]) => <button type="button" key={v} aria-pressed={s.place === v} onClick={() => put({ place: v }, false)}>{l}</button>)}</div></div></div>
    <Pick label={tr('Word being said', 'Palavra falada')} value={now.look} options={looks} onChange={look => put({ look }, false)} />
    {now.look !== 'none' && now.look !== 'show' && <><div className="caps-colors" role="group" aria-label={tr('Color of the word', 'Cor da palavra')}>{colors.map(c => <button type="button" key={c} style={{ background: c }} aria-label={c} aria-pressed={now.color.toLowerCase() === c} onClick={() => put({ color: c }, false)} />)}</div><details className="caps-more"><summary>{tr('Choose another color', 'Escolher outra cor')}</summary><Color label={tr('Color', 'Cor')} value={now.color} onChange={color => put({ color }, false, 'capcolor')} onEnd={endMerge} /></details></>}
    <p className="hint">{tr('A new style or number of lines breaks the captions again. Words you corrected stay.', 'Trocar o estilo ou o número de linhas quebra as legendas de novo. As palavras corrigidas ficam.')}</p>
  </Section>
}

/* ---------- all the lines together ---------- */
function Tools({ p, list }: { p: Project; list: Caption[] }) {
  const names = usePrefs(s => s.names)
  const save = () => { const url = URL.createObjectURL(new Blob([toSrt(list)], { type: 'application/x-subrip' })), a = document.createElement('a'); a.href = url; a.download = fileName(p, 'srt'); a.click(); setTimeout(() => URL.revokeObjectURL(url), 10000) }
  const fix = () => { let n = 0; change(q => { n = fixCaptions(q, allNames(names)) }); toast(n ? tr(`Names corrected: ${n}. Each one can be undone in its line.`, `Nomes corrigidos: ${n}. Cada um pode ser desfeito na sua fala.`) : tr('No wrong names were found.', 'Nenhum nome errado foi encontrado.')) }
  return <Section title={tr('Time, names and file', 'Tempo, nomes e arquivo')} open={false}>
    <div className="caps-shift"><span>{tr('Move all the captions', 'Mover todas as legendas')}</span><div className="row">{[-0.5, -0.1, 0.1, 0.5].map(d => <button type="button" key={d} className="btn small" onClick={() => change(q => { shiftCaptions(q, d) })}>{d > 0 ? '+' : '−'}{Math.abs(d)} s</button>)}</div></div>
    <div className="row"><button type="button" className="btn small" onClick={fix}>{tr('Correct game names', 'Corrigir nomes do jogo')}</button><button type="button" className="btn small" onClick={save}><Icon name="download" size={16} />{tr('Save as .srt', 'Salvar como .srt')}</button></div>
  </Section>
}

function Lines({ list, locked }: { list: Caption[]; locked: boolean }) {
  const now = usePlayback(s => list.find(l => s.t >= l.start - 1e-6 && s.t < l.end - 1e-6)?.id), playing = usePlayback(s => s.playing), selection = useEditor(s => s.selection), ref = useRef<HTMLOListElement>(null)
  useEffect(() => { if (playing && now) ref.current?.querySelector(`[data-line="${now}"]`)?.scrollIntoView({ block: 'nearest' }) }, [now, playing])
  return <ol className="caps-lines" ref={ref} aria-label={tr('Lines', 'Falas')}>{list.map((l, i) => <Line key={l.id} l={l} last={i === list.length - 1} now={l.id === now} on={selection.includes(l.id)} locked={locked} />)}</ol>
}
function Line({ l, last, now, on, locked }: { l: Caption; last: boolean; now: boolean; on: boolean; locked: boolean }) {
  const area = useRef<HTMLTextAreaElement>(null), unsure = l.words.filter(w => w.p !== undefined)
  const go = () => { player.pause(); player.jump(l.start + 0.001); select([l.id]) }
  // the cut is where the cursor is. Without one, at the playhead, or in the middle
  const cut = () => {
    const el = area.current!, a = el.value.slice(0, el.selectionStart), inside = /\S$/.test(a) && /^\S/.test(el.value.slice(a.length)), caret = a.split(/\s+/).filter(Boolean).length - (inside ? 1 : 0), { t } = usePlayback.getState(), head = l.words.findIndex(w => w.t > t + 0.001), fits = (n: number) => n > 0 && n < l.words.length
    change(p => { splitCaption(p, l.id, fits(caret) ? caret : t > l.start && t < l.end && fits(head) ? head : Math.ceil(l.words.length / 2)) })
  }
  const retime = (a: number, b: number) => { let ok = true; edit(p => { ok = timeCaption(p, l.id, a, b) }, `captime${l.id}`); if (!ok) toast(tr('It does not fit between the other lines', 'Não cabe entre as outras falas'), { bad: true }) }
  return <li data-line={l.id} className={`${now ? 'now' : ''} ${on ? 'on' : ''}`}>
    <div className="caps-top"><button type="button" className="caps-time" onClick={go} aria-label={tr(`Go to ${clock(l.start)}`, `Ir para ${clock(l.start)}`)}>{clock(l.start)}</button>{l.rough && l.timed && <span className="hint" title={tr('The time of each word is a guess', 'O tempo de cada palavra é estimado')}>≈</span>}<span className="spacer" />
      <IconButton icon="cut" label={tr('Split at the cursor', 'Dividir no cursor')} disabled={locked || l.words.length < 2} onPointerDown={e => e.preventDefault()} onClick={cut} /><IconButton icon="join" label={tr('Join with the next line', 'Juntar com a próxima fala')} disabled={locked || last} onClick={() => change(p => { joinCaption(p, l.id) })} /></div>
    <textarea ref={area} rows={Math.min(4, l.text.split('\n').length)} value={l.text} readOnly={locked} aria-label={tr(`Caption at ${clock(l.start)}`, `Legenda em ${clock(l.start)}`)} onFocus={() => { if (!on) select([l.id]); const { t } = usePlayback.getState(); if (t < l.start || t >= l.end) { player.pause(); player.jump(l.start + 0.001) } }} onChange={e => edit(p => { rewrite(p, l.id, e.target.value) }, `cap${l.id}`)} onBlur={endMerge} />
    {l.words.some(w => w.was) && <div className="caps-fixed">{l.words.map((w, i) => w.was && <button type="button" key={i} disabled={locked} title={tr('Put back what was heard', 'Voltar ao que foi ouvido')} onClick={() => change(p => { unfix(p, l.id, i) })}><s>{w.was}</s> {l.words.slice(i, i + fixedRun(l.words, i)).map(x => x.w).join(' ')}<Icon name="undo" size={14} /></button>)}</div>}
    {on && unsure.length > 0 && <p className="hint">{tr('Not sure about: ', 'Dúvida em: ')}{unsure.map(w => w.w.replace(/[.,!?;:]+$/, '')).join(', ')}</p>}
    {on && !locked && <><div className="caps-pair"><Num label={tr('Starts', 'Começa')} unit="s" value={l.start} digits={2} step={0.05} min={0} onChange={v => retime(v, l.end)} onEnd={endMerge} /><Num label={tr('Ends', 'Termina')} unit="s" value={l.end} digits={2} step={0.05} min={0} onChange={v => retime(l.start, v)} onEnd={endMerge} /></div>
      <div className="caps-shift"><span>{tr('Move from here on', 'Mover daqui em diante')}</span><div className="row">{[-0.1, 0.1].map(d => <button type="button" key={d} className="btn small" onClick={() => change(p => { shiftCaptions(p, d, { from: l.id }) })}>{d > 0 ? '+' : '−'}0.1 s</button>)}<button type="button" className="btn small" onClick={() => change(p => { const t = captionTrack(p); if (t) t.clips = t.clips.filter(c => c.id !== l.id) })}>{tr('Delete line', 'Excluir fala')}</button></div></div></>}
  </li>
}
