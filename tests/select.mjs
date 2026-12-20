// Picking several things at once, lining them up, and zooming the preview: first with a mouse, then with fingers, in a real Chrome.
// Usage: node tests/select.mjs <site url> <folder for the results>
import { mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { launch, sleep, step } from './chrome.mjs'

const site = process.argv[2] ?? 'http://localhost:5173/', out = resolve(process.argv[3] ?? join(tmpdir(), 'starvault-select')); mkdirSync(out, { recursive: true })
const { cdp, js, until, shot, problems, close } = await launch(out, 9382)
const want = (ok, text) => { if (!ok) throw new Error(text) }, near = (a, b, d = 3) => Math.abs(a - b) <= d
const run = (cmd, params = {}) => js(`return window.starvault.run(${JSON.stringify(cmd)}, ${JSON.stringify(params)})`)
const picked = async () => (await run('status')).selection, clips = async () => (await run('get_project')).tracks.flatMap(t => t.clips), clip = async id => (await clips()).find(c => c.id === id)
const rect = q => js(`const e=${q.startsWith('document') || q.startsWith('[') ? q : `document.querySelector(${JSON.stringify(q)})`}; if(!e) return null; const r=e.getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height,cx:r.x+r.width/2,cy:r.y+r.height/2}`)
const label = text => `[...document.querySelectorAll('button')].find(b=>b.checkVisibility()&&(b.getAttribute('aria-label')===${JSON.stringify(text)}||b.textContent.trim()===${JSON.stringify(text)}))`
/** Where a point of the project is on the screen. */
const at = async (x, y, W = 1920) => { const r = await rect('.screen'), k = r.w / W; return [r.x + x * k, r.y + y * k] }
const mouse = (type, [x, y], o = {}) => cdp('Input.dispatchMouseEvent', { type, x, y, button: o.button ?? 'left', buttons: type === 'mouseReleased' ? 0 : o.button === 'middle' ? 4 : 1, clickCount: 1, modifiers: o.mod ?? 0 })
const hover = ([x, y]) => cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 })
const drag = async (a, b, o = {}) => { await hover(a); await mouse('mousePressed', a, o); for (let i = 1; i <= 8; i++) { await mouse('mouseMoved', a.map((v, k) => v + ((b[k] - v) * i) / 8), o); await sleep(16) } if (o.during) await o.during(); await mouse('mouseReleased', b, o); await sleep(200) }
const click = async (p, o) => { await hover(p); await mouse('mousePressed', p, o); await mouse('mouseReleased', p, o); await sleep(200) }
const wheel = async ([x, y], deltaY, modifiers = 0) => { await cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY, modifiers }); await sleep(150) }
const key = (type, k, code, vk, modifiers = 0) => cdp('Input.dispatchKeyEvent', { type, key: k, code, windowsVirtualKeyCode: vk, modifiers }), press = async (...k) => { await key('keyDown', ...k); await key('keyUp', ...k); await sleep(200) }
const touch = (type, ...points) => cdp('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) })
const tap = async ([x, y]) => { await touch('touchStart', [x, y]); await sleep(40); await touch('touchEnd'); await sleep(250) }, tapOn = async q => { const r = await rect(q); want(r, `${q} is not there`); await tap([r.cx, r.cy]) }
const swipe = async (a, b) => { await touch('touchStart', a); for (let i = 1; i <= 10; i++) { await touch('touchMove', a.map((v, k) => v + ((b[k] - v) * i) / 10)); await sleep(16) } await touch('touchEnd'); await sleep(350) }
const pinch = async (a, b, a2, b2) => { await touch('touchStart', a); await touch('touchStart', a, b); for (let i = 1; i <= 12; i++) { const go = (p, q) => p.map((v, k) => v + ((q[k] - v) * i) / 12); await touch('touchMove', go(a, a2), go(b, b2)); await sleep(16) } await touch('touchEnd'); await sleep(350) }
const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort())
/** The picture on the stage against the one that is exported, sampled over what can be seen. */
const matches = async () => js(`await new Promise(r=>setTimeout(r,300)); const c=document.querySelector('.stage canvas'), s=document.querySelector('.screen').getBoundingClientRect(), r=c.getBoundingClientRect(), im=await createImageBitmap((await window.starvault.run('export',{format:'png',time:1})).blob);
  const take=(i,x,y,w,h)=>{const t=new OffscreenCanvas(60,40).getContext('2d'); t.drawImage(i,x,y,w,h,0,0,60,40); return t.getImageData(0,0,60,40).data}, k=im.width/s.width, a=take(c,0,0,c.width,c.height), b=take(im,(r.x-s.x)*k,(r.y-s.y)*k,r.width*k,r.height*k); let d=0; for(let i=0;i<a.length;i+=4) d+=Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2]); return {off:d/(a.length*0.75), buffer:[c.width,c.height], shown:[r.width,r.height]}`)
