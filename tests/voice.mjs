// Narration and marks in a real Chrome, with a fake microphone. Usage: node tests/voice.mjs <site url> <folder for the results>
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { launch, sleep, step } from './chrome.mjs'

const site = process.argv[2] ?? 'http://localhost:5173/', out = resolve(process.argv[3] ?? join(tmpdir(), 'starvault-voice')), media = mkdtempSync(join(tmpdir(), 'sv-media-'))
mkdirSync(out, { recursive: true })
const { cdp, js, until, shot, problems, close } = await launch(out, 9381, ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'])
const want = (ok, text) => { if (!ok) throw new Error(text) }
const find = text => `[...document.querySelectorAll('button')].find(b=>b.offsetParent&&(b.textContent.trim().startsWith(${JSON.stringify(text)})||b.getAttribute('aria-label')?.startsWith(${JSON.stringify(text)})))`
const click = async text => { await until(find(text)); await js(`${find(text)}.click()`); await sleep(250) }
const press = async (key, code, vk, modifiers = 0) => { const e = { key, code, windowsVirtualKeyCode: vk, modifiers }; await cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...e, ...(key.length === 1 && !modifiers ? { text: key } : {}) }); await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...e }); await sleep(200) }
const run = (name, args = {}) => js(`return window.starvault.run(${JSON.stringify(name)},${JSON.stringify(args)})`), project = () => run('get_project'), clips = async () => (await project()).tracks.flatMap(t => t.clips.map(c => ({ ...c, layer: t.name })))
const size = async (width, height, mobile) => { await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile }); await cdp('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: 5 }); await sleep(500) }
const give = async files => { const { root } = await cdp('DOM.getDocument'), { nodeId } = await cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '.library input[type=file]' }); await cdp('DOM.setFileInputFiles', { nodeId, files }) }
const phase = () => js(`return document.querySelector('.recorder')?.dataset.phase`), reach = (name, ms) => until(`document.querySelector('.recorder')?.dataset.phase===${JSON.stringify(name)}`, ms)
const micsOff = () => js(`return window.mics.length>0 && window.mics.every(s=>s.getTracks().every(t=>t.readyState==='ended'))`)
const tap = async selector => { const [x, y] = await js(`const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [r.x+r.width/2,r.y+r.height/2]`); await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await sleep(40); await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(300) }
try {
  // the page is watched from outside: which sounds it plays, which microphones it opens, and how the microphone behaves
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `(()=>{window.sounds=[];window.mics=[];window.micFails='';const make=document.createElement.bind(document);document.createElement=(n,...a)=>{const e=make(n,...a);if(n==='audio'||n==='video')sounds.push(e);return e};
    if(!navigator.mediaDevices)return;const ask=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);navigator.mediaDevices.getUserMedia=async c=>{if(window.micFails)throw new DOMException('test',window.micFails);const s=await ask(c);mics.push(s);return s};
    if(location.search.includes('iphone')){const ok=MediaRecorder.isTypeSupported.bind(MediaRecorder);MediaRecorder.isTypeSupported=t=>t.startsWith('audio/mp4')&&ok(t)}
    if(location.search.includes('old')){delete window.AudioDecoder}})()` })
  const music = join(media, 'music.wav'), video = join(media, 'match.mp4')
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=440:d=20:r=48000', '-af', 'volume=4', music])
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=20', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', video])
  await size(1440, 900, false); await cdp('Page.navigate', { url: site }); await until(`document.querySelector('.slot')`); await sleep(800); await js(`document.querySelectorAll('.slot')[0].click()`); await until(`document.querySelector('.library')`)
  await click('My files'); await until(`document.querySelector('.library input[type=file]')`); await give([video, music]); await until(`document.querySelectorAll('.library .asset').length===2`, 30000); await sleep(400)
  for (const c of await clips()) await run('remove_clips', { ids: [c.id] })
  const found = (await run('search_assets', { category: 'user' })).assets, ref = t => found.find(a => a.type === t).asset
  await run('add_clip', { asset: ref('video'), start: 0 }); await run('add_clip', { asset: ref('audio'), start: 0 }); want((await clips()).length === 2, 'the video and the music were not added')

  // what can go wrong with the microphone
  await run('seek', { time: 2 }); await js(`micFails='NotAllowedError'`); await click('Record narration'); await reach('error'); want((await js(`return document.querySelector('.recorder').textContent`)).includes('blocked for this site'), 'no help for a blocked microphone'); await shot('1-blocked')
  await js(`micFails='NotFoundError'`); await click('Try again'); await sleep(200); want((await js(`return document.querySelector('.recorder').textContent`)).includes('No microphone was found'), 'no help without a microphone'); await js(`micFails=''`); await click('Try again'); await reach('ready'); step('blocked and missing microphone')

  // record with the timeline playing
  await sleep(1500); await shot('2-ready'); let top = 0; for (let i = 0; i < 15; i++) { top = Math.max(top, await js(`return parseFloat(document.querySelector('.meter i').style.width)`)); await sleep(100) } want(top > 5, `the level meter stays at ${top}%`)
  await click('Record from 0:02'); want(await phase() === 'count', 'there is no countdown'); await shot('3-count'); const still = await run('status'); want(Math.abs(still.playhead - 2) < 0.01, 'the playhead moved during the countdown')
  await press('Escape', 'Escape', 27); want(await phase() === 'ready', 'Escape did not cancel the countdown'); await click('Record from 0:02'); await reach('rec', 6000); const t0 = Date.now(); await sleep(2500); await shot('4-recording')
  const during = await run('status'), past = (Date.now() - t0) / 1000; want(Math.abs(during.playhead - 2 - past) < 0.6, `the timeline is at ${during.playhead} after ${past} s`); want(await js(`return sounds.every(e=>e.paused||e.muted||e.volume===0)`), 'the project sound plays into the microphone')
  await press('Delete', 'Delete', 46); want((await clips()).length === 2, 'a shortcut changed the project during the take')
  await sleep(1500); await press(' ', 'Space', 32); await reach('done', 20000); await shot('5-done'); const secs = (Date.now() - t0) / 1000
  let voice = (await clips()).find(c => c.voice); want(voice?.layer === 'VO' && Math.abs(voice.start - 2) < 0.001, `the take landed at ${JSON.stringify(voice)}`); want(voice.duration > 3.5 && voice.duration < secs + 0.2, `the take has ${voice.duration} s of ${secs}`); want(await micsOff(), 'the microphone is still open'); step('recorded', { start: voice.start, duration: voice.duration, layer: voice.layer })
  const real = await js(`const e=sounds.filter(e=>e.tagName==='AUDIO').at(-1); return [e.duration, e.seekable.length&&e.seekable.end(0)]`); want(Math.abs(real[0] - voice.duration) < 0.15 && real[1] > 1, `the recorded file reports ${real}`)

  // another take replaces it, in one undo step
  await click('Record again'); await reach('rec', 8000); await sleep(3200); await click('Stop'); await reach('done', 20000); const all = (await clips()).filter(c => c.voice); want(all.length === 1 && all[0].id !== voice.id && Math.abs(all[0].start - 2) < 0.001, 'the new take did not replace the old one'); want(await micsOff(), 'the microphone is still open after the second take')
  await run('undo'); want((await clips()).find(c => c.voice)?.id === voice.id, 'undo did not bring the first take back'); await run('redo'); voice = all[0]; await click('Done'); want(!(await phase()), 'the recorder did not close'); step('second take and undo')

  // the music goes down under the voice, and the file sounds like the preview
  const before = await run('get_clip', { id: voice.id }); want(before.voice === true, 'the take is not a narration'); const times = [0.5, 1, 1.9, 2.05, 2.3, 3, 3.5, 4, 4.5, 5, 5.5, 6, 7, 9]
  const heard = async () => { const v = []; for (const t of times) { await run('seek', { time: t }); await sleep(120); v.push(await js(`return sounds.filter(e=>e.tagName==='AUDIO'&&Math.abs(e.duration-20)<0.1).at(-1).volume`)) } return v }
  const file = async () => js(`const p=await window.starvault.run('get_project'), v=p.tracks.flatMap(t=>t.clips).find(c=>c.voice); const r=await window.starvault.run('export',{height:120,fps:10,quality:'draft',to:10});
    const b=await new OfflineAudioContext(1,1,48000).decodeAudioData(await r.blob.arrayBuffer()), d=b.getChannelData(0), tone=t=>{let a=0,c=0;const n=2400,s=Math.round(t*48000)-n/2;for(let i=0;i<n;i++){const w=2*Math.PI*440*(s+i)/48000;a+=d[s+i]*Math.sin(w);c+=d[s+i]*Math.cos(w)}return 2*Math.hypot(a,c)/n}; return ${JSON.stringify(times)}.map(tone)`)
  const p1 = await heard(); await run('update_clip', { id: voice.id, patch: { volume: 0.001 } }) // so only the music is measured
  const f1 = await file(); await run('undo'); const far = (a, b) => a.map((v, i) => Math.abs(v - b[i] / b.at(-1))), apart = far(p1, f1)
  want(p1[0] === 1 && p1.at(-1) === 1 && Math.abs(Math.min(...p1) - 0.3) < 0.01, `the preview volumes are ${p1}`); want(Math.max(...apart) < 0.08, `preview ${p1.map(v => v.toFixed(2))} and file ${f1.map(v => (v / f1.at(-1)).toFixed(2))} differ`); step('ducking, preview and file', { preview: p1.map(v => +v.toFixed(2)), file: f1.map(v => +(v / f1.at(-1)).toFixed(2)) })
  await run('select', { ids: [voice.id] }); await sleep(300); await shot('6-inspector'); const slider = `[...document.querySelectorAll('.inspector .range')].find(l=>l.textContent.includes('Lower other sounds')).querySelector('input')`
  await js(`const i=${slider}; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'0'); i.dispatchEvent(new Event('input',{bubbles:true}))`); await sleep(200); want((await project()).ducking === 0 && (await heard()).every(v => v === 1), 'the strength control does nothing'); await run('undo'); await run('update_clip', { id: voice.id, patch: { voice: false } }); want(!(await run('get_clip', { id: voice.id })).voice, 'an agent could not turn the narration off'); await run('undo'); step('ducking strength')

  // marks: key, button, ruler
  await run('select', { ids: [] }); await js(`document.activeElement.blur()`); await run('seek', { time: 5 }); await press('m', 'KeyM', 77); await run('seek', { time: 12 }); await press('m', 'KeyM', 77); await run('seek', { time: 13 }); await click('Mark this moment'); want(JSON.stringify((await project()).marks) === '[5,12,13]', `the marks are ${(await project()).marks}`)
  await press('m', 'KeyM', 77); want((await project()).marks.length === 2, 'M on a mark did not remove it'); await run('undo')
  await run('seek', { time: 8 }); await press(' ', 'Space', 32); await sleep(700); await press('m', 'KeyM', 77); want((await run('status')).playhead > 8.4, 'marking stopped the playback'); await press(' ', 'Space', 32); const four = (await project()).marks; want(four.length === 4 && four[1] > 8.4 && four[1] < 10, `marking during playback gave ${four}`)
  const flag = i => js(`const r=document.querySelectorAll('.tl-ruler .mark')[${i}].getBoundingClientRect(); return [r.x+r.width/2,r.y+r.height/2]`), [x, y] = await flag(1), mouse = (type, px, more) => cdp('Input.dispatchMouseEvent', { type, x: px, y, button: 'left', clickCount: 1, ...more })
  await mouse('mousePressed', x); for (let i = 1; i <= 8; i++) await mouse('mouseMoved', x + i * 5, { buttons: 1 }); await mouse('mouseReleased', x + 40); await sleep(200); const now = (await project()).marks; want(now[1] > four[1] + 0.2, `dragging moved the mark from ${four[1]} to ${now[1]}`); await shot('7-marks')
  await run('undo'); want((await project()).marks[1] === four[1], 'the drag is not one undo step'); step('marks: key, button, playback, drag, undo', now)
  await sleep(1500); await cdp('Page.reload'); await sleep(900); await until(`document.querySelector('.tl-ruler .mark') && window.starvault`); want((await project()).marks.length === 4, 'the marks were not saved'); step('marks are saved')

  // the highlight cut
  const id = (await clips()).map(c => c.id).join(); await run('set_marks', { times: [5, 12, 13] }); await click('Highlight cut'); await until(`document.querySelector('dialog[open] .cut-layers')`); await shot('8-highlight'); want((await clips()).map(c => c.id).join() === id, 'the dialog changed the clips before the answer')
  const layer = await js(`const l=[...document.querySelectorAll('.cut-layers label')]; return l.map(e=>e.textContent)`); want(layer.length === 2, `the dialog lists ${layer}`); await js(`[...document.querySelectorAll('.cut-layers label')].find(e=>e.textContent.includes('music')).querySelector('input').click()`); await sleep(150); await click('Make the cut')
  const cut = await clips(), films = cut.filter(c => c.type === 'video'), song = cut.find(c => c.type === 'audio' && !c.voice), talk = cut.filter(c => c.voice); want(films.length === 2 && JSON.stringify(films.map(c => [c.start, c.duration, c.in ?? 0])) === '[[0,6,1],[6,7,8]]', `the cut gave ${JSON.stringify(films.map(c => [c.start, c.duration, c.in]))}`)
  want(song.start === 0 && song.duration === 13 && !song.in, 'the music should only stop at the new end'); want(talk.length === 1 && Math.abs(talk[0].start - 1) < 0.001, `the voice is at ${talk[0]?.start}, not 1`); want(JSON.stringify((await project()).marks) === '[4,10,11]', 'the marks did not follow'); await shot('9-cut')
  await run('undo'); want((await clips()).map(c => c.id).join() === id, 'the cut is not one undo step'); const refused = await js(`return window.starvault.run('highlight_cut',{}).then(()=>'',e=>e.message)`); want(refused.includes('Ask the person'), 'an agent could cut other layers without asking'); const done = await run('highlight_cut', { before: 1, after: 1, tracks: 'all' }); want(JSON.stringify(done).includes('5'), JSON.stringify(done)); await run('undo'); step('highlight cut, undo, agents')

  // the same on a phone
  for (const [w, h] of [[320, 568], [390, 780], [844, 390]]) {
    await sleep(1300); await size(w, h, true); await cdp('Page.reload'); await sleep(900); await until(`document.querySelector('.tl-ruler .mark') && window.starvault`); await js(`await window.starvault.run('select',{ids:[]})`); await sleep(300); await shot(`phone-${w}-marks`)
    const bad = await js(`const o=[];for(const e of document.querySelectorAll('.tl-tools button,.cut-chip')){if(!e.checkVisibility())continue;const r=e.getBoundingClientRect();if(r.right>innerWidth+1||r.left<0||r.bottom>innerHeight)o.push((e.ariaLabel||e.textContent)+' is cut');if(Math.min(r.width,r.height)<33)o.push((e.ariaLabel||e.textContent)+' is small')}return o`); want(!bad.length, `${w}x${h}: ${bad}`)
    await tap('.cut-chip'); await until(`document.querySelector('dialog[open]')`); await sleep(300); await shot(`phone-${w}-highlight`); await tap('dialog .icon-btn')
    await run('seek', { time: 1 }); const had = (await project()).marks.length; await tap('.mark-btn'); want((await project()).marks.length === had + 1, 'the touch button did not mark'); await tap('.mark-btn'); want((await project()).marks.length === had, 'the touch button did not remove the mark')
    await run('seek', { time: 14 }); await click('Record narration'); await reach('ready'); await sleep(400); await shot(`phone-${w}-ready`); const wide = await js(`const r=document.querySelector('.recorder'), b=document.querySelector('.rec-go').getBoundingClientRect(); return [r.scrollWidth<=r.clientWidth, b.bottom<=innerHeight&&b.top>=0]`); want(wide.every(Boolean), `the recorder does not fit at ${w}x${h}`)
    if (w === 390) { await tap('.rec-go'); await reach('rec', 6000); await sleep(1500); await shot('phone-390-rec'); await tap('.rec-go.stop'); await reach('done', 20000); await shot('phone-390-done'); const t = (await clips()).filter(c => c.voice); want(t.length === 2 && t.some(c => Math.abs(c.start - 14) < 0.001), 'the phone take is missing') }
    await click('Close')
  }
  want(await micsOff(), 'closing the recorder left the microphone open'); step('phone sizes')

  // iPhones record MP4, and older ones cannot read it back with the modern decoder
  for (const mode of ['iphone', 'iphone-old']) {
    await sleep(1300); await size(390, 780, true); const hash = await js(`return location.hash`); await cdp('Page.navigate', { url: 'about:blank' }); await cdp('Page.navigate', { url: `${site}?${mode}${hash}` }); await sleep(900); await until(`document.querySelector('.tl-ruler') && window.starvault`)
    const n = (await clips()).filter(c => c.voice).length; await run('seek', { time: 30 }); await click('Record narration'); await reach('ready'); await click('Record from'); await reach('rec', 6000); await sleep(1800); await click('Stop'); await reach('done', 20000)
    const t = (await clips()).filter(c => c.voice), type = await js(`return (await fetch(sounds.filter(e=>e.tagName==='AUDIO').at(-1).src).then(r=>r.blob())).type`); want(t.length === n + 1 && t.at(-1).duration > 1.4, `${mode}: ${JSON.stringify(t.map(c => c.duration))}`); step(`${mode} recording`, type); want(type === (mode === 'iphone' ? 'audio/mp4' : 'audio/wav'), `${mode} saved ${type}`); await click('Done')
  }
  if (problems.length) throw new Error(`Page errors:\n${problems.join('\n')}`)
  console.log('PASS')
} catch (e) { console.error('FAIL', e.message, problems); await shot('fail').catch(() => {}); process.exitCode = 1 } finally { await close() }
process.exit()
