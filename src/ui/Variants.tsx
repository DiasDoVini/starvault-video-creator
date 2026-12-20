// The dialogs that copy a project into other sizes or into the other language.
import { useEffect, useMemo, useState } from 'react'
import { renderStill } from '../engine/export'
import { player } from '../engine/player'
import { nameOf, tr, useLang } from '../i18n'
import { readProject } from '../model/ops'
import type { Project } from '../model/types'
import { coverTime, croppedFootage, otherFormats, otherLanguage, toFormat, toLanguage, type Footage, type Translated, type VideoLang } from '../model/variants'
import { library, makeFormats, makeLanguage } from '../store/copies'
import { getAsset, loadLibrary, useLibrary } from '../store/library'
import { Dialog, oops } from './bits'

const inWords = (l: VideoLang) => (l === 'pt' ? tr('Portuguese', 'Português') : tr('English', 'Inglês'))
interface Props { project: Project; onClose: () => void; onMade?: () => void }
export function CopyDialog({ kind, ...props }: Props & { kind: 'sizes' | 'language' }) {
  const ready = useLibrary(s => s.ready), [p] = useState(() => readProject(props.project))
  useEffect(() => { player.pause(); void loadLibrary() }, [])
  if (!ready) return <Dialog title={kind === 'sizes' ? tr('Make other sizes', 'Fazer outros tamanhos') : tr('Copy in another language', 'Copiar em outro idioma')} onClose={props.onClose}><span className="spinner" /></Dialog>
  return kind === 'sizes' ? <Sizes {...props} project={p} /> : <Language {...props} project={p} />
}

function Still({ p, wide }: { p: Project; wide?: boolean }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    let live = true, made = ''
    renderStill(p, coverTime(p), { width: Math.round(Math.min(1, p.width / p.height) * (wide ? 720 : 360)), type: 'image/webp', quality: 0.8 }).then(b => { if (live) setUrl(made = URL.createObjectURL(b)) }).catch(e => console.error('No preview', e))
    return () => { live = false; if (made) URL.revokeObjectURL(made) }
  }, [p, wide])
  return <span className="variant-pic">{url ? <img src={url} alt="" /> : <i style={{ aspectRatio: `${p.width}/${p.height}`, [p.width >= p.height ? 'width' : 'height']: '86%' }} />}</span>
}
const Made = ({ list, onClose }: { list: Project[]; onClose: () => void }) => <ul className="variant-made">{list.map(m => <li key={m.id}><span><strong>{m.name}</strong><small>{m.width} × {m.height}</small></span><a className="btn small" href={`#/edit/${m.id}`} onClick={onClose}>{tr('Open', 'Abrir')}</a></li>)}</ul>

function Sizes({ project: p, onClose, onMade }: Props) {
  const list = useMemo(() => otherFormats(p), [p]), [picked, setPicked] = useState(() => list.map(f => f.id)), cropped = useMemo(() => list.filter(f => croppedFootage(p, getAsset, f.w, f.h).length).map(f => f.id), [list, p])
  // footage is the action, so it starts whole. Backgrounds of a thumbnail look better filling it
  const [footage, setFootage] = useState<Footage>(p.kind === 'video' ? 'whole' : 'crop'), copies = useMemo(() => list.map(f => toFormat(p, library(), getAsset, f.w, f.h, footage)), [p, list, footage])
  const [busy, setBusy] = useState(false), [made, setMade] = useState<Project[] | null>(null)
  const go = async () => {
    setBusy(true)
    try { const r = await makeFormats(p, list.filter(f => picked.includes(f.id)).map(f => f.id), footage, nameOf); setMade(r.made); onMade?.() } catch (e) { oops(e) }
    setBusy(false)
  }
  if (made) return <Dialog title={made.length === 1 ? tr('1 copy made', '1 cópia criada') : tr(`${made.length} copies made`, `${made.length} cópias criadas`)} onClose={onClose}>
    <p>{made.length === 1 ? tr('It is with your projects. The original did not change.', 'Ela está junto dos seus projetos. O original não mudou.') : tr('They are with your projects. The original did not change.', 'Elas estão junto dos seus projetos. O original não mudou.')}</p><Made list={made} onClose={onClose} />
    <footer><button type="button" className="btn" onClick={onClose}>{tr('Done', 'Pronto')}</button></footer></Dialog>
  return <Dialog title={tr('Make other sizes', 'Fazer outros tamanhos')} onClose={onClose} wide>
    <p>{tr('Pick the sizes you need. Each one becomes a new project, and this one stays as it is.', 'Escolha os tamanhos que precisa. Cada um vira um projeto novo, e este continua como está.')}</p>
    <div className="variants">{list.map((f, i) => <label key={f.id} className="variant"><input type="checkbox" checked={picked.includes(f.id)} onChange={e => setPicked(e.target.checked ? [...picked, f.id] : picked.filter(x => x !== f.id))} /><Still p={copies[i]} /><strong>{nameOf(f)}</strong><small>{f.w} × {f.h}</small><small>{tr(f.use, f.usePt)}</small></label>)}</div>
    {cropped.some(id => picked.includes(id)) && <div className="variant-fit"><span>{p.kind === 'video' ? tr('Footage that does not fit', 'Vídeo que não cabe no formato') : tr('Pictures that do not fit', 'Imagem que não cabe no formato')}</span>
      <div className="seg">{([['whole', tr('Show all of it', 'Mostrar inteiro')], ['crop', tr('Fill the frame', 'Preencher o quadro')]] as const).map(([v, l]) => <button type="button" key={v} aria-pressed={footage === v} onClick={() => setFootage(v)}>{l}</button>)}</div>
      <p className="hint">{footage === 'whole' ? tr('The space around it gets a blurred, darker copy of the same picture.', 'O espaço em volta recebe uma cópia desfocada e mais escura da mesma imagem.') : tr('The sides are cut off. In the copy, select the clip and use Crop across to follow the action.', 'As laterais são cortadas. Na cópia, selecione o clipe e use Corte lateral para seguir a ação.')}</p></div>}
    <footer><button type="button" className="btn primary" disabled={!picked.length || busy} onClick={go}>{busy ? tr('Making the copies', 'Criando as cópias') : picked.length === 1 ? tr('Make 1 copy', 'Criar 1 cópia') : tr(`Make ${picked.length} copies`, `Criar ${picked.length} cópias`)}</button></footer>
  </Dialog>
}

