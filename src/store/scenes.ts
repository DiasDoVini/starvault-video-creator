// The scenes people make: saved in this browser, opened from files, links and the gallery, and put in a project.
import { create } from 'zustand'
import { download, renderStill } from '../engine/export'
import { useLang } from '../i18n'
import { safeName } from '../model/backup'
import { NO_BRAND } from '../model/brand'
import { buildScene, captureScene, finishScene, insertScene, sceneProblem, showTime, type Captured, type SceneField, type SceneTemplate, type Target, type Values } from '../model/myscenes'
import { uid, newProject } from '../model/ops'
import { LIMITS, SCENE_END, goodSize, packScene, pictureId, readCode, readGallery, readSceneFile, renamePictures, sceneCode, slimScene, sniff, zipScene, readScene, type GalleryEntry, type OpenedScene, type ScenePicture } from '../model/scene-file'
import { FORMATS, type Project } from '../model/types'
import { brandNow } from './brand'
import { library } from './copies'
import { db } from './db'
import { edit, endMerge, select, useEditor } from './editor'
import { assetBlob, getAsset, importMedia, isHere, lendMedia, loadLibrary, takeBack } from './library'

/** `file` is the whole scene, the same bytes that are shared. `cover` is only a picture of it. */
interface Row { id: string; file: Blob; cover?: Blob; added: number }
export interface MyScene extends OpenedScene { id: string; cover: string; bytes: number; added: number }
export const useScenes = create<{ list: MyScene[]; ready: boolean }>(() => ({ list: [], ready: false }))

/* ---------- a small store of its own ---------- */
let opening: Promise<IDBDatabase> | undefined
const open = () => (opening ??= new Promise((ok, fail) => { const r = indexedDB.open('starvault-video-creator-scenes', 1); r.onupgradeneeded = () => r.result.createObjectStore('scenes', { keyPath: 'id' }); r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); ok(r.result) }; r.onerror = () => { opening = undefined; fail(r.error) } }))
async function store<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await open()
  return new Promise((ok, fail) => { const tx = d.transaction('scenes', mode), r = fn(tx.objectStore('scenes')); tx.oncomplete = () => ok(r.result); tx.onerror = tx.onabort = () => fail(tx.error ?? r.error) })
}
const rows = () => store<Row[]>('readonly', s => s.getAll())
const other = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('starvault-scenes')
let loading: Promise<void> | undefined, asked = 0
/** Reads the saved scenes. `again` reads them even when they were read before. */
export function loadScenes(again = false): Promise<void> {
  if (loading && !again) return loading
  const turn = ++asked
  return (loading = (async () => {
    await loadLibrary()
    const list: MyScene[] = []
    for (const r of (await rows().catch(e => { console.error('The scenes could not be read', e); return [] as Row[] })).sort((a, b) => b.added - a.added)) {
      const had = useScenes.getState().list.find(x => x.id === r.id && x.added === r.added)
      try { list.push(had ?? { ...(await readSceneFile(r.file, library())), id: r.id, cover: r.cover ? URL.createObjectURL(r.cover) : '', bytes: r.file.size, added: r.added }) } catch (e) { console.warn(`Scene ${r.id} could not be read`, e) }
    }
    if (turn !== asked) return
    const was = useScenes.getState().list
    useScenes.setState({ list, ready: true })
    setTimeout(() => { for (const x of was) if (x.cover && !list.some(y => y.cover === x.cover)) URL.revokeObjectURL(x.cover) }, 5000)
  })())
}
if (other) other.onmessage = () => { if (useScenes.getState().ready) void loadScenes(true) }
const changed = async () => { await loadScenes(true); other?.postMessage(1) }

