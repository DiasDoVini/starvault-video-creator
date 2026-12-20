import { describe, expect, it } from 'vitest'
import { micProblem, wav } from '../src/engine/record'
import { addMark, highlightCut, highlightRanges, mainTrack, moveMark, nearMark, otherTracks, removeMark } from '../src/model/marks'
import { addTrack, clipEnd, insertClip, newClip, newProject, readProject, setKey } from '../src/model/ops'
import type { Project } from '../src/model/types'
import { duckCurve, levelAt, placeVoice, voiceSpans } from '../src/model/voice'

/** Ten seconds with two sentences, 8 loudness samples a second: 2 to 4 s and 6 to 7 s. */
const peaks = Array.from({ length: 80 }, (_, i) => (i >= 16 && i < 32) || (i >= 48 && i < 56) ? 0.6 : 0.01), sound = () => ({ peaks, duration: 10 })
const talk = (over = {}) => { const p = newProject(); placeVoice(p, newClip('audio', p, { asset: 'user:v', start: 5, duration: 10, ...over }), 'VO'); return p }

describe('narration', () => {
  it('finds where there is voice', () => {
    expect(voiceSpans(talk(), sound)).toEqual([[7, 9], [11, 12]])
    expect(voiceSpans(talk({ in: 2, duration: 4, speed: 2 }), sound).map(s => s.map(v => +v.toFixed(3)))).toEqual([[5, 6], [7, 7.5]])
    expect(voiceSpans(talk({ duration: 3 }), sound)).toEqual([[7, 8]])
    expect(voiceSpans(talk({ volume: 0 }), sound)).toEqual([])
    expect(voiceSpans(talk(), () => ({ duration: 10 }))).toEqual([[5, 15]])
    const p = talk(); p.tracks.find(t => t.name === 'VO')!.muted = true; expect(voiceSpans(p, sound)).toEqual([])
  })
  it('lowers the other sounds around the voice, and not more than asked', () => {
    const p = talk(), c = duckCurve(p, sound), v = (t: number) => +levelAt(c, t).toFixed(3)
    expect([v(0), v(6.8), v(7), v(8), v(9), v(10), v(11.5), v(14)]).toEqual([1, 1, 0.3, 0.3, 0.3, 1, 0.3, 1])
    expect(v(9.2)).toBeGreaterThan(0.3); expect(v(9.2)).toBeLessThan(1)
    for (let i = 1; i < c.length; i++) expect(c[i].t).toBeGreaterThanOrEqual(c[i - 1].t)
    p.duck = 0; expect(duckCurve(p, sound)).toEqual([]); p.duck = 1; expect(levelAt(duckCurve(p, sound), 8)).toBe(0)
    expect(duckCurve(newProject(), sound)).toEqual([]); expect(levelAt([], 3)).toBe(1)
  })
  it('puts every take at its own time, on narration layers only', () => {
    const p = newProject(), make = (start: number, duration = 4) => newClip('audio', p, { asset: 'user:v', start, duration }), music = insertClip(p, newClip('audio', p, { asset: 'user:m', start: 0, duration: 60 })), a1 = p.tracks.find(t => t.clips.some(c => c.id === music.id))!
    const where = (id: string) => { const t = p.tracks.find(t => t.clips.some(c => c.id === id))!; return [t.name, t.clips.find(c => c.id === id)!.start] }
    const one = placeVoice(p, make(3), 'VO'), two = placeVoice(p, make(10), 'VO'), over = placeVoice(p, make(5), 'VO')
    expect(a1.clips.length).toBe(1); expect([where(one), where(two), where(over)]).toEqual([['VO', 3], ['VO', 10], ['VO', 5]])
    expect(p.tracks.filter(t => t.name === 'VO').length).toBe(2)
    const again = placeVoice(p, make(3, 6), 'VO', one); expect(where(again)[1]).toBe(3); expect(p.tracks.flatMap(t => t.clips).some(c => c.id === one)).toBe(false)
  })
  it('names the problem with the microphone', () => {
    expect(['NotAllowedError', 'NotFoundError', 'NotReadableError', 'TypeError'].map(name => micProblem({ name }))).toEqual(['denied', 'none', 'busy', 'unsupported'])
  })
  it('writes a plain sound file', async () => {
    const b = wav({ length: 3, sampleRate: 48000, getChannelData: () => new Float32Array([0, 1, -2]) }), v = new DataView(await b.arrayBuffer())
    expect([b.type, b.size, v.getUint32(24, true), v.getUint32(40, true), v.getInt16(46, true), v.getInt16(48, true)]).toEqual(['audio/wav', 50, 48000, 6, 32767, -32767])
  })
})

