// Everything about not losing work: copies in a folder, the backup file, working offline, and the notes that appear when something needs attention.
import { useCallback, useEffect, useRef, useState } from 'react'
import { tr, useLang } from '../i18n'
import { readProject } from '../model/ops'
import type { Project } from '../model/types'
import { allowAgain, askToKeep, chooseFolder, later, nudge, restore, saveCopy, saveEverything, stopCopies, sweep, useBackup } from '../store/backup'
import type { ProjectRow } from '../store/db'
import { useEditor } from '../store/editor'
import { loadLibrary, useLibrary } from '../store/library'
import { forgetSeen, isKept, keep, kitSpace, letGo, needs, update, useOffline, type Need } from '../store/offline'
import { useScenes } from '../store/scenes'
import { Dialog, Icon, IconButton, oops, toast } from './bits'
import './backup.css'

const bytes = (n: number) => { const f = (v: number, d: number) => v.toLocaleString(tr('en-US', 'pt-BR'), { maximumFractionDigits: d }); return n < 1e6 ? `${f(Math.ceil(n / 1e3), 0)} KB` : n < 1e9 ? `${f(n / 1e6, n < 1e7 ? 1 : 0)} MB` : `${f(n / 1e9, 1)} GB` }
const when = (t: number) => { const d = new Date(t), l = tr('en', 'pt-BR'), time = d.toLocaleTimeString(l, { hour: '2-digit', minute: '2-digit' }); return d.toDateString() === new Date().toDateString() ? tr(`today at ${time}`, `hoje às ${time}`) : `${d.toLocaleDateString(l, { day: 'numeric', month: 'short' })}, ${time}` }
const trouble = (folder: string, why: string) => ({
  ask: { text: tr(`The browser needs your OK again to save copies in “${folder}”.`, `O navegador precisa da sua permissão de novo para salvar cópias em “${folder}”.`), label: tr('Allow', 'Permitir'), run: () => allowAgain().catch(oops) },
  gone: { text: tr(`The folder “${folder}” was moved or deleted, so the copies stopped.`, `A pasta “${folder}” foi movida ou apagada, e as cópias pararam.`), label: tr('Choose a folder', 'Escolher pasta'), run: () => chooseFolder().catch(oops) },
  full: { text: tr(`There is no space left for the copies in “${folder}”. Free some space or choose another folder.`, `Não há espaço para as cópias em “${folder}”. Libere espaço ou escolha outra pasta.`), label: tr('Try again', 'Tentar de novo'), run: () => void sweep(true) },
  error: { text: tr(`The last copy to “${folder}” failed: ${why}`, `A última cópia em “${folder}” falhou: ${why}`), label: tr('Try again', 'Tentar de novo'), run: () => void sweep(true) },
})
const pick = async () => { try { if (await chooseFolder()) toast(tr('Your projects are copied to this folder from now on', 'Seus projetos passam a ser copiados para esta pasta')) } catch (e) { oops(e) } }

