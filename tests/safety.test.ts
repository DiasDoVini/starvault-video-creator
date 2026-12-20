import { describe, expect, it } from 'vitest'
import { APART, copyFile, isBackup, keepOlder, markOf, olderFile, packBackup, readBackup, readMark, safeName, spacing, thin, worked } from '../src/model/backup'
import { KEPT, SEEN, isOurs, kitKey, oldShells, piece, readKey, readRange, route, seenLimit, shellCache, tooMuch, type Build } from '../src/sw/rules'

const scope = 'https://diasdovini.github.io/starvault-video-creator/', b: Build = { version: 'v2', shell: { 'index.html': 'a', 'kit/manifest.json': 'b' }, kit: { 'kit/video/x.mp4': ['r1', 1000], 'kit/img/y.webp': ['r2', 10] } }
const to = (path: string, mode = 'no-cors', method = 'GET') => route(b, scope, { url: path.startsWith('http') ? path : scope + path, mode, method })

describe('the service worker', () => {
  it('answers only for this site', () => {
    expect(to('', 'navigate')).toEqual({ to: 'shell', path: 'index.html' }); expect(to('?utm=1', 'navigate')).toEqual({ to: 'shell', path: 'index.html' })
    expect(to('assets/index-old.js')).toEqual({ to: 'shell', path: 'assets/index-old.js' }); expect(to('kit/manifest.json')).toEqual({ to: 'shell', path: 'kit/manifest.json' }); expect(to('kit/video/x.mp4')).toEqual({ to: 'kit', path: 'kit/video/x.mp4' }); expect(to('offline.json')).toEqual({ to: 'list' })
    for (const url of ['https://diasdovini.github.io/starvault-matriz/', 'https://diasdovini.github.io/', 'http://127.0.0.1:48990/file/1', 'mcp/starvault-mcp.mjs', 'mcp/info.json', 'sw.js', 'kit/video/x.mp4?v=r1', 'kit/nothing.png']) expect(to(url), url).toBeNull()
    expect(to('?fresh', 'navigate')).toBeNull(); expect(to('kit/LICENSE.txt', 'navigate')).toBeNull(); expect(to('kit/video/x.mp4', 'cors', 'POST')).toBeNull()
  })
  it('gives players the piece they ask for', async () => {
    const f = new Blob(['0123456789']), get = async (h: string | null) => { const r = piece(f, h, 'video/mp4'); return [r.status, r.headers.get('Content-Range'), r.headers.get('Content-Length'), await r.text()] }
    expect(await get('bytes=0-')).toEqual([206, 'bytes 0-9/10', '10', '0123456789']); expect(await get('bytes=0-1')).toEqual([206, 'bytes 0-1/10', '2', '01']); expect(await get('bytes=4-99')).toEqual([206, 'bytes 4-9/10', '6', '456789']); expect(await get('bytes=-3')).toEqual([206, 'bytes 7-9/10', '3', '789'])
    expect((await get('bytes=10-')).slice(0, 2)).toEqual([416, 'bytes */10']); expect((await get(null))[0]).toBe(200); expect((await get('bytes=0-1,4-5'))[0]).toBe(200); expect(readRange('bytes=5-2', 10)).toBeNull(); expect(readRange('bytes=-0', 10)).toBe('bad')
  })
  it('erases only its own old caches, and keeps the version an open tab may use', () => {
    expect(oldShells([shellCache('v0'), 'starvault-matriz:x', shellCache('v1'), SEEN, shellCache('v2')], 'v2')).toEqual([shellCache('v0')])
    expect([SEEN, KEPT, shellCache('v')].every(isOurs)).toBe(true); expect(['starvault-matriz:kit', 'workbox'].some(isOurs)).toBe(false)
  })
  it('drops the files used longest ago when there are too many', () => {
    const files = [{ path: 'a', bytes: 50, at: 3 }, { path: 'b', bytes: 50, at: 1 }, { path: 'c', bytes: 50, at: 2 }]
    expect(tooMuch(files, 150)).toEqual([]); expect(tooMuch(files, 100)).toEqual(['b']); expect(tooMuch(files, 60)).toEqual(['b', 'c']); expect(tooMuch(files, 0)).toHaveLength(3); expect([seenLimit(0), seenLimit(1e9), seenLimit(1e12)]).toEqual([40e6, 200e6, 500e6])
    expect(readKey(scope, kitKey(scope, 'kit/a.webp', 'r9'))).toEqual({ path: 'kit/a.webp', rev: 'r9' })
  })
})

