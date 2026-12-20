// Waveforms, beats and cutting on the beat in a real Chrome. Needs ffmpeg. Usage: node tests/beats.mjs <site url> <folder for the results>
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { launch, sleep, step } from './chrome.mjs'

const site = process.argv[2] ?? 'http://localhost:5173/', out = resolve(process.argv[3] ?? join(tmpdir(), 'starvault-beats')), media = mkdtempSync(join(tmpdir(), 'sv-beats-'))
mkdirSync(out, { recursive: true })
const { cdp, js, until, shot, problems, close } = await launch(out, 9390)
const want = (ok, text) => { if (!ok) throw new Error(text) }
const find = text => `[...document.querySelectorAll('button')].find(b=>b.offsetParent&&(b.textContent.trim().startsWith(${JSON.stringify(text)})||b.getAttribute('aria-label')?.startsWith(${JSON.stringify(text)})))`
const click = async text => { await until(find(text)); await js(`${find(text)}.click()`); await sleep(250) }
const run = (name, args = {}) => js(`return window.starvault.run(${JSON.stringify(name)},${JSON.stringify(args)})`), project = () => run('get_project'), clips = async () => (await project()).tracks.flatMap(t => t.clips.map(c => ({ ...c, layer: t.name })))
const size = async (width, height, mobile) => { await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile }); await cdp('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: 5 }); await sleep(500) }
const give = async files => { const { root } = await cdp('DOM.getDocument'), { nodeId } = await cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '.library input[type=file]' }); await cdp('DOM.setFileInputFiles', { nodeId, files }) }
const mouse = (type, x, y, more) => cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, ...more })
const dragBy = async (x, y, dx) => { await mouse('mousePressed', x, y); for (let i = 1; i <= 10; i++) await mouse('mouseMoved', x + (dx * i) / 10, y, { buttons: 1 }); await mouse('mouseReleased', x + dx, y); await sleep(200) }
/** A kick and a hi-hat, with a soft chord under them. The first kick is at `first`. */
const beatTrack = (name, bpm, secs, first, args = []) => { const P = 60 / bpm, t = `(t-${first})`, f = join(media, name); execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `aevalsrc='gte(t,${first})*(0.6*sin(2*PI*55*${t})*exp(-14*mod(${t},${P}))+0.18*(random(0)*2-1)*exp(-60*mod(${t}+${P / 2},${P})))+0.05*sin(2*PI*220*t)+0.05*sin(2*PI*330*t)':s=44100:d=${secs}`, ...args, f]); return f }
const offBeat = (t, bpm, first) => { const b = ((t - first) * bpm) / 60; return (Math.abs(b - Math.round(b)) * 60) / bpm }
/** Painted pixels of a canvas, and how wide it is. */
const ink = sel => js(`const c=document.querySelector(${JSON.stringify(sel)}); if(!c) return null; const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data; let n=0,gold=0,tall=0; for(let x=0;x<c.width;x++){let h=0;for(let y=0;y<c.height;y++){const i=(y*c.width+x)*4; if(d[i+3]>60){h++; if(d[i]>230&&d[i+1]>150&&d[i+1]<220&&d[i+2]<120)gold++}} n+=h; tall=Math.max(tall,h)} return {n,gold,tall,w:c.width,h:c.height}`)
try {
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `(()=>{window.workers=0;const W=Worker;window.Worker=class extends W{constructor(...a){super(...a);window.workers++}}})()` })
  const songs = [['s70.mp3', 70, 0.4], ['s92.m4a', 92.5, 0.21], ['s120.wav', 120, 0.5], ['s128.mp3', 128, 0.33], ['s140.ogg', 140, 0.15], ['s174.mp3', 174, 0.28]]
  const files = songs.map(([n, b, f]) => beatTrack(n, b, 40, f)), long = beatTrack('long.mp3', 126.4, 1200, 0.3), film = join(media, 'match.mp4')
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=12', '-i', files[2], '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', film])
  await size(1440, 900, false); await cdp('Page.navigate', { url: site }); await until(`document.querySelector('.slot')`); await sleep(800); await js(`document.querySelectorAll('.slot')[0].click()`); await until(`document.querySelector('.library')`)
  await click('My files'); await until(`document.querySelector('.library input[type=file]')`); await give([...files, long, film]); await until(`document.querySelectorAll('.library .asset').length===8`, 90000); await sleep(500)
  for (const c of await clips()) await run('remove_clips', { ids: [c.id] })
  const found = (await run('search_assets', { category: 'user' })).assets, ref = n => found.find(a => a.name === n).asset

  // how well it hears: known tracks in four formats, a long one, and the trailers of the kit
  const heard = {}
  for (const [n, bpm, first] of songs) {
    const b = await run('get_beats', { asset: ref(n.split('.')[0]) }), late = Math.max(...b.beats.filter(t => t > 1).map(t => offBeat(t, bpm * Math.max(1, Math.round(b.bpm / bpm)), first))); heard[n] = [b.bpm, `${Math.round(late * 1000)} ms off at most`]
    want([0.5, 1, 2].some(k => Math.abs(b.bpm / bpm / k - 1) < 0.002), `${n} came out at ${b.bpm}`); want(late < 0.045, `${n} is ${late} s off the beat`)
  }
  step('known tracks', heard)
  const t0 = Date.now(), slow = await run('get_beats', { asset: ref('long'), from: 1150 }); want(Math.abs(slow.bpm - 126.4) < 0.02 && slow.beats.every(t => offBeat(t, 126.4, 0.3) < 0.045), `the long track came out at ${slow.bpm}`); step('20 minute track, to its last beat', { seconds: (Date.now() - t0) / 1000, bpm: slow.bpm, worst: Math.max(...slow.beats.map(t => offBeat(t, 126.4, 0.3))) })
  const kit = {}; for (const id of ['trailer-2026', 'trailer-apex9', 'breakdown-stern', 'titan-capture']) { const b = await run('get_beats', { asset: `kit:${id}` }); kit[id] = b.beat ? [b.bpm, b.certainty] : `no clear beat (guess ${b.guess})` } step('kit videos', kit); want(kit['trailer-2026'][0] === 130 && kit['trailer-apex9'][0] === 140, 'the trailers changed')

  // the timeline: shape of the sound, beats on the clip and on the ruler
  for (let i = 0; i < 6; i++) await run('add_clip', { asset: 'kit:obelisk-jump-mars', start: i * 5, duration: 5, in: i * 4, volume: 0, track: (await project()).tracks[0].id })
  await run('add_clip', { asset: ref('s120'), start: 0 }); const song = (await clips()).find(c => c.type === 'audio'); await until(`document.querySelector('.clip.audio canvas.wave')`); await until(`document.querySelector('.beat-ruler canvas')`); await sleep(600); await shot('1-timeline')
  const wave = await ink('.clip.audio canvas.wave'), ruler = await ink('.beat-ruler canvas'); want(wave.n > 2000 && wave.gold > 20, `the clip shows ${JSON.stringify(wave)}`); want(ruler.gold > 10, `the ruler shows ${JSON.stringify(ruler)}`)
  await run('update_clip', { id: song.id, patch: { volume: 0.2 } }); await sleep(300); const quiet = await ink('.clip.audio canvas.wave'); want(quiet.n < wave.n * 0.6, 'the shape does not follow the volume'); await run('undo')
  const zoomTo = async z => { await js(`const i=document.querySelector('.zoom'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,String(Math.log(${z}))); i.dispatchEvent(new Event('input',{bubbles:true}))`); await sleep(300) }
  await zoomTo(400); await js(`document.querySelector('.tl-scroll').scrollLeft=6000`); await sleep(400); await shot('2-zoomed'); const close_ = await ink('.clip.audio canvas.wave'); want(close_.w < 3000 && close_.n > 1000, `at full zoom the canvas is ${JSON.stringify(close_)}`); await js(`document.querySelector('.tl-scroll').scrollLeft=0`); await zoomTo(60); step('waveform and beats', { wave, ruler, zoomed: close_.w })

  // snapping: a clip edge, the playhead and a mark, with and without the switch
  const edge = async i => js(`const r=document.querySelectorAll('.clip.video')[${i}].getBoundingClientRect(); return [r.right-3,r.y+r.height-6]`), end = async i => { const c = (await clips()).filter(c => c.type === 'video')[i]; return c.start + c.duration }
  const trimTo = async () => { await run('select', { ids: [(await clips()).filter(c => c.type === 'video')[2].id] }); await sleep(200); const [x, y] = await edge(2); await dragBy(x, y, -63); const t = await end(2); await run('undo'); return t }
  const on = await trimTo(); want(on === 14, `the edge stopped at ${on}`)
  await js(`${find('Snap to the beat')}.click()`); await sleep(200); const free = await trimTo(); want(offBeat(free, 120, 0.5) > 0.02, `with the switch off the edge stopped at ${free}`); await js(`${find('Snap to the beat')}.click()`); await sleep(200)
  const [rx, ry] = await js(`const r=document.querySelector('.tl-ruler').getBoundingClientRect(); return [r.x+128,r.y+20]`); await mouse('mousePressed', rx + 3.04 * 60, ry); await mouse('mouseReleased', rx + 3.04 * 60, ry); await sleep(150); want((await run('status')).playhead === 3, `the playhead went to ${(await run('status')).playhead}`)
  await run('set_marks', { times: [7.25] }); const [mx, my] = await js(`const r=document.querySelector('.tl-ruler .mark').getBoundingClientRect(); return [r.x+r.width/2,r.y+8]`); await dragBy(mx, my, 48); want((await project()).marks[0] === 8, `the mark went to ${(await project()).marks}`); step('snapping', { on, free })

  // the tempo panel
  await run('select', { ids: [song.id] }); await until(`document.querySelector('.beat-box .beat-tempo')`); await js(`document.querySelector('.beat-box').scrollIntoView({block:'center'})`); await sleep(200); await shot('3-panel'); const tempo = async () => (await run('get_beats', { clip: song.id })).bpm, text = () => js(`return document.querySelector('.beat-box').textContent`)
  await click('Half the tempo'); want(await tempo() === 60 && (await text()).includes('Set by hand'), 'the tempo was not halved'); await click('Double the tempo'); await click('Double the tempo'); want(await tempo() === 240, 'the tempo was not doubled'); await run('undo'); want(await tempo() === 120, 'undo did not bring the tempo back')
  const firstStrong = (await run('get_beats', { clip: song.id })).strong[0]; await click('Move the strong beat'); const strong = (await run('get_beats', { clip: song.id })).strong[0]; want(Math.abs(Math.abs(strong - firstStrong) % 1 - 0.5) < 0.01, `the strong beat is at ${strong}`); await click('Go back to the automatic beat'); want((await run('get_beats', { clip: song.id })).setByHand === false, 'the automatic beat did not come back')
  await js(`const i=document.querySelector('.beat-tempo input'); i.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'120.4'); i.dispatchEvent(new Event('input',{bubbles:true})); i.blur()`); await sleep(900); want(Math.abs(await tempo() - 120) < 0.02, `a typed 120.4 became ${await tempo()}`); await run('undo'); want((await run('get_beats', { clip: song.id })).setByHand === false, 'a typed tempo is not one undo step')
  await click('No beat in this sound'); want((await run('get_beats', { clip: song.id })).beat === false, 'the beat was not turned off'); await run('undo')
  await run('seek', { time: 4 }); await click('Tap'); await js(`const b=${find('Tap')}; let last=-1; const t0=performance.now(); await new Promise(ok=>{const go=async()=>{const t=(await window.starvault.run('status')).playhead, n=Math.floor((t-0.5)/1); if(n>last&&last>=0)b.click(); last=n; if(performance.now()-t0>7500)ok(); else setTimeout(go,8)}; go()})`); await sleep(1800); await js(`document.querySelector('.beat-box').scrollIntoView({block:'center'})`); await shot('4-tapped')
  const beatNow = await run('get_beats', { clip: song.id }); want(beatNow.setByHand && Math.abs(beatNow.bpm - 60) < 0.5 && beatNow.beats.slice(2, 20).every(t => offBeat(t, 120, 0.5) < 0.03), `tapping every second beat gave ${beatNow.bpm}, ${beatNow.beats.slice(0, 4)}`); await js(`${find('Pause')}?.click()`); await run('set_tempo', { clip: song.id, reset: true }); step('tempo: half, double, strong beat, typed, off, tapped', { tapped: beatNow.bpm })

  // cut on the beat, in the dialog
  await run('set_marks', { times: [] }); const before = JSON.stringify(await clips()), films = async () => (await clips()).filter(c => c.type === 'video'); await run('select', { ids: [] }); await click('Layers'); await shot('5-menu'); want(await js(`return [...document.querySelectorAll('.add-tracks .menu-list button')].every(b=>{const r=b.getBoundingClientRect();return b.contains(document.elementFromPoint(r.x+20,r.y+r.height/2))})`), 'the layer menu is covered'); await click('Cut on the beat'); await until(`document.querySelector('dialog[open] .seg')`); await sleep(400); await shot('5-cut-dialog'); want(JSON.stringify(await clips()) === before, 'the dialog changed the clips before the answer')
  await js(`[...document.querySelectorAll('dialog .seg button')].find(b=>b.textContent==='2').click()`); await sleep(200); await click('Make the cut'); let now = await films(); want(now.length === 6 && now.every((c, i) => offBeat(c.start + c.duration, 120, 0.5) < 0.02 && (!i || Math.abs(c.start - now[i - 1].start - now[i - 1].duration) < 0.002)), `the cut gave ${JSON.stringify(now.map(c => [c.start, c.duration]))}`); await shot('6-cut')
  await run('undo'); want(JSON.stringify(await clips()) === before, 'the cut is not one undo step')
  const some = (await films()).slice(1, 4).map(c => c.id); await run('select', { ids: some }); await sleep(300); await js(`document.querySelector('.beat-cut button').click()`); await until(`document.querySelector('dialog[open] .seg')`); want((await js(`return document.querySelector('dialog[open]').textContent`)).includes('Only the 3 clips'), 'the dialog does not use the picked clips'); await click('Cancel')
  const agent = await run('edit', { ops: [{ op: 'cut_on_beat', every: 1 }] }); now = await films(); want(now.slice(1).every(c => c.duration < 0.54), `an agent got ${JSON.stringify(now.map(c => c.duration))}`); await run('undo'); step('cut on the beat', agent.results[0])
  // a highlight cut whose parts meet the music
  await run('set_marks', { times: [5.3, 14.8, 24.1] }); await run('highlight_cut', { before: 2.2, after: 1.3, tracks: [], beat: true }); now = await films(); want(now.every((c, i) => i === now.length - 1 || Math.abs(c.start + c.duration - now[i + 1].start) < 0.002), 'the highlight cut left holes'); const joins = []; for (let i = 1; i < now.length; i++) if (Math.abs(now[i].in - now[i - 1].in - now[i - 1].duration) > 0.1) joins.push(now[i].start); await run('undo')
  await click('Highlight cut'); await until(`document.querySelector('dialog[open] .cut-layers')`); want((await js(`return document.querySelector('dialog[open]').textContent`)).includes('Round the parts to the beat'), 'the highlight cut does not offer the beat'); await shot('7-highlight'); await click('Cancel'); await run('set_marks', { times: [] }); step('highlight cut on the beat', joins)

  // sound of a video, and what was heard is kept
  await run('add_clip', { asset: ref('match'), start: 45 }); await js(`document.querySelector('.tl-scroll').scrollLeft=45*60-200`); await until(`[...document.querySelectorAll('.clip.video')].at(-1).querySelector('canvas.wave')`); await sleep(300); await shot('8-video')
  await sleep(1500); await cdp('Page.reload'); await sleep(900); await until(`document.querySelector('.beat-ruler canvas') && document.querySelector('.clip.audio canvas.wave')`); want(await js(`return window.workers`) === 0, 'the sound was analysed again after a reload'); step('kept after a reload')

  // phones
  for (const [w, h] of [[320, 568], [390, 780], [844, 390]]) {
    await sleep(1200); await size(w, h, true); await cdp('Page.reload'); await sleep(900); await until(`document.querySelector('.clip.audio canvas.wave') && window.starvault`); await run('select', { ids: [] }); await sleep(300); await shot(`phone-${w}`)
    const bad = await js(`const o=[];for(const e of document.querySelectorAll('.tl-tools button')){if(!e.checkVisibility())continue;const r=e.getBoundingClientRect();if(r.right>innerWidth+1||r.left<0||r.bottom>innerHeight)o.push((e.ariaLabel||e.textContent)+' is cut');if(Math.min(r.width,r.height)<33)o.push((e.ariaLabel||e.textContent)+' is small')}return o`); want(!bad.length, `${w}x${h}: ${bad}`)
    await click('Options for layer'); await sleep(200); await shot(`phone-${w}-layer`); await click('Cut this layer on the beat'); await until(`document.querySelector('dialog[open] .seg')`); await sleep(400); await shot(`phone-${w}-cut`); const fits = await js(`const d=document.querySelector('dialog[open]'),i=d.querySelector('.dialog-in'); return i.scrollWidth<=i.clientWidth+1&&d.getBoundingClientRect().right<=innerWidth+1`); want(fits, `the dialog is too wide at ${w}`); await click('Cancel')
    await run('select', { ids: [song.id] }); await sleep(200); await js(`[...document.querySelectorAll('button')].find(b=>b.offsetParent&&/^(Edit|Adjust|Properties|Inspector)/.test(b.textContent.trim()))?.click()`); await sleep(400); await js(`document.querySelector('.beat-box')?.scrollIntoView({block:'center'})`); await sleep(200); await shot(`phone-${w}-panel`); want(await js(`const b=document.querySelector('.beat-box'); return !b||!b.offsetParent||[...b.querySelectorAll('button,label')].every(e=>e.getBoundingClientRect().right<=innerWidth+1)`), `the beat panel is too wide at ${w}`)
  }
  step('phone sizes')
  if (problems.length) throw new Error(`Page errors:\n${problems.join('\n')}`)
  console.log('PASS')
} catch (e) { console.error('FAIL', e.message, problems); await shot('fail').catch(() => {}); process.exitCode = 1 } finally { await close() }
process.exit()