/** The section of the first screen. */
export function Safety({ rows, onChange }: { rows: ProjectRow[] | null; onChange: () => void }) {
  const scenes = useScenes(s => s.list.length)
  const { can, state, folder, last, why } = useBackup(), off = useOffline(), file = useRef<HTMLInputElement>(null), [busy, setBusy] = useState(false), [room, setRoom] = useState<{ used: number; left: number; safe: boolean } | null>(null), [kit, setKit] = useState(0)
  const measure = useCallback(async () => {
    const s = await navigator.storage?.estimate?.().catch(() => null), safe = await navigator.storage?.persisted?.().catch(() => false)
    if (s?.quota) setRoom({ used: s.usage ?? 0, left: Math.max(0, s.quota - (s.usage ?? 0)), safe: !!safe })
    if (off.state === 'ready') setKit((await kitSpace().catch(() => ({ seen: 0 }))).seen)
  }, [off.state])
  useEffect(() => { void measure(); if (rows) nudge(1500) }, [rows, measure])
  const back = async (list: File[]) => {
    if (!list.length) return
    setBusy(true)
    try {
      const r = await restore(list), n = r.added.length, parts = [n === 1 ? tr('1 project added', '1 projeto adicionado') : tr(`${n} projects added`, `${n} projetos adicionados`), r.same ? tr(`${r.same} already here`, `${r.same} já ${r.same === 1 ? 'estava' : 'estavam'} aqui`) : '', r.scenes ? (r.scenes === 1 ? tr('1 scene added', '1 cena adicionada') : tr(`${r.scenes} scenes added`, `${r.scenes} cenas adicionadas`)) : '', r.failed.length ? tr(`could not read: ${r.failed.join(', ')}`, `não deu para ler: ${r.failed.join(', ')}`) : ''].filter(Boolean)
      toast(parts.join('. '), { bad: !!r.failed.length }); onChange()
    } catch (e) { oops(new Error(tr('The backup was not opened: ', 'O backup não foi aberto: ') + (e as Error).message)) }
    setBusy(false)
  }
  const all = async () => { setBusy(true); try { const b = await saveEverything(); toast(tr(`${b.name}, ${bytes(b.file.size)}. Keep it outside this browser, such as on a drive or in the cloud.`, `${b.name}, ${bytes(b.file.size)}. Guarde fora deste navegador, como em um HD ou na nuvem.`)) } catch (e) { oops(e) } setBusy(false) }
  const bad = state !== 'off' && state !== 'ok' && state !== 'copying' ? trouble(folder, why)[state] : null
  return <section className="block safety" id="safety"><div className="block-head"><h2>{tr('Keep your work safe', 'Proteja seu trabalho')}</h2></div>
    <p>{tr('Projects and files you import stay in this browser and are not uploaded. Clearing the browser data erases them, so keep a copy of anything important.', 'Projetos e arquivos importados ficam neste navegador e não são enviados a lugar nenhum. Limpar os dados do navegador apaga tudo, então guarde uma cópia do que for importante.')}</p>
    <div className="safety-cards">
      <article className={bad ? 'bad' : ''}><h3><Icon name="folder" size={22} />{tr('Automatic copies', 'Cópias automáticas')}</h3>
        {!can && state === 'off' ? <p>{tr('Chrome and Edge on a computer can copy every project to a folder by themselves. This browser cannot, so it reminds you to save a copy.', 'O Chrome e o Edge no computador copiam cada projeto para uma pasta sozinhos. Este navegador não consegue, então ele lembra você de salvar uma cópia.')}</p>
          : state === 'off' ? <><p>{tr('Pick a folder once. Each project is saved there as a file while you work, with a few older versions.', 'Escolha uma pasta uma vez. Cada projeto é salvo nela como arquivo enquanto você trabalha, com algumas versões anteriores.')}</p><div className="row"><button type="button" className="btn" onClick={pick}>{tr('Choose a folder', 'Escolher pasta')}</button></div></>
            : <><p role="status">{bad ? bad.text : state === 'copying' ? tr(`Copying to “${folder}”`, `Copiando para “${folder}”`) : last ? tr(`Saved in “${folder}”. Last copy ${when(last)}.`, `Salvo em “${folder}”. Última cópia ${when(last)}.`) : tr(`Ready to copy to “${folder}”.`, `Pronto para copiar em “${folder}”.`)}</p>
              <div className="row">{bad ? <button type="button" className="btn" onClick={bad.run}>{bad.label}</button> : <button type="button" className="btn" disabled={state === 'copying'} onClick={() => sweep(true)}>{tr('Copy now', 'Copiar agora')}</button>}
                <button type="button" className="link" onClick={pick}>{tr('Change folder', 'Trocar pasta')}</button><button type="button" className="link" onClick={() => stopCopies().then(() => toast(tr('Copies stopped. The files in the folder stay there.', 'Cópias paradas. Os arquivos da pasta continuam lá.'))).catch(oops)}>{tr('Stop', 'Parar')}</button></div></>}
      </article>
      <article><h3><Icon name="download" size={22} />{tr('One file with everything', 'Um arquivo com tudo')}</h3>
        <p>{tr('Projects, imported files, your scenes and your channel brand. Open it on another computer or phone to go on from there. It only adds: nothing here is replaced.', 'Projetos, arquivos importados, suas cenas e a marca do canal. Abra em outro computador ou celular para continuar de lá. Ele só adiciona: nada daqui é substituído.')}</p>
        <div className="row"><button type="button" className="btn" disabled={busy || !(rows?.length || scenes)} onClick={all}>{tr('Back up everything', 'Fazer backup de tudo')}</button><button type="button" className="btn" disabled={busy} onClick={() => file.current?.click()}>{tr('Bring back a backup', 'Restaurar um backup')}</button></div>
        <input ref={file} type="file" multiple hidden accept=".starvault,application/octet-stream" onChange={e => { void back([...(e.target.files ?? [])]); e.target.value = '' }} />
      </article>
      <article><h3><Icon name="badge" size={22} />{tr('Without internet', 'Sem internet')}</h3>
        {off.state === 'none' ? <p>{tr('This browser or address cannot keep the site for use without internet.', 'Este navegador ou endereço não consegue guardar o site para usar sem internet.')}</p> : <>
          <p role="status">{off.state === 'starting' ? tr('Saving the editor for use without internet.', 'Guardando o editor para usar sem internet.') : tr('The editor, your projects and the clips you already used open without internet.', 'O editor, seus projetos e os clipes que você já usou abrem sem internet.')}</p>
          <p className="hint">{tr('Still needs it: library clips and pictures you have not used yet, and the links to other sites. To be sure, use “Keep for offline use” in the options of a project.', 'Ainda precisa dela: clipes e imagens da biblioteca que você não usou e os links para outros sites. Para garantir, use “Deixar disponível sem internet” nas opções do projeto.')}</p>
          {kit > 1e6 && <div className="row"><span className="hint">{tr(`Downloaded clips: ${bytes(kit)}`, `Clipes baixados: ${bytes(kit)}`)}</span><button type="button" className="link" onClick={() => forgetSeen().then(measure).catch(oops)}>{tr('Clear', 'Limpar')}</button></div>}</>}
      </article>
    </div>
    {room && <div className="space"><span className="space-bar"><i style={{ width: `${Math.max(1, Math.min(100, (room.used / (room.used + room.left)) * 100))}%` }} /></span>
      <p className="hint">{tr(`About ${bytes(room.used)} in use, ${bytes(room.left)} free for this site.`, `Cerca de ${bytes(room.used)} em uso, ${bytes(room.left)} livres para este site.`)} {room.safe ? tr('The browser will not erase it by itself.', 'O navegador não apaga isso sozinho.') : <>{tr('If the disk fills up, the browser may erase it.', 'Se o disco encher, o navegador pode apagar.')} {!!navigator.storage?.persist && <button type="button" className="link" onClick={() => askToKeep(true).then(ok => { toast(ok ? tr('The browser agreed to keep your projects', 'O navegador aceitou manter seus projetos') : tr('The browser did not agree this time. It usually does after you use the site more or add it to the home screen.', 'O navegador não aceitou desta vez. Ele costuma aceitar depois de mais uso ou com o site na tela inicial.')); return measure() }).catch(oops)}>{tr('Ask it not to', 'Pedir para manter')}</button>}</>}</p></div>}
  </section>
}

