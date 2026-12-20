import { brandChoices, type Brand } from './brand'
import { TEMPLATES, updateScene, type TemplateLibrary } from './templates'
import type { Project } from './types'

/** Gives the scenes of a project the current brand. Words, colours and places changed by hand stay. Returns the scenes that changed, by group. */
export function applyBrand(p: Project, lib: TemplateLibrary, b: Brand, ratio?: number): string[] {
  const scenes = new Map(p.tracks.flatMap(t => t.clips).flatMap(c => (c.group && c.tpl ? [[c.group, c.tpl] as const] : [])))
  return [...scenes].flatMap(([group, { id, v }]) => {
    const tpl = TEMPLATES.find(t => t.id === id), want = brandChoices(b, id, ratio), change: Record<string, string> = {}
    if (!tpl) return []
    for (const [k, w] of Object.entries(want)) {
      const q = tpl.params.find(x => x.key === k)
      if (!q) { if (!k.startsWith('brand.')) change[k] = w; continue }
      // only a sample word, or a word an older brand put here, gives way
      const now = v[k] ?? '', ours = !now || now === q.def || now === q.defPt || now === v[`brand.${k}`]
      if (!ours) continue
      change[k] = w || (v.lang === 'pt' && q.defPt) || q.def; change[`brand.${k}`] = w
    }
    if (Object.entries(change).every(([k, w]) => (v[k] ?? '') === w)) return []
    updateScene(p, lib, group, change)
    return [group]
  })
}
