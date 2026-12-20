import '@fontsource-variable/teko'
import '@fontsource-variable/orbitron'
import '@fontsource-variable/saira'
import './styles.css'
import './ui/tactics.css'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { offerFromUrl, resume } from './agent/link'
import { commandNames, run } from './commands'
import { setLang, useLang } from './i18n'
import { loadLibrary } from './store/library'

setLang(useLang.getState().lang)
void loadLibrary()
offerFromUrl()
resume()
// The same commands the MCP server uses, for agents that drive a browser and for anyone curious in the console.
Object.assign(window, { starvault: { commands: commandNames, run } })
createRoot(document.getElementById('root')!).render(<App />)