const game = () => {
  const p = newProject(), video = insertClip(p, newClip('video', p, { asset: 'user:g', start: 0, duration: 60, in: 5, fadeIn: 1, fadeOut: 1 })), fx = insertClip(p, newClip('audio', p, { asset: 'user:s', start: 18, duration: 4 })), main = mainTrack(p)!, side = otherTracks(p)
  return { p, video, fx, main, side }
}
const spans = (p: Project, type: string) => p.tracks.flatMap(t => t.clips).filter(c => c.type === type).map(c => [c.start, c.duration, c.in].map(v => +v.toFixed(3)))
describe('marks and the highlight cut', () => {
  it('adds, moves, finds and removes marks inside the project', () => {
    const { p } = game(), a = addMark(p, 20), b = addMark(p, 10); expect(p.marks!.map(m => m.id)).toEqual([b, a])
    moveMark(p, b, 999); expect(p.marks!.map(m => m.t)).toEqual([20, 60]); expect(nearMark(p, 20.01, 0.02)?.id).toBe(a); expect(nearMark(p, 21, 0.5)).toBeUndefined()
    removeMark(p, a); expect(p.marks!.length).toBe(1)
  })
  it('joins overlaps and stays inside the video', () => {
    const { p } = game(); for (const t of [1, 20, 23, 59.5]) addMark(p, t)
    expect(highlightRanges(p, 4, 2)).toEqual([[0, 3], [16, 25], [55.5, 60]])
    expect(highlightRanges(p, 0, 0)).toEqual([])
  })
  it('keeps the same moments on every layer, so the sound stays in sync', () => {
    const { p, main, side, video } = game(); addMark(p, 10); addMark(p, 20)
    expect(highlightCut(p, highlightRanges(p, 2, 1), [main.id, ...side.map(t => t.id)])).toBe(6)
    expect(spans(p, 'video')).toEqual([[0, 3, 13], [3, 3, 23]]); expect(spans(p, 'audio')).toEqual([[3, 3, 0]])
    expect(p.marks!.map(m => m.t)).toEqual([2, 5]); expect(main.clips[0].id).toBe(video.id); expect(main.clips[1].id).not.toBe(video.id)
    expect(main.clips.map(c => [c.fadeIn, c.fadeOut])).toEqual([[0, 0], [0, 0]])
  })
  it('leaves the layers that were not chosen, up to the new end, and never touches locked ones', () => {
    const { p, main } = game(), music = insertClip(p, newClip('audio', p, { asset: 'user:m', start: 0, duration: 60 }), addTrack(p, 'audio').id), note = addTrack(p, 'visual'); insertClip(p, newClip('text', p, { start: 40, duration: 5 }), note.id); note.locked = true
    addMark(p, 10); addMark(p, 20); highlightCut(p, highlightRanges(p, 2, 1), [main.id])
    expect(p.tracks.flatMap(t => t.clips).filter(c => c.type === 'audio').map(c => [c.id, c.start, c.duration])).toEqual([[music.id, 0, 6]]); expect(note.clips[0].start).toBe(40)
  })
  it('keeps speed, keyframes and neighbours right', () => {
    const p = newProject(), a = insertClip(p, newClip('video', p, { start: 0, duration: 10, speed: 2 }), p.tracks[0].id); insertClip(p, newClip('video', p, { start: 10, duration: 10 }), p.tracks[0].id); setKey(a, 'x', 0, 0, 'linear'); setKey(a, 'x', 10, 1000)
    const t = mainTrack(p)!; addMark(p, 10); highlightCut(p, highlightRanges(p, 2, 2), [t.id])
    expect(t.clips.map(c => [c.start, c.duration, c.in])).toEqual([[0, 2, 16], [2, 2, 0]]); expect(t.clips[0].keys.x![0].v).toBeCloseTo(800); for (let i = 1; i < t.clips.length; i++) expect(t.clips[i].start).toBeGreaterThanOrEqual(clipEnd(t.clips[i - 1]) - 1e-6)
  })
  it('survives saving, and old projects still open', () => {
    const { p, fx } = game(); addMark(p, 3); p.duck = 0.4; fx.voice = true
    const r = readProject(JSON.parse(JSON.stringify(p))); expect([r.marks, r.duck, r.tracks.flatMap(t => t.clips).find(c => c.id === fx.id)!.voice]).toEqual([p.marks, 0.4, true])
    const { marks: _m, duck: _d, ...old } = JSON.parse(JSON.stringify(game().p)); expect(readProject(old)).toMatchObject({ name: old.name }); expect(readProject(old).marks).toBeUndefined(); expect(readProject(old).duck).toBeUndefined()
    const bad = readProject({ ...old, marks: [{ t: 'x' }, null, { t: 5, id: '<b>' }, { t: -3 }], duck: 9 }); expect(bad.marks!.map(m => m.t)).toEqual([0, 5]); expect(bad.marks![1].id).not.toBe('<b>'); expect(bad.duck).toBe(1)
  })
})
