// Live preview: media elements follow the playhead and the compositor paints them on the stage canvas.
import { clipEnd, projectDuration } from '../model/ops'
import type { Clip, Project } from '../model/types'
import { useEditor, usePlayback } from '../store/editor'
import { getAsset, useLibrary } from '../store/library'
import { follows } from '../model/time'
import { levelAt } from '../model/voice'
import { onChroma } from './chroma'
import { duckOf } from './duck'
import { activeItems, drawFrame, loadFonts, sourceTime, type Frame } from './render'

const images = new Map<string, HTMLImageElement>()
/** Image for an asset, or null while it loads. Calls back when it is ready. */
export function imageFor(ref: string | undefined, ready?: () => void): HTMLImageElement | null {
  const a = getAsset(ref)
  if (!a || !ref) return null
  let im = images.get(a.src)
  if (!im) { im = new Image(); im.decoding = 'async'; im.src = a.src; images.set(a.src, im); if (images.size > 120) images.delete(images.keys().next().value!) }
  if (im.complete) return im.naturalWidth ? im : null
  if (ready) im.addEventListener('load', ready, { once: true })
  return null
}

interface Media { el: HTMLMediaElement; src: string; used: number; silent?: boolean; /** Shown while the file looks for the exact frame of a still. */ last?: Frame }
/** The most pixels a zoomed preview paints. */
const MOST = 2560 * 1440
class Player {
  private canvas: HTMLCanvasElement | null = null
  private media = new Map<string, Media>()
  /** The part of the canvas that is on screen, in fractions of it. */
  private seen = { x: 0, y: 0, w: 1, h: 1 }
  /** Clips that stay silent for now, while a narration is recorded. */
  quiet: ((c: Clip) => boolean) | null = null
  private raf = 0; private base = 0; private began = 0; private queued = false

  constructor() {
    useEditor.subscribe((s, p) => {
      if (s.project !== p.project) { if (!s.project) this.reset(); this.invalidate() }
      if (s.stolen) this.pause()
    })
    usePlayback.subscribe((s, p) => { if (s.t !== p.t && !s.playing) this.invalidate() })
    useLibrary.subscribe(() => this.invalidate())
    void loadFonts().then(() => this.invalidate())
    onChroma(this.invalidate)
  }
  attach(canvas: HTMLCanvasElement | null) { this.canvas = canvas; this.invalidate() }
  look(seen: { x: number; y: number; w: number; h: number }) { this.seen = seen; this.invalidate() }
  invalidate = () => {
    if (this.queued || usePlayback.getState().playing) return
    this.queued = true
    requestAnimationFrame(() => { this.queued = false; const p = useEditor.getState().project; if (p) { const { t } = usePlayback.getState(); this.sync(p, t, false); this.paint(p, t) } })
  }
  toggle = () => (usePlayback.getState().playing ? this.pause() : this.play())
  play = () => {
    const p = useEditor.getState().project
    if (!p || p.kind === 'image') return
    const dur = projectDuration(p); let { t } = usePlayback.getState()
    if (!dur) return
    if (t >= dur - 0.02) t = 0
    this.base = t; this.began = performance.now()
    usePlayback.setState({ playing: true, t })
    for (const m of this.media.values()) m.silent = false
    this.sync(p, t, true) // phones only let sound start inside the tap itself
    cancelAnimationFrame(this.raf); this.raf = requestAnimationFrame(this.tick)
  }
  pause = () => { cancelAnimationFrame(this.raf); usePlayback.setState({ playing: false }); for (const m of this.media.values()) m.el.pause(); this.invalidate() }
  /** Moves the playhead without stopping playback. */
  jump(t: number) { this.base = Math.max(0, t); this.began = performance.now(); usePlayback.setState({ t: this.base }) }

  private tick = () => {
    const p = useEditor.getState().project
    if (!p || !usePlayback.getState().playing) return
    const dur = projectDuration(p), t = this.base + (performance.now() - this.began) / 1000
    if (t >= dur) { usePlayback.setState({ t: dur }); this.pause(); return }
    usePlayback.setState({ t })
    this.sync(p, t, true); this.paint(p, t)
    this.raf = requestAnimationFrame(this.tick)
  }

  private element(c: Clip): HTMLMediaElement | null {
    const a = getAsset(c.asset)
    if (!a) return null
    let m = this.media.get(c.id)
    if (m && m.src !== a.src) { this.drop(c.id); m = undefined }
    if (!m) {
      const el = document.createElement(c.type === 'audio' ? 'audio' : 'video')
      el.preload = 'auto'; el.src = a.src; el.preservesPitch = false
      if (el instanceof HTMLVideoElement) el.playsInline = true
      el.addEventListener('seeked', this.invalidate); el.addEventListener('loadeddata', this.invalidate)
      m = { el, src: a.src, used: 0 }; this.media.set(c.id, m)
    }
    m.used = performance.now()
    return m.el
  }
  private drop(id: string) { const m = this.media.get(id); if (!m) return; m.el.pause(); m.el.removeAttribute('src'); m.el.load(); this.media.delete(id) }
  private reset() { for (const id of [...this.media.keys()]) this.drop(id) }

