import { useState } from 'react'
import { player } from '../engine/player'
import { itemFacts, nameOf, tr } from '../i18n'
import { clipEnd, defaultFilters, findClip, resizeProject, setAnimated, setKey, setSpeed, trimClip, valueAt } from '../model/ops'
import { ANIMS, BLENDS, FONTS, FORMATS, SHAPES, TRANSITIONS, hadId, isItem, type Asset, type Clip, type Ease, type KeyProp, type Project } from '../model/types'
import { edit, endMerge, select, useEditor, usePlayback } from '../store/editor'
import { TEMPLATES, updateScene } from '../model/templates'
import { getAsset, refOf, useLibrary } from '../store/library'
import { toRoute } from '../model/route'
import { Align } from './Align'
import { BeatPanel, CutButton } from './Beats'
import { CaptionLink } from './Captions'
import { Cutout, Plays } from './Effects'
import { addText } from './Library'
import { DuckRange } from './Record'
import { RouteFields } from './Route'
import { openScene } from './MyScenes'
import { openBoard } from './Tactics'
import { SceneForm, formOf } from './SceneForm'
import { duplicate, remove, shift, srcDur } from './act'
import { Check, Color, Dialog, Icon, IconButton, Num, Pick, Range, Section } from './bits'
import { SlotCard } from './Slots'

type Opt<T extends string> = readonly (readonly [T, string])[]
const L = {
  anims: (): Opt<(typeof ANIMS)[number]> => [['none', tr('None', 'Nenhuma')], ['fade', tr('Fade', 'Esmaecer')], ['slide-left', tr('Slide left', 'Deslizar para a esquerda')], ['slide-right', tr('Slide right', 'Deslizar para a direita')], ['slide-up', tr('Slide up', 'Deslizar para cima')], ['slide-down', tr('Slide down', 'Deslizar para baixo')], ['zoom', 'Zoom'], ['pop', 'Pop'], ['wipe', tr('Slash', 'Corte diagonal')], ['blur', tr('Blur', 'Desfoque')], ['glitch', 'Glitch']],
  transitions: (): Opt<(typeof TRANSITIONS)[number]> => [['none', tr('None', 'Nenhuma')], ['fade', tr('Crossfade', 'Fusão')], ['slide', tr('Slide', 'Deslizar')], ['push', tr('Push', 'Empurrar')], ['wipe', tr('Slash', 'Corte diagonal')], ['diamond', tr('Diamond', 'Losango')], ['zoom', 'Zoom'], ['glitch', 'Glitch'], ['flash', 'Flash'], ['clash', tr('Order vs Chaos', 'Ordem x Caos')]],
  eases: (): Opt<Ease> => [['inout', tr('Smooth', 'Suave')], ['linear', 'Linear'], ['in', tr('Speed up', 'Acelerar')], ['out', tr('Slow down', 'Desacelerar')], ['back', tr('Overshoot', 'Passar do ponto')], ['hold', tr('Hold', 'Segurar')]],
  blends: (): Opt<(typeof BLENDS)[number]> => [['source-over', 'Normal'], ['screen', tr('Screen', 'Tela')], ['lighter', tr('Add', 'Adicionar')], ['multiply', tr('Multiply', 'Multiplicar')], ['overlay', tr('Overlay', 'Sobrepor')], ['soft-light', tr('Soft light', 'Luz suave')], ['color-dodge', tr('Dodge', 'Subexposição de cores')]],
  shapes: (): Opt<(typeof SHAPES)[number]> => [['slant', tr('Slanted bar', 'Faixa inclinada')], ['rect', tr('Rectangle', 'Retângulo')], ['ellipse', tr('Ellipse', 'Elipse')], ['diamond', tr('Diamond', 'Losango')], ['notch', tr('Notched card', 'Cartão recortado')], ['hex', tr('Hexagon', 'Hexágono')], ['line', tr('Line', 'Linha')], ['route', tr('Arrow or route', 'Seta ou rota')]],
}

