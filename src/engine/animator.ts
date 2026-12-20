// Makes one GIF or animated PNG out of RGBA frames. Runs inside a worker, so the page stays free.
import { GifWriter } from './gif'
import { Histogram, Mapper, type Dither, type Palette } from './palette'
import { ApngWriter } from './png'

export interface AnimatorOptions { kind: 'gif' | 'apng'; w: number; h: number; fps: number; /** 0 repeats forever. */ plays: number; /** 0 keeps every colour, only in a PNG. */ colors: number; dither: Dither; transparent: boolean }
export class Animator {
  private hist: Histogram | null; private pal: Palette | null = null; private map: Mapper | null = null; private out: GifWriter | ApngWriter | null = null; private i = 0
  /** A GIF pixel is there or not, so half-transparent ones have to pick a side. */
  private cutoff: number; private alpha: boolean
  constructor(private o: AnimatorOptions) { this.alpha = o.kind === 'apng' && o.transparent; this.cutoff = !o.transparent ? 0 : this.alpha ? 1 : 128; this.hist = o.colors ? new Histogram(this.alpha, this.cutoff) : null }
  /** Shows a picture whose colours the palette has to cover. All samples come before the first frame. */
  sample(px: Uint8Array) { this.hist?.add(px) }
  async frame(px: Uint8Array) {
    const { o } = this, { w, h } = o
    if (!this.out) {
      if (this.hist) this.pal ??= this.hist.palette(Math.min(255, o.colors - 1))
      this.map = this.pal && new Mapper(this.pal, w, h, this.alpha, this.cutoff, o.dither); this.i = 0
      this.out = o.kind === 'gif' ? new GifWriter(w, h, this.pal!, o.plays) : new ApngWriter(w, h, o.fps, this.pal, o.plays)
    }
    const flat = this.map ? this.map.map(px) : px, i = this.i++, cs = (n: number) => Math.round((n * 100) / o.fps)
    if (this.out instanceof GifWriter) this.out.add(flat, cs(i + 1) - cs(i)); else await this.out.add(flat)
  }
  /** Ends the file. More frames after this start another one with the same palette. */
  finish(): { bytes: Uint8Array; sizes: number[] } { const out = this.out; if (!out) throw new Error('There are no frames'); this.out = null; return { bytes: out.finish(), sizes: out.sizes } }
}
