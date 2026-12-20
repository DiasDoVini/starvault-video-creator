import { describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FRAMES, logMel } from '../src/captions/mel'
import { align, believable, groupWords, loops, spread, tighten, Vocab } from '../src/captions/words'
import { captionTrack, CAPTIONS, captionBox, fixCaptions, follow, joinCaption, likely, makeTape, placeWords, readCaptions, readSaid, restyle, rewrite, shiftCaptions, sources, spokenIn, splitCaption, timeCaption, timesOf, toLines, toSrt, toTimeline, unfix, wordAt, wrap, type CaptionStyle } from '../src/model/captions'
import { fixNames, misheard, sound, terms } from '../src/model/glossary'
import { addTrack, findClip, insertClip, newClip, newProject, parseSrt, patchClip, readProject, splitClip, trimClip } from '../src/model/ops'
import { toFormat } from '../src/model/variants'
import { listBuild } from '../src/sw/plugin'
import type { Word } from '../src/model/types'

const kit = JSON.parse(readFileSync('public/kit/manifest.json', 'utf8')), names = terms({ heroes: kit.heroes, assets: kit.assets })
const say = (text: string, t = 0, each = 0.3, gap = 0.05): Word[] => text.split(' ').map((w, i) => ({ t: +(t + i * (each + gap)).toFixed(3), d: each, w }))
const style: CaptionStyle = { id: 'clean', lines: 2, look: 'color', color: '#ffc53d', place: 'low' }
const times = (text: string, list: Word[]) => follow(text, list).map(x => +x.t.toFixed(2))

describe('word times', () => {
  const list = say('we push the core together')
  it('keeps the time of words that did not change', () => { expect(times('we push the core together', list)).toEqual([0, 0.35, 0.7, 1.05, 1.4]); expect(times('We push\nthe CORE, together!', list)).toEqual([0, 0.35, 0.7, 1.05, 1.4]) })
  it('gives a corrected word the time of the one it replaced', () => { expect(times('we push the gate together', list)).toEqual([0, 0.35, 0.7, 1.05, 1.4]) })
  it('shares the time when one word becomes two, and the other way round', () => {
    const t = times('we push the big gate together', list); expect(t.slice(0, 4)).toEqual([0, 0.35, 0.7, 1.05]); expect(t[4]).toBeGreaterThan(1.05); expect(t[4]).toBeLessThan(1.35); expect(t[5]).toBe(1.4)
    expect(times('we shove core together', list)).toEqual([0, 0.35, 1.05, 1.4])
  })
  it('stays in order whatever is typed', () => { for (const x of ['', 'x', 'we we we push push', 'together core the push we', 'a b c d e f g h i j k', 'the the the the']) { const t = follow(x, list); expect(t).toHaveLength(x.split(' ').filter(Boolean).length); t.forEach((w, i) => { expect(Number.isFinite(w.t) && w.d >= 0).toBe(true); if (i) expect(w.t).toBeGreaterThanOrEqual(t[i - 1].t - 1e-9) }) } })
  it('knows the current word, and none in a pause', () => { const t = [{ t: 0, d: 0.3 }, { t: 2, d: 0.3 }]; expect([-0.1, 0.1, 0.6, 1.5, 2.1].map(x => wordAt(t, x).now)).toEqual([-1, 0, 0, -1, 1]); expect(wordAt(t, 1.5).told).toBe(1) })
  it('refuses bad data', () => { expect(readSaid(null)).toBeUndefined(); expect(readSaid({ list: [{ t: NaN, w: 'a' }, { t: 1 }, 4] })).toBeUndefined(); expect(readSaid({ look: 'x', color: 'url(x)', list: [{ t: 1, w: 'b' }, { t: 0, d: -4, w: 'a' }] })).toEqual({ look: 'color', color: '#ffc53d', list: [{ t: 0, d: 0, w: 'a' }, { t: 1, d: 0.3, w: 'b' }] }) })
})

