// Listens to every sound of the kit once, in a real Chrome, and keeps waveforms and beats in public/kit/heard.
// Run it with the dev server open, after adding media or changing LISTEN_VERSION: node scripts/hear-kit.mjs http://localhost:5173/
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch } from '../tests/chrome.mjs'

const site = process.argv[2] ?? 'http://localhost:5173/', out = 'public/kit/heard', list = JSON.parse(readFileSync('public/kit/manifest.json', 'utf8')).assets.filter(a => a.audio)
mkdirSync(out, { recursive: true })
const { cdp, js, until, close } = await launch(mkdtempSync(join(tmpdir(), 'sv-hear-')), 9390)
await cdp('Page.navigate', { url: site }); await until(`window.starvault && document.querySelector('.slot')`)
let size = 0
for (const a of list) {
  const text = await js(`const b = await import('/src/engine/beats.ts'), { Listener } = b, w = new Worker('/src/engine/listen.worker.ts?worker_file&type=module', { type: 'module' })
    const file = await fetch('${site}kit/${a.src}').then(r => r.blob()), h = await new Promise((ok, no) => { w.onmessage = e => { if (e.data.p !== undefined) return; e.data.error ? no(new Error(e.data.error)) : ok(e.data.ok) }; w.onerror = e => no(new Error(e.message)); w.postMessage({ id: 1, file }) }); w.terminate()
    const pack = u => { let s = ''; for (const x of u) s += String.fromCharCode(x); return btoa(s) }
    return JSON.stringify({ ...h, wave: pack(h.wave), hits: pack(h.hits), low: pack(h.low) })`)
  writeFileSync(join(out, `${a.id}.json`), text); size += text.length; console.log(a.id, Math.round(text.length / 1024), 'KB')
}
console.log(list.length, 'sounds,', Math.round(size / 1024), 'KB'); await close(); process.exit()
