import { useEffect, useState } from 'react'
import { useLink } from '../agent/link'
import { renderStill } from '../engine/export'
import { player } from '../engine/player'
import { tr } from '../i18n'
import { clipEnd, projectDuration } from '../model/ops'
import type { Project } from '../model/types'
import { closeProject, edit, endMerge, openProject, redo, select, setCoverMaker, undo, useEditor, usePlayback, type Pane } from '../store/editor'
import { getAsset, loadLibrary, useLibrary } from '../store/library'
import { saveCopy } from '../store/backup'
import { OfflineDialog } from './Backup'
import { BrandDialog } from './Brand'
import { CaptionsPanel, openCaptions, useCaptionPanel } from './Captions'
import { ExportDialog } from './ExportDialog'
import { Publish } from './Publish'
import { Inspector } from './Inspector'
import { openScene } from './MyScenes'
import { Library, addAsset, importFiles } from './Library'
import { SlotHost, dropOnSlot } from './Slots'
import { Stage } from './Stage'
import { TacticsPanel, useTactics } from './Tactics'
import { Timeline, rows } from './Timeline'
import { CopyDialog } from './Variants'
import { copy, duplicate, nudge, paste, pickClip, remove, split } from './act'
import { toggleMark } from './Marks'
import { Icon, IconButton, Menu, oops } from './bits'
import { useKeyboard, usePhone } from './screen'
import { isMulti } from './view'

setCoverMaker(p => renderStill(p, projectDuration(p) * 0.35, { width: p.width >= p.height ? 480 : 270, type: 'image/webp', quality: 0.8 }))

const typing = (e: Event) => { const t = e.target as HTMLElement; return t.matches?.('input:not([type=range]):not([type=checkbox]):not([type=color]), textarea, select') || !!t.closest?.('dialog') }
function keys(e: KeyboardEvent) {
  const p = useEditor.getState().project
  if (!p || typing(e) || document.querySelector('dialog[open]')) return
  const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), { t } = usePlayback.getState(), big = e.shiftKey, image = p.kind === 'image'
  const cuts = () => [...new Set(p.tracks.flatMap(x => x.clips).flatMap(c => [c.start, clipEnd(c)]))].sort((a, b) => a - b)
  const to = (n: number | undefined) => { if (n !== undefined) { player.pause(); player.jump(n) } }
  const act: (() => void) | undefined =
    mod && k === 'z' ? (big ? redo : undo) : mod && k === 'y' ? redo : mod && k === 'd' ? duplicate : mod && k === 'c' ? copy : mod && k === 'x' ? () => { copy(); remove() } : mod && k === 'a' ? () => select(p.tracks.filter(x => !x.locked).flatMap(x => x.clips.map(c => c.id)))
      : mod || e.altKey ? undefined
        : e.key === ' ' ? ((e.target as HTMLElement).matches('button, summary, a, input') ? undefined : player.toggle) : k === 's' ? split : k === 'm' && !image ? (e.repeat ? () => {} : toggleMark) : e.key === 'Delete' || e.key === 'Backspace' ? () => remove(big) : e.key === 'Escape' ? () => select([])
          : e.key.startsWith('Arrow') && (e.target as HTMLElement).matches('input') ? undefined
            : e.key === 'ArrowLeft' ? () => (image ? nudge(big ? -10 : -1, 0) : to((Math.round(t * p.fps) - (big ? p.fps : 1)) / p.fps)) : e.key === 'ArrowRight' ? () => (image ? nudge(big ? 10 : 1, 0) : to((Math.round(t * p.fps) + (big ? p.fps : 1)) / p.fps))
              : e.key === 'ArrowUp' ? () => (image ? nudge(0, big ? -10 : -1) : to(cuts().filter(x => x < t - 0.01).at(-1))) : e.key === 'ArrowDown' ? () => (image ? nudge(0, big ? 10 : 1) : to(cuts().find(x => x > t + 0.01)))
                : e.key === 'Home' ? () => to(0) : e.key === 'End' ? () => to(projectDuration(p)) : k === '+' || k === '=' ? () => useEditor.setState(s => ({ zoom: Math.min(400, s.zoom * 1.3) })) : k === '-' ? () => useEditor.setState(s => ({ zoom: Math.max(3, s.zoom / 1.3) })) : undefined
  if (act) { e.preventDefault(); act() }
}
const pasted = (e: ClipboardEvent) => { if (!useEditor.getState().project || typing(e)) return; const f = [...(e.clipboardData?.files ?? [])]; e.preventDefault(); if (f.length) void importFiles(f, {}); else paste() }

