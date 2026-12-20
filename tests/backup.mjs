// Copies in a folder, the reminder and the file with everything, in a real Chrome. The folder is a stand-in inside the browser, because the
// system's folder window cannot be driven. Usage: node tests/backup.mjs <site url> <folder for the results>
import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { launch, sleep, step } from './chrome.mjs'

const site = process.argv[2] ?? 'http://localhost:5173/', out = resolve(process.argv[3] ?? join(tmpdir(), 'starvault-backup')), down = join(out, 'downloads')
rmSync(down, { recursive: true, force: true }); mkdirSync(down, { recursive: true })
const want = (ok, text) => { if (!ok) throw new Error(text) }
const button = text => `[...document.querySelectorAll('button')].find(b=>b.offsetParent&&b.textContent.trim().startsWith(${JSON.stringify(text)}))`
// the stand-in folder, and switches for what can go wrong with a real one
const FOLDER = `{const root=()=>navigator.storage.getDirectory().then(d=>d.getDirectoryHandle('My copies',{create:true}));window.folder=root;window.wrong='';
  window.showDirectoryPicker=async()=>{window.picked=(window.picked||0)+1;return root()};
  const H=FileSystemHandle.prototype;H.queryPermission=async()=>window.wrong==='ask'||localStorage.getItem('test-ask')?'prompt':'granted';H.requestPermission=async()=>{window.wrong='';localStorage.removeItem('test-ask');return'granted'};
  const F=FileSystemFileHandle.prototype,make=F.createWritable;F.createWritable=async function(...a){const w=await make.apply(this,a);if(window.wrong==='full'){const abort=w.abort.bind(w);return{write:async()=>{throw new DOMException('no space','QuotaExceededError')},close:async()=>{},abort}}return w}}`
