// Listens to a sound once, in small pieces: the outline for the timeline, where things hit, and the beat of the music.
// Pure code with no browser in it, so it runs in the worker and in the tests. The decoded sound is never kept.

/** Points per second of the outline, and of the list of hits. */
export const WAVE_RATE = 200, HIT_RATE = 100
/** Goes up when the results change, so saved ones are made again. */
export const LISTEN_VERSION = 1

export interface Beat {
  bpm: number
  /** How clear the beat is, from 0 to 1. Under SURE nothing is shown until the person says otherwise. */
  sure: number
  /** One tempo from start to end. When false, `times` follows a tempo that changes. */
  steady: boolean
  /** Every beat, in seconds of the source, and which of them starts the first whole bar of four. */
  times: number[]; bar: number
}
export interface Heard { v: number; duration: number; /** 0 to 255, loudest point in each 1/200 s. */ wave: Uint8Array; /** 0 to 255, how hard something hits in each 1/100 s, and the same for the low notes only. */ hits: Uint8Array; low: Uint8Array; beat: Beat }
export const SURE = 0.25

/* ---------- from samples to the outline and the hits ---------- */
const N = 1024, BANDS = 22
class Fft {
  private cos = new Float32Array(N / 2); private sin = new Float32Array(N / 2); private rev = new Uint16Array(N)
  constructor() {
    for (let i = 0; i < N / 2; i++) { this.cos[i] = Math.cos((2 * Math.PI * i) / N); this.sin[i] = Math.sin((2 * Math.PI * i) / N) }
    for (let i = 0, bits = Math.log2(N); i < N; i++) { let r = 0; for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b); this.rev[i] = r }
  }
  run(re: Float32Array, im: Float32Array) {
    for (let i = 0; i < N; i++) { const j = this.rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t } }
    for (let size = 2; size <= N; size *= 2) {
      const half = size / 2, step = N / size
      for (let at = 0; at < N; at += size) for (let j = 0, k = 0; j < half; j++, k += step) {
        const a = at + j, b = a + half, c = this.cos[k], s = this.sin[k], x = re[b] * c + im[b] * s, y = im[b] * c - re[b] * s
        re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y
      }
    }
  }
}
/** A list of numbers that grows without knowing its length first. */
class Grow { a = new Float32Array(4096); n = 0; push(v: number) { if (this.n === this.a.length) { const b = new Float32Array(this.n * 2); b.set(this.a); this.a = b } this.a[this.n++] = v } get list() { return this.a.subarray(0, this.n) } }

export class Listener {
  private wave = new Grow(); private hits = new Grow(); private low = new Grow()
  private every: number; private rate: number; private count = 0
  /** Samples heard so far, at the rate of the file, and how many came out of the reduction. */
  private heard = 0; private acc = 0; private accN = 0
  private ring = new Float32Array(N); private at = 0; private made = 0; private frame = 0
  private fft = new Fft(); private re = new Float32Array(N); private im = new Float32Array(N); private hann = new Float32Array(N); private edge: number[]; private past: Float32Array[] = []
  constructor(private sr: number) {
    // 24 kHz is plenty to hear where things hit, and half the work
    this.every = Math.max(1, Math.round(sr / 24000)); this.rate = sr / this.every
    for (let i = 0; i < N; i++) this.hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)
    const lo = 35, hi = Math.min(10000, this.rate * 0.46); this.edge = []
    for (let b = 0; b <= BANDS; b++) this.edge.push(Math.max((this.edge[b - 1] ?? 0) + 1, Math.round((lo * (hi / lo) ** (b / BANDS) * N) / this.rate)))
    for (let i = 0; i < N / 2; i++) this.reduce(0) // the first frame is centred on the first sample
  }
  private reduce(v: number) {
    this.ring[this.at] = v; this.at = (this.at + 1) % N; this.made++
    // frames sit on exact hundredths of a second, whatever the rate is
    if (this.made >= N + Math.round((this.frame * this.rate) / HIT_RATE)) this.look()
  }
  private look() {
    const { re, im, ring, at, hann } = this
    for (let i = 0; i < N; i++) { re[i] = ring[(at + i) % N] * hann[i]; im[i] = 0 }
    this.fft.run(re, im)
    const now = new Float32Array(BANDS), old = this.past[0]; let all = 0, low = 0
    for (let b = 0; b < BANDS; b++) {
      let e = 0; for (let k = this.edge[b]; k < this.edge[b + 1]; k++) e += Math.hypot(re[k], im[k])
      now[b] = Math.log1p((e / (this.edge[b + 1] - this.edge[b])) * 4)
      const up = old ? Math.max(0, now[b] - old[b]) : 0
      all += up; if ((this.edge[b] * this.rate) / N < 160) low += up
    }
    this.past.push(now); if (this.past.length > 2) this.past.shift()
    this.hits.push(all); this.low.push(low); this.frame++
  }
  /** One piece of sound, as channels, that starts at `time` seconds. A hole before it counts as silence. */
  push(channels: Float32Array[], time = this.heard / this.sr) {
    const n = channels[0]?.length ?? 0, k = 1 / channels.length, from = Math.round(time * this.sr)
    const gap = Math.min(from - this.heard, this.sr * 3600) // a few samples either way are only rounding
    if (gap > 64) for (let i = 0; i < gap; i++) this.one(0)
    for (let i = Math.max(0, this.heard - from > 64 ? this.heard - from : 0); i < n; i++) { let v = 0; for (const c of channels) v += c[i]; this.one(v * k, channels, i) }
  }
  private top = 0
  private one(v: number, channels?: Float32Array[], i = 0) {
    let m = 0; if (channels) for (const c of channels) m = Math.max(m, Math.abs(c[i]))
    this.top = Math.max(this.top, m); this.heard++
    if (this.heard >= ((this.count + 1) * this.sr) / WAVE_RATE) { this.wave.push(this.top); this.top = 0; this.count++ }
    this.acc += v
    if (++this.accN === this.every) { this.reduce(this.acc / this.every); this.acc = 0; this.accN = 0 }
  }
  end(): Heard {
    const duration = this.heard / this.sr
    if (this.top) this.wave.push(this.top)
    for (let i = 0; i < N / 2; i++) this.reduce(0)
    const byte = (l: Float32Array, top: number) => Uint8Array.from(l, v => Math.min(255, Math.round((v / (top || 1)) * 255)))
    const high = (l: Float32Array) => { const s = Float32Array.from(l).sort(); return Math.max(s[Math.floor(s.length * 0.998)] ?? 0, 1e-3) }
    const hits = byte(this.hits.list, high(this.hits.list)), low = byte(this.low.list, high(this.low.list))
    return { v: LISTEN_VERSION, duration, wave: byte(this.wave.list, 1), hits, low, beat: findBeat(hits, low, duration) }
  }
}

