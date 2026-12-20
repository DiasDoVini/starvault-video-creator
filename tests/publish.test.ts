import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { insertClip, newClip, newProject, readProject } from '../src/model/ops'
import { NETWORKS, chapterProblems, checkPost, draftPost, postFor, readChapters, readFacts, setPost, stamp, thumbNotes, writeChapters } from '../src/model/publish'
import { applyTemplate } from '../src/model/templates'
import type { Project } from '../src/model/types'

const kit = JSON.parse(readFileSync('public/kit/manifest.json', 'utf8')), lib = { assets: kit.assets, heroes: kit.heroes }
const video = (init: Partial<Project> = {}) => newProject({ name: 'Landscape video', kind: 'video', width: 1920, height: 1080, ...init })
const footage = (p: Project, duration: number) => insertClip(p, newClip('video', p, { asset: 'kit:core-push-artheya', name: 'x', duration, loop: true }), p.tracks[0].id)
/** A guide: intro, skill at 20 s, build at 40 s, end card at 70 s. */
const guide = (init?: Partial<Project>) => { const p = video(init); footage(p, 78); applyTemplate(p, lib, 'hero-intro', 0, { hero: 'mars' }); applyTemplate(p, lib, 'skill', 20, { hero: 'mars', index: '2' }); applyTemplate(p, lib, 'build', 40, { hero: 'mars', title: 'Tank build' }); applyTemplate(p, lib, 'end', 70, { channel: '@mychannel' }); return p }

