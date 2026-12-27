// Every action an agent can take. The MCP server, window.starvault and parts of the interface all call run().
import { addArrow, buildBoard, listBoards } from './board-commands'
import { CAPTION_COMMANDS, CAPTION_OPS } from './caption-commands'
import { exportAnimation } from './engine/animation'
import { exportVideo, fileName, renderStill, type ExportOptions } from './engine/export'
import {
  addTrack, clipEnd, findClip, fmtTime, insertClip, moveClips, newClip, newTrack, inLine, parseSrt, patchClip, projectDuration, removeClips, resizeProject, setKey, splitClip, isColor, clamp,
} from './model/ops'
import { readBrand } from './model/brand'
import { beatRanges, clipBeats, cutOnBeat, cutTarget, gridOf, setTempo, MAX_BPM, MIN_BPM } from './model/beats'
import { beatsOf, fit, listen, ready, soundOf } from './engine/listen'
import { addMark, highlightCut, highlightRanges, mainTrack, otherTracks } from './model/marks'
import { chapterProblems, checkPost, draftPost, setPost } from './model/publish'
import { buildParams, shownItems, versusParams } from './model/calculator'
import { addFromCalculator, type CalcFound, type CalcHero, type CalcKind } from './model/calc-plan'
import { emptySlots, fillSlot, slotsOf } from './model/slots'
import { TEMPLATES, applyTemplate } from './model/templates'
import { VIDEOS } from './model/videos'
import { CAMERA_SHAPES, CORNERS, cameraIn } from './model/camera'
import { freezeFrame, slowMotion, zoomOn } from './model/time'
import { FORMATS } from './model/types'
import type { Asset, Clip, ClipType, Ease, KeyProp, Post, Project } from './model/types'
import { makeFormats, makeLanguage, sourceProject } from './store/copies'
import { brandProject, saveBrand, sceneBrand, useBrand } from './store/brand'
import { db } from './store/db'
import { createProject, edit, endMerge, flush, openProject, redo, seek, select, undo, useEditor, usePlayback } from './store/editor'
import { getAsset, importMedia, loadLibrary, refOf, searchAssets, useLibrary } from './store/library'
import { applyMine, isMine, mineForAgents, readyMine, saveFromAgent } from './store/scenes'
import { addVideo, calculatorBuilds, calculatorPlans, makeVideo } from './store/videos'
import { animOptions } from './model/outputs'

type P = Record<string, any>
/** A command may return a file. The caller decides whether to download it or send it to the agent. */
export interface WithBlob { blob: Blob; [k: string]: unknown }
export interface RunCtx { onProgress?: (p: number, note: string) => void; signal?: AbortSignal; fetchFile?: (id: string) => Promise<Blob> }

const round = (v: unknown): unknown => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : Array.isArray(v) ? v.map(round) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, round(x)])) : v)
/** A clip without the fields that still have their default value. */
export function compactClip(c: Clip, p: Project) {
  const d = newClip(c.type, p) as unknown as P, out: P = { id: c.id, type: c.type, name: c.name, start: c.start, duration: c.duration, end: clipEnd(c) }
  for (const [k, v] of Object.entries(c)) {
    if (k in out || k === 'tpl' || k === 'board') continue
    if (k === 'said') { out.said = { look: c.said!.look, color: c.said!.color, words: c.said!.list.length }; continue } // the times are in get_captions
    if (['x', 'y', 'w', 'h'].includes(k) ? c.type !== 'audio' : JSON.stringify(v) !== JSON.stringify(d[k])) out[k] = v
  }
  return round(out) as P
}
/** The places of a ready-made video that wait for the person's footage. */
const places = (p: Project) => slotsOf(p).map(c => round({ id: c.id, what: c.slot, start: c.start, duration: c.duration, now: c.asset ? `official clip ${c.asset}` : 'empty' }))
const describe = (p: Project) => ({
  id: p.id, name: p.name, kind: p.kind, width: p.width, height: p.height, fps: p.fps, background: p.background, duration: round(projectDuration(p)),
  ...(p.marks?.length && { marks: round(p.marks.map(m => m.t)) }), ...(p.duck !== undefined && { ducking: p.duck }),
  ...(slotsOf(p).length && { footagePlaces: places(p) }),
  tracks: p.tracks.map((t, i) => ({ id: t.id, name: t.name, kind: t.kind, layer: i, ...(t.muted && { muted: true }), ...(t.hidden && { hidden: true }), ...(t.locked && { locked: true }), clips: t.clips.map(c => compactClip(c, p)) })),
})
const brief = (a: Asset) => ({ asset: refOf(a), type: a.type, category: a.cat, name: a.name, ...(a.heroes.length && { heroes: a.heroes }), ...(a.w && { w: a.w, h: a.h }), ...(a.duration && { duration: a.duration }), ...(a.alpha && { transparent: true }), ...(a.type === 'video' && { hasAudio: !!a.audio }), ...(a.item && { item: { type: a.item.kind, price: a.item.price, maxStack: a.item.stack, description: a.item.text } }) })
const current = () => { const p = useEditor.getState().project; if (!p) throw new Error('No project is open. Call create_project or open_project first'); if (useEditor.getState().stolen) throw new Error('This project was opened in another tab'); return p }
/** Runs a change and returns what the callback returned. */
function change<T>(fn: (p: Project) => T): T { current(); let r!: T; endMerge(); edit(p => { r = fn(p) }); endMerge(); return r }
const need = (p: Project, id: unknown) => { const f = findClip(p, String(id)); if (!f) throw new Error(`No clip with id "${id}"`); return f }

