import { useEffect, useRef, useState, type ReactNode } from 'react'
import { create } from 'zustand'
import { tr } from '../i18n'
import { isColor } from '../model/ops'

const PATHS: Record<string, string> = {
  caption: 'M3.5 5h17v14h-17zM7 12h4M13.5 12H17M7 15.5h6M15.500 15.5H17', join: 'M4 5v14M20 5v14M7 12h3.5M17 12h-3.5M8.5 9.5 11 12l-2.5 2.5M15.5 9.5 13 12l2.5 2.5',
  several: 'M4 8V4h4M16 4h4v4M8 20H4v-4M20 14v6h-6M8 12l3 3 5-6', minus: 'M5 12h14', alignLeft: 'M4 4v16M8 6h11v4H8zM8 14h7v4H8z', alignCenter: 'M12 3v3M12 10v4M12 18v3M5 6h14v4H5zM8 14h8v4H8z', alignRight: 'M20 4v16M5 6h11v4H5zM9 14h7v4H9z',
  alignTop: 'M4 4h16M6 8h4v11H6zM14 8h4v7h-4z', alignMiddle: 'M3 12h3M10 12h4M18 12h3M6 5h4v14H6zM14 8h4v8h-4z', alignBottom: 'M4 20h16M6 5h4v11H6zM14 9h4v7h-4z', spreadX: 'M4 4v16M20 4v16M9.5 7h5v10h-5z', spreadY: 'M4 4h16M4 20h16M7 9.5h10v5H7z',
  play: 'M7 4.5v15l12-7.5z', pause: 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z', start: 'M6 5h2.5v14H6zM19 5v14L9.5 12z', undo: 'M9 5 4 10l5 5M4.5 10H14a5 5 0 0 1 0 10h-3', redo: 'm15 5 5 5-5 5M19.5 10H10a5 5 0 0 0 0 10h3',
  cut: 'M12 3v18M8 7 4 12l4 5M16 7l4 5-4 5', trash: 'M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10 11v5M14 11v5', copy: 'M8 8h12v12H8zM4 16V4h12', plus: 'M12 5v14M5 12h14', eye: 'M2 12s4-6.5 10-6.5S22 12 22 12s-4 6.5-10 6.5S2 12 2 12zM12 9.2a2.8 2.8 0 1 1 0 5.6 2.8 2.8 0 0 1 0-5.6z',
  eyeoff: 'M3 3l18 18M10 5.8c.6-.2 1.300-.3 2-.3 6 0 10 6.500 10 6.500a17 17 0 0 1-3 3.500M6 7.500A17 17 0 0 0 2 12s4 6.500 10 6.500c1.500 0 2.800-.4 4-1', sound: 'M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11', mute: 'M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM16 10l5 5M21 10l-5 5',
  lock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3', unlock: 'M6 11h12v9H6zM8.500 11V7.500a3.500 3.500 0 0 1 6.800-1', up: 'm6 14 6-6 6 6', down: 'm6 10 6 6 6-6', back: 'M19 12H5M11 6l-6 6 6 6', search: 'M10.500 4a6.500 6.500 0 1 1 0 13 6.500 6.500 0 0 1 0-13zM15.500 15.500 20 20', close: 'M6 6l12 12M18 6 6 18', dots: 'M5 12h.01M12 12h.01M19 12h.01',
  grid: 'M3.500 3.500h17v17h-17zM9.200 3.500v17M14.800 3.500v17M3.500 9.200h17M3.500 14.800h17', magnet: 'M5 4v8a7 7 0 0 0 14 0V4h-4v8a3 3 0 0 1-6 0V4zM5 8h4M15 8h4', template: 'M4 4h16v6H4zM4 14h7v6H4zM15 14h5v6h-5z', film: 'M4 5h16v14H4zM8 5v14M16 5v14M4 9.500h4M4 14.500h4M16 9.500h4M16 14.500h4', hero: 'M12 2.500 21.500 12 12 21.500 2.500 12zM12 8a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM8.500 15.500a3.700 3.700 0 0 1 7 0',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 8.500h.01', text: 'M5 6V4.500h14V6M12 4.500v15M9 19.500h6', folder: 'M3.500 6h6l2 2.500h9V19h-17z', download: 'M12 4v11M7 10.500l5 5 5-5M4.500 20h15', upload: 'M12 16V5M7 9.500l5-5 5 5M4.500 20h15', agent: 'M12 3.500 20 8v8l-8 4.500L4 16V8zM9 11v2.500M15 11v2.500', check: 'm5 12.500 4.500 4.500L19 7.500', group: 'M4 4h7v7H4zM13 13h7v7h-7zM11 7.500h5.500V13', camera: 'M4 7.500h4L9.500 5h5L16 7.500h4V19H4zM12 10a3 3 0 1 1 0 6 3 3 0 0 1 0-6z',
  hand: 'M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3', arrow: 'M4.500 19.500 19 5M10 5h9v9', route: 'M4 20c9 1 4-9 9-10 3-.6 4-2 6-5M14.500 5H19.500v5', zone: 'M12 5c5 0 9 3 9 7s-4 7-9 7-9-3-9-7 4-7 9-7zM12 12h.01',
  beat: 'M9 18.5V5.5l10-2v13M9 18.5a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0zM19 16.500a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0z', flag: 'M6 21V4h12l-3 4.500 3 4.500H6', mic: 'M12 3.500a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0v-5a3 3 0 0 1 3-3zM5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3',
  keyPrev: 'M15 5 8 12l7 7', keyNext: 'm9 5 7 7-7 7', flip: 'M12 3v18M9 7 3.500 17H9zM15 7l5.500 10H15z', sliders: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.500v5M9 14.500v5', layers: 'm12 3.500 9 5-9 5-9-5zM4 13l8 4.500 8-4.500M4 17l8 4.500 8-4.500', share: 'M12 15V3.500M8 7l4-4 4 4M7 11H5v9.500h14V11h-2', link: 'M10 14a4 4 0 0 0 6 .5l3-3a4 4 0 0 0-5.700-5.700l-1.300 1.300M14 10a4 4 0 0 0-6-.5l-3 3a4 4 0 0 0 5.700 5.700l1.300-1.300', badge: 'M12 3l2.500 2.200 3.300-.3.700 3.200L21 10.500 19.500 13.500l.2 3.300-3.200.8L14.500 20.300 12 19l-2.500 1.300-2-2.700-3.200-.8.200-3.300L3 10.500l2.500-2.400.7-3.200 3.300.3zM9 11.800l2.200 2.200 4-4.300', doc: 'M6 3.500h8l4.500 4.500v12.500H6zM14 3.500V8h4.500M9 12.500h6.500M9 16h6.500',
}
export const Icon = ({ name, size = 20 }: { name: keyof typeof PATHS | string; size?: number }) => {
  const solid = name === 'play' || name === 'pause' || name === 'start'
  return <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill={solid ? 'currentColor' : 'none'} stroke={solid ? 'none' : 'currentColor'} strokeWidth={name === 'dots' ? 3 : 1.700} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>
}
export const IconButton = ({ icon, label, on, ...p }: { icon: string; label: string; on?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) =>
  <button type="button" {...p} className={`icon-btn ${on ? 'on' : ''} ${p.className ?? ''}`} aria-label={label} aria-pressed={on} title={label}><Icon name={icon} size={18} /></button>

/* ---------- messages ---------- */
interface Toast { id: number; text: string; bad?: boolean; action?: { label: string; run: () => void } }
const useToasts = create<{ list: Toast[] }>(() => ({ list: [] }))
let n = 0
export function toast(text: string, o: Omit<Toast, 'id' | 'text'> = {}) {
  const id = ++n
  useToasts.setState(s => ({ list: [...s.list.slice(-2), { id, text, ...o }] }))
  setTimeout(() => useToasts.setState(s => ({ list: s.list.filter(t => t.id !== id) })), o.bad ? 9000 : 5000)
}
export const oops = (e: unknown) => { console.error(e); toast(e instanceof Error ? e.message : String(e), { bad: true }) }
export const Toasts = () => {
  const { list } = useToasts()
  return <div className="toasts" role="status" aria-live="polite">{list.map(t => <div key={t.id} className={`toast ${t.bad ? 'bad' : ''}`}><span>{t.text}</span>{t.action && <button type="button" className="link" onClick={t.action.run}>{t.action.label}</button>}</div>)}</div>
}

/* ---------- dialog ---------- */
export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close() }, [])
  return <dialog ref={ref} className={`dialog ${wide ? 'wide' : ''}`} aria-label={title} onCancel={e => { e.preventDefault(); onClose() }} onPointerDown={e => { if (e.target === ref.current) onClose() }}>
    <div className="dialog-in"><header><h2>{title}</h2><IconButton icon="close" label={tr('Close', 'Fechar')} onClick={onClose} /></header>{children}</div>
  </dialog>
}
export function Menu({ label, items }: { label: string; items: { label: string; run: () => void; bad?: boolean }[] }) {
  const [open, setOpen] = useState(false), ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const off = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false) }
    addEventListener('pointerdown', off); addEventListener('keydown', off)
    return () => { removeEventListener('pointerdown', off); removeEventListener('keydown', off) }
  }, [open])
  return <div className="menu" ref={ref}><IconButton icon="dots" label={label} aria-expanded={open} onClick={() => setOpen(!open)} />
    {open && <div className="menu-list">{items.map(i => <button type="button" key={i.label} className={i.bad ? 'bad' : ''} onClick={() => { setOpen(false); i.run() }}>{i.label}</button>)}</div>}</div>
}

