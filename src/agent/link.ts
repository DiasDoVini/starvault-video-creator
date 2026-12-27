// Connection to the MCP server on this computer. The page dials out to 127.0.0.1, only after the person allows it.
import { create } from 'zustand'

export interface Pairing { port: number; token: string }
interface LinkState { state: 'off' | 'connecting' | 'on' | 'lost'; pending: Pairing | null; busy: string; progress: number; log: { at: number; text: string; ok: boolean }[]; note: string; blocked: boolean }
export const useLink = create<LinkState>(() => ({ state: 'off', pending: null, busy: '', progress: 0, log: [], note: '', blocked: false }))
const KEY = 'starvault-agent'
const saved = (): Pairing | null => { try { const p = JSON.parse(localStorage.getItem(KEY) ?? 'null'); return valid(p) ? p : null } catch { return null } }
const valid = (p: unknown): p is Pairing => { const q = p as Pairing; return !!q && Number.isInteger(q.port) && q.port > 1023 && q.port < 65536 && /^[\w-]{16,64}$/.test(q.token) }

let ws: WebSocket | null = null, wanted: Pairing | null = null, retry = 0, tries = 0
/** Reads a pairing link (#/agents?port=…&token=…) or the same text pasted by hand. */
export function parsePairing(text: string): Pairing | null {
  const q = new URLSearchParams(text.includes('?') ? text.slice(text.indexOf('?') + 1) : text), p = { port: Number(q.get('port')), token: q.get('token') ?? '' }
  return valid(p) ? p : null
}
export function offerFromUrl() {
  const p = location.hash.startsWith('#/agents?') ? parsePairing(location.hash) : null
  if (!p) return
  history.replaceState(null, '', '#/agents') // keep the token out of the address bar
  const s = saved()
  if (s && s.token === p.token) connect(p) // same server, maybe on another port
  else useLink.setState({ pending: p })
}
export function connect(p: Pairing) {
  if (!valid(p)) return
  localStorage.setItem(KEY, JSON.stringify(p))
  wanted = p; tries = 0
  useLink.setState({ pending: null, note: '' })
  dial()
}
export function disconnect(forget = true) {
  wanted = null; clearTimeout(retry)
  if (forget) localStorage.removeItem(KEY)
  ws?.close(); ws = null
  useLink.setState({ state: 'off', busy: '' })
}
export const resume = () => { const s = saved(); if (s && !wanted) { wanted = s; dial() } }

/** Chrome asks the person before a website may reach this computer. Other browsers do not know the permission. */
async function checkAccess() {
  for (const name of ['loopback-network', 'local-network-access']) try {
    const p = await navigator.permissions.query({ name } as unknown as PermissionDescriptor)
    const put = () => { useLink.setState({ blocked: p.state === 'denied' }); if (p.state === 'granted' && wanted && !ws) dial() }
    p.onchange = put
    useLink.setState({ blocked: p.state === 'denied' })
    return
  } catch { /* unknown name: try the next one */ }
}

function dial() {
  clearTimeout(retry)
  if (!wanted) return
  const { port, token } = wanted, base = `http://127.0.0.1:${port}`
  ws?.close()
  let sock: WebSocket
  try { sock = new WebSocket(`ws://127.0.0.1:${port}/agent?token=${token}`) } catch { useLink.setState({ state: 'lost' }); return }
  ws = sock
  useLink.setState({ state: tries ? 'lost' : 'connecting' })
  const send = (m: unknown) => { if (sock.readyState === WebSocket.OPEN) sock.send(JSON.stringify(m)) }
  sock.onopen = () => { tries = 0; useLink.setState({ state: 'on', note: '', blocked: false }) }
  sock.onclose = e => {
    if (ws !== sock) return
    ws = null
    if (e.code === 4001) { wanted = null; useLink.setState({ state: 'off', busy: '', note: 'moved' }); return } // another tab took over
    useLink.setState({ state: 'lost', busy: '' })
    void checkAccess()
    if (wanted) retry = setTimeout(dial, Math.min(30000, 1500 * 2 ** tries++)) as unknown as number
  }
  sock.onmessage = async e => {
    let m: { id?: number; method?: string; params?: Record<string, unknown> }
    try { m = JSON.parse(e.data) } catch { return }
    if (typeof m.id !== 'number' || typeof m.method !== 'string') return
    const { id, method } = m
    useLink.setState({ busy: method, progress: 0 })
    const log = (ok: boolean, text: string) => useLink.setState(s => ({ busy: '', log: [{ at: Date.now(), text, ok }, ...s.log].slice(0, 40) }))
    try {
      const { run } = await import('../commands')
      const result = await run(method, m.params, {
        onProgress: (p, note) => { useLink.setState({ progress: p }); send({ id, progress: p, note }) },
        fetchFile: async f => { const r = await fetch(`${base}/file/${encodeURIComponent(f)}?token=${token}`); if (!r.ok) throw new Error(`The MCP server refused the file (HTTP ${r.status})`); return r.blob() },
      }) as Record<string, unknown> | null
      if (result && result.blob instanceof Blob) {
        const { blob, ...rest } = result, r = await fetch(`${base}/result/${id}?token=${token}`, { method: 'POST', body: blob as Blob, headers: { 'Content-Type': 'application/octet-stream' } })
        if (!r.ok) throw new Error(`The MCP server could not save the file: ${await r.text()}`)
        send({ id, result: { ...rest, bytes: (blob as Blob).size, type: (blob as Blob).type } })
      } else send({ id, result: result ?? null })
      log(true, method)
    } catch (err) { const text = err instanceof Error ? err.message : String(err); send({ id, error: text }); log(false, `${method}: ${text}`) }
  }
}
