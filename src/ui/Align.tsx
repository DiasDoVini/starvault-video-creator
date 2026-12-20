import { useState } from 'react'
import { tr } from '../i18n'
import { findClip } from '../model/ops'
import type { Project } from '../model/types'
import { edit, endMerge, usePlayback } from '../store/editor'
import { align, distribute, group, ungroup, units, wholeGroup, type Side } from './arrange'
import { IconButton, Section } from './bits'

/** For several things at once: line them up, space them out, keep them together. */
export function Align({ p, ids }: { p: Project; ids: string[] }) {
  const whole = wholeGroup(p, ids), [picked, setTo] = useState<'selection' | 'canvas' | null>(null), to = picked ?? (whole ? 'canvas' : 'selection')
  const now = () => usePlayback.getState().t, run = (fn: (d: Project) => void) => { endMerge(); edit(fn); endMerge() }
  const clips = ids.map(id => findClip(p, id)!.clip), seen = units(p, ids, 0), grouped = clips.some(c => c.group), pieces = clips.some(c => c.group && c.tpl)
  const side = (icon: string, s: Side, label: string) => <IconButton icon={icon} label={label} onClick={() => run(d => align(d, ids, s, to, now()))} />
  return <Section title={tr('Align and group', 'Alinhar e agrupar')}>
    {seen.length > 0 && <>
      <div className="seg">{([['selection', tr('To each other', 'Entre si')], ['canvas', tr('To the canvas', 'À tela')]] as const).map(([k, l]) => <button type="button" key={k} aria-pressed={to === k} onClick={() => setTo(k)}>{l}</button>)}</div>
      <div className="align-row">{side('alignLeft', 'left', tr('Align left', 'Alinhar à esquerda'))}{side('alignCenter', 'center', tr('Align centers', 'Alinhar ao centro'))}{side('alignRight', 'right', tr('Align right', 'Alinhar à direita'))}{side('alignTop', 'top', tr('Align top', 'Alinhar ao topo'))}{side('alignMiddle', 'middle', tr('Align middles', 'Alinhar ao meio'))}{side('alignBottom', 'bottom', tr('Align bottom', 'Alinhar à base'))}
        <IconButton icon="spreadX" disabled={seen.length < 3} label={tr('Same space between, across', 'Mesmo espaço entre eles, na horizontal')} onClick={() => run(d => distribute(d, ids, 'x', now()))} /><IconButton icon="spreadY" disabled={seen.length < 3} label={tr('Same space between, down', 'Mesmo espaço entre eles, na vertical')} onClick={() => run(d => distribute(d, ids, 'y', now()))} /></div></>}
    <div className="row"><button type="button" className="btn small" disabled={whole} title="Ctrl+G" onClick={() => run(d => group(d, ids))}>{tr('Group', 'Agrupar')}</button><button type="button" className="btn small" disabled={!grouped} title="Ctrl+Shift+G" onClick={() => run(d => ungroup(d, ids))}>{tr('Ungroup', 'Desagrupar')}</button></div>
    {pieces && !whole && <p className="hint">{tr('Pieces of a scene become ordinary items when you group them, so the scene can no longer swap its hero or items.', 'As peças de uma cena viram itens comuns quando você as agrupa, e a cena não troca mais de herói ou itens.')}</p>}
  </Section>
}
