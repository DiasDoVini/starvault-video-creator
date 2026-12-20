import { useState } from 'react'
import { tr, useLang } from '../i18n'
import { fmtTime, projectDuration } from '../model/ops'
import { CHAPTERS, NETWORKS, THUMB, chapterProblems, checkPost, count, draftPost, postFor, setPost, thumbNotes, type PostField } from '../model/publish'
import type { Project } from '../model/types'
import { edit, endMerge, useEditor } from '../store/editor'
import { getAsset, useLibrary } from '../store/library'
import { Check, Dialog, Icon, Pick, Section, toast } from './bits'
import { usePhone } from './screen'
import './publish.css'

const copy = (text: string) => navigator.clipboard.writeText(text).then(() => toast(tr('Copied', 'Copiado'))).catch(() => toast(tr('Select the text and copy it', 'Selecione o texto e copie'), { bad: true }))
const useLib = () => { const assets = useLibrary(s => s.kit), heroes = useLibrary(s => s.heroes); return { assets, heroes, find: getAsset } }

function Words({ id, label, value, edited, limit, hint, bad = [], onChange }: { id: PostField; label: string; value: string; edited: boolean; limit?: number; hint?: string; bad?: string[]; onChange: (v?: string) => void }) {
  const n = count(value)
  return <div className="words">
    <div className="words-head"><label htmlFor={`post-${id}`}>{label}</label>{limit && <small className={n > limit ? 'bad' : ''}>{n}/{limit}</small>}<span className="spacer" />
      {edited && <button type="button" className="link" onClick={() => { onChange(undefined); endMerge() }}>{tr('Back to the draft', 'Voltar ao rascunho')}</button>}
      <button type="button" className="btn small" disabled={!value.trim()} aria-label={`${tr('Copy', 'Copiar')}: ${label}`} onClick={() => copy(value)}><Icon name="copy" size={14} />{tr('Copy', 'Copiar')}</button></div>
    <textarea id={`post-${id}`} rows={id === 'description' ? 5 : id === 'chapters' ? 3 : 1} value={value} onChange={e => onChange(id === 'title' ? e.target.value.replace(/\n/g, ' ') : e.target.value)} onBlur={endMerge} />
    {bad.map(b => <p className="hint bad" key={b}>{b}</p>)}
    {hint && <p className="hint">{hint}</p>}
  </div>
}

/** Drafts the words of a post from the project, and checks the video against each network. Everything happens on this device. */
export function Publish({ bytes, onClose }: { bytes?: number; onClose: () => void }) {
  const p = useEditor(s => s.project)!, lib = useLib(), ui = useLang(s => s.lang), d = draftPost(p, lib, ui), { notes, networks } = checkPost(p, lib, d, ui, bytes), end = projectDuration(p), [idea, setIdea] = useState(0)
  const set = (key: PostField) => (v?: string) => edit(q => setPost(q, key, v), `post-${key}`)
  const field = (id: PostField) => ({ id, value: d[id], edited: p.post?.[id] !== undefined, onChange: set(id) })
  const next = () => { const i = (Math.max(idea, d.titles.indexOf(d.title)) + 1) % d.titles.length; setIdea(i); set('title')(i ? d.titles[i] : undefined); endMerge() }
  const youtube = NETWORKS[0], open = networks.filter(n => n.ok), rest = networks.filter(n => !n.ok)
  return <Dialog title={tr('Publish', 'Publicar')} wide onClose={onClose}>
    <div className="post-top"><p className="hint">{tr('Drafted from your timeline and official names. Change anything: your words are saved with the project and nothing is sent anywhere.', 'Rascunho feito com a sua linha do tempo e os nomes oficiais. Mude o que quiser: o texto fica salvo com o projeto e nada é enviado.')}</p>
      <Pick label={tr('Language of the text', 'Idioma do texto')} value={d.lang} options={[['en', 'English'], ['pt', 'Português']]} onChange={v => { edit(q => setPost(q, 'lang', v)); endMerge() }} /></div>
    {notes.length > 0 && <div className="banner post-notes"><strong>{tr('Before you publish', 'Antes de publicar')}</strong><ul>{notes.map(n => <li key={n}>{n}</li>)}</ul></div>}
    <div className="post-cols">
      <div className="post-words">
        <Words {...field('title')} label={tr('Title', 'Título')} limit={youtube.title} />
        {d.titles.length > 1 && <button type="button" className="link another" onClick={next}>{tr('Try another title', 'Tentar outro título')}</button>}
        <Words {...field('description')} label={tr('Description', 'Descrição')} limit={youtube.text} />
        <Words {...field('chapters')} label={tr('Chapters', 'Capítulos')} bad={chapterProblems(d.chapters, end, ui)}
          hint={d.chapters.trim() ? tr('YouTube makes chapters from these lines when they are in the description.', 'O YouTube cria os capítulos a partir destas linhas quando elas estão na descrição.') : end < CHAPTERS.least * CHAPTERS.seconds ? tr('Chapters need at least 30 seconds of video.', 'Capítulos precisam de pelo menos 30 segundos de vídeo.') : tr('Not enough scenes or titles far apart to suggest chapters. Write one per line, such as 00:00 Intro.', 'Faltam cenas ou títulos distantes entre si para sugerir capítulos. Escreva um por linha, como 00:00 Início.')} />
        <Words {...field('tags')} label="Hashtags" />
      </div>
      <div className="post-nets"><h3>{tr('Where it fits', 'Onde ele cabe')}</h3><p className="hint">{p.width} × {p.height}, {fmtTime(end, p.fps).slice(0, 5)}</p>
        <ul>{[...open, ...rest].map(n => <li key={n.id} className={n.ok ? 'ok' : ''}>
          <div><b>{n.name}</b>{n.ok ? <small><Icon name="check" size={14} />{tr('Fits', 'Cabe')}</small> : <small>{tr('Check', 'Confira')}</small>}<button type="button" className="btn small" aria-label={tr(`Copy the text for ${n.name}`, `Copiar o texto para ${n.name}`)} onClick={() => copy(n.text)}><Icon name="copy" size={14} />{tr('Copy', 'Copiar')}</button></div>
          {n.notes.map(x => <p className="hint" key={x}>{x}</p>)}</li>)}</ul>
        <p className="hint">{tr('Copy takes description, chapters and hashtags for YouTube, and title and hashtags for the others. Limits change: the app you publish in has the last word.', 'Copiar leva descrição, capítulos e hashtags para o YouTube, e título e hashtags para os outros. Limites mudam: o app onde você publica tem a palavra final.')}</p></div>
    </div>
    <footer><button type="button" className="btn primary" onClick={() => copy([d.title, postFor(d, 'full')].join('\n\n'))}><Icon name="copy" size={17} />{tr('Copy everything', 'Copiar tudo')}</button></footer>
  </Dialog>
}

