// The speech models: what they are made of, where they come from, and how they are kept in this browser. Nothing here runs before somebody asks for captions.
import cpuWasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import gpuWasm from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url'
import cpuCode from './cpu.worker.ts?worker&url'
import gpuCode from './gpu.worker.ts?worker&url'
import { tr } from '../i18n'
import { SPEECH as CACHE } from '../sw/rules'
import type { Shape } from './whisper'

export type ModelId = 'light' | 'precise'
export type Device = 'gpu' | 'cpu'
export interface Part { url: string; /** 0 when it is not known. */ size: number; /** Only for files that come from another site. */ sha?: string; /** What travels, when it is compressed on the way. */ wire?: number }
export interface Files { encoder: Part; decoder: Part; vocab: Part; wasm: Part; code: Part }
/** Who the files come from, as shown to people. */
export const FROM = 'huggingface.co'
/** Its own place, away from the caches of the site, which are erased when a version goes away. */
export { SPEECH as CACHE } from '../sw/rules'

const hub = (repo: string, rev: string) => (file: string, size: number, sha: string): Part => ({ url: `https://${FROM}/onnx-community/${repo}/resolve/${rev}/${file}`, size, sha })
const base = hub('whisper-base_timestamped', '608c49e61301901684bc36cac8f74b95ff6b5a8e'), small = hub('whisper-small_timestamped', '65caa70f294b46e1c33ff820aae6b16d048ab818')
const words = (from: typeof base) => from('vocab.json', 1036584, '50d6a919f0a0601d56a04eb583c780d18553aa388254ba3158eb6a00f13e2c1a')
const engine = (url: string, size: number, wire: number): Part => ({ url: new URL(url, globalThis.location?.href ?? 'http://localhost/').href, size, wire })
const ENGINE: Record<Device, Pick<Files, 'wasm' | 'code'>> = { gpu: { wasm: engine(gpuWasm, 28747738, 7.2e6), code: engine(gpuCode, 0, 4e4) }, cpu: { wasm: engine(cpuWasm, 14848852, 3.8e6), code: engine(cpuCode, 0, 3e4) } }
interface Model { shape: Shape; gpu: Omit<Files, 'wasm' | 'code'>; cpu: Omit<Files, 'wasm' | 'code'> }
export const MODELS: Record<ModelId, Model> = {
  light: {
    shape: { layers: 6, heads: 8, follow: [[3, 1], [4, 2], [4, 3], [4, 7], [5, 1], [5, 2], [5, 4], [5, 6]] },
    gpu: { encoder: base('onnx/encoder_model_q4.onnx', 18771046, '0df94e35822653ba16e23c3f19f05b9b7fe7aae97884d1b277e02044f33c4880'), decoder: base('onnx/decoder_model_merged_q4f16.onnx', 68541844, '3632b9165f4cf210be96c63cb7f18f7b676ea1c667877fa1e6250e44b5d0c3c4'), vocab: words(base) },
    cpu: { encoder: base('onnx/encoder_model_quantized.onnx', 23159167, '2714484ebe1bae7c1646e8eadb768bb9d415cf11763466d21f23039a29c62e6f'), decoder: base('onnx/decoder_model_merged_quantized.onnx', 53712708, 'cf9a8d5bcddc0917a0078135b484cedcaf44f28909cd91910abd29dced9171db'), vocab: words(base) },
  },
  precise: {
    shape: { layers: 12, heads: 12, follow: [[5, 3], [5, 9], [8, 0], [8, 4], [8, 7], [8, 8], [9, 0], [9, 7], [9, 9], [10, 5]] },
    gpu: { encoder: small('onnx/encoder_model_q4.onnx', 66178491, '433fc34451d145ff5cc3e80cfeef42f9d0d91886fdcba02ec6e70075f1d1d53f'), decoder: small('onnx/decoder_model_merged_q4f16.onnx', 145778021, '708b42858883a7edc9a3edaf182dd4fa7a78af6963ea5a881decb6024acb1bd9'), vocab: words(small) },
    cpu: { encoder: small('onnx/encoder_model_quantized.onnx', 92240498, '9f5635b596e6084045c7426ca6f6f99db8ce606ea895397c3b4a3c0aa3f9b070'), decoder: small('onnx/decoder_model_merged_quantized.onnx', 156795750, 'c831996a6d5a535cf17447b0d7ecc36da6b72696e6fb906852ba6136b9199abb'), vocab: words(small) },
  },
}
export const filesOf = (m: ModelId, d: Device): Files => ({ ...MODELS[m][d], ...ENGINE[d] })
const listOf = (f: Files) => [f.code, f.vocab, f.wasm, f.encoder, f.decoder], wire = (f: Part) => f.wire ?? f.size
export const megabytes = (bytes: number) => Math.max(1, Math.round(bytes / 1e6))

