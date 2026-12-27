import { tr } from '../i18n'
import { create } from 'zustand'
import { uid } from '../model/ops'
import { knowPortraits } from '../model/tactics'
import type { Asset, Hero, Project } from '../model/types'
import { db, type MediaRow } from './db'

export const KIT = `${import.meta.env.BASE_URL}kit/`
interface Library { kit: Asset[]; heroes: Hero[]; user: Asset[]; ready: boolean; error: string }
export const useLibrary = create<Library>(() => ({ kit: [], heroes: [], user: [], ready: false, error: '' }))

const kitById = new Map<string, Asset>(), userById = new Map<string, Asset>()
const blobs = new Map<string, Blob>(), urls = new Map<string, string>()
const urlFor = (key: string, blob?: Blob) => { if (!blob) return undefined; let u = urls.get(key); if (!u) urls.set(key, (u = URL.createObjectURL(blob))); return u }

function register(row: MediaRow): Asset {
  const a: Asset = { ...row.asset, id: row.id, src: urlFor(row.id, row.blob)!, thumb: urlFor(`${row.id}/thumb`, row.thumb), strip: urlFor(`${row.id}/strip`, row.strip) }
  blobs.set(row.id, row.blob); userById.set(row.id, a)
  return a
}
let loading: Promise<void> | undefined
export const loadLibrary = () => (loading ??= (async () => {
  const [kit, rows] = await Promise.allSettled([fetch(`${KIT}manifest.json`).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json() as Promise<{ heroes: Hero[]; assets: Asset[] }> }), db.media()])
  const errors = [kit, rows].flatMap(r => (r.status === 'rejected' ? [String(r.reason?.message ?? r.reason)] : []))
  const assets = kit.status === 'fulfilled' ? kit.value.assets.map(a => ({ ...a, src: KIT + a.src, thumb: a.thumb && KIT + a.thumb, strip: a.strip && KIT + a.strip })) : []
  assets.forEach(a => [a.id, ...(a.was ?? [])].forEach(id => kitById.set(id, a)))
  const user = rows.status === 'fulfilled' ? rows.value.sort((a, b) => b.added - a.added).map(register) : []
  mediaRead = rows.status === 'fulfilled'
  knowPortraits(hero => assets.some(a => a.id === `portrait-${hero}`))
  useLibrary.setState({ kit: assets, heroes: kit.status === 'fulfilled' ? kit.value.heroes : [], user, ready: true, error: errors.join('; ') })
})())
let mediaRead = false
/** Files of a project that are not in this browser. Throws when the browser could not say which ones there are. */
export function lostMedia(p: Project): number {
  if (!mediaRead) throw new Error(tr('your imported files could not be read. Reload the page', 'não foi possível ler seus arquivos importados. Recarregue a página'))
  return usedMedia(p).filter(id => !blobs.has(id)).length
}

/** Looks up 'kit:<id>' or 'user:<id>'. */
export function getAsset(ref?: string): Asset | undefined {
  if (!ref) return
  const i = ref.indexOf(':'), id = ref.slice(i + 1)
  return ref.slice(0, i) === 'kit' ? kitById.get(id) : userById.get(id)
}
export const refOf = (a: Asset) => `${a.cat === 'user' ? 'user' : 'kit'}:${a.id}`

const fetched = new Map<string, Promise<Blob>>()
/** The whole file. Kit files are downloaded once and kept for the session. */
export function assetBlob(ref: string): Promise<Blob> {
  const a = getAsset(ref)
  if (!a) return Promise.reject(new Error(`Missing media: ${ref}`))
  const own = blobs.get(a.id)
  if (own && ref.startsWith('user:')) return Promise.resolve(own)
  let p = fetched.get(ref)
  if (!p) {
    p = fetch(a.src).then(r => { if (!r.ok) throw new Error(`Could not download ${a.name} (HTTP ${r.status})`); return r.blob() })
    fetched.set(ref, p)
    p.catch(() => fetched.delete(ref))
    if (fetched.size > 24) fetched.delete(fetched.keys().next().value!)
  }
  return p
}

