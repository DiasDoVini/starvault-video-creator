// Frame-accurate rendering. Decodes with WebCodecs, so it works the same in a background tab.
import {
  ALL_FORMATS, AudioBufferSink, AudioBufferSource, BlobSource, BufferTarget, CanvasSource, Input, Mp4OutputFormat, Output, StreamTarget, VideoSampleSink, WebMOutputFormat,
  getFirstEncodableAudioCodec, getFirstEncodableVideoCodec, type StreamTargetChunk, type VideoSample,
} from 'mediabunny'
import { tr } from '../i18n'
import { clipEnd, projectDuration } from '../model/ops'
import type { Clip, Project } from '../model/types'
import { levelAt, type Point } from '../model/voice'
import { assetBlob, getAsset, onForget } from '../store/library'
import { missed } from './chroma'
import { duckOf } from './duck'
import { activeItems, drawFrame, loadFonts, sourceTime, type Ctx, type Frame } from './render'

const bitmaps = new Map<string, Promise<ImageBitmap>>()
function bitmap(ref: string) {
  let p = bitmaps.get(ref)
  if (!p) {
    p = assetBlob(ref).then(b => createImageBitmap(b))
    bitmaps.set(ref, p); p.catch(() => bitmaps.delete(ref))
    if (bitmaps.size > 60) bitmaps.delete(bitmaps.keys().next().value!)
  }
  return p
}
// pictures of a scene that was only looked at leave the memory soon after. A drawing that is still going on has time to end
onForget.add(ref => { const b = bitmaps.get(ref); bitmaps.delete(ref); setTimeout(() => void b?.then(x => x.close(), () => {}), 3000) })
export const openInput = async (ref: string) => new Input({ source: new BlobSource(await assetBlob(ref)), formats: ALL_FORMATS })

function sampleFrame(s: VideoSample): Frame {
  if (!s.rotation) return { img: s.toCanvasImageSource(), w: s.displayWidth, h: s.displayHeight }
  const c = new OffscreenCanvas(s.displayWidth, s.displayHeight)
  s.draw(c.getContext('2d')!, 0, 0)
  return { img: c, w: c.width, h: c.height }
}
/** Reads one video forward through a known list of times. */
class Reader {
  private cur: VideoSample | null = null
  private constructor(private input: Input, private it: AsyncGenerator<VideoSample | null>) {}
  static async open(ref: string, times: number[]) {
    const input = await openInput(ref), track = await input.getPrimaryVideoTrack()
    if (!track || !(await track.canDecode())) { input.dispose(); throw new Error(`This browser cannot decode "${getAsset(ref)?.name ?? ref}"`) }
    const first = await track.getFirstTimestamp()
    return new Reader(input, new VideoSampleSink(track).samplesAtTimestamps(times.map(t => Math.max(first, t + 0.001))))
  }
  async next() { const r = await this.it.next(); if (!r.done && r.value) { this.cur?.close(); this.cur = r.value } return this.cur }
  async close() { this.cur?.close(); this.cur = null; await this.it.return(undefined); this.input.dispose() }
}
/** Draws through fn and refuses a picture whose background should be gone and is not. The card may come back, so it tries twice. */
function keyed(fn: () => void) { for (let i = 0; ; i++) { const n = missed(); fn(); if (missed() === n) return; if (i) throw new Error(tr('The graphics card is not available, so the background of a clip could not be removed. Reload the page, or turn on hardware acceleration in the browser settings, and try again', 'A placa de vídeo não está disponível, então o fundo de um clipe não pôde ser removido. Recarregue a página ou ative a aceleração de hardware nas configurações do navegador e tente de novo')) } }
const videoClips = (p: Project, t: number) => activeItems(p, t).flatMap(i => [{ clip: i.clip, lt: i.lt }, ...(i.prev ? [i.prev] : [])])

