// The strategy, the teams and the range view saved by the Starvault calculator, and the page a link from it opens.
import { useEffect, useMemo, useState } from 'react'
import { tr, useLang } from '../i18n'
import { CALCULATOR } from '../model/calculator'
import { addFromCalculator, type CalcFound, type CalcHero, type CalcKind } from '../model/calc-plan'
import { applyTemplate } from '../model/templates'
import { FORMATS, type Project } from '../model/types'
import { closeProject, edit, endMerge, select, usePlayback } from '../store/editor'
import { useLibrary } from '../store/library'
import { calculatorBuilds, calculatorPlans, projectFrom } from '../store/videos'
import { CalcList } from './Calculator'
import { Header } from './Home'
import { Pick, oops } from './bits'
import './calc-plans.css'

/** What the calculator keeps in this browser, read again when the person comes back from it. */
export function useCalcFound() {
  const ready = useLibrary(s => s.ready), [fresh, setFresh] = useState(0)
  useEffect(() => { const again = () => setFresh(n => n + 1); addEventListener('storage', again); addEventListener('focus', again); return () => { removeEventListener('storage', again); removeEventListener('focus', again) } }, [])
  return useMemo(() => (ready ? calculatorPlans() : null), [ready, fresh]) // eslint-disable-line react-hooks/exhaustive-deps
}

const KINDS: CalcKind[] = ['plan', 'teams', 'range']
const TITLE: Record<CalcKind, [string, string]> = { plan: ['Strategy on the map', 'Estratégia no mapa'], teams: ['Teams', 'Times'], range: ['Heroes and where they aim', 'Heróis e para onde miram'] }
const PAGE: Record<CalcKind, string> = { plan: 'map.html', teams: 'teams.html', range: 'map.html' }
const names = (l: CalcHero[]) => l.map(h => h.name).filter(Boolean).join(', ')
function about(kind: CalcKind, f: CalcFound) {
  if (kind === 'plan' && f.plan) { const n = f.plan.steps.length; return [tr(`${n} step${n > 1 ? 's' : ''}, made into a tactical board that plays step by step.`, `${n} passo${n > 1 ? 's' : ''}, num quadro tático que anda passo a passo.`), `${tr('Blue', 'Azul')}: ${names(f.plan.teams[0])}`, `${tr('Red', 'Vermelho')}: ${names(f.plan.teams[1])}`] }
  if (kind === 'teams' && f.teams) return [tr('A versus and the line-up of each team. In a picture, both teams by their bases on the map.', 'Um versus e a escalação de cada time. Numa imagem, os dois times perto das bases no mapa.'), `${tr('Blue', 'Azul')}: ${names(f.teams.teams[0]) || '—'}`, `${tr('Red', 'Vermelho')}: ${names(f.teams.teams[1]) || '—'}`]
  if (kind === 'range' && f.range) return [tr('A picture of the map with each hero where it stands and an arrow to where it aims.', 'Uma imagem do mapa com cada herói onde está e uma seta para onde mira.'), names(f.range.heroes.map(h => h.who))]
  return []
}
/** Words of what was left out, which the model writes in English. */
const leftOut = (s: string) => tr(s, s.replace(/^Not in the kit, shown with the name only:/, 'Fora do kit, aparece só o nome:').replace(/^Steps after the (\d+)th:/, 'Passos depois do $1º:').replace(/^Arrows over (\d+) in one step:/, 'Setas além de $1 num passo:').replace('The heroes’ planned routes and the creep waves', 'As rotas planejadas dos heróis e as ondas de creeps').replace('How far each attack reaches: the calculator does not save it', 'O alcance de cada ataque: a calculadora não salva isso'))

/** One block for each thing the calculator saved, with what it turns into. */
export function CalcExtras({ found, verb, first, onUse }: { found: CalcFound; verb: string; first?: CalcKind; onUse: (kind: CalcKind) => void }) {
  const order = first ? [first, ...KINDS.filter(k => k !== first)] : KINDS, there = order.filter(k => found[k])
  if (!there.length) return null
  return <ul className="calc calc-extras">{there.map(k => {
    const f = found[k]!, [main, ...more] = about(k, found)
    return <li key={k} className={k === first ? 'asked' : undefined}><div className="calc-head"><strong>{tr(...TITLE[k])}</strong><small>{tr('From the calculator', 'Da calculadora')}</small><button type="button" className="btn primary" onClick={() => onUse(k)}>{verb}</button></div>
      <p>{main}</p>{more.map((m, i) => <p key={i} className="hint">{m}</p>)}
      {f.leftOut.length > 0 && <p className="hint">{tr('Left out: ', 'Ficou de fora: ')}{f.leftOut.map(leftOut).join('. ')}.</p>}</li>
  })}</ul>
}
/** In the editor: puts what the calculator saved on the open project, at the playhead. */
export function useAddExtra(found: CalcFound | null, done: () => void) {
  const lang = useLang(s => s.lang)
  return (kind: CalcKind) => {
    if (!found) return
    try {
      const { kit, heroes } = useLibrary.getState(), at = usePlayback.getState().t; let ids: string[] = []
      endMerge(); edit(p => { ids = addFromCalculator(p, { assets: kit, heroes }, kind, found, at, lang).ids }); endMerge(); select(ids); done()
    } catch (e) { oops(e) }
  }
}