const toBlob = (c: OffscreenCanvas, quality = 0.8) => c.convertToBlob({ type: 'image/webp', quality })
async function describe(file: Blob, type: Asset['type']): Promise<{ meta: Partial<Asset>; thumb?: Blob; strip?: Blob }> {
  if (type === 'image') {
    const bmp = await createImageBitmap(file), k = Math.min(1, 320 / Math.max(bmp.width, bmp.height)), c = new OffscreenCanvas(Math.max(1, bmp.width * k), Math.max(1, bmp.height * k))
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
    return { meta: { w: bmp.width, h: bmp.height, alpha: true }, thumb: await toBlob(c) }
  }
  const { ALL_FORMATS, AudioBufferSink, BlobSource, Input, VideoSampleSink } = await import('mediabunny')
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS })
  try {
    const duration = await input.computeDuration(), audio = await input.getPrimaryAudioTrack(), meta: Partial<Asset> = { duration, audio: !!audio }
    if (type === 'audio') {
      if (!audio || !(await audio.canDecode())) throw new Error('This browser cannot decode that audio')
      // loudness outline, good enough for the timeline; long files are sampled
      const n = Math.min(2400, Math.max(40, Math.round(duration * 8))), peaks: number[] = []
      for await (const w of new AudioBufferSink(audio).buffersAtTimestamps(Array.from({ length: n }, (_, i) => (i / n) * duration))) {
        const d = w?.buffer.getChannelData(0); let m = 0
        if (d) for (let i = 0; i < d.length; i += 4) m = Math.max(m, Math.abs(d[i]))
        peaks.push(Math.round(m * 100) / 100)
      }
      return { meta: { ...meta, peaks } }
    }
    const video = await input.getPrimaryVideoTrack()
    if (!video) throw new Error('No video track in this file')
    if (!(await video.canDecode())) throw new Error('This browser cannot decode that video. Convert it to H.264 MP4 and try again')
    const strip = new OffscreenCanvas(1600, 90), thumb = new OffscreenCanvas(320, 180), sc = strip.getContext('2d')!, tc = thumb.getContext('2d')!
    const first = Math.max(0, await video.getFirstTimestamp()), stamps = Array.from({ length: 10 }, (_, i) => first + ((i + 0.5) / 10) * (duration - first))
    let i = 0, w = 0, h = 0
    for await (const s of new VideoSampleSink(video).samplesAtTimestamps(stamps)) {
      if (s) {
        w = s.displayWidth; h = s.displayHeight
        const place = (c: OffscreenCanvasRenderingContext2D, x: number, bw: number, bh: number) => { const k = Math.max(bw / w, bh / h); c.save(); c.beginPath(); c.rect(x, 0, bw, bh); c.clip(); s.draw(c, x + (bw - w * k) / 2, (bh - h * k) / 2, w * k, h * k); c.restore() }
        place(sc, i * 160, 160, 90)
        if (i === 4) place(tc, 0, 320, 180)
        s.close()
      }
      i++
    }
    if (!w) throw new Error('No frame could be read from this video')
    return { meta: { ...meta, w, h }, thumb: await toBlob(thumb), strip: await toBlob(strip, 0.6) }
  } finally { input.dispose() }
}

