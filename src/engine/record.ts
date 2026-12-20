// The microphone: permission, level, recording, and a file that every browser can play and seek in.
import { ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output, WebMOutputFormat } from 'mediabunny'
import type { Asset } from '../model/types'
import { importMedia } from '../store/library'

export type MicProblem = 'denied' | 'none' | 'busy' | 'unsupported'
export class MicError extends Error { constructor(readonly kind: MicProblem, cause?: unknown) { super(`Microphone: ${kind}`, { cause }) } }
export const micProblem = (e: unknown): MicProblem => {
  const n = (e as Error | undefined)?.name
  return n === 'NotAllowedError' || n === 'SecurityError' ? 'denied' : n === 'NotFoundError' || n === 'OverconstrainedError' ? 'none' : n === 'NotReadableError' || n === 'AbortError' ? 'busy' : 'unsupported'
}
/** Chrome and Firefox record WebM or Ogg, and iPhones record MP4. */
const TYPES = ['audio/webm;codecs=opus', 'audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus']

export interface Mic {
  id: string
  /** Loudest sample of the last moment, from 0 to 1. */
  level: () => number
  /** Resolves at the moment the recording begins. onEnd is called when the microphone goes away by itself. */
  start: (onEnd: () => void) => Promise<void>
  stop: () => Promise<Blob>
  close: () => void
}
export async function openMic(deviceId?: string): Promise<Mic> {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') throw new MicError('unsupported')
  let stream: MediaStream
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, ...(deviceId && { deviceId: { exact: deviceId } }) } }) } catch (e) { throw new MicError(micProblem(e), e) }
  const track = stream.getAudioTracks()[0], ctx = new AudioContext(), look = ctx.createAnalyser(), data = new Float32Array((look.fftSize = 1024))
  ctx.createMediaStreamSource(stream).connect(look)
  void ctx.resume().catch(() => {})
  let rec: MediaRecorder | null = null, parts: Blob[] = [], ended: Promise<Blob> | null = null, gone: (() => void) | null = null
  track.addEventListener('ended', () => gone?.())
  return {
    id: track.getSettings().deviceId ?? '',
    level: () => { look.getFloatTimeDomainData(data); let m = 0; for (const v of data) m = Math.max(m, Math.abs(v)); return Math.min(1, m) },
    start: onEnd => new Promise<void>((ok, fail) => {
      const mimeType = TYPES.find(t => MediaRecorder.isTypeSupported(t)), r = (rec = new MediaRecorder(stream, { ...(mimeType && { mimeType }), audioBitsPerSecond: 128000 })), mine: Blob[] = (parts = [])
      gone = onEnd
      ended = new Promise(done => r.addEventListener('stop', () => done(new Blob(mine, { type: (r.mimeType || mine[0]?.type || 'audio/mp4').split(';')[0] }))))
      r.addEventListener('dataavailable', e => { if (e.data.size) mine.push(e.data) })
      r.addEventListener('start', () => ok(), { once: true })
      r.addEventListener('error', e => { fail((e as ErrorEvent).error ?? new Error('Recording failed')); onEnd() })
      r.start(1000) // in pieces, so a long take does not sit in one buffer
    }),
    stop: async () => { gone = null; if (rec && rec.state !== 'inactive') rec.stop(); return (await ended) ?? new Blob(parts) },
    close: () => { gone = null; if (rec && rec.state !== 'inactive') rec.stop(); stream.getTracks().forEach(t => t.stop()); void ctx.close().catch(() => {}) },
  }
}
export const microphones = async () => (await navigator.mediaDevices?.enumerateDevices?.() ?? []).filter(d => d.kind === 'audioinput' && d.deviceId)

/** Recorders write files without a length or an index. The same sound is written again, not encoded again, in a normal file. */
async function tidy(blob: Blob): Promise<Blob> {
  const mp4 = blob.type.includes('mp4'), input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS })
  try {
    const target = new BufferTarget(), c = await Conversion.init({ input, output: new Output({ format: mp4 ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat(), target }), showWarnings: false })
    if (!c.isValid) return blob
    await c.execute()
    return new Blob([target.buffer!], { type: mp4 ? 'audio/mp4' : 'audio/webm' })
  } finally { input.dispose() }
}
/** Plain sound for browsers that record a format they cannot read back piece by piece, such as older iPhones. */
export function wav(b: Pick<AudioBuffer, 'length' | 'sampleRate' | 'getChannelData'>): Blob {
  const d = b.getChannelData(0), v = new DataView(new ArrayBuffer(44 + d.length * 2)), word = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)))
  word(0, 'RIFF'); v.setUint32(4, 36 + d.length * 2, true); word(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, b.sampleRate, true); v.setUint32(28, b.sampleRate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); word(36, 'data'); v.setUint32(40, d.length * 2, true)
  for (let i = 0; i < d.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, d[i])) * 32767, true)
  return new Blob([v.buffer], { type: 'audio/wav' })
}
const EXT: Record<string, string> = { 'audio/mp4': 'm4a', 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/wav': 'wav' }
/** Saves a take with the person's other files. */
export async function saveTake(blob: Blob, name: string): Promise<Asset> {
  const put = (b: Blob) => importMedia(b, `${name}.${EXT[b.type] ?? 'm4a'}`)
  const good = (a: Asset) => { if (!a.duration || !Number.isFinite(a.duration)) throw new Error('The recording has no length'); return a }
  try { return good(await put(await tidy(blob).catch(() => blob))) } catch (first) {
    const ctx = new OfflineAudioContext(1, 1, 48000), sound = await ctx.decodeAudioData(await blob.arrayBuffer()).catch(() => { throw first })
    return good(await put(wav(sound)))
  }
}