const Lines = ({ n = 2 }: { n?: number }) => <span className="ph-lines" aria-hidden="true">{Array.from({ length: n }, (_, i) => <i key={i} />)}</span>
const Fake = ({ hue }: { hue: number }) => <span className="ph-img" aria-hidden="true" style={{ ['--a' as string]: `hsl(${hue} 22% 46%)`, ['--b' as string]: `hsl(${hue + 40} 20% 26%)` }} />
/** A 16:9 picture at the sizes people meet it. The neighbours are plain shapes, so only the picture is judged. */
export function ThumbPreview({ p, url }: { p: Project; url: string }) {
  const phone = usePhone(), lib = useLib(), ui = useLang(s => s.lang), [light, setLight] = useState(false), title = draftPost(p, lib, ui).title, notes = thumbNotes(p, ui)
  const pic = <span className="ph-pic"><img src={url} alt="" /><b>12:34</b></span>
  return <div className="thumbs"><Section title={tr('How it looks small', 'Como fica pequena')} open={!phone}>
    <div className={`ph ${light ? 'light' : ''}`}>
      <figure><figcaption>{tr('Phone feed', 'Feed do celular')}</figcaption><div className="ph-feed"><Fake hue={200} /><div className="ph-who"><i /><Lines /></div>{pic}<div className="ph-who"><i /><span className="ph-title">{title}</span></div><Fake hue={20} /></div></figure>
      <div><figure><figcaption>{tr('Next to other videos', 'Ao lado de outros vídeos')}</figcaption><div className="ph-side" style={{ ['--w' as string]: `${THUMB.side}px` }}><div><Fake hue={140} /><Lines n={3} /></div><div>{pic}<span className="ph-title">{title}</span></div><div><Fake hue={330} /><Lines n={3} /></div></div></figure>
        <figure><figcaption>{tr('Smallest', 'Menor tamanho')}</figcaption><div className="ph-side" style={{ ['--w' as string]: `${THUMB.small}px` }}><div>{pic}<Lines n={2} /></div></div></figure></div>
    </div>
    <Check label={tr('On a light page', 'Em página clara')} value={light} onChange={setLight} />
    {notes.length ? notes.map(n => <p className="hint bad" key={n}>{n}</p>) : <p className="hint">{tr('The words can be read and the corner with the length is free of text.', 'Dá para ler o texto, e o canto com a duração está livre de palavras.')}</p>}
  </Section></div>
}
