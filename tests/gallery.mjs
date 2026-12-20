// Scenes people make, in a real Chrome: save, fill in, share by file and link, the gallery, agents and the whole backup. Usage: node tests/gallery.mjs <site url> <folder for the results>
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { launch, sleep, step } from './chrome.mjs'

const site = process.argv[2] ?? 'http://localhost:5173/', out = resolve(process.argv[3] ?? join(tmpdir(), 'starvault-gallery')), down = join(out, 'downloads')
rmSync(down, { recursive: true, force: true }); mkdirSync(down, { recursive: true })
const want = (ok, text) => { if (!ok) throw new Error(text) }, q = JSON.stringify
async function session(port) {
  const b = await launch(out, port), { cdp, js, until } = b
  await cdp('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: down }); await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `window.opened=[];window.open=u=>{opened.push(u);return null};Object.defineProperty(navigator,'clipboard',{value:{writeText:async t=>{window.copied=t}}})` })
  await cdp('Page.navigate', { url: site }); await until(`window.starvault&&document.querySelector('.my-home')`); await sleep(600)
  const find = (text, scope = '') => `[...document.querySelectorAll('${scope} button, ${scope} a')].find(b=>b.checkVisibility()&&!b.disabled&&b.textContent.trim().includes(${q(text)}))`
  const click = async (text, scope) => { await until(find(text, scope)); await js(`${find(text, scope)}.click()`); await sleep(300) }, go = async hash => { await sleep(2500); await js(`location.hash=${q(hash)}`); await sleep(500) }
  const type = (selector, text) => js(`const e=document.querySelector(${q(selector)}); Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e),'value').set.call(e,${q(text)}); e.dispatchEvent(new Event('input',{bubbles:true}))`)
  const label = (text, value) => js(`const e=[...document.querySelectorAll('.dialog .field, .scene-page .field')].find(l=>l.textContent.trim().startsWith(${q(text)})).querySelector('input,textarea,select'); Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e),'value').set.call(e,${q(value)}); e.dispatchEvent(new Event(e.matches('select')?'change':'input',{bubbles:true}))`)
  const give = async (selector, list) => { const { root } = await cdp('DOM.getDocument'), { nodeId } = await cdp('DOM.querySelector', { nodeId: root.nodeId, selector }); await cdp('DOM.setFileInputFiles', { nodeId, files: list }) }
  const toast = text => until(`document.querySelector('.toasts, .toast')?.textContent.includes(${q(text)})`), run = (name, args = {}) => js(`return window.starvault.run(${q(name)},${q(args)})`), clips = async () => (await run('get_project')).tracks.flatMap(t => t.clips)
  const size = async (width, height) => { await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: width < 800 ? 2 : 1, mobile: width < 800 }); await cdp('Emulation.setTouchEmulationEnabled', { enabled: width < 800, maxTouchPoints: 5 }); await sleep(500) }
  const close = () => js(`document.querySelector('.dialog header button, .dialog [aria-label="Close"]')?.click()`).then(() => sleep(250)), drawn = () => until(`document.querySelector('.scene-shot img')?.naturalWidth>50`)
  /** Nothing may stick out of the screen, and buttons must be big enough for a finger. */
  const fits = async where => {
    const bad = await js(`const W=innerWidth,out=[]; if(document.documentElement.scrollWidth>W) out.push('page scrolls sideways'); const d=document.querySelector('.dialog'); if(d&&d.scrollWidth>d.clientWidth+1) out.push('window scrolls sideways');
      for(const e of document.querySelectorAll((d?'.dialog ':'')+':is(button,a,input,select,textarea)')){if(!e.checkVisibility())continue;const r=e.getBoundingClientRect();if(!r.width)continue;const name=(e.getAttribute('aria-label')||e.textContent||e.className).trim().slice(0,30);
        if(r.right>W+1||r.left<-1) out.push(name+' is off screen'); if(e.matches('button,select')&&!e.matches('.link,.lang,.swatches button')&&Math.min(r.width,r.height)<33) out.push(name+' is '+Math.round(r.width)+'x'+Math.round(r.height))} return [...new Set(out)]`)
    want(!bad.length, `${where}: ${bad.join('; ')}`)
  }
  return { ...b, click, go, type, label, give, toast, run, clips, size, shut: close, drawn, fits }
}
const saved = async (pattern, n = 1) => { for (let i = 0; i < 60; i++) { const l = readdirSync(down).filter(f => pattern.test(f)); if (l.length >= n) { await sleep(200); return join(down, l[0]) } await sleep(200) } throw new Error(`no file like ${pattern} in ${readdirSync(down)}`) }
let a, b
try {
  a = await session(9392); const { js, until, shot, click, go, type, label, give, toast, run, clips, size, shut, drawn, fits } = a

  // the gallery: list, search and filters, at every width
  await click('Scene gallery', '.my-home'); await until(`document.querySelectorAll('.gallery .scene').length>=7`); await js(`document.querySelectorAll('.gallery img').forEach(i=>i.loading='eager')`); await until(`[...document.querySelectorAll('.gallery img')].every(i=>i.naturalWidth>50)`); await shot('1-gallery')
  const shown = () => js(`return [...document.querySelectorAll('.gallery .scene strong')].map(e=>e.textContent)`), all = await shown()
  await type('.gallery input[type=search]', 'DICA heroi'); want(q(await shown()) === q(['Hero tip']), `the search found ${await shown()}`); await type('.gallery input[type=search]', 'zzz'); await until(`document.querySelector('.gallery .empty')`); await type('.gallery input[type=search]', '')
  await click('Image', '.gallery'); want(q(await shown()) === q(['Question thumbnail']), 'the filter for images'); await click('Image', '.gallery'); await click('Vertical', '.gallery'); want((await shown()).length === 3, 'the filter for vertical'); await click('Vertical', '.gallery'); want((await shown()).length === all.length, 'the filters did not go away')
  for (const w of [320, 390, 768]) { await size(w, 780); await fits(`gallery ${w}`); if (w === 390) await shot('2-gallery-phone') } await size(1280, 860); step('gallery: list, search, filters', all)

  // fill one in and start a project with it
  await click('Hero tip', '.gallery'); await drawn(); await shot('3-use'); await label('The tip', 'Keep your distance'); await js(`const s=[...document.querySelectorAll('.dialog .field')].find(l=>l.textContent.startsWith('Hero')).querySelector('select'); s.value='mars'; s.dispatchEvent(new Event('change',{bubbles:true}))`); await sleep(900); await shot('4-filled')
  for (const w of [320, 390]) { await size(w, 780); await fits(`use ${w}`) } await shot('5-use-phone'); await size(1280, 860)
  await click('Use this scene', '.dialog'); await until(`location.hash.startsWith('#/edit/')&&document.querySelector('.clip')`); await sleep(500); let now = await clips()
  want(now.some(c => c.text?.text === 'Keep your distance') && now.some(c => c.text?.text === 'Mars') && now.some(c => c.asset === 'kit:render-mars') && new Set(now.map(c => c.group)).size === 1, `the new project has ${q(now.map(c => c.text?.text ?? c.asset))}`); want((await run('get_project')).height === 1350, 'the size of the scene was not kept'); step('a gallery scene became a project', now.length)

  // save some clips of another project, with a picture of the person
  const pic = join(a.tmp, 'badge.png'); writeFileSync(pic, Buffer.from(await js(`const c=new OffscreenCanvas(500,300),x=c.getContext('2d');x.fillStyle='#3e3';x.fillRect(0,0,500,300);const b=await c.convertToBlob();let s='';new Uint8Array(await b.arrayBuffer()).forEach(v=>s+=String.fromCharCode(v));return btoa(s)`), 'base64'))
  await sleep(2500); await run('create_project', { name: 'Episode', format: 'landscape' }); await run('apply_template', { template: 'hook', params: { line1: 'First words', line2: 'Second words' } }); const mine = (await clips()).filter(c => c.text).map(c => c.id); await run('add_clip', { type: 'text', text: { text: 'Leave me out' }, start: 6 }); await run('select', { ids: mine })
  await click('Save as my scene', '.inspector'); await drawn(); await until(`document.querySelectorAll('.scene-asks li').length>=2`); await shot('6-save'); want(!(await js(`return document.querySelector('.scene-asks').textContent+[...document.querySelectorAll('.scene-asks input')].map(i=>i.value)`)).includes('Leave me out'), 'a clip that was not picked is in the scene')
  for (const w of [320, 390]) { await size(w, 780); await fits(`save ${w}`) } await shot('7-save-phone'); await size(1280, 860)
  await label('Name', 'My <b>opening</b>'); await label('Who made it', 'Test channel'); await click('Save scene', '.dialog'); await toast('is in Scenes'); want((await js(`return document.querySelector('.toasts, .toast').innerHTML`)).includes('&lt;b&gt;'), 'the name was read as HTML')
  await click('Scenes', '.library'); await until(`document.querySelector('.my-lib .scene.mine img')?.naturalWidth>50`); await shot('8-library'); step('some clips were saved as a scene')

  // use it again in the same project: one undo step, and the clips are new
  const before = (await clips()).length; await run('seek', { time: 8 }); await click('My <b>opening</b>', '.my-lib'); await drawn(); await label('First line', 'Again'); await click('Add to the project', '.dialog'); await until(`!document.querySelector('.dialog')`); now = await clips(); const fresh = now.filter(c => c.start >= 7.9 && c.text)
  want(fresh.length === 2 && fresh.some(c => c.text.text === 'Again') && fresh.every(c => !mine.includes(c.id)), `the scene was not added at the playhead: ${q(fresh)}`); await run('undo'); want((await clips()).length === before, 'adding a scene must be one undo step'); step('my scene was used again, in one undo step')

  // share: link, file and the form. Nothing is sent
  await click('My <b>opening</b>', '.my-lib'); await click('Share', '.scene-acts'); await until(`document.querySelector('.share-ways input')`); await shot('9-share'); for (const w of [320, 390]) { await size(w, 780); await fits(`share ${w}`) } await shot('10-share-phone'); await size(1280, 860)
  await click('Copy the link', '.dialog'); const link = await js(`return window.copied`); want(link.startsWith(site) && /#\/scene\/1[\w-]+$/.test(link) && link.length < 2000, `the link is ${link?.length} long: ${link?.slice(0, 80)}`)
  await click('Save the file', '.share-ways section:nth-child(2)'); const file = await saved(/\.starscene$/); await click('Save the file and open the form', '.dialog'); const zip = await saved(/\.starscene\.gz$/); const opened = await js(`return window.opened`); want(opened.length === 1 && opened[0] === 'https://github.com/DiasDoVini/starvault-video-creator/issues/new?template=scene.yml', `the form was ${opened}`); await shut(); step('link, file and form', [link.length, file.split(/[\\/]/).pop(), zip.split(/[\\/]/).pop()])

  // a scene with a picture of the person goes by file, not by link
  await click('My files', '.library'); await give('.library input[type=file]', [pic]); await until(`document.querySelector('.library .asset')`); const own = (await js(`const m=await window.starvault.run('search_assets',{query:'badge'}); return JSON.stringify(m)`)).match(/user:[\w-]+/)[0]; const id = (await run('add_clip', { type: 'image', asset: own, start: 0 })).id ?? (await clips()).find(c => c.asset === own).id
  await run('select', { ids: [id, mine[0]] }); await click('Save as my scene', '.inspector'); await drawn(); await label('Name', 'With a picture'); await click('Save scene', '.dialog'); await toast('With a picture'); await js(`[...document.querySelectorAll('.toast')].find(t=>t.textContent.includes('With a picture')).querySelector('button').click()`); await until(`document.querySelector('.share-ways')?.textContent.includes('a link has no room')`); await click('Save the file', '.share-ways section:nth-child(2)'); const heavy = await saved(/^With a picture\.starscene$/); await shut(); step('a scene with a picture says why it has no link')

  // agents
  const listed = (await run('list_templates')).filter(t => t.id.startsWith('my:')); want(listed.length === 2, `agents see ${listed.length} scenes`); const op = listed.find(t => t.name.includes('opening')), key = op.params.find(p => p.default === 'First words').key
  const made = await run('save_scene', { name: 'From an agent', author: 'Agent', ids: mine, tag: 'opening' }); want(made.template.startsWith('my:') && made.params.length >= 2, q(made)); const n = (await clips()).length
  await run('edit', { ops: [{ op: 'apply_template', template: op.id, start: 20, params: { [key]: 'By an agent' } }, { op: 'apply_template', template: listed.find(t => t.name === 'With a picture').id, start: 24 }] }); now = await clips(); want(now.length === n + 4 && now.some(c => c.start >= 20 && c.text?.text === 'By an agent'), `the agent added ${now.length - n} clips`)
  want((await js(`try{await window.starvault.run('apply_template',{template:'${op.id}',params:{nothing:'x'}});return ''}catch(e){return e.message}`)).includes('is not a param'), 'a wrong param was accepted'); step('agents save, list and apply', listed.map(t => t.id.length > 4))

  // change and delete
  await click('Scenes', '.library'); await click('From an agent', '.my-lib'); await click('Name and fields', '.scene-acts'); await until(`document.querySelectorAll('.scene-asks li').length>=2`); await label('Name', 'Renamed'); await js(`document.querySelector('.scene-asks [type=checkbox]:checked').click()`); await click('Save scene', '.dialog'); await toast('Renamed'); want((await run('list_templates')).find(t => t.name === 'Renamed').params.length === made.params.length - 1, 'the field was not taken out')
  await click('Renamed', '.my-lib'); await click('Delete', '.scene-acts'); await click('Delete scene', '.dialog'); await until(`document.querySelectorAll('.my-lib .scene.mine').length===2`); step('rename, fewer fields, delete')

  // everything in one file
  await go('#/'); await until(`document.querySelectorAll('.my-home .scene.mine').length===2`); await sleep(600); await js(`document.querySelector('.my-home').scrollIntoView()`); await shot('11-home'); for (const w of [320, 390]) { await size(w, 780); await fits(`home ${w}`) } await js(`document.querySelector('.my-home').scrollIntoView()`); await sleep(300); await shot('12-home-phone'); await size(1280, 860)
  await click('Back up everything'); const whole = await saved(/\.starvault(-?\w*)?$|everything|backup/i); step('the whole backup', whole.split(/[\\/]/).pop())

  // another person: link, file, bad file
  b = await session(9393); const ways = { ...b }
  await ways.js(`location.hash=${q(link.slice(link.indexOf('#')))}`); await ways.until(`document.querySelector('.scene-page h1')?.textContent==='My <b>opening</b>'`); await ways.drawn(); await ways.shot('13-link'); for (const w of [320, 390]) { await ways.size(w, 780); await ways.fits(`link ${w}`) } await ways.shot('14-link-phone'); await ways.size(1280, 860)
  want(!(await ways.js(`return document.querySelector('.scene-page').textContent`)).includes('Leave me out') && (await ways.run('list_projects')).length === 0, 'looking at a link already made something'); await ways.label('First line', 'From a link'); await ways.click('Use this scene'); await ways.until(`location.hash.startsWith('#/edit/')&&document.querySelector('.clip')`); want((await ways.clips()).some(c => c.text?.text === 'From a link'), 'the link did not become a project'); step('a link opens, previews and becomes a project')
  await ways.go('#/scene/1AAAA-broken-link'); await ways.until(`document.querySelector('.scene-page')?.textContent.includes('did not open')`); await ways.shot('15-bad-link')
  await ways.go('#/'); await ways.until(`document.querySelector('[data-scene-file]')`); const media = () => ways.js(`return new Promise(ok=>{const r=indexedDB.open('starvault-video-creator');r.onsuccess=()=>{const q=r.result.transaction('media').objectStore('media').count();q.onsuccess=()=>ok(q.result)}})`)
  await ways.give('[data-scene-file]', [heavy]); await ways.until(`document.querySelector('.dialog')`); await ways.drawn(); await ways.shot('16-file'); want((await ways.js(`return document.querySelector('.dialog').textContent`)).includes('1 picture of its own') && await media() === 0, 'looking at a file already saved its picture'); await ways.click('Save in My scenes', '.dialog'); await ways.toast('Saved in My scenes'); want(await media() === 0, 'a saved scene must keep its own picture'); await ways.click('Use this scene', '.dialog'); await ways.until(`location.hash.startsWith('#/edit/')&&document.querySelector('.clip')`); want(await media() === 1 && (await ways.clips()).some(c => c.asset?.startsWith('user:p')), 'the picture did not come along'); step('a file shows what is inside, and its picture comes along only when used')
  const bad = join(b.tmp, 'bad.starscene'); writeFileSync(bad, 'SVSCENE1\nthis is not it'); await ways.go('#/'); await ways.until(`document.querySelector('[data-scene-file]')`); await ways.give('[data-scene-file]', [bad]); await ways.toast('larger than what the editor accepts'); want(!(await ways.js(`return !!document.querySelector('.dialog')`)), 'a bad file opened'); await ways.give('[data-scene-file]', [zip]); await ways.until(`document.querySelector('.dialog')?.textContent.includes('My <b>opening</b>')`); await ways.shut(); step('a bad file is refused with a reason')

  await ways.click('With a picture', '.my-home'); await ways.click('Edit the layers', '.scene-acts'); await ways.until(`location.hash.startsWith('#/edit/')&&document.querySelectorAll('.clip').length===2`); await ways.js(`document.querySelector('.topbar .menu button, .topbar [aria-haspopup]').click()`); await ways.click('Save as my scene'); await ways.drawn(); want(await ways.js(`return [...document.querySelectorAll('.dialog select')].at(-1).selectedOptions[0].textContent`) === 'In place of “With a picture”', 'the scene is not offered to be replaced'); await ways.click('Save scene', '.dialog'); await ways.toast('is in Scenes'); want((await ways.run('list_templates')).filter(t => t.id.startsWith('my:')).length === 1, 'the scene was doubled'); step('the layers of a scene can be edited and saved in its place')

  // in Portuguese the words of the gallery change too
  await ways.go('#/'); await ways.until(`document.querySelector('[data-scene-file]')`); await ways.js(`document.querySelector('.site-head .lang').click()`); await ways.go('#/gallery/hero-tip'); await ways.until(`document.querySelector('.dialog h2')?.textContent==='Dica de herói'`); await ways.drawn(); await ways.shot('17-portuguese'); want((await ways.js(`return [...document.querySelectorAll('.dialog textarea')].map(t=>t.value).join()`)).includes('Espere a parede'), 'the words of the scene are not in Portuguese'); await ways.js(`document.querySelector('.dialog header button').click()`); await ways.js(`document.querySelector('.site-head .lang').click()`); await ways.go('#/'); await ways.until(`document.querySelector('.safety-cards')`); step('the gallery in Portuguese')

  // the backup of the first person brings the scenes, once
  const restore = async () => { await ways.give('.safety-cards input[type=file]', [whole]) }
  await restore(); await ways.toast('scenes added'); await ways.until(`document.querySelectorAll('.my-home .scene.mine').length===3`); await sleep(5500); await restore(); await sleep(2500); want(await ways.js(`return document.querySelectorAll('.my-home .scene.mine').length`) === 3, 'the backup doubled the scenes'); step('the backup brings the scenes, once')

  // nothing left the site
  for (const s of [a, b]) { const far = await s.js(`return performance.getEntriesByType('resource').map(e=>e.name).filter(u=>!u.startsWith(location.origin)&&!u.startsWith('blob:')&&!u.startsWith('data:'))`); want(!far.length, `requests to ${far}`); const odd = s.problems.filter(x => !x.includes('larger than what the editor accepts')); want(!odd.length, `errors on the page: ${odd.join(' | ')}`) }
  step('no request left the site, and no errors'); console.log('PASS')
} catch (e) { console.error('FAIL', e.message); for (const [n, s] of [['a', a], ['b', b]]) if (s) { console.error(n, 'page errors:', s.problems); await s.shot(`fail-${n}`).catch(() => {}) } process.exitCode = 1 }
await a?.close(); await b?.close(); process.exit()
