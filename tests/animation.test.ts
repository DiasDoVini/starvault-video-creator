import { describe, expect, it } from 'vitest'
import { Animator } from '../src/engine/animator'
import { Bytes, GifWriter, lzw } from '../src/engine/gif'
import { Histogram, Mapper, type Palette } from '../src/engine/palette'
import { crc32, zip } from '../src/engine/png'
import { PRESETS, animOptions, animSize, ladder } from '../src/model/outputs'
import { newClip, newProject } from '../src/model/ops'

/** A GIF reader by the book, with none of the writer's code. */
function readGif(b: Uint8Array) {
  const w = b[6] | (b[7] << 8), h = b[8] | (b[9] << 8), size = 2 << (b[10] & 7), pal = b.subarray(13, 13 + size * 3)
  let at = 13 + size * 3, loop: number | null = null, gce = { dispose: 0, delay: 0, none: -1 }, cv = new Int32Array(w * h).fill(-1)
  const frames: { px: Int32Array; delay: number; area: number }[] = [], blocks = () => { const out: number[] = []; while (b[at]) { out.push(...b.subarray(at + 1, at + 1 + b[at])); at += b[at] + 1 } at++; return out }
  while (b[at] !== 0x3b) {
    if (b[at] === 0x21) { const kind = b[at + 1]; at += 2; if (kind === 0xff) { at += 12; const d = blocks(); loop = d[1] | (d[2] << 8) } else { const d = blocks(); gce = { dispose: d[0] >> 2, delay: d[1] | (d[2] << 8), none: d[0] & 1 ? d[3] : -1 } } continue }
    expect(b[at]).toBe(0x2c)
    const [x, y, rw, rh] = [1, 3, 5, 7].map(i => b[at + i] | (b[at + i + 1] << 8)); at += 10
    const bits = b[at++], data = blocks(), clear = 1 << bits, px: number[] = []
    let table: number[][] = [], n = bits + 1, acc = 0, have = 0, last: number[] | null = null, ended = false
    const reset = () => { table = Array.from({ length: clear + 2 }, (_, i) => [i]); n = bits + 1; last = null }
    for (const v of data) {
      acc |= v << have; have += 8
      while (have >= n && !ended) {
        const code = acc & ((1 << n) - 1); acc >>>= n; have -= n
        if (code === clear) { reset(); continue } if (code === clear + 1) { ended = true; break }
        const word: number[] = code < table.length ? table[code] : [...last!, last![0]]; if (code > table.length) throw new Error('bad code')
        px.push(...word); if (last && table.length < 4096) { table.push([...last, word[0]]); if (table.length === 1 << n && n < 12) n++ }
        last = word
      }
    }
    expect(ended).toBe(true); expect(px.length).toBe(rw * rh)
    px.forEach((v, i) => { if (v !== gce.none) cv[(y + Math.floor(i / rw)) * w + x + (i % rw)] = (pal[v * 3] << 16) | (pal[v * 3 + 1] << 8) | pal[v * 3 + 2] })
    frames.push({ px: cv.slice(), delay: gce.delay, area: rw * rh }); if (gce.dispose === 2) for (let j = y; j < y + rh; j++) cv.fill(-1, j * w + x, j * w + x + rw)
  }
  return { w, h, loop, frames }
}
const noise = (n: number, top: number, seed = 1) => Uint8Array.from({ length: n }, () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % top })
const colors = (n: number): Palette => ({ n, rgba: Uint8Array.from({ length: n * 4 }, (_, i) => [((i >> 2) * 37) & 255, (i >> 2) & 255, ((i >> 2) * 91) & 255, 255][i % 4]) })
const rgb = (p: Palette, v: number) => (v === p.n ? -1 : (p.rgba[v * 4] << 16) | (p.rgba[v * 4 + 1] << 8) | p.rgba[v * 4 + 2])
const solid = (n: number, c: number[]) => Uint8Array.from({ length: n * 4 }, (_, i) => c[i % 4])

