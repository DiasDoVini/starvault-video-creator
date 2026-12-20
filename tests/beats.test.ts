// The beat finder against sound with a known beat, and the cuts that follow it.
import { describe, expect, it } from 'vitest'
import { Listener, SURE, fitBeat, gridTimes, type Heard } from '../src/engine/beats'
import { beatRanges, clipBeats, cutOnBeat, cutTarget, gridOf, nearBeat, projectBeats, setTempo, tapped, tempoOf, type BeatAt, type Grid, type Sound } from '../src/model/beats'
import { highlightCut, highlightRanges } from '../src/model/marks'
import { clipEnd, insertClip, newClip, newProject, readProject } from '../src/model/ops'
import type { Clip, Project } from '../src/model/types'
import { toFormat } from '../src/model/variants'

/* ---------- sound made here ---------- */
const random = (s: number) => () => (s = (s * 16807) % 2147483647) / 2147483647
type Kind = 'click' | 'house' | 'rock' | 'trap'
function song(kind: Kind, bpm: number, { first = 0.37, dur = 40, sr = 48000, drift = 0 } = {}) {
  const x = new Float32Array(sr * dur), beats: number[] = [], rnd = random(7)
  const hit = (t: number, f: number, dec: number, amp: number) => { const a = Math.round(t * sr); for (let j = 0; j < dec * 5 * sr && a + j < x.length; j++) x[a + j] += amp * Math.exp(-j / sr / dec) * (f ? Math.sin(2 * Math.PI * f * (j / sr) * (1 + 0.5 * Math.exp(-j / sr / 0.02))) : rnd() * 2 - 1) }
  for (let t = first, i = 0; t < dur; i++) {
    const p = 60 / (bpm * (1 + drift * Math.sin((2 * Math.PI * t) / 40))), n = i % 4; beats.push(t)
    if (kind === 'click') hit(t, 1500, 0.01, 0.6)
    if (kind === 'house') { hit(t, 55, 0.12, 0.7); hit(t + p / 2, 0, 0.03, 0.2); if (i % 2) hit(t, 0, 0.08, 0.3) }
    if (kind === 'rock') { if (n === 0 || n === 2) hit(t, 60, 0.12, 0.7); else hit(t, 0, 0.09, 0.45); if (n === 2) hit(t + p / 2, 60, 0.12, 0.5); hit(t, 0, 0.02, 0.15); hit(t + p / 2, 0, 0.02, 0.15) }
    if (kind === 'trap') { if (!n) hit(t, 45, 0.3, 0.8); if (n === 2) hit(t, 0, 0.09, 0.5); if (i % 8 === 5) hit(t + p / 2, 45, 0.3, 0.7); for (let k = 0; k < 4; k++) hit(t + (k * p) / 4, 0, 0.015, 0.12) }
    t += p
  }
  for (let j = 0; j < x.length; j++) x[j] += (rnd() * 2 - 1) * 0.02 + 0.04 * Math.sin((2 * Math.PI * 220 * j) / sr)
  return { x, beats }
}
const hear = (x: Float32Array, sr = 48000, block = 4800) => { const l = new Listener(sr); for (let i = 0; i < x.length; i += block) l.push([x.subarray(i, i + block)]); return l.end() }
const worst = (found: number[], real: number[]) => Math.max(...real.filter(t => t > 1).map(t => Math.min(...found.map(u => Math.abs(u - t)))))

