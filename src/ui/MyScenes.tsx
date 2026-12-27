// Scenes people make: saving one, filling one in, sharing it. The windows are opened from anywhere through openScene().
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { create } from 'zustand'
import { player } from '../engine/player'
import { nameOf, tr, useLang } from '../i18n'
import { SCENE_TAGS, contents, finishScene, isAsked, reviewFields, type Captured, type FieldKind, type FoundField, type Values } from '../model/myscenes'
import { fmtTime } from '../model/ops'
import { LIMITS, SceneError } from '../model/scene-file'
import { FORMATS, isItem, type Asset } from '../model/types'
import { useBrand } from '../store/brand'
import { library } from '../store/copies'
import { useEditor, usePlayback } from '../store/editor'
import { deleteMedia, getAsset, importMedia, loadLibrary, mediaType, refOf, useLibrary } from '../store/library'
import { captureNow, drawScene, isSceneName, keepScene, loadScenes, openLayers, openSceneFile, removeScene, saveForGallery, saveScene, saveSceneFile, sceneLink, sizesFor, useAsProject, useInProject, useScenes, type MyScene, type OpenedScene, type SceneField } from '../store/scenes'
import { Gallery } from './Gallery'
import { Color, Dialog, Icon, Pick, oops, toast } from './bits'
import './myscenes.css'

export type From = 'mine' | 'file' | 'link' | 'gallery'
type Shown = { at: 'save'; ids: string[] | null } | { at: 'change'; s: MyScene } | { at: 'use'; o: OpenedScene; from: From; mine?: MyScene } | { at: 'share'; s: MyScene } | { at: 'delete'; s: MyScene } | { at: 'gallery' } | { at: 'send' }
const useShown = create<{ now: Shown | null }>(() => ({ now: null }))
export const openScene = (now: Shown) => { player.pause(); useShown.setState({ now }) }
const shut = () => useShown.setState({ now: null })

const SAYS: Record<SceneError['code'], [string, string]> = {
  'not-a-scene': ['This is not a Starvault scene.', 'Isto não é uma cena do Starvault.'], damaged: ['This scene is incomplete or damaged. Ask for it again.', 'Esta cena está incompleta ou danificada. Peça de novo a quem enviou.'],
  'too-big': ['This scene is larger than what the editor accepts.', 'Esta cena é maior do que o editor aceita.'], 'too-long': ['This scene is longer than 3 minutes.', 'Esta cena tem mais de 3 minutos.'],
  picture: ['A picture in this scene cannot be used.', 'Uma imagem desta cena não pode ser usada.'], empty: ['There is nothing in this scene.', 'Não há nada nesta cena.'], newer: ['This scene was made with a newer version. Reload the page and try again.', 'Esta cena foi feita em uma versão mais nova. Recarregue a página e tente de novo.'],
}
export const trouble = (e: unknown) => (e instanceof SceneError ? tr(...SAYS[e.code]) : e instanceof Error && (e.message === 'file' || e.message === 'picture') ? tr('The pictures of this scene are too large. Use smaller ones.', 'As imagens desta cena são grandes demais. Use imagens menores.') : e instanceof Error ? e.message : String(e))
const badly = (e: unknown) => oops(new Error(trouble(e), { cause: e }))
export async function openFile(f?: File) { if (f) try { openScene({ at: 'use', o: await openSceneFile(f), from: 'file' }) } catch (e) { badly(e) } }
export { isSceneName }

