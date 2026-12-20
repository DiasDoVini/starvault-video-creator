import { Animator, type AnimatorOptions } from './animator'

/** Every message gets exactly one answer, in order. */
export type Ask = { start: AnimatorOptions } | { sample: ArrayBuffer } | { frame: ArrayBuffer } | { finish: true }
export type Answer = { error?: string; bytes?: Uint8Array<ArrayBuffer>; sizes?: number[] }
let a: Animator
const say = (m: Answer, move: Transferable[] = []) => (self as unknown as Worker).postMessage(m, move)
let queue = Promise.resolve()
self.onmessage = ({ data: m }: MessageEvent<Ask>) => {
  queue = queue.then(async () => {
    try {
      if ('start' in m) a = new Animator(m.start)
      else if ('sample' in m) a.sample(new Uint8Array(m.sample))
      else if ('frame' in m) await a.frame(new Uint8Array(m.frame))
      else { const r = a.finish() as { bytes: Uint8Array<ArrayBuffer>; sizes: number[] }; return say(r, [r.bytes.buffer]) }
      say({})
    } catch (e) { say({ error: (e as Error).message }) }
  })
}
