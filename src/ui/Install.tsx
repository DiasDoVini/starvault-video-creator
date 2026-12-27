// Installing the editor as an app: an icon on the phone or computer that opens it in its own window, also offline.
import { useState } from 'react'
import { create } from 'zustand'
import { tr } from '../i18n'
import { Dialog, Icon } from './bits'

type Ask = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }
const installed = () => matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
/** iPhone and iPad have no install prompt: the page is added from the share menu. */
const apple = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
export const useInstall = create<{ ask: Ask | null; done: boolean }>(() => ({ ask: null, done: false }))

/** Called once at start, before the browser offers it. */
export function watchInstall() {
  useInstall.setState({ done: installed() })
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); useInstall.setState({ ask: e as Ask }) })
  addEventListener('appinstalled', () => useInstall.setState({ ask: null, done: true }))
}

export function InstallButton() {
  const { ask, done } = useInstall(), [help, setHelp] = useState(false)
  if (done || (!ask && !apple())) return null
  const go = async () => {
    if (!ask) { setHelp(true); return }
    await ask.prompt(); const { outcome } = await ask.userChoice
    useInstall.setState({ ask: null, done: outcome === 'accepted' })
  }
  return <>
    <button type="button" className="btn install" onClick={() => void go()}><Icon name="download" size={17} />{tr('Install as an app', 'Instalar como app')}</button>
    {help && <Dialog title={tr('Install on iPhone or iPad', 'Instalar no iPhone ou iPad')} onClose={() => setHelp(false)}>
      <ol className="install-steps">
        <li>{tr('Open this page in Safari.', 'Abra esta página no Safari.')}</li>
        <li>{tr('Tap the Share button, the square with an arrow.', 'Toque no botão Compartilhar, o quadrado com uma seta.')}</li>
        <li>{tr('Choose “Add to Home Screen”, then “Add”.', 'Escolha “Adicionar à Tela de Início” e depois “Adicionar”.')}</li>
      </ol>
      <p className="hint">{tr('The editor gets its own icon and window, and opens without internet. Your projects stay the same.', 'O editor ganha ícone e janela próprios e abre sem internet. Seus projetos continuam os mesmos.')}</p>
      <footer><button type="button" className="btn primary" onClick={() => setHelp(false)}>{tr('Done', 'Pronto')}</button></footer>
    </Dialog>}
  </>
}
