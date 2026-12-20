// The compositor. Preview, stills and export all draw through drawFrame, so they always match.
import { EASES, clipEnd, pace, valueAt } from '../model/ops'
import type { Anim, Clip, Project, ShapeStyle, TextStyle } from '../model/types'
import { keyFrame } from './chroma'
import { filterFrame } from './filters'
import { drawRoute } from './route'
import { cutOut, maskPath, type Cut } from './mask'
import { COUNTDOWN } from '../model/scene-tournament'
import { gapOf } from '../model/captions'
import { drawSaid } from './caption'

export type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
export interface Frame { img: CanvasImageSource; w: number; h: number }
/** Returns the picture for a clip at a local time, or null while it is still loading. */
export type GetFrame = (clip: Clip, localT: number) => Frame | null
export interface Item { clip: Clip; lt: number; prev?: { clip: Clip; lt: number }; p: number }

const FAMILY: Record<string, string> = { Teko: '"Teko Variable"', Orbitron: '"Orbitron Variable"', Saira: '"Saira Variable"', Impact: 'Impact, "Anton", "Arial Narrow"', Arial: 'Arial, Helvetica' }
export const fontOf = (s: TextStyle) => `${s.italic ? 'italic ' : ''}${s.weight} ${s.size}px ${FAMILY[s.font]}, sans-serif`
export async function loadFonts() {
  if (typeof document === 'undefined') return
  await Promise.all(['"Teko Variable"', '"Orbitron Variable"', '"Saira Variable"'].flatMap(f => [400, 700].map(w => document.fonts.load(`${w} 40px ${f}`, 'AaÇã9').catch(() => []))))
}

/** Visible clips at a time, bottom first, with the outgoing clip when a transition is running. */
export function activeItems(p: Project, t: number): Item[] {
  const out: Item[] = []
  for (const track of p.tracks) {
    if (track.kind !== 'visual' || track.hidden) continue
    const i = track.clips.findIndex(c => c.start <= t + 1e-6 && t < clipEnd(c) - 1e-6)
    if (i < 0) continue
    const clip = track.clips[i], lt = t - clip.start, tr = clip.transition
    const item: Item = { clip, lt, p: 1 }
    if (tr.type !== 'none' && tr.dur > 0 && lt < tr.dur) {
      item.p = lt / tr.dur
      const before = track.clips[i - 1]
      if (before && Math.abs(clipEnd(before) - clip.start) < 0.05) item.prev = { clip: before, lt: t - before.start }
    }
    out.push(item)
  }
  return out
}
/** Source time for a local clip time. Loops or holds the last frame when the source is shorter than the clip. */
export function sourceTime(c: Clip, lt: number, srcDur?: number) {
  const s = c.in + Math.max(0, lt) * pace(c)
  if (!srcDur) return s
  if (c.loop) return s % srcDur
  return Math.min(s, Math.max(0, srcDur - 0.04))
}

export function shapePath(ctx: Ctx, kind: ShapeStyle['kind'], x: number, y: number, w: number, h: number) {
  const pts = (...a: number[]) => { ctx.beginPath(); for (let i = 0; i < a.length; i += 2) ctx[i ? 'lineTo' : 'moveTo'](x + a[i] * w, y + a[i + 1] * h); ctx.closePath() }
  if (kind === 'ellipse') { ctx.beginPath(); ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2) }
  else if (kind === 'diamond') pts(0.5, 0, 1, 0.5, 0.5, 1, 0, 0.5)
  else if (kind === 'slant') { const k = Math.min(0.45, (h * 0.32) / w); pts(k, 0, 1, 0, 1 - k, 1, 0, 1) }
  else if (kind === 'notch') { const n = Math.min(w, h) * 0.16, a = n / w, b = n / h; pts(a, 0, 1, 0, 1, 1 - b, 1 - a, 1, 0, 1, 0, b) }
  else if (kind === 'hex') pts(0.25, 0, 0.75, 0, 1, 0.5, 0.75, 1, 0.25, 1, 0, 0.5)
  else if (kind === 'line') pts(0, 0.5, 1, 0.5)
  else { ctx.beginPath(); ctx.rect(x, y, w, h) }
}

