// Draws arrows and routes. The line grows from its first point, with the arrowhead at the front and the label on the way.
import { drawn, length, LINE, lineOf, routeOf, stretch, type Pt } from '../model/route'
import type { Clip } from '../model/types'
import type { Ctx } from './render'

/** t is seconds since the clip began. Infinity draws all of it, as in an image. k is how many screen pixels one unit has, for the glow. */
export function drawRoute(ctx: Ctx, c: Clip, t: number, k: number) {
  const s = c.shape!, r = routeOf(s), w = s.strokeWidth || LINE, { line, long } = lineOf(c), done = long * drawn(r, t)
  if (done <= 0.01 || line.length < 2) return
  const size = Math.min(w * 3.6, long * 0.6), heads: [Pt, Pt][] = [], both = r.arrow === 'both'
  const head = (tip: Pt, from: Pt) => { const a = Math.atan2(tip[1] - from[1], tip[0] - from[0]), x = Math.cos(a) * size, y = Math.sin(a) * size, side = 0.56; heads.push([tip, [x, y]]); ctx.moveTo(tip[0], tip[1]); ctx.lineTo(tip[0] - x - y * side, tip[1] - y + x * side); ctx.lineTo(tip[0] - x * 0.8, tip[1] - y * 0.8); ctx.lineTo(tip[0] - x + y * side, tip[1] - y - x * side); ctx.closePath() }
  const back = r.arrow === 'none' || done < size ? 0 : size * 0.7, body = stretch(line, both ? Math.min(size * 0.7, done / 2) : 0, Math.max(done - back, done * 0.3))
  const trace = () => { ctx.beginPath(); body.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](p[0], p[1])) }
  // the head points along the last stretch of the line, not along its last tiny piece, so a shaky hand does not bend it
  const tips = () => { ctx.beginPath(); if (r.arrow !== 'none' && done >= size * 0.5) head(...((q): [Pt, Pt] => [q[q.length - 1], q[0]])(stretch(line, Math.max(0, done - size), done))); if (both && done >= size * 0.5) head(...((q): [Pt, Pt] => [q[0], q[q.length - 1]])(stretch(line, 0, size))) }
  const paint = (color: string, more: number) => {
    ctx.strokeStyle = ctx.fillStyle = color; ctx.lineJoin = 'round'
    ctx.lineCap = r.dash ? 'butt' : 'round'; ctx.lineWidth = w + more; if (r.dash) { ctx.setLineDash([w * 2.2 + more, w * 1.5 - more]); ctx.lineDashOffset = more / 2 }
    trace(); ctx.stroke(); ctx.setLineDash([])
    tips(); if (more) { ctx.lineWidth = more; ctx.stroke() } ctx.fill()
  }
  ctx.save()
  if (c.glow && c.glowSize) { ctx.shadowColor = c.glow; ctx.shadowBlur = c.glowSize * k }
  if (s.stroke) { paint(s.stroke, w * 0.7); ctx.shadowColor = 'transparent' }
  paint(s.fill || '#ffffff', 0)
  ctx.restore()
  if (r.label && done >= length(line) / 2) badge(ctx, c, r.label, stretch(line, 0, long / 2).at(-1)!, w)
}
/** A round plate with the number of the step, or a word. */
function badge(ctx: Ctx, c: Clip, text: string, [x, y]: Pt, w: number) {
  const s = c.shape!, size = w * 2.5
  ctx.save()
  ctx.font = `800 ${size}px "Saira Variable", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  if (c.flipH) { ctx.translate(x, y); ctx.scale(-1, 1); x = 0; y = 0 } // a mirrored arrow still has words that can be read
  const h = w * 4.2, wide = Math.max(h, ctx.measureText(text).width + w * 2)
  ctx.beginPath(); ctx.roundRect(x - wide / 2, y - h / 2, wide, h, h / 2); ctx.fillStyle = s.stroke || '#0b0718'; ctx.fill()
  ctx.lineWidth = w * 0.5; ctx.strokeStyle = s.fill || '#ffffff'; ctx.stroke()
  ctx.fillStyle = '#ffffff'; ctx.fillText(text, x, y + size * 0.06)
  ctx.restore()
}
