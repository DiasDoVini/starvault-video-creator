// Stills, slow motion, zoom, green screen and masks in a real Chrome. Every clip shows its own frame number and its sound rises with time,
// so picture and sound can be compared with the moment they should show. Usage: node tests/effects.mjs <site url> <folder for the results>
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { launch, sleep, step } from './chrome.mjs'

const site = process.argv[2] ?? 'http://localhost:5173/', out = resolve(process.argv[3] ?? join(tmpdir(), 'starvault-effects')), media = mkdtempSync(join(tmpdir(), 'sv-media-'))
mkdirSync(out, { recursive: true })
const { cdp, js, until, shot, problems, close } = await launch(out, 9383)
const want = (ok, text) => { if (!ok) throw new Error(text) }
const find = text => `[...document.querySelectorAll('button')].find(b=>b.offsetParent&&(b.textContent.trim().startsWith(${JSON.stringify(text)})||b.getAttribute('aria-label')?.startsWith(${JSON.stringify(text)})))`
const click = async text => { await until(find(text)); await js(`${find(text)}.click()`); await sleep(300) }
const run = (name, args = {}) => js(`return window.starvault.run(${JSON.stringify(name)},${JSON.stringify(args)})`), project = () => run('get_project'), clips = async () => (await project()).tracks.flatMap(t => t.clips.map(c => ({ ...c, layer: t.name })))
const size = async (width, height, mobile) => { await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile }); await cdp('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: 5 }); await sleep(500) }
const give = async files => { const { root } = await cdp('DOM.getDocument'), { nodeId } = await cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '.library input[type=file]' }); await cdp('DOM.setFileInputFiles', { nodeId, files }) }
const open = title => js(`const s=[...document.querySelectorAll('.inspector details')].find(d=>d.querySelector('summary').textContent===${JSON.stringify(title)}); s.open=true; s.scrollIntoView(); return true`)
/** A press on a point of the canvas, in fractions of it. */
const press = async (fx, fy, touch) => { const [x, y] = await js(`const r=document.querySelector('.screen').getBoundingClientRect(); return [r.x+r.width*${fx},r.y+r.height*${fy}]`)
  if (touch) { await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await sleep(60); await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }) } else for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 })
  await sleep(400) }
const still = t => run('seek', { time: t }).then(() => sleep(350))
const near = (a, b, e) => Math.abs(a - b) <= e
/** What runs inside the page: reads the frame number, and the moment the sound is at. */
const HELP = `window.px=(img,w,h)=>{const c=window.pxc??=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d',{willReadFrequently:true});x.imageSmoothingQuality='high';x.drawImage(img,0,0,w,h);return x.getImageData(0,0,w,h).data};
  window.bits=img=>{const d=px(img,160,90);let n=0;for(let i=0;i<10;i++){const v=d[(5*160+i*16+8)*4+1];if(v>70&&v<170)return -1;if(v>=170)n|=1<<i}return n};
  window.view=()=>document.querySelector('.screen canvas');
  window.file=async o=>{const r=await window.starvault.run('export',{height:180,fps:30,quality:'high',...o});const v=document.createElement('video');v.muted=true;v.src=URL.createObjectURL(r.blob);await new Promise((ok,no)=>{v.onloadeddata=ok;v.onerror=no});return{v,blob:r.blob}};
  window.seekTo=(v,t)=>new Promise(ok=>{v.onseeked=()=>requestAnimationFrame(()=>ok());v.currentTime=t});
  window.tone=(d,t)=>{const n=2880,s=Math.round(t*48000)-n/2;let z=[],e=0;for(let i=1;i<n;i++){const a=d[s+i-1],b=d[s+i];e+=b*b;if(a<0&&b>=0)z.push(i-1+a/(a-b))}return e/n<1e-5||z.length<3?0:48000*(z.length-1)/(z.at(-1)-z[0])};`