const KINDS: Record<FieldKind, [icon: string, en: string, pt: string]> = { hero: ['hero', 'Hero', 'Herói'], skill: ['badge', 'Skill', 'Habilidade'], item: ['template', 'Item', 'Item'], text: ['text', 'Text', 'Texto'], image: ['image', 'Picture', 'Imagem'], place: ['film', 'Footage', 'Vídeo'], color: ['sliders', 'Color', 'Cor'] }
export const kindName = (k: FieldKind) => tr(KINDS[k][1], KINDS[k][2])
const kb = (n: number) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1000))} KB` : `${(n / 1e6).toFixed(1)} MB`)

/* ---------- my scenes, in a list ---------- */
/** `tall` is the shape of the open project. On the home page there is none. */
export function MyScenes({ tall, home }: { tall?: boolean; home?: boolean }) {
  const { list } = useScenes(), file = useRef<HTMLInputElement>(null), gallery = <><Icon name="grid" size={17} />{tr('Scene gallery', 'Galeria de cenas')}</>
  useEffect(() => { void loadScenes() }, [])
  return <div className={home ? 'my-home' : 'my-lib'}>
    <div className="my-tools">{home ? <a className="btn" href="#/gallery">{gallery}</a> : <button type="button" className="btn" onClick={() => openScene({ at: 'gallery' })}>{gallery}</button>}
      <button type="button" className="btn" onClick={() => file.current?.click()}><Icon name="upload" size={17} />{tr('Open a scene file', 'Abrir arquivo de cena')}</button><input ref={file} type="file" hidden data-scene-file accept=".starscene,.gz,application/octet-stream,application/gzip" onChange={e => { void openFile(e.target.files?.[0]); e.target.value = '' }} /></div>
    {!!list.length && <><h3>{tr('My scenes', 'Minhas cenas')}</h3><ul className={home ? 'scene-grid' : `scene-list ${tall ? 'tall' : ''}`}>{list.map(s => <li key={s.id}><button type="button" className="scene mine" onClick={() => openScene({ at: 'use', o: s, from: 'mine', mine: s })}><span className={`tpl-thumb ${tall ? 'tall' : ''}`}>{s.cover && <img src={s.cover} alt="" />}</span><strong>{nameOf(s.scene)}</strong>{home && s.scene.about && <small>{tr(s.scene.about, s.scene.aboutPt ?? s.scene.about)}</small>}</button></li>)}</ul></>}
    {home && !list.length && <p className="hint">{tr('You can also keep your own: in the editor, pick some clips and choose “Save as my scene”.', 'Você também pode guardar as suas: no editor, selecione alguns clipes e escolha “Salvar como minha cena”.')}</p>}
  </div>
}

/* ---------- the windows ---------- */
export function SceneHost() {
  const now = useShown(s => s.now), project = useEditor(s => s.project?.id)
  useEffect(() => { addEventListener('hashchange', shut); return () => removeEventListener('hashchange', shut) }, [])
  useEffect(() => { if (useShown.getState().now?.at === 'save') shut() }, [project])
  if (!now) return null
  if (now.at === 'save') return <SaveDialog ids={now.ids} />
  if (now.at === 'change') return <SaveDialog key={now.s.id} was={now.s} />
  if (now.at === 'use') return <Dialog wide title={nameOf(now.o.scene)} onClose={shut}><UseScene o={now.o} from={now.from} mine={now.mine} onDone={shut} /></Dialog>
  if (now.at === 'share') return <ShareDialog s={now.s} />
  if (now.at === 'gallery') return <Dialog wide title={tr('Scene gallery', 'Galeria de cenas')} onClose={shut}><Gallery /></Dialog>
  if (now.at === 'send') return <SendDialog />
  return <Dialog title={tr('Delete this scene?', 'Excluir esta cena?')} onClose={shut}><p>{tr(`“${now.s.scene.name}” will be erased from this browser. Projects that used it stay as they are.`, `“${now.s.scene.name}” será apagada deste navegador. Projetos que a usaram continuam iguais.`)}</p>
    <footer><button type="button" className="btn" onClick={shut}>{tr('Keep it', 'Manter')}</button><button type="button" className="btn danger" onClick={() => { shut(); removeScene(now.s.id).then(() => toast(tr('Scene deleted', 'Cena excluída'))).catch(badly) }}>{tr('Delete scene', 'Excluir cena')}</button></footer></Dialog>
}

/** A picture that is drawn again a moment after something changed. The old one stays until the new one is ready. */
function Drawn({ make, id, width, height }: { make: () => Promise<Blob>; id: string; width: number; height: number }) {
  const [src, setSrc] = useState(''), [bad, setBad] = useState('')
  useEffect(() => {
    let live = true
    const t = setTimeout(() => make().then(b => { if (live) { setBad(''); setSrc(URL.createObjectURL(b)) } }).catch(e => { if (live) { console.warn('No picture of the scene', e); setBad(trouble(e)) } }), 300)
    return () => { live = false; clearTimeout(t) }
  }, [id]) // eslint-disable-line
  useEffect(() => () => { if (src) setTimeout(() => URL.revokeObjectURL(src), 3000) }, [src])
  return <><span className="scene-shot" style={{ aspectRatio: `${width}/${height}`, ['--r' as string]: width / height }}>{src ? <img src={src} alt={tr('Preview', 'Prévia')} /> : !bad && <span className="spinner" />}</span>{bad && <p className="hint bad">{bad}</p>}</>
}

/* ---------- saving ---------- */
const AUTHOR = 'starvault-scene-author'
const lastAuthor = () => { try { return localStorage.getItem(AUTHOR) } catch { return null } }
type Info = Parameters<typeof finishScene>[1]
function SaveDialog({ ids = null, was }: { ids?: string[] | null; was?: MyScene }) {
  const p = useEditor(s => s.project), list = useScenes(s => s.list), ready = useLibrary(s => s.ready), infoOf = (s: MyScene): Info => ({ name: s.scene.name, author: s.scene.author, about: s.scene.about, tag: s.scene.tag })
  const [some, setSome] = useState(!!ids?.length), [c, setC] = useState<(Captured & { problem: string }) | null>(null), [found, setFound] = useState<FoundField[]>([]), [busy, setBusy] = useState(false), [over, setOver] = useState('')
  const [info, setInfo] = useState<Info>(() => { const b = useBrand.getState(); return was ? infoOf(was) : { name: '', author: lastAuthor() ?? (b.name || b.handle), about: '', tag: 'other' } })
  useEffect(() => {
    let live = true
    void loadScenes()
    if (was) void loadLibrary().then(() => { if (live) { setC({ project: was.scene.project, found: [], left: { videos: 0, sounds: 0 }, pictures: [], problem: '' }); setFound(reviewFields(was.scene, library())) } })
    else captureNow(some ? ids : null).then(x => { if (live) { setC(x); setFound(x.found) } }).catch(badly)
    return () => { live = false }
  }, [some, ready]) // eslint-disable-line
  // a project opened from a scene most likely goes back to it
  useEffect(() => { const s = !was && !ids?.length && p && list.find(x => x.scene.name === p.name); if (s && !over && !info.name) { setOver(s.id); setInfo(infoOf(s)) } }, [list.length]) // eslint-disable-line
  const put = (i: number, x: Partial<FoundField>) => setFound(l => l.map((f, k) => (k === i ? { ...f, ...x } : f))), problem = c?.problem, shot = c && !problem ? c.project : null, left = c?.left
  const save = async () => {
    if (!c || busy || problem) return
    setBusy(true)
    const all = { name: info.name.trim(), author: info.author.trim(), about: info.about.trim(), tag: info.tag }
    try {
      try { localStorage.setItem(AUTHOR, all.author) } catch { /* private mode */ }
      const s = was ? await saveScene({ scene: { ...finishScene({ project: c.project, found }, { ...all, id: was.id }), ...(all.name === was.scene.name && { namePt: was.scene.namePt }), ...(all.about === was.scene.about && { aboutPt: was.scene.aboutPt }) }, pictures: was.pictures }, was.id) : await keepScene({ project: c.project, found }, { ...all, id: over || undefined })
      shut(); toast(tr(`“${s.scene.name}” is in Scenes and on the home page`, `“${s.scene.name}” está em Cenas e na página inicial`), { action: { label: tr('Share', 'Compartilhar'), run: () => openScene({ at: 'share', s }) } })
    } catch (e) { badly(e); setBusy(false) }
  }
  return <Dialog wide title={was ? tr('Change this scene', 'Mudar esta cena') : tr('Save as my scene', 'Salvar como minha cena')} onClose={shut}><form className="scene-form-2" onSubmit={e => { e.preventDefault(); void save() }}>
    <div className="scene-side">{shot ? <Drawn id={`${some}`} width={shot.width} height={shot.height} make={() => drawScene(finishScene({ project: shot, found: [] }, { name: '', author: '', about: '', tag: 'other' }), was?.pictures ?? [])} /> : !problem && <span className="spinner" />}
      {!was && !!ids?.length && <div className="seg"><button type="button" aria-pressed={some} onClick={() => setSome(true)}>{tr(`Selected (${ids.length})`, `Selecionados (${ids.length})`)}</button><button type="button" aria-pressed={!some} onClick={() => setSome(false)}>{tr('Everything', 'Tudo')}</button></div>}
      {problem && <p className="hint bad">{problem === 'empty' ? tr('There is nothing to save yet.', 'Ainda não há nada para salvar.') : problem === 'long' ? tr('A scene can have at most 3 minutes. Select fewer clips first.', 'Uma cena pode ter no máximo 3 minutos. Selecione menos clipes antes.') : problem === 'many' ? tr('A scene can have at most 150 clips. Select fewer clips first.', 'Uma cena pode ter no máximo 150 clipes. Selecione menos clipes antes.') : tr(`A scene can have at most ${LIMITS.pictures} pictures of yours.`, `Uma cena pode ter no máximo ${LIMITS.pictures} imagens suas.`)}</p>}
      {!!left?.videos && <p className="hint">{tr('Your own videos do not go along. Each one becomes a place for footage, with the same time and size.', 'Seus próprios vídeos não vão junto. Cada um vira um lugar para vídeo, com o mesmo tempo e tamanho.')}</p>}
      {!!left?.sounds && <p className="hint">{tr('Your own sounds stay out. Sounds of the kit go along.', 'Seus próprios sons ficam de fora. Os sons do kit vão junto.')}</p>}</div>
    <div className="scene-fields">
      <label className="field"><span>{tr('Name', 'Nome')}</span><input required autoFocus={!was} maxLength={80} value={info.name} placeholder={tr('Episode opening', 'Abertura do episódio')} onChange={e => setInfo(v => ({ ...v, name: e.target.value }))} /></label>
      <div className="pair"><label className="field"><span>{tr('Who made it', 'Quem fez')}</span><input maxLength={60} value={info.author} placeholder={tr('Your name or channel', 'Seu nome ou canal')} onChange={e => setInfo(v => ({ ...v, author: e.target.value }))} /></label>
        <Pick label={tr('What it is for', 'Para que serve')} value={info.tag} options={SCENE_TAGS.map(t => [t[0], tr(t[1], t[2])] as const)} onChange={tag => setInfo(v => ({ ...v, tag }))} /></div>
      <label className="field"><span>{tr('What it shows, in one sentence', 'O que ela mostra, em uma frase')}</span><input maxLength={200} value={info.about} onChange={e => setInfo(v => ({ ...v, about: e.target.value }))} /></label>
      {!was && !!list.length && <Pick label={tr('Save in', 'Salvar em')} value={over} options={[['', tr('A new scene', 'Uma nova cena')] as const, ...list.map(s => [s.id, tr(`In place of “${s.scene.name}”`, `No lugar de “${s.scene.name}”`)] as const)]} onChange={setOver} />}
      {!!found.length && <fieldset className="scene-asks"><legend>{tr('What can be filled in', 'O que pode ser preenchido')}</legend><p className="hint">{tr('Turn on what should be asked each time, and name it.', 'Ligue o que deve ser perguntado a cada uso e dê um nome.')}</p>
        <ul>{found.map((f, i) => <li key={f.key} className={isAsked(f, found) ? '' : 'off'}><input type="checkbox" checked={isAsked(f, found)} disabled={f.must || (f.on && !isAsked(f, found))} aria-label={tr(`Ask for ${f.name}`, `Perguntar ${nameOf(f)}`)} onChange={e => put(i, { on: e.target.checked })} /><Icon name={KINDS[f.kind][0]} size={17} /><input value={nameOf(f)} maxLength={60} aria-label={tr('Name of this field', 'Nome deste campo')} onChange={e => put(i, { name: e.target.value, namePt: undefined })} /><Now f={f} /></li>)}</ul></fieldset>}
    </div>
    <footer><button type="button" className="btn" onClick={shut}>{tr('Cancel', 'Cancelar')}</button><button type="submit" className="btn primary" disabled={busy || !c || !!problem || !info.name.trim()}>{busy ? tr('Saving', 'Salvando') : tr('Save scene', 'Salvar cena')}</button></footer>
  </form></Dialog>
}
/** What a field holds now, small. */
function Now({ f }: { f: SceneField }) {
  const { heroes } = useLibrary(), a = f.kind === 'image' ? getAsset(f.def) : f.kind === 'item' ? getAsset(`kit:${f.def}`) : undefined
  if (f.kind === 'color') return <i className="swatch" style={{ background: f.def }} title={f.def} />
  if (a?.thumb) return <img src={a.thumb} alt="" title={nameOf(a)} />
  return <small>{f.kind === 'hero' ? heroes.find(h => h.id === f.def)?.name ?? f.def : f.kind === 'place' ? kindName('place') : f.kind === 'skill' ? `#${f.def}` : f.kind === 'image' ? kindName('image') : f.def}</small>
}

