// Scenes with many fields are filled in with a form. These functions keep the form and the words on the canvas equal.
import { LOGO_SLOT } from './brand'
import { newProject } from './ops'
import { TEMPLATES, applyTemplate, updateScene, type TemplateLibrary } from './templates'
import type { Clip, Project } from './types'

const all = (p: Project) => p.tracks.flatMap(t => t.clips)
const clipsOf = (p: Project, group: string) => all(p).filter(c => c.group === group && c.tpl)
/** Words that were typed on the canvas and not in the form, as the fields they belong to. */
function typed(p: Project, lib: TemplateLibrary, clips: Clip[]): Record<string, string> {
  const tpl = clips[0]?.tpl, params = TEMPLATES.find(t => t.id === tpl?.id)?.params.filter(q => q.type === 'text'), out: Record<string, string> = {}
  if (!tpl || !params) return out
  const s = newProject({ kind: p.kind, width: p.width, height: p.height }); applyTemplate(s, lib, tpl.id, 0, tpl.v)
  const was = new Map(all(s).map(c => [c.tpl!.i, c.text?.text]))
  for (const c of clips) {
    const i = c.tpl!.i, old = was.get(i)
    if (i === LOGO_SLOT || !c.text || !old?.trim() || old === c.text.text) continue
    const keys = params.filter(q => tpl.v[q.key] === old)
    if (keys.length === 1) out[keys[0].key] ??= c.text.text
  }
  return out
}
/** What each field of a scene says now. */
export function sceneValues(p: Project, lib: TemplateLibrary, group: string): Record<string, string> { const clips = clipsOf(p, group); return { ...clips[0]?.tpl?.v, ...typed(p, lib, clips) } }
/** Changes fields of a scene, and whatever follows from them, such as who goes on in a bracket. */
export function fillScene(p: Project, lib: TemplateLibrary, group: string, change: Record<string, string>): string[] {
  const own = typed(p, lib, clipsOf(p, group))
  if (Object.keys(own).length) updateScene(p, lib, group, own)
  return updateScene(p, lib, group, change)
}
/** A list pasted into one field fills the fields after it, one line each. */
export function spreadLines(text: string, key: string, keys: string[]): Record<string, string> {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean), from = keys.indexOf(key)
  return from < 0 || lines.length < 2 ? {} : Object.fromEntries(lines.flatMap((l, i) => (keys[from + i] ? [[keys[from + i], l]] : [])))
}