/* ---------- fields ---------- */
/** Number input whose label can be dragged sideways, like in most editors. */
export function Num({ label, value, onChange, onEnd, step = 1, min = -Infinity, max = Infinity, unit, digits = 0, after }: { label: string; value: number; onChange: (v: number) => void; onEnd?: () => void; step?: number; min?: number; max?: number; unit?: string; digits?: number; after?: ReactNode }) {
  const [draft, setDraft] = useState<string | null>(null), drag = useRef<{ x: number; v: number } | null>(null)
  const put = (v: number) => onChange(Math.min(max, Math.max(min, +v.toFixed(Math.max(digits, 3)))))
  const commit = () => { if (draft !== null) { const v = parseFloat(draft.replace(',', '.')); if (Number.isFinite(v)) put(v); setDraft(null); onEnd?.() } }
  return <label className="field num"><span className="scrub" onPointerDown={e => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, v: value } }}
    onPointerMove={e => { const d = drag.current; if (d) put(d.v + Math.round((e.clientX - d.x) / 2) * step * (e.shiftKey ? 10 : 1)) }} onPointerUp={() => { drag.current = null; onEnd?.() }}>{label}</span>
    <span className="num-box"><input inputMode="decimal" value={draft ?? value.toFixed(digits)} onFocus={e => e.target.select()} onChange={e => setDraft(e.target.value)} onBlur={commit}
      onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); setDraft(null); put(value + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1)) } }} />{unit && <i>{unit}</i>}</span>{after}</label>
}
export const Range = ({ label, value, onChange, onEnd, min = 0, max = 1, step = 0.01, show, after }: { label: string; value: number; onChange: (v: number) => void; onEnd?: () => void; min?: number; max?: number; step?: number; show?: (v: number) => string; after?: ReactNode }) =>
  <label className="field range"><span>{label}</span><input type="range" min={min} max={max} step={step} value={value} style={{ ['--fill' as string]: `${((value - min) / (max - min)) * 100}%` }} onChange={e => onChange(+e.target.value)} onPointerUp={onEnd} onKeyUp={onEnd} /><output>{show ? show(value) : `${Math.round(value * 100)}%`}</output>{after}</label>
