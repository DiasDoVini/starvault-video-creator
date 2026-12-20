// Cuts a picture to a shape with a soft or a hard edge. Works on canvases without the filter property too.
import type { Clip, Mask } from '../model/types'
import type { Ctx } from './render'

type Shape = (ctx: Ctx, kind: Exclude<Mask['kind'], 'circle'> | 'ellipse', x: number, y: number, w: number, h: number) => void
/** The outline of a mask inside a box of w by h whose middle is at 0, 0. `by` moves it inwards. */
export function maskPath(ctx: Ctx, m: Mask, w: number, h: number, shape: Shape, by = 0) {
  let mw = m.w * w, mh = m.h * h
  if (m.kind === 'circle') mw = mh = Math.min(mw, mh)
  const pull = Math.min(by, Math.min(mw, mh) * 0.45), x = (m.x - 0.5) * w - mw / 2 + pull, y = (m.y - 0.5) * h - mh / 2 + pull
  mw -= pull * 2; mh -= pull * 2
  if (m.kind === 'rect') { ctx.beginPath(); ctx.roundRect(x, y, mw, mh, (Math.min(mw, mh) / 2) * m.radius) } else shape(ctx, m.kind === 'circle' ? 'ellipse' : m.kind, x, y, mw, mh)
}

const MOST = 4096
const sheet = () => { let cv: HTMLCanvasElement | undefined; return (w: number, h: number) => {
  cv ??= document.createElement('canvas')
  // it only grows, so a clip that zooms does not make a new canvas on every frame
  if (cv.width < w || cv.height < h) { cv.width = Math.max(cv.width, w); cv.height = Math.max(cv.height, h) }
  const c = cv.getContext('2d')!; c.setTransform(1, 0, 0, 1, 0, 0); c.filter = 'none'; c.globalCompositeOperation = 'source-over'; c.clearRect(0, 0, w + 2, h + 2)
  return c
} }
const layer = sheet(), veil = sheet()
export interface Cut { img: HTMLCanvasElement; w: number; h: number }
/** Draws the clip's box on a canvas of its own and keeps only what is inside the mask. `scale` is output pixels for one canvas unit. */
export function cutOut(c: Clip, m: Mask, scale: number, filter: string, draw: (ctx: Ctx) => void, shape: Shape): Cut {
  const k = Math.min(scale, MOST / Math.max(c.w, c.h)), w = Math.max(1, Math.ceil(c.w * k)), h = Math.max(1, Math.ceil(c.h * k)), a = layer(w, h), kx = w / c.w, ky = h / c.h
  a.imageSmoothingQuality = 'high'; a.setTransform(kx, 0, 0, ky, w / 2, h / 2)
  if (filter) a.filter = filter
  draw(a); a.filter = 'none'
  const b = veil(w, h), soft = m.feather * k
  b.setTransform(kx, 0, 0, ky, w / 2, h / 2); b.fillStyle = '#000'
  if (soft > 0.5) { // the shape is drawn far away and only its blurred shadow lands here. Every browser has shadows
    b.shadowColor = '#000'; b.shadowBlur = soft; b.shadowOffsetX = w * 2 + 20000; b.translate(-(w * 2 + 20000) / kx, 0)
    maskPath(b, m, c.w, c.h, shape, m.feather); b.fill()
    b.shadowColor = 'transparent'; b.shadowBlur = 0; b.shadowOffsetX = 0
  } else { maskPath(b, m, c.w, c.h, shape); b.fill() }
  a.setTransform(1, 0, 0, 1, 0, 0); a.globalCompositeOperation = 'destination-in'; a.drawImage(b.canvas, 0, 0); a.globalCompositeOperation = 'source-over'
  return { img: a.canvas, w, h }
}