describe('GIF', () => {
  it('writes frames that another reader sees the same, at every palette size', () => {
    for (const n of [1, 2, 3, 7, 15, 16, 63, 200, 255]) {
      const p = colors(n), g = new GifWriter(97, 71, p, 0), a = noise(97 * 71, n), b = a.slice(), c = noise(97 * 71, n, 9)
      for (let i = 1000; i < 1030; i++) b[i] = (b[i] + 1) % n
      for (const f of [a, b, c]) g.add(f, 7)
      const r = readGif(g.finish()); expect([r.w, r.h, r.loop]).toEqual([97, 71, 0])
      const want = n === 1 ? [a] : [a, b, c]; expect(r.frames.length).toBe(want.length)
      r.frames.forEach((f, i) => expect([...f.px].every((v, k) => v === rgb(p, want[i][k]))).toBe(true))
      if (n > 1) expect(r.frames[1].area).toBe(30 + (Math.floor(1000 / 97) === Math.floor(1029 / 97) ? 0 : 97 * 2 - 30))
    }
  })
  it('lets pixels become see-through again', () => {
    const p = colors(4), g = new GifWriter(8, 8, p, 1), f = (k: number) => Uint8Array.from({ length: 64 }, (_, i) => (i % 8 === k ? 2 : 4)), list = [f(1), f(2), new Uint8Array(64).fill(4), f(5)]
    for (const x of list) g.add(x, 10)
    const r = readGif(g.finish()); expect(r.loop).toBe(null); expect(r.frames.length).toBe(4); r.frames.forEach((x, i) => expect([...x.px]).toEqual([...list[i]].map(v => rgb(p, v))))
  })
  it('holds a still frame longer instead of writing it again, and keeps the total time', async () => {
    const a = new Animator({ kind: 'gif', w: 4, h: 4, fps: 15, plays: 0, colors: 256, dither: 'none', transparent: false }), red = solid(16, [255, 0, 0, 255]), blue = solid(16, [0, 0, 255, 255])
    a.sample(red); a.sample(blue); for (let i = 0; i < 30; i++) await a.frame((i < 20 ? red : blue).slice())
    const { bytes, sizes } = a.finish(), r = readGif(bytes); expect(sizes.length).toBe(2); expect(r.frames.map(f => f.delay)).toEqual([133, 67]); expect([r.frames[0].px[0], r.frames[1].px[0]]).toEqual([0xff0000, 0x0000ff])
  })
  it('packs long runs', () => { const o = new Bytes(); lzw(o, new Uint8Array(200000), 8); expect(o.length).toBeLessThan(2000) })
})

describe('colours', () => {
  it('keeps the exact colours when there are few, and stays close when there are many', () => {
    const few = new Histogram(false, 0), list = [[12, 200, 3, 255], [255, 255, 255, 255], [0, 0, 0, 255], [122, 43, 255, 255]]
    for (const c of list) few.add(solid(50, c))
    const p = few.palette(255); expect(p.n).toBe(4); const m = new Mapper(p, 2, 2, false, 0, 'none').map(Uint8Array.from(list.flat())); expect([...m].map(v => [...p.rgba.subarray(v * 4, v * 4 + 4)])).toEqual(list)
    const ramp = Uint8Array.from({ length: 256 * 64 * 4 }, (_, i) => [(i >> 2) & 255, i >> 10 << 2, 255 - ((i >> 2) & 255), 255][i % 4]), h = new Histogram(false, 0); h.add(ramp)
    for (const n of [255, 31, 7]) for (const dither of ['none', 'pattern', 'fine'] as const) {
      const q = h.palette(n); expect(q.n).toBeLessThanOrEqual(n); const out = new Mapper(q, 256, 64, false, 0, dither).map(ramp); let e = 0, bias = 0
      out.forEach((v, i) => { for (let k = 0; k < 3; k++) { const d = ramp[i * 4 + k] - q.rgba[v * 4 + k]; e += Math.abs(d); bias += d } })
      expect(e / out.length / 3).toBeLessThan(n === 255 ? 11 : n === 31 ? 26 : 55); expect(Math.abs(bias / out.length / 3)).toBeLessThan(4)
    }
  })
  it('a still area keeps its colour numbers while the rest moves', () => {
    const h = new Histogram(false, 0), px = Uint8Array.from({ length: 64 * 64 * 4 }, (_, i) => (i % 4 === 3 ? 255 : (i * 7) & 255)); h.add(px)
    const m = new Mapper(h.palette(16), 64, 64, false, 0, 'fine'), a = m.map(px), next = px.slice(); next.fill(0, 0, 400); for (let i = 3; i < 400; i += 4) next[i] = 255; next[8000] = Math.min(255, next[8000] + 2)
    const b = m.map(next); expect([...b.subarray(100)]).toEqual([...a.subarray(100)])
  })
})

