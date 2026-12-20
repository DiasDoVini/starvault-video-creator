// Tournament scenes filled in on a phone, and the files that keep a transparent background. Usage: node tests/tournament.mjs <site url> <folder for the results>
// Needs ffmpeg and ffprobe, which check every file that is made.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { launch, sleep, step } from './chrome.mjs'

const site = process.argv[2] ?? 'http://localhost:5173/', out = resolve(process.argv[3] ?? join(tmpdir(), 'starvault-tournament')), down = join(out, 'downloads')
rmSync(down, { recursive: true, force: true }); mkdirSync(down, { recursive: true })
const { cdp, js, until, shot, problems, close } = await launch(out, 9385)
const want = (ok, text) => { if (!ok) throw new Error(text) }
const size = async (width, height, mobile) => { await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile }); await sleep(500) }
const touch = (type, ...points) => cdp('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) })
const tap = async find => { await until(find); await js(`${find}.scrollIntoView({block:'center'})`); await sleep(200); const at = await js(`const r=${find}.getBoundingClientRect(); return [r.x+r.width/2, r.y+Math.min(r.height/2,60)]`); await touch('touchStart', at); await sleep(40); await touch('touchEnd'); await sleep(300) }
const named = (scope, text) => `[...document.querySelectorAll(${JSON.stringify(scope)})].find(b=>b.offsetParent&&b.textContent.includes(${JSON.stringify(text)}))`
const key = async (code, n) => { for (const type of ['rawKeyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type, key: code, code, windowsVirtualKeyCode: n }) }
const run = (name, q = {}) => js(`const r=await window.starvault.run('${name}',${JSON.stringify(q)}); return r&&typeof r==='object'?JSON.parse(JSON.stringify(r)):r`)
const words = async () => (await run('get_project')).tracks.flatMap(t => t.clips).filter(c => c.text).map(c => c.text.text ?? c.text)
/** Picks an option by the label of its field. */
const choose = (label, value) => js(`const f=[...document.querySelectorAll('dialog .field, .scene-form .field')].find(f=>f.textContent.startsWith(${JSON.stringify(label)})), s=f.querySelector('select,input'); const set=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(s),'value').set; s.focus(); set.call(s,${JSON.stringify(String(value))}); s.dispatchEvent(new Event(s.tagName==='SELECT'?'change':'input',{bubbles:true})); s.blur(); await new Promise(r=>setTimeout(r,200)); return s.value`)
const fresh = new Set()
const saved = async ext => { for (let i = 0; i < 100; i++) { const f = readdirSync(down).find(x => x.endsWith(ext) && !fresh.has(x)); if (f && statSync(join(down, f)).size) { fresh.add(f); return join(down, f) } await sleep(150) } throw new Error(`no ${ext} was downloaded`) }
const probe = (f, show) => execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', show, '-of', 'json', f]).toString()
/** RGBA pixels of one frame, by a decoder that keeps transparency. */
const pixels = (f, t, w, h, decoder = []) => { const b = execFileSync('ffmpeg', ['-v', 'error', ...decoder, '-i', f, '-ss', String(t), '-frames:v', '1', '-vf', `fps=30,scale=${w}:${h}`, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: 1e9 }); return (x, y) => [...b.subarray((Math.floor(y * h) * w + Math.floor(x * w)) * 4).subarray(0, 4)] }
const make = async () => { await js(`document.querySelector('dialog .btn.primary').click()`); await until(`/is ready/.test(document.querySelector('dialog h2')?.textContent)`, 180000) }
const open = async goal => { if (!(await js(`return !!document.querySelector('dialog[open]')`))) await js(`${named('.topbar button', 'Export')}.click()`); await until(`document.querySelector('dialog[open] select')`); await choose('What to make', goal) }
const take = async ext => { await js(`${named('dialog button', 'Download')}.click()`); return saved(ext) }
const shut = async () => { await js(`document.querySelector('dialog .icon-btn').click()`); await until(`!document.querySelector('dialog[open]')`) }
const inside = await (async () => `const W=innerWidth, bad=[...document.querySelectorAll('dialog *, .scene-form *')].filter(e=>e.checkVisibility()&&!e.matches('.unseen,option')&&(r=>r.width&&(r.right>W+1||r.left<-1))(e.getBoundingClientRect())).map(e=>e.className||e.tagName); return bad.join()`)()
try {
  await cdp('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: down }); await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }); await size(390, 780, true)
  await cdp('Page.navigate', { url: site }); await until(`document.querySelector('.scene-grid .scene') && window.starvault`); await sleep(800)

  // a bracket, typed with the keyboard of a phone
  await run('create_project', { name: 'Cup', width: 1080, height: 1920, kind: 'video' }); await until(`document.querySelector('.stage canvas')`); await js(`const b=document.querySelector('.panes button:nth-child(1)'); if(b.getAttribute('aria-pressed')!=='true') b.click()`); await tap(named('.library .scene', 'Tournament bracket')); await until(`document.querySelector('.clip')`)
  await tap(`document.querySelector('.panes button:nth-child(3)')`); await until(`document.querySelector('.scene-form')`); await sleep(500); await shot('1-form')
  const see = await js(`const c=document.querySelector('.stage canvas').getBoundingClientRect(), f=[...document.querySelectorAll('.scene-form input')].map(i=>i.getBoundingClientRect()); return {canvas:c.bottom>0&&c.height>150, fields:f.length, small:f.filter(r=>r.height<40).length}`); want(see.canvas && see.fields === 24 && !see.small, `the form is wrong: ${JSON.stringify(see)}`); want(!(await js(inside)), `outside the screen: ${await js(inside)}`)
  await tap(`document.querySelector('[name=t1]')`); await cdp('Input.insertText', { text: 'Alpha' }); await key('Enter', 13); await sleep(100); want(await js(`return document.activeElement.name`) === 's1', 'Enter did not go to the score'); await cdp('Input.insertText', { text: '0' }); await key('Enter', 13); await cdp('Input.insertText', { text: 'Bravo' }); await key('Enter', 13); await cdp('Input.insertText', { text: '2' }); await sleep(300)
  let w = await words(); want(w.includes('Alpha') && w.filter(x => x === 'Bravo').length === 4, `Bravo did not go on to win: ${w.join('|')}`); await shot('2-typed')
  await js(`document.activeElement.blur()`); for (let i = 0; i < 4; i++) await run('undo'); w = await words(); want(w.includes('Red Wolves') && !w.includes('Bravo') && !w.includes('Alpha'), 'each field must be one undo step'); step('a bracket from the keyboard, with winners and undo')
  await js(`const f=document.querySelector('[name=t1]'), d=new DataTransfer(); d.setData('text','A1\\nB2\\nC3\\nD4\\nE5\\nF6\\nG7\\nH8'); f.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}))`); await sleep(400); w = await words(); want(['A1', 'B2', 'C3', 'D4', 'E5', 'F6', 'G7', 'H8'].every(x => w.includes(x)), 'the list was not pasted')
  await choose('Teams', 4); await sleep(400); const four = await js(`return document.querySelectorAll('.scene-form input').length`); w = await words(); want(four === 2 + 8 + 2 && !w.includes('E5') && w.includes('D4'), `4 teams: ${four} fields, ${w.join('|')}`); await shot('3-four'); step('a pasted list, and 4 teams')
  for (const width of [320, 360]) { await size(width, 640, true); want(!(await js(inside)), `form at ${width}: ${await js(inside)}`) } await size(390, 780, true)

  // a countdown changes its length from the form
  await run('create_project', { name: 'Soon', width: 1280, height: 720, kind: 'video' }); await until(`document.querySelector('.stage canvas')`); await run('apply_template', { template: 'starting-soon', start: 0 }); await run('select', { ids: (await run('get_project')).tracks.flatMap(t => t.clips.map(c => c.id)) }); await js(`const b=document.querySelector('.panes button:nth-child(3)'); if(b.getAttribute('aria-pressed')!=='true') b.click()`); await until(`document.querySelector('.scene-form')`)
  await choose('Countdown', 30); await sleep(300); want(Math.abs((await run('status')).project.duration - 30) < 0.1, 'the countdown is not 30 s long'); await shot('4-countdown'); step('a countdown of another length')

  // exports, on the phone first
  await run('seek', { time: 10 }); await js(`${named('.topbar button', 'Export')}.click()`); await until(`document.querySelector('dialog[open] select')`); want(await js(`return document.querySelector('dialog select').value`) === 'clear', 'an overlay must start as a transparent video'); await sleep(300); await shot('5-dialog-phone'); want(!(await js(inside)), `dialog: ${await js(inside)}`)
  for (const goal of ['gif', 'sticker', 'frames']) { await open(goal); await until(`/about/.test(document.querySelector('dialog .hint').textContent)`, 60000); await shot(`5-${goal}-phone`); for (const width of [320, 390]) { await size(width, 780, true); want(!(await js(inside)), `${goal} at ${width}: ${await js(inside)}`) } }
  await shut(); await cdp('Emulation.setTouchEmulationEnabled', { enabled: false }); await size(1440, 900, false)

  // a short overlay: score bar over nothing, for two seconds
  await run('create_project', { name: 'Overlay', width: 1280, height: 720, kind: 'video' }); await run('apply_template', { template: 'score-bar', start: 0, duration: 2.5 }); await until(`document.querySelector('.clip')`); await sleep(500)
  await open('clear'); await shot('6-clear'); await make(); await shot('6-clear-done'); const webm = await take('.webm'), info = JSON.parse(probe(webm, 'stream=codec_name,width,height:stream_tags')), tag = JSON.stringify(info.streams[0].tags).toLowerCase()
  want(tag.includes('"alpha_mode":"1"') || tag.includes('alpha_mode'), `the WebM has no alpha: ${JSON.stringify(info)}`); let px = pixels(webm, 1.5, 1280, 720, ['-c:v', info.streams[0].codec_name === 'vp8' ? 'libvpx' : 'libvpx-vp9']); const corner = px(0.5, 0.9), bar = px(0.14, 0.065); want(corner[3] < 8 && bar[3] > 245 && bar[0] > 150 && bar[2] < 110, `alpha is wrong: ${corner} and ${bar}`); step('transparent WebM', [info.streams[0], corner, bar])

  await js(`${named('dialog button', 'Change settings')}.click()`); await open('gif'); await choose('Size', 640); await js(`const c=document.querySelector('dialog .check input'); if(!c.checked) c.click()`); await sleep(700); await until(`/about/.test(document.querySelector('dialog .hint').textContent)`, 60000); const said = await js(`return document.querySelector('dialog .hint').textContent`), guess = /about ([\d.]+) (KB|MB)/.exec(said)
  await make(); await shot('7-gif-done'); const gif = await take('.gif'), real = statSync(gif).size, told = +guess[1] * (guess[2] === 'KB' ? 1e3 : 1e6); want(told > real / 2.5 && told < real * 2.5, `the estimate was ${guess[0]} and the file has ${real} bytes`)
  const g = JSON.parse(probe(gif, 'stream=width,height:format=duration')); want(g.streams[0].width === 640 && g.streams[0].height === 360 && Math.abs(+g.format.duration - 2.5) < 0.12, `GIF: ${JSON.stringify(g)}`); px = pixels(gif, 1.5, 640, 360); want(px(0.5, 0.9)[3] === 0 && px(0.14, 0.065)[3] === 255, `GIF alpha: ${px(0.5, 0.9)} ${px(0.14, 0.065)}`); step('transparent GIF, size as estimated', [guess[0], real])

  await js(`${named('dialog button', 'Change settings')}.click()`); await open('apng'); await make(); const apng = await take('.png'), a = JSON.parse(probe(apng, 'stream=codec_name,nb_read_frames,width,pix_fmt')); px = pixels(apng, 1.5, 480, 270); want(a.streams[0].codec_name === 'apng' && px(0.5, 0.9)[3] === 0 && px(0.14, 0.065)[3] > 245, `APNG: ${JSON.stringify(a)}`); step('animated PNG', a.streams[0])

  await js(`${named('dialog button', 'Change settings')}.click()`); await open('frames'); await make(); const zipped = await take('.zip'), dir = join(out, 'frames'); rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true }); execFileSync(process.platform === 'win32' ? 'C:/Windows/System32/tar.exe' : 'unzip', process.platform === 'win32' ? ['-xf', zipped, '-C', dir] : ['-q', zipped, '-d', dir])
  const list = readdirSync(dir).sort(); px = pixels(join(dir, list[45]), 0, 1280, 720); want(list.length === 75 && list[0] === 'frame-0001.png' && px(0.5, 0.9)[3] === 0 && px(0.14, 0.065)[3] === 255, `frames: ${list.length}, ${list[0]}`); step('PNG frames in a ZIP', list.length); await shut()

  // Discord: a busy clip has to be made small enough
  await run('create_project', { name: 'Busy', width: 1920, height: 1080, kind: 'video' }); await run('add_clip', { type: 'video', asset: 'kit:teamfight-bridge', start: 0 }); await until(`document.querySelector('.clip')`); await sleep(900)
  for (const [goal, ext, side, limit] of [['emoji', '.gif', 128, 256e3], ['sticker', '.png', 320, 512e3]]) {
    await open(goal); await choose('In the square', 'crop'); const t0 = Date.now(); let slow = 0, live = true; const beat = (async () => { while (live) { const t = Date.now(); await js('return 1'); slow = Math.max(slow, Date.now() - t); await sleep(50) } })()
    await make(); live = false; await beat; await shot(`8-${goal}`); const f = await take(ext), s = JSON.parse(probe(f, 'stream=codec_name,width,height,r_frame_rate')).streams[0], bytes = statSync(f).size
    want(s.width === side && s.height === side && bytes < limit, `${goal}: ${JSON.stringify(s)}, ${bytes} bytes`); step(`Discord ${goal}`, [bytes, s.r_frame_rate, `${Date.now() - t0} ms`, `longest pause ${slow} ms`]); await js(`${named('dialog button', 'Change settings')}.click()`)
  }
  await shut()
  const agent = await js(`const o=[]; for (const q of [{format:'gif',for:'emoji',to:1},{format:'apng',width:200,to:0.5,colors:32},{format:'zip',fps:5,width:160,to:1},{format:'webm',transparent:true,height:240,to:0.5}]) { const r=await window.starvault.run('export',q); o.push([r.ext,r.blob.size>500,r.codec,r.name]) } let no=''; try { await window.starvault.run('export',{format:'mp4',transparent:true}) } catch(e) { no=e.message } return [...o,no]`)
  want(agent.slice(0, 4).map(a => a[0]).join() === 'gif,png,zip,webm' && agent.slice(0, 4).every(a => a[1]) && agent[4].includes('webm'), `agent: ${JSON.stringify(agent)}`); step('the same files for an agent', agent.slice(0, 4).map(a => a[2]))
  if (problems.length) throw new Error(`Page errors: ${problems.join(' ')}`)
  console.log('PASS')
} catch (e) { console.error('FAIL', e.message); await shot('fail').catch(() => {}); if (problems.length) console.error(problems.join('\n')); process.exitCode = 1 } finally { await close() }
process.exit()
