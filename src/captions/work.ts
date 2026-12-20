// The work both workers do. They only differ in the engine, so a phone never downloads the one it cannot use.
import type { InferenceSession } from 'onnxruntime-web'
import type { Files } from './models'
import { Whisper, type Parts, type Piece, type Shape } from './whisper'
import { Vocab } from './words'

export interface Job { cache: string; files: Files; shape: Shape; length: number; lang?: string; names?: string }
export type Told = { need: [from: number, to: number] } | { loaded: number } | { at: number } | { piece: Piece } | { lang: string } | { done: string } | { error: string; loading: boolean }
type Engine = Parts['ort'] & { InferenceSession: { create(m: Uint8Array, o: InferenceSession.SessionOptions): Promise<InferenceSession> }; env: { logLevel?: string; wasm: { numThreads?: number; wasmBinary?: ArrayBufferLike | Uint8Array } } }

export function serve(ort: Engine, gpu: boolean) {
  const post = (m: Told) => postMessage(m); let give: ((x: Float32Array) => void) | undefined
  const work = async (j: Job) => {
    let loading = true
    try {
      const cache = await caches.open(j.cache), get = async (url: string) => { const r = await cache.match(url); if (!r) throw new Error('A file of the speech model is missing'); return r }
      const bytes = async (url: string) => new Uint8Array(await (await get(url)).arrayBuffer())
      // GitHub Pages does not let a page share memory between threads, so there is one. Given the file, the engine fetches nothing
      ort.env.logLevel = 'error'; ort.env.wasm.numThreads = 1; ort.env.wasm.wasmBinary = await bytes(j.files.wasm.url)
      const stay: Record<string, 'gpu-buffer'> = {}, o: InferenceSession.SessionOptions = { executionProviders: [gpu ? 'webgpu' : 'wasm'] }
      for (let l = 0; l < j.shape.layers; l++) for (const a of ['decoder', 'encoder']) for (const k of ['key', 'value']) stay[`present.${l}.${a}.${k}`] = 'gpu-buffer'
      const encoder = await ort.InferenceSession.create(await bytes(j.files.encoder.url), { ...o, ...(gpu && { preferredOutputLocation: 'gpu-buffer' as const }) })
      post({ loaded: 0.4 })
      const decoder = await ort.InferenceSession.create(await bytes(j.files.decoder.url), { ...o, ...(gpu && { preferredOutputLocation: stay }) })
      const vocab = new Vocab(await (await get(j.files.vocab.url)).json())
      post({ loaded: 1 }); loading = false
      const r = await new Whisper({ ort, encoder, decoder, shape: j.shape, vocab }).listen({
        length: j.length, lang: j.lang, names: j.names, sound: (from, to) => new Promise(ok => { give = ok; post({ need: [from, to] }) }),
        onPiece: piece => post({ piece }), onAt: at => post({ at }), onLang: lang => post({ lang }),
      })
      post({ done: r.lang })
    } catch (e) { post({ error: String((e as Error)?.message ?? e).slice(0, 600), loading }) }
  }
  onmessage = (e: MessageEvent<{ job: Job } | { pcm: Float32Array }>) => { if ('job' in e.data) void work(e.data.job); else { const g = give; give = undefined; g?.(e.data.pcm) } }
}