describe('PNG and ZIP', () => {
  it('knows the standard checksum', () => expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926))
  it('stores files whole, with a directory at the end', async () => {
    const b = new Uint8Array(await (await zip([{ name: 'a.png', blob: new Blob([Uint8Array.of(1, 2, 3)]) }, { name: 'é.png', blob: new Blob(['hello']) }])).arrayBuffer()), v = new DataView(b.buffer), end = b.length - 22
    expect(v.getUint32(end, true)).toBe(0x06054b50); expect(v.getUint16(end + 10, true)).toBe(2); let at = v.getUint32(end + 16, true); const names: string[] = [], data: string[] = []
    for (let i = 0; i < 2; i++) { expect(v.getUint32(at, true)).toBe(0x02014b50); const n = v.getUint16(at + 28, true), size = v.getUint32(at + 24, true), from = v.getUint32(at + 42, true); names.push(new TextDecoder().decode(b.subarray(at + 46, at + 46 + n))); data.push([...b.subarray(from + 30 + n, from + 30 + n + size)].join()); expect(v.getUint32(at + 16, true)).toBe(crc32(b.subarray(from + 30 + n, from + 30 + n + size))); at += 46 + n }
    expect(names).toEqual(['a.png', 'é.png']); expect(data[0]).toBe('1,2,3')
  })
  it('an animated PNG has its chunks in order, and an all-colour one keeps half transparency', async () => {
    const a = new Animator({ kind: 'apng', w: 4, h: 4, fps: 20, plays: 2, colors: 0, dither: 'none', transparent: true })
    await a.frame(solid(16, [10, 20, 30, 40])); await a.frame(solid(16, [10, 20, 30, 40])); await a.frame(solid(16, [200, 20, 30, 255])); const { bytes: b } = a.finish(), v = new DataView(b.buffer), kinds: string[] = []
    for (let at = 8; at < b.length;) { const n = v.getUint32(at), t = String.fromCharCode(...b.subarray(at + 4, at + 8)); kinds.push(t); expect(v.getUint32(at + 8 + n)).toBe(crc32(b.subarray(at + 4, at + 8 + n))); if (t === 'acTL') expect([v.getUint32(at + 8), v.getUint32(at + 12)]).toEqual([2, 2]); if (t === 'fcTL' && kinds.length === 3) expect([v.getUint16(at + 28), v.getUint16(at + 30)]).toEqual([2, 20]); at += 12 + n }
    expect(kinds).toEqual(['IHDR', 'acTL', 'fcTL', 'IDAT', 'fcTL', 'fdAT', 'IEND'])
  })
})

describe('what is asked for', () => {
  const p = newProject({ kind: 'video', width: 1920, height: 1080, fps: 30 }); p.tracks[0].clips.push(newClip('shape', p, { start: 0, duration: 8 }))
  it('gives sizes that fit', () => { expect(animSize(1920, 1080, { side: 480 })).toEqual({ W: 480, H: 270, w: 480, h: 270 }); expect(animSize(1080, 1920, { side: 320, square: 'fit' })).toEqual({ W: 320, H: 320, w: 180, h: 320 }); expect(animSize(1920, 1080, { side: 320, square: 'crop' })).toMatchObject({ W: 320, H: 320, h: 320 }) })
  it('checks an agent’s options', () => {
    expect(animOptions(p, { format: 'gif' })).toMatchObject({ kind: 'gif', side: 480, fps: 15, colors: 256, from: 0, to: 8, transparent: false }); expect(animOptions(p, { format: 'zip' })).toMatchObject({ kind: 'frames', side: 1920, fps: 30 })
    expect(animOptions(p, { format: 'apng', for: 'sticker', from: 6 })).toMatchObject({ side: 320, square: 'fit', bytes: PRESETS.sticker.bytes, from: 6, to: 8, transparent: true }); expect(animOptions(p, { format: 'gif', height: 360 }).side).toBe(640)
    expect(() => animOptions(p, { format: 'gif', for: 'sticker' })).toThrow('.apng'); expect(() => animOptions(p, { format: 'gif', for: 'toString' })).toThrow('Unknown use'); expect(() => animOptions(p, { format: 'gif', fps: 'x' })).toThrow('not a number')
  })
  it('each retry asks for less than the one before', () => { const l = ladder(animOptions(p, { format: 'apng', for: 'sticker' })); expect(l[0].colors).toBe(0); for (let i = 2; i < l.length; i++) expect(l[i].colors * l[i].fps).toBeLessThan(l[i - 1].colors * l[i - 1].fps) })
})
