// Copies in other sizes and in the other language, in a real Chrome, on a computer and on a phone. Usage: node tests/variants.mjs <site url> <folder for the results>
import { mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { launch, sleep, step } from './chrome.mjs'

const site = process.argv[2] ?? 'http://localhost:5173/', out = resolve(process.argv[3] ?? join(tmpdir(), 'starvault-variants'))
mkdirSync(out, { recursive: true })
const { cdp, js, until, shot, problems, close } = await launch(out, 9380)
const want = (ok, text) => { if (!ok) throw new Error(text) }
const run = (name, q = {}) => js(`return window.starvault.run(${JSON.stringify(name)}, ${JSON.stringify(q)})`)
const click = async (scope, text) => { const find = `[...document.querySelectorAll(${JSON.stringify(scope)})].find(b=>b.offsetParent&&!b.disabled&&b.textContent.includes(${JSON.stringify(text)}))`; await until(find); await js(`${find}.click()`); await sleep(250) }
const menu = async find => { await js(`const p=[...document.querySelectorAll('.project')].find(${find}); p.scrollIntoView({block:'center'}); p.querySelector('.menu button').click()`); await sleep(300) }
const home = async () => { await sleep(1300); await js(`location.hash='#/'`); await until(`document.querySelector('.projects .project')`); await sleep(400) }
const previews = async n => { await until(`document.querySelectorAll('dialog .variant-pic img').length===${n} && [...document.querySelectorAll('dialog .variant-pic img')].every(i=>i.complete&&i.naturalWidth)`, 60000); await sleep(200) }
const phone = async on => { await cdp('Emulation.setTouchEmulationEnabled', { enabled: on, maxTouchPoints: on ? 5 : 1 }); await (on ? cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 780, deviceScaleFactor: 2, mobile: true }) : cdp('Emulation.clearDeviceMetricsOverride')); await sleep(400) }
/** Average brightness of the top strip and of the middle of a frame: the space around whole footage must not be black, and must be darker than the footage. */
const light = async (id, t) => js(`await window.starvault.run('open_project',{id:${JSON.stringify(id)}}); const r=await window.starvault.run('render_frame',{time:${t}}), b=await createImageBitmap(r.blob), k=new OffscreenCanvas(60,60), c=k.getContext('2d'); c.drawImage(b,0,0,60,60); const of=(y,h)=>{const d=c.getImageData(0,y,60,h).data; let s=0; for(let i=0;i<d.length;i+=4) s+=d[i]+d[i+1]+d[i+2]; return Math.round(s/(d.length/4*3))}; return [b.width<b.height, of(2,8), of(25,10)]`)
const fits = async where => { const bad = await js(`const W=innerWidth,out=[]; if(document.documentElement.scrollWidth>W) out.push('page scrolls sideways'); for(const e of document.querySelectorAll('dialog[open] :is(button,a,label,img)')){const r=e.getBoundingClientRect(); if(!r.width)continue; if(r.right>W+1||r.left<-1) out.push((e.textContent||e.tagName).slice(0,30)+' is off screen'); if(e.matches('button,a')&&Math.min(r.width,r.height)<33) out.push((e.textContent||'').slice(0,30)+' is '+Math.round(r.width)+'x'+Math.round(r.height))} return out`); want(!bad.length, `${where}: ${bad.join('; ')}`) }
try {
  await cdp('Page.navigate', { url: site }); await until(`document.querySelector('.slot') && window.starvault`)
  const made = await run('create_project', { name: 'Match 3', format: 'landscape' })
  await run('edit', { ops: [{ op: 'add_clip', asset: 'kit:jumppad', start: 0, duration: 3 }, { op: 'add_clip', asset: 'kit:core-push-artheya', start: 3, duration: 3 }, { op: 'apply_template', template: 'hook', start: 0 }, { op: 'apply_template', template: 'hero-intro', start: 6, params: { hero: 'mars' } }, { op: 'add_captions', captions: [{ start: 3, end: 5, text: 'This is what I wrote myself' }] }] })
  const before = JSON.stringify(await run('get_project'))

  // from the open project, on a computer
  await until(`document.querySelector('.topbar .menu button')`); await js(`document.querySelector('.topbar .menu button').click()`); await click('.menu-list button', 'Make other sizes'); await previews(2); await shot('1-sizes'); await click('.seg button', 'Fill the frame'); await sleep(300); await previews(2); await shot('2-sizes-crop'); await click('.seg button', 'Show all of it'); await previews(2)
  await click('dialog button', 'Make 2 copies'); await until(`document.querySelectorAll('.variant-made li').length===2`, 60000); await shot('3-made')
  want(JSON.stringify(await run('get_project')) === before, 'the original changed'); let list = await run('list_projects'); want(list.length === 3, `there are ${list.length} projects`)
  const tall = list.find(p => p.name === 'Match 3 (Vertical short)'), square = list.find(p => p.name === 'Match 3 (Square video)'); want(tall?.height === 1920 && square?.width === 1080, `copies: ${JSON.stringify(list)}`); step('copies in two sizes, original untouched')
  await click('.variant-made a', 'Open'); await until(`location.hash.includes(${JSON.stringify(tall.id)}) && document.querySelector('.stage canvas')`); await sleep(800); await shot('4-vertical')
  const [portrait, edge, mid] = await light(tall.id, 4); want(portrait && edge > 6 && mid > edge * 1.3, `the space around the footage has brightness ${edge}, the footage ${mid}`); step('the footage is whole, over a darker copy', [edge, mid])
  const big = (await run('get_project')).tracks.flatMap(t => t.clips); want(big.find(c => c.text?.text === 'This is what I wrote myself').text.size > 45, 'the subtitle is too small'); want(big.find(c => c.asset === 'kit:render-mars').x === 540, 'the scene kept the wide layout')
  await js(`const r=await window.starvault.run('render_frame',{times:[1,2.8,3.2,4,8,9],width:1500}); const b=new Uint8Array(await r.blob.arrayBuffer()); document.body.insertAdjacentHTML('beforeend','<img id=sheet style="position:fixed;inset:0;z-index:99;width:100%;height:100%;object-fit:contain;background:#111">'); const i=document.getElementById('sheet'); i.src=URL.createObjectURL(new Blob([b])); await i.decode()`); await shot('5-vertical-frames'); await js(`document.getElementById('sheet').remove()`)

  const film = await js(`const r=await window.starvault.run('export',{height:480,quality:'draft',from:2,to:4}), v=document.createElement('video'); v.muted=true; v.src=URL.createObjectURL(r.blob); await new Promise((ok,no)=>{v.onloadeddata=ok;v.onerror=no}); return [v.videoWidth,v.videoHeight,Math.round(v.duration*10)/10]`); want(film[0] < film[1] && Math.abs(film[2] - 2) < 0.2, `exported ${film}`); step('the copy exports', film)

  // from the list of projects, on a phone
  await phone(true); await home(); await menu(`p=>p.textContent.includes('Match 3')&&!p.textContent.includes('(')`); await shot('6-phone-menu'); want(await js(`return document.querySelector('.menu-list').getBoundingClientRect().left`) >= 0, 'the menu leaves the screen'); await click('.menu-list button', 'Copy in another language'); await previews(1); await shot('7-phone-language'); await fits('language')
  want(await js(`return document.querySelector('dialog .seg [aria-pressed=true]').textContent`) === 'Portuguese', 'Portuguese was not offered first'); want((await js(`return document.querySelector('.variant-left').textContent`)).includes('This is what I wrote myself'), 'what is left to translate is not listed')
  await click('dialog button', 'Make the Portuguese copy'); await until(`document.querySelector('.variant-made li')`, 60000); await shot('8-phone-language-made'); await fits('language made'); await click('dialog footer button', 'Done')
  await until(`document.querySelectorAll('.project').length===4`); list = await run('list_projects'); const pt = list.find(p => p.name === 'Match 3 (Portuguese)'); want(pt, 'there is no Portuguese copy'); await run('open_project', { id: pt.id }); await until(`document.querySelector('.stage canvas')`)
  const words = (await run('get_project')).tracks.flatMap(t => t.clips).flatMap(c => (c.text ? [c.text.text] : [])); want(['Quando o tank', 'chega em você', 'Guia de herói', 'Mars', 'This is what I wrote myself'].every(w => words.includes(w)), `words: ${words}`); step('a Portuguese copy, with the typed text kept')
  await home(); await menu(`p=>p.textContent.includes('(Vertical')`); await click('.menu-list button', 'Make other sizes'); await previews(2); await shot('9-phone-sizes'); await fits('sizes'); await js(`document.querySelector('.variant input').click()`); await click('dialog button', 'Make 1 copy'); await until(`document.querySelectorAll('.variant-made li').length===1`, 60000); await shot('10-phone-made'); await fits('sizes made'); await click('dialog footer button', 'Done'); want((await run('list_projects')).some(p => p.name === 'Match 3 (Square video)'), 'no square copy'); step('both work on a phone')

  // images, and the interface in Portuguese
  await phone(false); const thumb = await run('create_project', { name: 'Capa', format: 'thumbnail' }); await run('apply_template', { template: 'thumb-hero', params: { hero: 'caleo' } }); await js(`[...document.querySelectorAll('.lang')][0]?.click(); localStorage.setItem('starvault-lang','pt')`); await sleep(1500); await cdp('Page.reload'); await sleep(700); await until(`document.querySelector('.topbar .menu') && window.starvault`)
  await js(`document.querySelector('.topbar .menu button').click()`); await click('.menu-list button', 'Fazer outros tamanhos'); await previews(3); await shot('11-image-pt'); await click('dialog button', 'Criar 3 cópias'); await until(`document.querySelectorAll('.variant-made li').length===3`, 60000); want((await js(`return document.querySelector('.variant-made').textContent`)).includes('Capa (Capa vertical)'), 'the copies have no Portuguese names'); await click('dialog footer button', 'Pronto'); step('image formats, in Portuguese')

  // agents
  const a = await run('make_formats', { project: made.id, formats: ['square'], footage: 'crop' }); want(a.projects.length === 1 && a.projects[0].width === 1080, 'make_formats'); const l = await run('translate_project', { project: made.id, to: 'pt' }); want(l.textsChanged === 3 && l.leftToTranslate.length === 1, `translate_project: ${JSON.stringify(l)}`)
  want(await js(`return window.starvault.run('make_formats',{formats:['landscape']}).then(()=>false,e=>e.message.includes('post'))`), 'a format of the other kind was accepted'); want((await run('status')).project.id === thumb.id, 'the open project changed'); step('agent commands')
  if (problems.length) throw new Error(`Page errors:\n${problems.join('\n')}`)
  console.log('PASS')
} catch (e) { console.error('FAIL', e.message, problems); await shot('fail').catch(() => {}); process.exitCode = 1 } finally { await close() }
process.exit()