export function Inspector() {
  const p = useEditor(s => s.project), selection = useEditor(s => s.selection)
  if (!p) return null
  const clips = selection.map(id => findClip(p, id)?.clip).filter(c => !!c)
  if (!clips.length) return <aside className="inspector"><ProjectPanel p={p} /></aside>
  return <aside className="inspector"><ClipPanel key={clips.length === 1 ? clips[0].id : 'many'} p={p} clips={clips} /></aside>
}

function ProjectPanel({ p }: { p: Project }) {
  const match = FORMATS.find(f => f.w === p.width && f.h === p.height && f.kind === p.kind)
  return <><header className="insp-head"><h2>{tr('Project', 'Projeto')}</h2></header>
    <div className="section-in">
      <Pick label={tr('Format', 'Formato')} value={match?.id ?? 'custom'} options={[...FORMATS.filter(f => f.kind === p.kind).map(f => [f.id, `${nameOf(f)} (${f.w} × ${f.h})`] as const), ...(match ? [] : [['custom', `${p.width} × ${p.height}`] as const])]} onChange={id => { const f = FORMATS.find(x => x.id === id); if (f) edit(d => resizeProject(d, f.w, f.h)) }} />
      <Size p={p} />
      {p.kind === 'video' && <Pick label={tr('Frames per second', 'Quadros por segundo')} value={String(p.fps)} options={[...new Set([24, 25, 30, 50, 60, p.fps])].sort((a, b) => a - b).map(f => [String(f), String(f)] as const)} onChange={v => edit(d => { d.fps = +v })} />}
      <Color label={tr('Background', 'Fundo')} value={p.background} onChange={v => edit(d => { d.background = v }, 'bg')} onEnd={endMerge} />
      <p className="hint">{tr('Pick something on the canvas or on the timeline to change it. Changing the format moves everything to fit.', 'Selecione algo na tela ou na linha do tempo para alterar. Ao mudar o formato, tudo é reposicionado para caber.')}</p>
    </div></>
}
/** Typed sizes apply once, when the field is left, because every resize moves the whole composition. */
function Size({ p }: { p: Project }) {
  const field = (label: string, value: number, put: (v: number) => void) => <label className="field"><span>{label}</span><input key={value} inputMode="numeric" defaultValue={value} onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()} onBlur={e => { const v = Math.round(+e.target.value); if (v >= 16 && v <= 7680) { if (v !== value) put(v) } else e.target.value = String(value) }} /></label>
  return <div className="pair">{field(tr('Width', 'Largura'), p.width, v => edit(d => resizeProject(d, v, d.height)))}{field(tr('Height', 'Altura'), p.height, v => edit(d => resizeProject(d, d.width, v)))}</div>
}

