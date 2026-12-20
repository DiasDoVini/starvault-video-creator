// Saves copies of a project in other sizes or in the other language. Used by the dialogs and by agents.
import { renderStill } from '../engine/export'
import { readProject, uid } from '../model/ops'
import { FORMATS, type Project } from '../model/types'
import { copyName, coverTime, otherFormats, toFormat, toLanguage, type Footage, type Translated, type VideoLang } from '../model/variants'
import { db } from './db'
import { useEditor } from './editor'
import { getAsset, loadLibrary, useLibrary } from './library'

export const library = () => { const { kit, heroes } = useLibrary.getState(); return { assets: kit, heroes } }
/** The open project as it is now, or a saved one. */
export async function sourceProject(id?: unknown): Promise<Project> {
  const open = useEditor.getState().project
  if (!id) { if (!open) throw new Error('No project is open. Open one, or give a project id'); return open }
  if (open?.id === id) return open
  const row = await db.project(String(id))
  if (!row) throw new Error(`No project with id "${id}"`)
  return readProject(row.project)
}
async function save(p: Project, at: number): Promise<Project> {
  const made = { ...p, id: uid('p'), created: at, updated: at }
  const cover = await renderStill(made, coverTime(made), { width: made.width >= made.height ? 480 : 270, type: 'image/webp', quality: 0.8 }).catch(() => undefined)
  await db.saveProject({ id: made.id, project: made, cover })
  return made
}
/** Copies in each of the sizes. `name` puts the format's name in the person's language. */
export async function makeFormats(p: Project, ids: unknown, footage: Footage, name: (f: (typeof FORMATS)[number]) => string = f => f.name): Promise<{ p: Project; made: Project[] }> {
  await loadLibrary()
  const list = otherFormats(p), wanted = Array.isArray(ids) && ids.length ? [...new Set(ids.map(String))] : list.map(f => f.id)
  // every size is checked before the first copy is saved
  const formats = wanted.map(id => { const f = list.find(f => f.id === id); if (!f) throw new Error(`"${id}" is not another size for this ${p.kind}. Use ${list.map(f => f.id).join(', ')}`); return f })
  const now = Date.now(), made: Project[] = []
  for (const [i, f] of formats.entries()) made.push(await save({ ...toFormat(p, library(), getAsset, f.w, f.h, footage), name: copyName(p.name, name(f)) }, now - i))
  return { p, made }
}
export async function makeLanguage(p: Project, to: VideoLang, name = to === 'pt' ? 'Portuguese' : 'English'): Promise<Translated> {
  await loadLibrary()
  const r = toLanguage(p, library(), to)
  return { ...r, project: await save({ ...r.project, name: copyName(r.project.name, name) }, Date.now()) }
}
