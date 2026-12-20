// Safety copies of the projects: automatic ones in a folder of the computer, a reminder where that is not possible, and one file with everything.
import { create } from 'zustand'
import { download, fileName } from '../engine/export'
import { tr } from '../i18n'
import { hasBrand, readBrand } from '../model/brand'
import { APART, REMIND, copyFile, isBackup, keepOlder, markOf, olderFile, packBackup, readBackup, readMark, safeName, spacing, thin, worked, type Copied } from '../model/backup'
import { readProject, uid } from '../model/ops'
import type { Project } from '../model/types'
import { saveBrand, useBrand } from './brand'
import { db, type ProjectRow } from './db'
import { addProject, useEditor } from './editor'
import { adoptScenes, scenesForBackup } from './scenes'
import { adoptMedia, loadLibrary, lostMedia, packProject, unpackProject } from './library'

type Folder = FileSystemDirectoryHandle & { queryPermission?(o: { mode: 'readwrite' }): Promise<PermissionState>; requestPermission?(o: { mode: 'readwrite' }): Promise<PermissionState> }
type Picker = (o: { id: string; mode: 'readwrite'; startIn: string }) => Promise<Folder>
const picker = () => (window as unknown as { showDirectoryPicker?: Picker }).showDirectoryPicker
/** ask: the browser wants to be told again that it may write there. */
export type CopyState = 'off' | 'ok' | 'copying' | 'ask' | 'gone' | 'full' | 'error'
export const useBackup = create<{ can: boolean; state: CopyState; folder: string; last: number; why: string; remind: { id: string; name: string } | null }>(() => ({ can: typeof window !== 'undefined' && !!picker(), state: 'off', folder: '', last: 0, why: '', remind: null }))
const set = useBackup.setState, get = useBackup.getState

/* ---------- a small store of its own, because a folder can only be remembered in IndexedDB ---------- */
/** `since` tells one choice of folder from the next, so a copy still being written cannot bring back a folder that was changed or stopped. */
interface Memory { since: number; dir: Folder; files: Record<string, Copied>; last: number }
let opening: Promise<IDBDatabase> | undefined
const open = () => (opening ??= new Promise((ok, fail) => { const r = indexedDB.open('starvault-video-creator-copies', 1); r.onupgradeneeded = () => r.result.createObjectStore('folder'); r.onsuccess = () => ok(r.result); r.onerror = () => { opening = undefined; fail(r.error) } }))
async function memory(next?: Memory | null): Promise<Memory | undefined> {
  const d = await open()
  return new Promise((ok, fail) => { const tx = d.transaction('folder', next === undefined ? 'readonly' : 'readwrite'), s = tx.objectStore('folder'), r = next === undefined ? s.get('it') : next ? s.put(next, 'it') : s.delete('it'); tx.oncomplete = () => ok(next === undefined ? (r.result as Memory | undefined) : next ?? undefined); tx.onerror = tx.onabort = () => fail(tx.error) })
}

/* ---------- files ---------- */
const OLDER = 'Older copies'
const fileIn = async (dir: FileSystemDirectoryHandle, name: string): Promise<File | null> => { try { return await (await dir.getFileHandle(name)).getFile() } catch (e) { if ((e as Error).name === 'NotFoundError') return null; if ((e as Error).name === 'TypeMismatchError') return new File(['x'], name); throw e } }
/** A file may be replaced when it is a copy of this very project, or when it is empty because a first copy was interrupted. */
const isMine = async (f: File, project: string) => !f.size || (await readMark(f))?.project === project
async function freeName(dir: FileSystemDirectoryHandle, project: string, name: (n: number) => string, reuse: boolean): Promise<string> {
  for (let n = 1; n < 500; n++) { const f = await fileIn(dir, name(n)); if (!f || (reuse && (await isMine(f, project)))) return name(n) }
  throw new Error('No free file name')
}
/** Writes next to the old file and changes places at the end, so an interrupted copy never damages the one before. */
async function write(dir: FileSystemDirectoryHandle, name: string, data: Blob) {
  const was = await fileIn(dir, name), h = await dir.getFileHandle(name, { create: true })
  try { const w = await h.createWritable(); try { await w.write(data); await w.close() } catch (e) { await w.abort().catch(() => {}); throw e } } catch (e) { if (!was) await dir.removeEntry(name).catch(() => {}); throw e }
}
async function removeMine(dir: FileSystemDirectoryHandle, name: string, project: string) { const f = await fileIn(dir, name); if (f && (await isMine(f, project))) await dir.removeEntry(name) }

