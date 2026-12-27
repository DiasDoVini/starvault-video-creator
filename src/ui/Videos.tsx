// Ready-made videos: the list, the short form and the preview.
import { useEffect, useMemo, useState } from 'react'
import { renderStill } from '../engine/still'
import { player } from '../engine/player'
import { nameOf, tr, useLang } from '../i18n'
import { fmtTime, projectDuration } from '../model/ops'
import { emptySlots, slotsOf } from '../model/slots'
import { FORMATS, isItem, type Project } from '../model/types'
import type { VideoLang } from '../model/variants'
import { VIDEOS, type Beat, type Field, type ReadyVideo } from '../model/videos'
import { useBrand } from '../store/brand'
import { useEditor, usePlayback } from '../store/editor'
import { loadLibrary, useLibrary } from '../store/library'
import { addVideo, draftVideo, makeVideo } from '../store/videos'
import { CalculatorDialog } from './Calculator'
import { TemplateThumb } from './scene-draw'
import { Check, Dialog, Icon, Pick, oops, toast } from './bits'
import './videos.css'

const Cards = ({ onPick, tall }: { onPick: (v: ReadyVideo) => void; tall?: boolean }) => <ul className="video-grid">{VIDEOS.map(v => <li key={v.id}><button type="button" className="scene" onClick={() => onPick(v)}><TemplateThumb id={v.scene} tall={tall} /><strong>{nameOf(v)}</strong><small>{tr(v.about, v.aboutPt)}</small></button></li>)}</ul>
/** The section of the home page. */
export function ReadyVideos() {
  const [pick, setPick] = useState<ReadyVideo | null>(null)
  return <section className="block" id="videos"><div className="block-head"><h2>{tr('Ready-made videos', 'Vídeos prontos para preencher')}</h2></div>
    <p className="video-intro">{tr('Whole videos with cuts, music and transitions in place. Answer a few questions and put your footage where it is marked.', 'Vídeos inteiros, com cortes, música e transições no lugar. Responda poucas perguntas e coloque seu vídeo onde estiver marcado.')}</p>
    <Cards onPick={setPick} />{pick && <VideoDialog first={pick} onClose={() => setPick(null)} />}</section>
}
/** At the top of the scenes in the editor. */
export function SceneTools({ still }: { still: boolean }) {
  const [open, setOpen] = useState<'' | 'videos' | 'calculator'>('')
  return <div className="scene-tools">{!still && <button type="button" className="btn" onClick={() => setOpen('videos')}><Icon name="film" size={17} />{tr('Ready-made videos', 'Vídeos prontos')}</button>}
    <button type="button" className="btn" onClick={() => setOpen('calculator')}><Icon name="sliders" size={17} />{tr('Builds from the calculator', 'Builds da calculadora')}</button>
    {open === 'videos' && <VideoDialog onClose={() => setOpen('')} />}{open === 'calculator' && <CalculatorDialog onClose={() => setOpen('')} />}</div>
}

/** Makes a project when none is open, and adds to the open one otherwise. */
export function VideoDialog({ first, onClose }: { first?: ReadyVideo; onClose: () => void }) {
  const [video, setVideo] = useState(first ?? null), ready = useLibrary(s => s.ready), open = useEditor(s => s.project)
  useEffect(() => { player.pause(); void loadLibrary() }, [])
  if (!video) return <Dialog title={tr('Ready-made videos', 'Vídeos prontos para preencher')} wide onClose={onClose}><Cards onPick={setVideo} tall={!!open && open.height > open.width * 1.1} /></Dialog>
  return <Dialog title={nameOf(video)} wide onClose={onClose}>{ready ? <Form key={video.id} video={video} open={open} onBack={first ? undefined : () => setVideo(null)} onClose={onClose} /> : <span className="spinner" />}</Dialog>
}

