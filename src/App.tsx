import { lazy, Suspense, useEffect, useState } from 'react'
import { connect, offerFromUrl, useLink } from './agent/link'
import { tr, useLang } from './i18n'
import { Home } from './ui/Home'
import { Notes } from './ui/Backup'
import { SceneHost } from './ui/MyScenes'
import { Dialog, Toasts } from './ui/bits'

// Each screen comes when it is opened: the home page shows sooner on a slow connection.
const Editor = lazy(() => import('./ui/Editor').then(m => ({ default: m.Editor })))
const Agents = lazy(() => import('./ui/Agents').then(m => ({ default: m.Agents })))
const GalleryPage = lazy(() => import('./ui/Gallery').then(m => ({ default: m.GalleryPage })))
const CalculatorPage = lazy(() => import('./ui/CalcPlans').then(m => ({ default: m.CalculatorPage })))
const ScenePage = lazy(() => import('./ui/Gallery').then(m => ({ default: m.ScenePage })))
const Wait = () => <div className="screen-wait" role="status" aria-label={tr('Loading', 'Carregando')}><span className="spinner" /></div>

const route = () => location.hash.replace(/^#\/?/, '').split('?')[0].split('/')
export function App() {
  const [path, setPath] = useState(route), { lang } = useLang(), pending = useLink(s => s.pending)
  useEffect(() => { const go = () => { offerFromUrl(); setPath(route()) }; addEventListener('hashchange', go); return () => removeEventListener('hashchange', go) }, [])
  return <div key={lang} className="app">
    <Suspense fallback={<Wait />}>{path[0] === 'edit' && path[1] ? <Editor key={path[1]} id={path[1]} /> : path[0] === 'agents' ? <Agents /> : path[0] === 'gallery' ? <GalleryPage id={path[1]} /> : path[0] === 'calculator' ? <CalculatorPage key={location.hash} /> : path[0] === 'scene' && path[1] ? <ScenePage code={path[1]} /> : <Home at={path[0]} />}</Suspense>
    {pending && <Dialog title={tr('Let an agent edit here?', 'Deixar um agente editar aqui?')} onClose={() => useLink.setState({ pending: null })}>
      <p>{tr('A Starvault MCP server on this computer wants to connect to this page. An agent using it can create and change projects, bring in files you point it to, and export videos.', 'Um servidor MCP do Starvault neste computador quer se conectar a esta página. Um agente que o utilize poderá criar e alterar projetos, trazer arquivos que você indicar e exportar vídeos.')}</p>
      <p className="hint">{tr('Allow it only if you just asked an agent to open this editor. Your browser may also ask for permission to reach this device.', 'Permita só se você acabou de pedir a um agente para abrir este editor. O navegador também pode pedir permissão para acessar este dispositivo.')}</p>
      <footer><button type="button" className="btn" onClick={() => useLink.setState({ pending: null })}>{tr('Not now', 'Agora não')}</button><button type="button" className="btn primary" onClick={() => connect(pending)}>{tr('Allow', 'Permitir')}</button></footer>
    </Dialog>}
    <SceneHost /><Toasts /><Notes />
  </div>
}