/* ---------- pictures ---------- */
/** Lends the pictures of a scene to the editor while `fn` draws with them. */
export async function withPictures<T>(pictures: ScenePicture[], fn: () => Promise<T>): Promise<T> {
  const got: string[] = []
  try { for (const p of pictures) { await lendMedia(p.id, p.name, p.blob); got.push(p.id) } return await fn() } finally { got.forEach(takeBack) }
}
/** Makes the pictures ordinary imported files, as a project needs. */
const keepPictures = async (pictures: ScenePicture[]) => { for (const p of pictures) if (!isHere(p.id)) await importMedia(p.blob, p.name, p.id) }
/** Pictures go along in a size that is enough for a video, so a scene stays small. */
async function lighter(b: Blob): Promise<Blob> {
  const is = sniff(new Uint8Array(await b.arrayBuffer())), most = LIMITS.pixels / LIMITS.pictures
  if (is && goodSize(is) && is.w * is.h <= most && b.size <= 1.5e6) return b.type === is.type ? b : new Blob([b], { type: is.type })
  const bmp = await createImageBitmap(b)
  for (const [side, quality] of [[2560, 0.88], [1920, 0.8], [1280, 0.75]]) {
    const k = Math.min(1, side / Math.max(bmp.width, bmp.height), Math.sqrt(most / (bmp.width * bmp.height))), c = new OffscreenCanvas(Math.max(1, Math.floor(bmp.width * k)), Math.max(1, Math.floor(bmp.height * k)))
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
    let out = await c.convertToBlob({ type: 'image/webp', quality })
    if (!out.type.includes('webp')) out = await c.convertToBlob({ type: 'image/png' }) // Safari does not write WebP
    if (out.size <= LIMITS.picture) return out
  }
  throw new Error('picture')
}
/** The scene with copies of the pictures it uses, named after their content. */
export async function gather(s: SceneTemplate): Promise<OpenedScene> {
  const refs = new Set(s.project.tracks.flatMap(t => t.clips).flatMap(c => (c.asset?.startsWith('user:') ? [c.asset] : []))), ids = new Map<string, string>(), pictures: ScenePicture[] = []
  for (const ref of refs) {
    const a = getAsset(ref)
    if (!a) continue
    const blob = await lighter(await assetBlob(ref)), id = await pictureId(await blob.arrayBuffer())
    ids.set(a.id, id)
    if (!pictures.some(p => p.id === id)) pictures.push({ id, name: a.name.slice(0, 80), type: blob.type, blob })
  }
  return { scene: readScene(renamePictures(slimScene(s), ids), new Set(pictures.map(p => p.id)), library()), pictures }
}

/* ---------- saving ---------- */
/** The clips as a scene that is not saved yet, or why they cannot be one. */
export async function captureNow(ids: string[] | null, p = useEditor.getState().project): Promise<Captured & { problem: ReturnType<typeof sceneProblem> | 'pictures' }> {
  if (!p) throw new Error('No project is open')
  await loadLibrary()
  const c = captureScene(p, ids?.length ? ids : null, library())
  return { ...c, problem: sceneProblem(c.project) || (c.pictures.length > LIMITS.pictures ? 'pictures' : '') }
}
export const drawScene = (s: SceneTemplate, pictures: ScenePicture[], to: Target = s.project, values: Values = {}, brand = true, width = 480): Promise<Blob> => withPictures(pictures, () => { const p = buildMine(s, to, values, brand); return renderStill(p, showTime(p), { width: Math.round(Math.min(1, p.width / p.height) * width), type: 'image/webp', quality: 0.85 }) })
export async function saveScene(o: OpenedScene, id = uid('s')): Promise<MyScene> {
  await loadScenes()
  const scene = { ...o.scene, id }, file = packScene({ scene, pictures: o.pictures })
  if (file.size > LIMITS.file) throw new Error('file')
  await readSceneFile(file, library()) // what is saved can be opened again
  const cover = await drawScene(scene, o.pictures).catch(e => { console.warn('No picture of the scene', e); return undefined }), was = useScenes.getState().list.find(x => x.id === id)
  await store('readwrite', s => s.put({ id, file, cover, added: was ? Math.max(Date.now(), was.added + 1) : Date.now() } satisfies Row))
  void navigator.storage?.persist?.()
  await changed()
  return useScenes.getState().list.find(x => x.id === id)!
}
export async function removeScene(id: string) { await store('readwrite', s => s.delete(id)); await changed() }
/** From what the person chose in the dialog, or what an agent asked for. */
export const keepScene = async (c: Pick<Captured, 'project' | 'found'>, info: Parameters<typeof finishScene>[1]) => saveScene(await gather(finishScene(c, info)), info.id)

