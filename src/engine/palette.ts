// Picks the colours of a GIF or a small animated PNG, and turns pictures into colour numbers. No canvas here, so it runs in a worker and in tests.

/** How colours that are not in the palette are faked: a fixed pattern (still areas stay still, smaller files), fine dots (smoother, larger files), or not at all. */
export type Dither = 'pattern' | 'fine' | 'none'
export interface Palette { /** Straight RGBA, four bytes per colour. */ rgba: Uint8Array; n: number }

// Colours are compared premultiplied, so what can hardly be seen hardly counts. Opaque pictures use the alpha bits for finer colour.
const keyOf = (alpha: boolean) => alpha ? (r: number, g: number, b: number, a: number) => ((r >> 3) << 13) | ((g >> 3) << 8) | ((b >> 3) << 3) | (a >> 5) : (r: number, g: number, b: number) => ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2)
const BINS = 1 << 18

interface Box { bins: Int32Array; n: number; mean: number[]; axis: number; spread: number }
/** Counts the colours of sample pictures. */
export class Histogram {
  private count = new Float64Array(BINS); private sum = new Float64Array(BINS * 4); private key
  constructor(private alpha: boolean, private cutoff: number) { this.key = keyOf(alpha) }
  add(px: Uint8Array | Uint8ClampedArray) {
    for (let i = 0; i < px.length; i += 4) {
      const a = px[i + 3]
      if (a < this.cutoff) continue
      const m = this.alpha ? a / 255 : 1, r = px[i] * m, g = px[i + 1] * m, b = px[i + 2] * m, A = this.alpha ? a : 255, k = this.key(r, g, b, A)
      this.count[k]++; this.sum[k * 4] += r; this.sum[k * 4 + 1] += g; this.sum[k * 4 + 2] += b; this.sum[k * 4 + 3] += A
    }
  }
  private box(bins: Int32Array): Box {
    const { count, sum } = this, mean = [0, 0, 0, 0], sq = [0, 0, 0, 0]
    let n = 0
    for (const k of bins) { const c = count[k]; n += c; for (let j = 0; j < 4; j++) { const s = sum[k * 4 + j]; mean[j] += s; sq[j] += (s * s) / c } }
    const left = mean.map((m, j) => sq[j] - (m * m) / n), axis = left.indexOf(Math.max(...left))
    return { bins, n, mean: mean.map(m => m / n), axis, spread: bins.length > 1 ? left[axis] : 0 }
  }
  /** The colours that stand for all samples with the least error. */
  palette(max: number): Palette {
    const { count, sum } = this, used = Int32Array.from(count.keys()).filter(k => count[k] > 0)
    if (!used.length) return { rgba: new Uint8Array(4), n: 0 }
    const boxes = [this.box(used)]
    while (boxes.length < max) { // split the box with the largest error, where its colours differ most
      let w = 0
      for (let i = 1; i < boxes.length; i++) if (boxes[i].spread > boxes[w].spread) w = i
      const { bins, axis, mean, spread } = boxes[w]
      if (spread < 1) break
      const low = bins.filter(k => sum[k * 4 + axis] / count[k] <= mean[axis]), high = bins.filter(k => sum[k * 4 + axis] / count[k] > mean[axis])
      if (!low.length || !high.length) { boxes[w].spread = 0; continue }
      boxes[w] = this.box(low); boxes.push(this.box(high))
    }
    const c = Float64Array.from(boxes.flatMap(b => b.mean)), n = boxes.length
    if (used.length > n) for (let pass = 0; pass < 3; pass++) { // settle each colour in the middle of what it stands for
      const to = new Float64Array(n * 4), w = new Float64Array(n)
      for (const k of used) { const q = count[k], i = nearest(c, n, sum[k * 4] / q, sum[k * 4 + 1] / q, sum[k * 4 + 2] / q, sum[k * 4 + 3] / q); w[i] += q; for (let j = 0; j < 4; j++) to[i * 4 + j] += sum[k * 4 + j] }
      for (let i = 0; i < n; i++) if (w[i]) for (let j = 0; j < 4; j++) c[i * 4 + j] = to[i * 4 + j] / w[i]
    }
    const rgba = new Uint8Array(n * 4)
    for (let i = 0; i < n; i++) { const a = c[i * 4 + 3], m = a ? 255 / a : 0; for (let j = 0; j < 3; j++) rgba[i * 4 + j] = Math.min(255, Math.round(c[i * 4 + j] * m)); rgba[i * 4 + 3] = Math.round(a) }
    return { rgba, n }
  }
}
function nearest(c: Float64Array, n: number, r: number, g: number, b: number, a: number) {
  let best = 0, least = Infinity
  for (let i = 0, j = 0; i < n; i++, j += 4) { const x = c[j] - r, y = c[j + 1] - g, z = c[j + 2] - b, w = c[j + 3] - a, d = x * x * 0.9 + y * y * 1.3 + z * z * 0.8 + w * w * 1.5; if (d < least) { least = d; best = i } }
  return best
}

