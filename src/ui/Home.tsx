import { useCallback, useEffect, useRef, useState } from 'react'
import { useLink } from '../agent/link'
import { nameOf, setLang, tr, useLang } from '../i18n'
import { projectDuration, uid, fmtTime } from '../model/ops'
import { TEMPLATES, type Template } from '../model/templates'
import { FORMATS, type Format, type Project } from '../model/types'
import { db, type ProjectRow } from '../store/db'
import { restore, saveCopy } from '../store/backup'
import { isLogo } from '../store/brand'
import { closeProject, createProject, openProject } from '../store/editor'
import { KIT, deleteMedia, loadLibrary, usedMedia, useLibrary } from '../store/library'
import { letGo } from '../store/offline'
import { OfflineDialog, Safety } from './Backup'
import { BrandDialog } from './Brand'
import { TemplateThumb, addTemplate } from './scene-draw'
import { MyScenes, isSceneName, openFile as openSceneFile } from './MyScenes'
import { CopyDialog } from './Variants'
import { InstallButton } from './Install'
import { ReadyVideos } from './Videos'
import { Dialog, Icon, Menu, SlotFrame, oops, toast } from './bits'

export const go = (hash: string) => { location.hash = hash }
const TINT: Record<string, string> = { landscape: 'blue', vertical: 'red', square: 'green', thumbnail: 'gold' }

async function start(f: Pick<Format, 'w' | 'h' | 'kind'> & { name: string }, tpl?: Template) {
  try {
    const p = await createProject({ name: f.name, kind: f.kind, width: f.w, height: f.h })
    if (tpl) {
      await loadLibrary()
      await openProject(p.id)
      addTemplate(tpl.id, 0)
    }
    go(`#/edit/${p.id}`)
  } catch (e) { oops(e) }
}

/** The links the STARVAULT team shares with creators on Discord. */
const LINKS: { icon: string; en: string; pt: string; about: string; aboutPt: string; url: string }[] = [
  { icon: 'doc', en: 'Creator Program', pt: 'Programa de criadores', about: 'How it works, perks, bounties and terms. PDF on Google Drive.', aboutPt: 'Como funciona, vantagens, recompensas e termos. PDF no Google Drive.', url: 'https://drive.google.com/file/d/1QkS4NwCPoMAieZN_LJzHv7Bq9zqzvdmJ/view?usp=sharing' },
  { icon: 'badge', en: 'Claim the creator role', pt: 'Pedir o cargo de criador', about: 'The form that opens the Creator Hub on Discord.', aboutPt: 'O formulário que libera o Creator Hub no Discord.', url: 'https://forms.gle/HQSPp7xcSHXPC6pp8' },
  { icon: 'folder', en: 'Creator Kit', pt: 'Kit de criador', about: 'The original clips, art and logos, on Google Drive.', aboutPt: 'Os clipes, artes e logos originais, no Google Drive.', url: 'https://drive.google.com/drive/folders/1kFXrvGUwdOO08bAIZWEDMGjMxJRfW0Ub?usp=sharing' },
  { icon: 'camera', en: 'PC Spectator app', pt: 'App PC Spectator', about: 'Watch matches and replays on your PC with a free camera. On Steam.', aboutPt: 'Assista a partidas e replays no PC com câmera livre. Na Steam.', url: 'https://store.steampowered.com/app/4112090/STARVAULT_PC_Spectator/' },
]

export function Header({ here }: { here: 'home' | 'agents' | 'gallery' }) {
  const { lang } = useLang(), on = useLink(s => s.state === 'on')
  return <header className="site-head">
    <a className="brand" href="#/"><img src={`${KIT}img/logo-starvault.webp`} alt="STARVAULT" width="168" height="24" /><span>Video Creator</span></a>
    <nav><a href="#/" aria-current={here === 'home' ? 'page' : undefined}>{tr('Projects', 'Projetos')}</a><a href="#/agents" aria-current={here === 'agents' ? 'page' : undefined}>{tr('For agents', 'Para agentes')}{on && <i className="dot" title={tr('Connected', 'Conectado')} />}</a><a href="#/gallery" data-more aria-current={here === 'gallery' ? 'page' : undefined}>{tr('Gallery', 'Galeria')}</a><a href="#/creators">{tr('Creators', 'Criadores')}</a>
      <button type="button" className="lang" onClick={() => setLang(lang === 'pt' ? 'en' : 'pt')} lang={lang === 'pt' ? 'en' : 'pt'} aria-label={lang === 'pt' ? 'English (EN)' : 'Português (PT)'}><span data-wide>{lang === 'pt' ? 'English' : 'Português'}</span><span data-narrow>{lang === 'pt' ? 'EN' : 'PT'}</span></button></nav>
  </header>
}

