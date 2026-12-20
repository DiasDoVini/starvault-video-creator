// The tactical board: a panel with the heroes and the steps, and drawing right on the preview.
import { useEffect, useMemo, useRef, useState } from 'react'
import { create } from 'zustand'
import { player } from '../engine/player'
import { tr } from '../i18n'
import { LIMITS, addLabel, addLine, addStep, addToken, addZone, moveToken, placeOf, removeStep, removeThing } from '../model/board'
import { distance, simplify, type Pt } from '../model/route'
import { COLORS, MAP, boardLength, createBoard, findBoard, frameFor, stepShown, toCanvas, toMap, updateBoard, type Change, type Found } from '../model/tactics'
import type { Board, Project, Side } from '../model/types'
import { edit, endMerge, select, useEditor, usePlayback } from '../store/editor'
import { getAsset, importMedia, refOf, useLibrary } from '../store/library'
import { Trace, straight } from './Route'
import { drag } from './act'
import { boxOf } from './arrange'
import { Check, Icon, IconButton, Num, Range, Section, oops, toast } from './bits'
import { useTwoFingers } from './fingers'
import { isPhone, useTouch } from './screen'
import { fitView, look, setMulti, useView } from './view'

type Tool = 'move' | 'arrow' | 'route' | 'zone' | 'label'
interface State { /** The board that is open, or nothing. */ group: string; step: number; tool: Tool; side: Side; pick: string }
const CLOSED: State = { group: '', step: 0, tool: 'move', side: 'chaos', pick: '' }
export const useTactics = create<State>(() => CLOSED)
const get = useTactics.getState, set = (s: Partial<State>) => useTactics.setState(s)
const project = () => useEditor.getState().project
useEditor.subscribe((s, o) => { if (s.project?.id !== o.project?.id) useTactics.setState(CLOSED) })

const sides = (): [Side, string][] => [['chaos', tr('Chaos', 'Caos')], ['order', tr('Order', 'Ordem')], ['neutral', tr('Neutral', 'Neutro')]]
const tools = (): [Tool, string, string, string][] => [
  ['move', 'hand', tr('Move', 'Mover'), tr('Drag a hero or an arrow. Tap something to change it.', 'Arraste um herói ou uma seta. Toque em algo para alterar.')],
  ['arrow', 'arrow', tr('Arrow', 'Seta'), tr('Drag from a hero to make them walk there, or from anywhere else for a plain arrow.', 'Arraste a partir de um herói para ele andar até lá, ou de outro lugar para uma seta simples.')],
  ['route', 'route', tr('Route', 'Rota'), tr('Draw the way by hand. Start on a hero to make them walk along it.', 'Desenhe o caminho à mão. Comece em um herói para ele andar por ele.')],
  ['zone', 'zone', tr('Zone', 'Zona'), tr('Drag across the area you want to mark.', 'Arraste sobre a área que quer marcar.')],
  ['label', 'text', tr('Label', 'Rótulo'), tr('Tap where the word goes.', 'Toque onde a palavra deve ficar.')],
]

/* ---------- actions ---------- */
/** The preview goes to a moment where all of a step can be seen. */
function showStep(step = get().step) {
  const p = project(), f = p && findBoard(p, get().group)
  if (!p || !f) return
  player.pause(); player.jump(p.kind === 'image' ? 0 : f.start + stepShown(f.board, Math.min(step, f.board.steps.length - 1)))
}
function change(fn: (b: Board) => void, merge = '', base?: Project, more: Omit<Change, 'board'> = {}) {
  if (!merge) endMerge()
  edit(d => { const f = findBoard(d, get().group); if (f) { fn(f.board); updateBoard(d, f.group, { board: f.board, ...more }) } }, merge, base)
  if (!merge) endMerge()
}
const goStep = (step: number) => { set({ step, pick: '' }); showStep(step) }
/** On a phone the map fills the preview, because there it is small and a finger is big. */
function frameMap() {
  const p = project(), f = p && findBoard(p, get().group), { room } = useView.getState()
  if (!p || !f || !isPhone()) { fitView(); return }
  const k = room.w / p.width, z = Math.max(1, Math.min(room.W / (f.rect.w * f.rect.s * k), room.H / (f.rect.h * f.rect.s * k)) * 0.97)
  look({ z, x: (p.width / 2 - f.rect.x) * k * z, y: (p.height / 2 - f.rect.y) * k * z })
}
/** Opens the board of these clips, or a new one at the playhead. */
export function openBoard(group?: string) {
  if (!project()) return
  let g = group ?? ''
  if (!g) { endMerge(); edit(d => { g = createBoard(d, { start: usePlayback.getState().t }) }); endMerge() }
  setMulti(false); select([]); useTactics.setState({ ...CLOSED, group: g }); showStep(0)
  setTimeout(frameMap, 60) // the panel changes the height of the preview first
}
const closeBoard = () => { useTactics.setState(CLOSED); fitView() }
const full = () => toast(tr('There is no room for more in this step.', 'Não cabe mais nada nesta etapa.'))
const drop = () => { const { pick } = get(); if (pick) { set({ pick: '' }); change(b => removeThing(b, pick)) } }