describe('finding the beat', () => {
  it.each([72.5, 87, 100, 120, 128, 140.3, 150, 174])('clicks at %d BPM, to the millisecond', bpm => {
    const { x, beats } = song('click', bpm), h = hear(x)
    expect(h.beat.bpm).toBeCloseTo(bpm, 1); expect(h.beat.steady).toBe(true); expect(h.beat.sure).toBeGreaterThan(0.8); expect(worst(h.beat.times, beats)).toBeLessThan(0.01)
  })
  it.each(['house', 'rock', 'trap'] as Kind[])('%s: the right tempo, or its half or double, and the hits are on it', kind => {
    for (const bpm of [60, 87, 100, 128, 150, 174]) {
      const { x, beats } = song(kind, bpm), h = hear(x), k = h.beat.bpm / bpm
      expect([0.5, 1, 2].some(v => Math.abs(k / v - 1) < 0.002), `${bpm} came out as ${h.beat.bpm}`).toBe(true); expect(h.beat.sure).toBeGreaterThan(SURE)
      if (k > 0.9) expect(worst(h.beat.times, beats)).toBeLessThan(0.012)
    }
  })
  it('stays on the beat to the end of a ten minute track', () => { const { x, beats } = song('house', 127.3, { dur: 600, sr: 24000 }), h = hear(x, 24000, 7000); expect(h.beat.times.length).toBeGreaterThan(1200); expect(worst(h.beat.times, beats)).toBeLessThan(0.02) })
  it('follows music that speeds up and slows down', () => { const { x, beats } = song('rock', 118, { dur: 90, drift: 0.04 }), h = hear(x); expect(h.beat.steady).toBe(false); expect(worst(h.beat.times, beats)).toBeLessThan(0.03) })
  it('puts the strong beat on the kick, not on the snare', () => { const { x } = song('rock', 120), h = hear(x); const b = h.beat.times[h.beat.bar] - 0.37; expect(b - Math.round(b)).toBeCloseTo(0, 1) })
  it('is not sure about noise, and finds nothing in silence or in a short effect', () => {
    const rnd = random(3), noise = Float32Array.from({ length: 48000 * 40 }, () => (rnd() * 2 - 1) * 0.3)
    expect(hear(noise).beat.sure).toBeLessThan(SURE); expect(hear(new Float32Array(48000 * 10)).beat.times).toEqual([]); expect(hear(song('click', 120, { dur: 2 }).x).beat.times).toEqual([])
  })
  it('gives the same answer in any block size and rate, and leaves room for a hole', () => {
    const { x } = song('house', 128, { dur: 20 }), a = hear(x), b = hear(x, 48000, 1024), l = new Listener(48000)
    expect(b.beat).toEqual(a.beat); expect(a.wave.length).toBe(20 * 200); expect(a.duration).toBe(20)
    l.push([x.subarray(0, 48000)], 0); l.push([x.subarray(0, 48000)], 3); const h = l.end(); expect(h.duration).toBe(4); expect(Math.max(...h.wave.subarray(210, 590))).toBe(0)
  })
  it('draws the loudest point of both channels', () => { const l = new Listener(1000), a = new Float32Array(1000), b = new Float32Array(1000); a[500] = 0.5; b[700] = -1; l.push([a, b]); const { wave } = l.end(); expect([...wave].flatMap((v, i) => (v ? [[i, v]] : []))).toEqual([[100, 128], [140, 255]]) })
  it('puts a typed tempo on the music, and leaves it alone when it does not fit', () => {
    const h = hear(song('house', 128).x), r = fitBeat(h.hits, h.low, 127.8, 0.9)
    expect(r.bpm).toBeCloseTo(128, 1); const b = (r.at - 0.37) / (60 / 128); expect(Math.abs(b - Math.round(b))).toBeLessThan(0.03)
    const s = hear(new Float32Array(48000 * 10)); expect(fitBeat(s.hits, s.low, 90, 1.25)).toEqual({ bpm: 90, at: 1.25 })
  })
})