describe('what is heard', () => {
  const has = (r?: string) => !!r?.startsWith('user:'), lasts = () => 10
  const project = () => { const p = newProject(), v = p.tracks[0], a = p.tracks[1]; const add = (o: object, t: string, type: 'video' | 'audio' = 'audio') => insertClip(p, patchClip(newClip(type, p), { asset: 'user:a', ...o }), t).id; return { p, v, a, add } }
  it('follows the start, the trim and the speed of a clip', () => {
    const { p, a, add } = project(), id = add({ start: 5, in: 2, duration: 3, speed: 2 }, a.id), tape = makeTape(p, [id], lasts)
    expect(tape.length).toBeCloseTo(6); expect(tape.parts[0].bits[0]).toMatchObject({ from: 2, speed: 2 })
    expect(toTimeline(tape, [{ start: 4, end: 5, text: 'push' }])[0]).toMatchObject({ t: 7, d: 0.5 })
  })
  it('joins what was cut, and leaves the silence between clips out', () => {
    const { p, a, add } = project(), one = add({ start: 0, in: 0, duration: 2 }, a.id), two = add({ start: 2, in: 6, duration: 2 }, a.id), far = add({ start: 20, in: 0, duration: 2 }, a.id), tape = makeTape(p, [one, two, far], lasts)
    expect(tape.length).toBeCloseTo(6.6); expect(tape.parts.map(x => x.start)).toEqual([0, 2, 20])
    expect(toTimeline(tape, [{ start: 1.8, end: 2.1, text: 'a' }, { start: 3.9, end: 4.4, text: 'b' }, { start: 5, end: 5.5, text: 'c' }]).map(w => [w.t, +(w.t + w.d).toFixed(2)])).toEqual([[1.8, 2], [3.9, 4], [20.4, 20.9]])
  })
  it('leaves out what nobody hears', () => {
    const { p, v, a, add } = project(), still = add({ start: 0, duration: 2, freeze: true }, v.id, 'video'), mute = add({ start: 3, duration: 2, volume: 0 }, v.id, 'video'), ok = add({ start: 0, duration: 2, volume: 0.2 }, a.id)
    expect(makeTape(p, [still, mute, ok], lasts).parts).toHaveLength(1); a.muted = true; expect(makeTape(p, [still, mute, ok], lasts).length).toBe(0); expect(sources(p, has)).toEqual([])
  })
  it('hears a clip that repeats, and stops where the file ends', () => {
    const { p, a, add } = project(), loop = add({ start: 0, in: 8, duration: 5, loop: true }, a.id), tape = makeTape(p, [loop], lasts); expect(tape.parts.map(x => [x.start, x.bits[0].from])).toEqual([[0, 8], [2, 0]])
    const long = add({ start: 50, in: 9, duration: 5 }, a.id); expect(makeTape(p, [long], lasts).length).toBeCloseTo(1)
  })
  it('plays two voices together at the pace of the timeline', () => { const { p, v, a, add } = project(), x = add({ start: 0, duration: 4 }, a.id), y = add({ start: 2, duration: 4, speed: 2 }, v.id, 'video'), t = makeTape(p, [x, y], lasts); expect(t.parts.map(q => [q.start, q.end, q.rate, q.bits.length])).toEqual([[0, 2, 1, 1], [2, 4, 1, 2], [4, 6, 2, 1]]) })
  it('listens to the voice of the person before the game', () => {
    const { p, v, a, add } = project(), game = add({ start: 0, duration: 4, asset: 'kit:fight' }, v.id, 'video'); expect(likely(p, sources(p, () => true, [game]))!.clips).toEqual([game])
    const own = add({ start: 0, duration: 4, asset: 'user:me' }, a.id); expect(likely(p, sources(p, () => true, [game]))!.clips).toEqual([own])
    const said = add({ start: 5, duration: 4, asset: 'user:rec', voice: true }, a.id); expect(likely(p, sources(p, () => true, [game]))!.clips).toEqual([said]); expect(likely(p, sources(p, () => true, [own]))!.clips).toEqual([own])
  })
  it('does not let a word swallow a pause', () => {
    const w = (text: string, start: number, end: number) => ({ text, start, end }), [a, b, c] = tighten([w('The', 0, 20), w('right', 20, 20.4), w('one', 20.4, 28)])
    expect(a.start).toBeGreaterThan(18); expect(a.end).toBe(20); expect(b).toEqual(w('right', 20, 20.4)); expect(c.end).toBeLessThan(22)
  })
  it('offers the narration, the layers and the chosen clips', () => { const { p, v, a, add } = project(); add({ start: 0, duration: 4, voice: true }, a.id); const c = add({ start: 0, duration: 4 }, v.id, 'video'); expect(sources(p, has, [c]).map(s => s.kind)).toEqual(['clips', 'voice', 'track', 'track', 'all']) })
})