/** Builds a clip from agent input. Media keeps its proportions unless a full size is given. */
export function buildClip(p: Project, q: P): Clip {
  const a = getAsset(q.asset), type = (q.type ?? a?.type) as ClipType
  if (!['video', 'image', 'audio', 'text', 'shape'].includes(type)) throw new Error('type must be video, image, audio, text or shape, or give an asset')
  if (['video', 'image', 'audio'].includes(type)) {
    if (!a) throw new Error(`Unknown asset "${q.asset}". Use search_assets to find one`)
    if (a.type !== type) throw new Error(`"${q.asset}" is ${a.type}, not ${type}`)
  }
  const base = newClip(type, p, { name: a?.name ?? type, asset: q.asset })
  if (a?.duration) base.duration = Math.max(0.1, (a.duration - (Number(q.in) || 0)) / clamp(Number(q.speed) || 1, 0.1, 8))
  if (type === 'shape') { base.w = p.width * 0.4; base.h = p.height * 0.2 }
  if (type === 'text') base.w = p.width * 0.9
  if (type === 'image' && a?.w && a.h) {
    const r = a.w / a.h, scene = !a.alpha && ['keyart', 'screenshot', 'concept', 'stream'].includes(a.cat)
    if (scene) { /* backgrounds fill the frame */ } else { const k = Math.min((p.width * 0.6) / a.w, (p.height * 0.6) / a.h); base.w = a.w * k; base.h = a.h * k; base.fit = 'contain' }
    if (q.w && !q.h) q = { ...q, h: q.w / r }
    if (q.h && !q.w) q = { ...q, w: q.h * r }
  }
  const c = patchClip(base, q)
  if (a && ['video', 'audio'].includes(type) && a.duration && !c.loop && !c.freeze) c.duration = Math.min(c.duration, Math.max(0.1, (a.duration - c.in) / c.speed))
  return c
}
function addClip(p: Project, q: P) { const c = insertClip(p, buildClip(p, q), q.track); return c.id }
function updateClip(p: Project, q: P) {
  const f = need(p, q.id), patch = q.patch ?? q, next = patchClip(f.clip, patch)
  const moved = next.start !== f.clip.start || next.duration !== f.clip.duration || q.track
  const want = next.start, at = f.clip.start
  Object.assign(f.clip, next, { start: at })
  for (const k of ['voice', 'freeze', 'chroma', 'mask', 'slot', 'said'] as const) if (!next[k]) delete f.clip[k]
  if (moved && !moveClips(p, [f.clip.id], want - at, q.track)) throw new Error(`Clip ${q.id} does not fit there: it would overlap`)
  return f.clip.id
}
const brandNow = () => { const { name, handle, logo, color, color2 } = useBrand.getState(), a = getAsset(logo || undefined); return { name, handle, logo: a ? logo : '', color, color2, ...(a && { logoSize: { w: a.w, h: a.h } }) } }
const num = (v: unknown, name: string) => { if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`${name} must be a number`); return v }

