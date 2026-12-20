// From the tokens of Whisper to words with times. Nothing here needs the model, so it can be tested alone.
export const EOT = 50257, SOT = 50258, LANG = 50259, TRANSCRIBE = 50359, PREV = 50361, NO_SPEECH = 50362, NO_TIMES = 50363, TIMES = 50364
/** The order is that of the model: the token of a language is LANG plus its place here. */
export const LANGS = 'en zh de es ru ko fr ja pt tr pl ca nl ar sv it id hi fi vi he uk el ms cs ro da hu ta no th ur hr bg lt la mi ml cy sk te fa lv bn sr az sl kn et mk br eu is hy ne mn bs kk sq sw gl mr pa si km sn yo so af oc ka be tg sd gu am yi lo uz fo ht ps tk nn mt sa lb my bo tl mg as tt haw ln ha ba jw su'.split(' ')
/** Languages written without spaces between words. */
const TIGHT = ['zh', 'ja', 'th', 'lo', 'my', 'km', 'bo']

/** Whisper writes bytes as printable letters. This is the way back. */
const BYTE: Record<string, number> = {}
for (let b = 0, n = 0; b < 256; b++) BYTE[String.fromCharCode((b >= 33 && b <= 126) || (b >= 161 && b <= 172) || b >= 174 ? b : 256 + n++)] = b
export class Vocab {
  private bytes: (Uint8Array | undefined)[] = []; private ids = new Map<string, number>(); private longest = 0
  constructor(vocab: Record<string, number>) { for (const [t, id] of Object.entries(vocab)) if (id < EOT) { this.bytes[id] = Uint8Array.from(t, c => BYTE[c] ?? 63); this.ids.set(t, id); this.longest = Math.max(this.longest, t.length) } }
  /** null while the bytes stop in the middle of a letter. */
  text(ids: number[], half = false): string | null {
    const all = new Uint8Array(ids.reduce((n, i) => n + (this.bytes[i]?.length ?? 0), 0)); let at = 0
    for (const i of ids) { const b = this.bytes[i]; if (b) { all.set(b, at); at += b.length } }
    try { return new TextDecoder('utf-8', { fatal: !half }).decode(all) } catch { return null }
  }
  /** Tokens for a text, always taking the longest piece that fits. Good enough for a hint about names. */
  encode(text: string): number[] {
    const letters = Object.entries(BYTE).reduce<string[]>((a, [c, b]) => { a[b] = c; return a }, []), s = Array.from(new TextEncoder().encode(text), b => letters[b]).join(''), out: number[] = []
    for (let i = 0; i < s.length;) { let n = Math.min(this.longest, s.length - i); while (n > 1 && !this.ids.has(s.slice(i, i + n))) n--; const id = this.ids.get(s.slice(i, i + n)); if (id !== undefined) out.push(id); i += n }
    return out
  }
}

export interface Heard { text: string; start: number; end: number; /** How sure the model is, from 0 to 1. */ p: number }
export interface Group { ids: number[]; text: string }
const BEFORE = '"\'“¿([{-«', AFTER = '"\'.。,，!！?？:：”)]}、%»…'
/** Groups tokens into words. Punctuation stays with the word it belongs to. */
export function groupWords(ids: number[], v: Vocab, lang: string): Group[] {
  const whole: Group[] = []; let cur: number[] = []
  for (const id of ids) { cur.push(id); const t = v.text(cur); if (t !== null) { whole.push({ ids: cur, text: t }); cur = [] } }
  if (cur.length) whole.push({ ids: cur, text: v.text(cur, true)!.replaceAll('\ufffd', '') })
  const words: Group[] = [], only = (t: string, set: string) => t.trim() !== '' && [...t.trim()].every(c => set.includes(c))
  for (const g of whole) {
    // now and then the space after a comma is missing
    const last = words.at(-1), next = last && (/\p{L}[,;:!?]$/u.test(last.text) && /^\p{L}/u.test(g.text) || /\p{L}{3}\.$/u.test(last.text) && /^\p{Lu}/u.test(g.text)), joins = last && !next && (TIGHT.includes(lang) ? false : !g.text.startsWith(' ') || !g.text.trim())
    if (last && (joins || only(g.text, AFTER) && !g.text.startsWith(' '))) { last.ids = [...last.ids, ...g.ids]; last.text += g.text } else words.push({ ids: [...g.ids], text: g.text })
  }
  for (let i = words.length - 2; i >= 0; i--) if (only(words[i].text, BEFORE) && words[i].text.startsWith(' ')) { words[i + 1] = { ids: [...words[i].ids, ...words[i + 1].ids], text: words[i].text + words[i + 1].text.trimStart() }; words.splice(i, 1) }
  return words
}