function Language({ project: p, onClose, onMade }: Props) {
  const ui = useLang(s => s.lang), [to, setTo] = useState<VideoLang>(() => otherLanguage(p, library(), ui === 'pt' ? 'en' : 'pt')), next = useMemo(() => toLanguage(p, library(), to), [p, to])
  const [busy, setBusy] = useState(false), [made, setMade] = useState<Translated | null>(null)
  const go = async () => { setBusy(true); try { setMade(await makeLanguage(p, to, inWords(to))); onMade?.() } catch (e) { oops(e) } setBusy(false) }
  const n = next.left.length, left = !!n && <details className="variant-left" open={n <= 4}><summary>{n === 1 ? tr('1 text you wrote is left to translate', 'Falta traduzir 1 texto que você escreveu') : tr(`${n} texts you wrote are left to translate`, `Faltam traduzir ${n} textos que você escreveu`)}</summary><ul>{next.left.map(l => <li key={l.id}>{l.text}</li>)}</ul></details>
  if (made) return <Dialog title={tr('Copy made', 'Cópia criada')} onClose={onClose}>
    <p>{tr('It is with your projects. The original did not change.', 'Ela está junto dos seus projetos. O original não mudou.')}</p><Made list={[made.project]} onClose={onClose} />{left || <p className="hint">{tr('No text is left to translate.', 'Não falta traduzir nenhum texto.')}</p>}
    <footer><button type="button" className="btn" onClick={onClose}>{tr('Done', 'Pronto')}</button></footer></Dialog>
  return <Dialog title={tr('Copy in another language', 'Copiar em outro idioma')} onClose={onClose}>
    <p>{tr('Makes a new project with the sample words of the scenes and the official item texts in the other language. What you wrote stays as it is.', 'Cria um projeto novo com os textos de exemplo das cenas e os textos oficiais dos itens no outro idioma. O que você escreveu continua igual.')}</p>
    <div className="seg variant-lang">{(['en', 'pt'] as const).map(l => <button type="button" key={l} aria-pressed={to === l} onClick={() => setTo(l)}>{inWords(l)}</button>)}</div>
    <Still p={next.project} wide />
    <p>{!next.changed ? tr('No text in this project changes automatically.', 'Nenhum texto deste projeto muda automaticamente.') : next.changed === 1 ? tr('1 text changes.', '1 texto muda.') : tr(`${next.changed} texts change.`, `${next.changed} textos mudam.`)}</p>{left}
    <footer><button type="button" className="btn primary" disabled={busy} onClick={go}>{to === 'pt' ? tr('Make the Portuguese copy', 'Criar cópia em português') : tr('Make the English copy', 'Criar cópia em inglês')}</button></footer>
  </Dialog>
}