describe('lines', () => {
  const fit = { width: (t: string) => t.length, room: 20, lines: 2 as const }
  it('breaks at sentences and pauses, and balances the rest', () => {
    const l = toLines([...say('Push the core now. Then we go back to the base and buy the next item for everyone'), ...say('okay done', 12)], fit)
    expect(l[0].text).toBe('Push the core now.'); expect(l.at(-1)!.text).toBe('okay done')
    for (const x of l) { expect(x.text.split('\n').length).toBeLessThanOrEqual(2); for (const r of x.text.split('\n')) expect(r.length).toBeLessThanOrEqual(20) }
    expect(l.flatMap(x => x.words)).toHaveLength(20); l.forEach((x, i) => { if (i) expect(x.start).toBeGreaterThanOrEqual(l[i - 1].end - 1e-6) })
  })
  it('uses one line when asked', () => { expect(toLines(say('Then we go back to the base and buy the next item'), { ...fit, lines: 1 }).every(l => !l.text.includes('\n') && l.text.length <= 20)).toBe(true); expect(wrap('abcdefghijk lmnopqrstuvw', { ...fit, lines: 1 })).toBeNull() })
  it('keeps a word that is wider than the frame', () => { expect(toLines(say('supercalifragilisticexpialidocious yes'), fit).map(l => l.text).join(' ')).toContain('supercali') })
})

