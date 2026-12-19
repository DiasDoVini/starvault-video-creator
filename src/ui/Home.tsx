import { useCallback, useEffect, useRef, useState } from 'react'
import { useLink } from '../agent/link'
import { download, fileName } from '../engine/export'
import { nameOf, setLang, tr, useLang } from '../i18n'
import { projectDuration, uid, fmtTime } from '../model/ops'
import { TEMPLATES, type Template } from '../model/templates'
import { FORMATS, type Format, type Project } from '../model/types'
import { db, type ProjectRow } from '../store/db'
import { addProject, closeProject, createProject, openProject } from '../store/editor'
import { KIT, deleteMedia, loadLibrary, packProject, unpackProject, usedMedia, useLibrary } from '../store/library'
import { TemplateThumb, addTemplate } from './Library'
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

export function Header({ here }: { here: 'home' | 'agents' }) {
  const { lang } = useLang(), on = useLink(s => s.state === 'on')
  return <header className="site-head">
    <a className="brand" href="#/"><img src={`${KIT}img/logo-starvault.webp`} alt="STARVAULT" width="168" height="24" /><span>Video Creator</span></a>
    <nav><a href="#/" aria-current={here === 'home' ? 'page' : undefined}>{tr('Projects', 'Projetos')}</a><a href="#/agents" aria-current={here === 'agents' ? 'page' : undefined}>{tr('For agents', 'Para agentes')}{on && <i className="dot" title={tr('Connected', 'Conectado')} />}</a>
      <button type="button" className="lang" onClick={() => setLang(lang === 'pt' ? 'en' : 'pt')} lang={lang === 'pt' ? 'en' : 'pt'}>{lang === 'pt' ? 'English' : 'Português'}</button></nav>
  </header>
}