try {
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `(()=>{window.gl=[];window.noGl=false;const get=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(k,...a){if(k==='webgl'&&window.noGl)return null;const c=get.call(this,k,...a);if(k==='webgl'&&c&&!gl.includes(c))gl.push(c);return c};
    window.reads=0;const rd=CanvasRenderingContext2D.prototype.getImageData;CanvasRenderingContext2D.prototype.getImageData=function(...a){if(this.canvas!==window.pxc)window.reads++;return rd.apply(this,a)};
    if(location.search.includes('nofilter'))delete CanvasRenderingContext2D.prototype.filter;${HELP}})()` })
  const game = join(media, 'game.mp4'), cam = join(media, 'cam.mp4'), ff = (...a) => execFileSync('ffmpeg', ['-v', 'error', ...a]), tags = 'setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv' // without tags Chrome guesses the colours of a small video in two ways
  ff('-f', 'lavfi', '-i', `color=black:s=640x360:r=30:d=12,format=yuv420p,geq=lum='if(lt(Y,44),if(mod(floor(N/pow(2,floor(X/64))),2),235,16),60+100*X/W)':cb='if(lt(Y,22),128,90)':cr='if(lt(Y,22),128,150)',${tags}`, '-f', 'lavfi', '-i', 'aevalsrc=0.5*sin(2*PI*(300*t+50*t*t)):d=12:s=48000', '-c:v', 'libx264', '-crf', '12', '-c:a', 'aac', '-b:a', '192k', '-shortest', game)
  ff('-f', 'lavfi', '-i', `color=0x10b048:s=640x360:r=30:d=12,format=gbrp,drawbox=x=220:y=60:w=200:h=300:color=0xd8a080:t=fill,drawbox=x=240:y=200:w=160:h=160:color=0x9aa898:t=fill,scale=out_color_matrix=bt709,format=yuv420p,${tags}`, '-c:v', 'libx264', '-crf', '12', '-pix_fmt', 'yuv420p', cam)
  await size(1440, 900, false); await cdp('Page.navigate', { url: site }); await until(`document.querySelector('.slot')`); await sleep(800); await js(`document.querySelectorAll('.slot')[0].click()`); await until(`document.querySelector('.library')`)
  await click('My files'); await until(`document.querySelector('.library input[type=file]')`); await give([game, cam]); await until(`document.querySelectorAll('.library .asset').length===2`, 30000); await sleep(400)
  for (const c of await clips()) await run('remove_clips', { ids: [c.id] })
  const found = (await run('search_assets', { category: 'user' })).assets, ref = n => found.find(a => a.name.startsWith(n)).asset
  const add = async (asset, o) => (await run('add_clip', { asset, ...o })).clips[0].id

  /* ---------- plays, from the buttons ---------- */
  const id = await add(ref('game'), { start: 0, duration: 10, in: 1 }); await still(4); await until(`bits(view())===150`); step('the preview shows frame 150 at 4 s')
  await run('select', { ids: [id] }); await open('On the play'); await shot('1-plays'); const steps = async () => js(`return document.querySelectorAll('.tl-scroll .clip').length`)
  await click('Freeze this frame'); let all = await clips(); want(all.length === 3 && all[1].freeze && near(all[1].in, 5, 0.001) && near(all[1].start, 4, 0.001) && near(all[2].start, 5.5, 0.001), JSON.stringify(all.map(c => [c.start, c.in, c.freeze]))); await shot('2-still')
  await run('undo'); want((await clips()).length === 1, 'the still is not one undo step'); await run('redo')
  const last = (await clips())[2].id; await run('select', { ids: [last] }); await still(8); await open('On the play'); await click('Slow motion here'); all = await clips(); want(all.length === 13 && await steps() === 13, `slow motion made ${all.length} clips`); await run('undo'); want((await clips()).length === 3, 'the slow motion is not one undo step'); await run('redo'); await shot('3-slow')
  const slow = all.reduce((m, c) => ((c.speed ?? 1) < (m.speed ?? 1) ? c : m)); want(near(slow.speed, 0.3, 0.01), `the slowest part runs at ${slow.speed}`)
  const total = Math.max(...all.map(c => c.end)), src = t => { const c = all.find(c => t >= c.start - 1e-6 && t < c.end - 1e-6); return (c.in ?? 0) + (c.freeze ? 0 : (t - c.start) * (c.speed ?? 1)) }, paceAt = t => { const c = all.find(c => t >= c.start && t < c.end); return c.freeze ? 0 : c.speed ?? 1 }

  // every frame of the file is the frame the timeline asks for, and the preview agrees
  const frames = await js(`window.f=await file({}); const n=Math.round(f.v.duration*30), o=[]; for(let i=0;i<n;i++){await seekTo(f.v,(i+.5)/30);o.push(bits(f.v))} return o`), wrong = frames.map((n, i) => ({ i, n, w: src(i / 30) * 30 })).filter(q => Math.abs(q.n - q.w) > 1.01)
  want(near(frames.length, total * 30, 2), `the file has ${frames.length} frames for ${total} s`); want(!wrong.length, `wrong frames in the file: ${JSON.stringify(wrong.slice(0, 6))}`); step('file: every frame is the right one', { frames: frames.length })
  const apart = []; for (let t = 3.7; t < total; t += 0.17) { const i = Math.round(t * 30); await run('seek', { time: i / 30 + 0.001 }); await sleep(230); const n = await js(`return bits(view())`); if (Math.abs(n - frames[i]) > 1) apart.push([i, n, frames[i]]) } want(!apart.length, `preview and file differ: ${JSON.stringify(apart)}`); step('preview: the same frames as the file')
  // the sound is at the same moment of the footage as the picture, and silent in the still
  const times = []; for (let t = 0.3; t < total - 0.2; t += 0.21) if (paceAt(t - 0.04) === paceAt(t + 0.04)) times.push(t)
  const heard = await js(`const b=await new OfflineAudioContext(1,1,48000).decodeAudioData(await f.blob.arrayBuffer()), d=b.getChannelData(0); return ${JSON.stringify(times)}.map(t=>tone(d,t))`), off = times.map((t, i) => (paceAt(t) ? { t, d: (heard[i] / paceAt(t) - 300) / 100 - src(t) } : { t, d: heard[i] }))
  want(off.every(q => Math.abs(q.d) < 0.06), `the sound is off at ${JSON.stringify(off.filter(q => Math.abs(q.d) >= 0.06))}`); step('file: sound and picture are together', { worst: Math.max(...off.map(q => Math.abs(q.d))).toFixed(3) })
  // playing: no black frame, no jump at the cuts
  await still(3); const live = await js(`const t0=performance.now(), o=[]; ${find('Play')}.click(); while(performance.now()-t0<${(total - 3.5) * 1000}){await new Promise(r=>requestAnimationFrame(r)); const s=await window.starvault.run('status'); o.push([s.playhead,bits(view())])} ${find('Pause')}.click(); return o`)
  const late = live.filter(([t, n]) => t < total && Math.abs(n / 30 - src(t)) > 0.2), blank = live.filter(q => q[1] < 1); want(live.length > 60 && late.length < live.length * 0.03 && !blank.length, `${late.length} of ${live.length} painted frames are late, ${blank.length} are empty: ${JSON.stringify(late.slice(0, 8))}`); step('preview: plays through the cuts', { painted: live.length, late: late.length })

  // zoom: ask for the point, over the parts of the slow motion
  const mid = (slow.start + slow.end) / 2; await still(mid); await run('select', { ids: [slow.id] }); await open('On the play'); await click('Zoom on the play'); await until(`document.querySelector('.tap-point')`); await shot('4-tap')
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await sleep(200); want(!(await js(`return !!document.querySelector('.tap-point')`)) && (await run('status')).selection.length === 1, 'Escape did not only cancel the point')
  await click('Zoom on the play'); await press(0.7, 0.6); want(!(await js(`return !!document.querySelector('.tap-point')`)), 'the point is still being asked for'); const zoomed = (await clips()).filter(c => c.keys?.scale); want(zoomed.length > 2, `${zoomed.length} clips got the zoom`); await sleep(300); await shot('5-zoom')
  const g = await js(`const d=px(view(),160,90), at=(x,y)=>d[(y*160+x)*4]; return [at(8,60),at(150,60)]`); want(g[0] > 85, `the left side still shows the edge of the footage: ${g}`); await run('undo'); want(!(await clips()).some(c => c.keys?.scale), 'the zoom is not one undo step'); step('zoom on a point, Escape, undo', { clips: zoomed.length })

  /* ---------- green screen and masks ---------- */
  for (const c of await clips()) await run('remove_clips', { ids: [c.id] })
  await add(ref('game'), { start: 0, duration: 10 }); const c2 = await add(ref('cam'), { start: 0, duration: 10 }), canvas = () => js(`return [...px(view(),160,90)]`), spot = (d, x, y) => [0, 1, 2].map(i => d[(y * 160 + x) * 4 + i]), like = (a, b, e) => a.every((v, i) => Math.abs(v - b[i]) <= e)
  await run('update_clip', { id: c2, patch: { opacity: 0 } }); await still(2); const under = await canvas(); await run('undo'); await still(2); const raw = await canvas()
  await run('select', { ids: [c2] }); await open('Green screen, mask, camera'); await js(`window.reads=0; const i=[...document.querySelectorAll('.inspector .check')].find(l=>l.textContent.includes('Remove the background')).querySelector('input'); i.click()`); await sleep(500); await shot('6-green')
  const key = await canvas(), made = await run('get_clip', { id: c2 }); want(made.chroma && like([0x10, 0xb0, 0x48], [1, 3, 5].map(i => parseInt(made.chroma.color.slice(i, i + 2), 16)), 14), `guessed ${JSON.stringify(made.chroma)}`)
  for (const [x, y] of [[10, 60], [40, 70], [150, 30], [80, 12]]) want(like(spot(key, x, y), spot(under, x, y), 6), `the green is still at ${x},${y}: ${spot(key, x, y)} and not ${spot(under, x, y)}`); for (const [x, y] of [[80, 30], [60, 40]]) want(like(spot(key, x, y), spot(raw, x, y), 12), `the person changed at ${x},${y}: ${spot(key, x, y)} from ${spot(raw, x, y)}`)
  const grey = spot(key, 80, 70); want(grey[1] - Math.max(grey[0], grey[2]) < spot(raw, 80, 70)[1] - Math.max(...[0, 2].map(i => spot(raw, 80, 70)[i])) + 2, 'the green light got stronger')
  await click('Pick the color from the picture'); await press(0.5, 0.35); const skin = (await run('get_clip', { id: c2 })).chroma.color; want(like([0xd8, 0xa0, 0x80], [1, 3, 5].map(i => parseInt(skin.slice(i, i + 2), 16)), 14), `picked ${skin}`); await run('undo')
  const reads = await js(`window.reads=0; ${find('Play')}.click(); await new Promise(r=>setTimeout(r,900)); ${find('Pause')}.click(); return window.reads`); want(reads === 0, `${reads} pixel reads while playing`); step('green screen: guess, pick, no pixel reads while playing', { color: made.chroma.color, picked: skin })

  // preview, still and file look the same, whatever is combined
  const diff = (a, b) => { let s = 0, m = 0; for (let i = 0; i < a.length; i += 4) { const d = (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])) / 3; s += d; m = Math.max(m, d) } return { mean: s / (a.length / 4), max: m } }
  const sets = {
    plain: { chroma: null }, 'key and filters': { chroma: made.chroma, filters: { brightness: 1.2, saturation: 0.6, hue: 40 } }, 'key and blend': { filters: { brightness: 1, saturation: 1, hue: 0 }, blend: 'screen', opacity: 0.8 },
    'key, filters, feather': { blend: 'source-over', opacity: 1, filters: { brightness: 1.2, saturation: 0.6, hue: 40, contrast: 1, blur: 0 }, mask: { kind: 'rect', feather: 50, radius: 0.3 } },
    circle: { filters: { brightness: 1, saturation: 1, hue: 0 }, chroma: null, mask: { kind: 'circle' }, border: '#ffc53d', borderWidth: 12, glow: '#7a2bff', glowSize: 40, scale: 0.7, rotation: 12 },
    'rounded, feather': { mask: { kind: 'rect', w: 0.8, h: 0.7, x: 0.45, radius: 0.4, feather: 60 }, border: '', borderWidth: 0, glow: '', glowSize: 0 }, 'slanted, blur': { mask: { kind: 'slant', feather: 0, w: 0.9, h: 0.9, x: 0.5 }, filters: { blur: 12 } }, 'notched, key, flip': { mask: { kind: 'notch' }, chroma: {}, flipH: true, filters: { blur: 0, contrast: 1.3 } },
    'feather, key, glitch in': { mask: { kind: 'diamond', feather: 40 }, animIn: { type: 'glitch', dur: 4 } }, 'mask and wipe in': { animIn: { type: 'wipe', dur: 4 }, mask: { kind: 'hex', feather: 10 } },
  }, results = {}, looks = {}
  for (const [name, patch] of Object.entries(sets)) {
    await run('update_clip', { id: c2, patch }); await still(2); const a = looks[name] = await canvas(); await shot(`7-${name.replace(/\W+/g, '-')}`)
    const b = await js(`const r=await window.starvault.run('export',{format:'png',time:2,width:960}); return [...px(await createImageBitmap(r.blob),160,90)]`), f = await js(`const {v}=await file({from:2,to:2.2,height:360}); await seekTo(v,.01); return [...px(v,160,90)]`), d1 = diff(a, b), d2 = diff(a, f)
    results[name] = [+d1.mean.toFixed(2), +d2.mean.toFixed(2)]; want(d1.mean < 1.8 && d2.mean < 2.4, `${name}: preview against still ${JSON.stringify(d1)}, against file ${JSON.stringify(d2)}`); want(diff(a, under).mean > 1, `${name}: the camera is not there`)
  }
  step('preview, still and file match', results)
  const wipe = await clips(); await run('split_clip', { id: c2, at: 5 }); const right = (await clips()).find(c => c.start === 5 && c.asset === ref('cam')); await run('update_clip', { id: right.id, patch: { transition: { type: 'fade', dur: 1 }, mask: { kind: 'circle' }, chroma: null } }); await still(5.5)
  { const a = await canvas(), f = await js(`const {v}=await file({from:5.5,to:5.7,height:360}); await seekTo(v,.01); return [...px(v,160,90)]`), d = diff(a, f); await shot('8-transition'); want(d.mean < 4, `transition: ${JSON.stringify(d)}`) } await run('undo'); await run('undo'); want((await clips()).length === wipe.length, 'undo'); step('two masks in one transition')

  // corners, the copy for a vertical video, and the lost graphics card
  await run('update_clip', { id: c2, patch: { mask: null, chroma: {}, animIn: 'none', flipH: false, rotation: 0 } }); await run('select', { ids: [c2] }); await sleep(200); await open('Green screen, mask, camera')
  for (const [n, label] of ['Put in the top left corner', 'Put in the bottom right corner'].entries()) { await click(label); await still(2); const c = await run('get_clip', { id: c2 }); want(n ? c.x > 960 && c.y > 540 : c.x < 960 && c.y < 540, `${label}: ${c.x},${c.y}`); await shot(`9-corner-${n}`) }
  await run('edit', { ops: [{ op: 'camera_corner', id: c2, corner: 'bottom-left', shape: 'circle' }, { op: 'update_clip', id: c2, patch: { border: '#7a2bff', borderWidth: 8, chroma: null } }] }); await still(2); await shot('9-camera-circle')
  const tall = (await run('make_formats', { formats: ['vertical'] })).projects[0], home = (await project()).id; await run('open_project', { id: tall.id }); await still(2); await sleep(600); await shot('10-vertical'); const copy = await clips(); want(copy.length === 3 && copy.filter(c => c.mask).length === 1, `the vertical copy has ${copy.length} clips`); await run('open_project', { id: home }); step('corners, agent command, vertical copy')

  await run('update_clip', { id: c2, patch: { chroma: {}, mask: null } }); await still(2); await sleep(300); const before = await canvas()
  await js(`const l=gl.filter(g=>!g.isContextLost()); window.lost=l.length; l.forEach(g=>g.getExtension('WEBGL_lose_context').loseContext())`); await sleep(800); const back = diff(before, await canvas()); want(back.mean < 0.5, `after the card was lost the preview changed: ${JSON.stringify(back)}`); want(await js(`return lost`) > 0, 'no context was lost')
  await js(`window.noGl=true; gl.filter(g=>!g.isContextLost()).forEach(g=>g.getExtension('WEBGL_lose_context').loseContext())`); await sleep(800); await run('select', { ids: [c2] }); await sleep(300); await open('Green screen, mask, camera'); await js(`document.querySelector('.inspector [role=alert]')?.scrollIntoView()`); await shot('11-no-webgl')
  want(await js(`return !!document.querySelector('.inspector [role=alert]')`), 'nothing says that the background cannot be removed'); const no = await js(`return file({from:0,to:0.5}).then(()=>'',e=>e.message)`); want(no.includes('graphics card'), `the export said: ${no}`); want((await canvas()).some(v => v > 0), 'the preview is empty without WebGL'); step('graphics card lost and missing', no.slice(0, 40))
  await sleep(1300)

  // an iPhone has no filter on its canvas
  const hash = await js(`return location.hash`); await cdp('Page.navigate', { url: 'about:blank' }); await cdp('Page.navigate', { url: `${site}?nofilter${hash}` }); await sleep(900); await until(`document.querySelector('.tl-ruler') && window.starvault`); want(!(await js(`return 'filter' in CanvasRenderingContext2D.prototype`)), 'the filter is still there')
  const cams = (await clips()).filter(c => c.asset === ref('cam')); await run('update_clip', { id: cams[0].id, patch: { ...(await fullSize()), ...sets['key, filters, feather'], chroma: made.chroma } }); await still(2); await sleep(500)
  { const d = diff(await canvas(), looks['key, filters, feather']); await shot('12-no-filter'); want(d.mean < 1.5, `without the filter property: ${JSON.stringify(d)}`); step('the same without the filter property', d.mean.toFixed(2)) }

  /* ---------- a phone ---------- */
  for (const [w, h] of [[390, 780], [320, 568], [844, 390]]) {
    await sleep(1300); await size(w, h, true); await cdp('Page.reload'); await sleep(900); await until(`document.querySelector('.screen canvas') && window.starvault`); const g = (await clips()).find(c => c.asset === ref('game')); await run('select', { ids: [g.id] }); await still(2); await click('Adjust'); await open('On the play'); await sleep(300); await shot(`phone-${w}-plays`)
    const bad = await js(`const o=[],p=document.querySelector('.inspector').getBoundingClientRect();for(const s of document.querySelectorAll('.inspector details[open]'))for(const e of s.querySelectorAll('button,input,select,label')){if(!e.checkVisibility())continue;const r=e.getBoundingClientRect();if(r.right>p.right+1||r.left<p.left-1)o.push((e.ariaLabel||e.textContent||e.type)+' is cut')}return o`); want(!bad.length, `${w}x${h}: ${bad}`)
    const n = (await clips()).length; await click('Freeze this frame'); want((await clips()).length === n + 2, 'the still was not made on the phone'); await run('undo')
    await run('select', { ids: [g.id] }); await sleep(200); await open('On the play'); await click('Zoom on the play'); await sleep(200); await shot(`phone-${w}-tap`); await press(0.3, 0.6, true); want((await clips()).find(c => c.id === g.id).keys?.scale, 'the tap did not zoom'); await run('undo')
    await open('Green screen, mask, camera'); await sleep(300); await shot(`phone-${w}-mask`)
    const small = await js(`const o=[];for(const e of document.querySelectorAll('.corners button')){const r=e.getBoundingClientRect();if(Math.min(r.width,r.height)<33)o.push(r.width+'x'+r.height)}return o`); want(!small.length, `${w}: small corner buttons ${small}`)
  }
  step('phone sizes')
  const rest = problems.filter(t => !/No green screen|CONTEXT_LOST/.test(t)); if (rest.length) throw new Error(`Page errors:\n${rest.join('\n')}`)
  console.log('PASS')
  async function fullSize() { return { x: 960, y: 540, w: 1920, h: 1080, fit: 'cover', border: '', borderWidth: 0 } }
} catch (e) { console.error('FAIL', e.message, problems); await shot('fail').catch(() => {}); process.exitCode = 1 } finally { await close(); rmSync(media, { recursive: true, force: true }) }
process.exit()
