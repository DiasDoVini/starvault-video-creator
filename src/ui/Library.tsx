import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { buildClip } from '../commands'
import { renderStill } from '../engine/export'
import { player } from '../engine/player'
import { itemFacts, nameOf, tr, useLang } from '../i18n'
import { clipEnd, defaultText, fmtTime, insertClip, newProject, inLine, parseSrt, patchClip, projectDuration, newClip, addTrack } from '../model/ops'
import { TEMPLATES, applyTemplate, samplesPt } from '../model/templates'
import { ITEM_KINDS, SHAPES, type Asset, type Clip } from '../model/types'
import { samples as sampleWords } from '../model/variants'
import { isLogo, sceneBrand, useBrand } from '../store/brand'
import { db } from '../store/db'
import { edit, endMerge, seek, select, useEditor, usePlayback } from '../store/editor'
import { deleteMedia, importMedia, loadLibrary, mediaType, refOf, searchAssets, usedMedia, useLibrary } from '../store/library'
import { SlotsBar } from './Slots'
import { MyScenes, isSceneName, openFile } from './MyScenes'
import { SceneTools } from './Videos'
import { startDrawing } from './Route'
import { openCaptions } from './Captions'
import { openBoard } from './Tactics'
import { Icon, IconButton, oops, toast } from './bits'
import { isPhone, usePhone } from './screen'

/* ---------- putting things on the timeline ---------- */
export interface Where { start?: number; track?: string; x?: number; y?: number }
function place(input: Record<string, unknown>, at: Where = {}) {
  const p = useEditor.getState().project
  if (!p) return
  let id = '', start = at.start ?? usePlayback.getState().t
  // clicked footage goes to the end of the main track, so clicking clips in order builds a sequence
  const isVideo = String(input.type ?? '') === 'video', main = p.tracks.find(t => t.kind === 'visual')
  if (isVideo && at.start === undefined && main && !main.locked) { start = main.clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0); at = { ...at, track: main.id } }
  endMerge()
  edit(d => { id = insertClip(d, buildClip(d, { ...input, start, track: undefined, ...(at.x !== undefined && { x: at.x, y: at.y }) }), at.track).id })
  endMerge()
  select([id])
  if (isVideo && at.start === undefined) seek(start)
}
export const addAsset = (a: Asset, at?: Where) => { try { place({ asset: refOf(a), type: a.type, name: nameOf(a) }, at); if (a.type === 'audio' && isPhone()) toast(tr(`${nameOf(a)} added to the timeline`, `${nameOf(a)} entrou na linha do tempo`)) } catch (e) { oops(e) } }
export const addText = (style: Partial<NonNullable<Clip['text']>> & { text: string }, extra: Record<string, unknown> = {}) => { const p = useEditor.getState().project; if (p) { const u = Math.min(p.width, p.height) / 1080; place({ type: 'text', name: style.text, ...extra, text: { ...style, size: (style.size ?? 120) * u, strokeWidth: (style.strokeWidth ?? 0) * u, bgPad: (style.bgPad ?? 24) * u, glowSize: (style.glowSize ?? 0) * u } }) } }
const samples = (id: string, brand = useBrand.getState()) => ({ ...(useLang.getState().lang === 'pt' && samplesPt(id)), ...sceneBrand(id, brand) })
/** Where the last scene ended, and where the playhead was left to show it. */
let after: { project: string; shown: number; end: number } | null = null
export function addTemplate(id: string, at?: number, params: Record<string, string> = {}) {
  const now = usePlayback.getState().t, open = useEditor.getState().project
  // scenes picked one after the other follow each other, unless the playhead was moved in between
  const start = at ?? (after && after.project === open?.id && after.shown === now ? after.end : now)
  const { kit, heroes } = useLibrary.getState(); let ids: string[] = []
  endMerge()
  edit(p => { ids = applyTemplate(p, { assets: kit, heroes }, id, p.kind === 'image' ? 0 : start, { ...samples(id), ...params }) })
  endMerge(); select(ids)
  const p = useEditor.getState().project
  if (!p || p.kind === 'image') return
  // a scene starts empty and animates in, so the playhead goes to a moment where it can be seen
  const clips = p.tracks.flatMap(t => t.clips).filter(c => ids.includes(c.id) && c.type !== 'audio'), end = Math.max(...clips.map(clipEnd)), from = Math.min(...clips.map(c => c.start)), shown = Math.round((from + (end - from) * 0.6) * p.fps) / p.fps
  player.pause(); seek(shown); after = { project: p.id, shown, end }
}
export async function importFiles(files: Iterable<File>, at?: Where) {
  for (const f of files) {
    if (isSceneName(f.name)) { await openFile(f); continue }
    if (/\.srt$/i.test(f.name)) { try { await importSrt(f) } catch (e) { oops(new Error(`${f.name}: ${(e as Error).message}`)) } continue }
    if (!mediaType(f)) { toast(tr(`${f.name}: use a video, image, sound or .srt file`, `${f.name}: use um vídeo, imagem, som ou arquivo .srt`), { bad: true }); continue }
    try { toast(tr(`Importing ${f.name}`, `Importando ${f.name}`)); const a = await importMedia(f, f.name); if (at) addAsset(a, at) } catch (e) { oops(new Error(`${f.name}: ${(e as Error).message}`)) }
  }
}
async function importSrt(f: File) {
  if (f.size > 2e6) throw new Error(tr('This caption file is too large', 'Este arquivo de legendas é grande demais'))
  const list = inLine(parseSrt(await f.text()))
  if (!list.length) { toast(tr('No captions found in that file', 'Nenhuma legenda encontrada no arquivo'), { bad: true }); return }
  edit(p => { const u = Math.min(p.width, p.height) / 1080, t = addTrack(p, 'visual', 'CC'); for (const l of list) insertClip(p, patchClip(newClip('text', p, { name: l.text.slice(0, 40) }), { start: l.start, duration: l.end - l.start, w: p.width * 0.86, y: p.height * (p.height > p.width ? 0.68 : 0.86), text: { text: l.text, font: 'Saira', size: 58 * u, weight: 800, upper: false, strokeWidth: 8 * u, lineHeight: 1.1 } }), t.id) })
  toast(tr(`${list.length} captions added`, `${list.length} legendas adicionadas`), useEditor.getState().project?.kind === 'video' ? { action: { label: tr('Edit', 'Editar'), run: () => openCaptions() } } : {})
}