describe('draft for publishing', () => {
  it('finds the heroes, skills and upgrades that are really in the project', () => {
    const f = readFacts(guide(), lib)
    expect(f.heroes.map(h => h.id).sort()).toEqual(['artheya', 'mars']); expect(f.skills.map(s => s.name)).toContain('Mars: Shield Throw'); expect(f.items.map(i => i.name)).toEqual(['Overcharge', 'Fury Glyph', 'Berserk', 'Vampirism'])
    const p = video(); p.tracks[0].hidden = true; footage(p, 5); expect(readFacts(p, lib).heroes).toEqual([])
    const t = newProject({ kind: 'image', width: 1920, height: 1080 }); applyTemplate(t, lib, 'tier-list'); expect(readFacts(t, lib).heroes).toEqual([]); expect(draftPost(t, lib).title).toBe('Hero tier list | STARVAULT')
  })
  it('sends only as many hashtags as a network takes', () => {
    const d = { ...draftPost(guide(), lib), tags: '#a #b #c #d #e #f #g' }
    expect(postFor(d, 'short', 5)).toBe(`${d.title}\n\n#a #b #c #d #e`); expect(postFor(d, 'short')).toContain('#g')
    expect(NETWORKS.find(n => n.id === 'reels')!.hashtags).toBe(5); expect(NETWORKS.find(n => n.id === 'discord')!.bytes).toBe(20e6)
  })
  it('writes title, description and hashtags in both languages', () => {
    const en = draftPost(guide(), lib), pt = draftPost(guide(), lib, 'pt')
    expect(en.title).toBe('Mars: Tank build | STARVAULT'); expect(en.description).toContain('in STARVAULT.'); expect(en.description).toContain('- Berserk (Attack, 1,500): Deal 50% more damage'); expect(en.tags).toContain('#STARVAULT'); expect(en.tags).toContain('#Mars')
    expect(pt.description).toContain('em STARVAULT.'); expect(pt.description).toContain('- Berserk (Ataque, 1.500): Causa 50% mais'); expect(pt.tags).toContain('#guia')
    const j = video(); applyTemplate(j, lib, 'versus', 0, { hero: 'jones', hero2: 'smith' }); const d = draftPost(j, lib); expect(d.title).toBe('Lt. C. Jones vs Col. G. Smith | STARVAULT'); expect(d.tags).toMatch(/#Jones .*|#Smith/); expect(d.tags).not.toContain('.')
  })
  it('keeps samples and default names out of the title, and the title within the limit', () => {
    const p = video(); applyTemplate(p, lib, 'hook'); applyTemplate(p, lib, 'victory', 4); expect(draftPost(p, lib).titles.join()).not.toMatch(/Team name|When the tank|Landscape/)
    const q = video({ name: 'word '.repeat(60) }); expect([...draftPost(q, lib).title].length).toBeLessThanOrEqual(100)
    const tall = video({ width: 1080, height: 1920 }); applyTemplate(tall, lib, 'hook', 0, { line1: 'Never fight', line2: 'Mars here' }); applyTemplate(tall, lib, 'hero-intro', 4); expect(draftPost(tall, lib).title).toBe('Never fight Mars here | STARVAULT')
  })
  it('follows the project until the person writes, and can go back', () => {
    const p = guide(); setPost(p, 'title', 'Mine'); expect(draftPost(p, lib).title).toBe('Mine'); expect(draftPost(p, lib).auto.title).toContain('Tank build')
    setPost(p, 'lang', 'pt'); expect(draftPost(p, lib, 'en').lang).toBe('pt'); setPost(p, 'title', undefined); setPost(p, 'lang', undefined); expect('post' in p).toBe(false)
  })
  it('is saved with the project, checked on the way in, and optional', () => {
    const p = guide(); expect('post' in readProject(JSON.parse(JSON.stringify(p)))).toBe(false); setPost(p, 'description', 'Hello'); setPost(p, 'tags', ''); expect(readProject(JSON.parse(JSON.stringify(p))).post).toEqual({ description: 'Hello', tags: '' })
    expect(readProject({ ...p, post: { title: 5, lang: 'xx', evil: 'a', chapters: 'y'.repeat(20000) } }).post).toEqual({ chapters: 'y'.repeat(10000) }); expect(readProject({ ...p, post: 'no' }).post).toBeUndefined()
  })
})

describe('chapters', () => {
  it('come from the scenes, start at zero and respect the rule of YouTube', () => {
    const p = guide(), d = draftPost(p, lib), c = readChapters(d.chapters)
    expect(d.chapters.split('\n')).toEqual(['00:00 Mars: Hero guide', '00:20 Shield Throw', '00:40 Tank build']); expect(chapterProblems(d.chapters, 78, 'en')).toEqual([]); expect(writeChapters(c)).toBe(d.chapters)
  })
  it('keeps the more important moment when two are close, and needs enough of them', () => {
    const p = video(); footage(p, 60); applyTemplate(p, lib, 'lower-third', 12, { name: 'Ana' }); applyTemplate(p, lib, 'skill', 14, { hero: 'kali' }); applyTemplate(p, lib, 'rank', 18, { number: '2', title: 'Bridge' }); applyTemplate(p, lib, 'rank', 40, { number: '1', title: 'Core' })
    expect(draftPost(p, lib).chapters).toBe('00:00 Core push, Artheya FPV\n00:18 #2 Bridge\n00:40 #1 Core')
    const q = video(); footage(q, 60); expect(draftPost(q, lib).chapters).toBe(''); const s = video(); applyTemplate(s, lib, 'rank'); expect(draftPost(s, lib).chapters).toBe('')
  })
  it('uses titles written by hand but not captions', () => {
    const p = video(); footage(p, 60); const say = (text: string, start: number, name = 'V2') => { const c = newClip('text', p, { start, duration: 3 }); c.text!.text = text; insertClip(p, c); const t = p.tracks.find(t => t.clips.includes(c) || t.clips.some(x => x.id === c.id))!; if (name === 'CC') t.name = 'CC' }
    say('First\nfight', 0); say('Second fight', 20); say('Last fight', 45); expect(draftPost(p, lib).chapters).toBe('00:00 First fight\n00:20 Second fight\n00:45 Last fight')
    p.tracks.at(-1)!.name = 'CC'; expect(draftPost(p, lib).chapters).not.toContain('Second fight')
  })
  it('explains what is wrong with chapters written by hand', () => {
    expect(chapterProblems('', 100, 'en')).toEqual([]); expect(chapterProblems('00:00 a\n00:30 b', 100, 'en')).toHaveLength(1); expect(chapterProblems('0:05 a\n0:30 b\n1:00 c', 100, 'en')[0]).toContain('00:00')
    expect(chapterProblems('0:00 a\n0:05 b\n1:00 c', 100, 'en')[0]).toContain('shorter'); expect(chapterProblems('0:00 a\n0:30 b\n0:20 c\n1:00 d', 100, 'en')[0]).toContain('order'); expect(chapterProblems('0:00 a\n0:30 b\n2:00 c', 100, 'en').join()).toContain('after the end')
    expect(readChapters('1:02:03 Long one')).toEqual([{ t: 3723, text: 'Long one' }]); expect(stamp(3723)).toBe('1:02:03')
  })
})

describe('checks', () => {
  const check = (p: Project, bytes = 0) => checkPost(p, lib, draftPost(p, lib), 'en', bytes), fits = (p: Project, bytes = 0) => check(p, bytes).networks.filter(n => n.ok).map(n => n.id)
  it('compares shape, length, size and words with each network', () => {
    expect(fits(guide())).toEqual(['youtube', 'x', 'discord']); expect(fits(guide({ width: 1080, height: 1920 }))).toEqual(['shorts', 'tiktok', 'reels', 'x', 'discord']); expect(fits(guide(), 30e6)).toEqual(['youtube', 'x'])
    const long = video(); footage(long, 200); expect(fits(long)).toEqual(['youtube', 'discord']); const p = guide(); setPost(p, 'title', 'x'.repeat(300)); expect(fits(p)).toEqual(['discord'])
  })
  it('warns about samples, old upgrades, covered text and silence', () => {
    const p = video({ width: 1080, height: 1920 }); applyTemplate(p, lib, 'end'); const n = check(p).notes.join('\n'); expect(n).toContain('@yourchannel'); expect(n).toContain('“Play free on Meta Quest”'); expect(n).toContain('no sound')
    const q = guide(); expect(check(q).notes).toEqual([]); insertClip(q, newClip('image', q, { asset: `kit:${kit.assets.find((a: { cat: string }) => a.cat === 'olditem').id}`, duration: 2 })); expect(check(q).notes.join()).toContain('No longer in the game')
  })
  it('gives each network the text it takes', () => {
    const d = draftPost(guide(), lib); expect(postFor(d, 'full')).toContain('00:20'); expect(postFor(d, 'short')).toBe(`${d.title}\n\n${d.tags}`); expect(new Set(NETWORKS.map(n => n.id)).size).toBe(NETWORKS.length)
  })
})

it('tells what a thumbnail loses when it is small', () => {
  const p = newProject({ kind: 'image', width: 1280, height: 720 }); applyTemplate(p, lib, 'thumb-hero'); expect(thumbNotes(p, 'en')).toEqual([])
  const add = (text: string, x: number, y: number, size: number) => { const c = newClip('text', p, { x, y, w: 300 }); Object.assign(c.text!, { text, size }); insertClip(p, c) }
  add('Corner', 1150, 660, 90); add('fine print', 300, 100, 30); expect(thumbNotes(p, 'en')[0]).toContain('Corner'); expect(thumbNotes(p, 'en')[1]).toContain('fine print'); expect(thumbNotes(p, 'pt')[1]).toContain('Pequeno')
})