describe('copies in a folder', () => {
  it('makes names every system accepts', () => {
    expect(safeName('Top 5: Mars / "Caleo"?')).toBe('Top 5 Mars Caleo'); expect(safeName('CON')).toBe('CON project'); expect(safeName('  ...')).toBe('starvault'); expect(safeName('.git')).toBe('starvault.git'); expect(safeName('v1. ')).toBe('v1'); expect(safeName('Vídeo do Dias')).toBe('Vídeo do Dias')
    expect(copyFile('A', 2)).toBe('A 2.starvault'); expect(olderFile('A', new Date(2026, 11, 5, 9, 7).getTime())).toBe('A, 2026-12-05 09h07.starvault')
  })
  it('knows its own files by the mark at the start', async () => {
    const file = (head: unknown) => { const h = new TextEncoder().encode(JSON.stringify(head)), n = new DataView(new ArrayBuffer(4)); n.setUint32(0, h.length); return new Blob(['SVPROJ1\n', n.buffer, h]) }
    expect(await readMark(file({ ...markOf('p1', 123), project: {} }))).toEqual({ project: 'p1', at: 123 })
    expect(await readMark(file({ project: { name: '{"copy":{"project":"p1","at":1}' } }))).toBeNull(); expect(await readMark(new Blob(['my holidays']))).toBeNull(); expect(await readMark(new Blob([]))).toBeNull()
  })
  it('keeps the last copy of each day before several of the same one', () => {
    const at = (d: number, h: number) => ({ name: `${d}-${h}`, at: new Date(2026, 11, d, h).getTime() }), names = (l: { name: string }[]) => l.map(c => c.name)
    expect(names(thin([at(5, 12), at(5, 10), at(4, 20), at(4, 18), at(3, 9)], 3))).toEqual(['5-10', '4-18']); expect(names(thin([at(5, 12), at(5, 11), at(5, 10), at(5, 9)], 3))).toEqual(['5-9']); expect(thin([at(5, 12)], 3)).toEqual([]); expect(names(thin([at(5, 12), at(4, 12)], 1))).toEqual(['4-12'])
    expect([keepOlder(1e6), keepOlder(1e9)]).toEqual([3, 1]); expect([spacing(1e6), spacing(1e9), spacing(1e11)]).toEqual([60e3, 500e3, 900e3]); expect(APART).toBeGreaterThan(spacing(0)); expect([worked(0), worked(2000), worked(3600e3)]).toEqual([0, 2, 30])
  })
})

describe('one file with everything', () => {
  const blob = (s: string, type = 'video/mp4') => new Blob([s], { type }), asset = { id: 'm1', type: 'video' as const, cat: 'user', name: 'match', heroes: [], tags: [], src: 'blob:x', w: 1920, h: 1080, duration: 4, audio: true }
  const make = () => packBackup({ made: 5, brand: { name: 'Dias' }, projects: [{ project: { id: 'p1' }, cover: blob('cover', 'image/webp') }, { project: { id: 'p2' } }], media: [{ id: 'm1', asset, added: 9, blob: blob('the video'), thumb: blob('th', 'image/webp') }, { id: 'm2', asset: { ...asset, id: 'm2', name: 'b' }, added: 10, blob: blob('') }] })
  it('brings everything back', async () => {
    const f = make(), r = await readBackup(f); expect(await isBackup(f)).toBe(true)
    expect(r.projects.map(p => p.project)).toEqual([{ id: 'p1' }, { id: 'p2' }]); expect(await r.projects[0].cover!.text()).toBe('cover'); expect(r.projects[1].cover).toBeUndefined(); expect(r.brand).toEqual({ name: 'Dias' })
    expect(await r.media[0].blob.text()).toBe('the video'); expect(r.media[0].blob.type).toBe('video/mp4'); expect(await r.media[0].thumb!.text()).toBe('th'); expect(r.media[0].strip).toBeUndefined(); expect(r.media[0].asset).toMatchObject({ name: 'match', w: 1920, src: '', cat: 'user' }); expect(r.media[1].blob.size).toBe(0)
  })
  it('refuses a file that was cut short, and details that make no sense', async () => {
    const f = make(); await expect(readBackup(f.slice(0, f.size - 1))).rejects.toThrow(/incomplete/); await expect(readBackup(f.slice(0, 30))).rejects.toThrow(/incomplete/); await expect(readBackup(new Blob(['x']))).rejects.toThrow(/incomplete/)
    const odd = packBackup({ made: 1, brand: null, projects: [], media: [{ id: '../x', asset, added: 1, blob: blob('1') }, { id: 'ok', asset: { ...asset, type: 'script' as never }, added: 1, blob: blob('2') }, { id: 'ok2', asset: { ...asset, w: -5, peaks: [0.5, 9, 'x' as never] }, added: 1, blob: blob('3') }] }), r = await readBackup(odd)
    expect(r.media.map(m => m.id)).toEqual(['ok2']); expect(await r.media[0].blob.text()).toBe('3'); expect(r.media[0].asset.w).toBeUndefined(); expect(r.media[0].asset.peaks).toEqual([0.5, 1, 0])
  })
})