export function Home({ at }: { at?: string }) {
  const [rows, setRows] = useState<ProjectRow[] | null>(null), [custom, setCustom] = useState(false), [pickFor, setPickFor] = useState<Template | null>(null), [gone, setGone] = useState<Project | null>(null), [brand, setBrand] = useState(false)
  const file = useRef<HTMLInputElement>(null), kitError = useLibrary(s => s.error)
  const refresh = useCallback(async () => {
    try { setRows((await db.projects()).sort((a, b) => b.project.updated - a.project.updated)) } catch (e) { setRows([]); oops(e) }
  }, [])
  useEffect(() => { document.title = 'Starvault Video Creator'; void closeProject().then(refresh) }, [refresh])
  const loaded = !!rows
  useEffect(() => { if (!loaded) return; if (at === 'creators') document.getElementById('creators')?.scrollIntoView(); else scrollTo(0, 0) }, [at, loaded])

  const openFile = async (f?: File) => { if (!f) return; if (isSceneName(f.name)) { void openSceneFile(f); return } try { const r = await restore([f]), p = r.added[0]; if (r.failed.length) throw new Error(r.failed[0]); toast(p ? tr('Project added', 'Projeto adicionado') : r.scenes ? tr('Scenes added', 'Cenas adicionadas') : tr('It is already here', 'Ele já está aqui')); if (r.added.length === 1) go(`#/edit/${p.id}`); else await refresh() } catch (e) { oops(new Error(tr('That file is not a Starvault project: ', 'Este arquivo não é um projeto Starvault: ') + (e as Error).message)) } }
  const remove = async (p: Project) => {
    await db.deleteProject(p.id); setGone(null); void letGo(p.id).catch(() => {})
    const still = new Set((await db.projects()).flatMap(r => usedMedia(r.project)))
    for (const id of usedMedia(p)) if (!still.has(id) && !isLogo(id)) await deleteMedia(id)
    await refresh()
  }
  const main = FORMATS.filter(f => TINT[f.id]), more = FORMATS.filter(f => !TINT[f.id])

  return <div className="home"><Header here="home" />
    <main>
      <section className="make" style={{ ['--art' as string]: `url("${new URL(`${KIT}img/art-open-beta-empty-arena.webp`, location.href)}")` }}>
        <h1>{tr('Make a STARVAULT video', 'Crie um vídeo de STARVAULT')}</h1>
        <p>{tr('Official clips, heroes and skills are already here. Pick a size and start editing in the browser.', 'Os clipes, heróis e habilidades oficiais já estão aqui. Escolha um tamanho e edite direto no navegador.')}</p>
        <div className="slots">{main.map((f, i) => <button type="button" key={f.id} className={`slot ${TINT[f.id]}`} style={{ ['--i' as string]: i }} onClick={() => start({ ...f, name: nameOf(f) })}>
          <SlotFrame lit={i + 1} /><span className="ratio"><i style={{ aspectRatio: `${f.w}/${f.h}`, [f.w >= f.h ? 'width' : 'height']: '100%' }} /></span><strong>{nameOf(f)}</strong><small>{f.w} × {f.h}</small><em>{tr(f.use, f.usePt)}</em></button>)}</div>
        <div className="more-formats">{more.map(f => <button type="button" key={f.id} className="btn" onClick={() => start({ ...f, name: nameOf(f) })}>{nameOf(f)}</button>)}<button type="button" className="btn" onClick={() => setCustom(true)}>{tr('Custom size', 'Tamanho personalizado')}</button><InstallButton /></div>
      </section>

      {kitError && <p className="banner bad">{tr('Part of the library did not load: ', 'Parte da biblioteca não carregou: ')}{kitError}</p>}

      <section className="block"><div className="block-head"><h2>{tr('Your projects', 'Seus projetos')}</h2><button type="button" className="btn" onClick={() => file.current?.click()}><Icon name="upload" size={17} />{tr('Open a project file', 'Abrir arquivo de projeto')}</button><input ref={file} type="file" hidden accept=".starvault,application/json,application/octet-stream" onChange={e => { void openFile(e.target.files?.[0]); e.target.value = '' }} /></div>
        {rows && !rows.length && <p className="empty">{tr('No projects yet. Pick a size above, or start from one of the scenes below.', 'Nenhum projeto ainda. Escolha um tamanho acima ou comece por uma das cenas abaixo.')}</p>}
        <ul className="projects">{rows?.map(r => <ProjectCard key={r.id} row={r} onChange={refresh} onDelete={() => setGone(r.project)} />)}</ul>
        {!!rows?.length && <p className="hint">{tr('Projects stay in this browser and are not uploaded. ', 'Os projetos ficam neste navegador e não são enviados a lugar nenhum. ')}<button type="button" className="link" onClick={() => document.getElementById('safety')?.scrollIntoView({ behavior: 'smooth' })}>{tr('How to keep a copy', 'Como guardar uma cópia')}</button></p>}
      </section>

      <ReadyVideos />

      <section className="block"><div className="block-head"><h2>{tr('Start from a scene', 'Comece por uma cena')}</h2><button type="button" className="btn" onClick={() => setBrand(true)}><Icon name="badge" size={17} />{tr('Channel brand', 'Marca do canal')}</button></div>
        <MyScenes home />
        <ul className="scene-grid">{TEMPLATES.map(t => <li key={t.id}><button type="button" className="scene" onClick={() => setPickFor(t)}><TemplateThumb id={t.id} /><strong>{nameOf(t)}</strong><small>{tr(t.about, t.aboutPt)}</small></button></li>)}</ul>
      </section>

      <Safety rows={rows} onChange={refresh} />

      <section className="block creators" id="creators"><div className="block-head"><h2>{tr('For STARVAULT creators', 'Para criadores de STARVAULT')}</h2></div>
        <p>{tr('The game has a Creator Program for YouTube, TikTok and Twitch, open to channels of any size. Members talk to the developers and can get perks, bounties and paid work.', 'O jogo tem um programa de criadores para YouTube, TikTok e Twitch, aberto a canais de qualquer tamanho. Quem participa fala com os desenvolvedores e pode receber vantagens, recompensas e trabalhos pagos.')}</p>
        <ul className="links">{LINKS.map(l => <li key={l.url}><a href={l.url} target="_blank" rel="noreferrer"><Icon name={l.icon} size={26} /><span><strong>{tr(l.en, l.pt)}</strong><small>{tr(l.about, l.aboutPt)}</small></span></a></li>)}</ul>
      </section>
    </main>
    <footer className="site-foot"><p>{tr('Community tool, not an official Theia Games product. STARVAULT and the kit art belong to Theia Games and come from their Creator & Press Kit.', 'Ferramenta da comunidade, não é um produto oficial da Theia Games. STARVAULT e as artes do kit pertencem à Theia Games e vêm do Creator & Press Kit.')}</p>
      <p>{tr('Visits are counted with GoatCounter, without cookies: only which screen was opened, never what you make.', 'As visitas são contadas com o GoatCounter, sem cookies: só qual tela foi aberta, nunca o que você cria.')}</p>
      <p><a href="https://discord.com/invite/starvaultvr" target="_blank" rel="noreferrer">{tr('STARVAULT Discord', 'Discord do STARVAULT')}</a></p></footer>

    {brand && <BrandDialog onClose={() => setBrand(false)} />}
    {custom && <CustomSize onClose={() => setCustom(false)} />}
    {pickFor && <Dialog title={nameOf(pickFor)} onClose={() => setPickFor(null)}><p>{tr('Which size should it have?', 'Em qual tamanho?')}</p><div className="choice">{FORMATS.filter(f => pickFor.for === 'any' || pickFor.for === f.kind).map(f => <button type="button" className="btn" key={f.id} onClick={() => start({ ...f, name: nameOf(pickFor) }, pickFor)}>{nameOf(f)}<small>{f.w} × {f.h}</small></button>)}</div></Dialog>}
    {gone && <Dialog title={tr('Delete this project?', 'Excluir este projeto?')} onClose={() => setGone(null)}><p>{tr(`“${gone.name}” and the files only it uses will be erased from this browser. This cannot be undone.`, `“${gone.name}” e os arquivos que só ele usa serão apagados deste navegador. Não dá para desfazer.`)}</p>
      <footer><button type="button" className="btn" onClick={() => setGone(null)}>{tr('Keep it', 'Manter')}</button><button type="button" className="btn danger" onClick={() => remove(gone).catch(oops)}>{tr('Delete project', 'Excluir projeto')}</button></footer></Dialog>}
  </div>
}