function Form({ video, open, onBack, onClose }: { video: ReadyVideo; open: Project | null; onBack?: () => void; onClose: () => void }) {
  const ui = useLang(s => s.lang), brand = useBrand(), [lang, setLang] = useState<VideoLang>(ui), [values, setValues] = useState<Record<string, string>>({}), [format, setFormat] = useState('landscape'), [official, setOfficial] = useState(video.samples), [music, setMusic] = useState(true), [busy, setBusy] = useState(false)
  const [now] = useState(() => usePlayback.getState().t), full = open ? projectDuration(open) : 0, middle = full > 0 && now > 0.05 && now < full - 0.05, [where, setWhere] = useState<'end' | 'here'>('end')
  const formats = FORMATS.filter(f => f.kind === 'video'), f = formats.find(x => x.id === format)!, size = open ? { width: open.width, height: open.height } : { width: f.w, height: f.h }, choices = { values, lang, samples: official, music }
  const key = JSON.stringify([choices, size, brand]), draft = useMemo(() => draftVideo(video.id, size, choices), [key]) // eslint-disable-line
  const def = (q: Field) => (lang === 'pt' ? q.defPt ?? q.def : q.def), places = slotsOf(draft.project).length, empty = emptySlots(draft.project).length, change = (q: Field, v: string) => setValues(o => ({ ...o, [q.key]: v }))
  const go = async () => {
    setBusy(true)
    try {
      if (!open) { const p = await makeVideo(video.id, size, choices); location.hash = `#/edit/${p.id}`; return }
      const { start } = addVideo(video.id, choices, where === 'here' && middle ? now : undefined)
      player.jump(start + 1); useEditor.setState({ pane: 'stage' }); onClose()
      toast(tr(`Added with ${places} places for your footage. They are marked on the timeline.`, `Adicionado com ${places} lugares para o seu vídeo. Eles estão marcados na linha do tempo.`))
    } catch (e) { oops(e); setBusy(false) }
  }
  return <form className="video-form" onSubmit={e => { e.preventDefault(); if (!busy) void go() }}>
    <Story draft={draft} id={key} />
    <div className="video-fields">
      {!open && <div className="video-choice"><span>{tr('Size', 'Tamanho')}</span><div className="seg">{formats.map(x => <button type="button" key={x.id} aria-pressed={format === x.id} title={`${x.w} × ${x.h}`} onClick={() => setFormat(x.id)}>{x.id === 'landscape' ? tr('Landscape', 'Horizontal') : x.id === 'vertical' ? 'Vertical' : tr('Square', 'Quadrado')}</button>)}</div></div>}
      <div className="video-choice"><span>{tr('Language of the video', 'Idioma do vídeo')}</span><div className="seg">{(['en', 'pt'] as const).map(l => <button type="button" key={l} aria-pressed={lang === l} onClick={() => setLang(l)}>{l === 'pt' ? tr('Portuguese', 'Português') : tr('English', 'Inglês')}</button>)}</div></div>
      <div className="video-asks">{video.fields.map(q => <Ask key={q.key} q={q} value={values[q.key] ?? def(q)} lang={lang} hint={q.key === 'channel' ? brand.handle || brand.name : ''} onChange={v => change(q, v)} />)}</div>
      <div className="video-choice"><span>{tr('Until you add your footage', 'Até você colocar seu vídeo')}</span><div className="seg"><button type="button" aria-pressed={official} onClick={() => setOfficial(true)}>{tr('Official clips', 'Clipes oficiais')}</button><button type="button" aria-pressed={!official} onClick={() => setOfficial(false)}>{tr('Empty places', 'Lugares vazios')}</button></div></div>
      {official && empty > 0 && <p className="hint">{empty === places ? tr('The kit has no official clip of this hero, so the places start empty.', 'O kit não tem clipe oficial deste herói, então os lugares começam vazios.') : tr('Places without an official clip start empty.', 'Lugares sem clipe oficial começam vazios.')}</p>}
      <Check label={tr('Music from the official trailers', 'Música dos trailers oficiais')} value={music} onChange={setMusic} />
      {middle && <div className="video-choice"><span>{tr('Where', 'Onde')}</span><div className="seg"><button type="button" aria-pressed={where === 'end'} onClick={() => setWhere('end')}>{tr('At the end', 'No fim')}</button><button type="button" aria-pressed={where === 'here'} onClick={() => setWhere('here')}>{tr(`At ${fmtTime(now).slice(0, 5)}`, `Em ${fmtTime(now).slice(0, 5)}`)}</button></div>{where === 'here' && <p className="hint">{tr('What comes after that moves later.', 'O que vem depois disso vai para mais tarde.')}</p>}</div>}
    </div>
    <footer>{onBack && <button type="button" className="btn" onClick={onBack}>{tr('Choose another', 'Escolher outro')}</button>}<button type="submit" className="btn primary" disabled={busy}>{open ? tr('Add to the project', 'Adicionar ao projeto') : tr('Create the project', 'Criar o projeto')}</button></footer>
  </form>
}