const beat = (bpm: number, first = 0, duration = 60, sure = 1): Heard => ({ v: 1, duration, wave: new Uint8Array(0), hits: new Uint8Array(0), low: new Uint8Array(0), beat: { bpm, sure, steady: true, times: gridTimes(bpm, first, duration), bar: 0 } })
const grid = (bpm: number, first = 0, duration = 60): Grid => gridOf(beat(bpm, first, duration))!
describe('a tempo set by hand', () => {
  it('shows only a clear beat, until the person says otherwise', () => { const h = beat(120, 0, 60, 0.1); expect(gridOf(h)).toBeUndefined(); expect(gridOf(h, undefined, true)!.bpm).toBe(120); expect(gridOf(h, { bpm: 120, at: 0.5 })!.mine).toBe(true); expect(gridOf(beat(120), { bpm: 0, at: 0 })).toBeUndefined() })
  it('halves, doubles and shifts', () => {
    const h = beat(120, 0.25), g = gridOf(h)!, t = tempoOf(g); expect(t).toEqual({ bpm: 120, at: 0.25 })
    expect(gridOf(h, { ...t, bpm: 60 })!.times.slice(0, 3)).toEqual([0.25, 1.25, 2.25]); expect(gridOf(h, { ...t, bpm: 240 })!.times[1]).toBeCloseTo(0.25); expect(gridOf(h, { ...t, at: 10.35 })!.times[0]).toBeCloseTo(0.35)
    const s = gridOf(h, { bpm: 120, at: 10.25 })!; expect((s.times.findIndex(t => Math.abs(t - 10.25) < 1e-6) - s.bar) % 4).toBe(0)
  })
  it('keeps following music that changes speed', () => {
    const h = beat(120); h.beat.steady = false; h.beat.times = [0, 0.5, 1.1, 1.8, 2.4, 2.9]; const t = tempoOf(gridOf(h)!); expect(t.follow).toBe(true)
    expect(gridOf(h, { ...t, bpm: 60 })!.times).toEqual([0, 1.1, 2.4]); expect(gridOf(h, { ...t, bpm: 240 })!.times.slice(0, 5)).toEqual([0, 0.25, 0.5, 0.8, 1.1].map(v => expect.closeTo(v, 6)))
    expect(gridOf(h, { ...t, at: 0.51 })!.times[2]).toBeCloseTo(1.11); expect(gridOf(h, { ...t, at: 0.51 })!.bar).toBe(1)
  })
  it('reads taps, uneven ones and a missed one too', () => {
    expect(tapped([1, 1.5, 2])).toBeUndefined(); const r = tapped([1.01, 1.49, 2.02, 2.5, 3.49, 4.01, 4.5])!; expect(r.bpm).toBeCloseTo(120, 0); expect(r.at).toBeCloseTo(1, 1)
  })
  it('is saved, cleaned and removed', () => {
    const p = newProject(); setTempo(p, 'user:a', { bpm: 128, at: 0.4 }); expect(readProject(JSON.parse(JSON.stringify(p))).tempo).toEqual({ 'user:a': { bpm: 128, at: 0.4 } })
    expect(readProject({ ...p, tempo: { 'user:a': { bpm: 9999, at: -3, x: 1 }, 'kit:b': { bpm: 0, at: 0 }, '../x': { bpm: 1 }, 'user:c': { bpm: 'a' }, 'user:d': { bpm: 90, at: 1, follow: true } } }).tempo).toEqual({ 'user:a': { bpm: 400, at: 0 }, 'kit:b': { bpm: 0, at: 0 }, 'user:d': { bpm: 90, at: 1, follow: true } })
    setTempo(p, 'user:a', undefined); expect('tempo' in p).toBe(false); expect(readProject({ tracks: [] }).tempo).toBeUndefined(); expect(readProject({ tracks: [], tempo: 'x' }).tempo).toBeUndefined()
  })
})

const put = (p: Project, type: Clip['type'], start: number, duration: number, more: Partial<Clip> = {}) => insertClip(p, Object.assign(newClip(type, p), { start, duration, asset: type === 'audio' ? 'user:song' : 'user:film' }, more), type === 'audio' ? p.tracks.find(t => t.kind === 'audio')?.id : p.tracks.find(t => t.kind === 'visual')!.id)
const song120: Sound = c => (c.type === 'audio' ? { grid: grid(120, 0.25), duration: 60 } : { duration: 10 })
const near = (l: number[]) => l.map(v => expect.closeTo(v, 3))
describe('beats on the timeline', () => {
  it('follow the trim, the speed and the place of the clip', () => {
    const c = Object.assign(newClip('audio', newProject()), { start: 10, duration: 1, in: 5, speed: 2 }); expect(clipBeats(c, grid(120, 0.25), 60).map(b => b.t)).toEqual(near([10.125, 10.375, 10.625, 10.875]))
    c.speed = 1; c.in = 0; expect(clipBeats(c, grid(120, 0.25), 60)).toEqual([{ t: 10.25, strong: true }, { t: 10.75, strong: false }])
  })
  it('go on when the sound repeats, and stop when it ends', () => {
    const c = Object.assign(newClip('audio', newProject()), { start: 0, duration: 5, in: 1, loop: true }), g = grid(60, 0.5, 2.2); expect(clipBeats(c, g, 2.2).map(b => b.t)).toEqual(near([0.5, 1.7, 2.7, 3.9, 4.9])); expect(clipBeats({ ...c, loop: false }, g, 2.2).map(b => b.t)).toEqual(near([0.5]))
    expect(clipBeats(c, g, 2.2, 2, 4).map(b => b.t)).toEqual(near([2.7, 3.9]))
  })
  it('come from one sound at a time: music first, never from narration, muted or silent sound', () => {
    const p = newProject(), s: Sound = c => ({ grid: grid(c.type === 'audio' ? 120 : 100), duration: 60 }); put(p, 'video', 0, 10); const a = put(p, 'audio', 4, 2)
    const b = projectBeats(p, s); expect(b.filter(b => b.t >= 4 && b.t < 6).map(b => b.t)).toEqual(near([4, 4.5, 5, 5.5])); expect(b.filter(b => b.t < 4).map(b => b.t)).toEqual(near([0, 0.6, 1.2, 1.8, 2.4, 3, 3.6]))
    a.voice = true; expect(projectBeats(p, s).some(b => Math.abs(b.t - 4.5) < 0.01)).toBe(false); a.voice = false; a.volume = 0; expect(projectBeats(p, s)).toHaveLength(17); expect(projectBeats(p, s, p.tracks.flatMap(t => t.clips.map(c => c.id)))).toEqual([]); p.tracks.forEach(t => { t.muted = true }); expect(projectBeats(p, s)).toEqual([])
  })
  it('finds the closest one', () => { const l = [1, 2, 4].map(t => ({ t })); expect(nearBeat(l, 2.9)).toEqual({ beat: { t: 2 }, gap: 1 }); expect(nearBeat(l, 99)!.beat.t).toBe(4); expect(nearBeat(l, 0)!.beat.t).toBe(1); expect(nearBeat([], 1)).toBeUndefined() })
})

