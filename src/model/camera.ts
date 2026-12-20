// One-tap layouts for the creator's camera over the gameplay.
import { autoTrack, clipEnd, findClip, trackKindFor } from './ops'
import type { Clip, Mask, Project } from './types'

export const CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const
export type Corner = (typeof CORNERS)[number]
/** A mask, or the whole picture, which suits a camera with its background removed. */
export const CAMERA_SHAPES = ['circle', 'rect', 'slant', 'notch', 'none'] as const
export type CameraShape = (typeof CAMERA_SHAPES)[number]

/** Puts a clip in a corner of the canvas, cut to a shape. Zooms and moves it had are dropped. `ratio` is width by height of its source. */
export function cameraIn(p: Project, id: string, corner: Corner, shape: CameraShape, ratio = 16 / 9): boolean {
  const f = findClip(p, id)
  if (!f || (f.clip.type !== 'video' && f.clip.type !== 'image')) return false
  const c = f.clip, W = p.width, H = p.height, u = Math.min(W, H), tall = H > W * 1.3, left = corner.endsWith('left'), top = corner.startsWith('top'), gap = u * 0.03
  const r = shape === 'circle' ? 1 : Math.min(16 / 9, Math.max(0.5, ratio)), h = Math.min(shape === 'circle' ? u * (tall ? 0.34 : 0.32) : u * (shape === 'none' ? 0.42 : 0.28), (W * 0.43) / r)
  c.h = h; c.w = h * r; c.scale = 1; c.rotation = 0; c.radius = 0; c.fit = shape === 'none' ? 'contain' : 'cover'
  for (const k of ['x', 'y', 'scale', 'rotation'] as const) delete c.keys[k]
  // the apps put their buttons on the right side and over the bottom of a vertical video
  const from = { l: gap, r: W - gap - (tall && !top ? W * 0.12 : 0), t: gap + (tall ? H * 0.06 : 0), b: H - (tall ? H * 0.2 : shape === 'none' ? 0 : gap) }
  c.x = left ? from.l + c.w / 2 : from.r - c.w / 2; c.y = top ? from.t + h / 2 : from.b - h / 2
  if (shape === 'none') delete c.mask; else c.mask = { kind: shape, x: 0.5, y: 0.5, w: 1, h: 1, radius: 0.2, feather: c.mask?.feather && c.mask.feather < h * 0.2 ? c.mask.feather : 0 } satisfies Mask
  raise(p, c)
  return true
}
/** A camera under full-frame footage would not be seen, so it goes to a layer above. */
function raise(p: Project, c: Clip) {
  const from = p.tracks.find(t => t.clips.some(x => x.id === c.id))!, over = p.tracks.slice(p.tracks.indexOf(from) + 1).some(t => t.kind === 'visual' && t.clips.some(o => (o.type === 'video' || o.type === 'image') && o.w >= p.width * 0.98 && o.h >= p.height * 0.98 && o.start < clipEnd(c) && clipEnd(o) > c.start))
  if (!over) return
  from.clips = from.clips.filter(x => x.id !== c.id)
  const to = autoTrack(p, trackKindFor(c.type), c.start, c.duration)
  to.clips.push(c); to.clips.sort((a, b) => a.start - b.start)
}