function Ask({ q, value, lang, hint, onChange }: { q: Field; value: string; lang: VideoLang; hint: string; onChange: (v: string) => void }) {
  const { kit, heroes } = useLibrary(), none = q.opt ? [['', tr('None', 'Nenhum')] as const] : [], items = useMemo(() => kit.filter(a => isItem(a) && a.item).map(a => [a.id, nameOf(a)] as const).sort((a, b) => a[1].localeCompare(b[1])), [kit])
  if (q.type === 'text') return <label className="field wide"><span>{nameOf(q)}</span><input value={value} maxLength={300} placeholder={hint || (lang === 'pt' ? q.hintPt : q.hint)} onChange={e => onChange(e.target.value)} /></label>
  if (q.type === 'choice') return <Pick label={nameOf(q)} value={value} options={q.options!.map(o => [o[0], tr(o[1], o[2])] as const)} onChange={onChange} />
  if (q.type === 'hero') return <Pick label={nameOf(q)} value={value} options={heroes.map(h => [h.id, h.name] as const)} onChange={onChange} />
  if (q.type === 'item') return <Pick label={nameOf(q)} value={value} options={[...none, ...items]} onChange={onChange} />
  return <label className="field"><span>{nameOf(q)}</span><select value={value} onChange={e => onChange(e.target.value)}><option value="">{tr('None', 'Nenhuma')}</option><optgroup label={tr('Heroes', 'Heróis')}>{heroes.map(h => <option key={h.id} value={`hero:${h.id}`}>{h.name}</option>)}</optgroup><optgroup label={tr('Items', 'Itens')}>{items.map(i => <option key={i[0]} value={`item:${i[0]}`}>{i[1]}</option>)}</optgroup></select></label>
}

/** One picture of each part, drawn by the real compositor. The old pictures stay until the new ones are ready. */
function Story({ draft, id }: { draft: { project: Project; beats: Beat[] }; id: string }) {
  const { project: p, beats } = draft, [pics, setPics] = useState<string[]>([])
  useEffect(() => {
    let live = true
    const made: string[] = [], timer = setTimeout(async () => {
      for (const b of beats) {
        const blob = await renderStill(p, b.t, { width: Math.round(Math.min(1, p.width / p.height) * 320), type: 'image/webp', quality: 0.8 }).catch(e => { console.error('No preview', e); return null })
        if (!live) return
        made.push(blob ? URL.createObjectURL(blob) : ''); setPics(o => beats.map((_, i) => made[i] ?? o[i] ?? ''))
      }
    }, 350)
    return () => { live = false; clearTimeout(timer); setTimeout(() => made.forEach(u => u && URL.revokeObjectURL(u)), 8000) }
  }, [id]) // eslint-disable-line
  return <div className="story"><ol className={p.width < p.height * 0.9 ? 'tall' : ''} aria-label={tr('Preview', 'Prévia')}>{beats.map((b, i) => <li key={i} className={b.slot ? 'place' : ''}><span style={{ aspectRatio: `${p.width}/${p.height}` }}>{pics[i] && <img src={pics[i]} alt="" />}</span><small>{b.name}</small></li>)}</ol>
    <p className="hint">{tr(`About ${Math.round(projectDuration(p))} seconds. Gold marks the places for your footage.`, `Cerca de ${Math.round(projectDuration(p))} segundos. O dourado marca os lugares do seu vídeo.`)}</p></div>
}