const LIST = `const list=async(d,at='')=>{const o=[];for await(const [n,h] of d.entries()) if(h.kind==='file'){const f=await h.getFile();o.push({name:at+n,size:f.size,head:(await f.slice(12,90).text())})}else o.push(...await list(h,n+'/'));return o.sort((a,b)=>a.name<b.name?-1:1)};`
async function session(name, port, script = '') {
  const b = await launch(out, port), { cdp, js, until } = b
  await cdp('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: down }); if (script) await cdp('Page.addScriptToEvaluateOnNewDocument', { source: script })
  await cdp('Page.navigate', { url: site }); await until(`document.querySelector('.safety-cards')&&window.starvault`); await sleep(500)
  const click = async text => { await until(button(text)); await js(`${button(text)}.click()`); await sleep(300) }, files = () => js(`${LIST} return list(await window.folder())`)
  const home = async () => { await sleep(700); await js(`location.hash='#/'`); await until(`document.querySelector('.safety-cards')`); await sleep(300) }
  const give = async (selector, list) => { const { root } = await cdp('DOM.getDocument'), { nodeId } = await cdp('DOM.querySelector', { nodeId: root.nodeId, selector }); await cdp('DOM.setFileInputFiles', { nodeId, files: list }) }
  const see = async (w, h, shot) => { await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: w < 800 ? 2 : 1, mobile: w < 800 }); await sleep(400); await js(`document.querySelector('#safety')?.scrollIntoView()`); await sleep(300); if (shot) await b.shot(`${name}-${shot}`) }
  return { ...b, click, files, home, give, see }
}
let one, two
try {
  one = await session('a', 9383, FOLDER); const { cdp, js, until, shot, click, files, home, give, see } = one
  // a project with an imported picture
  const pic = join(one.tmp, 'logo.png'); writeFileSync(pic, Buffer.from(await js(`const c=new OffscreenCanvas(400,300),x=c.getContext('2d');x.fillStyle='#e33';x.fillRect(0,0,400,300);const b=await c.convertToBlob();let s='';new Uint8Array(await b.arrayBuffer()).forEach(v=>s+=String.fromCharCode(v));return btoa(s)`), 'base64'))
  const id = (await js(`return window.starvault.run('create_project',{name:'Top 5: Mars?',format:'landscape'})`)).id; await js(`await window.starvault.run('apply_template',{template:'hook'})`); await click('My files'); await give('.library input[type=file]', [pic]); await until(`document.querySelector('.library .asset')`); await js(`const c=(await window.starvault.run('get_project')).tracks.flatMap(t=>t.clips); if(!c.some(x=>x.asset?.startsWith('user:'))) document.querySelector('.library .asset button').click()`); await home()
  await see(1280, 900, '1-section')

  // choosing the folder copies at once, next to a file that is not ours
  await js(`const d=await window.folder(), h=await d.getFileHandle('Top 5 Mars.starvault',{create:true}), w=await h.createWritable(); await w.write('mine, do not touch'); await w.close()`)
  await click('Choose a folder'); await until(`document.querySelector('.safety-cards').textContent.includes('Last copy today')`); let now = await files()
  want(now.length === 2 && now[0].name === 'Top 5 Mars 2.starvault' && now[0].head.startsWith(`{"copy":{"project":"${id}"`) && now[1].size === 18, `the folder has ${JSON.stringify(now)}`); await see(1280, 900, '2-copied'); step('the folder gets the project and leaves the other file alone')

  // a change is copied when the project closes, a new name replaces the old file, and older versions stay
  const edit = text => js(`await window.starvault.run('open_project',{id:'${id}'}); const c=(await window.starvault.run('get_project')).tracks.flatMap(t=>t.clips).find(c=>c.text); await window.starvault.run('update_clip',{id:c.id,text:{text:${JSON.stringify(text)}}})`)
  const aged = hours => js(`const {d,f}=await new Promise(ok=>{const r=indexedDB.open('starvault-video-creator-copies');r.onsuccess=()=>{const q=r.result.transaction('folder').objectStore('folder').get('it');q.onsuccess=()=>ok({d:r.result,f:q.result})}}); const x=f.files['${id}'], h=await f.dir.getFileHandle(x.file), b=await (await h.getFile()).arrayBuffer(), u=new Uint8Array(b), s=new TextDecoder('latin1').decode(u.slice(0,200)), at=/"at":(\\d{13})/.exec(s), t=String(+at[1]-${hours}*3600e3); for(let i=0;i<13;i++)u[at.index+5+i]=t.charCodeAt(i); const w=await h.createWritable(); await w.write(u); await w.close()`)
  await aged(2); await edit('Second version'); await home(); for (let i = 0; i < 40 && (now = await files()).length < 3; i++) await sleep(250)
  want(now.length === 3 && /^Older copies\/Top 5 Mars, \d{4}-\d\d-\d\d \d\dh\d\d\.starvault$/.test(now[0].name), `after the change the folder has ${now.map(f => f.name)}`)
  await js(`await window.starvault.run('open_project',{id:'${id}'}); await window.starvault.run('set_project',{name:'New name'})`); await home(); for (let i = 0; i < 40 && !(now = await files()).some(f => f.name === 'New name.starvault'); i++) await sleep(250); await sleep(300); now = await files()
  want(JSON.stringify(now.map(f => f.name.replace(/, .*/, ''))) === JSON.stringify(['New name.starvault', 'Older copies/Top 5 Mars', 'Older copies/Top 5 Mars', 'Top 5 Mars.starvault']), `after the rename the folder has ${now.map(f => f.name)}`); step('changes, a new name and older versions', now.map(f => f.name))

  // what can go wrong is said, and the copy before stays whole
  const size = now[0].size; await js(`window.wrong='full'`); await edit('Third version'); await home(); await until(`document.querySelector('.safety-cards article').textContent.includes('no space left')`); await until(`document.querySelector('.note')`); await see(1280, 900, '3-full'); want((await files()).find(f => f.name === 'New name.starvault').size === size, 'a failed copy damaged the one before')
  await js(`window.wrong=''`); await click('Try again'); await until(`document.querySelector('.safety-cards').textContent.includes('Last copy')`); step('a full disk is explained and does not damage anything')
  await js(`localStorage.setItem('test-ask','1')`); await js(`location.hash='#/edit/${id}'; window.old=1`); await cdp('Page.reload'); await until(`!window.old&&document.querySelector('.note')?.textContent.includes('needs your OK again')`); await sleep(500); await shot('a-4-ask'); await click('Allow'); await until(`!document.querySelector('.note')`); step('permission is asked again after the browser restarts')
  await home(); await js(`await (await navigator.storage.getDirectory()).removeEntry('My copies',{recursive:true})`); await click('Copy now'); await until(`document.querySelector('.safety-cards article').textContent.includes('was moved or deleted')`); step('a missing folder is noticed')
  await js(`await window.folder()`); await click('Stop'); await until(button('Choose a folder'))

  // the reminder
  await js(`localStorage.setItem('starvault-work', JSON.stringify({'${id}':650}))`); await edit('Fourth version'); await until(`document.querySelector('.note')?.textContent.includes('only exists in this browser')`); await shot('a-5-remind'); await see(390, 780); await shot('a-6-remind-phone'); await see(1280, 900)
  await click('Save a copy'); await until(`!document.querySelector('.note')`); for (let i = 0; i < 40 && !readdirSync(down).some(f => f === 'New name.starvault'); i++) await sleep(200); want(readdirSync(down).includes('New name.starvault'), 'no file was saved'); await edit('Fifth version'); await sleep(400); want(!(await js(`return !!document.querySelector('.note')`)), 'the reminder came back at once'); step('the reminder leads to a copy')

  // everything in one file, opened in another browser
  await js(`await window.starvault.run('create_project',{name:'Second',format:'vertical'}); await window.starvault.run('apply_template',{template:'hero-intro'}); await window.starvault.run('set_brand',{name:'Dias TV',color:'#ff00aa'})`); await home(); await click('Back up everything'); let file
  for (let i = 0; i < 60 && !file; i++) { file = readdirSync(down).find(f => /^Starvault backup .*\.starvault$/.test(f) && statSync(join(down, f)).size); await sleep(200) }
  want(file, 'no backup was saved'); const path = join(down, file); await sleep(500); await js(`await navigator.storage.estimate()`); await see(390, 780, '7-section-phone')
  const wide = await js(`return document.documentElement.scrollWidth`); want(wide <= 390, `the page is ${wide} wide on a phone`)
  await see(1280, 900); await give('.safety input[type=file]', [path]); await until(`document.querySelector('.toasts').textContent.includes('0 projects added. 2 already here')`); step('the same backup adds nothing twice')
  await edit('Changed after the backup'); await home(); await give('.safety input[type=file]', [path]); await until(`document.querySelector('.toasts').textContent.includes('1 project added. 1 already here')`); const names = (await js(`return window.starvault.run('list_projects')`)).map?.(p => p.name) ?? await js(`return [...document.querySelectorAll('.project strong')].map(e=>e.textContent)`); want(names.includes('New name') && names.includes('New name (from backup)'), `projects: ${names}`)
  want(await js(`await window.starvault.run('open_project',{id:'${id}'}); return (await window.starvault.run('get_project')).tracks.flatMap(t=>t.clips).some(c=>c.text?.text==='Changed after the backup')`), 'the project here was replaced'); step('a project that changed is kept, and the backup comes as another one')
  want(!one.problems.filter(p => !/copy to the folder|QuotaExceeded|NotFound/.test(p)).length, one.problems.join('\n'))

  two = await session('b', 9384); await two.give('.safety input[type=file]', [path]); await two.until(`document.querySelector('.toasts').textContent.includes('2 projects added')`); await two.until(`document.querySelectorAll('.project').length===2`); await sleep(300)
  const back = await two.js(`await window.starvault.run('open_project',{id:'${id}'}); const p=await window.starvault.run('get_project'), c=p.tracks.flatMap(t=>t.clips).find(c=>c.asset?.startsWith('user:')); const still=await window.starvault.run('get_brand'); return {name:p.name, pic:c?.asset, brand:still.name??still.brand?.name}`); want(back.name === 'New name' && back.pic && back.brand === 'Dias TV', `restored ${JSON.stringify(back)}`)
  await two.until(`document.querySelector('.stage canvas')`); await sleep(900); const red = await two.js(`await window.starvault.run('seek',{time:1}); await new Promise(r=>setTimeout(r,600)); const c=document.querySelector('.stage canvas'),x=new OffscreenCanvas(c.width,c.height).getContext('2d');x.drawImage(c,0,0);const d=x.getImageData(0,0,c.width,c.height).data;let n=0;for(let i=0;i<d.length;i+=16)if(d[i]>200&&d[i+1]<80&&d[i+2]<80)n++;return n`); await two.shot('b-1-restored'); want(red > 500, `the imported picture is not on screen (${red})`)
  await two.home(); await two.js(`const b=new File([new Uint8Array(await (await fetch('data:application/octet-stream;base64,'+btoa('SVBACK1\\n\\0\\0\\0\\x05{"v"'))).arrayBuffer())],'cut.starvault'), t=new DataTransfer(); t.items.add(b); const i=document.querySelector('.safety input[type=file]'); i.files=t.files; i.dispatchEvent(new Event('change',{bubbles:true}))`); await two.until(`document.querySelector('.toasts').textContent.includes('incomplete or damaged')`); step('an empty browser gets projects, files and brand back, and a damaged file is refused')
  console.log('PASS')
} catch (e) { console.log('FAIL', e.message); console.log([...(one?.problems ?? []), ...(two?.problems ?? [])].slice(0, 5).join('\n')); await one?.shot('a-fail').catch(() => {}); await two?.shot('b-fail').catch(() => {}); process.exitCode = 1 } finally { await one?.close(); await two?.close() }
process.exit()
