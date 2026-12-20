// Runs Whisper over a sound of any length, window by window. The model says the words and where its attention was, which gives the time of each word.
import type { InferenceSession, Tensor, TypedTensor } from 'onnxruntime-web'
import { BANDS, FRAMES, RATE, WINDOW, logMel } from './mel'
import { EOT, LANG, LANGS, NO_SPEECH, NO_TIMES, PREV, SOT, TIMES, TRANSCRIBE, align, attentionCost, believable, groupWords, loops, spread, tighten, type Heard, type Vocab } from './words'

export interface Shape { layers: number; heads: number; /** Which layers and heads follow the sound. */ follow: [layer: number, head: number][] }
export interface Parts { ort: Pick<typeof import('onnxruntime-web'), 'Tensor'>; encoder: InferenceSession; decoder: InferenceSession; shape: Shape; vocab: Vocab }
export interface Piece { words: Heard[]; /** The words were spread over the sentence, because the attention gave no good times. */ rough: boolean }
export interface Ask {
  /** Length of the sound in seconds, and how to get a part of it at 16 kHz. */
  length: number; sound: (from: number, to: number) => Promise<Float32Array>
  lang?: string; /** Names that may come up. */ names?: string
  onPiece: (p: Piece) => void; onAt: (seconds: number) => void; onLang?: (lang: string) => void
}
const QUIET = new Set([1, 2, 7, 8, 9, 10, 14, 25, 26, 27, 28, 29, 31, 58, 59, 60, 61, 62, 63, 90, 91, 92, 93, 359, 503, 522, 542, 873, 893, 902, 918, 922, 931, 1350, 1853, 1982, 2460, 2627, 3246, 3253, 3268, 3536, 3846, 3961, 4183, 4667, 6585, 6647, 7273, 9061, 9383, 10428, 10929, 11938, 12033, 12331, 12562, 13793, 14157, 14635, 15265, 15618, 16553, 16604, 18362, 18956, 20075, 21675, 22520, 26130, 26161, 26435, 28279, 29464, 31650, 32302, 32470, 36865, 42863, 47425, 49870, 50254])
/** Average log probability under which the words are most likely made up. */
const UNSURE = -1.2
/** The model describes sounds too. These are not words that somebody said. */
const NOTE = /^[[(*♪]*(music|música|musique|musik|applause|aplausos|laughter|risos|gunshots?|explosion|silence|blank_audio)( playing)?[\])*♪.!]*$/i
const broken = (s: Said) => loops(s.ids.filter(i => i < EOT))
const LONGEST = 224, HINT = 200 // tokens said in one window, and tokens of names

type Feeds = Record<string, Tensor>
interface Said { ids: number[]; p: number[]; mean: number; silent: number }

export class Whisper {
  constructor(private m: Parts) {}
  private long(v: number[]) { return new this.m.ort.Tensor('int64', BigInt64Array.from(v, BigInt), [1, v.length]) }
  private no(v: boolean) { return new this.m.ort.Tensor('bool', [v], [1]) }
  private blank(): Feeds {
    const { layers, heads } = this.m.shape, out: Feeds = {}
    for (let l = 0; l < layers; l++) for (const a of ['decoder', 'encoder']) for (const k of ['key', 'value']) out[`past_key_values.${l}.${a}.${k}`] = new this.m.ort.Tensor('float32', new Float32Array(0), [1, heads, 0, 64])
    return out
  }
  private names(on: boolean) { const o: string[] = ['logits']; for (let l = 0; l < this.m.shape.layers; l++) for (const a of on ? ['decoder', 'encoder'] : ['decoder']) for (const k of ['key', 'value']) o.push(`present.${l}.${a}.${k}`); return o }

  async encode(pcm: Float32Array): Promise<Tensor> {
    const r = await this.m.encoder.run({ input_features: new this.m.ort.Tensor('float32', logMel(pcm), [1, BANDS, FRAMES]) })
    return r.last_hidden_state ?? Object.values(r)[0]
  }
  /** Feeds tokens one step at a time. The memory of the model stays on the graphics card when there is one. */
  private async *steps(hidden: Tensor, first: number[], peek?: (row: (i: number) => Float32Array) => void): AsyncGenerator<Float32Array, void, number> {
    let past = this.blank(), ids = first, begun = false
    try {
      for (;;) {
        const r = await this.m.decoder.run({ input_ids: this.long(ids), encoder_hidden_states: hidden, use_cache_branch: this.no(begun), ...past }, this.names(!begun)), next: Feeds = { ...past }
        for (const [k, t] of Object.entries(r)) if (k !== 'logits') { const name = k.replace('present', 'past_key_values'); past[name]?.dispose(); next[name] = t }
        past = next; begun = true
        const l = r.logits as TypedTensor<'float32'>, size = l.dims[2], all = l.data as Float32Array
        peek?.(i => all.subarray(i * size, (i + 1) * size)); peek = undefined
        ids = [yield all.subarray(all.length - size)]
      }
    } finally { for (const t of Object.values(past)) t.dispose() }
  }
  async language(hidden: Tensor): Promise<{ lang: string; p: number }> {
    const it = this.steps(hidden, [SOT]), l = (await it.next()).value as Float32Array, some = softmax(l.subarray(LANG, LANG + LANGS.length)), i = some.indexOf(Math.max(...some))
    await it.return()
    return { lang: LANGS[i], p: some[i] }
  }