/* ---------- from hits to a beat ---------- */
const mean = (e: Float32Array, r: number) => { const out = new Float32Array(e.length); let s = 0, a = 0, b = 0; for (let i = 0; i < e.length; i++) { while (b < Math.min(e.length, i + r + 1)) s += e[b++]; while (a < i - r) s -= e[a++]; out[i] = s / (b - a) } return out }
/** What stands out from its surroundings, with quiet parts brought up and loud ones held down. */
export function pulses(hits: ArrayLike<number>, low: ArrayLike<number>): Float32Array {
  const e = Float32Array.from(hits, (v, i) => v + low[i] * 0.6), m = mean(e, 40)
  for (let i = 0; i < e.length; i++) e[i] = Math.max(0, e[i] - m[i])
  const p = mean(e.map(v => v * v), 300), all = e.reduce((s, v) => s + v * v, 0) / (e.length || 1)
  for (let i = 0; i < e.length; i++) e[i] = Math.min(6, e[i] / Math.sqrt(p[i] + all * 0.15 + 1e-9))
  return e
}
const at = (r: Float32Array, x: number) => { const i = Math.floor(x), k = x - i; return i + 1 < r.length ? r[i] * (1 - k) + r[i + 1] * k : 0 }
/** How much the sound repeats itself after each delay, from 0 to 1. */
function repeats(e: Float32Array, most: number): Float32Array {
  const m = e.reduce((s, v) => s + v, 0) / (e.length || 1), x = e.map(v => v - m), r = new Float32Array(most)
  for (let l = 0; l < most && l < x.length; l++) { let s = 0; for (let i = l; i < x.length; i++) s += x[i] * x[i - l]; r[l] = s / (x.length - l) }
  const top = r[0] || 1; for (let l = 0; l < most; l++) r[l] /= top
  return r
}
/** The delay between beats, in frames. Between one tempo and its double, the one closer to what people tap wins. */
function period(e: Float32Array): { p: number; sure: number } {
  const r = repeats(e.map((v, i) => v * 0.5 + ((e[i - 1] ?? 0) + (e[i + 1] ?? 0)) * 0.25), 480), near = (x: number) => Math.max(at(r, x), at(r, x - 1), at(r, x + 1)), bpm = (p: number) => (60 * HIT_RATE) / p
  const comb = (p: number) => (near(p) * 2 + near(2 * p) + near(3 * p) * 0.7 + near(4 * p)) / 4.7, prior = (p: number) => Math.exp(-0.5 * (Math.log2(bpm(p) / 122) / 0.85) ** 2)
  let best = 50, top = -1
  for (let p = 28.5; p <= 110; p += 0.25) { const v = comb(p) * prior(p); if (v > top) { top = v; best = p } }
  // hits as strong halfway between the beats mean that the real beat is twice as fast
  if (bpm(best) < 95 && near(best / 2) > 0.85 * near(best) && bpm(best / 2) <= 190) best /= 2
  return { p: best, sure: comb(best) }
}
/** Folds the sound at one tempo and says where the hits pile up: the place in frames and how sharp it is. */
function fold(e: Float32Array, p: number, a = 0, b = e.length): { at: number; peak: number; flat: number } {
  const bins = Math.max(8, Math.round(p)), h = new Float32Array(bins)
  for (let i = a; i < b; i++) { if (!e[i]) continue; const x = ((i / p) % 1) * bins, j = Math.floor(x), k = x - j; h[j % bins] += e[i] * (1 - k); h[(j + 1) % bins] += e[i] * k }
  let best = 0, top = -1, sum = 0
  const s = h.map((v, i) => v + 0.6 * (h[(i + 1) % bins] + h[(i + bins - 1) % bins]))
  for (let i = 0; i < bins; i++) { sum += s[i]; if (s[i] > top) { top = s[i]; best = i } }
  const l = s[(best + bins - 1) % bins], q = s[(best + 1) % bins], d = (l - q) / (2 * (l - 2 * top + q) || 1)
  return { at: (((best + (Math.abs(d) < 1 ? d : 0)) / bins) * p + p) % p, peak: top / (b - a), flat: sum / bins / (b - a) }
}
const sharp = (f: { peak: number; flat: number }) => f.peak - f.flat
/** Starts on the part with the clearest beat and doubles the stretch it looks at, so a small error never adds up to a whole beat. */
function settle(e: Float32Array, p: number, reach = 0.03): number {
  let w = Math.min(e.length, Math.round(p * 24)), mid = w / 2, top = -1
  for (let a = 0; a + w <= e.length; a += Math.max(1, Math.round(w / 4))) { const v = sharp(fold(e, p, a, a + w)); if (v > top) { top = v; mid = a + w / 2 } }
  for (let span = reach * p; ; span = (p * p) / w) {
    const a = Math.max(0, Math.round(mid - w / 2)), b = Math.min(e.length, a + w), step = (p * p) / w / 24; let best = p, score = -1
    for (let q = p - span; q <= p + span; q += step) { const v = sharp(fold(e, q, a, b)); if (v > score) { score = v; best = q } }
    p = best
    if (w >= e.length) return p
    w = Math.min(e.length, w * 2); mid = Math.min(Math.max(mid, w / 2), e.length - w / 2)
  }
}
/** Beats one by one, for music that speeds up and slows down. Each one is close to a hit and close to the usual distance from the one before. */
function follow(e: Float32Array, p: number): number[] {
  const n = e.length, score = new Float32Array(n), from = new Int32Array(n).fill(-1), lo = Math.round(p * 0.6), hi = Math.round(p * 1.6), cost = new Float32Array(hi + 1)
  for (let l = lo; l <= hi; l++) cost[l] = 40 * Math.log(l / p) ** 2
  for (let i = 0; i < n; i++) {
    let top = 0, b = -1
    for (let l = lo; l <= hi && l <= i; l++) { const v = score[i - l] - cost[l]; if (v > top) { top = v; b = i - l } }
    score[i] = e[i] + top; from[i] = b
  }
  let i = n - 1; for (let j = Math.max(0, n - hi); j < n; j++) if (score[j] > score[i]) i = j
  const out: number[] = []
  for (; i >= 0; i = from[i]) out.push(i)
  return out.reverse().map(i => { const a = e[i - 1] ?? 0, b = e[i], c = e[i + 1] ?? 0, d = (a - c) / (2 * (a - 2 * b + c) || 1); return i + (Math.abs(d) < 1 && b > 0 ? d : 0) })
}
/** Which beat of every four is the strongest. The low notes count more, because the kick usually opens the bar. */
function barOf(times: number[], e: Float32Array, low: ArrayLike<number>): number {
  const s = [0, 0, 0, 0]
  times.forEach((t, i) => { const f = Math.round((t) * HIT_RATE); let v = 0; for (let j = f - 2; j <= f + 2; j++) v = Math.max(v, (low[j] ?? 0) / 40 + (e[j] ?? 0) * 0.5); s[i % 4] += v / Math.ceil((times.length - (i % 4)) / 4) })
  return s.indexOf(Math.max(...s))
}
/** Measures the tempo on the hits themselves, so it is right to the last beat of a long track. */
function polish(e: Float32Array, p: number, first: number): { p: number; at: number } {
  for (let turn = 0; turn < 3; turn++) {
    let w = 0, x = 0, y = 0, xx = 0, xy = 0
    for (let i = 0; first + i * p < e.length - 3; i++) {
      const c = first + i * p, m = Math.round(c); let j = m; for (let k = Math.max(1, m - 3); k <= m + 3; k++) if (e[k] > (e[j] ?? 0)) j = k
      const a = e[j - 1] ?? 0, b = e[j] ?? 0, z = e[j + 1] ?? 0
      if (b < 1 || b < a || b < z) continue
      const t = j + (a - z) / (2 * (a - 2 * b + z) || 1)
      w += b; x += b * i; y += b * t; xx += b * i * i; xy += b * i * t
    }
    const d = w * xx - x * x
    if (!w || !d) break
    const q = (w * xy - x * y) / d
    if (Math.abs(q / p - 1) > 0.004) break
    p = q; first = (y - q * x) / w
  }
  // most music is made at a whole number of beats per minute
  const bpm = (60 * HIT_RATE) / p, whole = Math.round(bpm), end = e.length - first
  if (Math.abs(whole / bpm - 1) * end < 1.2) { const q = (60 * HIT_RATE) / whole; first += (end / 2) * (1 - q / p); p = q }
  return { p, at: first }
}
export const gridTimes = (bpm: number, first: number, duration: number): number[] => { const p = 60 / bpm, a = first - Math.floor(first / p + 1e-9) * p, out: number[] = []; for (let i = 0; a + i * p <= duration + 1e-6 && i < 40000; i++) out.push(a + i * p); return out }

