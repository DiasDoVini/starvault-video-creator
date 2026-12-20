// Safety copies: how the files are called, which ones are ours, how many stay, and the single file that holds everything.
import type { Asset } from './types'

/* ---------- copies in a folder ---------- */
export interface Copy { name: string; at: number }
/** What is known about the copies of one project. `base` is the name it had, `seen` the state of the project that was copied. */
export interface Copied { file: string; base: string; seen: string; at: number; size: number; /** Files of the project that were missing in this copy. */ lost?: number; older: Copy[] }
const END = '.starvault'
/** The project name as a file name that every system accepts. */
export function safeName(name: string): string {
  const s = name.replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80).replace(/[. ]+$/, '')
  return !s || s.startsWith('.') ? `starvault${s}` : /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(s) ? `${s} project` : s
}
export const copyFile = (base: string, n = 1) => `${base}${n > 1 ? ` ${n}` : ''}${END}`
const two = (n: number) => String(n).padStart(2, '0')
export const olderFile = (base: string, at: number, n = 1) => { const d = new Date(at); return copyFile(`${base}, ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}h${two(d.getMinutes())}`, n) }

/** Written at the start of every automatic copy. It is what allows a later copy to replace the file. */
export const markOf = (project: string, at: number) => ({ copy: { project, at } })
/** Reads the mark from the first bytes of a file. Files a person saved, or that are something else, have none. */
export async function readMark(file: Blob): Promise<{ project: string; at: number } | null> {
  const s = await file.slice(0, 200).text(), m = /^SVPROJ1\n/.test(s) ? /^[^{]*\{"copy":\{"project":"([\w-]{1,64})","at":(\d{1,16})\}/.exec(s.slice(8)) : null
  return m && { project: m[1], at: +m[2] }
}
/** Older copies are kept this far apart, so three of them go back further than a few minutes. */
export const APART = 30 * 60e3
export const keepOlder = (size: number) => (size > 500e6 ? 1 : 3)
/** Which older copies can go. The last one of each day is worth more than several of the same day. */
export function thin(older: Copy[], keep: number): Copy[] {
  const left = [...older].sort((a, b) => b.at - a.at), day = (c: Copy) => new Date(c.at).toDateString(), last = left.filter((c, i) => !i || day(left[i - 1]) !== day(c))
  const stay = new Set([...last, ...left.filter(c => !last.includes(c))].slice(0, keep))
  return left.filter(c => !stay.has(c))
}
/** Seconds between copies while somebody is editing. Big files wait longer. */
export const spacing = (size: number) => Math.min(900, Math.max(60, size / 2e6)) * 1000

/* ---------- reminding ---------- */
/** Minutes of real editing after which a project with no copy anywhere is worth a reminder. */
export const REMIND = 10
/** Time spent since the last change counts while it is short. A pause for lunch does not. */
export const worked = (since: number) => (since > 0 ? Math.min(since, 30e3) / 1000 : 0)

/* ---------- everything in one file ---------- */
export const BACKUP = 'SVBACK1\n'
interface Part { size: number; type: string }
export interface BackupMedia { id: string; asset: Asset; added: number; blob: Blob; thumb?: Blob; strip?: Blob }
export interface Backup { made: number; brand: unknown; projects: { project: unknown; cover?: Blob }[]; media: BackupMedia[]; /** Scenes the person made, each one a whole .starscene file. */ scenes?: { file: Blob; cover?: Blob }[] }
const part = (b?: Blob): Part | undefined => b && { size: b.size, type: b.type }
/** Only the index is written in memory. The media are pieces that the browser reads from disk when the file is saved. */
export function packBackup(b: Backup): Blob {
  const blobs: Blob[] = [], put = (x?: Blob) => { if (x) blobs.push(x); return part(x) }
  const index = { v: 1, made: b.made, brand: b.brand, projects: b.projects.map(p => ({ project: p.project, cover: put(p.cover) })), media: b.media.map(m => ({ id: m.id, asset: { ...m.asset, src: '', thumb: undefined, strip: undefined }, added: m.added, blob: put(m.blob), thumb: put(m.thumb), strip: put(m.strip) })), ...(b.scenes?.length && { scenes: b.scenes.map(s => ({ file: put(s.file), cover: put(s.cover) })) }) }
  const head = new TextEncoder().encode(JSON.stringify(index)), len = new DataView(new ArrayBuffer(4)); len.setUint32(0, head.length)
  return new Blob([BACKUP, len.buffer, head, ...blobs], { type: 'application/octet-stream' })
}
export const isBackup = async (f: Blob) => (await f.slice(0, BACKUP.length).text()) === BACKUP

const num = (v: unknown, max = 1e7) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : undefined)
/** Media details from a file are data from outside: only known fields with sane values get in. */
function readAsset(id: string, raw: unknown): Asset | null {
  const a = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  if (a.type !== 'image' && a.type !== 'video' && a.type !== 'audio') return null
  const out: Asset = { id, type: a.type, cat: 'user', name: String(a.name ?? id).slice(0, 200), heroes: [], tags: [], src: '' }
  for (const k of ['w', 'h', 'duration'] as const) { const v = num(a[k]); if (v !== undefined) out[k] = v }
  for (const k of ['audio', 'alpha'] as const) if (typeof a[k] === 'boolean') out[k] = a[k]
  if (Array.isArray(a.peaks)) out.peaks = a.peaks.slice(0, 5000).map(x => Math.min(1, num(x) ?? 0))
  return out
}
/** Opens the file without loading the media. A file that was cut short is refused before anything is added. */
export async function readBackup(file: Blob): Promise<Backup> {
  const at = BACKUP.length, bad = () => new Error('this backup file is incomplete or damaged')
  if (!(await isBackup(file)) || file.size < at + 4) throw bad()
  const n = new DataView(await file.slice(at, at + 4).arrayBuffer()).getUint32(0)
  let pos = at + 4 + n, index: Record<string, unknown>
  try { index = JSON.parse(await file.slice(at + 4, pos).text()) } catch { throw bad() }
  const take = (p: unknown): Blob | undefined => { if (!p) return; const { size, type } = p as Part; if (!Number.isInteger(size) || size < 0 || pos + size > file.size) throw bad(); const b = file.slice(pos, pos + size, String(type ?? '')); pos += size; return b }
  const rows = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]).filter(x => x && typeof x === 'object') : [])
  const projects = rows(index.projects).map(p => ({ project: p.project, cover: take(p.cover) }))
  // a playlist would make the browser fetch what it points to, and nothing in a backup may reach for the internet
  const safe = async (b: Blob) => /^(image|video|audio)\/(?!.*(mpegurl|dash|scpls|xspf))[\w.+-]+$/i.test(b.type) && !/^\ufeff?\s*(#EXTM3U|<\?xml|<MPD|\[playlist)/i.test(await b.slice(0, 256).text()) // an SVG picture stays: inside <img> it loads nothing
  const media = rows(index.media).flatMap((m): BackupMedia[] => {
    const blob = take(m.blob), thumb = take(m.thumb), strip = take(m.strip), id = String(m.id), asset = /^[\w-]{1,64}$/.test(id) ? readAsset(id, m.asset) : null
    return blob && asset ? [{ id, asset, added: num(m.added, 1e14) ?? 0, blob, thumb, strip }] : []
  })
  const scenes = rows(index.scenes).slice(0, 2000).flatMap(s => { const file = take(s.file), cover = take(s.cover); return file ? [{ file, cover }] : [] })
  const good = await Promise.all(media.map(async m => ((await safe(m.blob)) || (m.blob.type === 'image/svg+xml' && m.asset.type === 'image')) && [m.thumb, m.strip].every(t => !t || /^image\/(webp|png|jpeg)$/.test(t.type))))
  return { made: num(index.made, 1e14) ?? 0, brand: index.brand, projects, media: media.filter((_, i) => good[i]), scenes }
}