export function Home() {
  const [rows, setRows] = useState<ProjectRow[] | null>(null), [custom, setCustom] = useState(false), [pickFor, setPickFor] = useState<Template | null>(null), [gone, setGone] = useState<Project | null>(null), [space, setSpace] = useState('')
  const file = useRef<HTMLInputElement>(null), kitError = useLibrary(s => s.error)
  const refresh = useCallback(async () => {
    try { setRows((await db.projects()).sort((a, b) => b.project.updated - a.project.updated)) } catch (e) { setRows([]); oops(e) }
    const s = await navigator.storage?.estimate?.().catch(() => null)
    if (s?.usage) setSpace(`${(s.usage / 1e6).toFixed(s.usage < 1e7 ? 1 : 0)} MB`)
  }, [])
  useEffect(() => { document.title = 'Starvault Video Creator'; void closeProject().then(refresh) }, [refresh])

  const openFile = async (f?: File) => { if (!f) return; try { await loadLibrary(); const p = await addProject(await unpackProject(f)); toast(tr('Project added', 'Projeto adicionado')); go(`#/edit/${p.id}`) } catch (e) { oops(new Error(tr('That file is not a Starvault project: ', 'Este arquivo não é um projeto Starvault: ') + (e as Error).message)) } }
  const remove = async (p: Project) => {
    await db.deleteProject(p.id); setGone(null)
    const still = new Set((await db.projects()).flatMap(r => usedMedia(r.project)))
    for (const id of usedMedia(p)) if (!still.has(id)) await deleteMedia(id)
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
        <div className="more-formats">{more.map(f => <button type="button" key={f.id} className="btn" onClick={() => start({ ...f, name: nameOf(f) })}>{nameOf(f)}</button>)}<button type="button" className="btn" onClick={() => setCustom(true)}>{tr('Custom size', 'Tamanho personalizado')}</button></div>
      </section>

      {kitError && <p className="banner bad">{tr('Part of the library did not load: ', 'Parte da biblioteca não carregou: ')}{kitError}</p>}

      <section className="block"><div className="block-head"><h2>{tr('Your projects', 'Seus projetos')}</h2><button type="button" className="btn" onClick={() => file.current?.click()}><Icon name="upload" size={17} />{tr('Open a project file', 'Abrir arquivo de projeto')}</button><input ref={file} type="file" hidden accept=".starvault,application/json,application/octet-stream" onChange={e => { void openFile(e.target.files?.[0]); e.target.value = '' }} /></div>
        {rows && !rows.length && <p className="empty">{tr('No projects yet. Pick a size above, or start from one of the scenes below.', 'Nenhum projeto ainda. Escolha um tamanho acima ou comece por uma das cenas abaixo.')}</p>}
        <ul className="projects">{rows?.map(r => <ProjectCard key={r.id} row={r} onChange={refresh} onDelete={() => setGone(r.project)} />)}</ul>
        <p className="hint">{tr('Projects and files you import stay in this browser and are not uploaded. Clearing the browser data erases them, so save a project file of anything important.', 'Projetos e arquivos importados ficam neste navegador e não são enviados a lugar nenhum. Limpar os dados do navegador apaga tudo, então salve um arquivo do que for importante.')}{space && ` ${tr('In use now', 'Em uso agora')}: ${space}.`}</p>
      </section>

      <section className="block"><div className="block-head"><h2>{tr('Start from a scene', 'Comece por uma cena')}</h2></div>
        <ul className="scene-grid">{TEMPLATES.map(t => <li key={t.id}><button type="button" className="scene" onClick={() => setPickFor(t)}><TemplateThumb id={t.id} /><strong>{nameOf(t)}</strong><small>{tr(t.about, t.aboutPt)}</small></button></li>)}</ul>
      </section>
    </main>
    <footer className="site-foot"><p>{tr('Community tool, not an official Theia Games product. STARVAULT and the kit art belong to Theia Games and come from their Creator & Press Kit.', 'Ferramenta da comunidade, não é um produto oficial da Theia Games. STARVAULT e as artes do kit pertencem à Theia Games e vêm do Creator & Press Kit.')}</p>
      <p><a href="https://discord.com/invite/starvaultvr" target="_blank" rel="noreferrer">{tr('STARVAULT Discord', 'Discord do STARVAULT')}</a></p></footer>

    {custom && <CustomSize onClose={() => setCustom(false)} />}
    {pickFor && <Dialog title={nameOf(pickFor)} onClose={() => setPickFor(null)}><p>{tr('Which size should it have?', 'Em qual tamanho?')}</p><div className="choice">{FORMATS.filter(f => pickFor.for === 'any' || pickFor.for === f.kind).map(f => <button type="button" className="btn" key={f.id} onClick={() => start({ ...f, name: nameOf(pickFor) }, pickFor)}>{nameOf(f)}<small>{f.w} × {f.h}</small></button>)}</div></Dialog>}
    {gone && <Dialog title={tr('Delete this project?', 'Excluir este projeto?')} onClose={() => setGone(null)}><p>{tr(`“${gone.name}” and the files only it uses will be erased from this browser. This cannot be undone.`, `“${gone.name}” e os arquivos que só ele usa serão apagados deste navegador. Não dá para desfazer.`)}</p>
      <footer><button type="button" className="btn" onClick={() => setGone(null)}>{tr('Keep it', 'Manter')}</button><button type="button" className="btn danger" onClick={() => remove(gone).catch(oops)}>{tr('Delete project', 'Excluir projeto')}</button></footer></Dialog>}
  </div>
}

function ProjectCard({ row, onChange, onDelete }: { row: ProjectRow; onChange: () => void; onDelete: () => void }) {
  const p = row.project, [url, setUrl] = useState(''), [naming, setNaming] = useState(false)
  useEffect(() => { if (!row.cover) return; const u = URL.createObjectURL(row.cover); setUrl(u); return () => URL.revokeObjectURL(u) }, [row.cover])
  const rename = async (name: string) => { setNaming(false); if (name.trim() && name !== p.name) { await db.saveProject({ ...row, project: { ...p, name: name.trim().slice(0, 120) } }); onChange() } }
  return <li className="project">
    <a href={`#/edit/${p.id}`} className="cover" aria-label={p.name}>{url ? <img src={url} alt="" /> : <span className="no-cover"><Icon name={p.kind === 'video' ? 'film' : 'image'} size={34} /></span>}<b>{p.kind === 'video' ? fmtTime(projectDuration(p), p.fps).slice(0, 5) : tr('Image', 'Imagem')}</b></a>
    <div className="project-foot">{naming ? <input autoFocus defaultValue={p.name} aria-label={tr('Project name', 'Nome do projeto')} onBlur={e => rename(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setNaming(false) }} /> : <div><strong>{p.name}</strong><small>{p.width} × {p.height}, {new Date(p.updated).toLocaleDateString(tr('en', 'pt-BR'), { day: 'numeric', month: 'short' })}</small></div>}
      <Menu label={tr(`Options for ${p.name}`, `Opções de ${p.name}`)} items={[
        { label: tr('Rename', 'Renomear'), run: () => setNaming(true) },
        { label: tr('Duplicate', 'Duplicar'), run: () => { const id = uid('p'); db.saveProject({ id, cover: row.cover, project: { ...p, id, name: tr(`${p.name} (copy)`, `${p.name} (cópia)`), updated: Date.now() } }).then(onChange).catch(oops) } },
        { label: tr('Save as file', 'Salvar como arquivo'), run: () => { loadLibrary().then(() => packProject(p)).then(b => download(b, fileName(p, 'starvault'))).catch(oops) } },
        { label: tr('Delete', 'Excluir'), bad: true, run: onDelete },
      ]} /></div>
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
