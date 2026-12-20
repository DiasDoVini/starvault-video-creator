// Draws a caption while it is being said. The text was already laid out, and here each word gets its own turn.
import { inkOn, timesOf, wordAt } from '../model/captions'
import type { Clip } from '../model/types'
import type { Ctx, shapePath } from './render'

interface Row { text: string; x: number; base: number }
export function drawSaid(ctx: Ctx, c: Clip, lt: number, rows: Row[], cap: number, scale: number, path: typeof shapePath) {
  const s = c.text!, { look, color } = c.said!, times = timesOf(s.text, c.said!), { now, told } = wordAt(times, lt)
  let n = 0
  const words = rows.flatMap(r => [...r.text.matchAll(/\S+/g)].map(m => ({ text: m[0], x: r.x + (m.index ? ctx.measureText(r.text.slice(0, m.index)).width : 0), w: 0, base: r.base, i: n++ })))
  for (const w of words) w.w = ctx.measureText(w.text).width - s.spacing
  const seen = look === 'show' ? words.filter(w => w.i < told) : words, cur = words[now]
  const paint = (base: number) => { if (!s.color2) return s.color; const g = ctx.createLinearGradient(0, base - cap, 0, base); g.addColorStop(0, s.color || 'transparent'); g.addColorStop(1, s.color2); return g }
  const line = (w: typeof words[number]) => { if (s.stroke && s.strokeWidth) { ctx.strokeStyle = s.stroke; ctx.lineWidth = s.strokeWidth * 2; ctx.strokeText(w.text, w.x, w.base) } }
  const glow = (w: typeof words[number]) => { if (s.glow && s.glowSize) { ctx.save(); ctx.shadowColor = s.glow; ctx.shadowBlur = s.glowSize * scale; ctx.fillStyle = s.glow; ctx.fillText(w.text, w.x, w.base); ctx.restore() } }
  const apart = look === 'box' || look === 'pop' // the current word is drawn last, over its neighbours
  const rest = seen.filter(w => !(apart && w === cur))
  rest.forEach(glow); rest.forEach(line)
  for (const w of rest) { ctx.fillStyle = (look === 'fill' && w.i < told) || (look !== 'fill' && w === cur) ? color : paint(w.base); ctx.fillText(w.text, w.x, w.base) }
  if (!apart || !cur) return
  if (look === 'box') {
    const px = s.size * 0.08, py = s.size * 0.1, h = cap + 2 * py
    ctx.fillStyle = color; path(ctx, 'slant', cur.x - px - h * 0.16, cur.base - cap - py, cur.w + 2 * px + h * 0.32, h); ctx.fill()
    ctx.fillStyle = inkOn(color); ctx.fillText(cur.text, cur.x, cur.base); return
  }
  const t = Math.max(0, Math.min(1, (lt - times[now].t) / 0.12)), k = 1 + 0.14 * (1 - (1 - t) ** 3)
  ctx.save(); ctx.translate(cur.x + cur.w / 2, cur.base - cap / 2); ctx.scale(k, k); ctx.translate(-cur.x - cur.w / 2, -cur.base + cap / 2)
  glow(cur); line(cur); ctx.fillStyle = color; ctx.fillText(cur.text, cur.x, cur.base); ctx.restore()
}