/** 65.2 seconds are 01:06, so the last second shows 00:01. */
export function timeLeft(s: number) { const n = Math.max(0, Math.ceil(s - 1e-3)), two = (v: number) => String(v).padStart(2, '0'); return `${n >= 3600 ? `${Math.floor(n / 3600)}:` : ''}${two(Math.floor(n / 60) % 60)}:${two(n % 60)}` }
export interface TextLayout { lines: { text: string; w: number }[]; w: number; h: number; lh: number }
export function layoutText(ctx: Ctx, s: TextStyle, maxW: number, gap = 0): TextLayout {
  ctx.font = fontOf(s)
  if ('wordSpacing' in ctx) ctx.wordSpacing = `${gap}px`
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${s.spacing}px`
  const width = (t: string) => ctx.measureText(t).width, lines: TextLayout['lines'] = []
  for (const raw of (s.upper ? s.text.toUpperCase() : s.text).split('\n')) {
    let cur = ''
    for (const word of raw.split(' ')) {
      const next = cur ? `${cur} ${word}` : word
      if (cur && width(next) > maxW) { lines.push({ text: cur, w: width(cur) }); cur = word } else cur = next
    }
    lines.push({ text: cur, w: width(cur) })
  }
  const lh = s.size * s.lineHeight
  return { lines, w: Math.max(...lines.map(l => l.w)), h: lh * lines.length, lh }
}

function drawText(ctx: Ctx, c: Clip, lt = NaN) {
  const s = c.text!, L = layoutText(ctx, s, c.w, gapOf(c)), x0 = -c.w / 2, top = -L.h / 2
  const xOf = (w: number) => (s.align === 'left' ? x0 : s.align === 'right' ? x0 + c.w - w : -w / 2)
  if (s.bgShape !== 'none' && s.bg) {
    ctx.fillStyle = s.bg
    const kind = s.bgShape === 'box' ? 'rect' : s.bgShape
    // slanted ends need room of their own, or they cut into the first and last letters
    const box = (x: number, y: number, w: number, h: number) => { const px = s.bgPad + (kind === 'slant' ? L.lh * 0.2 : 0); shapePath(ctx, kind, x - px, y - s.bgPad * 0.35, w + px * 2, h + s.bgPad * 0.7); ctx.fill() }
    if (s.perLine) L.lines.forEach((l, i) => l.text && box(xOf(l.w), top + i * L.lh, l.w, L.lh)); else box(xOf(L.w), top, L.w, L.h)
  }
  ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left'; ctx.lineJoin = 'round'
  // centre the capitals in the line, whatever the font's own metrics are
  const m = ctx.measureText('H'), cap = m.actualBoundingBoxAscent
  if (c.said && c.said.look !== 'none' && !Number.isNaN(lt)) drawSaid(ctx, c, lt, L.lines.map((l, i) => ({ text: l.text, x: xOf(l.w), base: top + (i + 0.5) * L.lh + cap / 2 })), cap, scaleOf(ctx), shapePath)
  else L.lines.forEach((l, i) => {
    const x = xOf(l.w), mid = top + (i + 0.5) * L.lh, base = mid + cap / 2
    let fill: string | CanvasGradient = s.color
    if (s.color2) { const g = ctx.createLinearGradient(0, base - cap, 0, base); g.addColorStop(0, s.color || 'transparent'); g.addColorStop(1, s.color2); fill = g }
    if (s.glow && s.glowSize) { ctx.save(); ctx.shadowColor = s.glow; ctx.shadowBlur = s.glowSize * scaleOf(ctx); ctx.fillStyle = s.glow; ctx.fillText(l.text, x, base); ctx.restore() }
    if (s.stroke && s.strokeWidth) { ctx.strokeStyle = s.stroke; ctx.lineWidth = s.strokeWidth * 2; ctx.strokeText(l.text, x, base) }
    ctx.fillStyle = fill; ctx.fillText(l.text, x, base)
  })
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px'
}
/** Shadows ignore the transform, so blur sizes are scaled by hand to look the same at every output size. */
const scaleOf = (ctx: Ctx) => { const m = ctx.getTransform(); return Math.hypot(m.a, m.b) }

interface Mod { dx: number; dy: number; s: number; a: number; blur: number; wipe: number; glitch: number }
const still = (): Mod => ({ dx: 0, dy: 0, s: 1, a: 1, blur: 0, wipe: 1, glitch: 0 })
/** q goes 0 (hidden) to 1 (settled). Slide names say which way the clip travels. */
function applyAnim(m: Mod, a: Anim, q: number, leaving: boolean, w: number, h: number) {
  if (a.type === 'none' || q >= 1) return
  const e = leaving ? 1 - EASES.in(1 - q) : EASES.out(q), r = 1 - e, dir = leaving ? 1 : -1
  switch (a.type) {
    case 'fade': m.a *= q; break
    case 'slide-left': m.dx -= dir * r * w; m.a *= Math.min(1, q * 2); break
    case 'slide-right': m.dx += dir * r * w; m.a *= Math.min(1, q * 2); break
    case 'slide-up': m.dy -= dir * r * h; m.a *= Math.min(1, q * 2); break
    case 'slide-down': m.dy += dir * r * h; m.a *= Math.min(1, q * 2); break
    case 'zoom': m.s *= 1 + r * 0.7; m.a *= q; break
    case 'pop': m.s *= leaving ? e : Math.max(0.01, EASES.back(q)); m.a *= Math.min(1, q * 3); break
    case 'wipe': m.wipe = Math.min(m.wipe, e); break
    case 'blur': m.blur += r * 40; m.a *= q; break
    case 'glitch': m.glitch = Math.max(m.glitch, r); break
  }
}

const hash = (n: number) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x) }

function drawClip(ctx: Ctx, c: Clip, lt: number, getFrame: GetFrame, W: number, H: number, motion = true) {
  const m = still(), bw = Math.min(W * 0.5, c.w * 0.5 + W * 0.08), bh = Math.min(H * 0.5, c.h * 0.5 + H * 0.06)
  if (motion && c.animIn.dur > 0) applyAnim(m, c.animIn, lt / c.animIn.dur, false, bw, bh)
  if (motion && c.animOut.dur > 0) applyAnim(m, c.animOut, (c.duration - lt) / c.animOut.dur, true, bw, bh)
  const alpha = valueAt(c, 'opacity', lt) * Math.max(0, Math.min(1, m.a))
  if (alpha <= 0.001 || m.wipe <= 0) return
  let frame = c.type === 'video' || c.type === 'image' ? getFrame(c, lt) : null
  const empty = !!c.slot && !c.asset
  if ((c.type === 'video' || c.type === 'image') && !frame && !empty) return
  ctx.save()
  ctx.globalAlpha *= alpha
  ctx.globalCompositeOperation = c.blend
  ctx.translate(valueAt(c, 'x', lt) + m.dx, valueAt(c, 'y', lt) + m.dy)
  ctx.rotate((valueAt(c, 'rotation', lt) * Math.PI) / 180)
  const s = valueAt(c, 'scale', lt) * m.s
  ctx.scale(s * (c.flipH ? -1 : 1), s)
  if (m.wipe < 1) { const k = c.h * 0.3, x = -c.w / 2 - k + (c.w + 2 * k) * m.wipe; ctx.beginPath(); ctx.moveTo(-c.w, -H); ctx.lineTo(x + k, -H); ctx.lineTo(x - k, H); ctx.lineTo(-c.w, H); ctx.clip() }
  if (frame && c.chroma) frame = keyFrame(frame, c.chroma)
  const f = c.filters, blur = (f.blur + m.blur) * scaleOf(ctx), parts: string[] = []
  if (f.brightness !== 1) parts.push(`brightness(${f.brightness})`)
  if (f.contrast !== 1) parts.push(`contrast(${f.contrast})`)
  if (f.saturation !== 1) parts.push(`saturate(${f.saturation})`)
  if (f.hue) parts.push(`hue-rotate(${f.hue}deg)`)
  if (blur > 0.2) parts.push(`blur(${blur.toFixed(2)}px)`)
  if (parts.length && 'filter' in ctx) ctx.filter = parts.join(' ')
  else if (parts.length && frame) {
    const kx = c.w / frame.w, ky = c.h / frame.h, full = frame.w * (c.fit === 'cover' ? Math.max(kx, ky) : c.fit === 'contain' ? Math.min(kx, ky) : kx) * scaleOf(ctx)
    frame = filterFrame(frame, f, blur * Math.min(1, frame.w / full), full)
  }
  let cut: Cut | undefined
  if (frame && c.mask) { // the filters belong to the picture, not to its outline
    const pic = frame; cut = cutOut(c, c.mask, scaleOf(ctx), parts.length && 'filter' in ctx ? parts.join(' ') : '', x => drawMedia(x, { ...c, glow: '', border: '' }, pic), shapePath)
    if ('filter' in ctx) ctx.filter = 'none'
  }
  const body = () => {
    if (cut) drawCut(ctx, c, cut)
    else if (c.type === 'text') drawText(ctx, c.text!.text.includes(COUNTDOWN) ? { ...c, text: { ...c.text!, text: c.text!.text.replaceAll(COUNTDOWN, timeLeft(c.duration - lt + (c.text!.after ?? 0))) } } : c, motion ? lt : NaN)
    else if (c.shape?.kind === 'route') drawRoute(ctx, c, motion ? lt : Infinity, scaleOf(ctx))
    else if (c.type === 'shape') drawShape(ctx, c)
    else if (frame) drawMedia(ctx, c, frame)
    else if (empty) drawEmpty(ctx, c)
  }
  if (m.glitch > 0.02) {
    const n = 9, step = Math.floor(lt * 24)
    for (let i = 0; i < n; i++) {
      ctx.save(); ctx.beginPath(); ctx.rect(-c.w, -c.h + (2 * c.h * i) / n, c.w * 2, (2 * c.h) / n + 0.5); ctx.clip()
      if (hash(i * 7 + step) > m.glitch * 0.7) { ctx.translate((hash(i + step * 13) - 0.5) * c.w * 0.5 * m.glitch, 0); body() }
      ctx.restore()
    }
  } else body()
  ctx.restore()
}

function drawShape(ctx: Ctx, c: Clip) {
  const s = c.shape!, x = -c.w / 2, y = -c.h / 2
  ctx.save()
  if (c.glow && c.glowSize) { ctx.shadowColor = c.glow; ctx.shadowBlur = c.glowSize * scaleOf(ctx) }
  if (s.kind === 'rect' && c.radius) { ctx.beginPath(); ctx.roundRect(x, y, c.w, c.h, Math.min(c.radius, c.w / 2, c.h / 2)) } else shapePath(ctx, s.kind, x, y, c.w, c.h)
  if (s.kind !== 'line' && s.fill) {
    if (s.fill2) { const g = ctx.createLinearGradient(0, y, 0, y + c.h); g.addColorStop(0, s.fill || 'transparent'); g.addColorStop(1, s.fill2); ctx.fillStyle = g } else ctx.fillStyle = s.fill
    ctx.fill()
  }
  ctx.restore()
  const line = s.kind === 'line'
  if ((s.stroke && s.strokeWidth) || line) { ctx.strokeStyle = s.stroke || s.fill; ctx.lineWidth = line ? s.strokeWidth || c.h : s.strokeWidth; ctx.lineJoin = 'miter'; ctx.stroke() }
}

/** A place waiting for footage. It is drawn in the video too, so nobody publishes it without noticing. */
function drawEmpty(ctx: Ctx, c: Clip) {
  const { w, h } = c, u = Math.min(w, h) / 1080, g = ctx.createLinearGradient(0, -h / 2, 0, h / 2), r = 64 * u, y = -70 * u
  g.addColorStop(0, '#1b1038'); g.addColorStop(1, '#2c1760'); ctx.fillStyle = g; ctx.fillRect(-w / 2, -h / 2, w, h)
  ctx.strokeStyle = '#8f5cff'; ctx.lineWidth = 6 * u; ctx.setLineDash([34 * u, 22 * u]); ctx.strokeRect(-w / 2 + 40 * u, -h / 2 + 40 * u, w - 80 * u, h - 80 * u); ctx.setLineDash([])
  ctx.strokeStyle = '#d9ccff'; ctx.lineWidth = 9 * u; ctx.beginPath(); ctx.moveTo(-r, y); ctx.lineTo(r, y); ctx.moveTo(0, y - r); ctx.lineTo(0, y + r); ctx.stroke()
  ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `600 ${92 * u}px "Teko Variable", Teko, sans-serif`; ctx.fillText(c.slot!.toUpperCase(), 0, 80 * u, w * 0.86)
}

/** A picture with a mask. Its glow and its border follow the mask. */
function drawCut(ctx: Ctx, c: Clip, cut: Cut) {
  ctx.save()
  if (c.glow && c.glowSize) { ctx.shadowColor = c.glow; ctx.shadowBlur = c.glowSize * scaleOf(ctx) }
  ctx.drawImage(cut.img, 0, 0, cut.w, cut.h, -c.w / 2, -c.h / 2, c.w, c.h)
  ctx.restore()
  if (c.border && c.borderWidth) { maskPath(ctx, c.mask!, c.w, c.h, shapePath); ctx.strokeStyle = c.border; ctx.lineWidth = c.borderWidth; ctx.lineJoin = 'miter'; ctx.stroke() }
}

/** Which part of the source goes where in the clip's own box, whose middle is at 0, 0. */
export function fitRects(c: Clip, f: Pick<Frame, 'w' | 'h'>) {
  const { w, h } = c, x = -w / 2, y = -h / 2
  let sx = 0, sy = 0, sw = f.w, sh = f.h, dx = x, dy = y, dw = w, dh = h
  if (c.fit === 'cover') { const k = Math.max(w / f.w, h / f.h); sw = w / k; sh = h / k; sx = (f.w - sw) * c.panX; sy = (f.h - sh) * c.panY }
  else if (c.fit === 'contain') { const k = Math.min(w / f.w, h / f.h); dw = f.w * k; dh = f.h * k; dx = -dw / 2; dy = -dh / 2 }
  return { sx, sy, sw, sh, dx, dy, dw, dh }
}
function drawMedia(ctx: Ctx, c: Clip, f: Frame) {
  const { sx, sy, sw, sh, dx, dy, dw, dh } = fitRects(c, f)
  const round = () => { ctx.beginPath(); ctx.roundRect(dx, dy, dw, dh, Math.min(c.radius, dw / 2, dh / 2)) }
  ctx.save()
  if (c.glow && c.glowSize) {
    ctx.shadowColor = c.glow; ctx.shadowBlur = c.glowSize * scaleOf(ctx)
    if (c.radius && !c.chroma) { round(); ctx.fillStyle = c.glow; ctx.fill(); ctx.shadowBlur = 0; ctx.shadowColor = 'transparent' }
  }
  if (c.radius) { round(); ctx.clip() }
  ctx.drawImage(f.img, sx, sy, sw, sh, dx, dy, dw, dh)
  ctx.restore()
  if (c.border && c.borderWidth) { round(); ctx.strokeStyle = c.border; ctx.lineWidth = c.borderWidth; ctx.stroke() }
}

function drawTransition(ctx: Ctx, it: Item, get: GetFrame, W: number, H: number) {
  const { clip: c, lt, prev, p } = it, e = EASES.inout(p)
  const calm = (a: Anim): Anim => (c.transition.type === 'glitch' && a.type === 'glitch' ? { type: 'none', dur: 0 } : a) // slices of slices cost a hundred drawings and look the same
  const layer = (which: 'prev' | 'cur', o: { dx?: number; s?: number; a?: number; clip?: () => void } = {}) => {
    const src = which === 'prev' ? prev : { clip: c, lt }
    if (!src || o.a === 0) return
    ctx.save()
    if (o.clip) { ctx.beginPath(); o.clip(); ctx.clip() }
    if (o.a !== undefined) ctx.globalAlpha *= o.a
    if (o.dx) ctx.translate(o.dx, 0)
    if (o.s) { ctx.translate(W / 2, H / 2); ctx.scale(o.s, o.s); ctx.translate(-W / 2, -H / 2) }
    // the outgoing clip keeps playing past its cut, without its own exit animation
    drawClip(ctx, which === 'prev' ? { ...src.clip, animIn: calm(src.clip.animIn), animOut: { type: 'none', dur: 0 } } : { ...src.clip, animIn: calm(src.clip.animIn), animOut: calm(src.clip.animOut) }, src.lt, get, W, H)
    ctx.restore()
  }
  switch (c.transition.type) {
    case 'fade': layer('prev'); layer('cur', { a: p }); break
    case 'slide': layer('prev'); layer('cur', { dx: (1 - e) * W }); break
    case 'push': layer('prev', { dx: -e * W }); layer('cur', { dx: (1 - e) * W }); break
    case 'zoom': layer('cur', { s: 0.6 + 0.4 * e, a: e }); layer('prev', { s: 1 + e * 0.8, a: 1 - e }); break
    case 'wipe': {
      const k = H * 0.35, x = -k + (W + 2 * k) * e
      layer('prev'); layer('cur', { clip: () => { ctx.moveTo(-1, 0); ctx.lineTo(x + k, 0); ctx.lineTo(x - k, H); ctx.lineTo(-1, H) } })
      if (p < 1) { ctx.save(); ctx.fillStyle = '#7a2bff'; ctx.beginPath(); ctx.moveTo(x + k, 0); ctx.lineTo(x + k + W * 0.03, 0); ctx.lineTo(x - k + W * 0.03, H); ctx.lineTo(x - k, H); ctx.fill(); ctx.restore() }
      break
    }
    case 'diamond': {
      const r = ((W + H) / 2) * e, d = (q: number) => { ctx.moveTo(W / 2, H / 2 - q); ctx.lineTo(W / 2 + q, H / 2); ctx.lineTo(W / 2, H / 2 + q); ctx.lineTo(W / 2 - q, H / 2); ctx.closePath() }
      layer('prev'); layer('cur', { clip: () => d(r) })
      ctx.save(); ctx.beginPath(); d(r); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(2, Math.min(W, H) * 0.012); ctx.globalAlpha *= 1 - p; ctx.stroke(); ctx.restore()
      break
    }
    case 'glitch': {
      const n = 14, step = Math.floor(lt * 30)
      for (let i = 0; i < n; i++) layer(hash(i * 3 + step * 5) < p ? 'cur' : 'prev', { dx: (hash(i + step * 17) - 0.5) * W * 0.22 * (1 - Math.abs(2 * p - 1)), clip: () => ctx.rect(0, (H * i) / n, W, H / n + 1) })
      break
    }
    case 'flash': layer(p < 0.4 ? 'prev' : 'cur'); ctx.save(); ctx.globalAlpha *= p < 0.4 ? (p / 0.4) ** 2 : 1 - (p - 0.4) / 0.6; ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H); ctx.restore(); break
    case 'clash': { // Chaos and Order doors slam shut over the cut, then open
      const shut = p < 0.45 ? EASES.in(p / 0.45) : p < 0.55 ? 1 : 1 - EASES.inout((p - 0.55) / 0.45), k = H * 0.12, x = W * 0.5 * shut
      layer(p < 0.5 ? 'prev' : 'cur')
      ctx.save()
      const door = (side: 1 | -1, a: string, b: string) => {
        const edge = side === 1 ? x : W - x, far = side === 1 ? -k : W + k, g = ctx.createLinearGradient(far, 0, edge, 0)
        g.addColorStop(0, a); g.addColorStop(1, b); ctx.fillStyle = g; ctx.beginPath()
        ctx.moveTo(far, 0); ctx.lineTo(edge + k * shut, 0); ctx.lineTo(edge - k * shut, H); ctx.lineTo(far, H); ctx.fill()
      }
      if (shut > 0.001) { door(1, '#2d040c', '#e3263d'); door(-1, '#04133d', '#1f7bff') }
      if (shut > 0.98) { ctx.strokeStyle = '#ffffff'; ctx.lineWidth = W * 0.008; ctx.shadowColor = '#ffffff'; ctx.shadowBlur = W * 0.03; ctx.beginPath(); ctx.moveTo(W / 2 + k, 0); ctx.lineTo(W / 2 - k, H); ctx.stroke() }
      ctx.restore()
      break
    }
    default: layer('cur')
  }
}

/** Draws the project at time t. The context must already be scaled so that one unit is one canvas pixel. */
export function drawFrame(ctx: Ctx, p: Project, t: number, get: GetFrame, opts: { transparent?: boolean } = {}) {
  ctx.save()
  ctx.beginPath(); ctx.rect(0, 0, p.width, p.height); ctx.clip()
  if (opts.transparent) ctx.clearRect(0, 0, p.width, p.height); else { ctx.fillStyle = p.background || '#000'; ctx.fillRect(0, 0, p.width, p.height) }
  ctx.imageSmoothingQuality = 'high'
  // an image has no time, so entrances, exits and transitions would stop on their first frame, where nothing shows yet
  const motion = p.kind !== 'image'
  for (const it of activeItems(p, t)) it.p < 1 && motion ? drawTransition(ctx, it, get, p.width, p.height) : drawClip(ctx, it.clip, it.lt, get, p.width, p.height, motion)
  ctx.restore()
}

/** Size on canvas before scale. Text grows with its content. */
let measure: Ctx | undefined
export function clipBox(c: Clip): { w: number; h: number } {
  if (c.type !== 'text') return { w: c.w, h: c.h }
  measure ??= document.createElement('canvas').getContext('2d')!
  return { w: c.w, h: layoutText(measure, c.text!, c.w, gapOf(c)).h }
}