/* ---------- template pictures, drawn by the real compositor ---------- */
const thumbs = new Map<string, Promise<string>>()
let chain: Promise<unknown> = Promise.resolve()
/** Draws a scene with its sample words, one at a time. Returns the address of the picture. */
export function drawScene(id: string, tall: boolean, brand?: Parameters<typeof samples>[1]): Promise<string> {
  return loadLibrary().then(() => (chain = chain.catch(() => {}).then(async () => {
    const tpl = TEMPLATES.find(x => x.id === id)!, { kit, heroes } = useLibrary.getState(), p = newProject({ width: tall ? 1080 : 1920, height: tall ? 1920 : 1080, background: '#1b1038', kind: tpl.for === 'image' ? 'image' : 'video' })
    applyTemplate(p, { assets: kit, heroes }, id, 0, samples(id, brand))
    return URL.createObjectURL(await renderStill(p, projectDuration(p) * 0.6, { width: tall ? 216 : 384, type: 'image/webp', quality: 0.85 }))
  })) as Promise<string>)
}
function templateThumb(id: string, tall: boolean) {
  const key = `${id}${tall}${useLang.getState().lang}${JSON.stringify(useBrand.getState())}`
  let t = thumbs.get(key)
  if (!t) {
    t = drawScene(id, tall)
    thumbs.set(key, t); t.catch(() => thumbs.delete(key))
  }
  return t
}
export function TemplateThumb({ id, tall = false }: { id: string; tall?: boolean }) {
  const [src, setSrc] = useState(''), ref = useRef<HTMLSpanElement>(null), brand = useBrand()
  useEffect(() => {
    let live = true
    const io = new IntersectionObserver(e => { if (e.some(x => x.isIntersecting)) { io.disconnect(); templateThumb(id, tall).then(u => live && setSrc(u)).catch(() => {}) } }, { rootMargin: '200px' })
    io.observe(ref.current!)
    return () => { live = false; io.disconnect() }
  }, [id, tall, brand])
  return <span ref={ref} className={`tpl-thumb ${tall ? 'tall' : ''}`}>{src && <img src={src} alt="" />}</span>
}

