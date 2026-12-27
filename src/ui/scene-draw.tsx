// Scenes drawn as small pictures and put on the timeline. Kept apart from the library panel so the home page loads less.
import { useEffect, useRef, useState } from 'react'
import { renderStill } from '../engine/still'
import { player } from '../engine/player'
import { useLang } from '../i18n'
import { clipEnd, newProject, projectDuration } from '../model/ops'
import { TEMPLATES, applyTemplate, samplesPt } from '../model/templates'
import { sceneBrand, useBrand } from '../store/brand'
import { edit, endMerge, seek, select, useEditor, usePlayback } from '../store/editor'
import { loadLibrary, useLibrary } from '../store/library'

const samples = (id: string, brand = useBrand.getState()) => ({ ...(useLang.getState().lang === 'pt' && samplesPt(id)), ...sceneBrand(id, brand) })
/** Where the last scene ended, and where the playhead was left to show it. */
let after: { project: string; shown: number; end: number } | null = null
export function addTemplate(id: string, at?: number, params: Record<string, string> = {}) {
  const now = usePlayback.getState().t, open = useEditor.getState().project
  // scenes picked one after the other follow each other, unless the playhead was moved in between
  const start = at ?? (after && after.project === open?.id && after.shown === now ? after.end : now)
  const { kit, heroes } = useLibrary.getState(); let ids: string[] = []
  endMerge()
  edit(p => { ids = applyTemplate(p, { assets: kit, heroes }, id, p.kind === 'image' ? 0 : start, { ...samples(id), ...params }) })
  endMerge(); select(ids)
  const p = useEditor.getState().project
  if (!p || p.kind === 'image') return
  // a scene starts empty and animates in, so the playhead goes to a moment where it can be seen
  const clips = p.tracks.flatMap(t => t.clips).filter(c => ids.includes(c.id) && c.type !== 'audio'), end = Math.max(...clips.map(clipEnd)), from = Math.min(...clips.map(c => c.start)), shown = Math.round((from + (end - from) * 0.6) * p.fps) / p.fps
  player.pause(); seek(shown); after = { project: p.id, shown, end }
}
/* ---------- template pictures, drawn by the real compositor ---------- */
const thumbs = new Map<string, Promise<string>>()
let chain: Promise<unknown> = Promise.resolve()
/** Draws a scene with its sample words, one at a time. Returns the address of the picture. */
export function drawScene(id: string, tall: boolean, brand?: Parameters<typeof samples>[1]): Promise<string> {
  return loadLibrary().then(() => (chain = chain.catch(() => {}).then(async () => {
    const tpl = TEMPLATES.find(x => x.id === id)!, { kit, heroes } = useLibrary.getState(), p = newProject({ width: tall ? 1080 : 1920, height: tall ? 1920 : 1080, background: '#1b1038', kind: tpl.for === 'image' ? 'image' : 'video' })
    applyTemplate(p, { assets: kit, heroes }, id, 0, samples(id, brand))
    return URL.createObjectURL(await renderStill(p, projectDuration(p) * 0.6, { width: tall ? 216 : 384, type: 'image/webp', quality: 0.85 }))
  })) as Promise<string>)
}
function templateThumb(id: string, tall: boolean) {
  const key = `${id}${tall}${useLang.getState().lang}${JSON.stringify(useBrand.getState())}`
  let t = thumbs.get(key)
  if (!t) {
    t = drawScene(id, tall)
    thumbs.set(key, t); t.catch(() => thumbs.delete(key))
  }
  return t
}
export function TemplateThumb({ id, tall = false }: { id: string; tall?: boolean }) {
  const [src, setSrc] = useState(''), ref = useRef<HTMLSpanElement>(null), brand = useBrand()
  useEffect(() => {
    let live = true
    const io = new IntersectionObserver(e => { if (e.some(x => x.isIntersecting)) { io.disconnect(); templateThumb(id, tall).then(u => live && setSrc(u)).catch(() => {}) } }, { rootMargin: '200px' })
    io.observe(ref.current!)
    return () => { live = false; io.disconnect() }
  }, [id, tall, brand])
  return <span ref={ref} className={`tpl-thumb ${tall ? 'tall' : ''}`}>{src && <img src={src} alt="" />}</span>
}

