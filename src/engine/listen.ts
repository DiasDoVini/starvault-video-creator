// What was heard in each sound: asked for when a clip needs it, made in a worker, and kept in the browser next to the media.
import { create } from 'zustand'
import { beatClips, gridOf, projectBeats, type BeatAt, type Sound } from '../model/beats'
import type { Project } from '../model/types'
import { assetBlob, getAsset, useLibrary } from '../store/library'
import { LISTEN_VERSION, type Heard } from './beats'

export type Hearing = Heard | { p: number } | { error: string }
export const useHeard = create<{ by: Record<string, Hearing> }>(() => ({ by: {} }))
const put = (ref: string, h: Hearing) => useHeard.setState(s => ({ by: { ...s.by, [ref]: h } }))
export const isHeard = (h: Hearing | undefined): h is Heard => !!h && 'wave' in h
export const heardOf = (ref?: string) => { const h = ref ? useHeard.getState().by[ref] : undefined; return isHeard(h) ? h : undefined }

/* ---------- kept in its own small database, so the media itself is never written again ---------- */
interface Row { ref: string; was?: number; heard: Heard }
let opening: Promise<IDBDatabase> | undefined
const open = () => (opening ??= new Promise((ok, fail) => {
  const r = indexedDB.open('starvault-video-listen', 1)
  r.onupgradeneeded = () => { r.result.createObjectStore('heard', { keyPath: 'ref' }) }
  r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); ok(r.result) }
  r.onerror = () => { opening = undefined; fail(r.error) }
}))
const store = async <T,>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => { const db = await open(); return new Promise((ok, fail) => { const tx = db.transaction('heard', mode), q = fn(tx.objectStore('heard')); tx.oncomplete = () => ok(q.result); tx.onerror = tx.onabort = () => fail(tx.error ?? q.error) }) }
// a deleted file takes what was heard in it along
useLibrary.subscribe((s, o) => { if (s.user === o.user) return; const now = new Set(s.user.map(a => a.id)); for (const a of o.user) if (!now.has(a.id)) { const ref = `user:${a.id}`; useHeard.setState(s => { const by = { ...s.by }; delete by[ref]; return { by } }); void store('readwrite', s => s.delete(ref)).catch(() => {}) } })

/* ---------- the worker ---------- */
let worker: Worker | undefined, serial = 0, idle = 0
const waits = new Map<number, { ok: (v: any) => void; fail: (e: Error) => void; tell?: (p: number) => void }>()
function ask<T>(q: object, tell?: (p: number) => void): Promise<T> {
  clearTimeout(idle)
  if (!worker) {
    const w = worker = new Worker(new URL('./listen.worker.ts', import.meta.url), { type: 'module' })
    w.onmessage = e => { const { id, ok, error, p } = e.data, at = waits.get(id); if (!at) return; if (p !== undefined) { at.tell?.(p); return } waits.delete(id); if (!waits.size) idle = setTimeout(() => { w.terminate(); if (worker === w) worker = undefined }, 15000) as unknown as number; if (error) at.fail(new Error(error)); else at.ok(ok) }
    w.onerror = e => { w.terminate(); if (worker === w) worker = undefined; const all = [...waits.values()]; waits.clear(); all.forEach(a => a.fail(new Error(e.message || 'The sound could not be analysed'))) }
  }
  return new Promise((ok, fail) => { const id = ++serial; waits.set(id, { ok, fail, tell }); worker!.postMessage({ id, ...q }) })
}
const jobs = new Map<string, Promise<Heard>>(); let line: Promise<unknown> = Promise.resolve()
const bytes = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0))
/** The kit's own sounds were heard once by scripts/hear-kit.mjs, so nobody downloads a whole video just to see its waveform. */
async function readyMade(ref: string): Promise<Heard | undefined> {
  if (!ref.startsWith('kit:')) return
  try {
    const h = await fetch(`${import.meta.env.BASE_URL}kit/heard/${ref.slice(4)}.json`).then(r => (r.ok ? r.json() : undefined))
    if (h?.v === LISTEN_VERSION) return { ...h, wave: bytes(h.wave), hits: bytes(h.hits), low: bytes(h.low) }
  } catch { /* missing or offline: it is heard here */ }
}
/** Listens to a sound, once. Files wait in line, so a long track never fills the memory together with others. */
export function listen(ref: string): Promise<Heard> {
  const had = heardOf(ref); if (had) return Promise.resolve(had)
  let job = jobs.get(ref)
  if (job) return job
  const a = getAsset(ref)
  if (!a || a.type === 'image' || (a.type === 'video' && !a.audio)) return Promise.reject(new Error('This file has no sound'))
  put(ref, { p: 0 })
  job = (async () => {
    const row = await store<Row | undefined>('readonly', s => s.get(ref)).catch(() => undefined)
    if (row?.heard?.v === LISTEN_VERSION && row.was === a.duration) return row.heard
    const made = await readyMade(ref); if (made) return made
    const turn = line.then(async () => { const heard = await ask<Heard>({ file: await assetBlob(ref) }, p => put(ref, { p })); void store('readwrite', s => s.put({ ref, was: a.duration, heard } satisfies Row)).catch(() => {}); return heard })
    line = turn.catch(() => {})
    return turn
  })()
  jobs.set(ref, job)
  job.then(h => put(ref, h), e => put(ref, { error: e instanceof Error ? e.message : String(e) })).finally(() => jobs.delete(ref))
  return job
}
/** Listens when nobody did yet. A file that failed is not tried again by itself. */
export const want = (ref?: string) => { if (ref && !useHeard.getState().by[ref]) void listen(ref).catch(() => {}) }
/** Puts a tempo given by hand on the music. */
export const fit = (h: Heard, bpm: number, first: number | undefined, reach: number) => ask<{ bpm: number; at: number }>({ hits: h.hits, low: h.low, bpm, first, reach })

/* ---------- the beats of a project ---------- */
export const soundOf = (p: Project): Sound => c => {
  const a = getAsset(c.asset), h = heardOf(c.asset)
  return a?.audio || a?.type === 'audio' ? { grid: gridOf(h, p.tempo?.[c.asset!]), duration: a.duration ?? h?.duration ?? 0 } : undefined
}
type Kept = { tracks: unknown; tempo: unknown; by: unknown; skip: string; beats: BeatAt[] }
const kept: (Kept | undefined)[] = []
/** Asked for on every move of a drag, so the last answers are kept: one for everything, and one without the clips that move. */
export function beatsOf(p: Project, skip: string[] = []): BeatAt[] {
  const { by } = useHeard.getState(), key = skip.join(), i = +!!key
  let last = kept[i]
  if (last?.tracks !== p.tracks || last.tempo !== p.tempo || last.by !== by || last.skip !== key) last = kept[i] = { tracks: p.tracks, tempo: p.tempo, by, skip: key, beats: projectBeats(p, soundOf(p), skip) }
  return last.beats
}
/** Waits until the sounds that can lead the beat were heard: the music, or the videos when no music has a beat. */
export async function ready(p: Project): Promise<void> {
  const all = beatClips(p).filter(b => getAsset(b.c.asset)?.audio || b.c.type === 'audio')
  for (const type of ['audio', 'video']) {
    const refs = [...new Set(all.filter(b => b.c.type === type).map(b => b.c.asset!))]
    await Promise.all(refs.map(r => listen(r).catch(() => {})))
    if (beatsOf(p).length > 1) return
  }
}