  private async say(hidden: Tensor, lang: string, hint: number[], secs: number, heat: number): Promise<Said> {
    const start = [SOT, LANG + Math.max(0, LANGS.indexOf(lang)), TRANSCRIBE], prompt = hint.length ? [PREV, ...hint, ...start] : start
    let silent = 0 // whether anybody speaks is answered at the first token, before the language
    const it = this.steps(hidden, prompt, row => { silent = softmax(row(prompt.length - start.length))[NO_SPEECH] }), ids: number[] = [], p: number[] = []; let sum = 0, rnd = 7, l = (await it.next()).value as Float32Array
    for (;;) {
      const x = Float32Array.from(l)
      for (const i of QUIET) x[i] = -Infinity
      for (let i = SOT; i <= NO_TIMES; i++) x[i] = -Infinity
      // times come in pairs, never go back, and the first one is close to the start
      const last = ids.at(-1) ?? 0, before = ids.at(-2) ?? TIMES, lastTime = ids.findLast(i => i >= TIMES)
      if (!ids.length) { x.fill(-Infinity, 0, TIMES); x.fill(-Infinity, TIMES + 51) }
      else if (last >= TIMES) { if (before >= TIMES) x.fill(-Infinity, TIMES); else x.fill(-Infinity, 0, EOT) }
      if (lastTime !== undefined) x.fill(-Infinity, TIMES, last >= TIMES && before < TIMES ? lastTime : lastTime + 1)
      x.fill(-Infinity, Math.min(x.length, TIMES + Math.ceil(secs * 50) + 1))
      if (ids.length < 2) { x[220] = -Infinity; if (!ids.length) x[EOT] = -Infinity }
      let q = softmax(x), times = 0, best = 0
      for (let i = TIMES; i < q.length; i++) times += q[i]
      for (let i = 0; i < TIMES; i++) if (q[i] > best) best = q[i]
      if (times > best) { x.fill(-Infinity, 0, TIMES); q = softmax(x) }
      let id = 0
      if (heat) { const h = softmax(x.map(v => v / heat)); rnd = (rnd * 16807) % 2147483647; let r = rnd / 2147483647; for (let i = 0; i < h.length; i++) if ((r -= h[i]) <= 0) { id = i; break } } else for (let i = 1; i < q.length; i++) if (q[i] > q[id]) id = i
      sum += Math.log(Math.max(q[id], 1e-9))
      if (id === EOT || ids.length >= LONGEST) break
      ids.push(id); p.push(q[id])
      if (loops(ids.filter(i => i < EOT))) break
      l = (await it.next(id)).value as Float32Array
    }
    await it.return()
    return { ids, p, mean: sum / (ids.length + 1), silent }
  }

  /** Where each token was said, in seconds of the window. Runs the model once more over all the tokens, this time keeping what it paid attention to. */
  private async times(hidden: Tensor, lang: string, ids: number[], secs: number): Promise<number[]> {
    const { follow } = this.m.shape, all = [SOT, LANG + Math.max(0, LANGS.indexOf(lang)), TRANSCRIBE, NO_TIMES, ...ids, EOT], want = [...new Set(follow.map(f => f[0]))]
    const r = await this.m.decoder.run({ input_ids: this.long(all), encoder_hidden_states: hidden, use_cache_branch: this.no(false), ...this.blank() }, want.map(l => `cross_attentions.${l}`))
    const cols = Math.max(2, Math.min(FRAMES / 2, Math.ceil(secs * 50))), rows = all.length, heads = follow.map(([l, h]) => {
      const t = r[`cross_attentions.${l}`], [, , n, w] = t.dims, d = t.data as Float32Array, o = new Float32Array(rows * cols)
      for (let i = 0; i < n; i++) o.set(d.subarray((h * n + i) * w, (h * n + i) * w + cols), i * cols)
      return o
    })
    for (const t of Object.values(r)) t.dispose()
    // the row of a token is where the model looked to write the NEXT one. So the first row is the one before the text, and the last tells where the text ends
    const skip = 3, cost = attentionCost(heads, rows, cols)
    return [...align(cost.subarray(skip * cols, (rows - 1) * cols), rows - 1 - skip, cols)].map(f => f / 50)
  }

