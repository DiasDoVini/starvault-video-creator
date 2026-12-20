import { produce } from 'immer'
import { create } from 'zustand'
import { findClip, newProject, readProject, uid } from '../model/ops'
import type { Project } from '../model/types'
import { db } from './db'

interface EditorState {
  project: Project | null
  selection: string[]
  past: Project[]; future: Project[]
  save: 'saved' | 'saving' | 'error'
  /** Another tab took this project over. */
  stolen: boolean
  zoom: number; snap: boolean; guides: boolean
  /** On a phone, what sits under the preview. */
  pane: Pane
}
export type Pane = 'library' | 'stage' | 'inspector'
export const useEditor = create<EditorState>(() => ({ project: null, selection: [], past: [], future: [], save: 'saved', stolen: false, zoom: 60, snap: true, guides: false, pane: 'stage' }))
/** The playhead changes on every frame, so it has its own store. */
export const usePlayback = create<{ t: number; playing: boolean }>(() => ({ t: 0, playing: false }))

const set = useEditor.setState, get = useEditor.getState
let mergeKey = ''
/** One undoable change. Calls in a row with the same merge key (a drag, a slider) become a single step.
 * Drags pass the project they started from as base, so every move is computed from the same place. */
export function edit(recipe: (p: Project) => void, merge = '', base?: Project) {
  const s = get()
  if (!s.project || s.stolen) return
  const next = produce(base ?? s.project, d => { recipe(d as Project); d.updated = Date.now() })
  const keep = merge && merge === mergeKey && s.past.length
  mergeKey = merge
  set({ project: next, past: keep ? s.past : [...s.past.slice(-99), s.project], future: [], selection: s.selection.filter(id => findClip(next, id)) })
}
export const endMerge = () => { mergeKey = '' }
export function undo() {
  const s = get(), prev = s.past.at(-1)
  if (prev && s.project) { mergeKey = ''; set({ project: prev, past: s.past.slice(0, -1), future: [s.project, ...s.future], selection: s.selection.filter(id => findClip(prev, id)) }) }
}
export function redo() {
  const s = get(), next = s.future[0]
  if (next && s.project) { mergeKey = ''; set({ project: next, past: [...s.past, s.project], future: s.future.slice(1), selection: s.selection.filter(id => findClip(next, id)) }) }
}
export const select = (ids: string[]) => set({ selection: ids })
export const seek = (t: number) => usePlayback.setState({ t: Math.max(0, t) })

/* ---------- saving ---------- */
let timer = 0, dirty = false
let coverOf: ((p: Project) => Promise<Blob | undefined>) | undefined
export const setCoverMaker = (fn: typeof coverOf) => { coverOf = fn }
let writing: Promise<void> | undefined
/** Returns when everything up to now is stored, also when a save was already on its way. */
export async function flush(): Promise<void> {
  clearTimeout(timer)
  while (writing) await writing
  if (!get().project || !dirty || get().stolen) return
  writing = store(get().project!).finally(() => { writing = undefined })
  await writing
}
async function store(p: Project) {
  dirty = false
  try {
    // the work first: the picture for the home page can take a while, or never come
    const was = (await db.project(p.id))?.cover
    await db.saveProject({ id: p.id, project: p, cover: was })
    const cover = await Promise.race([coverOf?.(p).catch(() => undefined), new Promise<undefined>(ok => setTimeout(ok, 5000))])
    if (cover && !get().stolen) await db.saveProject({ id: p.id, project: p, cover })
    if (!dirty) set({ save: 'saved' })
  } catch (e) { console.error('Could not save the project', e); dirty = true; set({ save: 'error' }) }
}
useEditor.subscribe((s, prev) => {
  if (!s.project || s.project === prev.project || s.project.id !== prev.project?.id) return
  dirty = true
  if (s.save !== 'saving') set({ save: 'saving' })
  clearTimeout(timer)
  timer = setTimeout(flush, 500) as unknown as number
})
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (document.hidden) void flush() })
  addEventListener('beforeunload', e => { if (dirty || writing) { void flush(); e.preventDefault() } })
}

/* ---------- opening: one tab per project, so two tabs never overwrite each other ---------- */
let release: (() => void) | undefined, opened = 0
function lock(id: string, steal: boolean): Promise<boolean> {
  if (!navigator.locks) return Promise.resolve(true)
  return new Promise(ok => {
    const mine = ++opened
    navigator.locks.request(`project-${id}`, steal ? { steal: true } : { ifAvailable: true }, l => {
      if (!l) { ok(false); return }
      ok(true)
      return new Promise<void>(r => { release = r })
    }).catch(() => { if (mine === opened) { release = undefined; usePlayback.setState({ playing: false }); set({ stolen: true }) } })
  })
}
export async function openProject(id: string, steal = false): Promise<'ok' | 'missing' | 'busy'> {
  if (closing) await closing
  if (get().project?.id === id && !get().stolen) return 'ok'
  await closeProject()
  if (!(await lock(id, steal))) return 'busy'
  const row = await db.project(id)
  if (!row) { release?.(); return 'missing' }
  mergeKey = ''
  usePlayback.setState({ t: 0, playing: false })
  const project = readProject(row.project)
  set({ project, selection: [], past: [], future: [], save: 'saved', stolen: false, pane: project.tracks.some(t => t.clips.length) ? 'stage' : 'library' })
  return 'ok'
}
let closing: Promise<void> | undefined
export const closeProject = (): Promise<void> => (closing ??= shut().finally(() => { closing = undefined }))
async function shut() {
  await flush()
  opened++; release?.(); release = undefined
  usePlayback.setState({ playing: false, t: 0 })
  set({ project: null, selection: [], past: [], future: [], stolen: false })
}
export async function createProject(init: Partial<Project>): Promise<Project> {
  const p = newProject(init)
  await db.saveProject({ id: p.id, project: p })
  return p
}
export async function addProject(raw: unknown): Promise<Project> {
  const p = readProject(raw)
  if (await db.project(p.id)) p.id = uid('p')
  p.updated = Date.now()
  await db.saveProject({ id: p.id, project: p })
  return p
}
