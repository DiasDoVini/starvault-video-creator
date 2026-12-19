// Original sound effects, synthesized here so creators can use them without licensing questions.
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const SR = 48000, TAU = Math.PI * 2
const out = new URL('../public/kit/audio/', import.meta.url)
mkdirSync(out, { recursive: true })
let seed = 7
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1
const exp = (t, k) => Math.exp(-t * k), clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const bell = (t, d) => Math.sin(Math.PI * clamp(t / d)) ** 2

/** Noise through a moving band-pass. f(t) is the centre frequency. */
function sweep(dur, f, q, env) {
  let lo = 0, bp = 0
  return Float32Array.from({ length: dur * SR }, (_, i) => {
    const t = i / SR, g = 2 * Math.sin(Math.PI * Math.min(f(t), 7000) / SR)
    lo += g * bp
    bp += g * (rnd() - lo - bp / q)
    return bp * env(t)
  })
}
/** Oscillator with a moving pitch. */
function tone(dur, f, env, shape = Math.sin) {
  let ph = 0
  return Float32Array.from({ length: dur * SR }, (_, i) => { const t = i / SR; ph += TAU * f(t) / SR; return shape(ph) * env(t) })
}
const saw = p => 2 * ((p / TAU) % 1) - 1, tri = p => 2 / Math.PI * Math.asin(Math.sin(p)), sq = p => Math.tanh(4 * Math.sin(p))
/** Parts are [samples, gain, start]. */
function mix(dur, ...parts) {
  const o = new Float32Array(dur * SR)
  for (const [p, g = 1, at = 0] of parts) for (let i = 0, k = Math.floor(at * SR); i < p.length && i + k < o.length; i++) o[i + k] += p[i] * g
  return o
}

const SOUNDS = {
  whoosh: ['Whoosh', 'Whoosh', mix(.6, [sweep(.6, t => 300 + 3800 * bell(t, .6), 1.4, t => bell(t, .6))])],
  'whoosh-heavy': ['Heavy whoosh', 'Whoosh pesado', mix(.9, [sweep(.9, t => 120 + 1400 * bell(t, .9), 1.1, t => bell(t, .9))], [tone(.9, t => 90 - 40 * t, t => bell(t, .9) * .4)])],
  impact: ['Impact', 'Impacto', mix(1.4, [tone(1.4, t => 42 + 130 * exp(t, 22), t => exp(t, 3.4))], [sweep(.35, t => 2600 * exp(t, 9) + 200, 1, t => exp(t, 16)), .7])],
  'sub-drop': ['Sub drop', 'Sub drop', mix(2, [tone(2, t => 28 + 92 * exp(t, 1.7), t => exp(t, 1.3) * clamp(t * 60))])],
  riser: ['Riser', 'Riser', mix(2.4, [sweep(2.4, t => 250 * 2 ** (t * 1.9), 3, t => (t / 2.4) ** 2)], [tone(2.4, t => 110 * 2 ** (t * .9), t => .25 * (t / 2.4) ** 2, saw)])],
  glitch: ['Glitch', 'Glitch', mix(.5, [tone(.5, t => [220, 1400, 90, 2600, 440, 700, 60, 3200][Math.floor(t * 34) % 8], t => (Math.floor(t * 46) % 3 ? .5 : 0) * exp(t, 2), sq)], [sweep(.5, () => 5200, 2, t => (Math.floor(t * 30) % 2) * exp(t, 5)), .5])],
  'power-up': ['Power up', 'Power up', mix(1.2, ...[392, 523, 659, 784, 1047].map((f, i) => [tone(.7, () => f, t => exp(t, 6) * clamp(t * 200), tri), .42, i * .075]))],
  shield: ['Shield up', 'Escudo ativado', mix(1.1, [tone(1.1, t => 180 + 420 * (1 - exp(t, 7)), t => exp(t, 3) * clamp(t * 40) * .5, tri)], [tone(1.1, t => 1800 + 60 * Math.sin(t * 60), t => exp(t, 5) * .16)], [sweep(.5, t => 900 + 5000 * t, 5, t => bell(t, .5)), .4])],
  'shield-break': ['Shield break', 'Escudo quebrado', mix(1, ...Array.from({ length: 14 }, (_, i) => [tone(.35, () => 1500 + ((i * 733) % 4200), t => exp(t, 18)), .16, i * i * .0028]), [sweep(.4, t => 5200 * exp(t, 5), 1, t => exp(t, 10)), .5])],
  laser: ['Laser shot', 'Tiro de laser', mix(.4, [tone(.4, t => 180 + 2300 * exp(t, 16), t => exp(t, 11), sq), .5])],
  'hit-marker': ['Hit marker', 'Hit marker', mix(.16, [tone(.16, () => 2100, t => exp(t, 55)), .8], [sweep(.05, () => 6000, 1, t => exp(t, 80)), .5])],
  select: ['UI select', 'Seleção', mix(.22, [tone(.22, t => (t < .06 ? 880 : 1320), t => exp(t, 18) * .7, tri)])],
  countdown: ['Countdown 3-2-1', 'Contagem 3-2-1', mix(3.8, ...[0, 1, 2].map(i => [tone(.22, () => 660, t => exp(t, 12), tri), .6, i]), [tone(.8, () => 1320, t => exp(t, 4), tri), .7, 3])],
  heartbeat: ['Heartbeat', 'Batimento', mix(1.9, ...[0, .22, .95, 1.17].map((a, i) => [tone(.3, t => 38 + 50 * exp(t, 30), t => exp(t, 14)), i % 2 ? .7 : 1, a]))],
}

const list = []
for (const [id, [name, namePt, data]] of Object.entries(SOUNDS)) {
  const peak = data.reduce((m, v) => Math.max(m, Math.abs(v)), 0), n = data.length
  if (!Number.isFinite(peak) || peak === 0) throw new Error(`${id}: bad synthesis`)
  const v = i => data[i] / peak * .84 * Math.min(1, (n - i) / 480)
  const pcm = Buffer.alloc(44 + n * 2)
  pcm.write('RIFF', 0); pcm.writeUInt32LE(36 + n * 2, 4); pcm.write('WAVEfmt ', 8); pcm.writeUInt32LE(16, 16)
  pcm.writeUInt16LE(1, 20); pcm.writeUInt16LE(1, 22); pcm.writeUInt32LE(SR, 24); pcm.writeUInt32LE(SR * 2, 28)
  pcm.writeUInt16LE(2, 32); pcm.writeUInt16LE(16, 34); pcm.write('data', 36); pcm.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) pcm.writeInt16LE(Math.round(v(i) * 32767), 44 + i * 2)
  const wav = fileURLToPath(new URL(`${id}.wav`, out)), m4a = fileURLToPath(new URL(`sfx-${id}.m4a`, out))
  writeFileSync(wav, pcm)
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', wav, '-c:a', 'aac', '-b:a', '128k', m4a])
  rmSync(wav)
  const peaks = Array.from({ length: 80 }, (_, k) => {
    let m = 0
    for (let i = Math.floor(k * n / 80); i < Math.floor((k + 1) * n / 80); i++) m = Math.max(m, Math.abs(v(i)))
    return +m.toFixed(2)
  })
  list.push({ id: `sfx-${id}`, type: 'audio', cat: 'sfx', name, namePt, heroes: [], tags: ['sfx', 'sound', 'som', 'efeito'], src: `audio/sfx-${id}.m4a`, duration: +(n / SR).toFixed(3), audio: true, peaks })
}
writeFileSync(new URL('index.json', out), JSON.stringify(list))
console.log(list.length, 'sounds')