/** The cheapest path through a table of tokens by frames. Returns the first frame of each token. */
export function align(cost: Float32Array, rows: number, cols: number): Int32Array {
  const trace = new Uint8Array(rows * cols); let prev = new Float64Array(cols), cur = new Float64Array(cols)
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const diag = i && j ? prev[j - 1] : i || j ? Infinity : 0, up = i ? prev[j] : Infinity, left = j ? cur[j - 1] : Infinity
      const way = diag <= up && diag <= left ? 0 : up < left ? 1 : 2
      cur[j] = cost[i * cols + j] + (way === 0 ? diag : way === 1 ? up : left); trace[i * cols + j] = way
    }
    [prev, cur] = [cur, prev]
  }
  const first = new Int32Array(rows)
  for (let i = rows - 1, j = cols - 1; i >= 0 && j >= 0;) { first[i] = j; const w = trace[i * cols + j]; if (w === 0) { i--; j-- } else if (w === 1) i--; else j-- }
  return first
}
/** Attention of the chosen heads, one table after the other, as a cost: each head is made comparable, smoothed along the time and averaged. */
export function attentionCost(heads: Float32Array[], rows: number, cols: number): Float32Array {
  const out = new Float32Array(rows * cols), row = new Float32Array(cols), seven = new Float32Array(7), mean = new Float64Array(cols), dev = new Float64Array(cols)
  for (const h of heads) {
    mean.fill(0); dev.fill(0)
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) mean[j] += h[i * cols + j] / rows
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) dev[j] += (h[i * cols + j] - mean[j]) ** 2 / rows
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < cols; j++) row[j] = (h[i * cols + j] - mean[j]) / (Math.sqrt(dev[j]) || 1)
      for (let j = 0; j < cols; j++) { for (let k = -3; k <= 3; k++) { const q = j + k; seven[k + 3] = row[q < 0 ? -q : q >= cols ? 2 * cols - 2 - q : q] ?? 0 } seven.sort(); out[i * cols + j] -= seven[3] / heads.length }
    }
  }
  return out
}

/** Spreads words over a stretch of time by how long they are to say. */
export function spread(words: string[], start: number, end: number): { start: number; end: number }[] {
  const size = words.map(w => 2 + [...w.trim()].length), all = size.reduce((a, b) => a + b, 0) || 1; let at = start
  return size.map(n => { const s = at; at += ((end - start) * n) / all; return { start: s, end: at } })
}
/** A word next to a pause can swallow it. Nobody says "the" for twenty seconds: the first word of a segment starts later, the others end earlier. */
export function tighten<T extends { text: string; start: number; end: number }>(words: T[]): T[] {
  return words.map((w, i) => { const most = 1 + [...w.text].length * 0.08; return w.end - w.start <= most ? w : i ? { ...w, end: w.start + most } : { ...w, start: w.end - most } })
}
/** Whether the times of a segment can be used: in order, mostly with a length of their own, and near the segment. */
export function believable(w: { start: number; end: number }[], start: number, end: number): boolean {
  if (w.some((x, i) => !Number.isFinite(x.start) || x.end < x.start || (i && x.start < w[i - 1].start))) return false
  const flat = w.filter(x => x.end - x.start < 0.021).length
  return flat <= Math.max(1, w.length * 0.3) && w[0].start > start - 2 && w.at(-1)!.end < end + 2
}
/** The model started to repeat itself, which it does over music and noise. */
export function loops(ids: number[]): boolean {
  if (ids.length < 24) return false
  const seen = new Set<string>(); for (let i = 0; i + 4 <= ids.length; i++) seen.add(ids.slice(i, i + 4).join())
  return seen.size < (ids.length - 3) * 0.45
}