/* ---------- panel ---------- */
type Tab = 'scenes' | 'clips' | 'heroes' | 'images' | 'sounds' | 'text' | 'mine'
const TABS: [Tab, string, string, string][] = [['scenes', 'template', 'Scenes', 'Cenas'], ['clips', 'film', 'Clips', 'Clipes'], ['heroes', 'hero', 'Heroes', 'Heróis'], ['images', 'image', 'Images', 'Imagens'], ['text', 'text', 'Text', 'Texto'], ['sounds', 'sound', 'Sounds', 'Sons'], ['mine', 'folder', 'My files', 'Meus arquivos']]
const CATS: Partial<Record<Tab, [string, string, string][]>> = {
  clips: [['gameplay', 'Gameplay', 'Gameplay'], ['breakdown', 'Hero intros', 'Apresentações'], ['trailer', 'Trailers', 'Trailers'], ['stream', 'Tournament', 'Torneio']],
  heroes: [['render', 'Renders', 'Renders'], ['portrait', 'Portraits', 'Retratos'], ['skill', 'Skills', 'Habilidades'], ['gear', 'Gear', 'Equipamento'], ['model', 'Models', 'Modelos']],
  images: [['item', 'Items', 'Itens'], ['olditem', 'Old items', 'Itens antigos'], ['screenshot', 'Screenshots', 'Capturas'], ['keyart', 'Key art', 'Key art'], ['concept', 'Concept art', 'Conceitos'], ['logo', 'Logos', 'Logos'], ['stream', 'Tournament', 'Torneio'], ['npc', 'Map and NPCs', 'Mapa e NPCs']],
}
const TEXTS: { en: string; pt: string; style: Partial<NonNullable<Clip['text']>> }[] = [
  { en: 'Headline', pt: 'Título', style: { size: 190, weight: 700 } },
  { en: 'Brush caption', pt: 'Legenda de impacto', style: { size: 120, weight: 700, italic: true, bg: '#000000', bgShape: 'slant', bgPad: 26 } },
  { en: 'Gold tag', pt: 'Etiqueta dourada', style: { size: 100, weight: 700, italic: true, color: '#0b0718', bg: '#ffc53d', bgShape: 'slant' } },
  { en: 'Champion', pt: 'Campeão', style: { size: 200, weight: 700, italic: true, color: '#fff6c9', color2: '#ffc53d', stroke: '#3a1400', strokeWidth: 10 } },
  { en: 'Small label', pt: 'Rótulo pequeno', style: { font: 'Orbitron', size: 40, weight: 600, color: '#d9ccff', spacing: 2 } },
  { en: 'Plain sentence', pt: 'Frase simples', style: { font: 'Saira', size: 56, weight: 700, upper: false, strokeWidth: 7, lineHeight: 1.1 } },
]
sampleWords.push(...TEXTS.map(t => [t.en, t.pt] as [string, string]))