  async listen(q: Ask): Promise<{ lang: string }> {
    const { vocab } = this.m, hint = q.names ? vocab.encode(` ${q.names}`).slice(0, HINT) : []
    let lang = q.lang ?? '', seek = 0, told: Heard[] = [], heard = ''
    while (seek < q.length - 0.1) {
      q.onAt(seek)
      const secs = Math.min(WINDOW, q.length - seek), pcm = await q.sound(seek, seek + secs)
      if (silence(pcm)) { seek += secs; continue }
      const hidden = await this.encode(pcm)
      try {
        let now = lang
        if (!now) { const l = await this.language(hidden); now = l.lang; if (l.p > 0.5) lang = l.lang; q.onLang?.(now) } // asked again in the next window when it was only a fight and no voice
        let said: Said | undefined
        for (const heat of [0, 0, 0.4, 0.8]) { // the second try is without the names
          if (heat === 0 && said && !hint.length) continue
          const next = await this.say(hidden, now, said ? [] : hint, secs, heat)
          if (!said || next.mean > said.mean || broken(said)) said = next
          if (!broken(said) && said.mean > -1) break
          if (said.silent > 0.6) break
        }
        // a fight without a voice gives words too, but the model does not believe in them
        if (!said || said.mean < UNSURE || (said.silent > 0.6 && said.mean < -0.7) || broken(said)) { seek += secs; continue }
        // segments end at a pair of times
        const { ids } = said, parts: { from: number; to: number; a: number; b: number }[] = []; let a = 0
        for (let i = 1; i < ids.length; i++) if (ids[i] >= TIMES && ids[i - 1] >= TIMES) { parts.push({ from: a, to: i, a: 0, b: 0 }); a = i }
        const open = ids.length > 1 && ids.at(-1)! >= TIMES && ids.at(-2)! < TIMES, more = parts.length > 0 && !open
        if (!more || seek + secs >= q.length - 0.1) parts.push({ from: a, to: ids.length, a: 0, b: 0 })
        for (const s of parts) { const t = ids.slice(s.from, s.to).filter(i => i >= TIMES).map(i => (i - TIMES) / 50); s.a = t[0] ?? 0; s.b = t.length > 1 ? t.at(-1)! : secs }
        const whole = more && seek + secs < q.length - 0.1
        const text = parts.map(s => ({ ...s, ids: ids.slice(s.from, s.to).map((id, i) => ({ id, p: said!.p[s.from + i] })).filter(x => x.id < EOT) })).filter(s => s.ids.length)
        const flat = text.flatMap(s => s.ids.map(x => x.id)), when = flat.length ? await this.times(hidden, now, flat, secs) : []
        let k = 0, end = 0
        for (const s of text) {
          const groups = groupWords(s.ids.map(x => x.id), vocab, now); let n = 0
          const words = tighten(groups.map(g => { const from = k + n, sure = s.ids.slice(n, n + g.ids.length); n += g.ids.length; return { text: g.text.trim(), start: when[from], end: when[k + n], p: sure.reduce((m, x) => m + x.p, 0) / sure.length } }).filter(w => /[\p{L}\p{N}]/u.test(w.text)))
          k += s.ids.length
          const belief = s.ids.reduce((n, x) => n + Math.log(Math.max(x.p, 1e-9)), 0) / s.ids.length
          if (!words.length || belief < UNSURE + 0.1 || NOTE.test(words.map(w => w.text).join(' '))) continue
          const rough = !believable(words, s.a, s.b)
          if (rough) spread(words.map(w => w.text), s.a, Math.min(secs, Math.max(s.b, s.a + 0.2))).forEach((t, i) => Object.assign(words[i], t))
          end = Math.max(end, words.at(-1)!.end)
          const out = fresh(words.map(w => ({ ...w, start: w.start + seek, end: w.end + seek })), told)
          told = [...told, ...out].slice(-12)
          heard ||= now
          if (out.length) q.onPiece({ words: out, rough })
        }
        let step = whole ? Math.max(parts.at(-1)!.b, Math.min(end, parts.at(-1)!.b + 1)) : secs
        // it sometimes stops early and leaves people talking. What is left is heard again, from where it stopped
        if (end > 1 && step - end > 2.5 && !silence(pcm.subarray(samples(end + 0.5), samples(step)), 0.01)) step = end
        seek += step > 0.5 ? step : secs
      } finally { hidden.dispose() }
    }
    q.onAt(q.length)
    return { lang: lang || heard }
  }
}
function softmax(x: Float32Array): Float32Array {
  let top = -Infinity, sum = 0; for (const v of x) if (v > top) top = v
  const o = new Float32Array(x.length); for (let i = 0; i < x.length; i++) sum += o[i] = Math.exp(x[i] - top)
  for (let i = 0; i < o.length; i++) o[i] /= sum
  return o
}
/** Nothing above a level, -60 dB if not said. */
function silence(x: Float32Array, top = 0.001): boolean { for (const v of x) if (v > top || v < -top) return false; return true }
/** A window can begin with the last words of the one before. They are not said again. */
function fresh(words: Heard[], told: Heard[]): Heard[] {
  const key = (w: Heard) => w.text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
  for (let n = Math.min(6, words.length, told.length); n > 0; n--) if (words[0].start < told.at(-1)!.end + 0.3 && told.slice(-n).every((w, i) => key(w) === key(words[i]))) return words.slice(n)
  return words
}
const samples = (secs: number) => Math.round(secs * RATE)