const BAYER = (() => { let m = [[0]]; while (m.length < 8) { const s = m.length; m = Array.from({ length: s * 2 }, (_, y) => Array.from({ length: s * 2 }, (_, x) => m[y % s][x % s] * 4 + [[0, 2], [3, 1]][+(y >= s)][+(x >= s)])) } return Float32Array.from(m.flat(), v => (v + 0.5) / 64 - 0.5) })()
/** Differences this small between two frames are noise of the recording, and are not worth a new pixel. */
const HOLD = 3

/** Turns the frames of one animation into colour numbers. The number `n` of the palette means see-through. */
export class Mapper {
  private c: Float64Array; private lut = new Int16Array(BINS).fill(-1); private key; private step: number
  private seen: Uint8Array | null = null; private last: Uint8Array
  constructor(private pal: Palette, private w: number, h: number, private alpha: boolean, private cutoff: number, private dither: Dither) {
    const { rgba, n } = pal
    this.key = keyOf(alpha); this.last = new Uint8Array(w * h)
    this.c = Float64Array.from({ length: n * 4 }, (_, i) => (i % 4 === 3 ? rgba[i] : (rgba[i] * rgba[i - (i % 4) + 3]) / 255))
    // the pattern is as strong as the usual gap between two neighbours in the palette
    let gap = 0
    for (let i = 0; i < n; i++) { let d = Infinity; for (let j = 0; j < n; j++) if (i !== j) d = Math.min(d, Math.max(...[0, 1, 2].map(k => Math.abs(this.c[i * 4 + k] - this.c[j * 4 + k])))); gap += n > 1 ? d : 0 }
    this.step = Math.min(48, n ? gap / n : 0)
  }
  private find(r: number, g: number, b: number, a: number) { const k = this.key(r, g, b, a), v = this.lut[k]; return v >= 0 ? v : (this.lut[k] = nearest(this.c, this.pal.n, r, g, b, a)) }
  map(px: Uint8Array | Uint8ClampedArray): Uint8Array {
    const { w, last, pal: { n }, alpha, cutoff, c } = this, out = new Uint8Array(last.length), old = this.seen, fine = this.dither === 'fine', pattern = this.dither === 'pattern'
    const seen = (this.seen ??= new Uint8Array(px.length)), err = fine ? [new Float32Array((w + 2) * 3), new Float32Array((w + 2) * 3)] : null, byte = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v)
    for (let i = 0, p = 0; i < out.length; i++, p += 4) {
      const x = i % w, a = px[p + 3]
      if (err && !x && i) { err.reverse(); err[1].fill(0) }
      if (a < cutoff) { out[i] = n; seen[p + 3] = 0; continue }
      if (old && last[i] !== n && Math.abs(px[p] - seen[p]) <= HOLD && Math.abs(px[p + 1] - seen[p + 1]) <= HOLD && Math.abs(px[p + 2] - seen[p + 2]) <= HOLD && Math.abs(a - seen[p + 3]) <= HOLD) { out[i] = last[i]; continue }
      seen[p] = px[p]; seen[p + 1] = px[p + 1]; seen[p + 2] = px[p + 2]; seen[p + 3] = a
      const m = alpha ? a / 255 : 1, A = alpha ? a : 255, top = alpha ? a : 255
      let r = px[p] * m, g = px[p + 1] * m, b = px[p + 2] * m
      if (pattern) { const d = BAYER[(Math.floor(i / w) % 8) * 8 + (x % 8)] * this.step; r = Math.min(top, byte(r + d)); g = Math.min(top, byte(g + d)); b = Math.min(top, byte(b + d)) }
      if (!err) { out[i] = this.find(r, g, b, A); continue }
      const q = (x + 1) * 3, [row, next] = err; r = byte(r + row[q]); g = byte(g + row[q + 1]); b = byte(b + row[q + 2])
      const k = (out[i] = this.find(r, g, b, A)) * 4
      for (let j = 0; j < 3; j++) { const e = ((j ? (j === 1 ? g : b) : r) - c[k + j]) / 16; row[q + 3 + j] += e * 7; next[q - 3 + j] += e * 3; next[q + j] += e * 5; next[q + 3 + j] += e }
    }
    this.last = out
    return out
  }
}