export function findBeat(hits: ArrayLike<number>, low: ArrayLike<number>, duration: number): Beat {
  const none: Beat = { bpm: 0, sure: 0, steady: true, times: [], bar: 0 }
  if (duration < 3 || hits.length < 300) return none
  const e = pulses(hits, low)
  if (!e.some(v => v > 0)) return none
  const first = period(e), rough = settle(e, first.p), one = polish(e, rough, fold(e, rough).at), p = one.p
  // does one tempo fit all of it? Look at where the beat falls in each stretch of about 12 beats
  const w = Math.round(p * 12), off: number[] = []
  for (let a = 0; a + w <= e.length; a += w) { const f = fold(e, p, a, a + w); if (f.peak > f.flat * 2) { let d = f.at - one.at; d -= Math.round(d / p) * p; off.push(d / HIT_RATE) } }
  // noise moves it back and forth, and a real change of tempo moves it little by little
  const high = (l: number[], k: number) => l.map(Math.abs).sort((a, b) => a - b)[Math.floor(l.length * k)], spread = high(off, 0.8), jump = high(off.slice(1).map((v, i) => { const d = v - off[i]; return d - Math.round((d * HIT_RATE) / p) * (p / HIT_RATE) }), 0.5)
  // half a beat away still counts as in place: sometimes the hi-hat is louder than the kick
  const h = p / HIT_RATE / 2, rest = off.map(v => v - Math.round(v / h) * h), agree = rest.filter(v => Math.abs(v) < 0.016).length
  const steady = off.length < 3 || spread < 0.025 || high(rest, 0.8) < 0.02 || jump > spread * 0.6
  // a beat that stays in place from start to end is real, even when it is quiet under voices and effects
  const sure = Math.min(1, Math.max(agree >= 5 && agree >= Math.floor(e.length / w) * 0.6 ? 0.5 : 0, first.sure))
  const times = steady ? gridTimes((60 * HIT_RATE) / p, one.at / HIT_RATE, duration) : follow(e, first.p).map(i => i / HIT_RATE).filter(t => t <= duration)
  const gaps = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b), bpm = steady ? (60 * HIT_RATE) / p : 60 / (gaps[gaps.length >> 1] || 0.5)
  return { bpm, sure, steady, times, bar: barOf(times, e, low) }
}
/** Fits a tempo that a person gave to the music: the closest place where the hits pile up, and a tiny correction of the tempo. Without a clear beat the person's own values stay. */
export function fitBeat(hits: ArrayLike<number>, low: ArrayLike<number>, bpm: number, first?: number, reach = 0.006): { bpm: number; at: number } {
  const e = pulses(hits, low), want = (60 * HIT_RATE) / bpm, p = e.length > want * 24 ? settle(e, want, reach) : want, f = fold(e, p)
  if (f.peak <= f.flat * 1.8) return { bpm, at: first ?? 0 }
  const fine = p === want ? { p, at: f.at } : polish(e, p, f.at), at = fine.at / HIT_RATE, s = fine.p / HIT_RATE, d = first === undefined ? 0 : first - at, wide = d - Math.round(d / s) * s
  return Math.abs(wide) < s * 0.3 ? { bpm: 60 / s, at: first === undefined ? at : at + Math.round(d / s) * s } : { bpm: 60 / s, at: first! }
}