export const mediaType = (f: { type: string; name?: string }): Asset['type'] | null => {
  const m = f.type.split('/')[0]
  if (m === 'image' || m === 'video' || m === 'audio') return m
  const e = /\.(\w+)$/.exec(f.name ?? '')?.[1]?.toLowerCase() ?? ''
  return /^(mp4|mov|webm|mkv|m4v)$/.test(e) ? 'video' : /^(mp3|wav|m4a|ogg|flac|aac)$/.test(e) ? 'audio' : /^(png|jpe?g|webp|gif|avif|svg)$/.test(e) ? 'image' : null
}
export async function importMedia(file: Blob, name: string, keepId?: string): Promise<Asset> {
  const type = mediaType({ type: file.type, name })
  if (!type) throw new Error(`${name}: this is not an image, video or audio file`)
  const { meta, thumb, strip } = await describe(file, type)
  const id = keepId ?? uid('m'), asset: Asset = { id, type, cat: 'user', name: name.replace(/\.\w+$/, ''), heroes: [], tags: [], src: '', ...meta }
  const row: MediaRow = { id, asset, blob: file, thumb, strip, added: Date.now() }
  await db.saveMedia(row)
  lent.delete(id)
  void navigator.storage?.persist?.()
  const a = register(row)
  useLibrary.setState(s => ({ user: [a, ...s.user.filter(x => x.id !== id)] }))
  return a
}
/* Pictures of a scene that is only being looked at. They can be drawn, but are not saved or listed until importMedia keeps them. */
const lent = new Map<string, { users: number; ready: Promise<void> }>()
export const isHere = (id: string) => userById.has(id) && !lent.has(id)
export async function lendMedia(id: string, name: string, blob: Blob) {
  if (isHere(id)) return
  const l = lent.get(id) ?? { users: 0, ready: describe(blob, 'image').then(({ meta, thumb }) => { if (lent.has(id)) register({ id, asset: { id, type: 'image', cat: 'user', name, heroes: [], tags: [], src: '', ...meta }, blob, thumb, added: 0 }) }) }
  l.users++; lent.set(id, l)
  await l.ready.catch(e => { lent.delete(id); throw e })
}
export function takeBack(id: string) { const l = lent.get(id); if (l && !--l.users) { lent.delete(id); forget(id) } }
/** Puts back media from a backup, with the details they already had. What is here stays as it is. Returns how many were new. */
export async function adoptMedia(rows: MediaRow[]): Promise<number> {
  const fresh = new Set<string>()
  for (const r of rows) if (!isHere(r.id) && !fresh.has(r.id)) { await db.saveMedia(r); fresh.add(r.id) }
  // read back, so nothing depends on the backup file staying where it was
  const added = fresh.size ? (await db.media()).filter(r => fresh.has(r.id)).map(register) : []
  useLibrary.setState(s => ({ user: [...added, ...s.user] }))
  return added.length
}
/** Told when a file of the person is gone, to drop what was made from it. */
export const onForget = new Set<(ref: string) => void>()
function forget(id: string) {
  for (const fn of onForget) fn(`user:${id}`)
  userById.delete(id); blobs.delete(id)
  for (const k of [id, `${id}/thumb`, `${id}/strip`]) { const u = urls.get(k); if (u) URL.revokeObjectURL(u); urls.delete(k) }
}
export async function deleteMedia(id: string) {
  await db.deleteMedia(id)
  forget(id)
  useLibrary.setState(s => ({ user: s.user.filter(a => a.id !== id) }))
}
export const usedMedia = (p: Project) => [...new Set(p.tracks.flatMap(t => t.clips).flatMap(c => (c.asset?.startsWith('user:') ? [c.asset.slice(5)] : [])))]

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
export function searchAssets(list: Asset[], q: { query?: string; type?: string; cat?: string; hero?: string }) {
  const words = fold(q.query ?? '').split(/\s+/).filter(Boolean)
  return list.filter(a => {
    if (q.type && a.type !== q.type) return false
    if (q.cat && a.cat !== q.cat) return false
    if (q.hero && !a.heroes.includes(q.hero)) return false
    const hay = fold([a.name, a.namePt ?? '', a.id, a.cat, ...a.tags, ...a.heroes, a.item?.text ?? '', a.item?.textPt ?? ''].join(' '))
    return words.every(w => hay.includes(w))
  })
}

/* ---------- project files: one file with the project and the media it uses ---------- */
const MAGIC = 'SVPROJ1\n'
/** The file only points to the media, which stay on disk until it is written. `mark` goes first, so the start of the file says what it is. */
export async function packProject(p: Project, mark: object = {}): Promise<Blob> {
  const media = usedMedia(p).flatMap(id => { const a = userById.get(id), b = blobs.get(id); return a && b ? [{ id, name: a.name, type: b.type, size: b.size, blob: b }] : [] })
  const head = new TextEncoder().encode(JSON.stringify({ ...mark, project: p, media: media.map(({ blob: _, ...m }) => m) }))
  const len = new DataView(new ArrayBuffer(4)); len.setUint32(0, head.length)
  return new Blob([MAGIC, len.buffer, head, ...media.map(m => m.blob)], { type: 'application/octet-stream' })
}
export async function unpackProject(file: Blob): Promise<unknown> {
  const start = MAGIC.length
  if ((await file.slice(0, start).text()) !== MAGIC) return JSON.parse(await file.text())
  const n = new DataView(await file.slice(start, start + 4).arrayBuffer()).getUint32(0)
  const { project, media } = JSON.parse(await file.slice(start + 4, start + 4 + n).text()) as { project: unknown; media: { id: string; name: string; type: string; size: number }[] }
  let at = start + 4 + n
  for (const m of media) {
    const part = file.slice(at, at + m.size, m.type); at += m.size
    if (/^[\w-]+$/.test(m.id) && !isHere(m.id)) await importMedia(new Blob([await part.arrayBuffer()], { type: m.type }), m.name, m.id)
  }
  return project
}
