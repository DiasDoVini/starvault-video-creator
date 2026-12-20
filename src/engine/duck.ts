import { duckCurve, type Point } from '../model/voice'
import type { Project } from '../model/types'
import { getAsset, useLibrary } from '../store/library'

let last: { p: Project; user: unknown; curve: Point[] } | null = null
/** The volume curve of a project. It is asked for on every frame, so the last one is kept. */
export function duckOf(p: Project): Point[] {
  const { user } = useLibrary.getState()
  if (last?.p !== p || last.user !== user) last = { p, user, curve: duckCurve(p, getAsset) }
  return last.curve
}
