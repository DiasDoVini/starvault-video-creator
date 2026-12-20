// Checks a scene somebody sent and adds it to public/gallery, with a picture of it. Nothing is published: look at the result, then commit it.
// With the dev server open: node scripts/gallery-add.mjs <file.starscene or .starscene.gz> [--id its-address] [--site http://localhost:5173/] [--replace] [--check]
// --check only says what is inside, and needs no server.
import { build } from 'esbuild'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const args = process.argv.slice(2), flag = n => args.includes(`--${n}`), value = n => { const i = args.indexOf(`--${n}`); return i < 0 ? undefined : args[i + 1] }, stop = text => { console.error(text); process.exit(1) }
const path = args.find((a, i) => !a.startsWith('--') && !['--id', '--site'].includes(args[i - 1])), dir = 'public/gallery', MOST = 2e6
if (!path || !existsSync(path)) stop('Say which file to add: node scripts/gallery-add.mjs scene.starscene')
// the same code that opens scenes in the site
const code = (await build({ stdin: { contents: `export * from './src/model/scene-file'; export { clipsOf } from './src/model/myscenes'`, resolveDir: process.cwd(), loader: 'ts' }, bundle: true, write: false, format: 'esm', target: 'es2022', logLevel: 'error' })).outputFiles[0].text
const M = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`), kit = JSON.parse(readFileSync('public/kit/manifest.json', 'utf8'))
const { scene, pictures } = await M.readSceneFile(new Blob([readFileSync(path)]), kit).catch(e => stop(`Refused: ${e.message}`))
if (!scene.author) stop('Refused: it does not say who made it')
if (scene.name === 'Scene') stop('Refused: it has no name')
const id = value('id') ?? scene.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z\d]+/g, '-').replace(/^-|-$/g, '').slice(0, 60).replace(/-$/, ''), clips = M.clipsOf(scene.project)
if (!/^[a-z\d][a-z\d-]{0,59}$/.test(id)) stop('Give it an address with --id, with small letters, numbers and hyphens')
const file = M.packScene({ scene: { ...scene, id }, pictures }), list = M.readGallery(existsSync(`${dir}/index.json`) ? JSON.parse(readFileSync(`${dir}/index.json`, 'utf8')) : {}), old = list.find(e => e.id === id)
if (file.size > MOST) stop(`Refused: ${Math.round(file.size / 1000)} KB. A scene in the gallery can have ${MOST / 1000} KB`)
if (old && !flag('replace') && !flag('check')) stop(`There is already a scene at "${id}", by ${old.author}. Use --id for another address, or --replace`)
const entry = M.galleryEntry(id, scene, file.size, old?.added || new Date().toISOString().slice(0, 10)), quote = s => JSON.stringify(s)
console.log(`${quote(scene.name)} by ${quote(scene.author)}: ${entry.kind}, ${entry.width} x ${entry.height}${entry.seconds ? `, ${entry.seconds} s` : ''}, ${clips.length} layers, ${Math.round(file.size / 1000)} KB, kind "${scene.tag}"`)
if (scene.about) console.log(`About: ${quote(scene.about)}`)
console.log('Read every text before you accept it:'); // every word in the file, wherever it is, except the ones that are only settings
const SETTING = /^(id|key|type|kind|tag|hero|skill|font|align|bgShape|fit|blend|ease|arrow|side|look|group|clips|params|format|color2?|fill2?|stroke|glow|bg|border|background)$/, found = new Set(), walk = (v, k = '') => { if (typeof v === 'string') { if (v.trim() && !SETTING.test(k) && !/^(kit|user):[\w-]+$/.test(v)) found.add(v) } else if (Array.isArray(v)) v.forEach(x => walk(x, k)); else if (v && typeof v === 'object') for (const [q, x] of Object.entries(v)) walk(x, k === 'v' ? 'choice' : q) }
walk(scene); for (const t of found) console.log(`  ${quote(t)}`)
if (pictures.length) console.log(`It brings ${pictures.length} picture(s) of its own. Look at them and at who owns them: ${pictures.map(p => quote(p.name)).join(', ')}`)
if (flag('check')) process.exit()

const { launch } = await import('../tests/chrome.mjs'), tmp = mkdtempSync(join(tmpdir(), 'sv-gallery-')), site = value('site') ?? 'http://localhost:5173/', b = await launch(tmp, 9391)
let picture
try {
  await b.cdp('Page.navigate', { url: site }); await b.until(`window.starvault && document.querySelector('.slot')`)
  const s = await b.js(`const m = await import('/src/store/scenes.ts'), o = await m.openSceneFile(new Blob([Uint8Array.from(atob('${Buffer.from(await file.arrayBuffer()).toString('base64')}'), c => c.charCodeAt(0))]))
    const r = new Uint8Array(await (await m.drawScene(o.scene, o.pictures, undefined, {}, false, 640)).arrayBuffer()); let s = ''; for (const x of r) s += String.fromCharCode(x); return btoa(s)`)
  picture = Buffer.from(s, 'base64')
} catch (e) { console.error(`The picture could not be made. Is the dev server open at ${site}? ${e.message}`) }
await b.close()
if (!picture) process.exit(1)
mkdirSync(dir, { recursive: true })
writeFileSync(`${dir}/${id}.starscene`, Buffer.from(await file.arrayBuffer())); writeFileSync(`${dir}/${id}.webp`, picture)
writeFileSync(`${dir}/index.json`, `${JSON.stringify({ version: 1, scenes: old ? list.map(e => (e.id === id ? entry : e)) : [...list, entry] }, null, 1)}\n`)
console.log(`Added. Look at ${dir}/${id}.webp and open ${site}#/gallery/${id}, then run npm test and commit.`); process.exit()
