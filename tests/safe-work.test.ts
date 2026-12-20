import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BOARD } from '../src/model/board'
import { highlightCut } from '../src/model/marks'
import { FORMAT, clipEnd, insertClip, newClip, newProject, patchClip, readProject, splitClip } from '../src/model/ops'
import { createBoard, findBoard, updateBoard } from '../src/model/tactics'
import { freezeFrame, slowMotion } from '../src/model/time'
import type { Clip, Project } from '../src/model/types'
import { oldShells, shellCache } from '../src/sw/rules'

const all = (p: Project) => p.tracks.flatMap(t => t.clips), end = (p: Project) => Math.max(...all(p).map(clipEnd))
const caption = (p: Project, start: number, duration: number, at: number[]) => insertClip(p, patchClip(newClip('text', p), { start, duration, text: at.map((_, i) => `w${i}`).join(' '), said: { look: 'box', color: '#ffffff', list: at.map((t, i) => ({ t, d: 0.4, w: `w${i}` })) } }))
const times = (c: Clip) => c.said!.list.map(w => +(c.start + w.t).toFixed(3))

describe('cutting keeps everything', () => {
  const board = () => { const p = newProject(), id = createBoard(p), b = findBoard(p, id)!.board; b.tokens.push({ ...b.tokens[0], id: 'k1', hero: 'mars', side: 'chaos', x: 0.3, y: 0.3 } as never); b.steps[0].text = 'Go'; updateBoard(p, id, { board: b }); return { p, id } }
  it('a board that was split and then changed keeps its second half', () => {
    const { p, id } = board(), was = end(p); for (const c of all(p)) splitClip(p, c.id, 1.5)
    const count = all(p).length, b = findBoard(p, id)!.board; b.steps[0].text = 'Wait'; updateBoard(p, id, { board: b })
    expect(all(p).length).toBe(count); expect(end(p)).toBeCloseTo(was, 5); expect(all(p).filter(c => c.start >= 1.5 - 1e-6).every(c => c.tpl?.id !== BOARD)).toBe(true)
  })
  it('and so does one that went through a highlight cut', () => {
    const { p, id } = board(); highlightCut(p, [[0, 1], [1.5, 2.5]], p.tracks.map(t => t.id))
    const count = all(p).length, b = findBoard(p, id)!.board; b.steps[0].text = 'Wait'; updateBoard(p, id, { board: b }); expect(all(p).length).toBe(count)
  })
  it('a highlight cut keeps the words of a caption on the voice', () => {
    const p = newProject(); caption(p, 0, 4, [0, 1, 2, 3]); highlightCut(p, [[2, 4]], p.tracks.map(t => t.id)); expect(times(all(p)[0])).toEqual([-2, -1, 0, 1])
  })
  it('a countdown goes on through a cut', () => {
    const p = newProject(), c = insertClip(p, patchClip(newClip('text', p), { start: 0, duration: 60, text: '{countdown}' })); splitClip(p, c.id, 20); splitClip(p, c.id, 10)
    expect(all(p).map(x => [x.start, x.duration + (x.text!.after ?? 0)])).toEqual([[0, 60], [10, 50], [20, 40]]); expect(readProject(JSON.parse(JSON.stringify(p))).tracks[0].clips[0].text!.after).toBe(50)
  })
})

describe('captions stay on the voice when time changes', () => {
  const film = () => { const p = newProject(), v = insertClip(p, patchClip(newClip('video', p), { asset: 'user:a', start: 0, duration: 10 })); return { p, v } }
  it('when the picture stops', () => {
    const { p, v } = film(); caption(p, 2, 4, [0, 1, 3]); freezeFrame(p, v.id, 3.5, { seconds: 2 }); const c = all(p).find(x => x.said)!
    expect([c.start, c.duration]).toEqual([2, 6]); expect(times(c)).toEqual([2, 3, 7])
  })
  it('in slow motion', () => {
    const { p, v } = film(); caption(p, 1, 8, [0, 7]); const was = end(p); slowMotion(p, v.id, 5, { speed: 0.5, seconds: 2 }); const c = all(p).find(x => x.said)!, longer = end(p) - was
    expect(longer).toBeGreaterThan(0.5); expect(times(c)[0]).toBe(1); expect(times(c)[1]).toBeCloseTo(8 + longer, 2)
  })
  it('but a caption of a narration that keeps playing is left alone', () => {
    const { p, v } = film(); insertClip(p, patchClip(newClip('audio', p), { asset: 'user:n', start: 0, duration: 9, voice: true })); caption(p, 2, 4, [0, 3]); caption(p, 6, 2, [0, 1])
    freezeFrame(p, v.id, 3.5, { seconds: 2 }); expect(all(p).filter(x => x.said).map(times)).toEqual([[2, 5], [6, 7]])
  })
})

describe('versions', () => {
  it('a project from a newer editor is refused, not cut down', () => { const p = newProject(); expect(readProject({ ...p, format: undefined }).format).toBe(FORMAT); expect(() => readProject({ ...p, format: FORMAT + 1 })).toThrow('newer version') })
  it('keeps the version that was in use, not one that nobody opened', () => {
    const [a, b, c] = ['v1', 'v2', 'v3'].map(shellCache); expect(oldShells([a, b, c], 'v3', [a])).toEqual([b]); expect(oldShells([a, b, c], 'v3', [])).toEqual([a])
  })
})

const { rows, pause } = vi.hoisted(() => ({ rows: new Map<string, { id: string; project: Project }>(), pause: { ms: 0 } }))
vi.mock('../src/store/db', () => ({ db: { saveProject: async (r: { id: string; project: Project }) => { await new Promise(ok => setTimeout(ok, pause.ms)); rows.set(r.id, r) }, project: async (id: string) => rows.get(id) } }))
describe('saving', () => {
  beforeEach(() => { rows.clear(); pause.ms = 0 })
  it('waits for the save that is on its way, and for what came after it', async () => {
    const s = await import('../src/store/editor'), p = await s.createProject({ name: 'One' }); await s.openProject(p.id); pause.ms = 60
    s.edit(d => { d.name = 'Two' }); void s.flush(); s.edit(d => { d.name = 'Three' }); await s.flush()
    expect(rows.get(p.id)!.project.name).toBe('Three'); expect(s.useEditor.getState().save).toBe('saved')
  })
  it('saves the work before the picture of it, and opening again waits for the save', async () => {
    const s = await import('../src/store/editor'), p = await s.createProject({ name: 'One' }); await s.openProject(p.id)
    let draw = () => {}; s.setCoverMaker(() => new Promise(ok => { draw = () => ok(undefined) })); s.edit(d => { d.name = 'Two' }); void s.closeProject()
    await new Promise(ok => setTimeout(ok, 30)); expect(rows.get(p.id)!.project.name).toBe('Two')
    const again = s.openProject(p.id); draw(); expect(await again).toBe('ok'); expect(s.useEditor.getState().project!.name).toBe('Two'); s.setCoverMaker(undefined)
  })
})
