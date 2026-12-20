// The channel brand: a name, a handle, a logo and two colours that ready-made scenes use.
// A scene keeps the brand it was made with in its own choices (tpl.v), so it can be rebuilt on any device, with or without a brand there.
import { DEEP, GOLD, INK, LILAC, VIOLET } from './palette'
import type { Clip } from './types'

export interface Brand { name: string; handle: string; /** 'user:<id>' of an imported image. */ logo: string; color: string; color2: string }
export const NO_BRAND: Brand = { name: '', handle: '', logo: '', color: '', color2: '' }
export const hasBrand = (b: Brand) => Object.values(b).some(Boolean)

/** Any colour the editor accepts as #rrggbb, or nothing. */
export function toHex(v: unknown): string {
  if (typeof v !== 'string') return ''
  const s = v.trim().toLowerCase(), rgb = /^rgba?\(\s*(\d{1,3})[,\s]+(\d{1,3})[,\s]+(\d{1,3})/.exec(s)
  if (rgb) return '#' + rgb.slice(1, 4).map(x => Math.min(255, +x).toString(16).padStart(2, '0')).join('')
  return /^#([0-9a-f]{6}|[0-9a-f]{8})$/.test(s) ? s.slice(0, 7) : /^#[0-9a-f]{3,4}$/.test(s) ? '#' + [...s.slice(1, 4)].map(c => c + c).join('') : ''
}
/** Rebuilds a brand from storage or from an agent. Whatever is not valid becomes empty. */
export function readBrand(raw: unknown): Brand {
  const b = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>, str = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 60) : '')
  return { name: str(b.name), handle: str(b.handle), logo: typeof b.logo === 'string' && /^user:[\w-]+$/.test(b.logo) ? b.logo : '', color: toHex(b.color), color2: toHex(b.color2) }
}

/* ---------- what each scene takes from the brand ---------- */
const WORDS: Record<string, (b: Brand) => Record<string, string>> = {
  'lower-third': b => ({ name: b.name || b.handle, role: b.name ? b.handle : '' }),
  end: b => ({ channel: b.handle || b.name }),
}
const LOOK = ['brandColor', 'brandColor2', 'brandLogo', 'brandRatio']
/** The choices the brand makes for a scene. 'brand.<key>' remembers which words came from the brand and not from a person. Empty values are included, so they can also undo an older brand. */
export function brandChoices(b: Brand, scene: string, ratio = 1): Record<string, string> {
  const words = Object.entries(WORDS[scene]?.(b) ?? {}), logo = LOGO[scene] ? b.logo : ''
  return { brandColor: b.color, brandColor2: b.color2, brandLogo: logo, brandRatio: logo && String(+ratio.toFixed(4)), ...Object.fromEntries(words.flatMap(([k, w]) => [[k, w], [`brand.${k}`, w]])) }
}
/** The same choices as params for a new scene: only what the brand really has. */
export const brandParams = (b: Brand, scene: string, ratio?: number) => Object.fromEntries(Object.entries(brandChoices(b, scene, ratio)).filter(e => e[1]))
/** The part of a scene's params that belongs to the brand, checked. `v` holds the words the scene ended up with. */
export function keepBrand(params: Record<string, unknown>, v: Record<string, string>): Record<string, string> {
  const b = readBrand({ logo: params.brandLogo, color: params.brandColor, color2: params.brandColor2 }), ratio = Number(params.brandRatio), all: Record<string, string> = { brandColor: b.color, brandColor2: b.color2, brandLogo: b.logo, brandRatio: b.logo && String(ratio > 0.01 && ratio < 100 ? ratio : 1) }
  for (const k of Object.keys(v)) if (v[k] && params[`brand.${k}`] === v[k]) all[`brand.${k}`] = v[k]
  return Object.fromEntries(Object.entries(all).filter(e => e[1]))
}
export const isBrandKey = (k: string) => LOOK.includes(k) || k.startsWith('brand.')

