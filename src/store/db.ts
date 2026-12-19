// Everything the person makes lives here, in this browser's IndexedDB. Nothing is sent anywhere.
import type { Asset, Project } from '../model/types'

/** Imported media. The asset's src is empty: the file itself is in `blob`. */
export interface MediaRow { id: string; asset: Asset; blob: Blob; thumb?: Blob; strip?: Blob; added: number }
export interface ProjectRow { id: string; project: Project; cover?: Blob }

let opening: Promise<IDBDatabase> | undefined
const open = () => (opening ??= new Promise((ok, fail) => {
  const r = indexedDB.open('starvault-video-creator', 1)
  r.onupgradeneeded = () => { r.result.createObjectStore('projects', { keyPath: 'id' }); r.result.createObjectStore('media', { keyPath: 'id' }) }
  r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); ok(r.result) }
  r.onerror = () => { opening = undefined; fail(r.error) }
}))
async function run<T>(store: 'projects' | 'media', mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()
  return new Promise((ok, fail) => {
    const tx = db.transaction(store, mode), req = fn(tx.objectStore(store))
    tx.oncomplete = () => ok(req.result)
    tx.onerror = tx.onabort = () => fail(tx.error ?? req.error)
  })
}
export const db = {
  projects: () => run<ProjectRow[]>('projects', 'readonly', s => s.getAll()),
  project: (id: string) => run<ProjectRow | undefined>('projects', 'readonly', s => s.get(id)),
  saveProject: (row: ProjectRow) => run('projects', 'readwrite', s => s.put(row)),
  deleteProject: (id: string) => run('projects', 'readwrite', s => s.delete(id)),
  media: () => run<MediaRow[]>('media', 'readonly', s => s.getAll()),
  saveMedia: (row: MediaRow) => run('media', 'readwrite', s => s.put(row)),
  deleteMedia: (id: string) => run('media', 'readwrite', s => s.delete(id)),
}
