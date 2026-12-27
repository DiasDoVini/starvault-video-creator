import { useMemo, type KeyboardEvent } from 'react'
import { nameOf, tr } from '../i18n'
import { fillScene, sceneValues, spreadLines } from '../model/scene-form'
import { TEMPLATES, type Param } from '../model/templates'
import type { Clip, Project } from '../model/types'
import { edit, endMerge, select } from '../store/editor'
import { useLibrary } from '../store/library'
import { Pick, Section } from './bits'
import './scene-form.css'

export const formOf = (list: Clip[]) => TEMPLATES.find(t => t.id === list.find(c => c.tpl)?.tpl?.id)?.form
/** The next field of the form, so a whole bracket can be typed without leaving the keyboard. */
const next = (e: KeyboardEvent<HTMLInputElement>) => {
  if (e.key !== 'Enter') return
  e.preventDefault()
  const all = [...e.currentTarget.closest('.scene-form')!.querySelectorAll('input')], to = all[all.indexOf(e.currentTarget) + 1]
  if (to) { to.focus(); to.select() } else e.currentTarget.blur()
}

/** Every field of a tournament scene in one form, in place of a list of loose words. */
export function SceneForm({ p, list }: { p: Project; list: Clip[] }) {
  const { kit, heroes } = useLibrary(), lib = useMemo(() => ({ assets: kit, heroes }), [kit, heroes]), group = list[0].group!, v = useMemo(() => sceneValues(p, lib, group), [p, lib, group])
  const tpl = TEMPLATES.find(t => t.id === list.find(c => c.tpl)?.tpl?.id)!, params = new Map(tpl.params.map(q => [q.key, q])), parts = tpl.form!(v), names = parts.filter(x => x.title).flatMap(x => x.rows.filter(r => !r.label).map(r => r.keys[0])).filter(k => params.get(k)?.type === 'text')
  const put = (change: Record<string, string>, merge = '') => {
    let ids: string[] = []
    if (!merge) endMerge()
    edit(d => { ids = fillScene(d, lib, group, change) }, merge)
    if (!merge) endMerge()
    if (ids.length !== list.length || ids.some(id => !list.some(c => c.id === id))) select(ids)
  }
  const field = (q: Param, alone: boolean, name = nameOf(q)) => {
    const label = alone ? nameOf(q) : ''
    if (q.type !== 'text') return <Pick key={q.key} label={label || <span className="unseen">{name}</span>} value={v[q.key]} options={q.type === 'hero' ? [...(q.opt ? [['', tr('None', 'Nenhum')] as const] : []), ...heroes.map(h => [h.id, h.name] as const)] : q.options!.map(o => [o[0], tr(o[1], o[2])] as const)} onChange={x => put({ [q.key]: x })} />
    const digits = /^\d$/.test(q.def), box = <input key={q.key} name={q.key} value={v[q.key] ?? ''} placeholder={digits ? '–' : name} aria-label={name} autoComplete="off" enterKeyHint="next" inputMode={digits ? 'numeric' : 'text'} className={digits ? 'digits' : ''} maxLength={120}
      onFocus={e => e.target.select()} onChange={e => put({ [q.key]: e.target.value }, `form ${group} ${q.key}`)} onBlur={endMerge} onKeyDown={next}
      onPaste={e => { const many = spreadLines(e.clipboardData.getData('text'), q.key, names); if (Object.keys(many).length) { e.preventDefault(); put(many) } }} />
    return alone ? <label key={q.key} className="field"><span>{label}</span>{box}</label> : box
  }
  return <div className="scene-form">{parts.map((part, i) => {
    const rows = part.rows.map(r => {
      const list = r.keys.map(k => params.get(k)!), name = r.label && tr(...r.label)
      if (!name && list.length === 1 && !part.title) return field(list[0], true)
      return <div key={r.keys[0]} className={`pair ${list[1]?.type === 'hero' ? '' : 'wide-left'}`}>{name && <span className="form-name">{name}</span>}{list.map(q => field(q, false, name ? `${tr('Score', 'Placar')}, ${name}` : undefined))}</div>
    })
    return <Section key={i} title={part.title ? tr(...part.title) : nameOf(tpl)}>{rows}{part.title && i === 1 && names.length > 3 && <p className="hint">{tr('Paste a list of names in the first field to fill them all.', 'Cole uma lista de nomes no primeiro campo para preencher todos.')}</p>}</Section>
  })}</div>
}