  private sync(p: Project, t: number, playing: boolean) {
    const duck = duckOf(p)
    const live = new Map<string, { c: Clip; lt: number; muted: boolean }>()
    for (const tr of p.tracks) for (const c of tr.clips)
      if ((c.type === 'audio' || c.type === 'video') && c.start <= t + 1e-6 && t < clipEnd(c) && (c.type === 'audio' ? !tr.muted : !tr.hidden || !tr.muted)) live.set(c.id, { c, lt: t - c.start, muted: tr.muted })
    // the outgoing clip of a running transition keeps playing silently
    for (const it of activeItems(p, t)) if (it.prev?.clip.type === 'video') live.set(it.prev.clip.id, { c: it.prev.clip, lt: it.prev.lt, muted: true })
    // the next part of the same footage takes the file that is already running, so a slow motion, a still or a plain cut has no hiccup
    if (playing) for (const tr of p.tracks) tr.clips.forEach((c, i) => {
      const a = tr.clips[i - 1], m = a && live.has(c.id) && follows(a, c) ? this.media.get(a.id) : undefined
      if (m) { if (c.freeze) m.last = copyOf(m.el); this.drop(c.id); this.media.delete(a.id); this.media.set(c.id, m) }
    })
    for (const { c, lt, muted } of live.values()) {
      const el = this.element(c)
      if (!el) continue
      const a = getAsset(c.asset), want = sourceTime(c, lt, a?.duration), end = c.freeze || (!c.loop && a?.duration && c.in + lt * c.speed >= a.duration)
      // iPhones ignore volume, so silence also goes through muted
      const level = muted || this.quiet?.(c) ? 0 : gainAt(c, lt) * (c.voice ? 1 : levelAt(duck, t)), m = this.media.get(c.id)!
      el.volume = level; el.muted = !level || !!m.silent
      if (playing && !end) {
        if (el.playbackRate !== c.speed) el.playbackRate = c.speed
        if (Math.abs(el.currentTime - want) > 0.18 && !el.seeking) el.currentTime = want
        if (el.paused) el.play().catch((e: Error) => { if (e.name === 'NotAllowedError' && !m.silent) { m.silent = true; el.muted = true; el.play().catch(() => {}) } }) // better a silent clip than a frozen one
      } else { if (!el.paused) el.pause(); if (Math.abs(el.currentTime - want) > 0.008 && !el.seeking) el.currentTime = want }
    }
    for (const [id, m] of this.media) if (!live.has(id) && !m.el.paused) m.el.pause()
    if (playing) for (const tr of p.tracks) for (const [i, c] of tr.clips.entries()) // warm up what comes next
      if ((c.type === 'audio' || c.type === 'video') && !follows(tr.clips[i - 1], c) && c.start > t && c.start < t + 2 && !live.has(c.id)) { const el = this.element(c); if (el && Math.abs(el.currentTime - c.in) > 0.02 && !el.seeking) el.currentTime = c.in }
    if (this.media.size > 14) [...this.media].filter(([id]) => !live.has(id)).sort((a, b) => a[1].used - b[1].used).slice(0, this.media.size - 10).forEach(([id]) => this.drop(id))
  }

  /** The picture a clip is showing now, before any effect. */
  source = (c: Clip) => this.frame(c)
  private frame = (c: Clip): Frame | null => {
    if (c.type === 'image') { const im = imageFor(c.asset, this.invalidate); return im && { img: im, w: im.naturalWidth, h: im.naturalHeight } }
    const m = this.media.get(c.id), el = m?.el
    return el instanceof HTMLVideoElement && el.readyState >= 2 ? { img: el, w: el.videoWidth, h: el.videoHeight } : (c.freeze && m?.last) || null
  }
  private paint(p: Project, t: number) {
    const cv = this.canvas
    if (!cv) return
    // zoomed in, the canvas only covers what can be seen, so it stays sharp without growing. It moves together with its picture
    const v = this.seen, all = v.w === 1 && v.h === 1, W = v.w * p.width, H = v.h * p.height
    for (const [k, n] of [['left', v.x], ['top', v.y], ['width', v.w], ['height', v.h]] as const) cv.style[k] = `${n * 100}%`
    const rect = cv.getBoundingClientRect(), dpr = Math.min(devicePixelRatio, 2), want = Math.round(all ? Math.min(p.width, Math.max(320, rect.width * dpr)) : Math.max(1, rect.width * Math.min(dpr, Math.sqrt(MOST / Math.max(1, rect.width * rect.height))))), wh = Math.max(1, Math.round((want * H) / W))
    if (cv.width !== want || cv.height !== wh) { cv.width = want; cv.height = wh }
    const ctx = cv.getContext('2d')!, sx = cv.width / W, sy = cv.height / H
    ctx.setTransform(sx, 0, 0, sy, -v.x * p.width * sx, -v.y * p.height * sy)
    // the very end shows the last frame instead of an empty canvas
    const dur = projectDuration(p)
    drawFrame(ctx, p, dur && t >= dur ? dur - 0.001 : t, this.frame)
  }
}
function copyOf(el: HTMLMediaElement): Frame | undefined {
  if (!(el instanceof HTMLVideoElement) || el.readyState < 2) return
  const cv = document.createElement('canvas'); cv.width = el.videoWidth; cv.height = el.videoHeight; cv.getContext('2d')!.drawImage(el, 0, 0)
  return { img: cv, w: cv.width, h: cv.height }
}
export const gainAt = (c: Clip, lt: number) => c.freeze ? 0 : Math.max(0, Math.min(1, c.volume * Math.min(1, c.fadeIn ? lt / c.fadeIn : 1) * Math.min(1, c.fadeOut ? (c.duration - lt) / c.fadeOut : 1)))
export const player = new Player()