export interface StillOptions { width?: number; type?: 'image/png' | 'image/jpeg' | 'image/webp'; quality?: number; transparent?: boolean }
async function paintStill(p: Project, t: number, w: number, h: number, transparent = false) {
  await loadFonts()
  const cv = new OffscreenCanvas(w, h), ctx = cv.getContext('2d')!, frames = new Map<string, Frame>(), readers: Reader[] = []
  try {
    for (const { clip: c, lt } of videoClips(p, t)) {
      if (!c.asset || !getAsset(c.asset)) continue
      if (c.type === 'image') { const b = await bitmap(c.asset); frames.set(c.id, { img: b, w: b.width, h: b.height }) }
      if (c.type === 'video') { const r = await Reader.open(c.asset, [sourceTime(c, lt, getAsset(c.asset)?.duration)]); readers.push(r); const s = await r.next(); if (s) { const f = sampleFrame(s), k = new OffscreenCanvas(f.w, f.h); k.getContext('2d')!.drawImage(f.img, 0, 0, f.w, f.h); frames.set(c.id, { img: k, w: f.w, h: f.h }) } }
    }
    ctx.scale(w / p.width, h / p.height)
    keyed(() => drawFrame(ctx, p, t, c => frames.get(c.id) ?? null, { transparent }))
  } finally { await Promise.all(readers.map(r => r.close())) }
  return cv
}
export async function renderStill(p: Project, t: number, o: StillOptions = {}): Promise<Blob> {
  const w = Math.max(16, Math.round(o.width ?? p.width)), h = Math.max(16, Math.round((w * p.height) / p.width)), d = projectDuration(p)
  const cv = await paintStill(p, d && t >= d ? d - 0.001 : t, w, h, o.transparent && o.type !== 'image/jpeg')
  return cv.convertToBlob({ type: o.type ?? 'image/png', quality: o.quality ?? 0.92 })
}

/* ---------- audio ---------- */
const RATE = 48000
class Mixer {
  private sinks = new Map<string, Promise<{ input: Input; sink: AudioBufferSink; dur: number } | null>>()
  readonly clips: Clip[]
  private duck: Point[]
  constructor(p: Project) {
    this.duck = duckOf(p)
    this.clips = p.tracks.filter(t => !t.muted).flatMap(t => t.clips).filter(c => (c.type === 'audio' || c.type === 'video') && c.volume > 0 && !c.freeze && getAsset(c.asset)?.audio)
  }
  private sink(ref: string) {
    let s = this.sinks.get(ref)
    if (!s) this.sinks.set(ref, (s = (async () => {
      const input = await openInput(ref), track = await input.getPrimaryAudioTrack()
      if (!track || !(await track.canDecode())) { input.dispose(); return null }
      return { input, sink: new AudioBufferSink(track), dur: getAsset(ref)?.duration ?? (await input.computeDuration()) }
    })()))
    return s
  }
  /** Mixes the timeline between a and b, in seconds. */
  async chunk(a: number, b: number): Promise<AudioBuffer> {
    const ctx = new OfflineAudioContext(2, Math.max(1, Math.round((b - a) * RATE)), RATE)
    for (const c of this.clips) {
      const from = Math.max(a, c.start), to = Math.min(b, clipEnd(c))
      if (to <= from) continue
      const s = await this.sink(c.asset!)
      if (!s) continue
      const gain = ctx.createGain()
      if (c.voice || !this.duck.length) gain.connect(ctx.destination)
      else { // a second gain follows the narration, with the same curve as the preview
        const under = ctx.createGain(); gain.connect(under); under.connect(ctx.destination)
        under.gain.setValueAtTime(levelAt(this.duck, from), from - a)
        for (const t of [...this.duck.map(q => q.t).filter(t => t > from && t < to), to]) under.gain.linearRampToValueAtTime(levelAt(this.duck, t), t - a)
      }
      const level = (t: number) => c.volume * Math.min(1, c.fadeIn ? (t - c.start) / c.fadeIn : 1) * Math.min(1, c.fadeOut ? (clipEnd(c) - t) / c.fadeOut : 1)
      const marks = [from, c.start + c.fadeIn, clipEnd(c) - c.fadeOut, to].filter(t => t >= from && t <= to).sort((x, y) => x - y)
      gain.gain.setValueAtTime(Math.max(0, level(from)), from - a)
      for (const t of marks) gain.gain.linearRampToValueAtTime(Math.max(0, level(t)), t - a)
      for (let pos = from; pos < to - 1e-4;) {
        let src = c.in + (pos - c.start) * c.speed
        if (c.loop) src %= s.dur
        const len = Math.min(to - pos, (s.dur - src) / c.speed)
        if (len <= 1e-4) break
        const buf = await gather(s.sink, src, src + len * c.speed)
        if (buf) { const n = ctx.createBufferSource(); n.buffer = buf; n.playbackRate.value = c.speed; n.connect(gain); n.start(pos - a, 0, len * c.speed) }
        pos += len
      }
    }
    return ctx.startRendering()
  }
  async close() { for (const s of this.sinks.values()) (await s.catch(() => null))?.input.dispose() }
}
/** Joins decoded packets into one gapless buffer. */
export async function gather(sink: AudioBufferSink, from: number, to: number): Promise<AudioBuffer | null> {
  let out: AudioBuffer | null = null
  for await (const { buffer, timestamp } of sink.buffers(Math.max(0, from), to)) {
    const sr = buffer.sampleRate
    out ??= new AudioBuffer({ length: Math.max(1, Math.ceil((to - from) * sr)), numberOfChannels: Math.min(2, buffer.numberOfChannels), sampleRate: sr })
    const at = Math.round((timestamp - from) * sr)
    for (let ch = 0; ch < out.numberOfChannels; ch++) {
      const d = buffer.getChannelData(ch), skip = Math.max(0, -at), room = out.length - Math.max(0, at)
      if (room > 0 && skip < d.length) out.copyToChannel(d.subarray(skip, Math.min(d.length, skip + room)), ch, Math.max(0, at))
    }
  }
  return out
}