/* ---------- what this device can do ---------- */
const SLOW = 'starvault-speech-cpu', RUNNING = 'starvault-speech-running'
const note = (k: string, v?: string | null): string | null => { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v) } catch { /* private mode */ } return null }
/** The graphics card failed here before, so the processor does the work from now on. */
export const useProcessor = () => note(SLOW, '1')
let found: Promise<Device> | undefined
export function device(): Promise<Device> {
  if (note(SLOW)) return Promise.resolve('cpu')
  return (found ??= (async () => {
    const gpu = (navigator as { gpu?: { requestAdapter(o?: object): Promise<{ features: Set<string>; limits: Record<string, number>; info?: { isFallbackAdapter?: boolean } } | null> } }).gpu
    const a = await gpu?.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null)
    return a && a.features.has('shader-f16') && !a.info?.isFallbackAdapter && a.limits.maxBufferSize >= 2 ** 28 ? 'gpu' : 'cpu'
  })())
}
/** In GB, rounded by the browser. Not every browser tells. */
export const memory = (): number | undefined => (navigator as { deviceMemory?: number }).deviceMemory
export const tooWeak = (m: ModelId) => { const gb = memory(); return gb !== undefined && gb < (m === 'precise' ? 4 : 2) }
export const hungry = () => tr('This device does not have enough free memory to listen to speech. Close other apps and tabs, use the fast model, or write the captions on a computer and bring them here as a .srt file', 'Este aparelho não tem memória livre suficiente para ouvir a fala. Feche outros apps e abas, use o modelo rápido ou faça as legendas em um computador e traga-as para cá em um arquivo .srt')
/** Remembers that the model is at work, so that a tab that dies in the middle can be explained the next time. */
export const running = (m: ModelId | null) => note(RUNNING, m)
export const diedWith = () => note(RUNNING) as ModelId | null
if (typeof window !== 'undefined') window.addEventListener('pagehide', () => running(null))

/* ---------- kept in this browser ---------- */
const check = () => { if (!('caches' in globalThis)) throw new Error(tr('This browser cannot keep the speech model here. Open the site through https and outside a private window', 'Este navegador não consegue guardar o modelo de fala aqui. Abra o site por https e fora de uma janela anônima')) }
const open = () => { check(); return caches.open(CACHE) }
/** What still has to be downloaded, in bytes, and what the whole model takes. */
export async function missing(m: ModelId, d: Device): Promise<{ left: number; all: number }> {
  check(); const list = listOf(filesOf(m, d)), cache = (await caches.has(CACHE)) ? await caches.open(CACHE) : undefined, all = list.reduce((n, f) => n + wire(f), 0); let left = 0
  for (const f of list) if (!(await cache?.match(f.url))) left += wire(f)
  return { left, all }
}
/** Bytes that the saved models take. */
export async function keptBytes(): Promise<number> {
  if (!('caches' in globalThis) || !(await caches.has(CACHE))) return 0
  let n = 0; for (const r of await (await caches.open(CACHE)).matchAll()) n += Number(r.headers.get('X-Size')) || 0
  return n
}
export const removeModels = async () => { await caches.delete(CACHE); running(null); note(SLOW, null); found = undefined }

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('')
/** Downloads what is missing. Files that were finished stay, so a second try goes on from there. */
export async function download(m: ModelId, d: Device, signal: AbortSignal, tell: (done: number, all: number) => void): Promise<void> {
  const list = listOf(filesOf(m, d)), cache = await open(), todo: Part[] = []
  for (const f of list) if (!(await cache.match(f.url))) todo.push(f)
  const all = todo.reduce((n, f) => n + wire(f), 0); let before = 0
  if (!todo.length) return
  const room = await navigator.storage?.estimate?.().catch(() => null), full = () => new Error(tr(`This browser has no room for the speech model. It needs about ${megabytes(todo.reduce((n, f) => n + f.size, 0))} MB free`, `Este navegador não tem espaço para o modelo de fala. Ele precisa de cerca de ${megabytes(todo.reduce((n, f) => n + f.size, 0))} MB livres`))
  if (room?.quota && room.quota - (room.usage ?? 0) < todo.reduce((n, f) => n + f.size, 0) * 1.1) throw full()
  tell(0, all)
  for (const f of todo) {
    const body = await fetchPart(f, signal, n => tell(before + Math.min(1, f.size ? n / f.size : 1) * wire(f), all))
    if (signal.aborted) throw signal.reason
    try { await cache.put(f.url, new Response(body, { headers: { 'Content-Type': f.size ? 'application/octet-stream' : 'text/javascript', 'X-Size': String(body.size) } })) } catch (e) { throw (e as Error).name === 'QuotaExceededError' ? full() : e }
    before += wire(f)
  }
  // engines of versions of the site that are gone
  const wanted = new Set((['light', 'precise'] as const).flatMap(a => (['gpu', 'cpu'] as const).flatMap(b => listOf(filesOf(a, b)).map(f => f.url))))
  for (const q of await cache.keys()) if (!wanted.has(q.url)) await cache.delete(q)
}
async function fetchPart(f: Part, signal: AbortSignal, tell: (n: number) => void): Promise<Blob> {
  const lost = () => new Error(tr('The download of the speech model stopped. Check the connection and try again. What already arrived is kept', 'O download do modelo de fala parou. Confira a conexão e tente de novo. O que já chegou fica guardado'))
  const own = new AbortController(), stop = () => own.abort(signal.reason); let timer = 0
  const wait = () => { clearTimeout(timer); timer = setTimeout(() => own.abort(), 45e3) as unknown as number }
  signal.addEventListener('abort', stop); if (signal.aborted) throw signal.reason
  try {
    wait()
    const r = await fetch(f.url, { signal: own.signal, credentials: 'omit', referrerPolicy: 'no-referrer' })
    if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`)
    const chunks: BlobPart[] = [], reader = r.body.getReader(); let n = 0
    for (;;) { const { done, value } = await reader.read(); if (done) break; wait(); chunks.push(value); tell(n += value.length) }
    const body = new Blob(chunks)
    if (f.size && body.size !== f.size) throw new Error(`${body.size} bytes instead of ${f.size}`)
    if (f.sha && hex(await crypto.subtle.digest('SHA-256', await body.arrayBuffer())) !== f.sha) throw new Error('the file is not the expected one')
    return body
  } catch (e) { if (signal.aborted) throw signal.reason; console.warn('Speech model', f.url, e); throw lost() } finally { clearTimeout(timer); signal.removeEventListener('abort', stop) }
}