const KIND_OF = (s: string | null): CalcKind | undefined => (KINDS as string[]).includes(s ?? '') ? s as CalcKind : undefined
/** What a link from the calculator opens: everything it saved here, each made into a new project. */
export function CalculatorPage() {
  const asked = new URLSearchParams(location.hash.split('?')[1] ?? '').get('kind'), first = KIND_OF(asked), lang = useLang(s => s.lang), found = useCalcFound(), [format, setFormat] = useState('landscape'), [busy, setBusy] = useState(false)
  const builds = useMemo(() => { try { return found ? calculatorBuilds() : [] } catch { return [] } }, [found])
  useEffect(() => { document.title = `${tr('From the calculator', 'Da calculadora')} · Starvault Video Creator`; scrollTo(0, 0); void closeProject() }, [])
  const f = FORMATS.find(x => x.id === format) ?? FORMATS[0]
  const go = async (name: string, put: (p: Project) => void) => { if (busy) return; setBusy(true); try { const p = await projectFrom(f, name, put); location.hash = `#/edit/${p.id}` } catch (e) { oops(e); setBusy(false) } }
  const extra = (kind: CalcKind) => found && go(tr(...TITLE[kind]), p => { const { kit, heroes } = useLibrary.getState(); addFromCalculator(p, { assets: kit, heroes }, kind, found, 0, lang) })
  const empty = found && !builds.length && !KINDS.some(k => found[k])
  return <div className="home"><Header here={'calculator' as never} /><main><section className="block calc-page">
    <div className="block-head"><h1>{tr('From the calculator', 'Da calculadora')}</h1></div>
    <p className="gallery-intro">{tr('What you saved in the Starvault calculator in this browser, ready to become a video or a picture. Everything can be changed after.', 'O que você salvou na Calculadora Starvault neste navegador, pronto para virar vídeo ou imagem. Tudo pode ser mudado depois.')}</p>
    {!found ? <p>{tr('Loading the kit…', 'Carregando o kit…')}</p> : empty ? <div className="calc-empty"><p>{tr('The calculator has not saved anything in this browser yet.', 'A calculadora ainda não salvou nada neste navegador.')}</p>
      <ol><li>{tr('Open the Starvault calculator in this same browser.', 'Abra a Calculadora Starvault neste mesmo navegador.')}</li><li>{tr('Save a build or a duel, build two teams, or draw a strategy on the map.', 'Salve uma build ou um duelo, monte dois times ou desenhe uma estratégia no mapa.')}</li><li>{tr('Come back here. It appears on this page.', 'Volte aqui. Aparece nesta página.')}</li></ol>
      <div className="row"><a className="btn primary" href={CALCULATOR} target="_blank" rel="noreferrer">{tr('Open the calculator', 'Abrir a calculadora')}</a>{first && <a className="btn" href={CALCULATOR + PAGE[first]} target="_blank" rel="noreferrer">{tr(...TITLE[first])}</a>}</div></div>
      : <>
        <div className="calc-format"><Pick label={tr('Make it as', 'Fazer como')} value={format} options={FORMATS.map(x => [x.id, `${tr(x.name, x.namePt)} (${x.w} × ${x.h})`] as const)} onChange={setFormat} /></div>
        {first && !found[first] && <p className="hint bad">{tr('The calculator has not saved this here yet: ', 'A calculadora ainda não salvou isto aqui: ')}{tr(...TITLE[first])}. <a href={CALCULATOR + PAGE[first]} target="_blank" rel="noreferrer">{tr('Open it in the calculator', 'Abrir na calculadora')}</a></p>}
        <CalcExtras found={found} first={first} verb={f.kind === 'image' ? tr('Make the picture', 'Fazer a imagem') : tr('Make the video', 'Fazer o vídeo')} onUse={k => void extra(k)} />
        {builds.length > 0 && <><h2>{tr('Builds and duels', 'Builds e duelos')}</h2><CalcList list={builds} fresh add={(scene, params) => void go(scene === 'versus' ? 'Versus' : params.title || tr('Item build', 'Build de itens'), p => projectScene(p, scene, params))} /></>}
      </>}
  </section></main></div>
}
/** A scene of a build as the whole of a new project. */
function projectScene(p: Project, scene: string, params: Record<string, string>) {
  const { kit, heroes } = useLibrary.getState()
  applyTemplate(p, { assets: kit, heroes }, scene, 0, { ...(useLang.getState().lang === 'pt' && { lang: 'pt' }), ...params })
}