const stateOf = (p: Project) => `${p.updated}|${p.name}`
async function copyOne(dir: Folder, row: ProjectRow, was: Copied | undefined): Promise<Copied> {
  const p = readProject(row.project), now = Date.now(), base = safeName(p.name), lost = lostMedia(p), data = await packProject(p, markOf(p.id, now))
  const file = await freeName(dir, p.id, n => copyFile(base, n), true), before = await fileIn(dir, was?.file ?? file)
  let older = was?.older ?? []
  const at = before?.size ? (await readMark(before))?.at : undefined
  // a copy this browser did not write, for example from before its data was cleared, can be newer than what is here. And one with all the files is worth more than one without
  const other = at !== was?.at || !was?.seen || lost > (was.lost ?? 0)
  if (before && at && (await isMine(before, p.id)) && (other || at - (older[0]?.at ?? 0) >= APART)) {
    const old = await dir.getDirectoryHandle(OLDER, { create: true }), name = await freeName(old, p.id, n => olderFile(was?.base || base, at, n), false)
    await write(old, name, before)
    older = [{ name, at }, ...older]
  }
  await write(dir, file, data)
  if (was && was.file !== file) await removeMine(dir, was.file, p.id) // the project has a new name
  const gone = thin(older, keepOlder(data.size))
  if (gone.length) { const old = await dir.getDirectoryHandle(OLDER, { create: true }); for (const c of gone) await removeMine(old, c.name, p.id) }
  return { file, base, seen: stateOf(p), at: now, ...(lost && { lost }), size: data.size, older: older.filter(c => !gone.includes(c)) }
}
/** Finds copies made before, for example by this browser before its data was cleared. */
async function recall(dir: Folder): Promise<Record<string, Copied>> {
  const files: Record<string, Copied> = {}
  const each = async (d: FileSystemDirectoryHandle, fn: (name: string, m: { project: string; at: number }, size: number) => void) => { for await (const [name, h] of (d as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) if (h.kind === 'file' && name.endsWith('.starvault')) { const f = await (h as FileSystemFileHandle).getFile(), m = await readMark(f); if (m) fn(name, m, f.size) } }
  await each(dir, (file, m, size) => { if (!(files[m.project]?.at > m.at)) files[m.project] = { file, base: '', seen: '', at: m.at, size, older: [] } })
  const old = await dir.getDirectoryHandle(OLDER).catch(() => null)
  if (old) await each(old, (name, m) => { files[m.project]?.older.push({ name, at: m.at }) })
  for (const c of Object.values(files)) c.older.sort((a, b) => b.at - a.at)
  return files
}

/* ---------- when ---------- */
let timer = 0, first = 0
/** Something changed. The copy waits for a pause in the work, but not forever. */
export function nudge(after = 15e3) {
  if (get().state === 'off') return
  first ||= Date.now()
  clearTimeout(timer); timer = setTimeout(() => void sweep(), Math.max(0, Math.min(after, first + 120e3 - Date.now()))) as unknown as number
}
const failed = (e: unknown) => { const n = (e as Error).name; console.warn('The copy to the folder failed', e); set({ state: n === 'NotAllowedError' || n === 'SecurityError' ? 'ask' : n === 'NotFoundError' ? 'gone' : n === 'QuotaExceededError' ? 'full' : 'error', why: (e as Error).message }) }
/** Copies every project that changed since its last copy. */
export async function sweep(all = false): Promise<void> {
  clearTimeout(timer); first = 0
  const locks = navigator.locks ? (fn: () => Promise<boolean>) => navigator.locks.request('starvault-copies', { ifAvailable: true }, l => (l ? fn() : true)) : (fn: () => Promise<boolean>) => fn()
  const again = await locks(async () => {
    let later = false
    try {
      const m = await memory()
      if (!m) { set({ state: 'off' }); return false }
      if ((await (m.dir.queryPermission?.({ mode: 'readwrite' }) ?? 'granted')) !== 'granted') { set({ state: 'ask' }); return false }
      for await (const _ of (m.dir as unknown as { keys(): AsyncIterable<string> }).keys()) break // a folder that was moved or deleted fails here
      await loadLibrary()
      const open = useEditor.getState().project?.id, todo: ProjectRow[] = []
      for (const r of await db.projects()) {
        const was = m.files[r.id]
        if (was?.seen === stateOf(r.project) || !r.project.tracks?.some(t => t.clips.length)) continue
        if (!all && r.id === open && was && Date.now() - was.at < spacing(was.size)) { later = true; continue }
        todo.push(r)
      }
      if (todo.length) set({ state: 'copying' })
      for (const r of todo) { m.files[r.id] = await copyOne(m.dir, r, m.files[r.id]); if ((await memory())?.since !== m.since) return !!(await memory()); m.last = Date.now(); await memory(m); noteCopy(r.id) }
      set({ state: 'ok', last: m.last, why: '' })
    } catch (e) { if (await memory().catch(() => true)) failed(e) }
    return later
  })
  if (again) nudge(20e3)
}

/** Opens the folder picker. False when the person gives up. */
export async function chooseFolder(): Promise<boolean> {
  let dir: Folder
  try { dir = await picker()!({ id: 'starvault-copies', mode: 'readwrite', startIn: 'documents' }) } catch (e) { if ((e as Error).name === 'AbortError') return false; throw e }
  await memory({ since: Date.now(), dir, files: await recall(dir), last: 0 })
  set({ folder: dir.name, state: 'copying', last: 0, why: '', remind: null })
  void askToKeep()
  await sweep(true)
  return true
}
/** Must come from a click: browsers only ask then. */
export async function allowAgain() { const m = await memory(); if (m && (await (m.dir.requestPermission?.({ mode: 'readwrite' }) ?? 'granted')) === 'granted') await sweep(true) }
export async function stopCopies() { await memory(null); clearTimeout(timer); set({ state: 'off', folder: '', last: 0, why: '' }) }

/* ---------- reminder ---------- */
const WORK = 'starvault-work'
const readWork = (): Record<string, number> => { try { const v = JSON.parse(localStorage.getItem(WORK) ?? '{}'); return v && typeof v === 'object' ? v : {} } catch { return {} } }
const writeWork = (w: Record<string, number>) => { try { localStorage.setItem(WORK, JSON.stringify(Object.fromEntries(Object.entries(w).slice(-200)))) } catch { /* private mode */ } }
/** There is a copy outside the browser now. */
export function noteCopy(id: string) { const w = readWork(); delete w[id]; writeWork(w); if (get().remind?.id === id) set({ remind: null }) }
/** The reminder comes back after as much work again. */
export const later = () => { const r = get().remind; if (r) noteCopy(r.id) }
let lastEdit = 0
function work(p: Project) {
  const w = readWork(), now = Date.now()
  w[p.id] = (w[p.id] ?? 0) + worked(lastEdit ? now - lastEdit : 0); lastEdit = now
  writeWork(w)
  if (w[p.id] > 60) void askToKeep()
  if (w[p.id] >= REMIND * 60 && get().state === 'off' && !get().remind) set({ remind: { id: p.id, name: p.name } })
}
/** Asks the browser not to erase the projects by itself when the disk is full. Firefox shows a question, so it waits for real work and asks once. */
export async function askToKeep(again = false): Promise<boolean> {
  const s = navigator.storage
  if (!s?.persist || (await s.persisted())) return !!s?.persist
  if (!again && localStorage.getItem('starvault-persist')) return false
  localStorage.setItem('starvault-persist', '1')
  return s.persist()
}

export async function startBackup() {
  useEditor.subscribe((s, was) => {
    if (s.project && was.project?.id === s.project.id && s.project !== was.project) { work(s.project); nudge() } else if (s.project?.id !== was.project?.id) { lastEdit = 0; if (was.project) { set({ remind: null }); nudge(500) } }
  })
  const look = async () => { const m = await memory().catch(() => undefined); if (m) { set({ folder: m.dir.name, last: m.last, ...(get().state === 'off' && { state: 'ok' }) }); await sweep() } else if (get().state !== 'off') set({ state: 'off', folder: '' }) }
  document.addEventListener('visibilitychange', () => { if (document.hidden) { if (first) void sweep() } else if (get().state !== 'copying') void look() })
  await look()
}

/* ---------- by hand ---------- */
/** One project as a file, from the menus. */
export async function saveCopy(p: Project) { await loadLibrary(); download(await packProject(p), fileName(p, 'starvault')); noteCopy(p.id) }
/** Every project, every imported file, the scenes the person made and the channel brand. */
export async function backupAll(): Promise<{ file: Blob; projects: number; media: number }> {
  const rows = await db.projects(), media = await db.media()
  return { file: packBackup({ made: Date.now(), brand: useBrand.getState(), projects: rows.map(r => ({ project: r.project, cover: r.cover })), media, scenes: await scenesForBackup() }), projects: rows.length, media: media.length }
}
export async function saveEverything() {
  const b = await backupAll(), d = new Date(), name = `Starvault backup ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.starvault`
  download(b.file, name)
  for (const r of await db.projects()) noteCopy(r.id)
  return { ...b, name }
}
export interface Restored { added: Project[]; same: number; media: number; scenes: number; failed: string[] }
/** Brings back a backup or project files. Nothing here is replaced: a project that changed since then comes as another one. */
export async function restore(files: File[]): Promise<Restored> {
  await loadLibrary()
  const out: Restored = { added: [], same: 0, media: 0, scenes: 0, failed: [] }
  for (const f of files) {
    if (!(await isBackup(f))) { try { out.added.push(await addProject(await unpackProject(f))) } catch (e) { console.warn(f.name, e); out.failed.push(`${f.name} (${(e as Error).message})`) } continue }
    const b = await readBackup(f), room = await navigator.storage?.estimate?.().catch(() => null), size = b.media.reduce((n, m) => n + m.blob.size, 0)
    if (room?.quota && room.quota - (room.usage ?? 0) < size) throw new Error(tr('there is not enough space in this browser for the files in the backup', 'não há espaço neste navegador para os arquivos do backup'))
    out.media += await adoptMedia(b.media)
    for (const r of b.projects) {
      try {
        const p = readProject(r.project), here = await db.project(p.id)
        if (here && stateOf(here.project) === stateOf(p)) { out.same++; continue }
        if (here) { p.id = uid('p'); p.name = tr(`${p.name} (from backup)`, `${p.name} (do backup)`).slice(0, 120) }
        await db.saveProject({ id: p.id, project: p, cover: r.cover }); out.added.push(p)
      } catch (e) { console.warn('A project of the backup could not be read', e); out.failed.push(String((r.project as { name?: string } | null)?.name ?? '?')) }
    }
    const s = await adoptScenes((b.scenes ?? []).map(x => x.file)); out.scenes += s.added
    if (s.failed) out.failed.push(tr('scenes', 'cenas'))
    const brand = readBrand(b.brand)
    if (hasBrand(brand) && !hasBrand(useBrand.getState())) saveBrand(brand)
  }
  return out
}