/* ---------- filling in and using ---------- */
/** The same form for a scene of this browser, a file, a link and the gallery. With a project open it goes there, otherwise it starts one. */
export function UseScene({ o, from, mine, onDone }: { o: OpenedScene; from: From; mine?: MyScene; onDone: () => void }) {
  const s = o.scene, open = useEditor(x => x.project), ready = useLibrary(x => x.ready), brand = useBrand(), pt = useLang(x => x.lang === 'pt'), [values, setValues] = useState<Values>({}), [busy, setBusy] = useState(false), [kept, setKept] = useState(false), tried = useRef<string[]>([])
  const sizes = sizesFor(s), own = FORMATS.find(f => f.w === s.project.width && f.h === s.project.height && f.kind === s.project.kind), [size, setSize] = useState<string>(own?.id ?? 'own'), f = FORMATS.find(x => x.id === size)
  const to = open ? { kind: open.kind, width: open.width, height: open.height } : f ? { kind: f.kind, width: f.w, height: f.h } : { kind: s.project.kind, width: s.project.width, height: s.project.height }
  const inside = useMemo(() => contents(s), [s]), now = (q: SceneField) => (Object.hasOwn(values, q.key) ? values[q.key] : (pt && q.defPt) || q.def), places = s.fields.filter(q => q.kind === 'place')
  useEffect(() => { void loadLibrary(); return () => { for (const id of tried.current) void deleteMedia(id).catch(() => {}) } }, []) // pictures tried here and not used do not stay in the browser
  const put = (q: SceneField, v: string) => setValues(x => ({ ...x, [q.key]: v, ...(q.kind === 'hero' ? Object.fromEntries(s.fields.filter(k => k.hero === q.key).map(k => [k.key, '1'])) : {}) }))
  const used = () => { tried.current = tried.current.filter(id => !Object.values(values).includes(`user:${id}`)) }
  const go = async () => {
    setBusy(true)
    try {
      if (open) {
        const { t } = usePlayback.getState()
        await useInProject(o, values, t); used()
        if (open.kind === 'video') player.jump(t + inside.seconds * 0.6)
        useEditor.setState({ pane: 'stage' })
        if (places.length) toast(tr('Added. The places for your footage are marked on the timeline.', 'Adicionada. Os lugares para o seu vídeo estão marcados na linha do tempo.'))
      } else { const p = await useAsProject(o, values, to, nameOf(s)); used(); location.hash = `#/edit/${p.id}` }
      onDone()
    } catch (e) { badly(e); setBusy(false) }
  }
  const keep = async () => { setBusy(true); try { await saveScene(o); setKept(true); toast(tr('Saved in My scenes', 'Salva em Minhas cenas')) } catch (e) { badly(e) } setBusy(false) }
  const layers = async () => { setBusy(true); try { const p = await openLayers(o); onDone(); location.hash = `#/edit/${p.id}` } catch (e) { badly(e); setBusy(false) } }
  const many = (n: number, one: [string, string], more: [string, string]) => (n ? [n === 1 ? tr(...one) : `${n} ${tr(...more)}`] : [])
  const facts = [inside.seconds ? fmtTime(inside.seconds).slice(0, 5) : tr('Image', 'Imagem'), `${s.project.width} × ${s.project.height}`, ...many(inside.layers, ['1 layer', '1 camada'], ['layers', 'camadas']), ...many(inside.places, ['1 place for footage', '1 lugar para vídeo'], ['places for footage', 'lugares para vídeo']), ...many(o.pictures.length, ['1 picture of its own', '1 imagem própria'], ['pictures of its own', 'imagens próprias']), ...(inside.sounds ? [tr('with sound', 'com som')] : [])]
  return <form className="scene-form-2" onSubmit={e => { e.preventDefault(); if (!busy) void go() }}>
    <div className="scene-side">{ready ? <Drawn id={JSON.stringify([values, to, pt, brand])} width={to.width} height={to.height} make={() => drawScene(s, o.pictures, to, values)} /> : <span className="spinner" />}
      {s.about && <p>{tr(s.about, s.aboutPt ?? s.about)}</p>}<p className="hint">{s.author && <>{tr('By', 'Por')} <b>{s.author}</b>. </>}{facts.join(', ')}.</p>
      {(from === 'file' || from === 'link') && <p className="hint">{tr('The name and the author are what whoever made this file or link wrote.', 'O nome e o autor são os que escreveu quem fez este arquivo ou link.')}</p>}
      {mine && <div className="row scene-acts"><button type="button" className="btn small" onClick={() => openScene({ at: 'share', s: mine })}><Icon name="share" size={15} />{tr('Share', 'Compartilhar')}</button><button type="button" className="btn small" onClick={() => openScene({ at: 'change', s: mine })}>{tr('Name and fields', 'Nome e campos')}</button><button type="button" className="btn small" disabled={busy} onClick={layers}>{tr('Edit the layers', 'Editar as camadas')}</button><button type="button" className="btn small" onClick={() => openScene({ at: 'delete', s: mine })}>{tr('Delete', 'Excluir')}</button></div>}
    </div>
    <div className="scene-fields">
      {!open && <Pick label={tr('Size', 'Tamanho')} value={size} options={[...(own ? [] : [['own', `${s.project.width} × ${s.project.height}`] as const]), ...sizes.map(x => [x.id as string, `${nameOf(x)} (${x.w} × ${x.h})`] as const)]} onChange={setSize} />}
      {s.fields.filter(q => q.kind !== 'place').map(q => <Answer key={q.key} q={q} value={now(q)} hero={q.hero ? now(s.fields.find(x => x.key === q.hero)!) : ''} brand={brand} given={Object.hasOwn(values, q.key)} onChange={v => put(q, v)} onTried={id => tried.current.push(id)} />)}
      {!!places.length && <p className="hint">{tr('After you add it, put your footage in: ', 'Depois de adicionar, coloque seu vídeo em: ')}{places.map(q => nameOf(q)).join(', ')}.</p>}
      {!s.fields.length && <p className="hint">{tr('This scene has nothing to fill in. Everything can be changed after you add it.', 'Esta cena não tem nada para preencher. Tudo pode ser mudado depois de adicionar.')}</p>}
    </div>
    <footer>{from !== 'mine' && <button type="button" className="btn" disabled={busy || kept} onClick={keep}>{kept ? tr('Saved in My scenes', 'Salva em Minhas cenas') : tr('Save in My scenes', 'Salvar em Minhas cenas')}</button>}<button type="submit" className="btn primary" disabled={busy || !ready}>{open ? tr('Add to the project', 'Adicionar ao projeto') : tr('Use this scene', 'Usar esta cena')}</button></footer>
  </form>
}
function Answer({ q, value, hero, brand, given, onChange, onTried }: { q: SceneField; value: string; hero: string; brand: { color: string; color2: string }; given: boolean; onChange: (v: string) => void; onTried: (id: string) => void }) {
  const { kit, user, heroes } = useLibrary(), file = useRef<HTMLInputElement>(null), name = nameOf(q), sorted = (l: Asset[]) => l.map(a => [a.id, nameOf(a)] as const).sort((a, b) => a[1].localeCompare(b[1]))
  if (q.kind === 'text') return <label className="field"><span>{name}</span><textarea rows={Math.min(4, value.split('\n').length)} maxLength={LIMITS.text} value={value} onChange={e => onChange(e.target.value)} /></label>
  if (q.kind === 'hero') return <Pick label={name} value={value} options={heroes.map(h => [h.id, h.name] as const)} onChange={onChange} />
  if (q.kind === 'skill') return <Pick label={name} value={value} options={kit.filter(a => a.cat === 'skill' && a.heroes.includes(hero)).map((a, i) => [String(i + 1), nameOf(a).split(': ')[1] ?? nameOf(a)] as const)} onChange={onChange} />
  if (q.kind === 'item') return <Pick label={name} value={value} options={sorted(kit.filter(a => isItem(a) && (a.item || a.id === value)))} onChange={onChange} />
  // the game's violet and gold give way to the channel brand by themselves
  if (q.kind === 'color') return <Color label={name} value={given ? value : (value === '#7a2bff' && brand.color) || (value === '#ffc53d' && brand.color2) || value} onChange={onChange} />
  const was = getAsset(q.def), now = getAsset(value), like = kit.filter(a => a.type === 'image' && a.cat === (was?.cat === 'user' || !was ? 'screenshot' : was.cat)), mine = user.filter(a => a.type === 'image' && refOf(a) !== q.def)
  const pick = async (f?: File) => { if (!f) return; try { if (mediaType(f) !== 'image') throw new Error(tr('Use an image here', 'Use uma imagem aqui')); const a = await importMedia(f, f.name); onTried(a.id); onChange(refOf(a)) } catch (e) { oops(e) } }
  return <div className="field scene-pic"><span>{name}</span><div><span className="pic">{now?.thumb ? <img src={now.thumb} alt="" /> : <Icon name="image" size={20} />}</span>
    <select value={value} aria-label={name} onChange={e => onChange(e.target.value)}><option value={q.def}>{tr('The one in the scene', 'A que está na cena')}</option>{!!mine.length && <optgroup label={tr('My files', 'Meus arquivos')}>{mine.map(a => <option key={a.id} value={refOf(a)}>{a.name}</option>)}</optgroup>}<optgroup label={tr('From the kit', 'Do kit')}>{like.filter(a => refOf(a) !== q.def).map(a => <option key={a.id} value={refOf(a)}>{nameOf(a)}</option>)}</optgroup></select>
    <button type="button" className="btn" onClick={() => file.current?.click()}>{tr('Choose a file', 'Escolher arquivo')}</button><input ref={file} type="file" hidden accept="image/*" onChange={e => { void pick(e.target.files?.[0]); e.target.value = '' }} /></div></div>
}

