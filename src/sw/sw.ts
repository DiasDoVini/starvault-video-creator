// The service worker. It keeps the site itself, and the kit files that were used, so the editor opens without internet.
// plugin.ts bundles it at build time, with the list of files of that build. The decisions are in rules.ts.
import { KEPT, SEEN, SPEECH, isShell, kitKey, oldShells, piece, readKey, readRange, route, seenLimit, shellCache, tooMuch, type Build } from './rules'

declare const BUILD: Build
interface Later extends Event { waitUntil(p: Promise<unknown>): void }
interface Fetching extends Later { request: Request; respondWith(r: Promise<Response>): void }
const sw = self as unknown as { registration: { scope: string }; skipWaiting(): Promise<void>; clients: { claim(): Promise<void> }; addEventListener<E extends Event>(type: string, fn: (e: E) => void): void }
const scope = sw.registration.scope, keyOf = (path: string) => kitKey(scope, path, BUILD.kit[path][0])
const hex = async (b: ArrayBuffer) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map(x => x.toString(16).padStart(2, '0')).join('')
const shells = async () => (await caches.keys()).filter(isShell)

/** Left in the shell of a version when it starts to answer. */
const RAN = `${scope}.ran`

sw.addEventListener<Later>('install', e => e.waitUntil((async () => {
  const mine = shellCache(BUILD.version), known = await caches.has(mine), cache = await caches.open(mine), older = await shells()
  // all or nothing: if any file is missing or still from the version before, this worker is dropped and the browser tries again later
  await Promise.all(Object.entries(BUILD.shell).map(async ([path, rev]) => {
    const key = scope + path
    if (path.startsWith('assets/')) for (const name of older) { const had = await (await caches.open(name)).match(key); if (had) return cache.put(key, had) } // the name of these files changes with their content
    const r = await fetch(`${key}?v=${rev}`, { cache: 'reload' })
    if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`)
    const body = await r.arrayBuffer()
    if (!(await hex(body)).startsWith(rev)) throw new Error(`${path} is not the one of this version yet`)
    await cache.put(key, new Response(body, { headers: { 'Content-Type': r.headers.get('Content-Type') ?? '' } }))
  })).catch(async err => { if (!known) await caches.delete(mine); throw err })
})()))

sw.addEventListener<Later>('activate', e => e.waitUntil((async () => {
  const names = await shells(), ran: string[] = []
  for (const n of names) if (await (await caches.open(n)).match(RAN)) ran.push(n)
  for (const name of oldShells(names, BUILD.version, ran)) await caches.delete(name)
  await (await caches.open(shellCache(BUILD.version))).put(RAN, new Response(''))
  for (const name of [SEEN, KEPT]) {
    const cache = await caches.open(name)
    for (const q of await cache.keys()) { const { path, rev } = readKey(scope, q.url); if (q.url !== USED && BUILD.kit[path]?.[0] !== rev) await cache.delete(q) }
  }
  await sw.clients.claim()
})()))

// the page decides when to change versions, so nobody loses what is on screen
sw.addEventListener<MessageEvent & Later>('message', e => { if (e.data === 'activate') e.waitUntil(sw.skipWaiting()) })

sw.addEventListener<Fetching>('fetch', e => {
  const r = route(BUILD, scope, e.request)
  if (!r) return
  e.respondWith(r.to === 'list' ? Promise.resolve(Response.json(BUILD)) : r.to === 'shell' ? fromShell(e, r.path) : fromKit(e, r.path))
})

async function fromShell(e: Fetching, path: string): Promise<Response> {
  const key = scope + path, now = await (await caches.open(shellCache(BUILD.version))).match(key)
  if (now) return now
  for (const name of await shells()) { const r = await (await caches.open(name)).match(key); if (r) return r } // a tab still on the version before
  return (await caches.match(key, { cacheName: SPEECH })) ?? fetch(e.request)
}

/* ---------- the kit ---------- */
/** When each saved file was last used. It lives in the cache next to them. */
const USED = `${scope}kit/.used`
let used: Promise<Record<string, number>> | undefined, writing = false
const readUsed = (): Promise<Record<string, number>> => (used ??= caches.open(SEEN).then(c => c.match(USED)).then(async (r): Promise<Record<string, number>> => (r ? await r.json() : {})).catch((): Record<string, number> => ({})))
async function touch(path: string) {
  const u = await readUsed(), first = !u[path]
  u[path] = Date.now()
  if (writing && !first) return
  writing = true
  await (await caches.open(SEEN)).put(USED, Response.json(u)).catch(() => {})
  setTimeout(() => { writing = false }, 5000)
}
async function trim(limit?: number) {
  const cache = await caches.open(SEEN), u = await readUsed(), files = (await cache.keys()).filter(q => q.url !== USED).map(q => { const { path } = readKey(scope, q.url); return { path, bytes: BUILD.kit[path]?.[1] ?? 0, at: u[path] ?? 0 } })
  if (limit === undefined) { const s = await navigator.storage?.estimate?.().catch(() => null); limit = seenLimit(s?.quota ? s.quota - (s.usage ?? 0) + files.reduce((n, f) => n + f.bytes, 0) : 1e9) }
  for (const path of tooMuch(files, limit)) { await cache.delete(keyOf(path)); opened.delete(path); delete u[path] }
}
async function save(path: string, r: Response) {
  const told = r.headers.get('Content-Length')
  if (told && !r.headers.get('Content-Encoding') && +told !== BUILD.kit[path][1]) { void r.body?.cancel(); return } // not the file of this version
  try { await (await caches.open(SEEN)).put(keyOf(path), r); await touch(path); await trim() } catch (e) { if ((e as Error).name === 'QuotaExceededError') await trim(0) } // out of space: what people make comes first. Anything else is a download that stopped
}
/** Files already open for reading, so that moving around a video does not read it whole every time. */
const opened = new Map<string, { file: Promise<Blob>; type: string }>(), filling = new Set<string>()

async function fromKit(e: Fetching, path: string): Promise<Response> {
  const range = e.request.headers.get('Range'), key = keyOf(path), bytes = BUILD.kit[path][1]
  const hit = (await (await caches.open(KEPT)).match(key)) ?? (await (await caches.open(SEEN)).match(key))
  if (hit) {
    e.waitUntil(touch(path))
    if (!range) return hit
    let o = opened.get(path)
    if (!o) { opened.set(path, (o = { file: hit.blob(), type: hit.headers.get('Content-Type') ?? 'video/mp4' })); if (opened.size > 6) opened.delete(opened.keys().next().value!) }
    return o.file.then(f => piece(f, range, o.type), () => { opened.delete(path); return fetch(e.request) })
  }
  if (!range) { const r = await fetch(e.request); if (r.status === 200) e.waitUntil(save(path, r.clone())); return r }
  // A player that starts from the beginning will most likely want it all, so it is downloaded once, for the player and for later
  const want = readRange(range, bytes), saving = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData
  if (!want || want === 'bad' || want.start > 0 || want.end < bytes - 1 || saving || filling.has(path) || filling.size > 1) return fetch(e.request)
  const r = await fetch(scope + path)
  if (r.status !== 200 || !r.body || +(r.headers.get('Content-Length') ?? bytes) !== bytes) { void r.body?.cancel(); return fetch(e.request) }
  const [play, keep] = r.body.tee(), type = r.headers.get('Content-Type') ?? 'video/mp4', headers = { 'Content-Type': type, 'Content-Length': String(bytes), 'Accept-Ranges': 'bytes' }
  filling.add(path); e.waitUntil(save(path, new Response(keep, { headers })).finally(() => filling.delete(path)))
  return new Response(play, { status: 206, statusText: 'Partial Content', headers: { ...headers, 'Content-Range': `bytes 0-${bytes - 1}/${bytes}` } })
}
