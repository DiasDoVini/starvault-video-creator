// What agents can do with captions: ask for a transcription, read the lines, and correct them.
import { allNames, makeCaptions, usePrefs, wide } from './captions/job'
import { FROM, megabytes } from './captions/models'
import { LANGS } from './captions/words'
import { loadFonts } from './engine/render'
import { CAPTIONS, LOOKS, captionTrack, firstColor, fixCaptions, joinCaption, likely, readCaptions, restyle, rewrite, shiftCaptions, sources, splitCaption, timeCaption, toSrt, type CaptionStyle } from './model/captions'
import { isColor } from './model/ops'
import type { Project, Said } from './model/types'
import { useBrand } from './store/brand'
import { useEditor } from './store/editor'
import { getAsset } from './store/library'

type Q = Record<string, any>
const r2 = (v: number) => Math.round(v * 100) / 100
const hears = (ref?: string) => { const a = getAsset(ref); return !!a && (a.type === 'audio' || !!a.audio) }
const oneOf = <T extends string>(v: unknown, list: readonly T[], name: string): T => { if (!list.includes(v as T)) throw new Error(`${name} must be one of ${list.join(', ')}`); return v as T }
const number = (v: unknown, name: string) => { if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`${name} must be a number`); return v }
const lineOf = (p: Project, id: unknown) => { const c = p.tracks.flatMap(t => (t.locked ? [] : t.clips)).find(x => x.id === id); if (c?.type !== 'text') throw new Error(`No caption with id "${id}" on an unlocked layer. get_captions lists them`); return c.id }
const layer = (p: Project, q: Q) => { const t = captionTrack(p, q.track && String(q.track)); if (!t) throw new Error('There are no captions. Use transcribe or add_captions first'); if (t.locked) throw new Error(`The layer ${t.name} is locked`); return t.id }

/** Fields that are left out come from the captions that are there, or from what the person used last. */
function styleFrom(q: Q, now?: Said): CaptionStyle {
  const d = usePrefs.getState().style, b = useBrand.getState(), id = q.style === undefined ? d.id : oneOf(q.style, Object.keys(CAPTIONS), 'style'), fresh = q.style !== undefined
  if (q.color !== undefined && !isColor(q.color)) throw new Error('color must be a CSS color such as #ffc53d')
  return {
    id, lines: q.lines === undefined ? d.lines : q.lines === 1 ? 1 : 2, place: q.place === undefined ? d.place : oneOf(q.place, ['low', 'middle', 'top'], 'place'),
    look: q.look !== undefined ? oneOf(q.look, LOOKS, 'look') : fresh ? CAPTIONS[id].look : now?.look ?? d.look, color: q.color || (fresh ? firstColor(id, b.color2 || b.color) : now?.color ?? d.color),
  }
}

/** Steps of edit, each on the project that is being changed. */
export const CAPTION_OPS: Record<string, (p: Project, q: Q) => unknown> = {
  update_caption: (p, q) => {
    const id = lineOf(p, q.id), c = p.tracks.flatMap(t => t.clips).find(x => x.id === id)!
    if (q.text !== undefined) rewrite(p, id, String(q.text))
    if ((q.start !== undefined || q.end !== undefined) && !timeCaption(p, id, q.start === undefined ? c.start : number(q.start, 'start'), q.end === undefined ? c.start + c.duration : number(q.end, 'end'))) throw new Error(`Caption ${id} does not fit there, between the other ones`)
    return id
  },
  split_caption: (p, q) => { const r = splitCaption(p, lineOf(p, q.id), number(q.word, 'word')); if (!r) throw new Error('word is how many words stay in the first part. It must leave at least one for the second'); return r },
  join_caption: (p, q) => { if (!joinCaption(p, lineOf(p, q.id))) throw new Error('There is no caption after this one'); return String(q.id) },
  shift_captions: (p, q) => { layer(p, q); if (q.from !== undefined) lineOf(p, q.from); return r2(shiftCaptions(p, number(q.by, 'by'), { track: q.track, from: q.from })) },
  style_captions: (p, q) => { const track = layer(p, q), s = styleFrom(q, captionTrack(p, track)!.clips.find(c => c.said)?.said); return restyle(p, s, { wide, track }) },
  fix_names: (p, q) => { const track = layer(p, q); return fixCaptions(p, [...(Array.isArray(q.names) ? q.names.map(String).slice(0, 60) : []), ...allNames(usePrefs.getState().names)], track) },
}