const heroesBrief = (l: CalcHero[]) => l.map(h => ({ hero: h.inKit ? h.hero : null, name: h.name }))
/** What add_from_calculator can use: the strategy, the teams and the range view the calculator saved. */
const plansBrief = (f: CalcFound) => ({
  plan: f.plan && { steps: f.plan.steps.map(s => s.name), blue: heroesBrief(f.plan.teams[0]), red: heroesBrief(f.plan.teams[1]), leftOut: f.plan.leftOut },
  teams: f.teams && { blue: heroesBrief(f.teams.teams[0]), red: heroesBrief(f.teams.teams[1]), leftOut: f.teams.leftOut },
  range: f.range && { heroes: f.range.heroes.map(h => ({ ...heroesBrief([h.who])[0], at: h.at, aim: h.aim })), leftOut: f.range.leftOut },
})
const NO_BEAT = 'No beat was found in the sound of this project. Add music, or give its tempo with set_tempo'
const OPS: Record<string, (p: Project, q: P) => unknown> = {
  add_from_calculator: (p, q) => {
    const kind = String(q.kind) as CalcKind
    if (!['plan', 'teams', 'range'].includes(kind)) throw new Error('kind must be plan, teams or range')
    const { kit, heroes } = useLibrary.getState(), r = addFromCalculator(p, { assets: kit, heroes }, kind, calculatorPlans(), Math.max(0, Number(q.start) || 0), q.lang === 'pt' ? 'pt' : 'en')
    return { ids: r.ids, end: Math.round(r.end * 100) / 100 }
  },
  add_clip: addClip,
  update_clip: updateClip,
  remove_clips: (p, q) => { const ids = (q.ids ?? [q.id]).map(String); ids.forEach((id: string) => need(p, id)); removeClips(p, ids, !!q.ripple); return ids.length },
  split_clip: (p, q) => { need(p, q.id); const id = splitClip(p, q.id, num(q.at, 'at')); if (!id) throw new Error('The cut must be inside the clip'); return id },
  freeze_frame: (p, q) => {
    const { clip } = need(p, q.id), id = freezeFrame(p, clip.id, num(q.at, 'at'), { seconds: num(q.seconds ?? 1.5, 'seconds'), others: q.others !== false, srcDur: getAsset(clip.asset)?.duration })
    if (!id) throw new Error('Only a video can stop, and at must be inside the clip')
    return id
  },
  slow_motion: (p, q) => {
    const id = slowMotion(p, need(p, q.id).clip.id, num(q.at, 'at'), { speed: num(q.speed ?? 0.3, 'speed'), seconds: num(q.seconds ?? 1.5, 'seconds'), ease: num(q.ease ?? 0.4, 'ease'), others: q.others !== false })
    if (!id) throw new Error('Only a video of at least 0.1 s can slow down, at must be inside the clip, and speed must be under 1')
    return id
  },
  zoom_on: (p, q) => {
    const { clip } = need(p, q.id)
    if (!zoomOn(p, clip.id, num(q.at, 'at'), { x: num(q.x, 'x'), y: num(q.y, 'y') }, { strength: num(q.strength ?? 1.8, 'strength'), seconds: num(q.seconds ?? 1.2, 'seconds'), ease: num(q.ease ?? 0.35, 'ease') })) throw new Error('The clip must be a picture and at must be inside it')
    return clip.id
  },
  camera_corner: (p, q) => {
    const { clip } = need(p, q.id), a = getAsset(clip.asset), shape = q.shape ?? 'circle'
    if (!CORNERS.includes(q.corner)) throw new Error(`corner must be one of ${CORNERS.join(', ')}`)
    if (!CAMERA_SHAPES.includes(shape)) throw new Error(`shape must be one of ${CAMERA_SHAPES.join(', ')}`)
    if (!cameraIn(p, clip.id, q.corner, shape, a?.w && a.h ? a.w / a.h : undefined)) throw new Error('Only a video or an image can be the camera')
    return clip.id
  },
  set_keyframes: (p, q) => {
    const { clip } = need(p, q.id), prop = q.prop as KeyProp
    if (!['x', 'y', 'scale', 'rotation', 'opacity'].includes(prop)) throw new Error('prop must be x, y, scale, rotation or opacity')
    delete clip.keys[prop]
    for (const k of q.keys ?? []) setKey(clip, prop, num(k.t, 't'), num(k.v, 'v'), k.ease as Ease)
    return clip.id
  },
  add_track: (p, q) => addTrack(p, q.kind === 'audio' ? 'audio' : 'visual', q.name && String(q.name).slice(0, 40)).id,
  update_track: (p, q) => {
    const t = p.tracks.find(t => t.id === q.id); if (!t) throw new Error(`No track with id "${q.id}"`)
    for (const k of ['muted', 'hidden', 'locked'] as const) if (typeof q[k] === 'boolean') t[k] = q[k]
    if (q.name) t.name = String(q.name).slice(0, 40)
    if (typeof q.layer === 'number') { p.tracks.splice(p.tracks.indexOf(t), 1); p.tracks.splice(clamp(Math.round(q.layer), 0, p.tracks.length), 0, t) }
    return t.id
  },
  remove_track: (p, q) => { const i = p.tracks.findIndex(t => t.id === q.id); if (i < 0) throw new Error(`No track with id "${q.id}"`); p.tracks.splice(i, 1); if (!p.tracks.length) p.tracks.push(newTrack('visual', 'V1')); return true },
  apply_template: (p, q) => { if (isMine(q.template)) return applyMine(p, q as { template: string }); const { kit, heroes } = useLibrary.getState(); return applyTemplate(p, { assets: kit, heroes }, String(q.template), q.start ?? 0, { ...(q.brand !== false && sceneBrand(String(q.template))), ...q.params }, q.duration) },
  apply_brand: p => brandProject(p).length,
  fill_slot: (p, q) => {
    const { clip } = need(p, q.id), a = getAsset(q.asset)
    if (!clip.slot) throw new Error(`Clip ${q.id} is not a place for footage. get_project lists them in footagePlaces`)
    if (!a || a.type === 'audio') throw new Error(`"${q.asset}" is not a video or an image. Use import_media or search_assets first`)
    if (!fillSlot(p, clip.id, { ref: refOf(a), type: a.type, name: a.name, duration: a.duration }, num(q.from ?? 0, 'from'))) throw new Error('That layer is locked')
    return clip.id
  },
  add_arrow: addArrow,
  build_board: buildBoard,
  set_project: (p, q) => {
    if (q.name) p.name = String(q.name).slice(0, 120)
    if (isColor(q.background) && q.background) p.background = q.background
    if (q.fps) p.fps = clamp(num(q.fps, 'fps'), 1, 120)
    if (q.ducking !== undefined) p.duck = clamp(num(q.ducking, 'ducking'), 0, 1)
    const f = FORMATS.find(f => f.id === q.format), w = f?.w ?? q.width, h = f?.h ?? q.height
    if (w && h) resizeProject(p, clamp(Math.round(num(w, 'width')), 16, 7680), clamp(Math.round(num(h, 'height')), 16, 7680))
    return true
  },
  set_marks: (p, q) => {
    if (p.kind === 'image') throw new Error('An image project has no time to mark')
    if (!Array.isArray(q.times)) throw new Error('times must be a list of seconds')
    const times = q.times.slice(0, 500).map((t: unknown) => num(t, 'time'))
    p.marks = []; for (const t of times) addMark(p, t)
    return p.marks.map(m => m.t)
  },
  highlight_cut: (p, q) => {
    const main = p.tracks.find(t => t.id === q.main) ?? mainTrack(p), others = otherTracks(p).filter(t => t !== main), ranges = highlightRanges(p, num(q.before ?? 4, 'before'), num(q.after ?? 2, 'after'))
    if (!p.marks?.length) throw new Error('There are no marks. Call set_marks first')
    if (!main || main.locked) throw new Error('Every layer with clips is locked')
    if (!ranges.length) throw new Error('Nothing would be left')
    if (others.length && q.tracks === undefined) throw new Error(`Other layers have clips too: ${others.map(t => `${t.name} (${t.id}, ${t.kind}, ${t.clips.length} clips)`).join(', ')}. Ask the person which ones to cut together with ${main.name}, then pass tracks: "all", or a list of track ids, or [] for none. Layers left out only stop at the new end`)
    const also = q.tracks === 'all' ? others.map(t => t.id) : (Array.isArray(q.tracks) ? q.tracks : []).map(String)
    for (const id of also) { const t = p.tracks.find(t => t.id === id); if (!t) throw new Error(`No track with id "${id}"`); if (t.locked) throw new Error(`Track ${t.name} is locked`) }
    const cut = [main.id, ...also], parts = q.beat ? beatRanges(p, ranges, soundOf(p), cut) : ranges
    if (q.beat && beatsOf(p).length < 2) throw new Error(NO_BEAT)
    return { parts: parts.length, duration: highlightCut(p, parts, cut) }
  },
  cut_on_beat: (p, q) => {
    const every = num(q.every ?? 4, 'every'), given = Array.isArray(q.ids) ? q.ids.map(String) : [], on = given.length ? need(p, given[0]).track.id : q.track
    if (![1, 2, 4, 8].includes(every)) throw new Error('every must be 1, 2, 4 or 8')
    for (const id of given) if (need(p, id).track.id !== on) throw new Error('The clips must be on one layer')
    const target = given.length ? { track: p.tracks.find(t => t.id === on)!, ids: given } : cutTarget(p, [], on)
    if (!target || (q.track && target.track.id !== on)) throw new Error('There is no unlocked picture layer with clips to cut')
    if (target.track.locked) throw new Error(`Track ${target.track.name} is locked`)
    if (target.track.kind !== 'visual') throw new Error('Pass clips of a picture layer. The music keeps its place')
    const beats = beatsOf(p, target.ids)
    if (beats.length < 2) throw new Error(NO_BEAT)
    const r = cutOnBeat(p, target.ids, beats, { every, even: q.lengths !== 'near' }, c => getAsset(c.asset)?.duration)
    return { track: target.track.id, clips: r.clips, endOnABeat: r.onBeat, tooShort: r.short }
  },
  add_captions: (p, q) => {
    const list = q.srt ? parseSrt(String(q.srt)) : (q.captions ?? []).map((c: P) => ({ start: num(c.start, 'start'), end: num(c.end, 'end'), text: String(c.text) }))
    if (!list.length) throw new Error('No captions found')
    const u = Math.min(p.width, p.height) / 1080, track = addTrack(p, 'visual', 'CC')
    return inLine(list as { start: number; end: number; text: string }[]).map(l => insertClip(p, patchClip(newClip('text', p, { name: l.text.slice(0, 40) }), {
      start: l.start, duration: l.end - l.start, w: p.width * 0.86, y: p.height * (p.height > p.width ? 0.68 : 0.86),
      ...q.style, text: { text: l.text, font: 'Saira', size: 58 * u, weight: 800, upper: false, strokeWidth: 8 * u, lineHeight: 1.1, ...q.style?.text },
    }), track.id).id)
  },
  ...CAPTION_OPS,
}