function ProjectCard({ row, onChange, onDelete }: { row: ProjectRow; onChange: () => void; onDelete: () => void }) {
  const p = row.project, [url, setUrl] = useState(''), [naming, setNaming] = useState(false), [copies, setCopies] = useState<'' | 'sizes' | 'language'>(''), [offline, setOffline] = useState(false)
  useEffect(() => { if (!row.cover) return; const u = URL.createObjectURL(row.cover); setUrl(u); return () => URL.revokeObjectURL(u) }, [row.cover])
  const rename = async (name: string) => { setNaming(false); if (name.trim() && name !== p.name) { const now = (await db.project(p.id)) ?? row; await db.saveProject({ ...now, project: { ...now.project, name: name.trim().slice(0, 120) } }); onChange() } }
  return <li className="project">
    <a href={`#/edit/${p.id}`} className="cover" aria-label={p.name}>{url ? <img src={url} alt="" /> : <span className="no-cover"><Icon name={p.kind === 'video' ? 'film' : 'image'} size={34} /></span>}<b>{p.kind === 'video' ? fmtTime(projectDuration(p), p.fps).slice(0, 5) : tr('Image', 'Imagem')}</b></a>
    <div className="project-foot">{naming ? <input autoFocus defaultValue={p.name} aria-label={tr('Project name', 'Nome do projeto')} onBlur={e => rename(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setNaming(false) }} /> : <div><strong>{p.name}</strong><small>{p.width} × {p.height}, {new Date(p.updated).toLocaleDateString(tr('en', 'pt-BR'), { day: 'numeric', month: 'short' })}</small></div>}
      <Menu label={tr(`Options for ${p.name}`, `Opções de ${p.name}`)} items={[
        { label: tr('Rename', 'Renomear'), run: () => setNaming(true) },
        { label: tr('Duplicate', 'Duplicar'), run: () => { const id = uid('p'); db.project(p.id).then(now => now ?? row).then(now => db.saveProject({ id, cover: now.cover, project: { ...now.project, id, name: tr(`${p.name} (copy)`, `${p.name} (cópia)`), updated: Date.now() } })).then(onChange).catch(oops) } },
        { label: tr('Make other sizes', 'Fazer outros tamanhos'), run: () => setCopies('sizes') },
        { label: tr('Copy in another language', 'Copiar em outro idioma'), run: () => setCopies('language') },
        { label: tr('Save as file', 'Salvar como arquivo'), run: () => { db.project(p.id).then(now => saveCopy(now?.project ?? p)).catch(oops) } },
        { label: tr('Keep for offline use', 'Deixar disponível sem internet'), run: () => setOffline(true) },
        { label: tr('Delete', 'Excluir'), bad: true, run: onDelete },
      ]} /></div>
    {offline && <OfflineDialog project={p} onClose={() => setOffline(false)} />}
    {copies && <CopyDialog kind={copies} project={p} onMade={onChange} onClose={() => setCopies('')} />}
  </li>
}