function ClipPanel({ p, clips }: { p: Project; clips: Clip[] }) {
  const c = clips[0], one = clips.length === 1, ids = clips.map(x => x.id), video = p.kind === 'video', all = (...t: Clip['type'][]) => clips.every(x => t.includes(x.type)), [lockSize, setLockSize] = useState(true), [swap, setSwap] = useState(false)
  // animated values follow the playhead, but not on every frame of playback
  const now = usePlayback(s => (s.playing ? -1 : s.t)), lt = now < 0 ? 0 : Math.min(Math.max(0, now - c.start), c.duration)
  const set = (fn: (x: Clip) => void, key = '') => edit(d => { for (const id of ids) { const f = findClip(d, id); if (f) fn(f.clip) } }, key && `${key}${ids.join()}`)
  const end = { onEnd: endMerge }
  const a = getAsset(c.asset), visual = !clips.some(x => x.type === 'audio'), hasSound = clips.every(x => x.type === 'audio' || (x.type === 'video' && !x.freeze && getAsset(x.asset)?.audio !== false))
  const track = findClip(p, c.id)!.track, before = track.clips[track.clips.findIndex(x => x.id === c.id) - 1], joined = before && Math.abs(clipEnd(before) - c.start) < 0.05
  const scene = c.group ? p.tracks.flatMap(t => t.clips).filter(x => x.group === c.group) : []
  const keyBtn = (prop: KeyProp) => {
    if (!video || !one) return null
    const list = c.keys[prop] ?? [], hit = list.find(k => Math.abs(k.t - lt) < 0.02), inside = now >= c.start && now <= clipEnd(c), label = hit ? tr('Remove keyframe', 'Remover quadro-chave') : tr('Add keyframe here', 'Adicionar quadro-chave aqui')
    return <button type="button" className={`key-btn ${list.length ? 'has' : ''} ${hit ? 'on' : ''}`} disabled={!inside} aria-label={label} title={label} onClick={() => {
      endMerge()
      set(x => { if (!hit) { setKey(x, prop, lt, valueAt(x, prop, lt)); return } const rest = x.keys[prop]!.filter(k => Math.abs(k.t - lt) >= 0.02); if (rest.length) x.keys[prop] = rest; else { x[prop] = hit.v; delete x.keys[prop] } })
      endMerge()
    }} />
  }
  const move = (prop: 'x' | 'y', v: number) => (one ? set(x => setAnimated(x, prop, v, lt), prop) : set(x => shift(x, prop === 'x' ? v - valueAt(c, 'x', lt) : 0, prop === 'y' ? v - valueAt(c, 'y', lt) : 0), prop))
  const props = (Object.keys(c.keys) as KeyProp[]).filter(k => c.keys[k]?.length), times = [...new Set(props.flatMap(k => c.keys[k]!.map(q => Math.round(q.t * 100) / 100)))].sort((x, y) => x - y)
  const here = props.flatMap(k => c.keys[k]!.filter(q => Math.abs(q.t - lt) < 0.02))
  const jump = (t: number) => { player.pause(); player.jump(c.start + t) }
  const centre = (x: Clip) => shift(x, p.width / 2 - valueAt(x, 'x', lt), p.height / 2 - valueAt(x, 'y', lt))
  const fill = () => set(x => { x.scale = 1; delete x.keys.scale; x.rotation = 0; x.w = p.width; x.h = p.height; x.fit = 'cover'; centre(x) })
  const fitIn = () => set(x => { const r = getAsset(x.asset), w = r?.w ?? p.width, h = r?.h ?? p.height, k = Math.min(p.width / w, p.height / h); x.scale = 1; delete x.keys.scale; x.w = w * k; x.h = h * k; x.fit = 'contain'; centre(x) })
  const timed = (label: string, kind: 'animIn' | 'animOut' | 'transition') => <div className="pair wide-left"><Pick label={label} value={c[kind].type as string} options={(kind === 'transition' ? L.transitions() : L.anims()) as Opt<string>} onChange={v => set(x => { x[kind].type = v as never; if (!x[kind].dur) x[kind].dur = 0.4 })} />
    {c[kind].type !== 'none' && <Num label={tr('Seconds', 'Segundos')} value={c[kind].dur} step={0.05} digits={2} min={0.05} max={10} onChange={v => set(x => { x[kind].dur = v }, `${kind}d`)} {...end} />}</div>

  return <>
    <header className="insp-head"><h2>{one ? (c.type === 'text' ? tr('Text', 'Texto') : c.name) : tr(`${clips.length} items`, `${clips.length} itens`)}</h2><IconButton icon="copy" label={tr('Duplicate', 'Duplicar')} onClick={duplicate} /><IconButton icon="trash" label={tr('Delete', 'Excluir')} onClick={() => remove()} /></header>
    {scene.length > 1 && <div className="scene-bar"><Icon name="group" size={16} /><span>{c.tpl ? tr('Part of a scene', 'Parte de uma cena') : tr('Part of a group', 'Parte de um grupo')}</span>{clips.length < scene.length && <button type="button" className="link" onClick={() => select(scene.map(x => x.id))}>{tr('Select all', 'Selecionar tudo')}</button>}<button type="button" className="link" onClick={() => edit(d => { for (const x of d.tracks.flatMap(t => t.clips)) if (x.group === c.group) delete x.group })} hidden={!one}>{tr('Ungroup', 'Desagrupar')}</button></div>}
    {scene.some(x => x.board) && <div className="section-in"><button type="button" className="btn primary" onClick={() => openBoard(c.group)}>{tr('Edit the board', 'Editar a prancheta')}</button></div>}
    {scene.length > 1 && !one && (formOf(scene) ? <SceneForm p={p} list={scene} /> : <><SceneChoices list={scene} /><SceneText p={p} list={scene} /></>)}
    {!one && <div className="section-in"><button type="button" className="btn small" onClick={() => openScene({ at: 'save', ids })}><Icon name="template" size={16} />{tr('Save as my scene', 'Salvar como minha cena')}</button></div>}
    {!one && <Align p={p} ids={ids} />}{!one && video && <CutButton p={p} ids={ids} />}
    {one && a?.item && <ItemInfo a={a} />}

    {one && <CaptionLink p={p} c={c} />}
    {all('text') && <Section title={tr('Text', 'Texto')}>
      {one && <textarea id="clip-text" rows={Math.min(5, c.text!.text.split('\n').length + 1)} value={c.text!.text} aria-label={tr('Text', 'Texto')} onChange={e => set(x => { x.text!.text = e.target.value; x.name = e.target.value.slice(0, 60) || 'text' }, 'txt')} onBlur={endMerge} />}
      <div className="pair"><Pick label={tr('Font', 'Fonte')} value={c.text!.font} options={FONTS.map(f => [f, f] as const)} onChange={v => set(x => { x.text!.font = v })} /><Num label={tr('Size', 'Tamanho')} value={c.text!.size} min={4} max={2000} onChange={v => set(x => { x.text!.size = v }, 'tsize')} {...end} /></div>
      <Range label={tr('Weight', 'Peso')} min={300} max={900} step={50} value={c.text!.weight} show={String} onChange={v => set(x => { x.text!.weight = v }, 'tw')} {...end} />
      <div className="seg">{(['left', 'center', 'right'] as const).map(v => <button type="button" key={v} aria-pressed={c.text!.align === v} onClick={() => set(x => { x.text!.align = v })}>{v === 'left' ? tr('Left', 'Esquerda') : v === 'center' ? tr('Center', 'Centro') : tr('Right', 'Direita')}</button>)}</div>
      <div className="row"><Check label={tr('Italic', 'Itálico')} value={c.text!.italic} onChange={v => set(x => { x.text!.italic = v })} /><Check label={tr('All caps', 'Maiúsculas')} value={c.text!.upper} onChange={v => set(x => { x.text!.upper = v })} /></div>
      <Color label={tr('Color', 'Cor')} value={c.text!.color} onChange={v => set(x => { x.text!.color = v }, 'tc')} {...end} />
      <Color label={tr('Second color (gradient)', 'Segunda cor (degradê)')} value={c.text!.color2} none onChange={v => set(x => { x.text!.color2 = v }, 'tc2')} {...end} />
      <div className="pair"><Num label={tr('Letter spacing', 'Entre letras')} value={c.text!.spacing} min={-50} max={200} onChange={v => set(x => { x.text!.spacing = v }, 'tsp')} {...end} /><Num label={tr('Line height', 'Entre linhas')} value={c.text!.lineHeight} step={0.05} digits={2} min={0.5} max={3} onChange={v => set(x => { x.text!.lineHeight = v }, 'tlh')} {...end} /></div>
    </Section>}
    {all('text') && <Section title={tr('Outline, glow, background', 'Contorno, brilho, fundo')} open={false}>
      <Num label={tr('Outline', 'Contorno')} unit="px" value={c.text!.strokeWidth} min={0} max={200} onChange={v => set(x => { x.text!.strokeWidth = v }, 'tst')} {...end} />
      <Color label={tr('Outline color', 'Cor do contorno')} value={c.text!.stroke} none onChange={v => set(x => { x.text!.stroke = v }, 'tsc')} {...end} />
      <Num label={tr('Glow', 'Brilho')} unit="px" value={c.text!.glowSize} min={0} max={300} onChange={v => set(x => { x.text!.glowSize = v; if (v && !x.text!.glow) x.text!.glow = '#7a2bff' }, 'tgl')} {...end} />
      <Color label={tr('Glow color', 'Cor do brilho')} value={c.text!.glow} none onChange={v => set(x => { x.text!.glow = v }, 'tgc')} {...end} />
      <Pick label={tr('Background', 'Fundo')} value={c.text!.bgShape} options={[['none', tr('None', 'Nenhum')], ['box', tr('Box', 'Caixa')], ['slant', tr('Slanted bar', 'Faixa inclinada')], ['notch', tr('Notched card', 'Cartão recortado')]]} onChange={v => set(x => { x.text!.bgShape = v; if (v !== 'none' && !x.text!.bg) x.text!.bg = '#6a24d8' })} />
      {c.text!.bgShape !== 'none' && <><Color label={tr('Background color', 'Cor do fundo')} value={c.text!.bg} onChange={v => set(x => { x.text!.bg = v }, 'tbg')} {...end} /><Num label={tr('Padding', 'Margem interna')} unit="px" value={c.text!.bgPad} min={0} max={500} onChange={v => set(x => { x.text!.bgPad = v }, 'tbp')} {...end} /><Check label={tr('One background per line', 'Um fundo por linha')} value={c.text!.perLine} onChange={v => set(x => { x.text!.perLine = v })} /></>}
    </Section>}
    {all('shape') && <Section title={tr('Shape', 'Forma')}>
      <Pick label={tr('Kind', 'Tipo')} value={c.shape!.kind} options={L.shapes()} onChange={v => set(x => { if (v === 'route') toRoute(x.shape!); else x.shape!.kind = v })} />
      {c.shape!.kind === 'route' ? <RouteFields c={c} video={video} set={set} /> : <>
      <Color label={tr('Fill', 'Preenchimento')} value={c.shape!.fill} none onChange={v => set(x => { x.shape!.fill = v }, 'sf')} {...end} />
      <Color label={tr('Second color (gradient)', 'Segunda cor (degradê)')} value={c.shape!.fill2} none onChange={v => set(x => { x.shape!.fill2 = v }, 'sf2')} {...end} />
      <Num label={tr('Outline', 'Contorno')} unit="px" value={c.shape!.strokeWidth} min={0} max={500} onChange={v => set(x => { x.shape!.strokeWidth = v; if (v && !x.shape!.stroke) x.shape!.stroke = '#ffffff' }, 'ssw')} {...end} />
      {c.shape!.strokeWidth > 0 && <Color label={tr('Outline color', 'Cor do contorno')} value={c.shape!.stroke} none onChange={v => set(x => { x.shape!.stroke = v }, 'ss')} {...end} />}</>}
    </Section>}

    {one && c.slot && <SlotCard c={c} />}
    {visual && <Section title={tr('Position and size', 'Posição e tamanho')}>
      {one && c.asset && <><div className="row"><button type="button" className="btn small" onClick={() => setSwap(true)}>{c.type === 'video' ? tr('Swap video', 'Trocar vídeo') : tr('Swap image', 'Trocar imagem')}</button></div>{swap && <Swap c={c} onClose={() => setSwap(false)} />}</>}
      {all('video', 'image') && <div className="row"><button type="button" className="btn small" onClick={fill}>{tr('Fill the frame', 'Preencher a tela')}</button><button type="button" className="btn small" onClick={fitIn}>{tr('Fit inside', 'Caber inteiro')}</button><IconButton icon="flip" on={c.flipH} label={tr('Mirror', 'Espelhar')} onClick={() => set(x => { x.flipH = !c.flipH })} /></div>}
      <div className="pair"><Num label="X" value={valueAt(c, 'x', lt)} onChange={v => move('x', v)} {...end} after={keyBtn('x')} /><Num label="Y" value={valueAt(c, 'y', lt)} onChange={v => move('y', v)} {...end} after={keyBtn('y')} /></div>
      <Range label={tr('Scale', 'Escala')} min={0.05} max={4} value={valueAt(c, 'scale', lt)} onChange={v => set(x => setAnimated(x, 'scale', v, lt), 'scale')} {...end} after={keyBtn('scale')} />
      <Range label={tr('Rotation', 'Rotação')} min={-180} max={180} step={1} value={valueAt(c, 'rotation', lt)} show={v => `${Math.round(v)}°`} onChange={v => set(x => setAnimated(x, 'rotation', v, lt), 'rot')} {...end} after={keyBtn('rotation')} />
      <Range label={tr('Opacity', 'Opacidade')} value={valueAt(c, 'opacity', lt)} onChange={v => set(x => setAnimated(x, 'opacity', v, lt), 'op')} {...end} after={keyBtn('opacity')} />
      {one && c.type !== 'text' && <><div className="pair"><Num label={tr('Width', 'Largura')} value={c.w} min={1} max={20000} onChange={v => set(x => { if (lockSize) x.h *= v / x.w; x.w = v }, 'w')} {...end} /><Num label={tr('Height', 'Altura')} value={c.h} min={1} max={20000} onChange={v => set(x => { if (lockSize) x.w *= v / x.h; x.h = v }, 'h')} {...end} /></div><Check label={tr('Keep proportions', 'Manter proporções')} value={lockSize} onChange={setLockSize} /></>}
      {one && all('video', 'image') && <><Pick label={tr('Picture in the box', 'Imagem na caixa')} value={c.fit} options={[['cover', tr('Crop to fill', 'Cortar para preencher')], ['contain', tr('Show all of it', 'Mostrar inteira')], ['fill', tr('Stretch', 'Esticar')]]} onChange={v => set(x => { x.fit = v })} />
        {c.fit === 'cover' && <><Range label={tr('Crop across', 'Corte lateral')} value={c.panX} onChange={v => set(x => { x.panX = v }, 'panx')} {...end} /><Range label={tr('Crop up/down', 'Corte vertical')} value={c.panY} onChange={v => set(x => { x.panY = v }, 'pany')} {...end} /></>}</>}
      {video && one && <div className="key-bar"><span>{times.length ? tr(`${times.length} keyframes`, `${times.length} quadros-chave`) : tr('Press a diamond to animate that value', 'Clique em um losango para animar aquele valor')}</span>
        {times.length > 0 && <><IconButton icon="keyPrev" label={tr('Previous keyframe', 'Quadro-chave anterior')} disabled={!times.some(t => t < lt - 0.02)} onClick={() => jump(times.filter(t => t < lt - 0.02).at(-1)!)} /><IconButton icon="keyNext" label={tr('Next keyframe', 'Próximo quadro-chave')} disabled={!times.some(t => t > lt + 0.02)} onClick={() => jump(times.find(t => t > lt + 0.02)!)} />
          <button type="button" className="link" onClick={() => set(x => { for (const k of props) { x[k] = valueAt(x, k, lt); delete x.keys[k] } })}>{tr('Clear', 'Limpar')}</button></>}
        {here.length > 0 && <Pick label={tr('Movement to the next one', 'Movimento até o próximo')} value={here[0].ease ?? 'inout'} options={L.eases()} onChange={v => set(x => { for (const k of props) for (const q of x.keys[k]!) if (Math.abs(q.t - lt) < 0.02) q.ease = v })} />}</div>}
    </Section>}

    {video && one && all('video', 'image') && <Plays p={p} c={c} />}
    {video && (visual || one) && <Section title={visual ? tr('Motion and time', 'Movimento e tempo') : tr('Time', 'Tempo')}>
      {visual && timed(tr('Entrance', 'Entrada'), 'animIn')}{visual && timed(tr('Exit', 'Saída'), 'animOut')}
      {visual && one && joined && timed(tr('Transition from the previous clip', 'Transição do clipe anterior'), 'transition')}
      {one && <div className="pair"><Num label={tr('Duration', 'Duração')} unit="s" value={c.duration} step={0.1} digits={2} min={0.05} onChange={v => edit(d => trimClip(d, c.id, 'end', c.start + v, srcDur(c)), `dur${c.id}`)} {...end} />
        {(c.type === 'video' || c.type === 'audio') && !c.freeze && <Num label={tr('Speed', 'Velocidade')} unit="×" value={c.speed} step={0.05} digits={2} min={0.1} max={8} onChange={v => edit(d => setSpeed(d, c.id, v), `spd${c.id}`)} {...end} />}</div>}
      {one && a?.duration && !c.freeze && <Check label={tr('Repeat when the source ends', 'Repetir quando a fonte acabar')} value={c.loop} onChange={v => set(x => { x.loop = v; if (!v && a.duration) x.duration = Math.min(x.duration, Math.max(0.05, (a.duration - x.in) / x.speed)) })} />}
    </Section>}

    {one && all('video', 'image') && <Cutout key={c.id} p={p} c={c} />}
    {video && hasSound && <Section title={tr('Sound', 'Som')}>
      <Range label={tr('Volume', 'Volume')} value={c.volume} onChange={v => set(x => { x.volume = v }, 'vol')} {...end} />
      <div className="pair"><Num label={tr('Fade in', 'Subida')} unit="s" value={c.fadeIn} step={0.1} digits={1} min={0} max={60} onChange={v => set(x => { x.fadeIn = v }, 'fi')} {...end} /><Num label={tr('Fade out', 'Descida')} unit="s" value={c.fadeOut} step={0.1} digits={1} min={0} max={60} onChange={v => set(x => { x.fadeOut = v }, 'fo')} {...end} /></div>
      <Check label={tr('This is a narration', 'Isto é uma narração')} value={!!c.voice} onChange={v => set(x => { if (v) x.voice = true; else delete x.voice })} />{c.voice && <DuckRange />}
      {one && !c.voice && c.asset && <BeatPanel key={c.id} c={c} />}
    </Section>}

    {visual && <Section title={tr('Look', 'Aparência')} open={!video && !all('text')}>
      <Range label={tr('Brightness', 'Brilho')} max={2} value={c.filters.brightness} onChange={v => set(x => { x.filters.brightness = v }, 'fb')} {...end} />
      <Range label={tr('Contrast', 'Contraste')} max={2} value={c.filters.contrast} onChange={v => set(x => { x.filters.contrast = v }, 'fc')} {...end} />
      <Range label={tr('Saturation', 'Saturação')} max={2} value={c.filters.saturation} onChange={v => set(x => { x.filters.saturation = v }, 'fs')} {...end} />
      <Range label={tr('Hue', 'Matiz')} min={-180} max={180} step={1} value={c.filters.hue} show={v => `${v}°`} onChange={v => set(x => { x.filters.hue = v }, 'fh')} {...end} />
      <Range label={tr('Blur', 'Desfoque')} max={60} step={1} value={c.filters.blur} show={v => `${v} px`} onChange={v => set(x => { x.filters.blur = v }, 'fbl')} {...end} />
      {JSON.stringify(c.filters) !== JSON.stringify(defaultFilters()) && <button type="button" className="link" onClick={() => set(x => { x.filters = defaultFilters() })}>{tr('Reset these', 'Restaurar valores')}</button>}
      <Pick label={tr('Blend', 'Mesclagem')} value={c.blend} options={L.blends()} onChange={v => set(x => { x.blend = v })} />
      {!all('text') && <Num label={tr('Outer glow', 'Brilho externo')} unit="px" value={c.glowSize} min={0} max={500} onChange={v => set(x => { x.glowSize = v; if (v && !x.glow) x.glow = '#7a2bff' }, 'gl')} {...end} />}
      {!all('text') && c.glowSize > 0 && <Color label={tr('Glow color', 'Cor do brilho')} value={c.glow} onChange={v => set(x => { x.glow = v }, 'glc')} {...end} />}
      {all('video', 'image') && <Num label={tr('Border', 'Borda')} unit="px" value={c.borderWidth} min={0} max={500} onChange={v => set(x => { x.borderWidth = v; if (v && !x.border) x.border = '#ffffff' }, 'bw')} {...end} />}
      {all('video', 'image') && c.borderWidth > 0 && <Color label={tr('Border color', 'Cor da borda')} value={c.border} onChange={v => set(x => { x.border = v }, 'bc')} {...end} />}
      {all('video', 'image') && <Range label={tr('Corners', 'Cantos')} max={Math.min(p.width, p.height) / 2} step={1} value={c.radius} show={v => `${Math.round(v)} px`} onChange={v => set(x => { x.radius = v }, 'rad')} {...end} />}
    </Section>}
  </>
}