export function Editor({ id }: { id: string }) {
  const board = useTactics(s => !!s.group), captions = useCaptionPanel(s => s.open)
  const [state, setState] = useState<'loading' | 'ok' | 'missing' | 'busy'>('loading'), p = useEditor(s => s.project), stolen = useEditor(s => s.stolen), [out, setOut] = useState(false), [post, setPost] = useState(false), [drop, setDrop] = useState(false), pane = useEditor(s => s.pane), picked = useEditor(s => s.selection.length > 0), phone = usePhone(), typingBox = useKeyboard(), [low, setLow] = useState(() => ({ stage: 40, sheet: innerHeight < 700 ? 46 : 54 })), [tall, setTall] = useState(() => Number(localStorage.getItem('starvault-timeline')) || 250), ready = useLibrary(s => s.ready)
  const open = (steal: boolean) => { setState('loading'); openProject(id, steal).then(setState).catch(e => { oops(e); setState('missing') }) }
  useEffect(() => {
    let live = true
    // a short wait lets React's double mount and the previous screen release the project first
    void loadLibrary().then(() => (live ? openProject(id) : null)).then(r => { if (live && r) setState(r) }).catch(e => { oops(e); setState('missing') })
    return () => { live = false; if (useEditor.getState().project?.id === id) { player.pause(); void closeProject() } } // an agent may have opened the next project already
  }, [id])
  useEffect(() => { addEventListener('keydown', keys); addEventListener('paste', pasted); return () => { removeEventListener('keydown', keys); removeEventListener('paste', pasted) } }, [])
  useEffect(() => { if (p) document.title = `${p.name} · Starvault Video Creator` }, [p?.name]) // eslint-disable-line

  if (stolen || state === 'busy') return <Notice title={tr('This project is open in another tab', 'Este projeto está aberto em outra aba')} text={tr('Only one tab can edit it at a time, so nothing gets overwritten.', 'Só uma aba pode editar de cada vez, para nada ser sobrescrito.')} action={tr('Edit here', 'Editar aqui')} run={() => open(true)} />
  if (state === 'missing') return <Notice title={tr('This project is not in this browser', 'Este projeto não está neste navegador')} text={tr('Projects are saved per browser and device. Open its project file to bring it here.', 'Os projetos ficam salvos em cada navegador e aparelho. Abra o arquivo do projeto para trazê-lo para cá.')} />
  if (!p || p.id !== id || !ready) return <div className="notice"><span className="spinner" /><p>{tr('Opening the project', 'Abrindo o projeto')}</p></div>

  const image = p.kind === 'image'
  const resize = (e: React.PointerEvent) => { const y = e.clientY, from = tall, el = e.currentTarget; el.setPointerCapture(e.pointerId); const go = (ev: Event) => setTall(Math.max(140, Math.min(innerHeight - 300, from + y - (ev as PointerEvent).clientY))), end = () => { el.removeEventListener('pointermove', go); setTall(v => { localStorage.setItem('starvault-timeline', String(v)); return v }) }; el.addEventListener('pointermove', go); el.addEventListener('pointerup', end, { once: true }) }
  // on a phone the same grip shares the height between the preview and what is under it
  const part = pane === 'stage' ? 'stage' : 'sheet'
  const split = (e: React.PointerEvent) => { const y = e.clientY, from = low[part], full = e.currentTarget.parentElement!.clientHeight, el = e.currentTarget; el.setPointerCapture(e.pointerId); const go = (ev: Event) => setLow(l => ({ ...l, [part]: Math.max(20, Math.min(72, from + ((y - (ev as PointerEvent).clientY) / full) * 100)) })), end = () => { el.removeEventListener('pointermove', go); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end) }; el.addEventListener('pointermove', go); el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end) }
  const show = (k: Pane) => useEditor.setState({ pane: k === pane ? 'stage' : k })
  return <div className={`editor ${image ? 'is-image' : ''} pane-${pane} ${typingBox ? 'typing' : ''}`} style={{ ['--tl' as string]: `${tall}px`, ['--low' as string]: `${low[part]}%`, ...(typingBox && { top: typingBox.top, height: typingBox.height }) }}
    onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDrop(true) } else if (e.dataTransfer.types.includes('text/x-starvault')) e.preventDefault() }} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrop(false) }}
    onDrop={e => { setDrop(false); if (dropOnSlot(e)) return; const a = getAsset(e.dataTransfer.getData('text/x-starvault')); if (a) { e.preventDefault(); const r = document.querySelector('.screen')?.getBoundingClientRect(), t = usePlayback.getState().t; if (r && (e.target as HTMLElement).closest('.stage')) addAsset(a, a.type === 'image' && a.alpha ? { start: t, x: ((e.clientX - r.left) / r.width) * p.width, y: ((e.clientY - r.top) / r.height) * p.height } : { start: t }) } else if (e.dataTransfer.files.length) { e.preventDefault(); void importFiles([...e.dataTransfer.files], {}) } }}>
    <TopBar p={p} onExport={() => setOut(true)} onPublish={() => setPost(true)} />
    <Library /><Stage /><Inspector />
    {image ? null : <div className="tl-wrap"><i className="tl-grip" onPointerDown={resize} /><Timeline /></div>}
    {image && <Layers p={p} />}
    {phone && <><i className="low-grip" onPointerDown={split} />
      <nav className="panes" aria-label={tr('Editor panels', 'Painéis do editor')}>{([['library', tr('Add', 'Adicionar'), 'plus'], ['stage', image ? tr('Layers', 'Camadas') : tr('Timeline', 'Linha do tempo'), image ? 'layers' : 'film'], ['inspector', tr('Adjust', 'Ajustar'), 'sliders']] as const).map(([k, l, i]) => <button type="button" key={k} aria-pressed={pane === k} onClick={() => show(k)}><span className="pane-icon"><Icon name={i} />{k === 'inspector' && picked && <i className="dot" />}</span>{l}</button>)}</nav></>}
    {board ? <TacticsPanel p={p} /> : captions && !image && <CaptionsPanel p={p} />}
    {drop && <div className="drop"><strong>{tr('Drop to import', 'Solte para importar')}</strong></div>}
    {out && <ExportDialog onClose={() => setOut(false)} />}
    {post && <Publish onClose={() => setPost(false)} />}
    <SlotHost />
  </div>
}