export const Pick = <T extends string>({ label, value, options, onChange }: { label: ReactNode; value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void }) =>
  <label className="field"><span>{label}</span><select value={value} onChange={e => onChange(e.target.value as T)}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
export const Check = ({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) =>
  <label className="check"><input type="checkbox" checked={value} onChange={e => onChange(e.target.checked)} /><span>{label}</span></label>

const SWATCHES = ['#ffffff', '#0b0718', '#7a2bff', '#d9ccff', '#1f7bff', '#e3263d', '#ffc53d', '#4be04b']
const toHex = (v: string) => { const m = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(v); return m ? '#' + m.slice(1, 4).map(x => (+x).toString(16).padStart(2, '0')).join('') : /^#[0-9a-f]{6}/i.test(v) ? v.slice(0, 7) : /^#[0-9a-f]{3}$/i.test(v) ? '#' + [...v.slice(1)].map(c => c + c).join('') : '#000000' }
export function Color({ label, value, onChange, onEnd, none }: { label: string; value: string; onChange: (v: string) => void; onEnd?: () => void; none?: boolean }) {
  const [draft, setDraft] = useState<string | null>(null)
  return <div className="field color"><span>{label}</span><span className="color-row">
    <input type="color" aria-label={label} value={toHex(value)} onChange={e => onChange(e.target.value)} onBlur={onEnd} className={value ? '' : 'empty'} />
    <input className="hex" aria-label={`${label}, hex`} placeholder={tr('none', 'nenhuma')} value={draft ?? value} onChange={e => setDraft(e.target.value)} onBlur={() => { if (draft !== null && isColor(draft) && (draft || none)) onChange(draft); setDraft(null); onEnd?.() }} onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()} />
    {none && value && <IconButton icon="close" label={tr('No color', 'Sem cor')} onClick={() => onChange('')} />}</span>
    <span className="swatches">{SWATCHES.map(c => <button type="button" key={c} style={{ background: c }} aria-label={c} title={c} onClick={() => { onChange(c); onEnd?.() }} />)}</span></div>
}
export const Section = ({ title, children, open = true }: { title: string; children: ReactNode; open?: boolean }) =>
  <details className="section" open={open}><summary>{title}</summary><div className="section-in">{children}</div></details>

/** The notched card from the game's upgrade slots, with its energy bar. */
export const SlotFrame = ({ lit = 3 }: { lit?: number }) => <svg className="slot-frame" viewBox="0 0 200 260" preserveAspectRatio="none" aria-hidden="true">
  <path className="slot-body" d="M16 14h86l8-10h74v10l8 8v196l-14 34H18l-10-10v-30l-4-8V70l4-8V24z" /><path className="slot-line" d="M16 14h86l8-10h74v10l8 8v196l-14 34H18l-10-10v-30l-4-8V70l4-8V24z" />
  {[0, 1, 2, 3].map(i => <rect key={i} x={113 + i * 17.500} y="7" width="15" height="5" className={i < lit ? 'lit' : 'dim'} />)}</svg>