/** Puts another picture or video in the same place, with the same motion and look. */
function Swap({ c, onClose }: { c: Clip; onClose: () => void }) {
  const { kit, user } = useLibrary(), now = getAsset(c.asset), list = [...user.filter(a => a.type === c.type), ...kit.filter(a => a.type === c.type && (a.cat === now?.cat || now?.cat === 'user'))]
  const put = (a: Asset) => {
    endMerge()
    edit(d => { const x = findClip(d, c.id)!.clip, r = (a.w ?? 1) / (a.h ?? 1); x.asset = refOf(a); x.name = nameOf(a); delete x.slot; if (x.fit === 'contain') { const k = Math.min(x.w / r, x.h); x.w = k * r; x.h = k } if (a.duration) { x.in = 0; if (!x.loop) x.duration = Math.min(x.duration, a.duration / x.speed) } })
    endMerge(); onClose()
  }
  return <Dialog title={tr('Swap for', 'Trocar por')} wide onClose={onClose}><ul className="assets swap">{list.map(a => <li key={refOf(a)} className="asset"><button type="button" onClick={() => put(a)} aria-current={refOf(a) === c.asset || undefined}><span className={`pic ${a.alpha ? 'clear' : ''}`}><img src={a.thumb ?? a.src} alt="" loading="lazy" /></span><span className="name">{nameOf(a)}</span></button></li>)}</ul></Dialog>
}