function useBoard(p: Project): Found | null { const group = useTactics(s => s.group); return useMemo(() => findBoard(p, group), [p, group]) }
/** What is picked. */
function picked(b: Board, id: string) {
  const token = b.tokens.find(t => t.id === id); if (token) return { kind: 'token' as const, it: token }
  for (const s of b.steps) { const l = s.lines.find(x => x.id === id), z = s.zones.find(x => x.id === id), w = s.labels.find(x => x.id === id); if (l) return { kind: 'line' as const, it: l }; if (z) return { kind: 'zone' as const, it: z }; if (w) return { kind: 'label' as const, it: w } }
}
const typingIn = (t: HTMLElement) => t.matches?.('input:not([type=range]):not([type=checkbox]), textarea, select')

/* ---------- on the preview ---------- */
let serial = 0
const unit = (v: number) => Math.min(1, Math.max(0, v))
export function BoardLayer({ p, k }: { p: Project; k: number }) {
  const f = useBoard(p), { step: at, tool, side, pick } = useTactics(), touch = useTouch(), image = p.kind === 'image', root = useRef<HTMLDivElement>(null), [trace, setTrace] = useState<Pt[]>([]), stop = useRef<(() => void) | undefined>(undefined), two = useTwoFingers(root, stop)
  const shown = usePlayback(s => !s.playing && (image || (!!f && Math.abs(s.t - f.start - stepShown(f.board, Math.min(at, f.board.steps.length - 1))) < 0.05)))
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (typingIn(e.target as HTMLElement) || document.querySelector('dialog[open]')) return
      const { pick, tool } = get(), act = e.key === 'Escape' ? () => (pick ? set({ pick: '' }) : tool !== 'move' ? set({ tool: 'move' }) : closeBoard()) : (e.key === 'Delete' || e.key === 'Backspace') && pick ? drop : undefined
      if (act) { e.preventDefault(); e.stopPropagation(); act() }
    }
    addEventListener('keydown', key, true); return () => removeEventListener('keydown', key, true)
  }, [])
  if (!f) return null
  const { board: b, rect: r } = f, step = Math.min(at, b.steps.length - 1), s = b.steps[step], radius = (b.size * Math.min(r.w, r.h) * r.s) / 2, reach = (touch ? 22 : 10) / k
  /** In a video the heroes are shown where the step ends, in an image where they start. */
  const spot = (id: string) => toCanvas(r, placeOf(b, id, image ? -1 : step)), dist = (a: Pt, q: Pt) => Math.hypot(a[0] - q[0], a[1] - q[1])
  const tokenAt = (q: Pt): { id: string; again: boolean } | undefined => {
    // in an image the tip of the last arrow also stands for the hero
    const tip = image ? b.tokens.find(t => b.steps.slice(0, step + 1).some(x => x.lines.some(l => l.token === t.id)) && dist(toCanvas(r, placeOf(b, t.id, step)), q) < Math.max(radius * 0.6, reach)) : undefined
    if (tip) return { id: tip.id, again: false }
    const t = b.tokens.map(t => ({ t, d: dist(spot(t.id), q) })).filter(x => x.d < Math.max(radius, reach)).sort((x, y) => x.d - y.d)[0]
    return t && { id: t.t.id, again: image }
  }
  const boxed = (id: string, kind: string) => { const c = f.clips.get(`${kind}:${id}`); return c && boxOf(c, 0) }
  const over = (id: string, kind: string, q: Pt) => { const x = boxed(id, kind); return !!x && Math.abs(q[0] - x.x) < Math.max(x.w / 2, reach) && Math.abs(q[1] - x.y) < Math.max(x.h / 2, reach) }
  const steps = image ? b.steps : [s], within = (id: string) => b.steps.findIndex(x => [...x.lines, ...x.zones, ...x.labels].some(y => y.id === id))
  const hit = (q: Pt): string => {
    const t = tokenAt(q); if (t) return t.id
    const word = steps.flatMap(x => x.labels).find(l => over(l.id, 'label', q)); if (word) return word.id
    const line = steps.flatMap(x => x.lines).map(l => { const c = f.clips.get(`line:${l.id}`); return { l, d: c?.shape ? distance(c, (q[0] - c.x) / c.scale, (q[1] - c.y) / c.scale) * c.scale : Infinity } }).sort((x, y) => x.d - y.d)[0]
    if (line && line.d < reach) return line.l.id
    return steps.flatMap(x => x.zones).find(z => over(z.id, 'zone', q))?.id ?? ''
  }
  const point = (e: { clientX: number; clientY: number }): Pt => { const x = root.current!.getBoundingClientRect(); return [(e.clientX - x.left) / k, (e.clientY - x.top) / k] }
  const choose = (id: string) => { const x = within(id); set({ pick: id, ...(id && x >= 0 && x !== step && { step: x }) }) }
  /** Follows one press. `done` is not called when a second finger takes over. */
  const follow = (e: React.PointerEvent, move: (q: Pt, ev: PointerEvent) => void, done: (moved: boolean) => void) => {
    let gone = false
    const end = drag(e, (_x, _y, ev) => move(point(ev), ev), moved => { endMerge(); setTrace([]); if (!gone) done(moved) })
    stop.current = () => { gone = true; end() }
  }
  const carry = (e: React.PointerEvent, id: string, from: Pt) => {
    const base = project()!, key = `board${++serial}`, what = picked(b, id)!, home = what.kind === 'token' ? spot(id) : from
    follow(e, q => {
      const dx = (q[0] - from[0]) / (r.w * r.s), dy = (q[1] - from[1]) / (r.h * r.s)
      change(n => {
        const m = picked(n, id)
        if (m?.kind === 'token') moveToken(n, id, image ? -1 : step, toMap(r, [home[0] + q[0] - from[0], home[1] + q[1] - from[1]]))
        else if (m?.kind === 'line' && what.kind === 'line') { if (!what.it.token) m.it.points = what.it.points.map(([x, y]) => [unit(x + dx), unit(y + dy)]) }
        else if (m && what.kind !== 'line' && m.kind !== 'line') { m.it.x = unit(what.it.x + dx); m.it.y = unit(what.it.y + dy) }
      }, key, base)
    }, () => {})
  }
  const down = (e: React.PointerEvent) => {
    if (two(e) || e.button !== 0) return
    if (!shown) { showStep(); return }
    const q0 = point(e), start = tokenAt(q0)
    if (tool === 'move') { const id = hit(q0); choose(id); if (id) carry(e, id, q0); return }
    if (tool === 'label') {
      follow(e, () => {}, () => {
        const there = hit(q0); if (there && picked(b, there)?.kind === 'label') { choose(there); return }
        let id: string | null = null; change(n => { const [x, y] = toMap(r, q0); id = addLabel(n, step, { side, x, y, text: tr('Here', 'Aqui') }) })
        if (!id) { full(); return }
        set({ pick: id, tool: 'move' }); if (!touch) setTimeout(() => { const el = document.getElementById('board-word') as HTMLInputElement | null; el?.focus(); el?.select() }, 50)
      }); return
    }
    const way = tool !== 'zone' && start, list: Pt[] = [way ? (way.again ? spot(way.id) : toCanvas(r, placeOf(b, way.id, step))) : q0]
    follow(e, (q, ev) => { if (tool === 'route') list.push(q); else list.splice(1, list.length, ev.shiftKey && tool === 'arrow' ? straight(list[0], q) : q); setTrace([...list]) }, moved => {
      if (!moved || Math.max(...list.map(q => dist(list[0], q))) < 14 / k) { choose(hit(q0)); return }
      let id: string | null = null
      change(n => {
        if (tool === 'zone') { const [x1, y1] = toMap(r, q0), [x2, y2] = toMap(r, list[1]); id = addZone(n, step, { side, kind: 'ellipse', x: (x1 + x2) / 2, y: (y1 + y2) / 2, w: Math.max(0.03, Math.abs(x2 - x1)), h: Math.max(0.03, Math.abs(y2 - y1)) }); return }
        const pts = (tool === 'route' ? simplify(list, Math.min(r.w, r.h) * r.s * 0.008) : list).map(q => toMap(r, q))
        id = addLine(n, step, { ...(way && { token: way.id }), side, points: pts, curve: pts.length > 2, dash: false }, !!way && way.again)
      })
      if (id) set({ pick: id }); else full()
    })
  }
  const now = picked(b, pick), css = ([x, y]: Pt) => ({ left: x * k, top: y * k }), ring = now?.kind === 'token' ? spot(now.it.id) : null, frame = now && (now.kind === 'zone' || now.kind === 'label') ? boxed(now.it.id, now.kind) : null
  const pullPoint = (e: React.PointerEvent, i: number) => { const base = project()!, key = `board${++serial}`; follow(e, q => change(n => { const m = picked(n, pick); if (m?.kind === 'line') m.it.points = m.it.points.map((o, x) => (x === i ? toMap(r, q) : o)) }, key, base), () => {}) }
  const pullZone = (e: React.PointerEvent) => { const base = project()!, key = `board${++serial}`; follow(e, q => change(n => { const m = picked(n, pick); if (m?.kind === 'zone') { const [x, y] = toCanvas(r, [m.it.x, m.it.y]); m.it.w = Math.min(1, Math.max(0.03, (Math.abs(q[0] - x) * 2) / (r.w * r.s))); m.it.h = Math.min(1, Math.max(0.03, (Math.abs(q[1] - y) * 2) / (r.h * r.s))) } }, key, base), () => {}) }
  const walker = trace.length && tool !== 'zone' ? b.tokens.find(t => dist(trace[0], toCanvas(r, placeOf(b, t.id, step))) < 1 || dist(trace[0], spot(t.id)) < 1) : undefined, color = COLORS[walker?.side ?? side]
  return <div className={`overlay board-layer ${tool === 'move' ? '' : 'drawing'}`} ref={root} onPointerDown={down}>
    {shown && ring && <i className="ring" style={{ ...css(ring), width: radius * 2 * k + 8, height: radius * 2 * k + 8 }} />}
    {shown && frame && <div className="sel-box" style={{ ...css([frame.x, frame.y]), width: frame.w * k, height: frame.h * k, transform: 'translate(-50%, -50%)' }}>{now!.kind === 'zone' && <i className="h corner" style={{ left: '100%', top: '100%', cursor: 'nwse-resize' }} onPointerDown={pullZone} />}</div>}
    {shown && now?.kind === 'line' && now.it.points.map((q, i) => (now.it.token && !i) || now.it.points.length > 40 ? null : <i key={i} className="h point" style={css(toCanvas(r, q))} onPointerDown={e => pullPoint(e, i)} />)}
    {trace.length > 1 && (tool === 'zone' ? <i className="zone-trace" style={{ left: Math.min(trace[0][0], trace[1][0]) * k, top: Math.min(trace[0][1], trace[1][1]) * k, width: Math.abs(trace[1][0] - trace[0][0]) * k, height: Math.abs(trace[1][1] - trace[0][1]) * k, borderColor: color }} /> : <Trace pts={trace} k={k} color={color} />)}
  </div>
}