describe('captions on the timeline', () => {
  const made = () => { const p = newProject(), ids = placeWords(p, [...say('Push the core now.'), ...say('Then jump on the pad and shoot the creeps before you land.', 2)], style); return { p, ids } }
  it('go on a CC layer with the time of each word', () => { const { p, ids } = made(), t = captionTrack(p)!; expect(t.name).toBe('CC'); expect(t.clips.map(c => c.id)).toEqual(ids); expect(readCaptions(p)[0]).toMatchObject({ start: 0, timed: true }); expect(spokenIn(t.clips[1])[0].t).toBeCloseTo(2) })
  it('survive saving, and bad word times are dropped', () => {
    const { p } = made(), raw = JSON.parse(JSON.stringify(p)), back = readProject(raw); expect(captionTrack(back)!.clips[0].said).toEqual(captionTrack(p)!.clips[0].said)
    raw.tracks.at(-1).clips[0].said = 'x'; expect(captionTrack(readProject(raw))!.clips[0].said).toBeUndefined(); expect(readProject({ tracks: [{ kind: 'visual', clips: [{ type: 'text', text: { text: 'old' } }] }] }).tracks[0].clips[0].said).toBeUndefined()
  })
  it('can be rewritten, cut, joined and moved', () => {
    const { p, ids } = made(); rewrite(p, ids[0], 'Push the gate now.'); expect(readCaptions(p)[0].words[2].t).toBeCloseTo(0.7)
    const b = splitCaption(p, ids[0], 2)!; expect(readCaptions(p).slice(0, 2).map(c => c.text)).toEqual(['Push the', 'gate now.']); expect(findClip(p, b)!.clip.start).toBeCloseTo(0.7); expect(spokenIn(findClip(p, b)!.clip).map(w => +w.t.toFixed(2))).toEqual([0.7, 1.05])
    expect(joinCaption(p, ids[0])).toBe(true); expect(readCaptions(p)[0].text).toBe('Push the gate now.'); expect(spokenIn(findClip(p, ids[0])!.clip).map(w => +w.t.toFixed(2))).toEqual([0, 0.35, 0.7, 1.05])
    const was = readCaptions(p).map(c => c.start); expect(shiftCaptions(p, 1)).toBe(1); expect(readCaptions(p).map(c => +(c.start - 1).toFixed(3))).toEqual(was); expect(shiftCaptions(p, -9)).toBeCloseTo(-1)
    expect(splitCaption(p, ids[0], 0)).toBeNull(); expect(splitCaption(p, ids[0], 9)).toBeNull()
  })
  it('keep the words where they were said when the times change', () => { const { p, ids } = made(), at = spokenIn(findClip(p, ids[1])!.clip)[3].t; expect(timeCaption(p, ids[1], 1.8, 3.5)).toBe(true); expect(spokenIn(findClip(p, ids[1])!.clip)[3].t).toBeCloseTo(at); trimClip(p, ids[1], 'start', 2.2); expect(spokenIn(findClip(p, ids[1])!.clip)[3].t).toBeCloseTo(at); const r = splitClip(p, ids[1], 2.9)!; expect(timesOf(findClip(p, r)!.clip.text!.text, findClip(p, r)!.clip.said!)[3].t + 2.9).toBeCloseTo(at) })
  it('replace the ones that were there, or go beside them', () => { const { p } = made(); placeWords(p, say('New words here.'), style, { replace: true }); expect(readCaptions(p)[0].text).toBe('New words here.'); expect(p.tracks.filter(t => t.name === 'CC')).toHaveLength(1); placeWords(p, say('Other'), style); expect(p.tracks.filter(t => t.name === 'CC')).toHaveLength(2) })
  it('take another look without losing corrections or times', () => {
    const { p, ids } = made(); rewrite(p, ids[0], 'Push the gate now.'); restyle(p, { ...style, id: 'punch', lines: 1, look: 'pop' }); const l = readCaptions(p)
    expect(l.flatMap(x => x.words.map(w => w.w)).join(' ')).toContain('Push the gate now.'); expect(l.every(x => !x.text.includes('\n'))).toBe(true); expect(l.flatMap(x => x.words)[2].t).toBeCloseTo(0.7); expect(captionTrack(p)!.clips[0].said!.look).toBe('pop')
  })
  it('work on an imported .srt and go out as one', () => {
    const p = newProject(), t = addTrack(p, 'visual', 'CC'), srt = '1\n00:00:01,000 --> 00:00:03,500\nfirst line\nsecond\n\n2\n00:01:02,250 --> 00:01:04,000\nlast one\n'
    for (const l of parseSrt(srt)) insertClip(p, patchClip(newClip('text', p), { start: l.start, duration: l.end - l.start, text: l.text }), t.id)
    expect(readCaptions(p)[0]).toMatchObject({ timed: false, text: 'first line\nsecond' }); expect(toSrt(readCaptions(p))).toBe(srt); expect(parseSrt(toSrt(readCaptions(p)))).toEqual(parseSrt(srt)); restyle(p, style); expect(captionTrack(p)!.clips[0].said!.rough).toBe(true)
  })
  it('stay inside the safe area of a tall video and follow a copy to it', () => {
    for (const [w, h] of [[1920, 1080], [1080, 1920], [1080, 1080]]) for (const id of Object.keys(CAPTIONS)) for (const place of ['low', 'middle', 'top'] as const) { const b = captionBox({ width: w, height: h }, { ...style, id, place }); expect(b.room).toBeGreaterThan(w * 0.5); expect(b.y + b.text.size * 2.3 / 2).toBeLessThan(h * (h > w ? 0.8 : 1)); if (h > w) expect(w / 2 + b.w / 2).toBeLessThanOrEqual(w * 0.88 + 1) }
    const { p } = made(), tall = toFormat(p, { assets: kit.assets, heroes: kit.heroes }, () => undefined, 1080, 1920); expect(captionTrack(tall)!.clips[0].said).toEqual(captionTrack(p)!.clips[0].said)
  })
})