/** Piece number of the logo. It is far from the others, so a scene can gain or lose it without moving the rest. */
export const LOGO_SLOT = 900
const corner = (_w: number, _h: number, u: number) => [105 * u, 105 * u, 120 * u] as const
type Spot = (w: number, h: number, u: number, tall: boolean) => readonly [x: number, y: number, box: number] | null
/** Where the logo goes: centre and box, in canvas pixels. Scenes that are not here have no room for one. */
const LOGO: Record<string, Spot> = {
  'lower-third': (w, h, u, tall) => { const bar = Math.min(680 * u, w * 0.8); return [(tall ? w / 2 + bar / 2 : bar + 90 * u) + 90 * u, tall ? h * 0.72 : h - 170 * u, 135 * u] },
  'hero-intro': (w, h, u, tall) => (tall ? [w / 2, h * 0.06, 130 * u] : [w * 0.07 + 65 * u, h * 0.14, 130 * u]),
  end: (w, h, u, tall) => (tall && h < w * 1.5 ? [w / 2, h * 0.45, 190 * u] : tall ? [w / 2, h * 0.42, 250 * u] : [w / 2, h * 0.625, Math.min(w * 0.105, 200 * u)]),
  'thumb-hero': (w, h, u, tall) => (tall ? [w * 0.88, h * 0.05, 110 * u] : [w * 0.07, h * 0.9, 130 * u]),
  'tier-list': (_w, _h, u) => [90 * u, 84 * u, 110 * u],
  bracket: corner, scoreboard: corner, lineup: corner, schedule: corner,
  'starting-soon': (w, h, u) => [w / 2, h / 2 + 355 * u, 140 * u], 'be-right-back': (w, h, u) => [w / 2, h / 2 + 355 * u, 140 * u],
  rank: corner, victory: corner, build: (_w, _h, u) => [84 * u, 84 * u, 110 * u],
  'before-after': (w, h, u) => (w > h * 1.3 ? [95 * u, h - 95 * u, 120 * u] : h > w * 1.5 ? corner(w, h, u) : null),
}
export const logoSpot = (scene: string, w: number, h: number) => LOGO[scene]?.(w, h, Math.min(w, h) / 1080, h > w * 1.1) ?? null

/* ---------- colours ---------- */
const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
const mix = (a: string, b: string, k: number) => { const x = rgb(a), y = rgb(b); return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, '0')).join('') }
const light = (hex: string) => { const [r, g, b] = rgb(hex).map(v => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
export const contrast = (a: string, b: string) => { const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05) }
/** Moves a colour towards another one until it can be told apart from the third. */
const until = (c: string, to: string, against: string, min: number) => { let k = 0, v = c; while (contrast(v, against) < min && k < 1) v = mix(c, to, (k += 0.05)); return v }
const clear = (hex: string, a: string) => `rgba(${rgb(hex).join(',')},${a})`
/** Scenes where gold is decoration. Elsewhere it means something, like the yellow items or the B tier. */
const GOLDEN = ['hook', 'thumb-hero', 'victory']

/** Repaints the game's violet and gold with the brand colours. White text stays readable on shapes, and text on a painted bar turns dark or white by itself. */
export function paint(clips: Clip[], scene: string, v: Record<string, string>) {
  const main = v.brandColor, second = GOLDEN.includes(scene) ? v.brandColor2 : ''
  if (!main && !second) return
  const line = (c: string) => (main && c === VIOLET ? main : second && c === GOLD ? second : c)
  const fill = (c: string) => {
    const soft = /^rgba\((122,43,255|255,197,61|26,8,66),([\d.]+)\)$/.exec(c)
    if (soft) { const base = soft[1] === '255,197,61' ? second : main; return base ? clear(soft[1] === '26,8,66' ? mix(base, '#000000', 0.72) : until(base, '#000000', '#ffffff', 3), soft[2]) : c }
    if (!main) return c
    const solid = until(main, '#000000', '#ffffff', 3)
    return c === VIOLET ? solid : c === '#4a17b0' ? mix(solid, '#000000', 0.35) : c === DEEP ? mix(main, '#000000', 0.68) : c
  }
  for (const c of clips) {
    c.glow = line(c.glow); c.border = line(c.border)
    if (c.shape) { c.shape.fill = fill(c.shape.fill); c.shape.fill2 = fill(c.shape.fill2); c.shape.stroke = line(c.shape.stroke) }
    if (c.text) {
      const t = c.text, bg = line(t.bg)
      if (bg !== t.bg) { t.bg = bg; t.color = contrast(bg, '#ffffff') >= contrast(bg, INK) ? '#ffffff' : INK }
      if (main && t.color === LILAC) t.color = until(mix(main, '#ffffff', 0.75), '#ffffff', INK, 7)
      if (second && t.color2 === GOLD) t.color2 = until(second, '#ffffff', INK, 4.5)
      t.glow = line(t.glow)
    }
  }
}