/* ---------- the panel ---------- */
export function TacticsPanel({ p }: { p: Project }) {
  const f = useBoard(p), st = useTactics(), { kit, heroes } = useLibrary(), playing = usePlayback(s => s.playing), file = useRef<HTMLInputElement>(null), image = p.kind === 'image'
  // the board can go away by undo, by an agent or on the timeline
  useEffect(() => { if (!f) closeBoard() }, [!f]) // eslint-disable-line
  const count = f?.board.steps.length ?? 0, times = f ? `${f.start} ${f.board.steps.map(s => s.dur).join()}` : ''
  useEffect(() => { if (count && get().step >= count) goStep(count - 1) }, [count])
  useEffect(() => { if (!usePlayback.getState().playing) showStep() }, [times]) // a longer step ends later
  if (!f) return null
  const b = f.board, step = Math.min(st.step, count - 1), s = b.steps[step], now = picked(b, st.pick), side = now ? now.it.side : st.side, hint = tools().find(t => t[0] === st.tool)![3], name = (id?: string) => heroes.find(h => h.id === id)?.name ?? id ?? ''
  const setSide = (v: Side) => { set({ side: v }); const id = now?.kind === 'line' && now.it.token ? now.it.token : st.pick; if (now) change(n => { const m = picked(n, id); if (m) m.it.side = v }) }
  const tap = (hero: string) => {
    const there = b.tokens.find(t => t.hero === hero && t.side === side)
    if (there) { set({ pick: there.id, tool: 'move' }); return }
    let id: string | null = null; change(n => { id = addToken(n, hero, side) })
    if (id) set({ pick: '', side, tool: 'move' }); else toast(tr(`A board holds ${LIMITS.tokens} heroes.`, `Uma prancheta comporta ${LIMITS.tokens} heróis.`))
  }
  const use = async (pic?: File) => {
    try {
      const a = pic ? await importMedia(pic, pic.name) : getAsset(MAP)
      if (a?.type !== 'image') throw new Error(tr('Choose a picture', 'Escolha uma imagem'))
      change(() => {}, '', undefined, { asset: refOf(a), rect: frameFor(p, a.w && a.h ? a.w / a.h : 1) })
    } catch (e) { oops(e) }
  }
  const play = () => {
    if (playing) { showStep(); return }
    fitView(); player.jump(f.start); player.play()
    // it stops where the board ends, and the step that was open is shown again
    const off = usePlayback.subscribe(x => { const g = project(), q = g && findBoard(g, get().group); if (x.playing && q && x.t < q.start + boardLength(q.board) - 0.05) return; off(); if (q) setTimeout(() => { if (get().group) { showStep(); frameMap() } }, 0) })
  }
  return <section className="tactics" aria-label={tr('Tactical board', 'Prancheta tática')}>
    <header><h2>{tr('Tactical board', 'Prancheta tática')}</h2><span className="spacer" />{!image && <button type="button" className="btn small" onClick={play}><Icon name={playing ? 'pause' : 'play'} size={15} />{playing ? tr('Stop', 'Parar') : tr('Play it', 'Ver')}</button>}<button type="button" className="btn small primary" onClick={closeBoard}>{tr('Done', 'Pronto')}</button></header>
    <div className="board-steps chips" role="group" aria-label={tr('Steps', 'Etapas')}>{b.steps.map((x, i) => <button type="button" key={x.id} aria-pressed={i === step} aria-label={tr(`Step ${i + 1}`, `Etapa ${i + 1}`)} onClick={() => goStep(i)}>{i + 1}</button>)}
      {count < LIMITS.steps && <button type="button" onClick={() => { change(n => { addStep(n, step) }); goStep(step + 1) }}>{tr('Add step', 'Nova etapa')}</button>}</div>
    <div className={`board-step ${image ? 'still' : ''}`}><input value={s.text} maxLength={120} placeholder={tr('What happens in this step?', 'O que acontece nesta etapa?')} aria-label={tr(`Words of step ${step + 1}`, `Texto da etapa ${step + 1}`)} onChange={e => { const v = e.target.value; change(n => { n.steps[step].text = v }, `words${s.id}`) }} onBlur={endMerge} />
      {!image && <Num label={tr('Seconds', 'Segundos')} value={s.dur} step={0.5} digits={1} min={0.5} max={60} onChange={v => change(n => { n.steps[step].dur = v }, `dur${s.id}`)} onEnd={endMerge} />}
      {count > 1 && <IconButton icon="trash" label={tr(`Delete step ${step + 1}`, `Excluir a etapa ${step + 1}`)} onClick={() => { change(n => { removeStep(n, step) }); goStep(Math.max(0, step - 1)) }} />}</div>
    <div className="board-tools" role="group" aria-label={tr('Tools', 'Ferramentas')}>{tools().map(([id, icon, text]) => <button type="button" key={id} aria-pressed={st.tool === id} onClick={() => { set({ tool: id, ...(id !== 'move' && { pick: '' }) }); if (!playing) showStep() }}><Icon name={icon} size={19} /><span>{text}</span></button>)}</div>
    <div className="seg board-sides" role="group" aria-label={tr('Side', 'Lado')}>{sides().map(([id, text]) => <button type="button" key={id} aria-pressed={side === id} style={{ ['--side' as string]: COLORS[id] }} onClick={() => setSide(id)}><i />{text}</button>)}</div>
    {now ? <div className="board-pick">
      <strong>{now.kind === 'token' ? name(now.it.hero) : now.kind === 'line' ? (now.it.token ? tr(`Route of ${name(b.tokens.find(t => t.id === now.it.token)?.hero)}`, `Rota de ${name(b.tokens.find(t => t.id === now.it.token)?.hero)}`) : tr('Arrow', 'Seta')) : now.kind === 'zone' ? tr('Zone', 'Zona') : tr('Label', 'Rótulo')}</strong>
      <span className="spacer" /><button type="button" className="btn small" onClick={drop}><Icon name="trash" size={15} />{tr('Delete', 'Excluir')}</button>
      {now.kind === 'line' && <div className="row"><Check label={tr('Curved', 'Curva')} value={now.it.curve} onChange={v => change(n => { const m = picked(n, st.pick); if (m?.kind === 'line') m.it.curve = v })} /><Check label={tr('Dashed', 'Tracejada')} value={now.it.dash} onChange={v => change(n => { const m = picked(n, st.pick); if (m?.kind === 'line') m.it.dash = v })} /></div>}
      {now.kind === 'zone' && <div className="row"><Check label={tr('Rectangle', 'Retângulo')} value={now.it.kind === 'rect'} onChange={v => change(n => { const m = picked(n, st.pick); if (m?.kind === 'zone') m.it.kind = v ? 'rect' : 'ellipse' })} /></div>}
      {now.kind === 'label' && <Word key={now.it.id} text={now.it.text} put={v => change(n => { const m = picked(n, st.pick); if (m?.kind === 'label') m.it.text = v }, `label${st.pick}`)} />}
    </div> : <p className="hint">{!b.tokens.length && st.tool === 'move' ? tr('Choose a side and tap the heroes to put them on the map.', 'Escolha um lado e toque nos heróis para colocá-los no mapa.') : hint}</p>}
    <div className="hero-row">{heroes.map(h => <button type="button" key={h.id} aria-pressed={b.tokens.some(t => t.hero === h.id && t.side === side)} title={h.name} aria-label={tr(`Put ${h.name} on the map`, `Colocar ${h.name} no mapa`)} style={{ ['--accent' as string]: COLORS[side] }} onClick={() => tap(h.id)}><img src={kit.find(a => a.id === `portrait-${h.id}`)?.thumb} alt="" loading="lazy" /></button>)}</div>
    <Section title={tr('Map and look', 'Mapa e aparência')} open={false}>
      <div className="row"><button type="button" className="btn small" onClick={() => file.current?.click()}>{tr('Use my own picture', 'Usar minha imagem')}</button>{f.map.asset !== MAP && <button type="button" className="btn small" onClick={() => void use()}>{tr('Official map', 'Mapa oficial')}</button>}<button type="button" className="btn small" onClick={() => change(() => {}, '', undefined, { rect: frameFor(p, f.rect.w / f.rect.h) })}>{tr('Fit to the frame', 'Encaixar na tela')}</button></div>
      <input ref={file} type="file" hidden accept="image/*" onChange={e => { const x = e.target.files?.[0]; if (x) void use(x); e.target.value = '' }} />
      <Range label={tr('Portrait size', 'Tamanho dos retratos')} min={0.03} max={0.2} step={0.005} value={b.size} show={v => `${(v * 100).toFixed(1)}%`} onChange={v => change(n => { n.size = v }, 'bsize')} onEnd={endMerge} />
      {!image && <Check label={tr('Keep the arrows of earlier steps, faded', 'Manter as setas das etapas anteriores, apagadas')} value={b.keep} onChange={v => change(n => { n.keep = v })} />}
    </Section>
  </section>
}
/** A label needs at least one letter, so the field may be empty only while it is being typed in. */
function Word({ text, put }: { text: string; put: (v: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  return <input id="board-word" value={draft ?? text} maxLength={60} aria-label={tr('Text', 'Texto')} onChange={e => { setDraft(e.target.value); if (e.target.value.trim()) put(e.target.value) }} onBlur={() => { setDraft(null); endMerge() }} />
}
