import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { packBackup, readBackup, type BackupMedia } from '../src/model/backup'
import { MAX_CAPTIONS, inLine, isColor, newProject, parseSrt } from '../src/model/ops'
import { readScene, readSceneFile } from '../src/model/scene-file'
import { applyTemplate, updateScene } from '../src/model/templates'

const text = (o: object = {}) => ({ id: 'c1', type: 'text', start: 0, duration: 3, text: { text: 'Hi', ...o } }), scene = (tracks: object[], fields: object[] = []) => ({ name: 'S', project: { kind: 'video', width: 1920, height: 1080, tracks }, fields })
describe('scenes from strangers', () => {
  it('refuses the names that every object has as the name of a field', () => {
    const f = (key: string) => ({ key, kind: 'text', name: 'T', def: 'Hi', clips: ['c1'] }); expect(readScene(scene([{ kind: 'visual', clips: [text()] }], [f('constructor'), f('title')])).fields.map(q => q.key)).toEqual(['title'])
  })
  it('refuses a scene that is small to send and endless to draw', () => {
    const clip = (id: string, start: number) => ({ ...text({ text: 'a\n'.repeat(499) + 'a', glow: '#ffffff', glowSize: 300 }), id, start, filters: { blur: 40 } })
    expect(() => readScene(scene([{ kind: 'visual', clips: [clip('a', 0), clip('b', 3)] }]))).toThrow('larger')
  })
  it('still takes every scene of the gallery', async () => { const dir = 'public/gallery', kit = JSON.parse(readFileSync('public/kit/manifest.json', 'utf8')); for (const f of readdirSync(dir).filter(n => n.endsWith('.starscene'))) expect((await readSceneFile(new Blob([readFileSync(`${dir}/${f}`)]), kit)).scene.fields.length, f).toBeGreaterThan(0) })
})
it('takes only colours that a canvas takes', () => {
  for (const ok of ['', '#fff', '#ffff', '#7a2bff', '#7a2bff80', 'rgb(1,2,3)', 'rgba(1, 2, 3, .5)', 'rgb(1 2 3 / 50%)']) expect(isColor(ok), ok).toBe(true)
  for (const no of ['#12345', '#1234567', 'rgb(1)', 'rgb(,,)', 'rgb(1, 2 3)', 'rgba()', 'red', 'url(x)']) expect(isColor(no), no).toBe(false)
})
it('a backup brings no playlist and no page', async () => {
  const m = (id: string, type: string, body: string): BackupMedia => ({ id, asset: { id, type: 'video', cat: 'user', name: id, heroes: [], tags: [], src: '' }, added: 1, blob: new Blob([body], { type }) })
  const b = await readBackup(packBackup({ made: 1, brand: {}, projects: [], media: [m('a', 'application/vnd.apple.mpegurl', '#EXTM3U\nhttps://evil.example/a.ts'), m('b', 'video/mp4', '#EXTM3U\nhttps://evil.example/a.ts'), m('c', 'text/html', '<script>'), m('d', 'video/mp4', 'real')] }))
  expect(b.media.map(x => x.id)).toEqual(['d'])
})
it('captions with the same time go one after another, quickly, and have a limit', () => {
  const srt = Array.from({ length: 4000 }, () => '1\n00:00:01,000 --> 00:00:02,000\nhi').join('\n\n'), at = performance.now(), l = inLine(parseSrt(srt))
  expect(l.length).toBe(4000); expect(l.every((x, i) => !i || x.start >= l[i - 1].end - 1e-9)).toBe(true); expect(performance.now() - at).toBeLessThan(1000)
  expect(() => inLine(Array(MAX_CAPTIONS + 1).fill(l[0]))).toThrow('too many')
  const bad = performance.now(); parseSrt(`1\n00:00:01,000 --> 00:00:02,000\n${'<'.repeat(80000)}`); expect(performance.now() - bad).toBeLessThan(300)
})
it('a countdown that lost its choices keeps a real length', () => {
  const kit = JSON.parse(readFileSync('public/kit/manifest.json', 'utf8')), lib = { assets: kit.assets, heroes: kit.heroes }, p = newProject(); applyTemplate(p, lib, 'starting-soon')
  const all = () => p.tracks.flatMap(t => t.clips); for (const c of all()) if (c.tpl) c.tpl.v = {}
  updateScene(p, lib, all()[0].group!, { color: '#ff0000' }); expect(all().every(c => Number.isFinite(c.duration) && Number.isFinite(c.start))).toBe(true)
})