/* ---------- sharing ---------- */
const FORM = 'https://github.com/DiasDoVini/starvault-video-creator/issues/new?template=scene.yml', DISCORD = 'https://discord.com/invite/starvaultvr'
function ShareDialog({ s }: { s: MyScene }) {
  const [l, setL] = useState<Awaited<ReturnType<typeof sceneLink>> | null>(null)
  useEffect(() => { let live = true; sceneLink(s).then(x => live && setL(x)).catch(badly); return () => { live = false } }, [s])
  const copy = () => navigator.clipboard.writeText(l!.link).then(() => toast(tr('Link copied', 'Link copiado'))).catch(() => toast(tr('Select the link and copy it', 'Selecione o link e copie'), { bad: true }))
  return <Dialog title={tr(`Share “${s.scene.name}”`, `Compartilhar “${s.scene.name}”`)} onClose={shut}><div className="share-ways">
    <Way icon="link" title="Link">{!l ? <span className="spinner" /> : l.link ? <><p>{tr('The whole scene is inside the link. Nothing is sent to a server.', 'A cena inteira está dentro do link. Nada é enviado a um servidor.')}</p><input readOnly value={l.link} aria-label={tr('Link of the scene', 'Link da cena')} onFocus={e => e.target.select()} />{l.link.length > 2000 && <p className="hint">{tr(`It has ${l.link.length} characters, and Discord cuts messages at 2,000. There, send the file instead.`, `Ele tem ${l.link.length} caracteres, e o Discord corta mensagens em 2.000. Lá, envie o arquivo.`)}</p>}<button type="button" className="btn" onClick={copy}><Icon name="copy" size={17} />{tr('Copy the link', 'Copiar o link')}</button></>
      : <p>{l.why === 'pictures' ? tr('This scene uses pictures of yours, and a link has no room for them. Send the file.', 'Esta cena usa imagens suas, e um link não tem espaço para elas. Envie o arquivo.') : tr('This scene is too big for a link. Send the file.', 'Esta cena é grande demais para um link. Envie o arquivo.')}</p>}</Way>
    <Way icon="download" title={tr('File', 'Arquivo')}><p>{tr(`One small file, ${kb(s.bytes)}, with the pictures it needs. Whoever gets it opens it here in “Open a scene file”.`, `Um arquivo pequeno, ${kb(s.bytes)}, com as imagens de que ela precisa. Quem receber abre aqui em “Abrir arquivo de cena”.`)}</p><button type="button" className="btn" onClick={() => saveSceneFile(s)}><Icon name="download" size={17} />{tr('Save the file', 'Salvar o arquivo')}</button></Way>
    <Way icon="grid" title={tr('Scene gallery', 'Galeria de cenas')}><Send s={s} /></Way>
  </div></Dialog>
}
const Way = ({ icon, title, children }: { icon: string; title: string; children: ReactNode }) => <section><h3><Icon name={icon} size={20} />{title}</h3>{children}</section>
/** Prepares the file and opens the form. The person posts it, and somebody looks at it before it is in the gallery. */
function Send({ s }: { s: MyScene }) {
  return <><p>{tr('This saves a file for you to attach to a form on GitHub, which needs an account, or to post on the STARVAULT Discord. Nothing is sent until you post it yourself, and then it is public. Someone looks at every scene before it goes in.', 'Isto salva um arquivo para você anexar a um formulário no GitHub, que pede conta, ou postar no Discord do STARVAULT. Nada é enviado até você mesmo postar, e então ele fica público. Alguém olha cada cena antes de ela entrar.')}</p>
    {!!s.pictures.length && <p className="hint">{tr('It has pictures of yours. Send it only if you may share them.', 'Ela tem imagens suas. Envie só se você puder compartilhá-las.')}</p>}{!s.scene.author && <p className="hint bad">{tr('Write who made it first, in “Name and fields”.', 'Escreva antes quem fez, em “Nome e campos”.')}</p>}
    <div className="send-ways"><button type="button" className="btn" disabled={!s.scene.author} onClick={() => { void saveForGallery(s).catch(badly); window.open(FORM, '_blank', 'noreferrer') }}><Icon name="upload" size={17} />{tr('Save the file and open the form', 'Salvar o arquivo e abrir o formulário')}</button>
      <button type="button" className="btn" disabled={!s.scene.author} onClick={() => { void saveForGallery(s).catch(badly); window.open(DISCORD, '_blank', 'noreferrer') }}><Icon name="upload" size={17} />{tr('No GitHub account? Save it and post it on Discord', 'Sem conta no GitHub? Salve e poste no Discord')}</button></div>
    <p className="hint">{tr('On Discord, post the file with the words “for the Video Creator gallery”. It is public there too.', 'No Discord, poste o arquivo com a frase “para a galeria do Video Creator”. Lá ele também fica público.')}</p></>
}
function SendDialog() {
  const { list, ready } = useScenes(), [id, setId] = useState(''), s = list.find(x => x.id === id) ?? list[0]
  useEffect(() => { void loadScenes() }, [])
  return <Dialog title={tr('Send a scene to the gallery', 'Enviar uma cena para a galeria')} onClose={shut}>{!ready ? <span className="spinner" /> : !s ? <p>{tr('First make a scene: in the editor, pick some clips and choose “Save as my scene”.', 'Primeiro faça uma cena: no editor, selecione alguns clipes e escolha “Salvar como minha cena”.')}</p>
    : <div className="share-ways"><section><Pick label={tr('Which one', 'Qual')} value={s.id} options={list.map(x => [x.id, x.scene.name] as const)} onChange={setId} /><Send s={s} /></section></div>}</Dialog>
}
