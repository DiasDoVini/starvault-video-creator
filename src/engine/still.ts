// The light part of exporting: saving a file and drawing one picture. The video library comes only when a picture needs it.
import type { Project } from '../model/types'
import type { StillOptions } from './export'

export function download(blob: Blob, name: string) {
  const a = document.createElement('a'), url = URL.createObjectURL(blob)
  a.href = url; a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}
export const fileName = (p: Project, ext: string) => `${p.name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').trim() || 'starvault'}.${ext}`
export const renderStill = async (p: Project, t: number, o: StillOptions = {}): Promise<Blob> => (await import('./export')).renderStill(p, t, o)
