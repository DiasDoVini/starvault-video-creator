// Builds, duels, teams and strategies from the Starvault calculator, turned into scenes.
import { useEffect, useMemo, useState } from 'react'
import { player } from '../engine/player'
import { nameOf, tr, useLang } from '../i18n'
import { BUILD_ITEMS, CALCULATOR, SAVED_KEY, buildParams, shownItems, versusParams, type Build, type Saved } from '../model/calculator'
import { useLibrary } from '../store/library'
import { calculatorBuilds } from '../store/videos'
import { addTemplate } from './Library'
import { Dialog, Icon, Pick, oops, toast } from './bits'
import { CalcExtras, useAddExtra, useCalcFound } from './CalcPlans'

export type Add = (scene: 'build' | 'versus', params: Record<string, string>) => void
const price = (n: number) => n.toLocaleString(tr('en-US', 'pt-BR'))
const about = (s: Saved) => s.name || (s.current ? tr('Duel open in the calculator now', 'Duelo aberto agora na calculadora') : s.kind === 'duel' ? tr('Duel', 'Duelo') : tr('Damage table', 'Tabela de dano'))

export function CalculatorDialog({ onClose }: { onClose: () => void }) {
  const ready = useLibrary(s => s.ready), [text, setText] = useState(''), [pasted, setPasted] = useState<Saved[] | null>(null), [fresh, setFresh] = useState(0), list = useMemo(() => (ready ? pasted ?? calculatorBuilds() : []), [ready, pasted, fresh]) // eslint-disable-line
  useEffect(() => { player.pause(); const again = () => setFresh(n => n + 1); addEventListener('storage', again); addEventListener('focus', again); return () => { removeEventListener('storage', again); removeEventListener('focus', again) } }, [])
  const read = () => { try { setPasted(calculatorBuilds(text)); setText('') } catch { toast(tr('That is not a build from the calculator. Copy the whole text and paste it again.', 'Isso não é uma build da calculadora. Copie o texto inteiro e cole de novo.'), { bad: true }) } }
  const add: Add = (scene, params) => { try { addTemplate(scene, undefined, params); onClose() } catch (e) { oops(e) } }
  const found = useCalcFound(), use = useAddExtra(found, onClose), extras = !pasted && found && (found.plan || found.teams || found.range)
  return <Dialog title={tr('From the calculator', 'Da calculadora')} wide onClose={onClose}>
    {extras && <CalcExtras found={found} verb={tr('Add to this project', 'Adicionar a este projeto')} onUse={use} />}
    {!list.length ? !extras && <div className="calc-empty"><p>{tr('Nothing saved by the calculator in this browser yet.', 'A calculadora ainda não salvou nada neste navegador.')}</p>
      <ol><li>{tr('Open the Starvault calculator in this same browser.', 'Abra a Calculadora Starvault neste mesmo navegador.')}</li><li>{tr('Save a build or a duel, build two teams, or draw a strategy on the map.', 'Salve uma build ou um duelo, monte dois times ou desenhe uma estratégia no mapa.')}</li><li>{tr('Come back here. It appears in this list.', 'Volte aqui. Aparece nesta lista.')}</li></ol>
      <a className="btn primary" href={CALCULATOR} target="_blank" rel="noreferrer">{tr('Open the calculator', 'Abrir a calculadora')}</a></div>
      : <><p>{pasted ? tr('From the text you pasted.', 'Do texto que você colou.') : tr('Saved by the calculator in this browser.', 'Salvas pela calculadora neste navegador.')} {tr('Prices are the official ones. The calculator does not save damage numbers, so they are not here.', 'Os preços são os oficiais. A calculadora não salva os números de dano, então eles não aparecem aqui.')}</p>
        <CalcList list={list} add={add} /></>}
    <details className="calc-paste"><summary>{tr('Paste a build from another browser', 'Colar uma build de outro navegador')}</summary>
      <p className="hint">{tr('On the calculator page, open the browser console (F12), run this line and paste the result here:', 'Na página da calculadora, abra o console do navegador (F12), rode esta linha e cole o resultado aqui:')} <code>copy(localStorage.{SAVED_KEY})</code></p>
      <textarea rows={3} value={text} onChange={e => setText(e.target.value)} aria-label={tr('Text of the build', 'Texto da build')} placeholder={'{"v":1,"list":[…]}'} spellCheck={false} />
      <div className="row"><button type="button" className="btn" disabled={!text.trim()} onClick={read}>{tr('Read the text', 'Ler o texto')}</button>{pasted && <button type="button" className="link" onClick={() => setPasted(null)}>{tr('Back to this browser', 'Voltar para este navegador')}</button>}</div></details>
  </Dialog>
}

