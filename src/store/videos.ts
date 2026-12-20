// Makes ready-made videos and reads the calculator's builds, for the interface and for agents.
import { renderStill } from '../engine/export'
import { parseSaved, storedBuilds, type Saved } from '../model/calculator'
import { uid } from '../model/ops'
import type { Project } from '../model/types'
import { coverTime } from '../model/variants'
import { buildVideo, insertVideo, type VideoInput } from '../model/videos'
import { sceneBrand } from './brand'
import { library } from './copies'
import { db } from './db'
import { edit, endMerge, select, useEditor } from './editor'
import { loadLibrary } from './library'

export type VideoChoices = Omit<VideoInput, 'brand' | 'width' | 'height'>
/** The video as a project that is not saved anywhere, with the channel brand. Needs the library loaded. */
export const draftVideo = (id: string, size: { width: number; height: number }, o: VideoChoices = {}) => buildVideo(library(), id, { ...o, ...size, brand: scene => sceneBrand(scene) })
/** Saves a ready-made video as a new project. */
export async function makeVideo(id: string, size: { width: number; height: number }, o: VideoChoices = {}, name = ''): Promise<Project> {
  await loadLibrary()
  const now = Date.now(), p: Project = { ...draftVideo(id, size, o).project, id: uid('p'), created: now, updated: now }
  if (name) p.name = name.slice(0, 120)
  const cover = await renderStill(p, coverTime(p), { width: p.width >= p.height ? 480 : 270, type: 'image/webp', quality: 0.8 }).catch(() => undefined)
  await db.saveProject({ id: p.id, project: p, cover })
  return p
}
/** Puts a ready-made video in the open project, as one undo step. Returns the new clips and where they start. */
export function addVideo(id: string, o: VideoChoices = {}, at?: number): { ids: string[]; start: number } {
  const p = useEditor.getState().project
  if (!p) throw new Error('No project is open')
  const video = draftVideo(id, p, o).project; let ids: string[] = []
  endMerge(); edit(d => { ids = insertVideo(d, video, at) }); endMerge(); select([])
  return { ids, start: Math.min(...useEditor.getState().project!.tracks.flatMap(t => t.clips).filter(c => ids.includes(c.id)).map(c => c.start)) }
}
/** What the calculator saved in this browser, or what is in a pasted text. */
export const calculatorBuilds = (text?: string): Saved[] => (text ? parseSaved(text, library()) : storedBuilds(k => { try { return localStorage.getItem(k) } catch { return null } }, library()))