const lines = (p: Project, q: Q) => {
  const track = captionTrack(p, q.track && String(q.track)), all = readCaptions(p, track?.id), from = Number(q.from ?? 0), list = all.filter(l => l.end > from && l.start < Number(q.to ?? Infinity)), some = list.slice(0, 300)
  return {
    track: track?.id, total: all.length, captions: some.map(l => {
      const unsure = l.words.filter(w => w.p !== undefined).map(w => w.w), fixed = l.words.filter(w => w.was).map(w => `${w.was} -> ${w.w}`)
      return { id: l.id, start: r2(l.start), end: r2(l.end), text: l.text, ...(unsure.length && { unsure }), ...(fixed.length && { corrected: fixed }), ...((l.rough || !l.timed) && { wordTimes: l.timed ? 'a guess' : 'none' }), ...(q.words && { words: l.words.map(w => [w.w, r2(w.t), r2(w.t + w.d)]) }) }
    }), ...(list.length > some.length && { more: `Call again with from: ${r2(list[some.length].start)}` }),
  }
}
export const CAPTION_COMMANDS: Record<string, (p: Project, q: Q, ctx: { onProgress?: (p: number, note: string) => void; signal?: AbortSignal }) => unknown> = {
  get_captions: (p, q) => q.format === 'srt' ? { srt: toSrt(readCaptions(p, q.track && String(q.track))) } : lines(p, q),
  transcribe: async (p, q, ctx) => {
    if (p.kind !== 'video') throw new Error('Image projects have no sound')
    const all = sources(p, hears), ids = Array.isArray(q.clips) ? q.clips.map(String) : undefined, known = new Set(all.flatMap(s => s.clips))
    if (!all.length) throw new Error('Nothing on the timeline has sound that can be heard. Muted tracks, clips at volume 0 and frozen clips are left out')
    const deaf = ids?.filter(x => !known.has(x)); if (deaf?.length) throw new Error(`These clips have no sound that can be heard: ${deaf.join(', ')}`)
    const track = q.track === undefined ? undefined : all.find(s => s.kind === 'track' && s.id === q.track); if (q.track !== undefined && !track) throw new Error(`No track "${q.track}" with sound`)
    const lang = q.language === undefined || q.language === 'auto' ? undefined : oneOf(q.language, LANGS, 'language'), src = track ?? (q.everything ? all.find(s => s.kind === 'all') : undefined) ?? likely(p, all)!
    const clips = ids ?? src.clips, model = q.model === 'precise' ? 'precise' : 'light', fresh = usePrefs.getState().style
    await loadFonts()
    try {
      const r = await makeCaptions({
        clips, model, lang, names: [...(Array.isArray(q.names) ? q.names.map(String) : []), usePrefs.getState().names].join(', '), fix: q.fix_names !== false, style: q.style || q.look || q.color || q.lines || q.place ? styleFrom(q) : fresh, replace: q.replace !== false, download: q.download === true, signal: ctx.signal,
        tell: b => ctx.onProgress?.(b.step === 'download' ? b.p * 0.5 : b.step === 'load' ? 0.5 : 0.5 + b.p * 0.5, b.step === 'download' ? 'Downloading the speech model' : b.step === 'load' ? 'Starting the speech model' : 'Listening'),
      })
      return { language: r.lang, secondsHeard: r2(r.seconds), took: r2(r.took), namesCorrected: r.fixed, ...(r.rough && { note: 'In some lines the time of each word is a guess' }), ...lines(useEditor.getState().project!, {}) }
    } catch (e) {
      if (e instanceof Error && 'bytes' in e) throw new Error(`The speech model is not in this browser yet. It is a download of ${megabytes(Number(e.bytes))} MB from ${FROM}, made once. The sound never leaves the device. Ask the person, then call again with download: true`)
      throw e
    }
  },
}
