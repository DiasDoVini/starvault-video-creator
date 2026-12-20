export type ClipType = 'video' | 'image' | 'audio' | 'text' | 'shape'
export type Ease = 'linear' | 'in' | 'out' | 'inout' | 'back' | 'hold'
export type KeyProp = 'x' | 'y' | 'scale' | 'rotation' | 'opacity'
/** t is seconds from the start of the clip. The ease shapes the way out of this key. */
export interface Key { t: number; v: number; ease?: Ease }

export const ANIMS = ['none', 'fade', 'slide-left', 'slide-right', 'slide-up', 'slide-down', 'zoom', 'pop', 'wipe', 'blur', 'glitch'] as const
export const TRANSITIONS = ['none', 'fade', 'slide', 'push', 'wipe', 'diamond', 'zoom', 'glitch', 'flash', 'clash'] as const
export const FONTS = ['Teko', 'Orbitron', 'Saira', 'Impact', 'Arial'] as const
export const SHAPES = ['rect', 'ellipse', 'diamond', 'slant', 'notch', 'hex', 'line', 'route'] as const
export const BLENDS = ['source-over', 'screen', 'lighter', 'multiply', 'overlay', 'soft-light', 'color-dodge'] as const
export const MASKS = ['circle', 'rect', 'slant', 'notch', 'diamond', 'hex'] as const
export interface Anim { type: (typeof ANIMS)[number]; dur: number }
export interface Transition { type: (typeof TRANSITIONS)[number]; dur: number }

export interface Filters { brightness: number; contrast: number; saturation: number; hue: number; blur: number }
export interface TextStyle {
  text: string; font: (typeof FONTS)[number]; size: number; weight: number; italic: boolean; upper: boolean
  color: string; color2: string; align: 'left' | 'center' | 'right'; spacing: number; lineHeight: number
  stroke: string; strokeWidth: number; glow: string; glowSize: number
  bg: string; bgShape: 'none' | 'box' | 'slant' | 'notch'; bgPad: number; perLine: boolean
  /** Seconds a countdown still has when the clip ends, because it goes on in another clip. */
  after?: number
}
/** An arrow or a route. The points go from 0 to 1 inside the box of the clip. */
export interface Route {
  points: [number, number][]; curve: boolean; arrow: 'none' | 'end' | 'both'; dash: boolean
  /** Seconds the line takes to draw itself (0: it is already there), and seconds it waits before that. */
  draw: number; delay: number
  /** A number or a short word on the line. */
  label: string
}
/** In a route the fill is the colour of the line, stroke its dark edge and strokeWidth how thick it is. */
export interface ShapeStyle { kind: (typeof SHAPES)[number]; fill: string; fill2: string; stroke: string; strokeWidth: number; route?: Route }

/** Makes one colour of the picture transparent, such as a green screen. The amounts go from 0 to 1. */
export interface Chroma { color: string; tolerance: number; softness: number; spill: number }
/** The part of the box that is shown. The centre and the size are fractions of the box, the feather is in canvas pixels. */
export interface Mask { kind: (typeof MASKS)[number]; x: number; y: number; w: number; h: number; radius: number; feather: number }

/** A word of a caption, in seconds from the start of the clip. `was` is what was heard before a name was corrected, and `p` how sure that was, kept only when it is low. */
export interface Word { t: number; d: number; w: string; p?: number; was?: string }
/** The text of the clip is what is shown. The list only tells when its words are said, so the text can be edited freely. */
export interface Said { look: 'none' | 'color' | 'box' | 'pop' | 'fill' | 'show'; color: string; list: Word[]; /** The times are a guess, shared out over the sentence. */ rough?: boolean }

