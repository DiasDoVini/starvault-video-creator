// Opens every scene from the home page in three image sizes, and checks that the picture on screen shows all of it.
// Usage: node tests/scenes.mjs <site url> <folder for the results>
import { mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { launch, sleep } from './chrome.mjs'
const site = process.argv[2] ?? 'http://localhost:5173/', out = resolve(process.argv[3] ?? join(tmpdir(), 'starvault-scenes')); mkdirSync(out, { recursive: true })
const { cdp, js, until, shot, problems, close } = await launch(out, 9376), bad = []
// Names the layers that change nothing when hidden. A plain backdrop may be fully covered, so it does not count
const check = `const r=window.starvault.run, px=async()=>{await new Promise(q=>setTimeout(q,250)); const c=document.querySelector('.stage canvas'), t=new OffscreenCanvas(240,240).getContext('2d'); t.drawImage(c,0,0,240,240); return t.getImageData(0,0,240,240).data};
  const p=await r('get_project'); await new Promise(q=>setTimeout(q,900)); const all=await px(); const gone=[];
  for (const t of p.tracks.filter(t=>t.kind==='visual'&&t.clips.length)) { await r('update_track',{id:t.id,hidden:true}); const now=await px(); let d=0; for(let i=0;i<now.length;i++) d+=Math.abs(now[i]-all[i]); if(d<200 && !(t===p.tracks.find(x=>x.clips.length) && t.clips[0].type==='shape')) gone.push(t.clips[0].name); await r('update_track',{id:t.id,hidden:false}) }
  return {kind:p.kind,layers:p.tracks.filter(t=>t.clips.length).length,gone}`
try {
  await cdp('Page.navigate', { url: site }); await until(`document.querySelector('.scene-grid .scene')`)
  const n = await js(`return document.querySelectorAll('.scene-grid .scene').length`)
  for (let i = 0; i < n; i++) for (const size of ['Thumbnail', 'Channel banner', 'Vertical cover']) {
    await js(`location.hash='#/'`); await until(`document.querySelectorAll('.scene-grid .scene').length===${n}`)
    const name = await js(`const b=document.querySelectorAll('.scene-grid .scene')[${i}]; b.click(); return b.querySelector('strong').textContent`); await sleep(200)
    const has = await js(`const b=[...document.querySelectorAll('dialog .choice button')].find(b=>b.textContent.startsWith('${size}')); b?.click(); return !!b`)
    if (!has) { await js(`document.querySelector('dialog[open]').close()`); await cdp('Page.reload'); await sleep(600); continue }
    await until(`document.querySelector('.stage canvas') && document.title.startsWith(${JSON.stringify(name)})`); await sleep(700)
    const r = await js(check); await shot(`${String(i).padStart(2, '0')}-${size.toLowerCase().replace(' ', '-')}`)
    if (r.gone.length) bad.push(name); console.log(r.gone.length ? 'BAD' : 'ok ', name, '|', size, '|', r.kind, r.layers, 'layers', r.gone.length ? `invisible: ${r.gone.join(', ')}` : '')
  }
  if (problems.length || bad.length) throw new Error(`${bad.length} bad, page errors: ${problems.join(' ')}`)
  console.log('PASS')
} catch (e) { console.error('FAIL', e.message); await shot('fail').catch(() => {}); process.exitCode = 1 } finally { await close() }
process.exit()