export function Library() {
  const [tab, setTab] = useState<Tab>('scenes'), [cat, setCat] = useState(''), [hero, setHero] = useState(''), [kind, setKind] = useState(''), [q, setQ] = useState(''), query = useDeferredValue(q.trim())
  const { kit, user, heroes, ready } = useLibrary(), project = useEditor(s => s.project), picker = useRef<HTMLInputElement>(null), still = project?.kind === 'image', tall = !!project && project.height > project.width * 1.1
  const phone = usePhone(), tabs = TABS.filter(t => !still || t[0] !== 'sounds')
  const items = tab === 'images' && (!cat || cat === 'item')
  const list = useMemo(() => {
    if (query) return searchAssets([...user, ...kit], { query }).filter(a => !still || a.type !== 'audio')
    if (tab === 'mine') return user
    if (tab === 'sounds') return kit.filter(a => a.type === 'audio')
    const cats = CATS[tab]
    if (!cats) return []
    return kit.filter(a => (tab === 'clips' ? a.type === 'video' : a.type === 'image') && (cat ? a.cat === cat : tab === 'heroes' && hero ? cats.some(c => c[0] === a.cat) : a.cat === cats[0][0] || (tab === 'clips' && !cat)) && (!hero || tab === 'images' || a.heroes.includes(hero)) && (!items || !kind || a.item?.kind === kind))
  }, [query, tab, cat, hero, kit, user, still, items, kind])
  const open = (t: Tab) => { setTab(t); setCat(''); setHero(''); setKind(''); setQ('') }
  const scenes = TEMPLATES.filter(t => still || t.for !== 'image')

  return <aside className="library">
    <div className="rail" role="tablist" aria-label={tr('Library', 'Biblioteca')}>{tabs.map(([id, icon, en, pt]) => <button type="button" role="tab" key={id} aria-selected={tab === id && !query} onClick={() => open(id)}><Icon name={icon} /><span>{tr(en, pt)}</span></button>)}</div>
    <div className="lib-main">
      <label className="search"><Icon name="search" size={16} /><input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={tr('Search the whole kit', 'Buscar em todo o kit')} aria-label={tr('Search the whole kit', 'Buscar em todo o kit')} /></label>
      {!query && (tab === 'heroes' || tab === 'clips') && <div className="hero-row">{heroes.map(h => <button type="button" key={h.id} aria-pressed={hero === h.id} title={h.name} aria-label={h.name} style={{ ['--accent' as string]: h.accent }} onClick={() => setHero(hero === h.id ? '' : h.id)}><img src={kit.find(a => a.id === `portrait-${h.id}`)?.thumb} alt="" loading="lazy" /></button>)}</div>}
      {!query && CATS[tab] && <div className="chips">{CATS[tab]!.map(([id, en, pt], i) => <button type="button" key={id} aria-pressed={cat ? cat === id : tab !== 'clips' && !hero && i === 0} onClick={() => setCat(cat === id ? '' : id)}>{tr(en, pt)}</button>)}</div>}
      {!query && items && <div className="chips kinds" role="group" aria-label={tr('Item type', 'Tipo de item')}>{ITEM_KINDS.map(([id, pt]) => <button type="button" key={id} className={id} aria-pressed={kind === id} onClick={() => setKind(kind === id ? '' : id)}>{tr(id, pt)}</button>)}</div>}
      <div className="lib-scroll">
        {!query && project && ['scenes', 'clips', 'mine'].includes(tab) && <SlotsBar p={project} />}
        {!query && tab === 'scenes' && <SceneTools still={still} />}
        {!query && tab === 'scenes' && <MyScenes tall={tall} />}
        {!query && tab === 'scenes' && <button type="button" className="board-card" onClick={() => openBoard()}><img src={kit.find(a => a.id === 'map-top')?.thumb} alt="" /><span><strong>{tr('Tactical board', 'Prancheta tática')}</strong><small>{tr('Explain a play on the map, step by step', 'Explique uma jogada no mapa, etapa por etapa')}</small></span></button>}
        {!query && tab === 'scenes' && <ul className={`scene-list ${tall ? 'tall' : ''}`}>{scenes.map(t => <li key={t.id}><button type="button" className="scene" onClick={() => addTemplate(t.id)}><TemplateThumb id={t.id} tall={tall} /><strong>{nameOf(t)}</strong></button></li>)}</ul>}
        {!query && tab === 'text' && <><div className="text-list">{TEXTS.map(t => <button type="button" key={t.en} onClick={() => addText({ ...t.style, text: tr(t.en, t.pt) })}><TextSample style={t.style} text={tr(t.en, t.pt)} /></button>)}</div>
          <h3>{tr('Shapes', 'Formas')}</h3><div className="shape-list">{SHAPES.map(k => <button type="button" key={k} aria-label={k} title={k} onClick={() => project && place({ type: 'shape', name: k, w: Math.min(project.width, project.height) * (k === 'slant' || k === 'line' ? 0.6 : 0.4), h: Math.min(project.width, project.height) * (k === 'line' ? 0.01 : k === 'slant' ? 0.14 : 0.4), shape: k === 'route' ? { kind: k, fill: '#ffc53d', stroke: '#0b0718', strokeWidth: Math.min(project.width, project.height) * 0.014 } : { kind: k, fill: '#7a2bff' } })}><i className={`shape-${k}`} /></button>)}</div>
          <button type="button" className="btn small draw-arrow" onClick={startDrawing}><Icon name="route" size={16} />{tr('Draw an arrow by hand', 'Desenhar uma seta à mão')}</button></>}
        {tab === 'mine' && !query && <div className="import"><button type="button" className="btn primary" onClick={() => picker.current?.click()}><Icon name="plus" size={17} />{tr('Import files', 'Importar arquivos')}</button><p className="hint">{phone ? tr('Videos, images, sounds and .srt captions from this device.', 'Vídeos, imagens, sons e legendas .srt deste aparelho.') : tr('Videos, images, sounds and .srt captions. You can also drop them anywhere in the editor.', 'Vídeos, imagens, sons e legendas .srt. Você também pode soltar os arquivos em qualquer lugar do editor.')}</p>
          <input ref={picker} type="file" multiple hidden accept="video/*,image/*,audio/*,.mkv,.srt" onChange={e => { void importFiles([...(e.target.files ?? [])]); e.target.value = '' }} /></div>}
        {(query || !['scenes', 'text'].includes(tab)) && (list.length ? <ul className={`assets ${tab === 'sounds' && !query ? 'rows' : ''}`}>{list.slice(0, 240).map(a => <AssetCard key={refOf(a)} a={a} />)}</ul>
          : ready && (query || tab !== 'mine') && <p className="empty">{query ? tr(`Nothing matches “${query}”.`, `Nada encontrado para “${query}”.`) : tr('Nothing in this category for this hero.', 'Nada nesta categoria para este herói.')}</p>)}
      </div>
    </div>
  </aside>
}

