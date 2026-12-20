// Decodes a file piece by piece and hands the pieces to the Listener. Nothing of the decoded sound is kept.
import { ALL_FORMATS, AudioSampleSink, BlobSource, Input } from 'mediabunny'
import { Listener, fitBeat } from './beats'

type Ask = { id: number; file: Blob } | { id: number; hits: Uint8Array; low: Uint8Array; bpm: number; first?: number; reach?: number }
async function listen(file: Blob, tell: (p: number) => void) {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS })
  try {
    const track = await input.getPrimaryAudioTrack()
    if (!track || !(await track.canDecode())) throw new Error('This browser cannot decode that audio')
    const total = await input.computeDuration(), planes: Float32Array[] = []; let ear: Listener | undefined, last = 0
    for await (const s of new AudioSampleSink(track).samples()) {
      ear ??= new Listener(s.sampleRate)
      const n = s.numberOfFrames, ch = Math.min(2, s.numberOfChannels)
      for (let i = 0; i < ch; i++) { if ((planes[i]?.length ?? 0) < n) planes[i] = new Float32Array(n); s.copyTo(planes[i].subarray(0, n), { planeIndex: i, format: 'f32-planar' }) }
      const skip = Math.max(0, Math.round(-s.timestamp * s.sampleRate)) // some files start with sound from before zero
      if (skip < n) ear.push(planes.slice(0, ch).map(p => p.subarray(skip, n)), Math.max(0, s.timestamp))
      const t = s.timestamp; s.close()
      if (t - last > 5) { last = t; tell(Math.min(1, t / total)) }
    }
    if (!ear) throw new Error('No sound in this file')
    return ear.end()
  } finally { input.dispose() }
}
const post = (m: unknown, move: Transferable[] = []) => (self as unknown as Worker).postMessage(m, move)
self.onmessage = async (e: MessageEvent<Ask>) => {
  const q = e.data
  try {
    if ('file' in q) { const h = await listen(q.file, p => post({ id: q.id, p })); post({ id: q.id, ok: h }, [h.wave.buffer, h.hits.buffer, h.low.buffer]) }
    else post({ id: q.id, ok: fitBeat(q.hits, q.low, q.bpm, q.first, q.reach) })
  } catch (err) { post({ id: q.id, error: err instanceof Error ? err.message : String(err) }) }
}