/* ---------- video ---------- */
export interface ExportOptions { height?: number; fps?: number; format?: 'mp4' | 'webm'; quality?: 'draft' | 'standard' | 'high'; from?: number; to?: number; /** Keeps the background see-through. Only in a WebM. */ transparent?: boolean }
const BPP = { draft: 0.05, standard: 0.1, high: 0.18 }
export const canExport = () => typeof VideoEncoder !== 'undefined' && typeof OffscreenCanvas !== 'undefined'
const even = (n: number) => Math.max(2, Math.round(n / 2) * 2)

async function makeTarget(ext: string): Promise<{ target: StreamTarget | BufferTarget; done: () => Promise<Blob>; drop: () => Promise<void> }> {
  try { // stream to the browser's private disk, so long videos do not need to fit in memory
    const root = await navigator.storage.getDirectory(), dir = await root.getDirectoryHandle('exports', { create: true })
    for await (const name of (dir as unknown as { keys(): AsyncIterable<string> }).keys()) await dir.removeEntry(name).catch(() => {})
    const name = `${Date.now()}.${ext}`, file = await dir.getFileHandle(name, { create: true }), writable = await file.createWritable()
    return { target: new StreamTarget(writable as unknown as WritableStream<StreamTargetChunk>, { chunked: true }), done: () => file.getFile(), drop: () => dir.removeEntry(name).catch(() => {}) }
  } catch {
    const target = new BufferTarget()
    return { target, done: async () => new Blob([target.buffer!]), drop: async () => {} }
  }
}

/** Paints a stretch of the timeline on the canvas, frame by frame and in order. */
export async function paintFrames(p: Project, cv: OffscreenCanvas, { from, to, fps, transparent }: { from: number; to: number; fps: number; transparent?: boolean }, each: (i: number, t: number, frames: number) => Promise<unknown>, signal?: AbortSignal) {
  const total = projectDuration(p), { width: W, height: H } = cv, ctx = cv.getContext('2d', { alpha: !!transparent })! as Ctx
  // plan every source time up front, so each file is decoded once and in order
  const frames = Math.max(1, Math.round((to - from) * fps)), plan = new Map<string, { clip: Clip; times: number[]; last: number }>()
  const timeOf = (i: number) => Math.min(from + i / fps, total - 1e-4)
  for (let i = 0; i < frames; i++) for (const { clip, lt } of videoClips(p, timeOf(i))) {
    if (clip.type !== 'video' || !getAsset(clip.asset)) continue
    const e = plan.get(clip.id) ?? { clip, times: [], last: 0 }
    e.times.push(sourceTime(clip, lt, getAsset(clip.asset)?.duration)); e.last = i; plan.set(clip.id, e)
  }
  const readers = new Map<string, Reader>()
  try {
    for (let i = 0; i < frames; i++) {
      signal?.throwIfAborted()
      const t = timeOf(i)
      const samples = new Map<string, VideoSample>(), stills = new Map<string, ImageBitmap>()
      for (const { clip: c } of videoClips(p, t)) {
        if (!c.asset || !getAsset(c.asset)) continue
        if (c.type === 'image') stills.set(c.id, await bitmap(c.asset))
        if (c.type === 'video') {
          let r = readers.get(c.id)
          if (!r) readers.set(c.id, (r = await Reader.open(c.asset, plan.get(c.id)!.times)))
          const s = await r.next(); if (s) samples.set(c.id, s)
        }
      }
      ctx.setTransform(W / p.width, 0, 0, H / p.height, 0, 0)
      keyed(() => drawFrame(ctx, p, t, c => { const s = samples.get(c.id), b = stills.get(c.id); return s ? sampleFrame(s) : b ? { img: b, w: b.width, h: b.height } : null }, { transparent }))
      await each(i, t, frames)
      for (const [id, r] of readers) if (plan.get(id)!.last <= i) { await r.close(); readers.delete(id) }
    }
  } finally { await Promise.all([...readers.values()].map(r => r.close().catch(() => {}))) }
}

/** Transparent video needs VP9 or VP8 in a WebM. Not every browser can write them. */
export const canExportClear = async (w = 1920, h = 1080) => canExport() && !!(await getFirstEncodableVideoCodec(['vp9', 'vp8'], { width: even(w), height: even(h), bitrate: 4e6 }))

