// What a person does with their fingers on a phone, in a real Chrome with touch. Usage: node tests/phone.mjs <site url> <folder for the results>
import { mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { launch, sleep, step } from './chrome.mjs'

const site = process.argv[2] ?? 'http://localhost:5173/', out = resolve(process.argv[3] ?? join(tmpdir(), 'starvault-phone')), down = join(out, 'downloads')
rmSync(down, { recursive: true, force: true }); mkdirSync(down, { recursive: true })
const { cdp, js, until, shot, problems, close } = await launch(out, 9379)
const want = (ok, text) => { if (!ok) throw new Error(text) }
const size = async (width, height) => { await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true }); await sleep(500) }
const touch = (type, ...points) => cdp('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) })
const tap = async (x, y) => { await touch('touchStart', [x, y]); await sleep(40); await touch('touchEnd'); await sleep(250) }
const swipe = async (from, to, hold = 0) => { await touch('touchStart', from); if (hold) await sleep(hold); for (let i = 1; i <= 12; i++) { await touch('touchMove', from.map((v, k) => v + ((to[k] - v) * i) / 12)); await sleep(16) } await touch('touchEnd'); await sleep(450) }
const pinch = async (a, b, a2, b2) => { await touch('touchStart', a); await touch('touchStart', a, b); for (let i = 1; i <= 12; i++) { const at = (p, q) => p.map((v, k) => v + ((q[k] - v) * i) / 12); await touch('touchMove', at(a, a2), at(b, b2)); await sleep(16) } await touch('touchEnd'); await sleep(350) }
const mid = async selector => { await until(`document.querySelector(${JSON.stringify(selector)})`); return js(`const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [r.x+r.width/2, r.y+r.height/2]`) }
const tapOn = async selector => tap(...await mid(selector))
const tapText = async (scope, text) => { const find = `[...document.querySelectorAll(${JSON.stringify(scope)})].find(b=>b.offsetParent&&b.textContent.includes(${JSON.stringify(text)}))`; await until(find); await js(`${find}.scrollIntoView({block:'center',inline:'center'})`); await sleep(150); await tap(...await js(`const r=${find}.getBoundingClientRect(); return [r.x+r.width/2, r.y+Math.min(r.height/2, 60)]`)) }
const clips = async () => (await js(`return window.starvault.run('get_project')`)).tracks.flatMap(t => t.clips), clip = async id => js(`return window.starvault.run('get_clip',{id:${JSON.stringify(id)}})`)
const pane = async n => { await tapOn(`.panes button:nth-child(${n})`) }
/** Nothing may stick out of the screen, and buttons must be big enough for a finger. */
const fits = async where => {
  const bad = await js(`const W=innerWidth,H=innerHeight,out=[]; if(document.documentElement.scrollWidth>W) out.push('page scrolls sideways');
    const clipped=e=>{for(let p=e.parentElement;p;p=p.parentElement){const s=getComputedStyle(p);if(/auto|scroll|hidden/.test(s.overflowX+s.overflowY))return true}return false};
    for(const e of document.querySelectorAll('button,a,input,select,textarea')){if(!e.checkVisibility({visibilityProperty:true}))continue;const r=e.getBoundingClientRect();if(!r.width)continue;
      const name=(e.getAttribute('aria-label')||e.textContent||e.className).trim().slice(0,30);
      if((r.right>W+1||r.left<-1)&&!clipped(e)) out.push(name+' is off screen'); if(e.closest('.topbar,.transport,.tl-tools,.panes,.rail')&&(r.right>W+1||r.bottom>H+1)) out.push(name+' is cut');
      if(e.matches('button,select')&&!e.closest('.clip,.key-btn')&&!e.matches('.key-btn,.swatches button,.link,.lang')&&Math.min(r.width,r.height)<33) out.push(name+' is '+Math.round(r.width)+'x'+Math.round(r.height))}
    const bar=document.querySelector('.transport'); if(bar?.offsetParent){const kids=[...bar.children].map(c=>c.getBoundingClientRect()); for(let i=1;i<kids.length;i++) if(kids[i].left<kids[i-1].right-1) out.push('transport overlaps'); if(kids.at(-1).right>bar.getBoundingClientRect().right+1) out.push('transport is cut')}
    return [...new Set(out)]`)
  want(!bad.length, `${where}: ${bad.join('; ')}`)
}
try {
  // a keyboard that the test can open, because the emulated phone has none
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `{let h=0;const on=new Set();Object.defineProperty(window,'visualViewport',{value:{scale:1,offsetTop:0,get height(){return innerHeight-h},addEventListener:(t,f)=>on.add(f),removeEventListener:(t,f)=>on.delete(f)}});window.keyboard=n=>{h=n;on.forEach(f=>f())}}` })
  await cdp('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: down })
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }); await size(390, 780)
  await cdp('Page.navigate', { url: site }); await until(`document.querySelector('.scene-grid .scene')`); await sleep(1200); await shot('1-home')
  for (const w of [320, 360, 390, 430, 768]) { await size(w, 780); await fits(`home ${w}`) }
  await size(390, 780); await tapText('.site-head a', 'Creators'); await sleep(500); await shot('2-creators')
  const links = await js(`return [...document.querySelectorAll('.links a')].map(a=>a.href)`); want(links.length === 4 && await js(`return document.querySelector('#creators').getBoundingClientRect().top < innerHeight / 2`), 'the creator links were not reached'); step('home and creator links', links.length)

  await js(`scrollTo(0,0)`); await tapOn('.slots .slot:nth-child(2)'); await until(`document.querySelector('.pane-library .library')`); step('a new project opens with the library')
  await tapText('.library .scene', 'Hero intro'); await until(`document.querySelector('.clip')`); await sleep(700)
  const lit = await js(`const c=document.querySelector('.stage canvas'), t=new OffscreenCanvas(32,32).getContext('2d'); t.drawImage(c,0,0,32,32); const d=t.getImageData(0,0,32,32).data; let s=0; for(let i=0;i<d.length;i+=4) s+=d[i]+d[i+1]+d[i+2]; return Math.round(s/3072)`); want(lit > 25, `the added scene cannot be seen (${lit})`)
  const first = await clips(), over = Math.max(...first.map(c => c.end)); await tapText('.library .scene', 'End card'); await sleep(600); const second = (await clips()).filter(c => !first.some(f => f.id === c.id)); want(Math.abs(Math.min(...second.map(c => c.start)) - over) < 0.5, 'the second scene did not follow the first'); step('scenes are visible when added, and follow each other')
  await js(`await window.starvault.run('undo')`); await js(`await window.starvault.run('select',{ids:[]}); await window.starvault.run('seek',{time:3})`)

  // the canvas: move with one finger, resize and turn with two, double tap to write
  await pane(2); await sleep(300); const at = await mid('.screen'), box = await js(`const r=document.querySelector('.screen').getBoundingClientRect(); return [r.x,r.y,r.width]`), k = 1080 / box[2]
  const name = (await clips()).find(c => c.text?.text === 'Mars'), spot = [box[0] + name.x / k, box[1] + name.y / k]
  await js(`await window.starvault.run('select',{ids:['${name.id}']})`); await sleep(200); await swipe(spot, [spot[0], spot[1] - 40]); let now = await clip(name.id); want(Math.abs(now.y - (name.y - 40 * k)) < 25, `one finger moved the text to ${now.y}`)
  const was = now; await pinch([at[0] - 30, spot[1] - 40], [at[0] + 30, spot[1] - 40], [at[0] - 60, spot[1] - 40], [at[0] + 60, spot[1] - 40]); now = await clip(name.id); want(now.scale > was.scale * 1.8 && now.scale < was.scale * 2.2 && now.rotation === was.rotation, `the pinch gave scale ${now.scale}, rotation ${now.rotation}`)
  const r = 50; await pinch([at[0] - r, at[1]], [at[0] + r, at[1]], [at[0] - r * 0.87, at[1] - r / 2], [at[0] + r * 0.87, at[1] + r / 2]); now = await clip(name.id); want(Math.abs(now.rotation - 30) < 3, `two fingers turned it ${now.rotation} degrees`)
  await js(`for(let i=0;i<3;i++) await window.starvault.run('undo')`); want(Math.abs((await clip(name.id)).y - name.y) < 1, 'each gesture must be one undo step'); step('canvas: move, pinch, turn, undo')
  await js(`await window.starvault.run('select',{ids:['${name.id}']})`); await touch('touchStart', spot); await touch('touchEnd'); await sleep(90); await touch('touchStart', spot); await touch('touchEnd'); await until(`document.querySelector('.pane-inspector') && document.activeElement?.id === 'clip-text'`, 4000); await shot('3-typing'); step('double tap opens the text')
  for (const [w, h, n] of [[390, 780, 330], [360, 640, 290], [844, 390, 200], [1024, 768, 350]]) {
    await size(w, h); await js(`keyboard(${n}); document.getElementById('clip-text').focus()`); await sleep(400); await shot(`3-keyboard-${w}`)
    const r = await js(`const f=document.getElementById('clip-text'), a=f.getBoundingClientRect(), b=document.querySelector('.screen').getBoundingClientRect(), p=document.querySelector('.inspector').getBoundingClientRect(); return {active:document.activeElement===f, in:a.top>=0&&a.bottom<=innerHeight-${n}, apart:b.bottom<=p.top+1||b.right<=p.left+1, tall:b.height}`)
    want(r.active && r.in && r.apart && r.tall > 90, `keyboard at ${w}x${h}: ${JSON.stringify(r)}`); await js(`keyboard(0)`)
  }
  await size(390, 780); step('the keyboard leaves room for the field and the preview'); await js(`document.activeElement.blur()`)

  // the timeline: swipe scrolls, tap picks, holding moves, two fingers zoom
  await pane(2); await js(`await window.starvault.run('select',{ids:[]})`); await sleep(300); const target = () => js(`const e=[...document.querySelectorAll('.clip')].find(e=>e.title==='Mars'); e.scrollIntoView({block:'center'}); const r=e.getBoundingClientRect(); return [r.x+r.width/2, r.y+r.height/2, r.width]`)
  let c = await target(); const start = (await clip(name.id)).start, top0 = await js(`return document.querySelector('.tl-scroll').scrollTop`)
  await swipe([c[0], c[1]], [c[0], c[1] - 70]); want(await js(`return document.querySelector('.tl-scroll').scrollTop`) !== top0 || top0 > 0, 'the swipe did not scroll'); want((await clip(name.id)).start === start && !(await js(`return document.querySelectorAll('.clip.on').length`)), 'a swipe changed the clip')
  c = await target(); await sleep(200); await tap(c[0], c[1]); want(await js(`return document.querySelectorAll('.clip.on').length`) > 0, 'a tap did not select'); await tap(c[0], c[1]); want(await js(`return document.querySelectorAll('.clip.solo').length`) === 1, 'the second tap did not pick the clip alone'); await shot('4-timeline')
  c = await target(); await sleep(200); await swipe([c[0], c[1]], [c[0] + 60, c[1]], 450); const moved = (await clip(name.id)).start; want(moved > start + 0.3, `holding did not move the clip (${start} to ${moved})`); step('timeline: swipe, tap, hold and move', [start, moved])
  c = await target(); const edge = await js(`const r=document.querySelector('.clip.solo .edge.e').getBoundingClientRect(); return [r.x+r.width/2, r.y+r.height/2, r.width]`), long = (await clip(name.id)).duration; want(edge[2] >= 18, `the trim handle is ${edge[2]} px wide`); await swipe([edge[0], edge[1]], [edge[0] - 40, edge[1]]); want((await clip(name.id)).duration < long - 0.2, 'the handle did not trim'); step('timeline: trim')
  const wide = (await target())[2], b = await mid('.tl-scroll'); await pinch([b[0] - 30, b[1]], [b[0] + 30, b[1]], [b[0] - 70, b[1]], [b[0] + 70, b[1]]); want((await target())[2] > wide * 1.7, 'two fingers did not zoom the timeline'); step('timeline: pinch zoom')
  await js(`document.querySelector('.tl-scroll').scrollTop=0`); await sleep(200); await tapOn('.lane-head'); await until(`document.querySelector('dialog[open] .sheet-list')`); await shot('5-layer'); await tapText('dialog button', 'Hide this layer'); want((await js(`return window.starvault.run('get_project')`)).tracks.some(t => t.hidden), 'the layer was not hidden'); await js(`await window.starvault.run('undo')`); await tapOn('dialog .icon-btn'); step('layer options')

  await js(`await window.starvault.run('seek',{time:3})`); for (const [w, h] of [[320, 568], [360, 640], [390, 780], [430, 932], [768, 1024], [667, 375], [844, 390], [932, 430], [1024, 768]]) { await size(w, h); await cdp('Page.reload'); await sleep(700); await until(`document.querySelector('.stage canvas') && window.starvault`); await js(`await window.starvault.run('seek',{time:3})`); for (const n of w < 821 || h < 521 ? [1, 2, 3] : [0]) { if (n) { await pane(n); if (!(await js(`return !!document.querySelector('.panes button:nth-child(${n})[aria-pressed=true]')`))) await pane(n) } await fits(`editor ${w}x${h} panel ${n}`); const s = await js(`const r=document.querySelector('.screen').getBoundingClientRect(); return Math.max(r.width,r.height)`); want(s > 110, `the preview is ${Math.round(s)} px at ${w}x${h}`); await shot(`size-${w}x${h}-${n}`) } } step('nine screen sizes')

  await size(390, 780); await tapText('.topbar button', 'Export'); await until(`document.querySelector('dialog[open] select')`); await js(`const s=document.querySelector('dialog .pair select'); s.value='480'; s.dispatchEvent(new Event('change',{bubbles:true}))`); await sleep(200); await shot('6-export'); await fits('export'); await tapText('dialog button', 'Export'); await until(`document.querySelector('dialog video.result')`, 120000); await sleep(400); await shot('7-ready'); await fits('export result')
  const sheet = await js(`return navigator.canShare?.({files:[new File(['x'],'a.mp4',{type:'video/mp4'})]}) ?? false`); if (sheet) { await js(`navigator.share=async d=>{window.sent=d.files[0]}`); await tapText('dialog button', 'Share or save'); const f = await js(`return [window.sent?.name, window.sent?.type, window.sent?.size]`); want(f[2] > 5000 && f[1] === 'video/mp4', `shared ${f}`); step('share sheet gets the video', f) }
  await tapText('dialog button', 'Download'); let file; for (let i = 0; i < 50 && !file; i++) { file = readdirSync(down).find(x => x.endsWith('.mp4')); await sleep(200) } want(file && statSync(join(down, file)).size > 5000, 'no video was downloaded'); step('export on the phone', file)
  if (problems.length) throw new Error(`Page errors:\n${problems.join('\n')}`)
  console.log('PASS')
} catch (e) { console.error('FAIL', e.message, problems); await shot('fail').catch(() => {}); process.exitCode = 1 } finally { await close() }
process.exit()
