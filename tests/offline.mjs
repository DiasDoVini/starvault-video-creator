// The built site without internet, in a real Chrome: it has its own small server, so the internet can really go away and new versions can arrive.
// Usage: npm run build, then node tests/offline.mjs <dist> <folder for the results>
import { createHash } from 'node:crypto'
import { createReadStream, mkdirSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import { bundleWorker } from '../src/sw/plugin.ts'
import { launch, sleep, step } from './chrome.mjs'

const dist = resolve(process.argv[2] ?? 'dist'), out = resolve(process.argv[3] ?? join(tmpdir(), 'starvault-offline')), BASE = '/starvault-video-creator/', port = 9390 + (Number(process.env.PORT_SHIFT) || 0), site = `http://localhost:${port}${BASE}`
mkdirSync(out, { recursive: true })
const want = (ok, text) => { if (!ok) throw new Error(text) }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.mp4': 'video/mp4', '.m4a': 'audio/mp4', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' }
let server, log = [], changed = {}
const start = () => new Promise(ok => {
  server = createServer((q, r) => {
    const u = new URL(q.url, site), path = decodeURIComponent(u.pathname.slice(BASE.length)) || 'index.html', head = { 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': 'max-age=600' }
    log.push({ path, range: q.headers.range }); if (!u.pathname.startsWith(BASE)) { r.writeHead(200, { 'Content-Type': 'text/html' }); return r.end('<p>another project') }
    if (path in changed) { r.writeHead(200, head); return r.end(changed[path]) }
    try {
      const { size } = statSync(join(dist, path)), m = /^bytes=(\d+)-(\d*)$/.exec(q.headers.range ?? ''), a = m ? +m[1] : 0, z = m?.[2] ? Math.min(+m[2], size - 1) : size - 1
      r.writeHead(m ? 206 : 200, { ...head, 'Content-Length': z - a + 1, ...(m && { 'Content-Range': `bytes ${a}-${z}/${size}` }) }); createReadStream(join(dist, path), { start: a, end: z }).on('error', () => r.destroy()).pipe(r)
    } catch { r.writeHead(404); r.end() }
  }).listen(port, ok)
})
const stop = () => new Promise(ok => { server.close(ok); server.closeAllConnections() })
/** The same site published again, with a mark on the first page. */
const real = JSON.parse(readFileSync(join(dist, 'offline.json'), 'utf8')), publish = async name => {
  const html = readFileSync(join(dist, 'index.html'), 'utf8').replace('</head>', `<meta name="build" content="${name}"></head>`), b = { ...real, version: name, shell: { ...real.shell, 'index.html': createHash('sha256').update(html).digest('hex').slice(0, 16) } }
  changed = { 'index.html': html, 'offline.json': JSON.stringify(b), 'sw.js': await bundleWorker(b) }
}
const button = text => `[...document.querySelectorAll('button')].find(b=>b.offsetParent&&b.textContent.trim().startsWith(${JSON.stringify(text)}))`
const names = `(await caches.keys()).sort()`, saved = `(await (await caches.open('starvault-video-creator:kit')).keys()).map(q=>q.url)`, held = `(await (await caches.open('starvault-video-creator:kit-kept')).keys()).map(q=>q.url)`, mark = `document.querySelector('meta[name=build]')?.content`
let b
try {
  await start(); b = await launch(out, 9385); const { cdp, js, until, shot, problems } = b, click = async text => { await until(button(text)); await js(`${button(text)}.click()`); await sleep(250) }
  const reload = async (what = `document.querySelector('.stage canvas')`) => { await js(`window.old=1`); await cdp('Page.reload'); await until(`!window.old&&window.starvault&&${what}`) } // the page before must not answer for the new one
  const ready = () => until(`document.querySelector('.safety-cards')?.textContent.includes('open without internet')`)
  const colors = time => js(`await window.starvault.run('seek',{time:${time}}); for(let i=0;i<40;i++){await new Promise(r=>setTimeout(r,150)); const c=document.querySelector('.stage canvas'); if(!c) continue; const x=new OffscreenCanvas(64,36).getContext('2d');x.drawImage(c,0,0,64,36);const d=x.getImageData(0,0,64,36).data,s=new Set();for(let k=0;k<d.length;k+=4)s.add((d[k]>>4)*256+(d[k+1]>>4)*16+(d[k+2]>>4)); if(s.size>25) return s.size} return 0`)
  const menu = async item => { await js(`document.querySelector('.topbar button[aria-label="Project options"],.topbar .menu button').click()`); await click(item) }
  await cdp('Page.navigate', { url: `http://localhost:${port}/other/` }); await sleep(300); await js(`await (await caches.open('other-project:files')).put('/other/x', new Response('theirs')); localStorage.setItem('other','1')`)
  await cdp('Page.navigate', { url: site }); await until(`window.starvault&&document.querySelector('.safety-cards')`); await ready()
  want((await js(`return (await navigator.serviceWorker.getRegistrations()).map(r=>r.scope)`)).join() === site, 'the worker has another scope'); want((await js(`return ${names}`)).some(n => n.includes(':shell:')), 'the site was not saved'); await js(`document.querySelector('#safety').scrollIntoView()`); await sleep(600); want(!(await js(`return !!document.querySelector('.note')`)), 'a new version is announced on the first visit'); await shot('1-ready'); step('the site is saved on the first visit, only in its own folder')

  // a project with one clip that gets played, then one that does not
  const id = (await js(`return window.starvault.run('create_project',{name:'Road trip',format:'landscape'})`)).id; await js(`await window.starvault.run('add_clip',{asset:'kit:victory-bg',start:0})`); want((await colors(0.5)) > 25, 'the clip does not show online')
  for (let i = 0; i < 40 && !(await js(`return ${saved}`)).some(u => u.includes('victory-bg.mp4?v=')); i++) await sleep(250)
  want((await js(`return ${saved}`)).some(u => u.includes('video/victory-bg.mp4?v=')), 'the clip was not saved while playing'); const asked = log.filter(l => l.path.endsWith('victory-bg.mp4')).length; want(asked <= 2, `the clip was downloaded ${asked} times`); step('a clip is saved while it plays', { requests: asked })
  await sleep(900); await stop(); await cdp('Network.enable'); await reload(); want((await colors(0.5)) > 25 && (await colors(2)) > 25, 'the clip does not show without internet'); await shot('2-offline')
  const v = await js(`const v=document.createElement('video');v.muted=true;v.src='${BASE}kit/video/victory-bg.mp4';await new Promise((k,n)=>{v.onloadeddata=k;v.onerror=()=>n(new Error('video '+v.error.message))});const to=v.duration*.7;v.currentTime=to;await new Promise(k=>v.onseeked=k);await v.play();await new Promise(r=>setTimeout(r,500));const r=await fetch(v.src,{headers:{Range:'bytes=100-199'}});return{moved:v.currentTime>to,status:r.status,range:r.headers.get('Content-Range'),size:(await r.arrayBuffer()).byteLength}`)
  want(v.moved && v.status === 206 && v.size === 100 && v.range === `bytes 100-199/${real.kit['kit/video/victory-bg.mp4'][1]}`, `video from the cache: ${JSON.stringify(v)}`); step('without internet the project opens, plays and seeks', v)
  await js(`await window.starvault.run('add_clip',{asset:'kit:transition-bg',start:3})`); await sleep(900); await cdp('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }); await reload(); await until(`document.querySelector('.note')?.textContent.includes('1 file of this project was not downloaded')`); await shot('3-missing'); step('it says what is missing')
  want(await js(`return fetch('${BASE}mcp/info.json').then(()=>false,()=>true)`), 'the agent files came from the cache')
  await cdp('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }); await start(); await reload()

  // keeping a project
  await js(`location.hash='#/'`); await ready(); await until(`document.querySelector('.project .menu button, .project button[aria-haspopup]')`); await js(`document.querySelector('.project .menu button, .project button[aria-haspopup]').click()`); await click('Keep for offline use'); const go = `(${button('Download ')}||${button('Keep it')})`; await until(go); await shot('4-keep'); await js(`${go}.click()`); await until(`document.querySelector('.dialog')?.textContent.includes('Ready.')`, 30000); await shot('5-kept')
  const pins = await js(`return ${held}`); want(['victory-bg.mp4', 'transition-bg.mp4'].every(n => pins.some(u => u.includes(n))), `kept: ${pins}`); want(!(await js(`return ${saved}`)).some(u => u.includes('victory-bg.mp4')), 'the clip is saved twice'); await click('Done')
  await js(`[...document.querySelectorAll('#safety button')].find(b=>b.textContent==='Clear')?.click()`); await sleep(300); await stop(); await js(`location.hash='#/edit/${id}'`); await reload(); want((await colors(6)) > 25, 'a kept clip does not show without internet'); await start(); step('a kept project is complete without internet')

  // a new version while working
  await publish('second'); await js(`window.here=1; await window.starvault.run('set_project',{name:'Before the update'}); await (await navigator.serviceWorker.getRegistration('${BASE}')).update()`); await until(`document.querySelector('.note')?.textContent.includes('new version')`); await sleep(1500)
  want(await js(`return window.here===1&&!${mark}`), 'the page changed by itself'); await shot('6-update'); await js(`await window.starvault.run('set_project',{name:'Right before'})`); await click('Update'); await until(`!window.here&&${mark}==='second'&&document.querySelector('.stage canvas')`); want((await js(`return window.starvault.run('get_project')`)).name === 'Right before', 'the last change was lost'); want(!(await js(`return !!document.querySelector('.note')`)), 'the note stayed')
  want((await js(`return ${held}`)).length === pins.length, 'the kept clips were lost in the update'); step('a new version waits for the person, and nothing is lost')
  // and one that was already there when the site opens
  await publish('third'); await js(`await (await navigator.serviceWorker.getRegistration('${BASE}')).update()`); await until(`document.querySelector('.note')?.textContent.includes('new version')`); await js(`sessionStorage.clear()`); await cdp('Page.navigate', { url: 'about:blank' }); await cdp('Page.navigate', { url: site }); await until(`${mark}==='third'`); await ready()
  const left = (await js(`return ${names}`)).filter(n => n.includes(':shell:')); want(left.length === 2 && left.some(n => n.endsWith('third')) && left.some(n => n.endsWith('second')), `saved versions: ${left}`); step('opening the site moves to the version that was waiting, and old ones are erased', left)
  // a file of the next version that is not there yet
  await publish('fourth'); changed['index.html'] = 'half published'; await js(`await (await navigator.serviceWorker.getRegistration('${BASE}')).update().catch(()=>{})`); await sleep(1500); want(!(await js(`return !!document.querySelector('.note')`)), 'half a version was offered'); await reload(`${mark}==='third'`); step('half a version is never used')

  // the way out
  changed = { 'sw.js': await bundleWorker(null) }; await js(`await (await navigator.serviceWorker.getRegistration('${BASE}')).update().catch(()=>{})`); for (let i = 0; i < 40 && (await js(`return (await navigator.serviceWorker.getRegistrations()).length`)); i++) await sleep(200)
  const end = await js(`return {workers:(await navigator.serviceWorker.getRegistrations()).length,caches:${names},other:await (await (await caches.open('other-project:files')).match('/other/x')).text(),projects:(await new Promise(k=>{const r=indexedDB.open('starvault-video-creator');r.onsuccess=()=>{const q=r.result.transaction('projects').objectStore('projects').getAll();q.onsuccess=()=>k(q.result)}})).length}`)
  want(!end.workers && end.caches.join() === 'other-project:files' && end.other === 'theirs' && end.projects === 1, `after the way out: ${JSON.stringify(end)}`); await cdp('Page.navigate', { url: 'about:blank' }); await cdp('Page.navigate', { url: `${site}?fresh` }); await until(`window.starvault&&document.querySelector('.project')`); want(!(await js(`return ${mark}`)), 'still the saved version'); step('the way out removes the worker and only its own caches', end)
  const odd = problems.filter(p => !/Failed to (load|fetch|update)|NetworkError|net::|is not the one of this version|no supported source/i.test(p)); want(!odd.length, odd.join('\n')); console.log('PASS')
} catch (e) { console.log('FAIL', e.message); console.log(b?.problems.slice(0, 5).join('\n')); console.log(await b?.js(`return location.href+' | '+document.querySelector('.toasts')?.textContent+' | '+document.querySelector('.note')?.textContent`).catch(() => '')); await b?.shot('fail').catch(() => {}); process.exitCode = 1 } finally { await b?.close(); server?.closeAllConnections(); server?.close() }
process.exit()
