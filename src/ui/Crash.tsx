import { Component, type ReactNode } from 'react'
import { tr } from '../i18n'

/** When a screen breaks, the person gets a way back instead of an empty page. Projects are already saved. */
export class Crash extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null }
  static getDerivedStateFromError = (error: Error) => ({ error })
  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return <main className="crash" role="alert"><h1>{tr('Something broke on this screen', 'Algo quebrou nesta tela')}</h1>
      <p>{tr('Your projects are still saved in this browser. Go back to them, and if it happens again, tell us what you were doing.', 'Seus projetos continuam salvos neste navegador. Volte para eles e, se acontecer de novo, conte o que você estava fazendo.')}</p>
      <p className="hint">{String(error.message ?? error).slice(0, 300)}</p>
      <button type="button" className="btn primary" onClick={() => { history.replaceState(null, '', location.pathname); location.reload() }}>{tr('Go to my projects', 'Ir para meus projetos')}</button></main>
  }
}
