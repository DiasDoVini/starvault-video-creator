// Starts a real Chrome with its own empty profile and drives it over the DevTools protocol.
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { WebSocket } from 'ws'

export const sleep = ms => new Promise(r => setTimeout(r, ms))
export const step = (name, v) => console.log(`ok  ${name}`, v === undefined ? '' : JSON.stringify(v))
/** extra: more Chrome arguments, such as a fake microphone. PORT_SHIFT moves the debugging port, so several copies of the tests can run at the same time. */
export async function launch(out, wanted = 9377, extra = []) {
  const debug = wanted + (Number(process.env.PORT_SHIFT) || 0)
  const tmp = mkdtempSync(join(tmpdir(), 'sv-e2e-')), chrome = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
  const browser = spawn(chrome, ['--headless=new', `--remote-debugging-port=${debug}`, `--user-data-dir=${join(tmp, 'profile')}`, '--no-first-run', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--window-size=1440,900', `--lang=${process.env.BROWSER_LANG ?? 'en-US'}`, ...extra, 'about:blank'], { stdio: 'ignore' })
  let n = 0, target
  const waits = new Map(), problems = []
  for (let i = 0; i < 60 && !target; i++) { await sleep(200); target = await fetch(`http://127.0.0.1:${debug}/json`).then(r => r.json()).then(l => l.find(t => t.type === 'page')).catch(() => null) }
  const sock = new WebSocket(target.webSocketDebuggerUrl); await new Promise(r => sock.on('open', r))
  sock.on('message', raw => {
    const m = JSON.parse(raw), p = m.params
    if (m.id) { const w = waits.get(m.id); waits.delete(m.id); m.error ? w.fail(new Error(m.error.message)) : w.ok(m.result) }
    else if (m.method === 'Runtime.exceptionThrown') problems.push(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text)
    else if (m.method === 'Runtime.consoleAPICalled' && p.type === 'error') problems.push(p.args.map(a => a.value ?? a.description).join(' '))
  })
  const cdp = (method, params = {}) => new Promise((ok, fail) => { const id = ++n; waits.set(id, { ok, fail }); sock.send(JSON.stringify({ id, method, params })) })
  const js = async expression => { const r = await cdp('Runtime.evaluate', { expression: `(async()=>{${expression}})()`, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value }
  const until = async (expression, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await js(`return !!(${expression})`).catch(e => { if (!/navigated|context was destroyed|Cannot find context/i.test(e.message)) throw e })) return; await sleep(150) } throw new Error(`Timed out: ${expression}`) }
  const shot = async name => writeFileSync(join(out, `${name}.png`), Buffer.from((await cdp('Page.captureScreenshot')).data, 'base64'))
  await cdp('Runtime.enable'); await cdp('Page.enable')
  const close = async () => { await cdp('Browser.close').catch(() => {}); browser.kill(); await sleep(800); try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }) } catch { /* Chrome may still hold a file of its profile: the folder is left in temp */ } }
  return { tmp, cdp, js, until, shot, problems, close }
}