export interface Clip {
  id: string; type: ClipType; name: string
  /** Position on the timeline, seconds. */
  start: number; duration: number
  /** 'kit:<id>' for the Starvault library, 'user:<id>' for imported media. */
  asset?: string
  /** Where playback starts inside the source, seconds. */
  in: number; speed: number; loop: boolean
  /** A still: the whole clip shows the frame at `in`, in silence. */
  freeze?: boolean
  /** Centre of the box in canvas pixels, and its size before scale. */
  x: number; y: number; w: number; h: number; scale: number; rotation: number; opacity: number
  fit: 'cover' | 'contain' | 'fill'
  /** Which part of the source stays visible when fit is cover: 0 left/top, 1 right/bottom. */
  panX: number; panY: number
  flipH: boolean; radius: number; blend: (typeof BLENDS)[number]; filters: Filters
  border: string; borderWidth: number; glow: string; glowSize: number
  chroma?: Chroma; mask?: Mask
  animIn: Anim; animOut: Anim
  /** Plays over the cut with the clip right before it on the same track. */
  transition: Transition
  keys: Partial<Record<KeyProp, Key[]>>
  volume: number; fadeIn: number; fadeOut: number
  /** A narration: the other sounds go down while it has voice. */
  voice?: boolean
  text?: TextStyle; shape?: ShapeStyle
  /** A caption that follows a voice: when each word is said and how the current one stands out. */
  said?: Said
  /** A place in a ready-made video kept for the person's footage, and what should go there. Without an asset it is still empty. */
  slot?: string
  /** Clips that came from the same template. */
  group?: string
  /** Which template made this clip, which piece of it this is, and the choices it was made with. */
  tpl?: { id: string; i: number; v: Record<string, string> }
  /** The play of a tactical board. Only on its map. */
  board?: Board
}
/* A tactical board. Places go from 0 to 1 over the map, so the same play fits every size. */
export type Side = 'chaos' | 'order' | 'neutral'
export interface BoardToken { id: string; hero: string; side: Side; x: number; y: number }
/** An arrow. With a token it is the way that token walks. */
export interface BoardLine { id: string; token?: string; side: Side; points: [number, number][]; curve: boolean; dash: boolean }
export interface BoardZone { id: string; side: Side; kind: 'ellipse' | 'rect'; x: number; y: number; w: number; h: number }
export interface BoardLabel { id: string; side: Side; x: number; y: number; text: string }
export interface BoardStep { id: string; text: string; dur: number; lines: BoardLine[]; zones: BoardZone[]; labels: BoardLabel[] }
export interface Board {
  /** Width of a portrait, as a part of the shorter side of the map. */
  size: number
  /** What earlier steps drew stays, faded. */
  keep: boolean
  tokens: BoardToken[]; steps: BoardStep[]
}
export interface Track { id: string; name: string; kind: 'visual' | 'audio'; muted: boolean; hidden: boolean; locked: boolean; clips: Clip[] }
/** What the person wrote for publishing. A missing field follows the draft made from the project. */
export interface Post { lang?: 'en' | 'pt'; title?: string; description?: string; chapters?: string; tags?: string }
export interface Mark { id: string; t: number }
/** A tempo corrected by hand: `at` is a strong beat, in seconds of the source. 0 BPM means that the sound has no beat. `follow` keeps the beats that were heard in music that changes speed. */
export interface Tempo { bpm: number; at: number; follow?: boolean }
export interface Project {
  /** Which version of the project format this is. Projects from before it existed have none. */
  format?: number
  id: string; name: string; kind: 'video' | 'image'
  width: number; height: number; fps: number; background: string
  /** First track is the bottom layer. */
  tracks: Track[]
  post?: Post
  /** Moments marked during playback, in timeline seconds. */
  marks?: Mark[]
  /** How much other sounds go down under a narration, from 0 to 1. */
  duck?: number
  /** Corrected tempo of the sounds used here, by asset. */
  tempo?: Record<string, Tempo>
  created: number; updated: number
}

export interface Asset {
  id: string; type: 'image' | 'video' | 'audio'; cat: string; name: string; namePt?: string
  heroes: string[]; tags: string[]; src: string; thumb?: string; strip?: string
  w?: number; h?: number; duration?: number; alpha?: boolean; audio?: boolean; peaks?: number[]
  /** Ids this asset had in older versions. Saved projects may still use them. */
  was?: string[]
  /** Official data of an upgrade, from the developers' Modules.json. */
  item?: { kind: string; price: number; stack: number; text: string; textPt: string }
}
export const ITEM_KINDS = [['Attack', 'Ataque'], ['Defense', 'Defesa'], ['Wisdom', 'Sabedoria'], ['Complex', 'Complexo'], ['Consumable', 'Consumível'], ['Artefact', 'Artefato']] as const
export const isItem = (a: Asset) => a.cat === 'item' || a.cat === 'olditem'
export const hadId = (a: Asset, id: string) => a.id === id || !!a.was?.includes(id)
export interface Hero { id: string; name: string; accent: string }

export interface Format { id: string; name: string; namePt: string; w: number; h: number; kind: 'video' | 'image'; use: string; usePt: string }
export const FORMATS: Format[] = [
  { id: 'landscape', name: 'Landscape video', namePt: 'Vídeo horizontal', w: 1920, h: 1080, kind: 'video', use: 'YouTube, Twitch', usePt: 'YouTube, Twitch' },
  { id: 'vertical', name: 'Vertical short', namePt: 'Short vertical', w: 1080, h: 1920, kind: 'video', use: 'TikTok, Shorts, Reels', usePt: 'TikTok, Shorts, Reels' },
  { id: 'square', name: 'Square video', namePt: 'Vídeo quadrado', w: 1080, h: 1080, kind: 'video', use: 'Instagram, X', usePt: 'Instagram, X' },
  { id: 'thumbnail', name: 'Thumbnail', namePt: 'Thumbnail', w: 1280, h: 720, kind: 'image', use: 'YouTube cover', usePt: 'Capa do YouTube' },
  { id: 'post', name: 'Post', namePt: 'Post', w: 1080, h: 1350, kind: 'image', use: 'Instagram, X, Discord', usePt: 'Instagram, X, Discord' },
  { id: 'cover', name: 'Vertical cover', namePt: 'Capa vertical', w: 1080, h: 1920, kind: 'image', use: 'Shorts and stories', usePt: 'Shorts e stories' },
  { id: 'banner', name: 'Channel banner', namePt: 'Banner do canal', w: 2560, h: 1440, kind: 'image', use: 'YouTube channel art', usePt: 'Arte do canal no YouTube' },
]
