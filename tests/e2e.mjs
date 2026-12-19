// Full run with a real Chrome and the real MCP server. Usage: node tests/e2e.mjs <site url> <folder for the results>
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { launch, sleep, step } from './chrome.mjs'

const site = process.argv[2] ?? 'http://localhost:5173/', out = resolve(process.argv[3] ?? join(tmpdir(), 'starvault-e2e'))
mkdirSync(out, { recursive: true })
const PORT = 48990, { tmp, cdp, js, until, shot, problems, close } = await launch(out)
const client = new Client({ name: 'e2e', version: '1' })
let n = 0
const tool = async (name, args = {}, onprogress) => { const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 600000, resetTimeoutOnProgress: true, onprogress }); const t = r.content.find(c => c.type === 'text')?.text, im = r.content.find(c => c.type === 'image'); if (r.isError) throw new Error(`${name}: ${t}`); if (im) { writeFileSync(join(out, `${name}-${++n}.jpg`), Buffer.from(im.data, 'base64')); return im } try { return JSON.parse(t) } catch { return t } }
try {
  await client.connect(new StdioClientTransport({ command: process.execPath, args: ['public/mcp/starvault-mcp.mjs'], stderr: 'inherit', env: { ...process.env, STARVAULT_SITE: site, STARVAULT_PORT: String(PORT), STARVAULT_CONFIG: join(tmp, 'agent.json') } }))
  const { token } = JSON.parse(readFileSync(join(tmp, 'agent.json'), 'utf8'))
  // on a public address Chrome asks before a site may reach this computer, and here nobody can press Allow
  if (site.startsWith('https:')) await cdp('Browser.grantPermissions', { origin: new URL(site).origin, permissions: ['localNetworkAccess', 'loopbackNetwork', 'localNetwork'] })
  await cdp('Page.navigate', { url: `${site}#/agents?port=${PORT}&token=${token}` })
  await until(`document.querySelector('dialog .btn.primary')`); await shot('1-consent')
  await js(`document.querySelector('dialog .btn.primary').click()`); await until(`document.querySelector('.link-state.on')`); await shot('2-agents')
  if (await js(`return location.href.includes('token')`)) throw new Error('The token stayed in the address bar')
  step('paired', (await tool('editor_status')).connected)
  const found = await tool('search_assets', { query: 'mars', type: 'video' }); step('search', found.total)
  await tool('view_asset', { asset: found.assets[0].asset })
  const p = await tool('create_project', { name: 'E2E short', format: 'vertical' }); step('project', [p.width, p.height])
  await sleep(1500)
  const src = join(tmp, 'mine.mp4'); execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=3', '-f', 'lavfi', '-i', 'sine=440:d=3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', src])
  const mine = await tool('import_media', { path: src }); step('import', mine)
  const made = await tool('edit', { ops: [
    { op: 'add_clip', asset: found.assets[0].asset, start: 0, duration: 4, volume: 0.6, panX: 0.45, as: 'a' }, { op: 'add_clip', asset: mine.asset, start: 4, duration: 2.5, transition: { type: 'diamond', dur: 0.5 } },
    { op: 'apply_template', template: 'hook', start: 0.3 }, { op: 'apply_template', template: 'hero-intro', start: 6.5, duration: 4, params: { hero: 'Mars' } }, { op: 'apply_template', template: 'end', start: 10.5, duration: 4, params: { channel: '@e2e' } },
    { op: 'set_keyframes', id: '$a', prop: 'scale', keys: [{ t: 0, v: 1 }, { t: 3, v: 1.25 }] }, { op: 'add_captions', captions: [{ start: 1, end: 3, text: 'Mars opens the fight' }] },
  ] }); step('edit', made.duration)
  await tool('edit', { ops: [{ op: 'add_clip', type: 'text', text: { text: 'x' } }, { op: 'split_clip', id: 'nope', at: 1 }] }).then(() => { throw new Error('a failing step was accepted') }, e => step('atomic failure', e.message))
  await tool('render_frame', { times: [0, 1, 2.5, 4.2, 5, 7, 8.5, 11, 13], width: 1400 })
  await sleep(1500); await shot('3-editor')
  // playback in the real page
  step('playback', await js(`const clock=document.querySelector('.clock'); document.querySelector('.play-set .play').click(); let f=0,worst=0,last=performance.now(),on=true; const tick=()=>{const q=performance.now(); worst=Math.max(worst,q-last); last=q; f++; on&&requestAnimationFrame(tick)}; requestAnimationFrame(tick); const t=performance.now(); await new Promise(r=>setTimeout(r,8000)); on=false; const s=(performance.now()-t)/1000; document.querySelector('.play-set .play').click(); return {fps:+(f/s).toFixed(1),worst:Math.round(worst),clock:clock.textContent}`))
  let seen = 0; const t0 = Date.now(), file = join(out, 'short.mp4'); rmSync(file, { force: true })
  const ex = await tool('export', { path: file, height: 1080 }, () => seen++); step('export', { ...ex, seconds: (Date.now() - t0) / 1000, progressMessages: seen })
  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,width,height,nb_read_frames,duration,sample_rate', '-count_frames', '-of', 'json', file]))
  step('ffprobe', probe.streams); execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'null', '-'])
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', file, '-vf', 'fps=1,scale=220:-1,tile=7x2', '-frames:v', '1', join(out, 'short-sheet.png')])
  const [v, a] = probe.streams; if (v.width !== 1080 || v.height !== 1920 || Math.abs(+v.nb_read_frames - Math.round(made.duration * 30)) > 1 || !a) throw new Error('unexpected file')
  await tool('create_project', { name: 'E2E thumb', format: 'thumbnail' }); await tool('apply_template', { template: 'thumb-hero', params: { line1: 'Mars is back', line2: 'New build', hero: 'mars' } }); rmSync(join(out, 'thumb.png'), { force: true })
  step('image', await tool('export', { path: join(out, 'thumb.png') })); await sleep(1200); await shot('4-image')
  // everything is still there after a reload, and the agent reconnects by itself
  await cdp('Page.reload'); await sleep(1500); await until(`document.querySelector('.layers li')`); step('reload', (await tool('get_project')).tracks.length)
  step('projects', (await tool('list_projects')).map(x => x.name))
  if (problems.length) throw new Error(`Page errors:\n${problems.join('\n')}`)
  console.log('PASS')
} catch (e) { console.error('FAIL', e.message, problems); await shot('fail').catch(() => {}); process.exitCode = 1 } finally {
  await client.close().catch(() => {}); await close()
}
process.exit()
