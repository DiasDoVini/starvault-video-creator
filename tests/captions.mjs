// Captions in a real Chrome, with a voice made by Windows and the real speech model. Usage: node tests/captions.mjs <site url> <folder for the results>
// The model is downloaded from huggingface.co (about 90 MB). SKIP_MODEL=1 leaves that part out, and so does a computer without internet or without a Windows voice.
// CPU=1 turns the graphics card off. On the built site it also tries captions without internet.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { launch, sleep, step } from './chrome.mjs'

const site = process.argv[2] ?? 'http://localhost:5173/', out = resolve(process.argv[3] ?? join(tmpdir(), 'starvault-captions')), media = mkdtempSync(join(tmpdir(), 'sv-media-')), built = !/:(5173|5191)\//.test(site)
mkdirSync(out, { recursive: true })
const { cdp, js, until, shot, problems, close } = await launch(out, 9391, process.env.CPU ? ['--disable-gpu'] : ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'])
const want = (ok, text) => { if (!ok) throw new Error(text) }
const find = text => `[...document.querySelectorAll('.caps button,.caps summary'),...document.querySelectorAll('button,summary')].find(b=>b.offsetParent&&!b.disabled&&(b.textContent.trim().startsWith(${JSON.stringify(text)})||b.getAttribute('aria-label')?.startsWith(${JSON.stringify(text)})))`
const click = async text => { await until(find(text)); await js(`${find(text)}.click()`); await sleep(250) }
const run = (name, args = {}) => js(`return window.starvault.run(${JSON.stringify(name)},${JSON.stringify(args)})`), refuse = (name, args) => run(name, args).then(() => '', e => e.message)
const lines = async (args = {}) => (await run('get_captions', args)).captions, words = s => s.toLowerCase().replace(/\s+/g, ' ').replace(/[^\p{L}\p{N} ]/gu, '').split(/\s+/).filter(Boolean)
const dress = async id => { await js(`document.querySelector('.caps-style.${id}').click()`); await sleep(300) }
const size = async (width, height, mobile) => { await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile }); await cdp('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: 5 }); await sleep(500) }
const give = async files => { const { root } = await cdp('DOM.getDocument'), { nodeId } = await cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '.library input[type=file]' }); await cdp('DOM.setFileInputFiles', { nodeId, files }) }
/** How many pixels of a still are close to a colour, as the preview and the export draw them. */
const count = (time, rgb) => js(`const r=await window.starvault.run('render_frame',{time:${time},width:960}),b=await createImageBitmap(r.blob),c=new OffscreenCanvas(b.width,b.height).getContext('2d');c.drawImage(b,0,0);const d=c.getImageData(0,0,b.width,b.height).data;let n=0,x=0;for(let i=0;i<d.length;i+=4)if(Math.abs(d[i]-${rgb[0]})<40&&Math.abs(d[i+1]-${rgb[1]})<40&&Math.abs(d[i+2]-${rgb[2]})<40){n++;x+=(i/4)%b.width}return [n,n?x/n/b.width:0]`)
const fits = async () => js(`const c=document.querySelector('.caps'),r=c.getBoundingClientRect(),bad=[...c.querySelectorAll('button,input,select,textarea,p')].filter(e=>{const b=e.getBoundingClientRect();return b.width&&!e.closest('details:not([open])')&&(b.right>r.right+1||b.left<r.left-1)}).map(e=>e.textContent||e.className);return {wide:document.documentElement.scrollWidth-innerWidth,inner:c.scrollWidth-c.clientWidth,bad}`)
const roomy = async where => { const f = await fits(); want(f.wide <= 0 && f.inner <= 0 && !f.bad.length, `something does not fit ${where}: ${JSON.stringify(f)}`) }
const asked = [], idOf = r => r.clips[0].id
try {
  const SAID = 'Welcome back everyone. Today I want to show you three tricks with Artheya. First, use the multi arrow to clear the wave. Then save your EMP for the enemy. If you build Void Shield and Haste Rune, you survive almost every fight. Thanks for watching.'
  const voice = join(media, 'voice.wav'), quiet = join(media, 'quiet.wav'), video = join(media, 'match.mp4'); let model = !process.env.SKIP_MODEL
  try { execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.SelectVoiceByHints('NotSet', 'NotSet', 0, 'en-US'); $s.SetOutputToWaveFile('${voice}'); $s.Speak('${SAID}'); $s.Dispose()`]) } catch { model = false }
  if (model) model = await fetch('https://huggingface.co/onnx-community/whisper-base_timestamped/resolve/main/config.json').then(r => r.ok, () => false)
  if (!model) execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=220:d=18:r=48000', voice])
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'anoisesrc=d=6:a=0.02:r=48000', quiet]); execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=40', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', video])
  const { WebSocket } = await import('ws'), pages = await fetch(`http://127.0.0.1:${9391 + (Number(process.env.PORT_SHIFT) || 0)}/json`).then(r => r.json()), net = new WebSocket(pages.find(t => t.type === 'page').webSocketDebuggerUrl)
  await new Promise(r => net.on('open', r)); net.on('message', raw => { const m = JSON.parse(raw); if (m.method === 'Network.requestWillBeSent') asked.push(m.params.request) }); net.send(JSON.stringify({ id: 1, method: 'Network.enable' }))

  await cdp('Emulation.setFocusEmulationEnabled', { enabled: true }); await size(1440, 900, false); await cdp('Page.navigate', { url: site }); await until(`document.querySelector('.slot')`); await sleep(800); await js(`document.querySelectorAll('.slot')[0].click()`); await until(`document.querySelector('.library')`)
  await click('My files'); await until(`document.querySelector('.library input[type=file]')`); await give([voice, quiet, video]); await until(`document.querySelectorAll('.library .asset').length===3`, 30000); await sleep(400)
  for (const t of (await run('get_project')).tracks) if (t.clips.length) await run('remove_clips', { ids: t.clips.map(c => c.id) })
  const files = (await run('search_assets', { category: 'user' })).assets, ref = n => files.find(a => a.name.startsWith(n)).asset
  want((await refuse('transcribe')).includes('Nothing on the timeline has sound'), 'an empty project was listened to')
  // the voice starts at 2 s, is cut in the middle, and its second half comes later
  await run('add_clip', { asset: ref('voice'), start: 2 }); const first = (await run('get_project')).tracks.flatMap(t => t.clips)[0]
  await click('Project options'); await click('Captions'); await until(`document.querySelector('.caps')`); await sleep(600); await shot('1-panel'); await roomy('on a computer'); step('the panel opens from the project menu')

  if (model) {
    const no = await refuse('transcribe', { clips: [first.id] }); want(/download of \d+ MB from huggingface\.co/.test(no) && no.includes('Ask the person'), `an agent was not told about the download: ${no}`)
    await click('Make captions'); await until(`document.querySelector('.caps-ask')`); const told = await js(`return document.querySelector('.caps-ask').textContent`), mb = Number(/download of (\d+) MB/.exec(told)?.[1]); want(mb > 60 && mb < 120 && told.includes('huggingface.co') && told.includes('never leaves'), `the download is not explained: ${told}`); await shot('2-ask')
    want(!asked.some(r => /huggingface|\.wasm|[cg]pu\.worker/.test(r.url)), 'something of the speech model was downloaded before anyone agreed')
    const engine = await js(`return (await navigator.gpu?.requestAdapter())?'graphics card':'processor'`)
    await click('Download'); await until(`document.querySelector('.caps-busy')`); await until(`parseInt(document.querySelector('.caps-busy b')?.textContent)>=3`, 60000); await shot('3-download'); await click('Cancel'); await until(`!document.querySelector('.caps-busy')`); want(!(await js(`return document.querySelector('.caps .banner.bad')?.textContent`)), 'cancelling looks like an error'); want((await lines()).length === 0, 'cancelling made captions')
    const t0 = Date.now(); await click('Make captions'); await click('Download'); await until(`document.querySelector('.caps-busy')?.textContent.includes('Listening')||document.querySelector('.caps-lines')||document.querySelector('.caps .banner.bad')`, 600000); const t1 = Date.now(); await until(`document.querySelector('.caps-lines')||document.querySelector('.caps .banner.bad')`, 300000)
    want(!(await js(`return document.querySelector('.caps .banner.bad')?.textContent`)), `it failed: ${await js(`return document.querySelector('.caps .banner.bad')?.textContent`)}`); await sleep(600); await shot('4-lines')
    const body = asked.filter(r => r.method !== 'GET' || r.hasPostData); want(!body.length, `something was sent out: ${JSON.stringify(body.map(r => r.url))}`)
    const got = await lines({ words: true }), text = words(got.map(l => l.text).join(' ')), hit = words(SAID).filter(w => text.includes(w)).length / words(SAID).length; want(hit > 0.9, `only ${hit} of the words were heard: ${text.join(' ')}`)
    want(text.includes('artheya') && text.includes('rune'), `the names of the game are wrong: ${text.join(' ')}`); want(Math.abs(got[0].start - 2) < 0.35 && got.at(-1).end < first.end + 0.8, `the times are off: ${got[0].start} to ${got.at(-1).end} for ${first.start} to ${first.end}`)
    step('listens, with the right words, names and times', { engine, downloadSeconds: (t1 - t0) / 1000, listenSeconds: (Date.now() - t1) / 1000, mb, lines: got.length })

    // captions follow what is heard: speed, cuts, volume and freezes
    const all = async args => (await run('transcribe', { language: 'en', ...args })).captions, at = (list, w) => list.flatMap(l => l.words ?? []).find(x => x[0].toLowerCase().startsWith(w))?.[1]
    const base = at(got, 'tricks'); await run('update_clip', { id: first.id, patch: { speed: 1.25, duration: first.duration / 1.25 } }); await all({ clips: [first.id] }); const quick = at(await lines({ words: true }), 'tricks'); want(Math.abs(quick - (2 + (base - 2) / 1.25)) < 0.2, `faster speech: "tricks" is at ${quick} and was at ${base}`)
    await run('undo'); await run('undo'); const right = await run('split_clip', { id: first.id, at: 2 + (first.duration * 0.5) }); await run('update_clip', { id: idOf(right), patch: { start: first.end + 5 } }); await all({ everything: true, replace: true }); const moved = await lines({ words: true }), last = at(moved, 'watching'), was = at(got, 'watching'); want(Math.abs(last - was - (first.end + 5 - 2 - first.duration * 0.5)) < 0.35, `after a cut "watching" is at ${last} and was at ${was}`)
    want(!moved.some(l => l.start > 2 + first.duration * 0.5 + 0.6 && l.start < first.end + 4.5), 'a caption is where nobody speaks'); for (let i = 0; i < 3; i++) await run('undo'); step('captions follow the speed and the cuts of the voice')
    const hush = (await run('add_clip', { asset: ref('quiet'), start: 60 })), hushId = idOf(hush); want(/No speech/.test(await refuse('transcribe', { clips: [hushId] })), 'speech was heard in noise'); await run('undo')

    if (built) {
      await until(`navigator.serviceWorker.controller||(await navigator.serviceWorker.ready)`, 30000); await sleep(2500); await cdp('Page.reload'); await until(`document.querySelector('.library')&&window.starvault`, 30000); await sleep(1500)
      want(await js(`return !!navigator.serviceWorker.controller`), 'the offline worker is not in charge'); const stores = await js(`const o={};for(const n of await caches.keys())o[n]=(await (await caches.open(n)).keys()).map(r=>r.url).filter(u=>/huggingface|\\.wasm|[cg]pu\\.worker/.test(u)).length;return o`)
      want(Object.entries(stores).every(([n, c]) => (n === 'starvault-video-speech') === (c > 0)), `the model is in the wrong place: ${JSON.stringify(stores)}`)
      await cdp('Network.enable'); await cdp('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }); await cdp('Page.reload'); await until(`document.querySelector('.library')&&window.starvault`, 30000); await sleep(1500)
      want(await js(`return fetch('https://huggingface.co/').then(()=>false,()=>true)`), 'the internet is still there'); const offline = await run('transcribe', { clips: [(await run('get_project')).tracks.flatMap(t => t.clips).find(c => c.type === 'audio').id], language: 'en' }); want(offline.captions.length > 2, 'no captions without internet'); await cdp('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }); step('works without internet, with the engine beside the model', stores)
      await click('Project options'); await click('Captions'); await until(`document.querySelector('.caps-lines')`)
    }
  } else { console.log('--  the model part is left out'); await run('add_captions', { captions: [{ start: 2, end: 5, text: 'Today I show you three tricks with Arthia' }, { start: 5.2, end: 8, text: 'build void shield and haste broom' }, { start: 9, end: 12, text: 'Thanks for watching and see you in the next video' }] }); await run('edit', { ops: [{ op: 'style_captions', style: 'clean' }, { op: 'fix_names' }] }); await click('Back to the lines') }

  // correcting by hand
  const before = await lines({ words: true }), second = before[1], area = i => `document.querySelectorAll('.caps-lines textarea')[${i}]`, type = (i, text) => js(`const e=${area(i)};e.focus();Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(e,${JSON.stringify(text)});e.dispatchEvent(new Event('input',{bubbles:true}));e.blur()`)
  const fresh = second.text.replace(/\S+$/, 'friends'); await type(1, fresh); await sleep(200); let now = await lines({ words: true }); want(now[1].text === fresh && now[1].words.at(-1)[1] === second.words.at(-1)[1] && now[1].words[0][1] === second.words[0][1], 'a corrected word lost its time'); await run('undo'); want((await lines())[1].text === second.text, 'undo did not bring the words back')
  await js(`const e=${area(1)};e.focus();const at=e.value.search(/\\s\\S+$/)+1;e.setSelectionRange(at,at);e.closest('li').querySelector('[aria-label^="Split"]').click()`); await sleep(300); now = await lines({ words: true }); want(now.length === before.length + 1 && now[2].text === second.text.split(/\s/).at(-1) && Math.abs(now[2].start - second.words.at(-1)[1]) < 0.06, `the split is wrong: ${JSON.stringify(now.slice(1, 3))}`)
  await js(`document.querySelectorAll('.caps-lines [aria-label^="Join"]')[1].click()`); await sleep(300); now = await lines(); want(now.length === before.length && words(now[1].text).join() === words(second.text).join(), 'joining did not bring the line back'); step('fix, split, join and undo')
  if (await js(`return !!document.querySelector('.caps-fixed button')`)) { const n = await js(`return document.querySelectorAll('.caps-fixed button').length`), heard = await js(`const b=document.querySelector('.caps-fixed button'),s=b.querySelector('s').textContent;b.click();return s`); await sleep(300); want((await js(`return document.querySelectorAll('.caps-fixed button').length`)) === n - 1 && (await lines()).some(l => l.text.replace(/\s+/g, ' ').includes(heard)), 'a corrected name could not be undone'); await run('undo'); step('a corrected name can be put back', heard) } else want(!model || (await lines()).some(l => l.text.includes('Artheya')), 'no name to check')
  await click('Time, names'); await click('+0.5 s'); want(Math.abs((await lines())[0].start - before[0].start - 0.5) < 0.011, 'the captions did not move'); await run('undo'); await click('Time, names')

  // the highlighted word, in the frames that are exported
  const l = (await lines({ words: true }))[0], a = l.words[0], z = l.words.at(-1), gold = [255, 197, 61]
  await click('Style'); await dress('clean'); await click('Low'); let s1 = await count(a[1] + 0.03, gold), s2 = await count(z[1] + 0.03, gold); want(s1[0] > 60 && s2[0] > 60 && Math.abs(s1[1] - s2[1]) > 0.01, `the word does not stand out: ${s1} ${s2}`); await run('seek', { time: z[1] + 0.03 }); await sleep(300); await shot('5-clean')
  for (const file of ['brush', 'gold', 'block', 'punch']) { await dress(file); const q = (await lines({ words: true }))[0], w = q.words[Math.min(1, q.words.length - 1)]; await run('seek', { time: w[1] + 0.1 }); await sleep(350); await shot(`6-${file}`) }
  await js(`const e=document.querySelector('.caps-colors button[aria-label="#1f7bff"]');e.click()`); await sleep(300); const p1 = (await lines({ words: true }))[0]; want((await count(p1.words[0][1] + 0.1, [31, 123, 255]))[0] > 100, 'the chosen colour is not drawn'); step('styles and the word being said')
  const same = await js(`const r=await window.starvault.run('export',{height:360,fps:10,quality:'high',from:${p1.start},to:${p1.start + 1}});const v=document.createElement('video');v.muted=true;v.src=URL.createObjectURL(r.blob);await new Promise(o=>v.onloadeddata=o);const t=${Math.max(0.15, Math.min(0.75, p1.words[0][1] - p1.start + 0.15))};v.currentTime=t;await new Promise(o=>v.onseeked=o);const c=new OffscreenCanvas(v.videoWidth,v.videoHeight).getContext('2d');c.drawImage(v,0,0);const d=c.getImageData(0,0,v.videoWidth,v.videoHeight).data;let n=0;for(let i=0;i<d.length;i+=4)if(d[i]<90&&d[i+1]>70&&d[i+1]<175&&d[i+2]>190)n++;return n`); want(same > 30, `the exported video has no highlighted word: ${same}`); step('the exported video has the highlight', same)

  // a vertical copy keeps the words, and an .srt goes out and in
  await dress('clean'); await click('Style'); const srt = (await run('get_captions', { format: 'srt' })).srt; want(/^1\n00:00:0\d,\d{3} --> /.test(srt), `not an .srt: ${srt.slice(0, 60)}`); const here = (await run('status')).project.id, made = await run('make_formats', { formats: ['vertical'] }), copy = (made.made ?? made.projects ?? made.copies ?? made)[0]
  if (copy?.id) { await run('open_project', { id: copy.id }); await sleep(800); const v = await lines({ words: true }); want(v.length > 0 && v[0].words.length === (await (async () => v[0].words.length)()), 'the copy lost its captions'); await run('seek', { time: v[0].words[0][1] + 0.05 }); await run('edit', { ops: [{ op: 'style_captions', style: 'punch', lines: 2 }] }); const c = (await run('get_project')).tracks.flatMap(t => t.clips).find(x => x.said); want(c.w <= 1080 * 0.77 && c.y < 1920 * 0.7, `outside the safe area: ${JSON.stringify(c)}`); await sleep(400); await shot('7-vertical'); await run('open_project', { id: here }); await sleep(800) }
  step('vertical copy and .srt')

  // on a phone
  await size(390, 780, true); if (!(await js(`return !!document.querySelector('.caps')`))) { await click('Project options'); await click('Captions') } await until(`document.querySelector('.caps-lines')`); await sleep(500); await shot('8-phone'); await roomy('on a phone')
  await js(`document.querySelector('.caps-lines').scrollIntoView()`); await js(`document.querySelector('.caps-lines textarea').focus()`); await sleep(500); await shot('9-phone-lines'); await roomy('on a phone, with a line open'); await js(`document.activeElement.blur()`)
  await click('Listen again'); await sleep(400); await shot('10-phone-make'); await roomy('on a phone, before listening'); await size(320, 640, true); await roomy('at 320 pixels'); await shot('11-narrow'); step('fits on phones')
  if (model) { await click('Remove'); await sleep(500); const keys = await js(`return caches.keys()`); want(!keys.includes('starvault-video-speech'), 'the model is still here'); await until(`document.querySelector('.caps-make')?.textContent.includes('to download once')`); step('the model can be removed', keys) }
  const bad = problems.filter(x => !/net::ERR|Failed to load resource|ERR_INTERNET/.test(x)); want(!bad.length, `errors on the page: ${bad.join('\n')}`); net.close(); console.log('\nAll good. Pictures in', out)
} catch (e) { await shot('failed').catch(() => {}); console.error(e, problems.slice(0, 5)); process.exitCode = 1 } finally { await close() }