const TextSample = ({ style: s, text }: { style: Partial<NonNullable<Clip['text']>>; text: string }) => { const d = { ...defaultText(), ...s }; return <span className={d.bgShape !== 'none' ? 'on-slant' : ''} style={{ fontFamily: `"${d.font} Variable"`, fontWeight: d.weight, fontStyle: d.italic ? 'italic' : undefined, textTransform: d.upper ? 'uppercase' : undefined, fontSize: Math.max(13, Math.min(38, d.size / 5)), color: d.color2 || d.color, background: d.bgShape !== 'none' ? d.bg : undefined }}>{text}</span> }

let playing: HTMLAudioElement | null = null
function AssetCard({ a }: { a: Asset }) {
  const [at, setAt] = useState<number | null>(null), mine = a.cat === 'user', name = nameOf(a), clear = a.alpha && !mine
  const listen = () => { playing?.pause(); playing = new Audio(a.src); playing.volume = 0.7; playing.play().catch(oops) }
  const remove = async () => {
    const p = useEditor.getState().project
    if (p && usedMedia(p).includes(a.id)) { toast(tr('This file is used in the project. Remove its clips first.', 'Este arquivo está em uso no projeto. Remova os clipes primeiro.'), { bad: true }); return }
    if (isLogo(a.id)) { toast(tr('This is the logo of your channel brand. Change the brand first.', 'Este é o logo da marca do canal. Mude a marca primeiro.'), { bad: true }); return }
    try {
      const other = (await db.projects()).find(r => r.project.id !== p?.id && usedMedia(r.project).includes(a.id))
      if (other) { toast(tr(`This file is used in “${other.project.name}”. Remove its clips there first.`, `Este arquivo está em uso em “${other.project.name}”. Remova os clipes de lá primeiro.`), { bad: true }); return }
      await deleteMedia(a.id)
    } catch (e) { oops(e) }
  }
  return <li className={`asset ${a.type}`}>
    <button type="button" draggable={!isPhone()} onDragStart={e => { e.dataTransfer.setData('text/x-starvault', refOf(a)); e.dataTransfer.effectAllowed = 'copy' }} onClick={() => addAsset(a)} title={a.item ? `${name}\n${itemFacts(a.item)}\n${tr(a.item.text, a.item.textPt)}` : name}
      onPointerMove={e => { if (a.strip) { const r = e.currentTarget.getBoundingClientRect(); setAt(Math.min(9, Math.floor(((e.clientX - r.left) / r.width) * 10))) } }} onPointerLeave={() => setAt(null)}>
      <span className={`pic ${clear ? 'clear' : ''}`}>{a.type === 'audio' ? <Peaks peaks={a.peaks ?? []} /> : a.thumb && <img src={a.thumb} alt="" loading="lazy" />}
        {at !== null && a.strip && <i className="scrubber" style={{ backgroundImage: `url("${a.strip}")`, backgroundPositionX: `${(at / 9) * 100}%` }} />}
        {a.duration && <b>{a.duration < 10 ? `${a.duration.toFixed(1)} s` : fmtTime(a.duration).slice(0, 5)}</b>}</span>
      <span className="name">{name}</span></button>
    {a.type === 'audio' && <IconButton icon="play" label={tr(`Listen to ${name}`, `Ouvir ${name}`)} onClick={listen} />}
    {mine && <IconButton icon="trash" className="del" label={tr(`Delete ${name}`, `Excluir ${name}`)} onClick={remove} />}
  </li>
}
export const Peaks = ({ peaks, from = 0, to = 1 }: { peaks: number[]; from?: number; to?: number }) => {
  const a = Math.floor(from * peaks.length), b = Math.max(a + 2, Math.ceil(to * peaks.length)), p = peaks.slice(a, b), n = p.length || 1
  return <svg className="peaks" viewBox={`0 0 ${n} 2`} preserveAspectRatio="none" aria-hidden="true"><path d={p.map((v, i) => `M${i + 0.5} ${1 - Math.max(0.04, v)}V${1 + Math.max(0.04, v)}`).join('')} /></svg>
}