function CustomSize({ onClose }: { onClose: () => void }) {
  const [w, setW] = useState('1920'), [h, setH] = useState('1080'), [kind, setKind] = useState<'video' | 'image'>('video')
  const ok = [w, h].every(v => +v >= 16 && +v <= 7680 && Number.isInteger(+v))
  return <Dialog title={tr('Custom size', 'Tamanho personalizado')} onClose={onClose}><form onSubmit={e => { e.preventDefault(); if (ok) void start({ w: +w, h: +h, kind, name: `${w} × ${h}` }) }}>
    <div className="pair"><label className="field"><span>{tr('Width', 'Largura')}</span><input inputMode="numeric" value={w} onChange={e => setW(e.target.value)} autoFocus /></label><label className="field"><span>{tr('Height', 'Altura')}</span><input inputMode="numeric" value={h} onChange={e => setH(e.target.value)} /></label></div>
    <div className="seg">{(['video', 'image'] as const).map(k => <button type="button" key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>{k === 'video' ? tr('Video', 'Vídeo') : tr('Image', 'Imagem')}</button>)}</div>
    {!ok && <p className="hint bad">{tr('Use whole numbers from 16 to 7680.', 'Use números inteiros de 16 a 7680.')}</p>}
    <footer><button type="submit" className="btn primary" disabled={!ok}>{tr('Create', 'Criar')}</button></footer></form></Dialog>
}
