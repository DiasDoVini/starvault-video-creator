import { Component, type ReactNode } from 'react'
import { tr } from '../i18n'

const ISSUES = 'https://github.com/DiasDoVini/starvault-video-creator/issues/new', DISCORD = 'https://discord.com/invite/starvaultvr'
/** What helps to find the problem: the message, where it happened, the build and the browser. Nothing from the projects. */
export const crashReport = (error: Error) => [`Error: ${String(error.message ?? error).slice(0, 300)}`, ...String(error.stack ?? '').split('\n').slice(1, 6).map(l => l.trim().replace(/https?:\/\/[^ )]*\/assets\//g, '')), `Screen: ${location.hash.replace(/[?].*/, '').split('/').slice(0, 2).join('/') || '#/'}`, `Build: ${new URL(import.meta.url).pathname.split('/').pop()}`, `Browser: ${navigator.userAgent}`].join('\n')

/** When a screen breaks, the person gets a way back instead of an empty page. Projects are already saved. */
export class Crash extends Component<{ children: ReactNode }, { error: Error | null; copied?: boolean }> {
  state: { error: Error | null; copied?: boolean } = { error: null }
  static getDerivedStateFromError = (error: Error) => ({ error })
  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return <main className="crash" role="alert"><h1>{tr('Something broke on this screen', 'Algo quebrou nesta tela')}</h1>
      <p>{tr('Your projects are still saved in this browser. Go back to them, and if it happens again, tell us what you were doing.', 'Seus projetos continuam salvos neste navegador. Volte para eles e, se acontecer de novo, conte o que você estava fazendo.')}</p>
      <p className="hint">{String(error.message ?? error).slice(0, 300)}</p>
      <p>{tr('To tell us, copy the details and paste them on GitHub or in the STARVAULT Discord, with what you were doing. They hold no project and nothing personal.', 'Para avisar, copie os detalhes e cole no GitHub ou no Discord do STARVAULT, junto com o que você estava fazendo. Eles não levam projeto nem nada pessoal.')}</p>
      <div className="crash-row"><button type="button" className="btn" onClick={() => void navigator.clipboard?.writeText(crashReport(error)).then(() => this.setState({ copied: true }), () => {})}>{this.state.copied ? tr('Copied', 'Copiado') : tr('Copy the details', 'Copiar os detalhes')}</button>
        <a className="btn" href={`${ISSUES}?title=${encodeURIComponent('Screen broke: ' + String(error.message ?? error).slice(0, 80))}&body=${encodeURIComponent('What I was doing:\n\n\n```\n' + crashReport(error) + '\n```')}`} target="_blank" rel="noreferrer">{tr('Tell us on GitHub', 'Avisar no GitHub')}</a>
        <a className="btn" href={DISCORD} target="_blank" rel="noreferrer">{tr('STARVAULT Discord', 'Discord do STARVAULT')}</a></div>
      <button type="button" className="btn primary" onClick={() => { history.replaceState(null, '', location.pathname); location.reload() }}>{tr('Go to my projects', 'Ir para meus projetos')}</button></main>
  }
}
