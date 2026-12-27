import { useEffect, useRef, useState } from 'react'
import { tr } from '../i18n'
import { NO_BRAND, hasBrand, readBrand, type Brand } from '../model/brand'
import { brandProject, saveBrand, useBrand } from '../store/brand'
import { edit, endMerge, useEditor } from '../store/editor'
import { deleteMedia, getAsset, importMedia, loadLibrary, mediaType, useLibrary } from '../store/library'
import { drawScene } from './scene-draw'
import { Color, Dialog, Icon, oops, toast } from './bits'

/** Gives the saved brand to the open project, as one undo step. */
export function brandOpenProject() {
  let n = 0
  endMerge(); edit(p => { n = brandProject(p).length }); endMerge()
  toast(n ? tr(n === 1 ? '1 scene now has your brand' : `${n} scenes now have your brand`, n === 1 ? '1 cena agora tem a sua marca' : `${n} cenas agora têm a sua marca`) : tr('The scenes here already have your brand', 'As cenas daqui já têm a sua marca'))
}

export function BrandDialog({ onClose }: { onClose: () => void }) {
  const saved = useBrand(), project = useEditor(s => s.project), [b, setB] = useState<Brand>(() => readBrand(saved)), [busy, setBusy] = useState(false), file = useRef<HTMLInputElement>(null), tried = useRef<string[]>([])
  useLibrary(s => s.ready); useEffect(() => { void loadLibrary() }, [])
  const put = (x: Partial<Brand>) => setB(v => ({ ...v, ...x })), logo = getAsset(b.logo || undefined), scenes = project?.tracks.some(t => t.clips.some(c => c.tpl))
  // pictures tried here and not kept do not stay in the browser
  const leave = (keep: string) => { for (const id of tried.current) if (`user:${id}` !== keep) void deleteMedia(id).catch(oops); tried.current = []; onClose() }
  const pick = async (f?: File) => {
    if (!f) return
    if (mediaType(f) !== 'image') { toast(tr('Use an image for the logo', 'Use uma imagem para o logo'), { bad: true }); return }
    setBusy(true)
    try { const a = await importMedia(f, f.name); tried.current.push(a.id); put({ logo: `user:${a.id}` }) } catch { toast(tr('This image could not be opened. Use PNG, JPG or WebP', 'Não foi possível abrir esta imagem. Use PNG, JPG ou WebP'), { bad: true }) } finally { setBusy(false) }
  }
  const save = (apply: boolean) => { try { saveBrand(b); if (apply) brandOpenProject(); else toast(hasBrand(b) ? tr('Brand saved. New scenes will use it', 'Marca salva. As novas cenas vão usá-la') : tr('Brand removed', 'Marca removida')); leave(b.logo) } catch (e) { oops(e) } }
  return <Dialog wide title={tr('Channel brand', 'Marca do canal')} onClose={() => leave(saved.logo)}>
    <p className="hint">{tr('Every scene you add will use this. It is saved in this browser only.', 'Toda cena que você adicionar vai usar isto. Fica salvo só neste navegador.')}</p>
    <form className="brand-form" onSubmit={e => { e.preventDefault(); save(false) }}>
      <div className="brand-fields">
        <label className="field"><span>{tr('Channel name', 'Nome do canal')}</span><input value={b.name} maxLength={60} autoComplete="off" onChange={e => put({ name: e.target.value })} /></label>
        <label className="field"><span>{tr('@handle', '@ do canal')}</span><input value={b.handle} maxLength={60} autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder={tr('@yourchannel', '@seucanal')} onChange={e => put({ handle: e.target.value })} /></label>
        <div className="field"><span>{tr('Logo', 'Logo')}</span><div className="brand-logo"><span className="pic">{logo?.thumb ? <img src={logo.thumb} alt={tr('Your logo', 'Seu logo')} /> : <Icon name="image" size={24} />}</span>
          <button type="button" className="btn" disabled={busy} onClick={() => file.current?.click()}>{busy ? tr('Opening', 'Abrindo') : logo ? tr('Change', 'Trocar') : tr('Choose an image', 'Escolher imagem')}</button>{logo && <button type="button" className="btn" onClick={() => put({ logo: '' })}>{tr('Remove', 'Remover')}</button>}
          <input ref={file} type="file" hidden accept="image/*" onChange={e => { void pick(e.target.files?.[0]); e.target.value = '' }} /></div></div>
        <Color label={tr('Main color, instead of violet', 'Cor principal, no lugar do violeta')} value={b.color} none onChange={v => put({ color: v })} />
        <Color label={tr('Highlight color, instead of gold', 'Cor de destaque, no lugar do dourado')} value={b.color2} none onChange={v => put({ color2: v })} />
      </div>
      <div className="brand-preview" aria-label={tr('Preview', 'Prévia')}>{['end', 'lower-third', 'hook'].map(id => <Preview key={id} id={id} brand={b} />)}</div>
      <footer>{hasBrand(b) && <button type="button" className="btn" onClick={() => setB(NO_BRAND)}>{tr('Clear all', 'Limpar tudo')}</button>}
        {scenes && <button type="button" className="btn" disabled={busy} onClick={() => save(true)}>{tr('Save and apply to this project', 'Salvar e aplicar neste projeto')}</button>}
        <button type="submit" className="btn primary" disabled={busy}>{tr('Save', 'Salvar')}</button></footer>
    </form></Dialog>
}

/** A scene with the brand that is being written, drawn by the real compositor. */
function Preview({ id, brand }: { id: string; brand: Brand }) {
  const [src, setSrc] = useState(''), key = JSON.stringify(readBrand(brand))
  useEffect(() => {
    let live = true
    const t = setTimeout(() => { drawScene(id, false, readBrand(JSON.parse(key))).then(u => { if (live) setSrc(u); else URL.revokeObjectURL(u) }).catch(() => {}) }, 250)
    return () => { live = false; clearTimeout(t) }
  }, [id, key])
  useEffect(() => () => { if (src) URL.revokeObjectURL(src) }, [src])
  return <span className="tpl-thumb">{src && <img src={src} alt="" />}</span>
}