describe('names of the game', () => {
  const fixed = (text: string) => { const w = say(text); return fixNames(w, misheard(w, names)).map(x => x.w).join(' ') }
  it('finds the mistakes the model made in the trials', () => {
    expect(fixed('three tricks with Arthia. First')).toBe('three tricks with Artheya. First'); expect(fixed('com a arteia. Primeiro')).toBe('com a Artheya. Primeiro'); expect(fixed('the enemy Niederhorn. When')).toBe('the enemy Neiderhorn. When'); expect(fixed('the enemy meter horn.')).toBe('the enemy Neiderhorn.')
    expect(fixed('build void shield and haste broom, you')).toBe('build Void Shield and Haste Rune, you'); expect(fixed('a Haste Roon, you')).toBe('a Haste Rune, you'); expect(fixed('Haste and Daniel Slater')).toBe('Haste and Daniel Slater'); expect(fixed('a star vault match')).toBe('a STARVAULT match'); expect(fixed('smite e anemezes na ponte')).toBe('smite e Nemesis na ponte')
  })
  it('leaves normal sentences alone', () => { for (const s of ['We need to master the stern of the ship in this haste.', 'My mother and father were there with the party.', 'Quando ele ficar invisível, espere dois segundos e atire perto do obelisco.', 'Obrigado por assistir e até o próximo vídeo, pessoal.', 'Jump, look down, and shoot the creeps before you land.', 'The weather is nice and the marks are on the table.', 'Eu fui para a partida com a minha equipe e a gente ganhou.', 'That gives you enough gold for the next item.']) expect(fixed(s)).toBe(s) })
  it('can be undone', () => {
    const p = newProject(), w = say('build void shield and haste broom, you win'); placeWords(p, fixNames(w, misheard(w, names)), style); const c = readCaptions(p)[0], at = c.words.findIndex(x => x.was === 'haste broom,'); expect(at).toBe(4)
    expect(unfix(p, c.id, at)).toBe(true); expect(readCaptions(p)[0].text.replace(/\s+/g, ' ')).toBe('build Void Shield and haste broom, you win'); expect(readCaptions(p)[0].words[4].t).toBeCloseTo(w[4].t)
    expect(fixCaptions(p, names)).toBe(1); expect(readCaptions(p)[0].text).toContain('Rune')
  })
  it('writes one sound in one way', () => { expect(sound('Phoenix')).toBe(sound('Foenix')); expect(sound('Kali')).toBe(sound('Cali')) })
})

describe('reading the model', () => {
  const table: Record<string, number> = {}; ['Hello', 'Ġworld', '.', 'Ġv', 'Ã', 'Ń', 'deo', 'Ġ"', 'go'].forEach((t, i) => { table[t] = i })
  const v = new Vocab(table)
  it('puts tokens together into words', () => { expect(groupWords([0, 1, 2], v, 'en').map(w => w.text)).toEqual(['Hello', ' world.']); expect(groupWords([3, 4, 5, 6], v, 'pt').map(w => w.text)).toEqual([' vídeo']); expect(groupWords([0, 9, 8, 2, 0], new Vocab({ ...table, ',': 9 }), 'en').map(w => w.text)).toEqual(['Hello,', 'go.Hello']); expect(v.text([4])).toBeNull(); expect(v.encode(' world.')).toEqual([1, 2]) })
  it('finds the shortest way through the attention', () => { const c = new Float32Array(3 * 6).fill(1); for (const [i, j] of [[0, 0], [0, 1], [1, 2], [1, 3], [2, 4], [2, 5]]) c[i * 6 + j] = 0; expect([...align(c, 3, 6)]).toEqual([0, 2, 4]) })
  it('notices when it repeats itself, and times that cannot be true', () => { expect(loops(Array.from({ length: 40 }, (_, i) => i % 3))).toBe(true); expect(loops(Array.from({ length: 40 }, (_, i) => i))).toBe(false); expect(believable([{ start: 1, end: 1 }, { start: 1, end: 1 }, { start: 1, end: 1 }], 0, 5)).toBe(false); expect(believable([{ start: 1, end: 1.3 }, { start: 1.3, end: 2 }], 1, 2)).toBe(true); expect(spread(['a', 'bbbb'], 0, 1)[1].end).toBeCloseTo(1) })
  it('hears a tone in the right band', () => {
    const x = Float32Array.from({ length: 16000 }, (_, i) => Math.sin((2 * Math.PI * 1000 * i) / 16000) * 0.5), m = logMel(x); let top = 0; for (let b = 0; b < 80; b++) if (m[b * FRAMES + 50] > m[top * FRAMES + 50]) top = b
    expect(top).toBeGreaterThan(24); expect(top).toBeLessThan(29); expect(m[top * FRAMES + 50] - m[70 * FRAMES + 50]).toBeGreaterThan(1.5); expect(m.length).toBe(80 * FRAMES)
  })
})

describe('the offline copy of the site', () => {
  it('leaves the speech engine and the notices out', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sv-dist-')); mkdirSync(join(dir, 'assets'))
    for (const f of ['index.html', 'speech-licenses.txt', 'assets/index-a.js', 'assets/gpu.worker-a.js', 'assets/cpu.worker-a.js', 'assets/ort-wasm-simd-threaded-a.wasm']) writeFileSync(join(dir, f), f)
    expect(Object.keys(listBuild(dir).shell).sort()).toEqual(['assets/index-a.js', 'index.html'])
  })
})
