// The gallery: scenes that come with the site, the page of a scene opened by link, and the way to send one in.
import { useEffect, useMemo, useState } from 'react'
import { nameOf, tr } from '../i18n'
import { SCENE_TAGS } from '../model/myscenes'
import { shapeOf } from '../model/scene-file'
import { closeProject, useEditor } from '../store/editor'
import { galleryCover, galleryList, openFromGallery, openSceneCode, type GalleryEntry, type OpenedScene } from '../store/scenes'
import { Header } from './Home'
import { UseScene, kindName, openScene, trouble } from './MyScenes'
import { Icon, oops } from './bits'

const SHAPES = [['wide', 'Landscape', 'Horizontal'], ['tall', 'Vertical', 'Vertical'], ['square', 'Square', 'Quadrado']] as const
const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
/** The list, with its search. In the editor it lives in a window, and what is picked goes to the open project. */
export function Gallery({ first }: { first?: string }) {
  const [list, setList] = useState<GalleryEntry[] | null>(null), [bad, setBad] = useState(''), [q, setQ] = useState(''), [tag, setTag] = useState(''), [shape, setShape] = useState(''), [kind, setKind] = useState(''), [busy, setBusy] = useState('')
  const load = () => { setBad(''); galleryList().then(setList).catch(e => { console.warn('The gallery did not load', e); setBad(navigator.onLine ? tr('The gallery did not load. Try again in a moment.', 'A galeria não carregou. Tente de novo em instantes.') : tr('There is no internet, and the gallery was not saved on this device yet.', 'Sem internet, e a galeria ainda não foi salva neste aparelho.')) }) }
  const open = async (id: string) => { setBusy(id); try { openScene({ at: 'use', o: await openFromGallery(id), from: 'gallery' }) } catch (e) { oops(new Error(/^HTTP|fetch/i.test((e as Error).message) ? tr('This scene could not be loaded. Try again in a moment.', 'Não foi possível carregar esta cena. Tente de novo em instantes.') : trouble(e), { cause: e })) } setBusy('') }
  useEffect(load, [])
  useEffect(() => { if (first && /^[a-z\d][a-z\d-]{0,59}$/.test(first)) void open(first) }, [first]) // eslint-disable-line
  const tags = useMemo(() => SCENE_TAGS.filter(t => list?.some(s => s.tag === t[0])), [list]), words = fold(q).split(/\s+/).filter(Boolean)
  const shown = list?.filter(s => (!tag || s.tag === tag) && (!shape || shapeOf(s) === shape) && (!kind || s.kind === kind) && words.every(w => fold([s.name, s.namePt, s.about, s.aboutPt, s.author, ...SCENE_TAGS.filter(t => t[0] === s.tag).flat()].join(' ')).includes(w)))
  const chip = (id: string, now: string, put: (v: string) => void, label: string) => <button type="button" key={id} aria-pressed={now === id} onClick={() => put(now === id ? '' : id)}>{label}</button>
  return <div className="gallery">
    <div className="gallery-find"><label className="search"><Icon name="search" size={16} /><input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={tr('Search the gallery', 'Buscar na galeria')} aria-label={tr('Search the gallery', 'Buscar na galeria')} /></label>
      <div className="chips" role="group" aria-label={tr('What it is for', 'Para que serve')}>{tags.map(t => chip(t[0], tag, setTag, tr(t[1], t[2])))}</div>
      <div className="chips" role="group" aria-label={tr('Format', 'Formato')}>{chip('video', kind, setKind, tr('Video', 'Vídeo'))}{chip('image', kind, setKind, tr('Image', 'Imagem'))}{SHAPES.map(s => chip(s[0], shape, setShape, tr(s[1], s[2])))}</div></div>
    {bad ? <p className="empty">{bad} <button type="button" className="link" onClick={load}>{tr('Try again', 'Tentar de novo')}</button></p> : !shown ? <span className="spinner" /> : !shown.length ? <p className="empty">{tr('No scene matches this. Try fewer filters.', 'Nenhuma cena combina com isso. Tente menos filtros.')}</p>
      : <ul className="gallery-grid">{shown.map(s => <li key={s.id}><button type="button" className="scene" aria-busy={busy === s.id} disabled={!!busy} onClick={() => void open(s.id)}><span className="gallery-shot"><img src={galleryCover(s.id)} alt="" loading="lazy" />{!!s.seconds && <b>{s.seconds.toFixed(s.seconds < 10 ? 1 : 0)} s</b>}</span><strong>{nameOf(s)}</strong><small>{tr(s.about, s.aboutPt ?? s.about)}</small><small className="by">{tr('By', 'Por')} {s.author}</small>{!!s.asks.length && <small>{tr('You fill in: ', 'Você preenche: ')}{s.asks.map(k => kindName(k).toLowerCase()).join(', ')}</small>}</button></li>)}</ul>}
  </div>
}
export function GalleryPage({ id }: { id?: string }) {
  const open = useEditor(s => !!s.project)
  useEffect(() => { document.title = `${tr('Scene gallery', 'Galeria de cenas')} · Starvault Video Creator`; scrollTo(0, 0); void closeProject() }, [])
  return <div className="home"><Header here="gallery" /><main><section className="block"><div className="block-head"><h1>{tr('Scene gallery', 'Galeria de cenas')}</h1><button type="button" className="btn" onClick={() => openScene({ at: 'send' })}><Icon name="upload" size={17} />{tr('Send a scene', 'Enviar uma cena')}</button></div>
    <p className="gallery-intro">{tr('Scenes to fill in and use in your videos and images. All of them can be changed after.', 'Cenas para preencher e usar nos seus vídeos e imagens. Todas podem ser mudadas depois.')}</p>{!open && <Gallery first={id} />}</section></main></div>
}
/** What a link opens. The scene came inside the address and is only drawn until the person decides. */
export function ScenePage({ code }: { code: string }) {
  const [o, setO] = useState<OpenedScene | null>(null), [bad, setBad] = useState('')
  useEffect(() => { let live = true; setO(null); setBad(''); scrollTo(0, 0); void closeProject().then(() => openSceneCode(code)).then(x => live && setO(x)).catch(e => { console.warn('The link was not opened', e); if (live) setBad(trouble(e)) }); return () => { live = false } }, [code])
  useEffect(() => { document.title = `${o ? nameOf(o.scene) : tr('A scene', 'Uma cena')} · Starvault Video Creator` }, [o])
  return <div className="home"><Header here="gallery" /><main><section className="block scene-page">{bad ? <><h1>{tr('This link did not open', 'Este link não abriu')}</h1><p>{bad}</p><p className="hint">{tr('Some apps cut long links. Ask for the file of the scene.', 'Alguns apps cortam links longos. Peça o arquivo da cena.')}</p><a className="btn" href="#/gallery">{tr('See the gallery', 'Ver a galeria')}</a></> : o ? <><h1>{nameOf(o.scene)}</h1><UseScene o={o} from="link" onDone={() => {}} /></> : <span className="spinner" />}</section></main></div>
}