/** The hero, skill and items a scene was made with. */
function SceneChoices({ list }: { list: Clip[] }) {
  const { kit, heroes } = useLibrary(), was = list.find(x => x.tpl)?.tpl, tpl = TEMPLATES.find(t => t.id === was?.id), params = tpl?.params.filter(q => q.type !== 'text' && (!q.when || q.when.slice(1).includes(was!.v[q.when[0]]))) ?? []
  if (!was || !params.length) return null
  const skills = kit.filter(a => a.cat === 'skill' && a.heroes.includes(was.v.hero))
  const put = (change: Record<string, string>) => { let ids: string[] = []; endMerge(); edit(d => { ids = updateScene(d, { assets: kit, heroes }, list[0].group!, change) }); endMerge(); select(ids) }
  const options = (type: string) => type === 'hero' ? heroes.map(h => [h.id, h.name] as const) : type === 'skill' ? skills.map((a, i) => [String(i + 1), nameOf(a).split(': ')[1] ?? nameOf(a)] as const) : kit.filter(a => a.item || (isItem(a) && Object.values(was.v).some(v => hadId(a, v)))).map(a => [a.id, nameOf(a)] as const).sort((x, y) => x[1].localeCompare(y[1]))
  return <Section title={tr('In this scene', 'Nesta cena')}>{params.map(q => <Pick key={q.key} label={nameOf(q)} value={(q.type === 'item' ? kit.find(a => hadId(a, was.v[q.key]))?.id : was.v[q.key]) ?? was.v[q.key] ?? q.def} options={q.options?.map(o => [o[0], tr(o[1], o[2])] as const) ?? [...(q.opt ? [['', tr('None', 'Nenhum')] as const] : []), ...options(q.type)]} onChange={v => put({ [q.key]: v, ...(q.type === 'hero' && tpl!.params.some(x => x.type === 'skill') ? { index: '1' } : {}) })} />)}</Section>
}

