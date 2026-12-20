// Writes animated GIFs. Each frame stores only the rectangle that changed, and what did not change inside it is left see-through.
import type { Palette } from './palette'

/** Bytes that grow as they are written. */
export class Bytes {
  private b = new Uint8Array(1 << 16); length = 0
  private room(n: number) { if (this.length + n > this.b.length) { const b = new Uint8Array(Math.max(this.b.length * 2, this.length + n)); b.set(this.b.subarray(0, this.length)); this.b = b } }
  byte(...v: number[]) { this.room(v.length); for (const x of v) this.b[this.length++] = x }
  short(v: number) { this.byte(v & 255, (v >> 8) & 255) }
  text(s: string) { this.byte(...[...s].map(c => c.charCodeAt(0))) }
  put(a: Uint8Array) { this.room(a.length); this.b.set(a, this.length); this.length += a.length }
  done() { return this.b.slice(0, this.length) }
}

const CODES = new Uint16Array(4096 << 8)
/** The LZW packing of the GIF format. `bits` is the size of one colour number. */
export function lzw(out: Bytes, px: Uint8Array, bits: number) {
  const clear = 1 << bits, block = new Uint8Array(255)
  let next = clear + 2, size = bits + 1, acc = 0, have = 0, n = 0
  const flush = () => { if (n) { out.byte(n); out.put(block.subarray(0, n)); n = 0 } }
  const emit = (code: number) => { acc |= code << have; have += size; while (have >= 8) { block[n++] = acc & 255; acc >>>= 8; have -= 8; if (n === 255) flush() } }
  out.byte(bits); CODES.fill(0); emit(clear)
  let cur = px[0]
  for (let i = 1; i < px.length; i++) {
    const at = (cur << 8) | px[i], found = CODES[at]
    if (found) { cur = found; continue }
    emit(cur)
    if (next < 4096) { CODES[at] = next++; if (next > 1 << size && size < 12) size++ } else { emit(clear); CODES.fill(0); next = clear + 2; size = bits + 1 }
    cur = px[i]
  }
  emit(cur); if (next === 1 << size && size < 12) size++ // the reader has caught up by now
  emit(clear + 1)
  if (have) block[n++] = acc & 255
  if (n === 255) flush()
  flush(); out.byte(0)
}

/** The smallest rectangle where `differs` is true. */
export function changed(w: number, h: number, differs: (i: number) => boolean): [x: number, y: number, w: number, h: number] | null {
  let x0 = w, y0 = h, x1 = -1, y1 = -1
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) if (differs(i)) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y }
  return x1 < 0 ? null : [x0, y0, x1 - x0 + 1, y1 - y0 + 1]
}

export class GifWriter {
  private out = new Bytes(); private bits: number; private none: number
  /** What the viewer sees before the waiting frame, or null for an empty canvas. */
  private base: Uint8Array | null = null
  private wait: { px: Uint8Array; delay: number } | null = null
  /** Bytes of each frame. */
  readonly sizes: number[] = []
  /** plays: 0 repeats forever. */
  constructor(private w: number, private h: number, pal: Palette, plays: number) {
    this.none = pal.n; this.bits = Math.max(2, Math.ceil(Math.log2(pal.n + 1)))
    const o = this.out
    o.text('GIF89a'); o.short(w); o.short(h); o.byte(0x80 | 0x70 | (this.bits - 1), 0, 0)
    for (let i = 0; i < 1 << this.bits; i++) o.byte(...(i < pal.n ? pal.rgba.subarray(i * 4, i * 4 + 3) : [0, 0, 0]))
    if (plays !== 1) { o.byte(0x21, 0xff, 11); o.text('NETSCAPE2.0'); o.byte(3, 1); o.short(plays ? plays - 1 : 0); o.byte(0) }
  }
  /** delay: hundredths of a second. */
  add(px: Uint8Array, delay: number) {
    const was = this.wait
    if (was) {
      if (px.every((v, i) => v === was.px[i]) && was.delay + delay < 65536) { was.delay += delay; return }
      // a pixel can only become see-through again if the whole frame before it is thrown away
      this.flush(px.some((v, i) => v === this.none && was.px[i] !== this.none))
    }
    this.wait = { px: px.slice(), delay }
  }
  private flush(wipe: boolean) {
    const { w, h, none, base, out } = this, { px, delay } = this.wait!, from = out.length, all = wipe || !base
    const [x, y, rw, rh] = changed(w, h, i => (all ? px[i] !== none : px[i] !== base![i])) ?? [0, 0, 1, 1], part = new Uint8Array(rw * rh)
    for (let j = 0, k = 0; j < rh; j++) for (let i = (y + j) * w + x, end = i + rw; i < end; i++) part[k++] = !all && px[i] === base![i] ? none : px[i]
    out.byte(0x21, 0xf9, 4, ((wipe ? 2 : 1) << 2) | 1); out.short(delay); out.byte(none, 0)
    out.byte(0x2c); out.short(x); out.short(y); out.short(rw); out.short(rh); out.byte(0)
    lzw(out, part, this.bits)
    this.base = wipe ? null : px; this.sizes.push(out.length - from)
  }
  finish(): Uint8Array { if (this.wait) this.flush(false); this.wait = null; this.out.byte(0x3b); return this.out.done() }
}