/** Saved builds and duels, each with the scenes it can become. With fresh each one makes a new project. */
export const CalcList = ({ list, add, fresh }: { list: Saved[]; add: Add; fresh?: boolean }) => <ul className="calc">{list.map(s => <Row key={s.id} s={s} add={add} fresh={fresh} />)}</ul>

function Row({ s, add, fresh }: { s: Saved; add: Add; fresh?: boolean }) {
  const lang = useLang(x => x.lang), versus = versusParams(s)
  return <li><div className="calc-head"><strong>{about(s)}</strong><small>{s.at > 0 && new Date(s.at).toLocaleDateString(lang === 'pt' ? 'pt-BR' : 'en', { day: 'numeric', month: 'short', year: 'numeric' })}</small>
    {s.kind === 'duel' && s.builds.length === 2 && <button type="button" className="btn" disabled={!versus} title={versus ? undefined : tr('The kit does not have both heroes', 'O kit não tem os dois heróis')} onClick={() => versus && add('versus', versus)}>{fresh ? tr('Make a versus', 'Fazer um versus') : tr('Add as versus', 'Adicionar como versus')}</button>}</div>
    {s.builds.map((b, i) => <BuildRow key={i} b={b} title={s.name} add={add} fresh={fresh} />)}</li>
}

function BuildRow({ b, title, add, fresh }: { b: Build; title: string; add: Add; fresh?: boolean }) {
  const { kit, heroes } = useLibrary(), [hero, setHero] = useState(b.hero), { left } = shownItems(b), pic = kit.find(a => a.id === `portrait-${hero}`)
  const who = b.hero ? b.heroName : heroes.find(h => h.id === hero)?.name ?? (b.heroName || tr('Which hero?', 'Qual herói?'))
  return <div className={`calc-build ${b.items.length ? '' : 'bare'}`}>
    <div className="calc-hero">{pic ? <img src={pic.thumb ?? pic.src} alt="" /> : <span><Icon name="hero" size={22} /></span>}<div><strong>{who}</strong><small>{b.level > 0 && `${tr('Level', 'Nível')} ${b.level} · `}{b.price ? price(b.price) : tr('No items', 'Sem itens')}</small></div></div>
    {b.items.length > 0 && <ul className="calc-items">{b.items.map(i => { const a = kit.find(x => x.id === i.id), name = a ? nameOf(a) : i.name; return <li key={i.id} title={i.copies > 1 ? `${name} ×${i.copies}` : name}>{a && <img src={a.thumb ?? a.src} alt={name} loading="lazy" />}{i.copies > 1 && <b>×{i.copies}</b>}</li> })}</ul>}
    {b.items.length > 0 && <div className="row">{!b.hero && <Pick label={b.heroName ? tr('Hero for the scene', 'Herói da cena') : tr('Whose build is it?', 'De quem é a build?')} value={hero} options={[['', tr('Choose', 'Escolher')], ...heroes.map(h => [h.id, h.name] as const)]} onChange={setHero} />}
      <button type="button" className="btn primary" disabled={!hero} onClick={() => add('build', buildParams(b, title || tr('My build', 'Minha build'), hero))}>{fresh ? tr('Make an item build', 'Fazer uma build') : tr('Add as item build', 'Adicionar como build')}</button></div>}
    {!b.hero && !b.heroName && b.items.length > 0 && <p className="hint">{tr('This table compares several heroes, so the calculator does not say whose items these are.', 'Esta tabela compara vários heróis, então a calculadora não diz de quem são os itens.')}</p>}
    {b.missing.length > 0 && <p className="hint bad">{tr('Not in our kit, so left out: ', 'Fora do nosso kit, então ficou de fora: ')}{b.missing.join(', ')}.</p>}
    {left.length > 0 && <p className="hint">{tr(`The scene has room for ${BUILD_ITEMS} items. These stay out, and their price too: `, `A cena tem lugar para ${BUILD_ITEMS} itens. Estes ficam de fora, e o preço deles também: `)}{left.map(i => i.name).join(', ')}.</p>}
  </div>
}
