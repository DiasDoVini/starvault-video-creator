// Where animated pictures and transparent videos go, and what those places accept.

/** What Discord asks for in its help pages "How to Add Custom Emojis" and "Tips for Sticker Creators", read on 2026-12-20. Limits change, so they are kept together here. */
export const PRESETS = {
  emoji: { kind: 'gif', side: 128, square: true, bytes: 256e3, fps: 20, seconds: 3 },
  sticker: { kind: 'apng', side: 320, square: true, bytes: 512e3, fps: 20, seconds: 3 },
} as const
export type Preset = keyof typeof PRESETS

export type AnimKind = 'gif' | 'apng' | 'frames'
export interface AnimOptions {
  kind: AnimKind
  /** Long side of the picture, or the side of the square. */
  side: number; fps: number
  /** How many times it plays. 0 repeats forever. */
  plays: number
  /** 0 keeps every colour. A GIF has 256 at most. */
  colors: number; dither: 'pattern' | 'fine' | 'none'; transparent: boolean
  /** Puts the picture in a square, whole or cropped. */
  square?: 'fit' | 'crop'
  from: number; to: number
  /** Gives up colours and frames until the file is smaller than this. */
  bytes?: number
}
export const GIF_FPS = [10, 15, 20, 25], SIDES = [240, 320, 480, 640, 800, 1080, 1920]
/** Size of the file's picture and of the project inside it. */
export function animSize(w: number, h: number, o: Pick<AnimOptions, 'side' | 'square'>) {
  const side = Math.max(16, Math.min(4096, Math.round(o.side))), k = side / (o.square === 'crop' ? Math.min(w, h) : Math.max(w, h)), pw = Math.max(1, Math.round(w * k)), ph = Math.max(1, Math.round(h * k))
  return { W: o.square ? side : pw, H: o.square ? side : ph, w: pw, h: ph }
}
/** What an agent asked for, checked. */
export function animOptions(p: { width: number; height: number; fps: number; tracks: { clips: { start: number; duration: number }[] }[] }, q: Record<string, any>): AnimOptions {
  const name = q.for === undefined ? undefined : String(q.for), preset = name ? PRESETS[name as Preset] : undefined, n = (v: unknown, or: number, min: number, max: number) => { if (v === undefined) return or; const x = Number(v); if (!Number.isFinite(x)) throw new Error(`"${v}" is not a number`); return Math.min(max, Math.max(min, x)) }
  if (name && !Object.hasOwn(PRESETS, name)) throw new Error(`Unknown use "${name}". Use one of ${Object.keys(PRESETS).join(', ')}`)
  const kind: AnimKind = q.format === 'zip' ? 'frames' : q.format, long = Math.max(p.width, p.height), end = Math.max(0, ...p.tracks.flatMap(t => t.clips.map(c => c.start + c.duration)))
  if (preset && kind !== preset.kind) throw new Error(`A Discord ${name} must be a .${preset.kind} file`)
  // `width` counts for the picture, as it does in an image. Without it, the short side in `height` is used
  const side = preset ? preset.side : q.width !== undefined ? n(q.width, long, 16, 4096) * Math.max(1, p.height / p.width) : q.height !== undefined ? (n(q.height, 0, 16, 4096) * long) / Math.min(p.width, p.height) : kind === 'frames' ? long : Math.min(480, long)
  const from = n(q.from, 0, 0, end), to = n(q.to, preset ? Math.min(end, from + preset.seconds) : end, from, end), colors = n(q.colors, kind === 'gif' ? 256 : 0, 0, 256)
  return {
    kind, side: Math.round(Math.min(4096, side)), fps: Math.round(n(q.fps, kind === 'frames' ? p.fps : preset?.fps ?? 15, 1, kind === 'gif' ? 50 : 60)), plays: Math.round(n(q.plays, 0, 0, 1000)), colors: colors ? Math.max(4, Math.round(colors)) : kind === 'gif' ? 256 : 0,
    dither: ['pattern', 'fine', 'none'].includes(q.dither) ? q.dither : 'pattern', transparent: q.transparent === undefined ? !!preset : !!q.transparent, from, to, ...(preset && { square: q.square === 'crop' ? 'crop' : 'fit' }), ...((preset || q.max_bytes !== undefined) && { bytes: n(q.max_bytes, preset?.bytes ?? 0, 1000, 1e9) }),
  }
}
/** Smaller and smaller versions of the same animation, the closest to what was asked first. */
export function ladder(o: AnimOptions): AnimOptions[] {
  const full = o.colors || 256, steps: [colors: number, fps: number][] = [[1, 1], [0.5, 1], [0.5, 0.75], [0.25, 0.75], [0.25, 0.5], [0.125, 0.5], [0.0625, 0.4], [0.0625, 0.25]]
  return [...(o.colors ? [] : [o]), ...steps.map(([c, f], i) => ({ ...o, colors: Math.max(8, Math.round(full * c)), fps: Math.max(4, Math.round(o.fps * f)), dither: i > 4 && o.dither !== 'none' ? 'none' as const : o.dither }))]
}
