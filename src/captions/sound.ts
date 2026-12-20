// Plays the tape into memory, a piece at a time, as the speech model wants it: one channel at 16 kHz.
import { AudioBufferSink } from 'mediabunny'
import { gather, openInput } from '../engine/export'
import type { Tape } from '../model/captions'
import { RATE } from './mel'

const FULL = RATE * 3, TAPS = 63
/** Takes out what 16 kHz cannot hold before two of every three samples are dropped, so the noise of a fight does not fold into the voice. */
const SIFT = (() => { const o = new Float32Array(TAPS), mid = (TAPS - 1) / 2, cut = 7200 / FULL; let sum = 0; for (let i = 0; i < TAPS; i++) { const x = i - mid; sum += o[i] = (x ? Math.sin(2 * Math.PI * cut * x) / (Math.PI * x) : 2 * cut) * (0.42 + 0.5 * Math.cos((Math.PI * x) / (mid + 1)) + 0.08 * Math.cos((2 * Math.PI * x) / (mid + 1))) } return o.map(v => v / sum) })()
export function third(x: Float32Array): Float32Array {
  const out = new Float32Array(Math.floor(x.length / 3)), mid = (TAPS - 1) / 2
  for (let i = 0; i < out.length; i++) { const c = i * 3; let s = 0; for (let k = Math.max(0, mid - c), e = Math.min(TAPS, x.length - c + mid); k < e; k++) s += SIFT[k] * x[c + k - mid]; out[i] = s }
  return out
}
export class TapePlayer {
  private sinks = new Map<string, Promise<{ sink: AudioBufferSink; close: () => void } | null>>()
  private loud: number
  /** Files whose sound this browser cannot read. */
  readonly mute = new Set<string>()
  constructor(private tape: Tape) { this.loud = Math.max(0.01, ...tape.parts.flatMap(p => p.bits.map(b => b.gain))) }
  private sink(ref: string) {
    let s = this.sinks.get(ref)
    if (!s) this.sinks.set(ref, (s = (async () => {
      const input = await openInput(ref), track = await input.getPrimaryAudioTrack()
      if (!track || !(await track.canDecode())) { input.dispose(); this.mute.add(ref); return null }
      return { sink: new AudioBufferSink(track), close: () => input.dispose() }
    })()))
    return s
  }
  async piece(from: number, to: number): Promise<Float32Array> {
    const ctx = new OfflineAudioContext(1, Math.max(3, Math.round((to - from) * RATE) * 3), FULL)
    for (const p of this.tape.parts) {
      const a = Math.max(from, p.at), b = Math.min(to, p.at + (p.end - p.start) * p.rate)
      if (b - a < 1e-3) continue
      for (const bit of p.bits) {
        const s = await this.sink(bit.asset), k = bit.speed / p.rate, src = bit.from + (a - p.at) * k, buf = s && (await gather(s.sink, src, src + (b - a) * k))
        if (!buf) continue
        const n = ctx.createBufferSource(), g = ctx.createGain()
        n.buffer = buf; n.playbackRate.value = k; g.gain.value = bit.gain / this.loud; n.connect(g).connect(ctx.destination); n.start(a - from, 0, (b - a) * k)
      }
    }
    return third((await ctx.startRendering()).getChannelData(0))
  }
  async close() { for (const s of this.sinks.values()) (await s.catch(() => null))?.close() }
}