const Notice = ({ title, text, action, run }: { title: string; text: string; action?: string; run?: () => void }) => <div className="notice"><h1>{title}</h1><p>{text}</p><div className="row"><a className="btn" href="#/">{tr('Back to projects', 'Voltar aos projetos')}</a>{action && <button type="button" className="btn primary" onClick={run}>{action}</button>}</div></div>

function TopBar({ p, onExport, onPublish }: { p: Project; onExport: () => void; onPublish: () => void }) {
  const save = useEditor(s => s.save), past = useEditor(s => s.past.length), future = useEditor(s => s.future.length), link = useLink(), [name, setName] = useState<string | null>(null), [copies, setCopies] = useState<'' | 'sizes' | 'language'>(''), [brand, setBrand] = useState(false), [offline, setOffline] = useState(false)
  const put = () => { if (name?.trim() && name !== p.name) { endMerge(); edit(d => { d.name = name.trim().slice(0, 120) }); endMerge() } setName(null) }
  return <header className="topbar">
    <a className="icon-btn" href="#/" aria-label={tr('Back to projects', 'Voltar aos projetos')} title={tr('Back to projects', 'Voltar aos projetos')}><Icon name="back" /></a>
    <input className="title" value={name ?? p.name} aria-label={tr('Project name', 'Nome do projeto')} onChange={e => setName(e.target.value)} onBlur={put} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setName(null); requestAnimationFrame(() => (e.target as HTMLElement).blur()) } }} />
    <span className={`save ${save}`} role="status">{save === 'saved' ? tr('Saved in this browser', 'Salvo neste navegador') : save === 'saving' ? tr('Saving', 'Salvando') : tr('Not saved: the browser is out of space', 'Não salvo: o navegador está sem espaço')}</span>
    <span className="spacer" />
    {link.state === 'on' && <a href="#/agents" className={`agent-chip ${link.busy ? 'busy' : ''}`}><Icon name="agent" size={16} />{link.busy ? link.busy.replace(/_/g, ' ') : tr('Agent connected', 'Agente conectado')}</a>}
    <IconButton icon="undo" label={tr('Undo (Ctrl+Z)', 'Desfazer (Ctrl+Z)')} disabled={!past} onClick={undo} /><IconButton icon="redo" label={tr('Redo (Ctrl+Y)', 'Refazer (Ctrl+Y)')} disabled={!future} onClick={redo} />
    <Menu label={tr('Project options', 'Opções do projeto')} items={[...(p.kind === 'video' ? [{ label: tr('Captions', 'Legendas'), run: () => openCaptions() }, { label: tr('Title and description', 'Título e descrição'), run: onPublish }] : []), { label: tr('Save as file', 'Salvar como arquivo'), run: () => { saveCopy(p).catch(oops) } }, { label: tr('Keep for offline use', 'Deixar disponível sem internet'), run: () => setOffline(true) }, { label: tr('Make other sizes', 'Fazer outros tamanhos'), run: () => setCopies('sizes') }, { label: tr('Copy in another language', 'Copiar em outro idioma'), run: () => setCopies('language') }, { label: tr('Save as my scene', 'Salvar como minha cena'), run: () => openScene({ at: 'save', ids: useEditor.getState().selection }) }, { label: tr('Channel brand', 'Marca do canal'), run: () => setBrand(true) }, { label: tr('Project settings', 'Ajustes do projeto'), run: () => { select([]); useEditor.setState({ pane: 'inspector' }) } }]} />
    <button type="button" className="btn primary" onClick={onExport}>{tr('Export', 'Exportar')}</button>
    {copies && <CopyDialog kind={copies} project={p} onClose={() => setCopies('')} />}
    {offline && <OfflineDialog project={p} onClose={() => setOffline(false)} />}
    {brand && <BrandDialog onClose={() => setBrand(false)} />}
  </header>
}