/** All the words of a scene in one place, so a template can be filled in without hunting for each layer. */
function SceneText({ p, list }: { p: Project; list: Clip[] }) {
  const layer = (c: Clip) => p.tracks.findIndex(t => t.clips.includes(c)), texts = list.filter(c => c.type === 'text').sort((a, b) => layer(a) - layer(b))
  if (!texts.length) return null
  return <Section title={tr('Words in this scene', 'Textos desta cena')}>{texts.map(c => <textarea key={c.id} rows={Math.max(1, c.text!.text.split('\n').length)} value={c.text!.text} aria-label={c.name} onChange={e => edit(d => { findClip(d, c.id)!.clip.text!.text = e.target.value }, `words${c.id}`)} onBlur={endMerge} />)}</Section>
}

/** What the game says about the selected upgrade, ready to become text. */
function ItemInfo({ a }: { a: Asset }) {
  const i = a.item!, words = tr(i.text, i.textPt)
  return <Section title={tr('In the game', 'No jogo')}><p className="item-facts">{itemFacts(i)}</p><p className="hint">{words}</p>
    <button type="button" className="btn small" onClick={() => addText({ text: words, font: 'Saira', size: 44, weight: 600, upper: false, strokeWidth: 6, lineHeight: 1.15 })}><Icon name="text" size={16} />{tr('Add as text', 'Adicionar como texto')}</button></Section>
}