/* ---------- using ---------- */
export function buildMine(s: SceneTemplate, to: Target, values: Values = {}, brand = true): Project {
  const b = brandNow(), pt = useLang.getState().lang === 'pt'
  return buildScene(s, library(), getAsset, to, pt ? { ...Object.fromEntries(s.fields.flatMap(f => (f.defPt ? [[f.key, f.defPt]] : []))), ...values } : values, brand ? b.brand : NO_BRAND, b.ratio)
}
/** Adds a scene to the open project, as one undo step. */
export async function useInProject(o: OpenedScene, values: Values, start: number): Promise<string[]> {
  await keepPictures(o.pictures)
  const p = useEditor.getState().project; let ids: string[] = []
  if (!p) throw new Error('No project is open')
  const built = buildMine(o.scene, p, values)
  endMerge(); edit(d => { ids = insertScene(d, built, d.kind === 'image' ? 0 : start) }); endMerge(); select(ids)
  return ids
}
/** A new project that starts with the scene. */
export async function useAsProject(o: OpenedScene, values: Values, to: Target, name: string): Promise<Project> {
  await loadLibrary(); await keepPictures(o.pictures)
  const p = newProject({ name: name.slice(0, 120), kind: to.kind, width: to.width, height: to.height, background: o.scene.project.background })
  insertScene(p, buildMine(o.scene, to, values))
  const cover = await renderStill(p, showTime(p), { width: p.width >= p.height ? 480 : 270, type: 'image/webp', quality: 0.8 }).catch(() => undefined)
  await db.saveProject({ id: p.id, project: p, cover })
  return p
}
/** The scene exactly as it was made, to change its layers. Saving it again can take the place of the old one. */
export async function openLayers(o: OpenedScene): Promise<Project> {
  await loadLibrary(); await keepPictures(o.pictures)
  const now = Date.now(), p: Project = { ...structuredClone(o.scene.project), id: uid('p'), name: o.scene.name, created: now, updated: now }
  await db.saveProject({ id: p.id, project: p, cover: await renderStill(p, showTime(p), { width: p.width >= p.height ? 480 : 270, type: 'image/webp' }).catch(() => undefined) })
  return p
}

/* ---------- sharing ---------- */
export const SITE = () => `${location.origin}${import.meta.env.BASE_URL}`
export const sceneLink = async (o: OpenedScene): Promise<{ link: string; why: '' } | { link: ''; why: 'pictures' | 'long' }> => { if (o.pictures.length) return { link: '', why: 'pictures' }; const code = await sceneCode(o.scene); return code ? { link: `${SITE()}#/scene/${code}`, why: '' } : { link: '', why: 'long' } }
export const saveSceneFile = (o: OpenedScene) => download(packScene(o), safeName(o.scene.name) + SCENE_END)
export async function saveForGallery(o: OpenedScene) { download(await zipScene(packScene(o)), `${safeName(o.scene.name)}${SCENE_END}.gz`) }
export const isSceneName = (name: string) => /\.starscene(\.gz)?$/i.test(name)
export const openSceneFile = async (f: Blob): Promise<OpenedScene> => { await loadLibrary(); return readSceneFile(f, library()) }
export const openSceneCode = async (code: string): Promise<OpenedScene> => { await loadLibrary(); return { scene: await readCode(code, library()), pictures: [] } }