const make = async (name, o = {}) => {
  await run('create_project', { name, kind: 'video', width: 1920, height: 1080, ...o }); await until(`document.querySelector('.stage canvas') && document.title.startsWith(${JSON.stringify(name)})`)
  const add = async (x, y, w, h, fill) => (await run('add_clip', { type: 'shape', x, y, w, h, shape: { kind: 'rect', fill } })).clips[0].id
  const ids = [await add(400, 300, 300, 160, '#ff4455'), await add(900, 420, 200, 300, '#44ff88'), await add(1500, 700, 260, 120, '#4488ff')]
  await run('select', { ids: [] }); await run('seek', { time: 1 }); await sleep(600); return ids
}
try {
  await cdp('Page.navigate', { url: site }); await until(`document.querySelector('.slot') && window.starvault`); await sleep(500); await js(`localStorage.setItem('starvault-timeline','360')`)
  let [a, b, c] = await make('Several')

  // a rectangle on the canvas
  await drag(await at(150, 120), await at(1050, 640), { during: () => shot('1-lasso') }); want(same(await picked(), [a, b]), `the rectangle picked ${await picked()}`)
  await drag(await at(1300, 900), await at(1450, 760), { mod: 8 }); want(same(await picked(), [a, b, c]), 'Shift and a rectangle did not add')
  await click(await at(100, 1000)); want(!(await picked()).length, 'a click on nothing did not clear the selection'); want(!(await js(`return !!document.querySelector('.lasso')`)), 'the rectangle stayed'); step('canvas: rectangle')

  // align, distribute, group
  await run('select', { ids: [a, b, c] }); await sleep(200); await shot('2-align'); const press1 = async text => { want(await js(`const e=${label(text)}; if(!e||e.disabled) return false; e.click(); return true`), `no button ${text}`); await sleep(200) }
  await press1('Align top'); let now = await clips(); const top = q => q.y - q.h / 2; want(now.every(q => near(top(q), 220 - 0, 1)) || now.every(q => near(top(q), top(now[0]), 1)), 'the tops are not in line')
  await press1('Same space between, across'); now = (await clips()).sort((p, q) => p.x - q.x); const gap = i => now[i + 1].x - now[i + 1].w / 2 - now[i].x - now[i].w / 2; want(near(gap(0), gap(1), 1), `gaps ${gap(0)} and ${gap(1)}`)
  await press1('To the canvas'); await press1('Align middles'); want((await clips()).every(q => near(q.y, 540, 1)), 'not in the middle of the canvas'); await press1('To each other')
  for (let i = 0; i < 3; i++) await run('undo'); want(near((await clip(a)).y, 300, 1) && near((await clip(b)).x, 900, 1), 'each button must be one undo step'); step('align and distribute')
  await run('select', { ids: [a, b] }); await sleep(200); await press1('Group'); await run('select', { ids: [] }); await sleep(100); await click(await at(400, 300)); want(same(await picked(), [a, b]), 'a click did not pick the group')
  await press1('Ungroup'); await run('select', { ids: [] }); await sleep(100); await click(await at(400, 300)); want(same(await picked(), [a]), 'the group is still there'); step('group and ungroup')

  // the mode that adds up
  await run('select', { ids: [] }); await press1('Select several'); await click(await at(400, 300)); await click(await at(900, 420)); want(same(await picked(), [a, b]), 'clicks did not add up'); await click(await at(400, 300)); want(same(await picked(), [b]), 'a second click did not remove')
  await click(await at(100, 1000)); want((await picked()).length === 1, 'a miss cleared the selection'); await click(await at(1500, 700)); const bx = (await clip(b)).x, cx = (await clip(c)).x; await drag(await at(900, 420), await at(1000, 500), { mod: 1 }); want(near((await clip(b)).x, bx + 100, 6) && near((await clip(c)).x, cx + 100, 6) && (await picked()).length === 2, 'a drag did not move all of them'); await shot('3-several'); await run('undo')
  await press('Escape', 'Escape', 27); want(!(await js(`return !!document.querySelector('.several-bar')`)) && (await picked()).length === 2, 'Escape must leave the mode and keep the selection'); step('select several')

  // the timeline: an empty lane still scrubs, a rectangle starts below the lanes or with Shift
  await js(`window.lanes=()=>[...document.querySelectorAll('.lane.visual .lane-clips')]`); const lane = await rect('.lane-clips'), one = await rect('.clip'); await run('select', { ids: [a] })
  await drag([one.x + one.w + 60, lane.cy], [one.x + one.w + 160, lane.cy]); want(!(await picked()).length && (await run('status')).playhead > 4.5, 'an empty lane must scrub'); await run('seek', { time: 1 })
  const ends = await js(`const l=[...document.querySelectorAll('.lane')].at(-1).getBoundingClientRect(), s=document.querySelector('.tl-scroll').getBoundingClientRect(); return [l.bottom, s.bottom]`)
  if (ends[1] - ends[0] > 14) { await drag([one.x + one.w + 60, ends[0] + 8], [one.x + one.w - 40, lane.y + 5], { during: () => shot('4-timeline') }); want((await picked()).length === 3, `the rectangle from below picked ${(await picked()).length}`); await click([one.x + one.w + 90, ends[0] + 8]); want(!(await picked()).length, 'a click below the lanes did not clear') }
  await drag([one.x + one.w + 60, lane.cy], [one.x + one.w - 40, lane.cy], { mod: 8 }); want((await picked()).length === 1 && near((await run('status')).playhead, 1, 0.1), 'Shift on a lane must draw a rectangle'); step('timeline: scrub and rectangle', ends[1] - ends[0] > 14)

  // zoom: wheel, buttons, pan, and what is painted
  await run('select', { ids: [] }); const fit = await rect('.screen'), spot = await at(900, 420); let m = await matches(); want(m.off < 4, `the fitted preview differs from the export (${m.off})`)
  for (let i = 0; i < 6; i++) await wheel(spot, -120, 2); const big = await rect('.screen'), still = await at(900, 420); want(big.w > fit.w * 3 && near(still[0], spot[0], 2) && near(still[1], spot[1], 2), `the wheel zoomed to ${big.w / fit.w} around ${still}, not ${spot}`)
  m = await matches(); want(m.off < 6, `the zoomed preview differs from the export (${m.off})`); want(m.buffer[0] < 1500 && m.buffer[0] >= m.shown[0] - 2 && m.shown[0] <= (await rect('.stage-area')).w + 1, `painted ${m.buffer} for ${m.shown}`); await shot('5-zoomed')
  await click(spot); want(same(await picked(), [b]), 'a click missed while zoomed'); await drag(spot, [spot[0] + 60, spot[1]], { mod: 1 }); want(near((await clip(b)).x, 900 + (60 * 1920) / big.w, 2), `a drag moved it to ${(await clip(b)).x}`); await run('undo'); await sleep(150)
  const box = await rect('.sel-box'), box2 = await at(800, 270); want(near(box.x, box2[0], 3) && near(box.y, box2[1], 3), 'the frame is not on the item'); const w0 = (await clip(b)).scale ?? 1, corner = [box.x + box.w, box.y + box.h], inside = await rect('.stage-area')
  if (corner[1] < inside.y + inside.h) { await drag(corner, [corner[0] + box.w / 4, corner[1] + box.h / 4]); want(near(((await clip(b)).scale ?? 1) / w0, 1.5, 0.06), `the corner scaled to ${(await clip(b)).scale}`); await run('undo') }
  let r0 = await rect('.screen'); await drag(spot, [spot[0] + 40, spot[1] + 30], { button: 'middle' }); let r1 = await rect('.screen'); want(near(r1.x - r0.x, 40, 1) && near(r1.y - r0.y, 30, 1) && near((await clip(b)).x, 900, 1), 'the middle button did not move the view')
  await hover(spot); await key('keyDown', ' ', 'Space', 32); await sleep(80); await drag(spot, [spot[0] - 50, spot[1]]); await key('keyUp', ' ', 'Space', 32); await sleep(200); const r2 = await rect('.screen'); want(near(r2.x - r1.x, -50, 1) && near((await clip(b)).x, 900, 1) && !(await js(`return !!document.querySelector('[aria-label=Pause]')`)), 'the space bar did not move the view')
  await hover(spot); await press(' ', 'Space', 32); want(await js(`return !!document.querySelector('[aria-label=Pause]')`), 'space over the preview must still play'); await press(' ', 'Space', 32); await run('seek', { time: 1 })
  await press1('Fit the preview'); r1 = await rect('.screen'); want(near(r1.x, fit.x, 1) && near(r1.w, fit.w, 1), 'Fit did not go back'); await press1('Zoom the preview in'); want((await rect('.screen')).w > fit.w * 1.2, 'the button did not zoom'); await press1('Zoom the preview out'); want(near((await rect('.screen')).w, fit.w, 1), 'the buttons do not come back to fit'); step('zoom with the mouse')

  // the list of an image project
  await sleep(2500); const im = await make('Picture', { kind: 'image' }); await press1('Select several'); await js(`document.querySelectorAll('.layers .layer').forEach((b,i)=>i<2&&b.click())`); await sleep(200); want((await picked()).length === 2, 'the list did not add up'); await shot('6-layers'); await press1('Done'); step('layers of an image', im.length)

  // the same with fingers
  await sleep(2500); await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }); await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 780, deviceScaleFactor: 2, mobile: true }); await cdp('Page.navigate', { url: site }); await sleep(800); await until(`window.starvault && matchMedia('(pointer: coarse)').matches`); [a, b, c] = await make('Fingers')
  await js(`const s=document.querySelector('.panes button:nth-child(2)'); if(s.getAttribute('aria-pressed')!=='true') s.click()`); await sleep(400); await shot('7-phone')
  const btn = await rect(label('Select several')); want(btn.w >= 36 && btn.x + btn.w <= 390, 'the button is too small or cut'); await tap([btn.cx, btn.cy]); await tap(await at(400, 300)); await tap(await at(900, 420)); want(same(await picked(), [a, b]), `taps picked ${(await picked()).length}`); await shot('8-phone-several')
  await swipe(await at(1750, 950), await at(1450, 720)); want((await picked()).length === 3, 'a finger did not draw a rectangle'); const tc = await js(`const e=document.querySelectorAll('.clip')[0]; e.scrollIntoView({block:'center'}); const r=e.getBoundingClientRect(); return [r.x+r.width/2, r.y+r.height/2]`); await tap(tc); want((await picked()).length === 2, 'a tap on the timeline did not remove'); await tap(tc); want((await picked()).length === 3, 'a tap on the timeline did not add')
  await tapOn('.several-bar button'); want(!(await js(`return !!document.querySelector('.several-bar')`)) && (await picked()).length === 3, 'Done must keep the selection'); await tapOn('.panes button:nth-child(3)'); await sleep(300); await js(`${label('Align top')}.scrollIntoView({block:'center'})`); await sleep(200); await shot('9-phone-align')
  want(await js(`return [...document.querySelectorAll('.align-row button')].every(b=>{const r=b.getBoundingClientRect(); return r.right<=390&&r.width>=36})`), 'the align buttons do not fit'); await tapOn(label('Align top')); now = await clips(); want(now.every(q => near(top(q), top(now[0]), 1)), 'align with a finger'); await run('undo'); step('phone: several, rectangle, timeline, align')

  await tapOn('.panes button:nth-child(2)'); await run('select', { ids: [] }); await sleep(300); const f0 = await rect('.screen'), mid = await at(900, 420), before = JSON.stringify(await clips())
  await pinch([mid[0] - 25, mid[1]], [mid[0] + 25, mid[1]], [mid[0] - 65, mid[1] + 10], [mid[0] + 85, mid[1] + 10]); const f1 = await rect('.screen'), mid1 = await at(900, 420); want(near(f1.w / f0.w, 3, 0.15) && near(mid1[0], mid[0] + 10, 4) && near(mid1[1], mid[1] + 10, 4), `two fingers gave ${f1.w / f0.w} at ${mid1} from ${mid}`)
  want(JSON.stringify(await clips()) === before && !(await picked()).length, 'zooming the view changed the project'); m = await matches(); want(m.off < 6, `the zoomed preview differs on the phone (${m.off})`); await shot('10-phone-zoom')
  const bare = await at(700, 620), f2 = await rect('.screen'); await swipe(bare, [bare[0] - 40, bare[1]]); want(near((await rect('.screen')).x - f2.x, -40, 4), 'one finger on nothing did not move the view')
  await run('select', { ids: [b] }); await sleep(150); const s0 = (await clip(b)).scale ?? 1, p = await at(900, 420), f3 = await rect('.screen'); await pinch([p[0] - 25, p[1]], [p[0] + 25, p[1]], [p[0] - 50, p[1]], [p[0] + 50, p[1]]); want(near(((await clip(b)).scale ?? 1) / s0, 2, 0.15) && near((await rect('.screen')).w, f3.w, 1), 'with a selection two fingers must resize it'); await run('undo')
  await tapOn(label('Fit the preview')); want(near((await rect('.screen')).w, f0.w, 1), 'Fit on the phone'); step('phone: zoom and pan the view')
  for (const [w, h] of [[320, 568], [844, 390], [768, 1024]]) { await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true }); await sleep(500); await tapOn(label('Select several')); const r = await rect('.several-bar'), s = await rect('.stage-area'); want(r.x >= s.x - 1 && r.x + r.w <= s.x + s.w + 1, `the bar does not fit at ${w}x${h}`); await shot(`size-${w}x${h}`); await tapOn('.several-bar button') } step('three more sizes')
  if (problems.length) throw new Error(`Page errors:\n${problems.join('\n')}`)
  console.log('PASS')
} catch (e) { console.error('FAIL', e.message, problems); await shot('fail').catch(() => {}); process.exitCode = 1 } finally { await close() }
process.exit()