describe('cut on the beat', () => {
  const beats = (bpm: number, n = 200, first = 0): BeatAt[] => Array.from({ length: n }, (_, i) => ({ t: first + (i * 60) / bpm, strong: i % 4 === 0, track: 'a' }))
  const film = (durations: number[], ins: number[] = []) => { const p = newProject(); let t = 0; durations.forEach((d, i) => { put(p, 'video', t, d, { in: ins[i] ?? 0 }); t += d }); return p }
  const clips = (p: Project) => p.tracks.find(t => t.kind === 'visual')!.clips, ids = (p: Project) => clips(p).map(c => c.id), on = (t: number, every: number) => Math.abs(t / every - Math.round(t / every)) < 0.04
  it('gives every clip the same beats', () => { const p = film([5, 3, 7, 4]); expect(cutOnBeat(p, ids(p), beats(120), { every: 4, even: true }, () => 10)).toEqual({ clips: 4, onBeat: 4, short: 0 }); expect(clips(p).map(c => [c.start, c.duration])).toEqual([[0, 2], [2, 2], [4, 2], [6, 2]]) })
  it.each([1, 2, 4, 8])('keeps lengths close, with a change every %d beats', every => { const p = film([5.2, 3.1, 7.3, 4.4]); cutOnBeat(p, ids(p), beats(120), { every }, () => 30); for (const c of clips(p)) expect(on(clipEnd(c), every * 0.5)).toBe(true); expect(clips(p).map(c => c.duration).every((d, i) => Math.abs(d - [5.2, 3.1, 7.3, 4.4][i]) <= every * 0.5)).toBe(true) })
  it('never asks for more footage than there is, at any speed', () => {
    for (const speed of [0.5, 1, 2]) for (const even of [true, false]) for (const every of [1, 2, 4, 8]) { const p = film([4, 1.3, 0.3, 6, 2], [0, 8.7, 9.8, 2, 5]); clips(p).forEach(c => { c.speed = speed }); clips(p).forEach(c => { c.duration = Math.min(c.duration, (10 - c.in) / speed) })
      cutOnBeat(p, ids(p), beats(97.3, 300, 0.21), { every, even }, () => 10); for (const [i, c] of clips(p).entries()) { expect(c.in + c.duration * c.speed).toBeLessThanOrEqual(10 + 1e-6); if (i) expect(c.start).toBeCloseTo(clipEnd(clips(p)[i - 1]), 6) } }
  })
  it('uses the beats a short clip can reach, says which ones reach none, and gets back on the bar', () => {
    const p = film([1.3, 0.3, 5]), r = cutOnBeat(p, ids(p), beats(120), { every: 4, even: true }, c => (c.duration < 2 ? c.duration : 20)); expect(r).toEqual({ clips: 3, onBeat: 2, short: 1 }); expect(clips(p).map(c => c.duration)).toEqual([expect.closeTo(1, 3), expect.closeTo(0.3, 3), expect.closeTo(2.7, 3)])
  })
  it('stretches pictures and repeated clips, keeps the in point, and lands on whole frames', () => { const p = newProject(); put(p, 'image', 0, 1); put(p, 'video', 1, 1, { in: 3, loop: true }); cutOnBeat(p, ids(p), beats(93, 99, 0.1), { every: 4, even: true }, () => 4); for (const c of clips(p)) expect(Math.abs(clipEnd(c) * 30 - Math.round(clipEnd(c) * 30))).toBeLessThan(1e-6); expect(clips(p)[1].in).toBe(3); expect(clips(p)[1].duration).toBeGreaterThan(2) })
  it('keeps the pace after the music ends', () => { const p = film([4, 4, 4, 4]); cutOnBeat(p, ids(p), beats(120, 9), { every: 4, even: true }, () => 10); expect(clips(p).map(c => c.duration)).toEqual([2, 2, 2, 2]); const q = film([4, 4.3]); cutOnBeat(q, ids(q), beats(120, 9), { every: 4 }, () => 10); expect(clips(q)[1].duration).toBeCloseTo(4.3) })
  it('moves what is joined behind, and leaves the clips before and locked layers alone', () => {
    const p = film([3, 5, 5, 6]), l = ids(p); cutOnBeat(p, l.slice(1, 3), beats(120), { every: 4, even: true }, () => 10); expect(clips(p).map(c => [c.start, c.duration])).toEqual([[0, 3], [3, 1], [4, 2], [6, 6]].map(([a, b]) => [expect.closeTo(a), expect.closeTo(b)]))
    const before = JSON.stringify(p); p.tracks[0].locked = true; expect(cutOnBeat(p, l, beats(120), { every: 1 }, () => 10).clips).toBe(0); p.tracks[0].locked = false; expect(cutOnBeat(p, l, [], { every: 1 }, () => 10).clips).toBe(0); expect(JSON.stringify(p)).toBe(before)
  })
  it('works on the picked clips of a layer, or on the whole main layer', () => { const p = film([3, 5, 5]), l = ids(p); put(p, 'audio', 0, 10); expect(cutTarget(p, [])).toMatchObject({ picked: false, ids: l }); expect(cutTarget(p, l.slice(1))).toMatchObject({ picked: true, ids: l.slice(1) }); expect(cutTarget(p, [l[0]])!.ids).toEqual(l); expect(cutTarget(newProject(), [])).toBeUndefined() })
})

