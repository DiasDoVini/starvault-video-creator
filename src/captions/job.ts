// One transcription at a time, whoever asked for it. The panel shows how it goes, and agents wait for it.
import { create } from 'zustand'
import { fontOf, loadFonts, type Ctx } from '../engine/render'
import { tr } from '../i18n'
import { LOOKS, makeTape, placeWords, type CaptionStyle, type Wide } from '../model/captions'
import { fixNames, hintOf, misheard, terms } from '../model/glossary'
import { isColor } from '../model/ops'
import { GOLD } from '../model/palette'
import { edit, endMerge, select, useEditor } from '../store/editor'
import { getAsset, useLibrary } from '../store/library'
import type { ModelId } from './models'

/* ---------- what the person chose last time ---------- */
export interface Prefs { style: CaptionStyle; model: ModelId; /** '' finds it out. */ lang: string; fix: boolean; /** Names of their own, with commas. */ names: string }
const KEY = 'starvault-captions', FIRST: Prefs = { style: { id: 'clean', lines: 2, look: 'color', color: GOLD, place: 'low' }, model: 'light', lang: '', fix: true, names: '' }
function readPrefs(): Prefs {
  try {
    const o = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>, s = (o.style ?? {}) as Partial<CaptionStyle>, d = FIRST.style
    return { style: { id: typeof s.id === 'string' ? s.id : d.id, lines: s.lines === 1 ? 1 : 2, look: LOOKS.includes(s.look as never) ? s.look! : d.look, color: s.color && isColor(s.color) ? s.color : d.color, place: s.place === 'top' || s.place === 'middle' ? s.place : 'low' }, model: o.model === 'precise' ? 'precise' : 'light', lang: typeof o.lang === 'string' && /^[a-z]{0,3}$/.test(o.lang) ? o.lang : '', fix: o.fix !== false, names: typeof o.names === 'string' ? o.names.slice(0, 600) : '' }
  } catch { return FIRST }
}
export const usePrefs = create<Prefs>(readPrefs)
export const setPrefs = (p: Partial<Prefs>) => { usePrefs.setState(p); try { localStorage.setItem(KEY, JSON.stringify(usePrefs.getState())) } catch { /* private mode */ } }
export const ownNames = (text: string) => text.split(/[,;\n]/).map(x => x.trim()).filter(Boolean).slice(0, 60)
export const allNames = (own = '') => { const { kit, heroes } = useLibrary.getState(); return terms({ heroes, assets: kit }, ownNames(own)) }

/* ---------- measuring words as they will be drawn ---------- */
let pen: Ctx | undefined
export const wide: Wide = (t, text) => { pen ??= new OffscreenCanvas(1, 1).getContext('2d')!; const font = fontOf(t); if (pen.font !== font) pen.font = font; if ('letterSpacing' in pen) pen.letterSpacing = `${t.spacing}px`; return pen.measureText(t.upper ? text.toUpperCase() : text).width }
export const inked = () => loadFonts()

/* ---------- the work ---------- */
export interface Busy { step: 'download' | 'load' | 'listen'; p: number; lang: string; /** The last words that were heard. */ last: string }
export interface Made { ids: string[]; lang: string; words: number; fixed: number; rough: number; seconds: number; took: number; /** The project changed while the model was listening. */ moved: boolean }
export const useJob = create<{ busy: Busy | null; error: string }>(() => ({ busy: null, error: '' }))
let stop: AbortController | undefined
export const cancel = () => stop?.abort(new DOMException(tr('Cancelled', 'Cancelado'), 'AbortError'))
useEditor.subscribe((s, o) => { if (o.project && s.project?.id !== o.project.id) cancel() })

export interface Order { clips: string[]; model: ModelId; lang?: string; names?: string; fix: boolean; style: CaptionStyle; replace: boolean; /** The person agreed to the download. */ download: boolean; signal?: AbortSignal; tell?: (b: Busy) => void }
/** Listens to the clips and writes the captions on the timeline, as one undo step. */
export async function makeCaptions(q: Order): Promise<Made> {
  if (useJob.getState().busy) throw new Error(tr('Captions are already being made', 'As legendas já estão sendo feitas'))
  const p = useEditor.getState().project!, own = stop = new AbortController(), quit = () => own.abort(q.signal!.reason), t0 = performance.now()
  q.signal?.addEventListener('abort', quit)
  let busy: Busy = { step: 'load', p: 0, lang: q.lang ?? '', last: '' }
  const show = (b: Partial<Busy>) => { busy = { ...busy, ...b }; useJob.setState({ busy }); q.tell?.(busy) }
  useJob.setState({ error: '' }); show({})
  const tape = () => { const now = useEditor.getState().project!; return JSON.stringify(makeTape(now, q.clips, ref => getAsset(ref)?.duration)) }, before = tape()
  try {
    const names = allNames(q.names), { transcribe } = await import('./transcribe')
    const r = await transcribe(p, { clips: q.clips, model: q.model, lang: q.lang, names: hintOf(names), download: q.download, signal: own.signal, tell: (step, p, lang) => show({ step, p, ...(lang && { lang }) }), onWords: w => show({ last: w.map(x => x.w).join(' ').slice(-120) }) })
    if (useEditor.getState().project?.id !== p.id) throw new DOMException(tr('Cancelled', 'Cancelado'), 'AbortError')
    if (!r.words.length) throw new Error(tr('No speech was heard. Check the source and the language, and that the voice is not muted', 'Nenhuma fala foi ouvida. Confira a origem, o idioma e se a voz não está sem som'))
    const fixes = q.fix ? misheard(r.words, names) : [], words = fixNames(r.words, fixes); let ids: string[] = []
    await loadFonts(); const moved = tape() !== before
    endMerge(); edit(d => { ids = placeWords(d, words, q.style, { wide, replace: q.replace, rough: r.rough }) }); endMerge(); select([])
    return { ids, lang: r.lang, words: words.length, fixed: fixes.length, rough: r.rough.length, seconds: r.seconds, took: (performance.now() - t0) / 1000, moved }
  } catch (e) {
    const { name, message } = e as Error
    if (name !== 'AbortError' && !('bytes' in (e as object))) useJob.setState({ error: message })
    throw e
  } finally { q.signal?.removeEventListener('abort', quit); if (stop === own) stop = undefined; useJob.setState({ busy: null }) }
}
