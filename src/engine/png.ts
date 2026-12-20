// Writes animated PNGs and plain ZIP files.
import { Bytes, changed } from './gif'
import type { Palette } from './palette'

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n })
export function crc32(...parts: Uint8Array[]) { let c = 0xffffffff; for (const p of parts) for (let i = 0; i < p.length; i++) c = CRC[(c ^ p[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
const be = (...v: [value: number, bytes: number][]) => Uint8Array.from(v.flatMap(([n, b]) => Array.from({ length: b }, (_, i) => (n >>> ((b - 1 - i) * 8)) & 255)))
const ascii = (s: string) => Uint8Array.from(s, c => c.charCodeAt(0))
const deflate = async (b: Uint8Array) => new Uint8Array(await new Response(new Blob([b as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer())

/** Rows with the filter that leaves the smallest numbers, which pack better. */
function filtered(px: Uint8Array, row: number, size: number): Uint8Array {
  const h = px.length / row, out = new Uint8Array(h * (row + 1))
  if (size === 1) { for (let y = 0; y < h; y++) out.set(px.subarray(y * row, (y + 1) * row), y * (row + 1) + 1); return out }
  const tries = [0, 1, 2, 3].map(() => new Uint8Array(row))
  for (let y = 0; y < h; y++) {
    const at = y * row, cost = [0, 0, 0, 0]
    for (let x = 0; x < row; x++) {
      const v = px[at + x], a = x >= size ? px[at + x - size] : 0, b = y ? px[at + x - row] : 0, c = y && x >= size ? px[at + x - row - size] : 0, pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c)
      const guess = [0, a, b, pa <= pb && pa <= pc ? a : pb <= pc ? b : c]
      for (let f = 0; f < 4; f++) { const d = (v - guess[f]) & 255; tries[f][x] = d; cost[f] += d < 128 ? d : 256 - d }
    }
    const f = cost.indexOf(Math.min(...cost)); out[y * (row + 1)] = [0, 1, 2, 4][f]; out.set(tries[f], y * (row + 1) + 1)
  }
  return out
}

export class ApngWriter {
  private body = new Bytes(); private seq = 0; private frames = 0; private last: Uint8Array | null = null; private wait: { data: Uint8Array; box: number[]; ticks: number } | null = null
  readonly sizes: number[] = []
  private size: number
  /** Without a palette every colour and shade of transparency is kept. plays: 0 repeats forever. */
  constructor(private w: number, private h: number, private fps: number, private pal: Palette | null, private plays: number) { this.size = pal ? 1 : 4 }
  private chunk(type: string, data: Uint8Array) { const t = ascii(type); this.body.put(be([data.length, 4])); this.body.put(t); this.body.put(data); this.body.put(be([crc32(t, data), 4])) }
  /** px: colour numbers with a palette, RGBA without one. ticks: how many frame times it lasts. */
  async add(px: Uint8Array, ticks = 1) {
    const { w, h, size, last } = this, box = last ? changed(w, h, i => { for (let j = i * size; j < (i + 1) * size; j++) if (px[j] !== last[j]) return true; return false }) : [0, 0, w, h]
    if (!box) { this.wait!.ticks += ticks; return }
    this.flush()
    const [x, y, rw, rh] = box, part = new Uint8Array(rw * rh * size)
    for (let j = 0; j < rh; j++) part.set(px.subarray(((y + j) * w + x) * size, ((y + j) * w + x + rw) * size), j * rw * size)
    this.last = px.slice(); this.wait = { data: await deflate(filtered(part, rw * size, size)), box, ticks }
  }
  private flush() {
    if (!this.wait) return
    const { data, box: [x, y, w, h], ticks } = this.wait, from = this.body.length
    this.chunk('fcTL', be([this.seq++, 4], [w, 4], [h, 4], [x, 4], [y, 4], [Math.min(65535, ticks), 2], [this.fps, 2], [0, 1], [0, 1]))
    if (this.frames++) { const d = new Uint8Array(data.length + 4); d.set(be([this.seq++, 4])); d.set(data, 4); this.chunk('fdAT', d) } else this.chunk('IDAT', data)
    this.wait = null; this.sizes.push(this.body.length - from)
  }
  finish(): Uint8Array {
    this.flush(); this.chunk('IEND', new Uint8Array(0))
    const rest = this.body, { w, h, pal } = this, out = (this.body = new Bytes())
    out.put(Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10)); this.chunk('IHDR', be([w, 4], [h, 4], [8, 1], [pal ? 3 : 6, 1], [0, 3])); this.chunk('acTL', be([this.frames, 4], [this.plays, 4]))
    // the colour number after the last one is see-through
    if (pal) { const each = Array.from({ length: pal.n }, (_, i) => i * 4); this.chunk('PLTE', Uint8Array.from([...each.flatMap(i => [pal.rgba[i], pal.rgba[i + 1], pal.rgba[i + 2]]), 0, 0, 0])); this.chunk('tRNS', Uint8Array.from([...each.map(i => pal.rgba[i + 3]), 0])) }
    out.put(rest.done())
    return out.done()
  }
}

/** A ZIP without compression, for files that are already packed. */
export async function zip(files: { name: string; blob: Blob }[]): Promise<Blob> {
  const le = (...v: [number, number][]) => Uint8Array.from(v.flatMap(([n, b]) => Array.from({ length: b }, (_, i) => Math.floor(n / 256 ** i) & 255))), parts: BlobPart[] = [], dir: Uint8Array[] = []
  let at = 0
  for (const { name, blob } of files) {
    const data = new Uint8Array(await blob.arrayBuffer()), n = new TextEncoder().encode(name), info = le([20, 2], [0x800, 2], [0, 2], [0, 2], [0x21, 2], [crc32(data), 4], [data.length, 4], [data.length, 4], [n.length, 2], [0, 2])
    parts.push(le([0x04034b50, 4]), info as Uint8Array<ArrayBuffer>, n, blob)
    dir.push(le([0x02014b50, 4], [20, 2]), info, le([0, 2], [0, 2], [0, 2], [0, 4], [at, 4]), n)
    at += 30 + n.length + data.length
  }
  const size = dir.reduce((s, d) => s + d.length, 0)
  if (at + size > 0xffffffff || files.length > 65535) throw new Error('Too many frames for one ZIP file. Export a shorter part')
  return new Blob([...parts, ...(dir as Uint8Array<ArrayBuffer>[]), le([0x06054b50, 4], [0, 4], [files.length, 2], [files.length, 2], [size, 4], [at, 4], [0, 2])], { type: 'application/zip' })
}
