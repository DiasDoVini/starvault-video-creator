// The picture of the sound that Whisper reads: 80 mel bands, every 10 ms, for a window of 30 s.
export const RATE = 16000, WINDOW = 30, FRAMES = 3000, BANDS = 80
const N = 400, HOP = 160, BINS = 201, A = 16, B = 25 // 400 = 16 x 25, so the transform is done in two short steps

/** Triangles of equal area along the mel scale (Slaney's), as Whisper was trained with. Each band keeps only the bins it touches. */
function bands(): { from: number; w: Float32Array }[] {
  const STEP = 200 / 3, KNEE = 1000 / STEP, LOG = Math.log(6.4) / 27
  const mel = (f: number) => (f < 1000 ? f / STEP : KNEE + Math.log(f / 1000) / LOG), hz = (m: number) => (m < KNEE ? m * STEP : 1000 * Math.exp(LOG * (m - KNEE)))
  const top = mel(RATE / 2), edge = Array.from({ length: BANDS + 2 }, (_, i) => hz((top * i) / (BANDS + 1)))
  return Array.from({ length: BANDS }, (_, i) => {
    const [a, b, c] = edge.slice(i, i + 3), from = Math.ceil((a * N) / RATE), to = Math.min(BINS - 1, Math.floor((c * N) / RATE)), w = new Float32Array(Math.max(0, to - from + 1))
    for (let k = from; k <= to; k++) { const f = (k * RATE) / N; w[k - from] = Math.max(0, Math.min((f - a) / (b - a), (c - f) / (c - b))) * (2 / (c - a)) }
    return { from, w }
  })
}
let made: { mel: ReturnType<typeof bands>; hann: Float64Array; cos: Float64Array; sin: Float64Array } | undefined
const tables = () => (made ??= {
  mel: bands(), hann: Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)),
  cos: Float64Array.from({ length: N }, (_, i) => Math.cos((2 * Math.PI * i) / N)), sin: Float64Array.from({ length: N }, (_, i) => -Math.sin((2 * Math.PI * i) / N)),
})

/** Sound at 16 kHz, up to 30 s. What is missing counts as silence. Returns BANDS rows of FRAMES values. */
export function logMel(pcm: Float32Array): Float32Array<ArrayBuffer> {
  const { mel, hann, cos, sin } = tables(), out = new Float32Array(BANDS * FRAMES), x = new Float64Array(N), re = new Float64Array(N), im = new Float64Array(N), power = new Float64Array(BINS)
  const total = RATE * WINDOW, at = (i: number) => { const k = i < 0 ? -i : i >= total ? 2 * total - 2 - i : i; return k < pcm.length ? pcm[k] : 0 }
  let top = -Infinity
  for (let f = 0; f < FRAMES; f++) {
    const s = f * HOP - N / 2
    let some = false
    for (let i = 0; i < N; i++) { const v = at(s + i); x[i] = v * hann[i]; if (v) some = true }
    if (some) {
      for (let a = 0; a < A; a++) for (let k = 0; k < B; k++) { // 16 transforms of 25 samples
        let r = 0, j = 0
        for (let b = 0; b < B; b++) { const v = x[a + A * b], q = (b * k * A) % N; r += v * cos[q]; j += v * sin[q] }
        const q = a * k; re[a * B + k] = r * cos[q] - j * sin[q]; im[a * B + k] = r * sin[q] + j * cos[q]
      }
      for (let k = 0; k < BINS; k++) { // and one of 16 for each frequency
        const c = k % B; let r = 0, j = 0
        for (let a = 0; a < A; a++) { const q = (a * (k - c)) % N, u = re[a * B + c], v = im[a * B + c]; r += u * cos[q] - v * sin[q]; j += u * sin[q] + v * cos[q] }
        power[k] = r * r + j * j
      }
    } else power.fill(0)
    for (let m = 0; m < BANDS; m++) {
      const { from, w } = mel[m]; let e = 0
      for (let i = 0; i < w.length; i++) e += w[i] * power[from + i]
      const v = Math.log10(Math.max(e, 1e-10)); out[m * FRAMES + f] = v; if (v > top) top = v
    }
  }
  for (let i = 0; i < out.length; i++) out[i] = (Math.max(out[i], top - 8) + 4) / 4
  return out
}