export async function exportVideo(p: Project, o: ExportOptions = {}, onProgress?: (done: number, info: { frame: number; frames: number }) => void, signal?: AbortSignal): Promise<{ blob: Blob; ext: string; codec: string; silent?: true }> {
  const total = projectDuration(p), from = Math.max(0, o.from ?? 0), to = Math.min(total, o.to ?? total), fps = o.fps ?? p.fps
  if (!(to > from)) throw new Error('The timeline is empty')
  if (!canExport()) throw new Error('This browser cannot encode video. Use a recent Chrome, Edge, Firefox or Safari')
  await loadFonts()
  const k = (o.height ?? Math.min(p.width, p.height)) / Math.min(p.width, p.height), W = even(p.width * k), H = even(p.height * k)
  const clear = !!o.transparent, webm = clear || o.format === 'webm', bitrate = Math.round(W * H * Math.min(fps, 60) * BPP[o.quality ?? 'standard'])
  const codec = await getFirstEncodableVideoCodec(clear ? ['vp9', 'vp8'] : webm ? ['vp9', 'vp8', 'av1'] : ['avc', 'hevc', 'av1', 'vp9'], { width: W, height: H, bitrate })
  if (!codec) throw new Error(clear ? 'This browser cannot make transparent video. Use Chrome on a computer, or export the frames as PNG' : `This browser has no encoder for ${W}×${H}. Try a smaller size`)
  const mixer = new Mixer(p), audioCodec = mixer.clips.length ? await getFirstEncodableAudioCodec(webm ? ['opus', 'vorbis'] : ['aac', 'opus', 'mp3'], { numberOfChannels: 2, sampleRate: RATE, bitrate: 192000 }) : null
  const ext = webm ? 'webm' : 'mp4', sink = await makeTarget(ext)
  const output = new Output({ format: webm ? new WebMOutputFormat() : new Mp4OutputFormat({ fastStart: sink.target instanceof BufferTarget ? 'in-memory' : false }), target: sink.target })
  const cv = new OffscreenCanvas(W, H), video = new CanvasSource(cv, { codec, bitrate, keyFrameInterval: 2, alpha: clear ? 'keep' : 'discard' }), audio = audioCodec ? new AudioBufferSource({ codec: audioCodec, bitrate: 192000 }) : null
  output.addVideoTrack(video, { frameRate: fps })
  if (audio) output.addAudioTrack(audio)

  const CHUNK = 10
  try {
    await output.start()
    let mixed = from
    await paintFrames(p, cv, { from, to, fps, transparent: clear }, async (i, t, frames) => {
      if (audio && t >= mixed - 1 && mixed < to) { const end = Math.min(to, mixed + CHUNK); await audio.add(await mixer.chunk(mixed, end)); mixed = end }
      await video.add(i / fps, 1 / fps)
      onProgress?.((i + 1) / frames, { frame: i + 1, frames })
    }, signal)
    if (audio) while (mixed < to) { const end = Math.min(to, mixed + CHUNK); await audio.add(await mixer.chunk(mixed, end)); mixed = end }
    await output.finalize()
    const blob = await sink.done()
    return { blob: blob.type ? blob : new Blob([blob], { type: `video/${ext}` }), ext, codec: audioCodec ? `${codec} + ${audioCodec}` : codec, ...(mixer.clips.length && !audioCodec && { silent: true as const }) }
  } catch (e) {
    if (output.state !== 'finalized' && output.state !== 'canceled') await output.cancel().catch(() => {})
    await sink.drop()
    throw e
  } finally { await mixer.close() }
}
/** Opens the system's share sheet, where a phone can save to the gallery or send straight to an app. */
export const canShare = (blob: Blob, name: string) => !!navigator.canShare?.({ files: [new File([blob], name, { type: blob.type })] })
export const share = (blob: Blob, name: string) => navigator.share({ files: [new File([blob], name, { type: blob.type })] }).catch((e: Error) => { if (e.name !== 'AbortError') throw e })
/** A phone that turns its screen off also stops the export. */
export async function keepAwake(): Promise<() => void> {
  let lock: WakeLockSentinel | null = null, over = false
  const ask = async () => { if (!over && !document.hidden) lock = await navigator.wakeLock?.request('screen').catch(() => null) ?? null }
  document.addEventListener('visibilitychange', ask); await ask()
  return () => { over = true; document.removeEventListener('visibilitychange', ask); void lock?.release().catch(() => {}) }
}
export function download(blob: Blob, name: string) {
  const a = document.createElement('a'), url = URL.createObjectURL(blob)
  a.href = url; a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}
export const fileName = (p: Project, ext: string) => `${p.name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').trim() || 'starvault'}.${ext}`
