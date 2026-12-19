// What a person does with mouse and keyboard, in a real Chrome. Usage: node tests/ui.mjs <site url> <folder for the results>
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { launch, sleep, step } from './chrome.mjs'

const site = process.argv[2] ?? 'http://localhost:5173/', out = resolve(process.argv[3] ?? join(tmpdir(), 'starvault-ui')), down = join(out, 'downloads')
rmSync(down, { recursive: true, force: true }); mkdirSync(down, { recursive: true })
const { tmp, cdp, js, until, shot, problems, close } = await launch(out, 9378)
const button = text => `[...document.querySelectorAll('button')].find(b=>b.offsetParent&&b.textContent.trim().startsWith(${JSON.stringify(text)}))`
const click = async text => { await until(button(text)); await js(`${button(text)}.click()`); await sleep(250) }
const press = async (key, code, vk, modifiers = 0) => { const e = { key, code, windowsVirtualKeyCode: vk, modifiers }; await cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...e, ...(key.length === 1 && !modifiers ? { text: key } : {}) }); await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...e }); await sleep(250) }
const project = () => js(`return window.starvault.run('get_project')`), clips = async () => (await project()).tracks.flatMap(t => t.clips)
const give = async (selector, files) => { const { root } = await cdp('DOM.getDocument'), { nodeId } = await cdp('DOM.querySelector', { nodeId: root.nodeId, selector }); await cdp('DOM.setFileInputFiles', { nodeId, files }) }
const saved = async end => { for (let i = 0; i < 100; i++) { const f = readdirSync(down).find(x => x.endsWith(end)); if (f && statSync(join(down, f)).size) return join(down, f); await sleep(200) } throw new Error(`No ${end} was downloaded`) }
const want = (ok, text) => { if (!ok) throw new Error(text) }
try {
  await cdp('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: down })
  await cdp('Page.navigate', { url: site }); await until(`document.querySelector('.slot')`); await sleep(800); await shot('1-home')
  await js(`document.querySelectorAll('.slot')[0].click()`); await until(`document.querySelector('.library')`); step('new project')

  // import a video and a subtitle file with the file picker
  const vid = join(tmp, 'my match.mp4'), srt = join(tmp, 'subs.srt')
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=4', '-f', 'lavfi', '-i', 'sine=440:d=4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', vid])
  writeFileSync(srt, '1\n00:00:00,500 --> 00:00:02,000\nFirst line\n\n2\n00:00:02,000 --> 00:00:03,500\nSecond line\n')
  await click('My files'); await until(`document.querySelector('.library input[type=file]')`)
  await give('.library input[type=file]', [vid]); await until(`document.querySelector('.library .asset')`); await sleep(500)
  if (!(await clips()).length) { await js(`document.querySelector('.library .asset button').click()`); await sleep(400) }
  want((await clips()).length === 1, 'the imported video is not on the timeline')
  await give('.library input[type=file]', [srt]); await sleep(800); want((await clips()).filter(c => c.type === 'text').length === 2, 'the subtitles were not added'); step('import video and subtitles')

  // keyboard
  await js(`document.activeElement.blur()`); await press('Escape', 'Escape', 27); await press('Home', 'Home', 36); await press('ArrowRight', 'ArrowRight', 39, 8)
  const video = (await clips()).find(c => c.type === 'video'); await js(`return window.starvault.run('select',{ids:[${JSON.stringify(video.id)}]})`)
  await press('s', 'KeyS', 83); let now = (await clips()).filter(c => c.type === 'video'); want(now.length === 2 && Math.abs(now[0].duration - 1) < 0.04, `split gave ${JSON.stringify(now.map(c => c.duration))}`)
  await press('z', 'KeyZ', 90, 2); want((await clips()).length === 3, 'Ctrl+Z did not undo the split'); await press('y', 'KeyY', 89, 2); want((await clips()).length === 4, 'Ctrl+Y did not redo')
  await js(`return window.starvault.run('select',{ids:[${JSON.stringify(now[1].id)}]})`)
  await press('Delete', 'Delete', 46); now = await clips(); want(now.length === 3, `Delete left ${now.length} clips`); await press('z', 'KeyZ', 90, 2); want((await clips()).length === 4, 'undo after delete'); step('shortcuts: seek, split, undo, redo, delete')

  // scenes from the library, then change the hero in the panel
  await click('Scenes'); await js(`[...document.querySelectorAll('.library .scene')].find(b=>b.textContent.includes('Hero intro')).click()`); await sleep(700); await shot('2-scene')
  const hero = await js(`const s=[...document.querySelectorAll('.inspector select')].find(s=>[...s.options].some(o=>o.value==='jones')); s.value='jones'; s.dispatchEvent(new Event('change',{bubbles:true})); await new Promise(r=>setTimeout(r,600)); return s.value`)
  want(hero === 'jones' && (await clips()).some(c => c.asset === 'kit:render-jones'), 'the hero did not change'); step('scene, change hero')
  await sleep(1200); const before = await project()

  // export with the button
  await click('Export'); await until(`document.querySelector('dialog[open]')`); await shot('3-export'); await js(`document.querySelector('dialog .btn.primary').click()`)
  await until(`document.querySelector('dialog video.result')`, 120000); await shot('4-ready'); await click('Download video')
  const mp4 = await saved('.mp4'); execFileSync('ffmpeg', ['-v', 'error', '-i', mp4, '-f', 'null', '-']); step('export', execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,width,height,duration', '-of', 'csv=p=0', mp4]).toString().trim().split(/\r?\n/))
  await press('Escape', 'Escape', 27); await until(`!document.querySelector('dialog[open]')`)

  // save the project as a file, delete everything, open the file
  await js(`document.querySelector('.topbar [aria-label="Project options"], .topbar summary, .topbar .menu button').click()`); await click('Save as file'); const pack = await saved('.starvault'); step('project file', statSync(pack).size)
  await cdp('Page.navigate', { url: 'about:blank' }); await cdp('Storage.clearDataForOrigin', { origin: new URL(site).origin, storageTypes: 'all' })
  await cdp('Page.navigate', { url: site }); await until(`document.querySelector('.slot')`); want(!(await js(`return document.querySelectorAll('.project').length`)), 'the browser data was not cleared')
  await give('.home input[type=file]', [pack]); await until(`document.querySelector('.library')`); await sleep(1200)
  const after = await project(), shape = p => JSON.stringify(p.tracks.map(t => t.clips.map(c => [c.type, c.start, c.duration, c.text?.text])))
  want(shape(after) === shape(before), 'the project changed on its way through the file')
  await js(`await window.starvault.run('seek',{time:0.5})`); await sleep(1200); await shot('5-reopened')
  const lit = await js(`const c=document.querySelector('.screen canvas')??document.querySelector('canvas.screen')??document.querySelector('.stage canvas'); const t=new OffscreenCanvas(32,18).getContext('2d'); t.drawImage(c,0,0,32,18); const d=t.getImageData(0,0,32,18).data; let s=0; for(let i=0;i<d.length;i+=4) s+=d[i]+d[i+1]+d[i+2]; return Math.round(s/(32*18*3))`)
  want(lit > 60, `the imported video is dark after reopening (${lit})`); step('reopened with its media', lit)
  if (problems.length) throw new Error(`Page errors:\n${problems.join('\n')}`)
  console.log('PASS')
} catch (e) { console.error('FAIL', e.message, problems); await shot('fail').catch(() => {}); process.exitCode = 1 } finally { await close() }
process.exit()