describe('highlight cut on the beat', () => {
  const make = () => { const p = newProject(); put(p, 'video', 0, 40); put(p, 'audio', 0, 40); p.marks = [{ id: 'a', t: 7.1 }, { id: 'b', t: 20.4 }, { id: 'c', t: 33.3 }]; return p }
  const off = (t: number, first: number) => { const b = (t - first) / 0.5; return Math.abs(b - Math.round(b)) * 0.5 }
  it('makes the new cuts meet the beats of music that stays whole', () => { const p = make(), film = p.tracks.find(t => t.kind === 'visual')!, r = beatRanges(p, highlightRanges(p, 3.2, 1.1), song120, [film.id]); highlightCut(p, r, [film.id]); expect(film.clips).toHaveLength(3); for (const c of film.clips) expect(off(clipEnd(c), 0.25)).toBeLessThan(0.02) })
  it('starts and ends on beats when the music is cut too, so the rhythm goes on', () => {
    const p = make(), all = p.tracks.map(t => t.id), r = beatRanges(p, highlightRanges(p, 3.2, 1.1), song120, all); for (const [i, [a, b]] of r.entries()) { expect(off(a, 0.25)).toBeLessThan(0.02); expect(off(b, 0.25)).toBeLessThan(0.02); expect(a <= p.marks![i].t && b >= p.marks![i].t).toBe(true) }
  })
  it('never overlaps or leaves the video, and does nothing without a beat', () => {
    const p = make(); p.marks = [1, 5, 9.2, 13, 39.5].map((t, i) => ({ id: `${i}`, t })); for (const cut of [[p.tracks[0].id], p.tracks.map(t => t.id)]) { const r = beatRanges(p, highlightRanges(p, 2, 1.7), song120, cut); r.forEach(([a, b], i) => { expect(a).toBeGreaterThanOrEqual(i ? r[i - 1][1] : 0); expect(b).toBeGreaterThan(a); expect(b).toBeLessThanOrEqual(40.001) }) }
    const plain = highlightRanges(p, 2, 1); expect(beatRanges(p, plain, () => undefined, [])).toEqual(plain)
  })
})
it('a copy in another size keeps the tempo set by hand', () => {
  const p = newProject(); put(p, 'video', 0, 5); setTempo(p, 'user:song', { bpm: 128, at: 0.4 })
  expect(toFormat(p, { assets: [], heroes: [] }, () => ({ w: 1920, h: 1080 }), 1080, 1920).tempo).toEqual(p.tempo)
})