/** Image projects have layers instead of time. */
function Layers({ p }: { p: Project }) {
  const selection = useEditor(s => s.selection), list = rows(p).filter(t => t.clips.length)
  const move = (id: string, by: number) => edit(d => { const i = d.tracks.findIndex(t => t.id === id), j = i + by; if (j >= 0 && j < d.tracks.length) { const [t] = d.tracks.splice(i, 1); d.tracks.splice(j, 0, t) } })
  return <section className="layers" aria-label={tr('Layers', 'Camadas')}><h2>{tr('Layers', 'Camadas')}</h2>
    {!list.length && <p className="empty">{tr('Nothing here yet. Add a scene, a hero or text from the library.', 'Nada aqui ainda. Adicione uma cena, um herói ou um texto da biblioteca.')}</p>}
    <ul>{list.map((t, i) => { const c = t.clips[0], a = getAsset(c.asset); return <li key={t.id} className={`${selection.includes(c.id) ? 'on' : ''} ${t.hidden ? 'off' : ''}`}>
      <button type="button" className="layer" onClick={e => (e.shiftKey || e.ctrlKey || e.metaKey || isMulti() ? pickClip(p, c.id, true) : select([c.id]))}><span className="pic">{a?.thumb ? <img src={a.thumb} alt="" /> : <Icon name={c.type === 'text' ? 'text' : 'hero'} size={18} />}</span><span>{c.type === 'text' ? c.text!.text.replace(/\n/g, ' ') : c.name}</span></button>
      <IconButton icon="up" label={tr('Bring forward', 'Trazer para frente')} disabled={!i} onClick={() => move(t.id, 1)} /><IconButton icon="down" label={tr('Send backward', 'Enviar para trás')} disabled={i === list.length - 1} onClick={() => move(t.id, -1)} />
      <IconButton icon={t.hidden ? 'eyeoff' : 'eye'} on={t.hidden} label={t.hidden ? tr('Show', 'Mostrar') : tr('Hide', 'Ocultar')} onClick={() => edit(d => { const x = d.tracks.find(y => y.id === t.id)!; x.hidden = !x.hidden })} /><IconButton icon={t.locked ? 'lock' : 'unlock'} on={t.locked} label={t.locked ? tr('Unlock', 'Desbloquear') : tr('Lock', 'Bloquear')} onClick={() => edit(d => { const x = d.tracks.find(y => y.id === t.id)!; x.locked = !x.locked })} /></li> })}</ul></section>
}
