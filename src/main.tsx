import '@fontsource-variable/teko'
import '@fontsource-variable/orbitron'
import '@fontsource-variable/saira'
import './styles.css'
import './ui/tactics.css'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { offerFromUrl, resume } from './agent/link'
import { setLang, useLang } from './i18n'
import { startBackup } from './store/backup'
import { loadLibrary } from './store/library'
import { startOffline } from './store/offline'
import { Crash } from './ui/Crash'
import { watchInstall } from './ui/Install'
import { startVisits } from './visits'

setLang(useLang.getState().lang)
watchInstall()
startVisits()
void loadLibrary()
offerFromUrl()
resume()
void startBackup().catch(console.error)
void startOffline()
// The same commands the MCP server uses, for agents that drive a browser and for anyone curious in the console.
// They load on their own after the first screen, so the home page does not wait for the whole editor.
const commands = () => import('./commands'), names: string[] = []
Object.assign(window, { starvault: { commands: names, run: async (...a: Parameters<Awaited<ReturnType<typeof commands>>['run']>) => (await commands()).run(...a) } })
createRoot(document.getElementById('root')!).render(<Crash><App /></Crash>)
const later = (f: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(f, { timeout: 4000 }) : setTimeout(f, 1500))
later(() => void commands().then(c => names.push(...c.commandNames), () => {}))
