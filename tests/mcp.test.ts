// Runs the built server the way an agent does, with a stand-in for the browser page.
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { WebSocket } from 'ws'

const dir = mkdtempSync(join(tmpdir(), 'starvault-')), ORIGIN = 'http://localhost:5999', PORT = 48900 + Math.floor(Math.random() * 80)
const client = new Client({ name: 'test', version: '1' })
let token = ''
beforeAll(async () => {
  await client.connect(new StdioClientTransport({ command: process.execPath, args: ['public/mcp/starvault-mcp.mjs'], stderr: 'ignore', env: { ...process.env as Record<string, string>, STARVAULT_SITE: `${ORIGIN}/app/`, STARVAULT_PORT: String(PORT), STARVAULT_CONFIG: join(dir, 'agent.json') } }))
  token = JSON.parse(readFileSync(join(dir, 'agent.json'), 'utf8')).token
})
afterAll(async () => { await client.close(); rmSync(dir, { recursive: true, force: true }) })

const dial = (t: string, origin: string) => new Promise<WebSocket>((ok, fail) => { const ws = new WebSocket(`ws://127.0.0.1:${PORT}/agent?token=${t}`, { origin }); ws.on('open', () => ok(ws)); ws.on('error', fail) })
const http = (method: string, path: string, headers: Record<string, string>, body?: Buffer) => new Promise<{ status: number; body: Buffer }>((ok, fail) => { const r = request({ host: '127.0.0.1', port: PORT, method, path, headers }, res => { const p: Buffer[] = []; res.on('data', b => p.push(b)); res.on('end', () => ok({ status: res.statusCode!, body: Buffer.concat(p) })) }); r.on('error', fail); r.end(body) })
const tool = async (name: string, args = {}) => { const r = await client.callTool({ name, arguments: args }) as { content: { type: string; text?: string; data?: string }[]; isError?: boolean }; return { error: !!r.isError, text: r.content.find(c => c.type === 'text')?.text ?? '', image: r.content.find(c => c.type === 'image')?.data } }
type Msg = { id: number; method: string; params: Record<string, any> }
const serve = (ws: WebSocket, fn: (m: Msg) => Promise<unknown>) => ws.on('message', async raw => { const m = JSON.parse(String(raw)) as Msg; try { ws.send(JSON.stringify({ id: m.id, result: await fn(m) })) } catch (e) { ws.send(JSON.stringify({ id: m.id, error: (e as Error).message })) } })

it('lists every tool with a description', async () => { const { tools } = await client.listTools(); expect(tools.length).toBe(32); expect(tools.every(t => t.description)).toBe(true) })
it('explains what to do when nothing is connected', async () => { const r = await tool('get_project'); expect(r.error).toBe(true); expect(r.text).toContain('open_editor') })
it('refuses other sites, wrong tokens and rebound hosts', async () => {
  await expect(dial(token, 'https://evil.example')).rejects.toThrow(/403/)
  await expect(dial('x'.repeat(32), ORIGIN)).rejects.toThrow(/403/)
  expect((await http('GET', `/file/x?token=${token}`, { origin: 'https://evil.example' })).status).toBe(403)
  expect((await http('GET', `/file/x?token=${token}`, { origin: ORIGIN, host: `evil.example:${PORT}` })).status).toBe(403)
  expect((await http('GET', `/file/x?token=${token}`, { origin: ORIGIN })).status).toBe(404)
})
it('runs commands, imports and exports through the page', async () => {
  const ws = await dial(token, ORIGIN), src = join(dir, 'clip.mp4'), out = join(dir, 'out.mp4')
  writeFileSync(src, 'video bytes')
  let got = ''
  serve(ws, async m => {
    if (m.method === 'import_media') { const path = `/file/${m.params.file}?token=${token}`; got = (await http('GET', path, { origin: ORIGIN })).body.toString(); expect((await http('GET', path, { origin: ORIGIN })).status).toBe(404); return { asset: 'user:1', name: m.params.name } }
    if (m.method === 'export' || m.method === 'render_frame') { ws.send(JSON.stringify({ id: m.id, progress: 0.5 })); expect((await http('POST', `/result/${m.id}?token=${token}`, { origin: ORIGIN }, Buffer.from('rendered'))).status).toBe(200); return { type: 'image/jpeg', codec: 'avc' } }
    if (m.method === 'split_clip') throw new Error('The cut must be inside the clip')
    return { echo: m.method, params: m.params }
  })
  expect(JSON.parse((await tool('seek', { time: 2 })).text)).toEqual({ echo: 'seek', params: { time: 2 } })
  expect(await tool('split_clip', { id: 'a', at: 1 })).toMatchObject({ error: true, text: 'The cut must be inside the clip' })
  expect((await tool('seek', { time: 'x' })).error).toBe(true)
  expect(JSON.parse((await tool('import_media', { path: src })).text).asset).toBe('user:1'); expect(got).toBe('video bytes')
  expect((await tool('import_media', { path: join(dir, 'agent.json') })).text).toContain('Not a supported media file')
  expect(Buffer.from((await tool('render_frame', { time: 0 })).image!, 'base64').toString()).toBe('rendered')
  expect((await tool('export', { path: out })).error).toBe(false); expect(readFileSync(out, 'utf8')).toBe('rendered')
  writeFileSync(out, 'mine'); expect((await tool('export', { path: out })).text).toContain('already exists'); expect(readFileSync(out, 'utf8')).toBe('mine')
  expect((await tool('export', { path: join(dir, 'x.exe') })).error).toBe(true); expect(existsSync(join(dir, 'x.exe'))).toBe(false)
  // a second tab takes over and the first one is told why
  const closed = new Promise<number>(r => ws.on('close', r)), ws2 = await dial(token, ORIGIN); expect(await closed).toBe(4001)
  serve(ws2, async () => new Promise(() => {}))
  const pending = tool('get_project'); setTimeout(() => ws2.close(), 100); expect((await pending).text).toContain('closed')
})
