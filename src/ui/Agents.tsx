import { useEffect, useState } from 'react'
import { connect, disconnect, parsePairing, useLink } from '../agent/link'
import { tr, useLang } from '../i18n'
import { Header } from './Home'
import { Icon, toast } from './bits'
import { usePhone } from './screen'

interface Info { version: string; bytes: number; tools: { name: string; description: string }[] }
const BASE = new URL(`${import.meta.env.BASE_URL}mcp/`, location.href).href
const Code = ({ children }: { children: string }) => <div className="code"><pre><code>{children}</code></pre><button type="button" className="btn small" onClick={() => navigator.clipboard.writeText(children).then(() => toast(tr('Copied', 'Copiado'))).catch(() => toast(tr('Select the text and copy it', 'Selecione o texto e copie'), { bad: true }))}>{tr('Copy', 'Copiar')}</button></div>

export function Agents() {
  const link = useLink(), [info, setInfo] = useState<Info | null>(null), [text, setText] = useState(''), [tab, setTab] = useState<'code' | 'desktop' | 'other'>('code'), { lang } = useLang(), phone = usePhone()
  useEffect(() => { document.title = tr('For agents · Starvault Video Creator', 'Para agentes · Starvault Video Creator'); fetch(`${BASE}info.json`).then(r => (r.ok ? r.json() : null)).then(setInfo).catch(() => {}) }, [])
  const pair = (e: React.FormEvent) => { e.preventDefault(); const p = parsePairing(text.trim()); if (p) { connect(p); setText('') } else toast(tr('That is not a pairing link. Ask the agent to run open_editor and paste the link it gets.', 'Isso não é um link de conexão. Peça para o agente executar open_editor e cole o link que ele receber.'), { bad: true }) }
  const states = { off: tr('No agent connected', 'Nenhum agente conectado'), connecting: tr('Connecting', 'Conectando'), on: tr('Agent connected', 'Agente conectado'), lost: tr('Waiting for the MCP server on this computer', 'Aguardando o servidor MCP neste computador') }
  return <div className="agents"><Header here="agents" /><main>
    <h1>{tr('Let an agent edit with you', 'Deixe um agente editar com você')}</h1>
    <p className="lead">{tr('The MCP server runs on your computer and drives this editor in your browser. You see every change on the timeline and can undo it.', 'O servidor MCP roda no seu computador e controla este editor no navegador. Você vê cada mudança na linha do tempo e pode desfazer.')}</p>

    {phone && link.state === 'off' && <p className="banner">{tr('This part needs a computer. Open this page there to connect an agent.', 'Esta parte precisa de um computador. Abra esta página nele para conectar um agente.')}</p>}
    <section className={`link-state ${link.state}`}><i className="gem" /><div><strong>{link.state === 'lost' && link.blocked ? tr('The browser is blocking the connection', 'O navegador está bloqueando a conexão') : states[link.state]}</strong>
      {link.state === 'on' && <p>{link.busy ? `${tr('Running', 'Executando')} ${link.busy}${link.progress ? ` ${Math.round(link.progress * 100)}%` : ''}` : tr('Keep this tab open while the agent works.', 'Mantenha esta aba aberta enquanto o agente trabalha.')}</p>}
      {link.state === 'lost' && <p>{link.blocked ? tr('This site is not allowed to reach apps on this computer. Click the icon to the left of the address, allow access to this device or local network, and the page connects by itself.', 'Este site não tem permissão para acessar apps deste computador. Clique no ícone à esquerda do endereço, permita o acesso a este dispositivo ou à rede local, e a página se conecta sozinha.') : tr('It reconnects by itself when your agent starts the server. If the browser asks for access to devices on this computer, allow it.', 'A conexão volta sozinha quando o agente iniciar o servidor. Se o navegador pedir acesso a dispositivos deste computador, permita.')}</p>}
      {link.state === 'off' && link.note === 'moved' && <p>{tr('The agent moved to another tab of this editor.', 'O agente passou para outra aba deste editor.')}</p>}
      {link.state === 'off' && <form onSubmit={pair}><input value={text} onChange={e => setText(e.target.value)} placeholder={tr('Paste the pairing link', 'Cole o link de conexão')} aria-label={tr('Pairing link', 'Link de conexão')} /><button type="submit" className="btn" disabled={!text.trim()}>{tr('Connect', 'Conectar')}</button></form>}</div>
      {link.state !== 'off' && <button type="button" className="btn" onClick={() => disconnect()}>{tr('Disconnect', 'Desconectar')}</button>}</section>

    <section><h2>{tr('Set it up', 'Como instalar')}</h2><p>{tr('You need Node.js 18 or newer.', 'É preciso ter o Node.js 18 ou mais recente.')}</p>
      <div className="seg">{([['code', 'Claude Code'], ['desktop', 'Claude Desktop'], ['other', tr('Other apps', 'Outros apps')]] as const).map(([k, l]) => <button type="button" key={k} aria-pressed={tab === k} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === 'code' && <ol className="steps"><li><p>{tr('Download the server and keep it somewhere it can stay.', 'Baixe o servidor e guarde em uma pasta fixa.')}</p><a className="btn primary" href={`${BASE}starvault-mcp.mjs`} download="starvault-mcp.mjs"><Icon name="download" size={17} />starvault-mcp.mjs{info && ` (${Math.round(info.bytes / 1024)} KB)`}</a></li>
        <li><p>{tr('Add it to Claude Code, with the path where you saved it.', 'Adicione ao Claude Code, com o caminho onde você salvou.')}</p><Code>{'claude mcp add starvault --scope user -- node "/path/to/starvault-mcp.mjs"'}</Code></li><li><Ask /></li></ol>}
      {tab === 'desktop' && <ol className="steps"><li><p>{tr('Download the extension.', 'Baixe a extensão.')}</p><a className="btn primary" href={`${BASE}starvault-video-creator.mcpb`} download="starvault-video-creator.mcpb"><Icon name="download" size={17} />starvault-video-creator.mcpb</a></li>
        <li><p>{tr('Open the file with Claude Desktop, or drag it into Settings, Extensions, and choose Install.', 'Abra o arquivo com o Claude Desktop, ou arraste para Configurações, Extensões, e escolha Instalar.')}</p></li><li><Ask /></li></ol>}
      {tab === 'other' && <ol className="steps"><li><p>{tr('Download the server.', 'Baixe o servidor.')}</p><a className="btn primary" href={`${BASE}starvault-mcp.mjs`} download="starvault-mcp.mjs"><Icon name="download" size={17} />starvault-mcp.mjs</a></li>
        <li><p>{tr('Add this to the MCP settings of your app. It speaks MCP over stdio.', 'Adicione isto às configurações de MCP do seu app. Ele usa MCP por stdio.')}</p><Code>{JSON.stringify({ mcpServers: { starvault: { command: 'node', args: ['/path/to/starvault-mcp.mjs'] } } }, null, 2)}</Code></li><li><Ask /></li></ol>}
    </section>

    <section><h2>{tr('What the agent can reach', 'O que o agente acessa')}</h2><ul className="plain">
      <li>{tr('Projects and files in this browser, only while this tab is connected.', 'Projetos e arquivos deste navegador, só enquanto esta aba está conectada.')}</li><li>{tr('Files on your computer that the agent is told to import, and the folder where it saves exports. It only replaces a file when told to.', 'Arquivos do computador que você mandar importar, e a pasta onde ele salva as exportações. Ele só substitui um arquivo se você mandar.')}</li>
      <li>{tr('The server only listens on this computer and only accepts this site with your pairing code.', 'O servidor só escuta neste computador e só aceita este site com o seu código de conexão.')}</li><li>{tr('Use Chrome, Edge or Firefox. Safari blocks the connection between a website and a program on the computer.', 'Use Chrome, Edge ou Firefox. O Safari bloqueia a conexão entre um site e um programa no computador.')}</li></ul></section>

    {link.log.length > 0 && <section><h2>{tr('Latest actions', 'Últimas ações')}</h2><ul className="log">{link.log.map((l, i) => <li key={i} className={l.ok ? '' : 'bad'}><time>{new Date(l.at).toLocaleTimeString(lang === 'pt' ? 'pt-BR' : 'en')}</time>{l.text}</li>)}</ul></section>}
    {info && <section><h2>{tr(`${info.tools.length} tools`, `${info.tools.length} ferramentas`)}</h2><dl className="tools" lang="en">{info.tools.map(t => <div key={t.name}><dt>{t.name}</dt><dd>{t.description}</dd></div>)}</dl></section>}
  </main></div>
}
const Ask = () => <><p>{tr('Ask for a video. The agent opens this site and you allow the connection once.', 'Peça um vídeo. O agente abre este site e você permite a conexão uma vez.')}</p><Code>{tr('Open the Starvault editor and make a 15 second vertical short presenting Mars: hook, best gameplay moments, and an end card with my channel name.', 'Abra o editor do Starvault e faça um short vertical de 15 segundos apresentando o Mars: gancho, melhores momentos de gameplay e um encerramento com o nome do meu canal.')}</Code></>