/** Steps that need the beat wait until the music was heard. */
const onBeat = (op: unknown, q: P) => op === 'cut_on_beat' || (op === 'highlight_cut' && !!q.beat)
async function hearSteps(p: Project, ops: P[]) { for (const o of ops) if (typeof o.asset === 'string' && getAsset(o.asset)?.type === 'audio') await listen(o.asset).catch(() => {}); await ready(p) }
const beatList = (l: { t: number; strong: boolean }[], q: P) => { const from = Number(q.from ?? 0), in_ = l.filter(b => b.t >= from && b.t <= Number(q.to ?? Infinity)), some = in_.slice(0, 400); return { total: l.length, beats: round(some.map(b => b.t)), strong: round(some.filter(b => b.strong).map(b => b.t)), ...(in_.length > some.length && { more: `Call again with from: ${round(in_[some.length].t)}` }) } }

const COMMANDS: Record<string, (q: P, ctx: RunCtx) => unknown> = {
  status: () => { const s = useEditor.getState(); return { app: 'Starvault Video Creator', project: s.project && { id: s.project.id, name: s.project.name, kind: s.project.kind, duration: round(projectDuration(s.project)) }, playhead: round(usePlayback.getState().t), selection: s.selection, saved: s.save, kitAssets: useLibrary.getState().kit.length, importedMedia: useLibrary.getState().user.length } },
  list_formats: () => FORMATS.map(({ id, name, w, h, kind, use }) => ({ id, name, width: w, height: h, kind, use })),
  list_templates: async () => [...TEMPLATES.map(t => ({ id: t.id, name: t.name, about: t.about, for: t.for, duration: t.dur, params: t.params.map(p => ({ key: p.key, what: p.name, type: p.type, default: p.def, ...(p.options && { options: p.options.map(o => o[0]) }) })) })), ...(await mineForAgents())],
  save_scene: saveFromAgent,
  list_videos: () => VIDEOS.map(v => ({ id: v.id, name: v.name, about: v.about, startsWith: v.samples ? 'official clips' : 'empty places', values: v.fields.map(f => ({ key: f.key, what: f.name, type: f.type, default: f.def, ...(f.opt && { optional: true }), ...(f.type === 'subject' && { write: 'hero:<id> or item:<id>' }), ...(f.options && { options: f.options.map(o => o[0]) }) })) })),
  make_video: async q => {
    const o = { values: q.values ?? {}, lang: q.lang === 'pt' ? 'pt' as const : 'en' as const, samples: typeof q.samples === 'boolean' ? q.samples : undefined, music: q.music !== false }
    if (q.into === 'open') {
      current()
      const { ids, start } = addVideo(String(q.video), o, q.at === undefined ? undefined : num(q.at, 'at')), p = current()
      return { added: ids.length, start: round(start), duration: round(projectDuration(p)), emptyPlaces: emptySlots(p).length, footagePlaces: places(p) }
    }
    const f = FORMATS.find(f => f.id === (q.format ?? 'landscape') && f.kind === 'video')
    if (!f) throw new Error(`format must be one of ${FORMATS.filter(f => f.kind === 'video').map(f => f.id).join(', ')}`)
    const p = await makeVideo(String(q.video), { width: f.w, height: f.h }, o, q.name ? String(q.name) : '')
    await COMMANDS.open_project({ id: p.id }, {})
    return { id: p.id, name: p.name, width: p.width, height: p.height, duration: round(projectDuration(p)), emptyPlaces: emptySlots(p).length, footagePlaces: places(p) }
  },
  calculator_builds: q => {
    const list = calculatorBuilds(q.text ? String(q.text) : undefined)
    return { builds: list.map(s => ({ id: s.id, kind: s.kind, name: s.name, ...(s.at && { saved: new Date(s.at).toISOString() }), builds: s.builds.map(b => ({ hero: b.hero || null, heroName: b.heroName, level: b.level, price: b.price, items: b.items.map(i => ({ id: i.id, name: i.name, copies: i.copies })), ...(b.missing.length && { notInTheKit: b.missing }) })) })), ...(!list.length && { note: 'The calculator saved no build in this browser. The person can save a build there, or you can pass its JSON in text' }), fromCalculator: plansBrief(calculatorPlans()) }
  },
  add_calculator_build: q => {
    const s = calculatorBuilds(q.text ? String(q.text) : undefined).find(x => x.id === q.id), b = s?.builds[q.side ?? 0]; current()
    if (!s) throw new Error(`No saved build with id "${q.id}". Call calculator_builds`)
    if (q.as === 'versus') { const v = versusParams(s); if (!v) throw new Error('Only a duel between two heroes of the kit can be a versus'); return COMMANDS.apply_template({ template: 'versus', start: q.start, params: v }, {}) }
    if (!b?.items.length) throw new Error('That side has no items of the kit')
    if (!b.hero && !q.hero) throw new Error('The calculator did not say which hero this is. Pass hero')
    return { ...(COMMANDS.apply_template({ template: 'build', start: q.start, params: buildParams(b, q.title ? String(q.title) : s.name || 'My build', q.hero ?? b.hero) }, {}) as P), leftOut: [...b.missing, ...shownItems(b).left.map(i => i.name)] }
  },
  list_heroes: () => useLibrary.getState().heroes.map(h => ({ ...h, assets: useLibrary.getState().kit.filter(a => a.heroes.includes(h.id)).length })),
  search_assets: q => {
    const { kit, user } = useLibrary.getState(), all = searchAssets([...user, ...kit], { query: q.query, type: q.type, cat: q.category, hero: q.hero }), from = q.offset ?? 0, n = clamp(q.limit ?? 30, 1, 100)
    return { total: all.length, offset: from, categories: [...new Set([...user, ...kit].map(a => a.cat))], assets: all.slice(from, from + n).map(brief) }
  },
  list_projects: async () => { await flush(); return (await db.projects()).map(r => r.project).sort((a, b) => b.updated - a.updated).map(p => ({ id: p.id, name: p.name, kind: p.kind, width: p.width, height: p.height, duration: round(projectDuration(p)), updated: new Date(p.updated).toISOString() })) },
  create_project: async q => {
    const f = FORMATS.find(f => f.id === (q.format ?? 'landscape'))
    if (!f) throw new Error(`Unknown format "${q.format}"`)
    const p = await createProject({ name: String(q.name ?? f.name).slice(0, 120), kind: q.kind === 'image' || q.kind === 'video' ? q.kind : f.kind, width: clamp(Math.round(q.width ?? f.w), 16, 7680), height: clamp(Math.round(q.height ?? f.h), 16, 7680), fps: clamp(q.fps ?? 30, 1, 120) })
    return COMMANDS.open_project({ id: p.id }, {})
  },
  open_project: async q => {
    const r = await openProject(String(q.id), !!q.takeover)
    if (r === 'missing') throw new Error(`No project with id "${q.id}"`)
    if (r === 'busy') throw new Error('That project is open in another tab. Pass takeover: true to move it here')
    location.hash = `#/edit/${q.id}`
    return describe(current())
  },
  make_formats: async q => {
    const { p, made } = await makeFormats(await sourceProject(q.project), q.formats, q.footage === 'crop' ? 'crop' : 'whole')
    return { from: p.id, projects: made.map(m => ({ id: m.id, name: m.name, width: m.width, height: m.height })), note: 'The original is unchanged and still open. Use open_project to look at a copy' }
  },
  translate_project: async q => {
    if (q.to !== 'en' && q.to !== 'pt') throw new Error('to must be en or pt')
    const { project: p, changed, left } = await makeLanguage(await sourceProject(q.project), q.to)
    return { id: p.id, name: p.name, textsChanged: changed, leftToTranslate: left, note: 'Texts the person wrote are not translated. Open the copy with open_project and change each text in leftToTranslate with update_clip' }
  },
  get_project: () => describe(current()),
  get_captions: (q, ctx) => CAPTION_COMMANDS.get_captions(current(), q, ctx),
  transcribe: (q, ctx) => CAPTION_COMMANDS.transcribe(current(), q, ctx),
  get_board: () => round(listBoards(current())),
  get_clip: q => { const p = current(), { clip, track } = need(p, q.id); return { track: track.id, ...(round(clip) as P) } },
  ...Object.fromEntries(Object.entries(OPS).map(([name, fn]) => [name, async (q: P) => {
    if (onBeat(name, q)) await ready(current())
    if (name === 'apply_template') await readyMine(q.template)
    const r = change(p => fn(p, q)), p = current(), ids = [r].flat().filter((x): x is string => typeof x === 'string' && !!findClip(p, x))
    if (name === 'add_clip' || name === 'apply_template' || name === 'add_arrow') select(ids)
    return ids.length ? { clips: ids.map(id => { const f = findClip(p, id)!; return { track: f.track.id, ...compactClip(f.clip, p) } }) } : { ok: true, result: r, duration: round(projectDuration(p)) }
  }])),
  edit: async q => {
    if (!Array.isArray(q.ops) || !q.ops.length) throw new Error('ops must be a list')
    if (q.ops.some((o: P) => onBeat(o.op, o))) await hearSteps(current(), q.ops)
    for (const o of q.ops as P[]) if (o.op === 'apply_template') await readyMine(o.template)
    const refs: Record<string, string> = {}, swap = (v: unknown): unknown => (typeof v === 'string' && v.startsWith('$') ? refs[v.slice(1)] ?? v : Array.isArray(v) ? v.map(swap) : v)
    // all or nothing: a failing step throws inside the recipe, so the project never changes
    const results = change(p => q.ops.map((raw: P, i: number) => {
      const fn = OPS[raw.op]
      if (!fn) throw new Error(`Step ${i + 1}: unknown op "${raw.op}". Use one of ${Object.keys(OPS).join(', ')}`)
      try {
        const r = fn(p, { ...raw, id: swap(raw.id), ids: swap(raw.ids), track: swap(raw.track) })
        if (raw.as && [r].flat().length) refs[raw.as] = String([r].flat()[0])
        return r
      } catch (e) { throw new Error(`Step ${i + 1} (${raw.op}): ${(e as Error).message}. Nothing was changed`) }
    }))
    return { results, duration: round(projectDuration(current())) }
  },
  get_beats: async q => {
    const p = current(), f = q.clip ? need(p, q.clip) : undefined, ref = f?.clip.asset ?? q.asset
    if (!ref) { await ready(p); const all = beatsOf(p); if (!all.length) throw new Error(NO_BEAT); return { ...beatList(all, q), note: 'Timeline seconds, from the sound that leads the beat' } }
    const a = getAsset(String(ref))
    if (!a) throw new Error(`Unknown asset "${ref}". Use search_assets to find one`)
    const h = await listen(String(ref)), own = p.tempo?.[String(ref)], g = gridOf(h, own), guess = gridOf(h, undefined, true)
    if (!g) return { beat: false, ...(guess && own?.bpm !== 0 && { guess: round(guess.bpm), certainty: round(h.beat.sure) }), note: own?.bpm === 0 ? 'The person turned the beat of this sound off' : 'No clear beat. If it is music and you know its tempo, use set_tempo' }
    const dur = a.duration ?? h.duration, list = f ? clipBeats(f.clip, g, dur) : g.times.map((t, i) => ({ t, strong: (i - g.bar) % 4 === 0 }))
    return { beat: true, bpm: round(g.bpm), ...(f && f.clip.speed !== 1 && { bpmOnTheTimeline: round(g.bpm * f.clip.speed) }), certainty: round(h.beat.sure), steady: g.steady, setByHand: g.mine, ...beatList(list, q), note: f ? 'Timeline seconds' : 'Seconds of the file' }
  },
  set_tempo: async q => {
    const p = current(), ref = String(q.clip ? need(p, q.clip).clip.asset : q.asset), a = getAsset(ref)
    if (!a || a.type === 'image') throw new Error('Give a clip with sound, or the asset of a sound or video')
    const h = await listen(ref)
    if (q.reset) { change(d => setTempo(d, ref, undefined)); return { ok: true } }
    if (q.bpm === 0) { change(d => setTempo(d, ref, { bpm: 0, at: 0 })); return { ok: true, beat: false } }
    const now = gridOf(h, p.tempo?.[ref], true), bpm = clamp(num(q.bpm ?? now?.bpm, 'bpm'), MIN_BPM, MAX_BPM), t = q.at === undefined ? await fit(h, bpm, now?.at, 0.006) : { bpm, at: num(q.at, 'at') }
    const at = t.at < 0 ? t.at + Math.ceil((-t.at * t.bpm) / 240) * (240 / t.bpm) : t.at
    change(d => setTempo(d, ref, { bpm: t.bpm, at }))
    return { bpm: round(t.bpm), at: round(at), note: q.at === undefined ? 'Placed where the music hits hardest' : 'at is a strong beat' }
  },
  publish_draft: q => {
    const given = (['title', 'description', 'chapters', 'tags'] as const).filter(k => typeof q[k] === 'string'), lang = q.lang === 'pt' || q.lang === 'en' ? (q.lang as Post['lang']) : undefined
    if (q.reset || given.length || lang) change(p => { if (q.reset) delete p.post; if (lang) setPost(p, 'lang', lang); for (const k of given) setPost(p, k, q[k].slice(0, 10000)) })
    const p = current(), { kit, heroes } = useLibrary.getState(), lib = { assets: kit, heroes, find: getAsset }, d = draftPost(p, lib), { notes, networks } = checkPost(p, lib, d)
    return { title: d.title, description: d.description, chapters: d.chapters, tags: d.tags, lang: d.lang, otherTitles: d.titles.filter(t => t !== d.title), writtenByHand: Object.keys(p.post ?? {}).filter(k => k !== 'lang'), problems: [...notes, ...chapterProblems(d.chapters, projectDuration(p), 'en')], networks: networks.map(({ name, ok, notes }) => ({ name, ok, ...(notes.length && { notes }) })) }
  },
  undo: () => { current(); undo(); return { ok: true } },
  redo: () => { current(); redo(); return { ok: true } },
  select: q => { const p = current(); (q.ids ?? []).forEach((id: string) => need(p, id)); select(q.ids ?? []); return { ok: true } },
  seek: q => { current(); seek(num(q.time, 'time')); return { playhead: usePlayback.getState().t } },
  get_brand: () => brandNow(),
  set_brand: q => {
    const was = useBrand.getState(), next = readBrand({ ...was, ...q })
    for (const k of ['color', 'color2'] as const) if (q[k] && !next[k]) throw new Error(`${k} must be a colour like #7a2bff, or "" for none`)
    if (q.logo && (!next.logo || getAsset(next.logo)?.type !== 'image')) throw new Error(`"${q.logo}" is not an imported image. Use import_media first and pass its asset`)
    if (q.apply) current()
    saveBrand(next)
    return { ...brandNow(), ...(q.apply && { scenesChanged: change(brandProject).length }) }
  },
  asset_preview: async q => {
    const a = getAsset(q.asset)
    if (!a) throw new Error(`Unknown asset "${q.asset}"`)
    if (a.type === 'audio') throw new Error('Sounds have no picture')
    const bmp = await createImageBitmap(await fetch(a.strip ?? a.src).then(r => r.blob())), k = Math.min(1, (a.strip ? 1600 : 900) / Math.max(bmp.width, bmp.height)), c = new OffscreenCanvas(bmp.width * k, bmp.height * k), x = c.getContext('2d')!
    x.fillStyle = '#4a3a78'; x.fillRect(0, 0, c.width, c.height); x.drawImage(bmp, 0, 0, c.width, c.height)
    return { blob: await c.convertToBlob({ type: 'image/jpeg', quality: 0.85 }), asset: brief(a) }
  },
  import_media: async (q, ctx) => {
    if (!ctx.fetchFile) throw new Error('import_media needs the MCP server')
    return brief(await importMedia(await ctx.fetchFile(String(q.file)), String(q.name)))
  },
  render_frame: async q => {
    const p = current(), n = Array.isArray(q.times) ? q.times.slice(0, 12).map((t: unknown) => num(t, 'time')) : [q.time ?? usePlayback.getState().t]
    const w = clamp(q.width ?? 960, 64, 1600)
    if (n.length === 1) return { blob: await renderStill(p, n[0], { width: Math.min(w, (w / Math.max(p.width, p.height)) * p.width), type: 'image/jpeg', quality: 0.85 }), time: n[0] }
    const cols = Math.ceil(Math.sqrt(n.length * (p.height / p.width) * 1.6)) || 1, cw = Math.floor(w / cols), ch = Math.round((cw * p.height) / p.width), rows = Math.ceil(n.length / cols), sheet = new OffscreenCanvas(cw * cols, (ch + 22) * rows), c = sheet.getContext('2d')!
    c.fillStyle = '#111'; c.fillRect(0, 0, sheet.width, sheet.height); c.font = '15px sans-serif'
    for (const [i, t] of n.entries()) { const b = await createImageBitmap(await renderStill(p, t, { width: cw, type: 'image/jpeg' })), x = (i % cols) * cw, y = Math.floor(i / cols) * (ch + 22); c.drawImage(b, x, y + 22); c.fillStyle = '#fff'; c.fillText(`${t.toFixed(2)} s  (${fmtTime(t, p.fps)})`, x + 6, y + 16) }
    return { blob: await sheet.convertToBlob({ type: 'image/jpeg', quality: 0.85 }), times: n }
  },
  export: async (q, ctx) => {
    const p = current()
    if (['gif', 'apng', 'zip'].includes(q.format)) {
      if (p.kind === 'image') throw new Error('An image has one frame. Export it as png, jpg or webp')
      const o = animOptions(p, q), r = await exportAnimation(p, o, (v, i) => ctx.onProgress?.(v, `${i.frame} of ${i.frames} frames`), ctx.signal)
      return { ...r, name: fileName(p, r.ext), ...(o.bytes && r.blob.size >= o.bytes && { note: `Larger than the ${o.bytes} bytes asked for. Export a shorter part` }) }
    }
    if (p.kind === 'image' || ['png', 'jpg', 'webp'].includes(q.format)) {
      const ext = q.format === 'jpg' ? 'jpg' : q.format === 'webp' ? 'webp' : 'png'
      return { blob: await renderStill(p, q.time ?? 0, { width: q.width, type: ext === 'jpg' ? 'image/jpeg' : `image/${ext}` as 'image/png', transparent: !!q.transparent }), ext, name: fileName(p, ext) }
    }
    const o: ExportOptions = { height: q.height, fps: q.fps, format: q.format === 'webm' ? 'webm' : 'mp4', quality: ['draft', 'standard', 'high'].includes(q.quality) ? q.quality : 'standard', from: q.from, to: q.to, transparent: !!q.transparent }
    if (o.transparent && o.format !== 'webm') throw new Error('Only webm keeps a transparent background in a video. gif, apng and zip do too')
    const r = await exportVideo(p, o, (v, i) => ctx.onProgress?.(v, `${i.frame} of ${i.frames} frames`), ctx.signal)
    return { ...r, name: fileName(p, r.ext) }
  },
}
export const commandNames = Object.keys(COMMANDS)

let queue: Promise<unknown> = Promise.resolve()
/** Commands run one at a time, in order. */
export function run(method: string, params: P = {}, ctx: RunCtx = {}): Promise<unknown> {
  const job = queue.then(async () => {
    await loadLibrary()
    const fn = Object.hasOwn(COMMANDS, method) ? COMMANDS[method] : undefined
    if (!fn) throw new Error(`Unknown command "${method}"`)
    return fn(params ?? {}, ctx)
  })
  queue = job.catch(() => {})
  return job
}
