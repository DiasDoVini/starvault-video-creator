// What the service worker decides, kept apart from the worker itself so it can be tested. The address diasdovini.github.io is shared with
// other projects, so everything here only ever touches this site's folder and caches that carry its name.
export const APP = 'starvault-video-creator'
/** path -> revision for the files of the site itself, path -> [revision, bytes] for the official kit. Paths are relative to the site. */
export interface Build { version: string; shell: Record<string, string>; kit: Record<string, [rev: string, bytes: number]> }
export const shellCache = (version: string) => `${APP}:shell:${version}`
export const isShell = (name: string) => name.startsWith(`${APP}:shell:`)
/** Kit files saved as they are used, up to a limit, and kit files a person asked to keep. */
export const SEEN = `${APP}:kit`, KEPT = `${APP}:kit-kept`
/** The speech engine and its models, kept by src/captions/models.ts for those who asked for captions. Versions of the site do not touch it. */
export const SPEECH = 'starvault-video-speech'
export const isOurs = (name: string) => name.startsWith(`${APP}:`)
/** Where a kit file is in the caches. The revision is part of the address, so a file that changed is never mistaken for the new one. */
export const kitKey = (scope: string, path: string, rev: string) => `${scope}${path}?v=${rev}`
export const readKey = (scope: string, key: string): { path: string; rev: string } => { const [path, rev = ''] = key.slice(scope.length).split('?v='); return { path, rev } }

export type Route = { to: 'shell' | 'kit'; path: string } | { to: 'list' } | null
/** Who answers a request. null leaves it to the network, as if there were no worker. */
export function route(b: Build, scope: string, q: { url: string; method: string; mode: string }): Route {
  if (q.method !== 'GET' || !q.url.startsWith(scope)) return null
  const u = new URL(q.url), path = decodeURIComponent(u.pathname.slice(new URL(scope).pathname.length))
  if (path.startsWith('mcp/') || path === 'sw.js' || u.searchParams.has('fresh')) return null
  if (q.mode === 'navigate') return path === '' || path === 'index.html' ? { to: 'shell', path: 'index.html' } : null
  if (u.searchParams.has('v')) return null // the page downloading a file to keep
  if (path === 'offline.json') return { to: 'list' }
  if (b.shell[path] || path.startsWith('assets/')) return { to: 'shell', path }
  return b.kit[path] ? { to: 'kit', path } : null
}

/** Reads a Range header. null: not one we can answer in one piece, so the whole file goes. 'bad': past the end. */
export function readRange(header: string | null, size: number): { start: number; end: number } | 'bad' | null {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? '')
  if (!m || (!m[1] && !m[2])) return null
  if (!m[1]) return +m[2] && size ? { start: Math.max(0, size - +m[2]), end: size - 1 } : 'bad'
  const start = +m[1], end = m[2] ? Math.min(+m[2], size - 1) : size - 1
  return start >= size ? 'bad' : end < start ? null : { start, end }
}
/** Players ask for pieces of a video and refuse a whole file in return. */
export function piece(file: Blob, header: string | null, type: string): Response {
  const r = readRange(header, file.size), base = { 'Content-Type': type, 'Accept-Ranges': 'bytes' }
  if (r === 'bad') return new Response(null, { status: 416, headers: { ...base, 'Content-Range': `bytes */${file.size}` } })
  if (!r) return new Response(file, { headers: { ...base, 'Content-Length': String(file.size) } })
  return new Response(file.slice(r.start, r.end + 1, type), { status: 206, statusText: 'Partial Content', headers: { ...base, 'Content-Length': String(r.end - r.start + 1), 'Content-Range': `bytes ${r.start}-${r.end}/${file.size}` } })
}

/** How much the files saved by themselves may take: never much of what is left, because projects need that space more. */
export const seenLimit = (free: number) => Math.min(500e6, Math.max(40e6, free * 0.2))
/** The least recently used files that have to go to fit the limit. */
export function tooMuch(files: { path: string; bytes: number; at: number }[], limit: number): string[] {
  let total = files.reduce((n, f) => n + f.bytes, 0)
  const out: string[] = []
  for (const f of [...files].sort((a, b) => a.at - b.at)) { if (total <= limit) break; out.push(f.path); total -= f.bytes }
  return out
}
/** Shells to erase when a version starts: all but itself and the one before, which an open tab may still be using. `names` comes oldest first.
 * `ran` are the ones that were really used: a version that was downloaded and replaced before anybody accepted it is of no use to a tab. */
export const oldShells = (names: string[], version: string, ran: string[] = names) => { const others = names.filter(n => isShell(n) && n !== shellCache(version)), keep = others.filter(n => ran.includes(n)).at(-1) ?? others.at(-1); return others.filter(n => n !== keep) }