/** At most one note at a time, the most important first. Closing it lasts until the page is opened again or the matter changes. */
export function Notes() {
  useLang()
  const { state, folder, why, remind, can } = useBackup(), off = useOffline(), project = useEditor(s => s.project), library = useLibrary(s => s.ready), [shut, setShut] = useState<string[]>([]), [miss, setMiss] = useState(0), [busy, setBusy] = useState(false)
  const id = project?.id
  useEffect(() => {
    setMiss(0)
    const p = useEditor.getState().project
    if (off.online || off.state !== 'ready' || !p || !library) return
    let live = true
    void needs(p).then(l => { if (live) setMiss(new Set(l.filter(n => !n.at && /^kit\/(img|video|audio)\//.test(n.path)).map(n => n.path)).size) }).catch(() => {})
    return () => { live = false }
  }, [id, off.online, off.state, library])
  const bad = state === 'ask' || state === 'gone' || state === 'full' || state === 'error' ? trouble(folder, why)[state] : null
  const list = [
    bad && { key: `copy-${state}`, text: bad.text, act: [{ label: bad.label, run: bad.run }] },
    off.update && { key: 'update', text: tr('A new version of the editor is ready. Your work is saved before it changes.', 'Há uma versão nova do editor. Seu trabalho é salvo antes da troca.'), act: [{ label: tr('Update', 'Atualizar'), run: async () => { setBusy(true); if (!(await update())) { setBusy(false); toast(tr('The project could not be saved, so the version stays. Free some space first.', 'O projeto não pôde ser salvo, então a versão continua. Libere espaço primeiro.'), { bad: true }) } } }] },
    remind && project?.id === remind.id && { key: 'remind', text: tr('This project only exists in this browser.', 'Este projeto só existe neste navegador.'), shut: later, act: [...(can ? [{ label: tr('Copy to a folder', 'Copiar para uma pasta'), run: pick }] : []), { label: tr('Save a copy', 'Salvar uma cópia'), run: () => saveCopy(project).catch(oops) }] },
    !!miss && { key: `miss-${id}`, text: miss === 1 ? tr('You are offline, and 1 file of this project was not downloaded. It shows up when the internet is back.', 'Você está sem internet, e 1 arquivo deste projeto não foi baixado. Ele aparece quando a internet voltar.') : tr(`You are offline, and ${miss} files of this project were not downloaded. They show up when the internet is back.`, `Você está sem internet, e ${miss} arquivos deste projeto não foram baixados. Eles aparecem quando a internet voltar.`), act: [] },
  ].flatMap(n => (n && !shut.includes(n.key) ? [n as { key: string; text: string; shut?: () => void; act: { label: string; run: () => unknown }[] }] : []))
  const n = list[0]
  if (!n) return null
  return <div className="note" role="status"><p>{n.text}</p><IconButton icon="close" label={tr('Close', 'Fechar')} onClick={() => { if (n.shut) n.shut(); else setShut([...shut, n.key]) }} />
    {!!n.act.length && <div className="row">{n.act.map((a, i) => <button type="button" key={a.label} className={`btn small ${i ? '' : 'primary'}`} disabled={busy} onClick={() => void a.run()}>{a.label}</button>)}</div>}</div>
}

/** "Keep for offline use", for one project. */
export function OfflineDialog({ project, onClose }: { project: Project; onClose: () => void }) {
  const state = useOffline(s => s.state), online = useOffline(s => s.online), [p] = useState(() => readProject(project)), [list, setList] = useState<Need[] | null>(null), [done, setDone] = useState<number | null>(null), [kept, setKept] = useState(() => isKept(project.id)), [bad, setBad] = useState(''), stop = useRef<AbortController | null>(null)
  const look = useCallback(() => loadLibrary().then(() => needs(p)).then(setList).catch(e => setBad((e as Error).message)), [p])
  useEffect(() => { if (state === 'ready') void look(); return () => stop.current?.abort() }, [look, state])
  const total = list?.reduce((n, f) => n + f.bytes, 0) ?? 0, miss = list?.reduce((n, f) => n + (f.at ? 0 : f.bytes), 0) ?? 0, own = p.tracks.some(t => t.clips.some(c => c.asset?.startsWith('user:'))), ready = kept && !miss
  const go = async () => {
    const c = (stop.current = new AbortController()); setBad(''); setDone(total - miss)
    try { await keep(p, setDone, c.signal); setKept(true); void askToKeep() } catch (e) { if (!c.signal.aborted) setBad((e as Error).message === 'full' ? tr('There is not enough space in this browser for these files.', 'Não há espaço neste navegador para esses arquivos.') : tr(`The download stopped: ${(e as Error).message}`, `O download parou: ${(e as Error).message}`)) }
    if (!c.signal.aborted) { setDone(null); await look() }
  }
  return <Dialog title={tr('Keep for offline use', 'Deixar disponível sem internet')} onClose={onClose}>
    {state !== 'ready' ? <p>{state === 'starting' ? tr('The editor is still being saved for offline use. Try again in a moment.', 'O editor ainda está sendo guardado para uso sem internet. Tente de novo em instantes.') : tr('This browser or address cannot keep the site for use without internet.', 'Este navegador ou endereço não consegue guardar o site para usar sem internet.')}</p> : <>
      <p>{!list ? tr('Checking the files', 'Conferindo os arquivos') : done !== null ? tr(`Downloading: ${bytes(done)} of ${bytes(total)}`, `Baixando: ${bytes(done)} de ${bytes(total)}`) : ready ? tr(`Ready. “${p.name}” opens, plays and exports without internet. Its ${bytes(total)} from the library stay in this browser.`, `Pronto. “${p.name}” abre, toca e exporta sem internet. Os ${bytes(total)} da biblioteca ficam neste navegador.`)
        : !total ? tr('This project uses nothing from the library, so it already opens without internet.', 'Este projeto não usa nada da biblioteca, então já abre sem internet.') : tr(`Downloads what “${p.name}” uses from the library and keeps it in this browser: ${bytes(total)}${!miss ? ', already downloaded' : miss < total ? `, of which ${bytes(miss)} still missing` : ''}.`, `Baixa o que “${p.name}” usa da biblioteca e guarda neste navegador: ${bytes(total)}${!miss ? ', já baixados' : miss < total ? `, dos quais faltam ${bytes(miss)}` : ''}.`)}</p>
      {done !== null && <progress max={total || 1} value={done} />}
      {own && <p className="hint">{tr('The files you imported are already here.', 'Os arquivos que você importou já estão aqui.')}</p>}
      {kept && !!miss && done === null && <p className="hint">{tr('The project changed since the last download.', 'O projeto mudou desde o último download.')}</p>}
      {!online && !!miss && <p className="hint bad">{tr('You are offline now. Connect to download.', 'Você está sem internet agora. Conecte para baixar.')}</p>}</>}
    {bad && <p className="bad" role="alert">{bad}</p>}
    <footer>{kept && done === null && <button type="button" className="btn" onClick={() => letGo(p.id).then(() => { setKept(false); return look() }).catch(oops)}>{tr('Stop keeping', 'Não guardar mais')}</button>}
      {done !== null ? <button type="button" className="btn" onClick={() => { stop.current?.abort(); setDone(null); void look() }}>{tr('Cancel', 'Cancelar')}</button> : state === 'ready' && !!total && !ready ? <button type="button" className="btn primary" disabled={!list || (!online && !!miss)} onClick={go}>{miss ? tr(`Download ${bytes(miss)}`, `Baixar ${bytes(miss)}`) : tr('Keep it', 'Guardar')}</button> : <button type="button" className="btn primary" onClick={onClose}>{tr('Done', 'Pronto')}</button>}</footer>
  </Dialog>
}
