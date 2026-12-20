// The page's side of working without internet: starts the service worker, offers new versions, and keeps the media of a project.
import { create } from 'zustand'
import { OFFLINE } from '../sw/config'
import { KEPT, SEEN, isOurs, kitKey, readKey, type Build } from '../sw/rules'
import type { Project } from '../model/types'
import { flush, useEditor } from './editor'
import { getAsset } from './library'

const BASE = import.meta.env.BASE_URL, scope = () => new URL(BASE, location.href).href
/** none: this browser or this address cannot do it. */
export const useOffline = create<{ state: 'none' | 'starting' | 'ready'; update: boolean; online: boolean }>(() => ({ state: 'none', update: false, online: typeof navigator === 'undefined' || navigator.onLine }))
let waiting: ServiceWorker | null = null, asked = false

export async function startOffline() {
  addEventListener('online', () => useOffline.setState({ online: true })); addEventListener('offline', () => useOffline.setState({ online: false }))
  const sw = navigator.serviceWorker
  if (!import.meta.env.PROD || !sw) return
  const mine = async () => (await sw.getRegistrations()).filter(r => r.scope === scope())
  if (!OFFLINE || new URLSearchParams(location.search).has('fresh')) { // ?fresh opens the site straight from the internet, in case something is wrong with the saved copy
    for (const r of await mine()) await r.unregister()
    for (const n of await caches.keys()) if (isOurs(n)) await caches.delete(n)
    localStorage.removeItem(PINS) // nothing is kept any more, and the menus must not say so
    return
  }
  if (document.readyState !== 'complete') await new Promise(ok => addEventListener('load', ok, { once: true }))
  useOffline.setState({ state: 'starting' })
  try {
    let had = !!sw.controller
    const reg = await sw.register(`${BASE}sw.js`, { updateViaCache: 'none' })
    sw.addEventListener('controllerchange', () => { if (asked) location.reload(); else if (had) useOffline.setState({ update: true }); had = true }) // the first worker of all changes nothing on the page. Later ones were accepted in another tab
    const found = (w: ServiceWorker | null) => { if (!w) return; const look = () => { if (w.state === 'installed' && reg.active) { waiting = w; useOffline.setState({ update: true }) } }; look(); w.addEventListener('statechange', look) }
    reg.addEventListener('updatefound', () => found(reg.installing))
    // a version that arrived on another day goes in before the person starts anything
    if (reg.waiting && !/^#\/?edit\//.test(location.hash) && Date.now() - Number(sessionStorage.getItem('starvault-updated') ?? 0) > 60e3) { sessionStorage.setItem('starvault-updated', String(Date.now())); waiting = reg.waiting; void update(); return }
    found(reg.waiting); found(reg.installing)
    await sw.ready
    useOffline.setState({ state: 'ready' })
    void renew().catch(e => console.warn('Some kept files could not be renewed', e))
    const look = () => { if (!document.hidden && navigator.onLine) reg.update().catch(() => {}) }
    setInterval(look, 60 * 60e3); document.addEventListener('visibilitychange', look)
  } catch (e) { console.warn('Working offline is not available here', e); useOffline.setState({ state: 'none' }) }
}
/** Changes to the new version. What is on screen is saved first. */
export async function update() {
  await flush()
  if (useEditor.getState().save === 'error') return false
  asked = true
  if (waiting && waiting.state === 'installed') waiting.postMessage('activate'); else location.reload()
  return true
}

/* ---------- the media of a project ---------- */
const PINS = 'starvault-offline'
const readPins = (): Record<string, string[]> => { try { const v = JSON.parse(localStorage.getItem(PINS) ?? '{}'); return v && typeof v === 'object' ? v : {} } catch { return {} } }
export const isKept = (id: string) => !!readPins()[id]
let listing: Promise<Build> | undefined
const list = () => (listing ??= fetch(`${BASE}offline.json`).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json() as Promise<Build> }).catch(e => { listing = undefined; throw e }))
/** Kit files a project shows, plays or lists. What the person imported is already in this browser. */
export function kitFiles(p: Project): string[] {
  const out = new Set<string>()
  for (const c of p.tracks.flatMap(t => t.clips)) { const a = c.asset?.startsWith('kit:') ? getAsset(c.asset) : undefined; if (a) for (const u of [a.src, a.thumb, a.strip]) if (u) out.add(u.slice(BASE.length)) }
  return [...out]
}
const here = async () => { const out = new Map<string, 'seen' | 'kept'>(); for (const [name, as] of [[SEEN, 'seen'], [KEPT, 'kept']] as const) for (const q of await (await caches.open(name)).keys()) out.set(q.url, as); return out }
export interface Need { path: string; bytes: number; key: string; at?: 'seen' | 'kept' }
export async function needs(p: Project): Promise<Need[]> {
  const b = await list(), has = await here()
  return kitFiles(p).flatMap(path => { const f = b.kit[path], key = f && kitKey(scope(), path, f[0]); return f ? [{ path, bytes: f[1], key, at: has.get(key) }] : [] })
}
/** Downloads what is missing and keeps it until the person says otherwise. `step` gets the bytes that are already here. */
export async function keep(p: Project, step: (bytes: number) => void, signal?: AbortSignal) {
  const all = await needs(p), miss = all.filter(n => !n.at), room = await navigator.storage?.estimate?.().catch(() => null), size = miss.reduce((n, f) => n + f.bytes, 0)
  if (room?.quota && room.quota - (room.usage ?? 0) < size * 1.1) throw new Error('full')
  const seen = await caches.open(SEEN), kept = await caches.open(KEPT)
  let done = all.reduce((n, f) => n + (f.at ? f.bytes : 0), 0)
  step(done)
  for (const f of all) {
    signal?.throwIfAborted()
    if (f.at === 'kept') continue
    const had = f.at && (await seen.match(f.key))
    if (had) { await kept.put(f.key, had); await seen.delete(f.key); continue }
    const r = await fetch(f.key, { signal })
    if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`)
    const count = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({ transform(x, c) { done += x.length; step(done); c.enqueue(x) } })
    await kept.put(f.key, new Response(r.body.pipeThrough(count), { headers: { 'Content-Type': r.headers.get('Content-Type') ?? '', 'Content-Length': String(f.bytes) } }))
  }
  localStorage.setItem(PINS, JSON.stringify({ ...readPins(), [p.id]: all.map(n => n.path) }))
}
/** A new version can bring new files for the same pictures and clips, and the worker drops the old ones. Those that somebody asked to keep are downloaded again. */
async function renew() {
  const paths = new Set(Object.values(readPins()).flat())
  if (!paths.size || !navigator.onLine) return
  const b = await list(), kept = await caches.open(KEPT)
  for (const path of paths) {
    const f = b.kit[path], key = f && kitKey(scope(), path, f[0])
    if (!key || (await kept.match(key))) continue
    const r = await fetch(key)
    if (r.ok) await kept.put(key, r)
  }
}
/** Stops keeping the media of a project. Files that another kept project needs stay. */
export async function letGo(id: string) {
  const { [id]: mine, ...rest } = readPins()
  if (!mine) return
  localStorage.setItem(PINS, JSON.stringify(rest))
  const still = new Set(Object.values(rest).flat()), kept = await caches.open(KEPT)
  for (const q of await kept.keys()) if (!still.has(readKey(scope(), q.url).path)) await kept.delete(q)
}
export async function kitSpace() {
  const b = await list(), sum = { seen: 0, kept: 0 }
  for (const [key, as] of await here()) sum[as] += b.kit[readKey(scope(), key).path]?.[1] ?? 0
  return sum
}
export const forgetSeen = () => caches.delete(SEEN)

// projects need the space more than downloads that can be repeated
useEditor.subscribe((s, was) => {
  if (s.save !== 'error' || was.save === 'error' || useOffline.getState().state === 'none') return
  void kitSpace().then(async k => { if (k.seen) { await forgetSeen(); await flush() } }).catch(() => {})
})