/* ---------- the gallery ---------- */
const GALLERY = `${import.meta.env.BASE_URL}gallery/`
/** Reads at most `max` bytes of a file of this site. */
async function take(path: string, max: number): Promise<Blob> {
  const r = await fetch(GALLERY + path)
  if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`)
  const reader = r.body.getReader(), parts: Uint8Array<ArrayBuffer>[] = []; let n = 0
  for (;;) { const x = await reader.read(); if (x.done) break; n += x.value.length; if (n > max) { void reader.cancel(); throw new Error('too big') } parts.push(x.value) }
  return new Blob(parts)
}
let listing: Promise<GalleryEntry[]> | undefined
export const galleryList = () => (listing ??= take('index.json', 2e6).then(async b => readGallery(JSON.parse(await b.text()))).catch(e => { listing = undefined; throw e }))
export const galleryCover = (id: string) => `${GALLERY}${id}.webp`
export const openFromGallery = async (id: string) => openSceneFile(await take(`${id}${SCENE_END}`, LIMITS.file))

/* ---------- for agents ---------- */
const MINE = 'my:'
export const isMine = (template: unknown): template is string => typeof template === 'string' && template.startsWith(MINE)
export const mine = (template: string) => { const s = useScenes.getState().list.find(x => MINE + x.id === template); if (!s) throw new Error(`No saved scene "${template}". list_templates shows them`); return s }
export async function mineForAgents() {
  await loadScenes()
  return useScenes.getState().list.map(({ id, scene: s }) => ({ id: MINE + id, name: s.name, about: s.about, author: s.author, savedByThePerson: true, madeFor: `${s.project.width}x${s.project.height} ${s.project.kind}`, params: s.fields.filter(f => f.kind !== 'place').map(f => ({ key: f.key, what: f.name, type: f.kind, default: f.def })), ...(s.fields.some(f => f.kind === 'place') && { footagePlaces: s.fields.filter(f => f.kind === 'place').map(f => f.name) }) }))
}
/** Reading files takes time, so it happens before the change itself. */
export async function readyMine(template: unknown) { if (isMine(template)) { await loadScenes(); await keepPictures(mine(template).pictures) } }
export function applyMine(p: Project, q: { template: string; start?: number; params?: Values; brand?: boolean }): string[] {
  const s = mine(q.template).scene, keys = s.fields.filter(f => f.kind !== 'place').map(f => f.key)
  for (const k of Object.keys(q.params ?? {})) if (!keys.includes(k)) throw new Error(`"${k}" is not a param of this scene. Use one of ${keys.join(', ') || 'none'}`)
  return insertScene(p, buildMine(s, p, q.params, q.brand !== false), p.kind === 'image' ? 0 : q.start ?? 0)
}
export async function saveFromAgent(q: { name?: unknown; author?: unknown; about?: unknown; tag?: unknown; ids?: unknown; replace?: unknown; fields?: unknown }) {
  const c = await captureNow(Array.isArray(q.ids) ? q.ids.map(String) : null), name = String(q.name ?? '').trim()
  if (!name) throw new Error('name is required')
  if (c.problem) throw new Error({ empty: 'There is nothing to save', long: 'A scene can have at most 180 seconds. Pass the ids of fewer clips', many: 'A scene can have at most 150 clips. Pass the ids of fewer clips', pictures: `A scene can have at most ${LIMITS.pictures} imported pictures` }[c.problem])
  let id: string | undefined
  if (q.replace !== undefined) { await loadScenes(); id = mine(String(q.replace)).id }
  const found = Array.isArray(q.fields) ? c.found.map(f => ({ ...f, on: (q.fields as unknown[]).includes(f.key) })) : c.found
  const s = await keepScene({ ...c, found }, { name, author: String(q.author ?? ''), about: String(q.about ?? ''), tag: q.tag as SceneTemplate['tag'], id })
  return { template: MINE + s.id, name: s.scene.name, params: s.scene.fields.map(f => ({ key: f.key, what: f.name, type: f.kind, default: f.def })), couldAlsoAsk: c.found.filter(f => !s.scene.fields.some(x => x.key === f.key)).map(f => ({ key: f.key, type: f.kind, now: f.def })), ...(c.left.videos && { videosLeftOut: `${c.left.videos}. Each became a place for footage` }), ...(c.left.sounds && { soundsLeftOut: c.left.sounds }), bytes: s.bytes }
}

/* ---------- backup ---------- */
export const scenesForBackup = async () => (await rows().catch(() => [] as Row[])).map(r => ({ file: r.file, cover: r.cover }))
/** Brings scenes back. One that is already here stays, and one that changed since then comes as another. */
export async function adoptScenes(files: Blob[]): Promise<{ added: number; failed: number }> {
  let added = 0, failed = 0
  if (files.length) await loadScenes()
  const bytes = async (b: Blob) => pictureId(await b.arrayBuffer())
  for (const f of files) try {
    const o = await readSceneFile(f, library()), here = (await rows()).find(r => r.id === o.scene.id)
    if (here && (await bytes(here.file)) === (await bytes(f))) continue
    await saveScene(o, here ? undefined : o.scene.id); added++
  } catch (e) { console.warn('A scene of the backup could not be read', e); failed++ }
  return { added, failed }
}
export const sizesFor = (s: SceneTemplate) => [...FORMATS].sort((a, b) => Number(b.kind === s.project.kind) - Number(a.kind === s.project.kind))
export type { GalleryEntry, OpenedScene, SceneField, SceneTemplate }
