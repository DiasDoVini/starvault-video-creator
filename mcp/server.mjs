// Starvault Video Creator, MCP server.
// Agent <-stdio-> this process <-WebSocket on 127.0.0.1-> the editor open in the person's browser.
// Projects stay in the browser. This process stores one thing: the pairing token.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { spawn } from 'node:child_process'
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { WebSocketServer } from 'ws'
import { z } from 'zod'

const SITE = (process.env.STARVAULT_SITE || __SITE__).replace(/\/?$/, '/')
const VERSION = __VERSION__
const ORIGINS = new Set([new URL(SITE).origin, ...(process.env.STARVAULT_ORIGINS ?? '').split(',').filter(Boolean)])
const MEDIA = new Set(['.mp4', '.mov', '.webm', '.mkv', '.m4v', '.mp3', '.wav', '.m4a', '.ogg', '.flac', '.aac', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif'])
const log = (...a) => console.error('[starvault]', ...a)

/* ---------- pairing ---------- */
const CONFIG = process.env.STARVAULT_CONFIG || join(homedir(), '.starvault-video-creator', 'agent.json')
function loadToken() {
  try { const { token } = JSON.parse(readFileSync(CONFIG, 'utf8')); if (/^[\w-]{16,64}$/.test(token)) return token } catch { /* first run */ }
  const token = randomBytes(24).toString('base64url')
  mkdirSync(dirname(CONFIG), { recursive: true })
  writeFileSync(CONFIG, JSON.stringify({ token }), { mode: 0o600 })
  return token
}
const TOKEN = loadToken()
const sameToken = t => { const a = Buffer.from(String(t ?? '')), b = Buffer.from(TOKEN); return a.length === b.length && timingSafeEqual(a, b) }

/* ---------- bridge to the page ---------- */
let page = null, port = 0, seq = 0
const calls = new Map(), files = new Map(), waiting = new Set()

function allowed(req) {
  const url = new URL(req.url, 'http://127.0.0.1')
  const host = /^(127\.0\.0\.1|localhost):\d+$/.test(req.headers.host ?? '')
  return host && ORIGINS.has(req.headers.origin) && sameToken(url.searchParams.get('token')) ? url : null
}
const http = createServer(async (req, res) => {
  const origin = req.headers.origin
  if (ORIGINS.has(origin)) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); res.setHeader('Access-Control-Allow-Headers', 'Content-Type'); res.setHeader('Access-Control-Allow-Private-Network', 'true') }
  const end = (code, text = '') => { res.writeHead(code, { 'Content-Type': 'text/plain' }); res.end(text) }
  if (req.method === 'OPTIONS') return end(ORIGINS.has(origin) ? 204 : 403)
  const url = allowed(req)
  if (!url) return end(403, 'Not paired')
  const [, kind, id] = url.pathname.split('/')
  try {
    if (req.method === 'GET' && kind === 'file' && files.has(id)) {
      const f = files.get(id); files.delete(id) // one use
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': f.size, 'Cache-Control': 'no-store' })
      return await pipeline(createReadStream(f.path), res)
    }
    const call = calls.get(Number(id))
    if (req.method === 'POST' && kind === 'result' && call) {
      if (call.saveTo) {
        const part = `${call.saveTo}.${randomUUID().slice(0, 8)}.part`
        try { await pipeline(req, createWriteStream(part, { flags: 'wx' })); renameSync(part, call.saveTo) } catch (e) { rmSync(part, { force: true }); throw e }
      } else {
        const parts = []; let n = 0
        for await (const b of req) { n += b.length; if (n > 20e6) throw new Error('too large'); parts.push(b) }
        call.data = Buffer.concat(parts)
      }
      return end(200, 'ok')
    }
    end(404)
  } catch (e) { log(e.message); if (!res.headersSent) end(500, e.message); else res.destroy() }
})
const wss = new WebSocketServer({ noServer: true, maxPayload: 64e6 })
http.on('upgrade', (req, socket, head) => {
  const url = allowed(req)
  if (!url || url.pathname !== '/agent') { socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return }
  wss.handleUpgrade(req, socket, head, ws => {
    page?.close(4001, 'another tab connected')
    page = ws
    for (const go of waiting) go()
    ws.on('message', raw => {
      let m; try { m = JSON.parse(raw) } catch { return }
      const c = calls.get(m.id)
      if (!c) return
      if ('progress' in m) { c.alive(); c.onProgress?.(m.progress, m.note); return }
      calls.delete(m.id); clearTimeout(c.timer)
      'error' in m ? c.fail(new Error(m.error)) : c.ok({ ...c, result: m.result })
    })
    ws.on('close', () => {
      if (page !== ws) return
      page = null
      for (const [id, c] of calls) { calls.delete(id); clearTimeout(c.timer); c.fail(new Error('The editor tab was closed or reloaded during the command')) }
    })
    ws.on('error', e => log(e.message))
  })
})
const listen = p => new Promise((ok, fail) => { http.once('error', fail); http.listen(p, '127.0.0.1', () => { http.off('error', fail); ok(http.address().port) }) })
const bridge = (async () => {
  const first = Number(process.env.STARVAULT_PORT) || 47717
  for (let p = first; p < first + 10; p++) try { return (port = await listen(p)) } catch (e) { if (e.code !== 'EADDRINUSE') throw e }
  throw new Error(`Ports ${first} to ${first + 9} are all in use`)
})()
bridge.catch(e => log(e.message))

const link = () => `${SITE}#/agents?port=${port}&token=${TOKEN}`
const waitForPage = ms => new Promise(ok => { if (page) return ok(true); const go = () => { clearTimeout(t); waiting.delete(go); ok(true) }, t = setTimeout(() => { waiting.delete(go); ok(false) }, ms); waiting.add(go) })
async function call(method, params = {}, { saveTo, onProgress, idle = 120000 } = {}) {
  await bridge
  // a page that was already paired reconnects by itself within a few seconds
  if (!page && !(await waitForPage(4000))) throw new Error('The editor is not connected. Call open_editor, then ask the person to press "Allow" in the page that opens')
  const id = ++seq
  return new Promise((ok, fail) => {
    const c = { ok, fail, saveTo, onProgress, alive: () => { clearTimeout(c.timer); c.timer = setTimeout(() => { calls.delete(id); fail(new Error(`${method} got no answer from the editor for ${idle / 1000} seconds`)) }, idle) } }
    calls.set(id, c); c.alive()
    page.send(JSON.stringify({ id, method, params }))
  })
}
function openBrowser(url) {
  const [cmd, args] = process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]]
  const p = spawn(cmd, args, { stdio: 'ignore', detached: true }); p.on('error', e => log(e.message)); p.unref()
}

/* ---------- tools ---------- */
const server = new McpServer({ name: 'starvault-video-creator', version: VERSION }, {
  instructions: `Edits videos and images for the game STARVAULT inside the Starvault Video Creator web app, live, while the person watches.
Start with editor_status. If nothing is connected, call open_editor and wait for the person to allow it.
Flow: create_project (or list_projects and open_project), search_assets, apply_template or add_clip, render_frame to look at the result, fix it, export.
Read guide once before your first edit: it explains coordinates, layers and text. Prefer edit for several changes at once: it is one undo step and all or nothing.
Always look at render_frame before saying that something is done.`,
})
const text = v => ({ content: [{ type: 'text', text: typeof v === 'string' ? v : JSON.stringify(v) }] })
const READ = { readOnlyHint: true, openWorldHint: false }, WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
function tool(name, description, inputSchema, annotations, fn) {
  server.registerTool(name, { description, inputSchema, annotations }, async (args, extra) => { try { return await fn(args ?? {}, extra) } catch (e) { return { ...text(e.message), isError: true } } })
}
const pass = (name, description, schema, annotations = WRITE) => tool(name, description, schema, annotations, async a => text((await call(name, a)).result))

const sec = d => z.number().min(0).describe(d), color = z.string().describe('Hex or rgba(). Empty string for none')
const anim = z.object({ type: z.enum(['none', 'fade', 'slide-left', 'slide-right', 'slide-up', 'slide-down', 'zoom', 'pop', 'wipe', 'blur', 'glitch']), dur: z.number().min(0).max(10).optional() })
const ease = z.enum(['linear', 'in', 'out', 'inout', 'back', 'hold'])
const key = z.object({ t: sec('Seconds from the start of the clip'), v: z.number(), ease: ease.optional() })
const textStyle = z.object({
  text: z.string(), font: z.enum(['Teko', 'Orbitron', 'Saira', 'Impact', 'Arial']), size: z.number(), weight: z.number(), italic: z.boolean(), upper: z.boolean(), color, color2: color.describe('Second colour for a vertical gradient'),
  align: z.enum(['left', 'center', 'right']), spacing: z.number(), lineHeight: z.number(), stroke: color, strokeWidth: z.number(), glow: color, glowSize: z.number(), bg: color, bgShape: z.enum(['none', 'box', 'slant', 'notch']), bgPad: z.number(), perLine: z.boolean(),
}).partial()
const point = z.tuple([z.number(), z.number()]), routeLook = {
  curve: z.boolean().describe('Smooth line through the points'), arrow: z.enum(['none', 'end', 'both']), dash: z.boolean(), draw: z.number().min(0).max(60).describe('Seconds the line takes to draw itself. 0 shows it at once'), delay: z.number().describe('Seconds before it begins to draw'), label: z.string().max(24).describe('A number or short word on the line'),
}
const clipFields = {
  name: z.string(), start: sec('Seconds on the timeline'), duration: z.number().positive(), in: sec('Seconds to skip at the start of the source'), speed: z.number().min(0.1).max(8), loop: z.boolean(), freeze: z.boolean().describe('Video only: the whole clip is the still frame at in, without sound. To stop a video and go on, use the freeze_frame op of edit'),
  x: z.number().describe('Centre, in canvas pixels from the left'), y: z.number().describe('Centre, in canvas pixels from the top'), w: z.number(), h: z.number(), scale: z.number(), rotation: z.number().describe('Degrees'), opacity: z.number().min(0).max(1),
  fit: z.enum(['cover', 'contain', 'fill']), panX: z.number().min(0).max(1).describe('Which side stays visible when fit is cover. 0 left, 1 right'), panY: z.number().min(0).max(1), flipH: z.boolean(), radius: z.number(),
  blend: z.enum(['source-over', 'screen', 'lighter', 'multiply', 'overlay', 'soft-light', 'color-dodge']),
  filters: z.object({ brightness: z.number(), contrast: z.number(), saturation: z.number(), hue: z.number(), blur: z.number() }).partial().describe('1 is neutral for brightness, contrast and saturation'),
  border: color, borderWidth: z.number(), glow: color.describe('Outline glow that follows the shape of a cutout'), glowSize: z.number(),
  chroma: z.object({ color: z.string().describe('Background colour, #rrggbb'), tolerance: z.number().min(0).max(1), softness: z.number().min(0).max(1), spill: z.number().min(0).max(1).describe('How much of the screen light is taken off the person') }).partial().nullable().describe('Green screen for a video or image: the colour becomes transparent. {} uses a normal green, null turns it off'),
  mask: z.object({ kind: z.enum(['circle', 'rect', 'slant', 'notch', 'diamond', 'hex']), x: z.number().describe('Centre, 0 to 1 of the box'), y: z.number(), w: z.number().describe('Size, as a fraction of the box'), h: z.number(), radius: z.number().min(0).max(1).describe('Round corners of rect'), feather: z.number().min(0).describe('Soft edge, canvas pixels') }).partial().nullable().describe('Shows only this shape of a video or image. Border and glow follow it. null removes it'),
  animIn: anim, animOut: anim,
  transition: z.object({ type: z.enum(['none', 'fade', 'slide', 'push', 'wipe', 'diamond', 'zoom', 'glitch', 'flash', 'clash']), dur: z.number().min(0).max(10).optional() }).describe('Over the cut with the previous clip on the same track'),
  volume: z.number().min(0).max(1), fadeIn: z.number(), fadeOut: z.number(), voice: z.boolean().describe('This sound is a narration: the other sounds go down while it has voice'), text: textStyle,
  shape: z.object({ kind: z.enum(['rect', 'ellipse', 'diamond', 'slant', 'notch', 'hex', 'line', 'route']), fill: color, fill2: color, stroke: color, strokeWidth: z.number(), route: z.object({ points: z.array(point).min(2).max(200).describe('From 0 to 1 inside the box of the clip'), ...routeLook }).partial().describe('Only for kind route. add_arrow is easier') }).partial(),
  keys: z.object({ x: z.array(key), y: z.array(key), scale: z.array(key), rotation: z.array(key), opacity: z.array(key) }).partial().describe('Keyframes. They replace the plain value'),
}
const clipPatch = z.object(clipFields).partial()
const newClip = { type: z.enum(['video', 'image', 'audio', 'text', 'shape']).optional().describe('Not needed when asset is given'), asset: z.string().optional().describe('From search_assets or import_media, such as kit:render-mars'), track: z.string().optional().describe('Track id. Leave out to place it above everything it overlaps'), ...clipPatch.shape }

const GUIDE = `# Starvault Video Creator for agents
**Canvas.** Pixels, origin at the top left. x and y are the CENTRE of a clip. w and h are its box before scale. A 1920×1080 project has its centre at 960,540.
**Layers.** The first track is the bottom. Clips on one track never overlap. Leave out "track" and the clip goes above whatever it overlaps.
**Time.** Seconds. A clip shows from start to start+duration. "in" skips the beginning of the source. Keyframe times count from the start of the clip.
**Media.** Full-frame clips use fit "cover": to turn 16:9 gameplay vertical, keep w and h equal to the canvas and move panX (0 to 1) to frame the action. Hero renders, logos, skills and items are transparent cutouts.
**Text.** Teko is the game's headline font, Orbitron is for small labels and numbers, Saira is for sentences. Text wraps at w and is centred on y. Style from the official shorts: Teko 700 italic, bgShape "slant", white on black, then dark text on #ffc53d.
**Colours.** Violet #7a2bff, ink #0b0718, Order blue #1f7bff, Chaos red #e3263d, champion gold #ffc53d.
**Motion.** animIn and animOut for overlays. "slide-right" means the clip travels to the right. transition works on the cut between neighbours on one track: "diamond" and "clash" are the Starvault ones. For a zoom on the action, use the op zoom_on.
**Plays.** Ops of edit, for a video clip \`id\` and a timeline second \`at\`: freeze_frame {id, at, seconds} stops the picture and returns the still. slow_motion {id, at, speed: 0.3, seconds, ease: 0.4} slows down around the moment and returns the slowest part; the clip becomes several joined clips. zoom_on {id, at, x, y, strength: 1.8, seconds} goes to a canvas point and back, and works over those joined clips. The first two make the video longer and move later clips on every unlocked layer, or only on this one with others: false. A music clip that already plays stays in place.
**Camera.** camera_corner {id, corner: "bottom-left", shape: circle, rect, slant, notch or none} places the creator's camera over the gameplay. For a green screen set chroma on the clip first and use shape none.
**Sound.** Kit effects are in category "sfx". Gameplay clips have game audio: lower it to about 0.3 under a voice. There is no music in the kit: ask the person for a file and use import_media. get_beats reads its beat and cut_on_beat makes a montage follow it. For a narration file, set voice: true on its clip and every other sound goes down by itself while it talks. set_project ducking says how much.
**Vertical safety.** In 1080×1920, TikTok and Shorts cover the bottom 20% and the right 12%. Keep text between y 200 and y 1500.
**My scenes.** save_scene keeps clips as a scene the person can use again. list_templates shows those with a "my:" id and what can be filled in, and apply_template uses them in any size.

**Many edits.** edit takes a list of ops: add_clip, update_clip, remove_clips, split_clip, freeze_frame, slow_motion, zoom_on, camera_corner, set_keyframes, add_track, update_track, remove_track, apply_template, apply_brand, add_arrow, build_board, set_project, add_captions, update_caption, split_caption, join_caption, shift_captions, style_captions, fix_names, set_marks, highlight_cut, fill_slot, cut_on_beat. Give a step "as": "name" and later steps can use "$name" as an id.
**Captions.** transcribe listens to the voice on the timeline inside the browser and writes captions with the time of each word. Read them with get_captions and correct them with ops of edit: update_caption {id, text, start, end} keeps the time of the words that did not change, split_caption {id, word: how many words stay in the first part}, join_caption {id} joins it with the next one, shift_captions {by: seconds, from: id}, fix_names {names: [...]} corrects hero, skill and item names that were misheard, and style_captions {style: clean, brush, gold, block or punch, look: none, color, box, pop, fill or show, color, lines: 1 or 2, place: low, middle or top} changes all of them.
**Arrows and plays.** add_arrow points at something, or draws a way that draws itself. build_board explains a play over the official map, step by step: say where each hero starts and what moves in each step, and it makes the clips. Places on a board go from 0 to 1 over the map. The base at the top right is lit red and the one at the bottom left is lit blue. Change a board with build_board and its id, not clip by clip.
**Check.** render_frame with several times returns one contact sheet. Look at the start, the middle of every animation and each cut.`

tool('guide', 'How the canvas, layers, text, motion and colours work, with the Starvault style. Read once before the first edit.', {}, READ, async () => text(GUIDE))
tool('editor_status', 'Whether the editor is connected, and what is open in it.', {}, READ, async () => {
  await bridge
  if (!page && !(await waitForPage(3000))) return text({ connected: false, next: 'Call open_editor' })
  return text({ connected: true, ...(await call('status')).result })
})
tool('open_editor', 'Opens the editor in the default browser and waits for the person to allow the connection.', { wait: z.number().min(0).max(120).optional().describe('Seconds to wait, 45 by default') }, WRITE, async ({ wait = 45 }) => {
  await bridge
  if (page) return text({ connected: true, note: 'Already connected' })
  openBrowser(link())
  if (await waitForPage(wait * 1000)) return text({ connected: true, ...(await call('status')).result })
  return text(`The page opened but nobody allowed the connection yet. Ask the person to press "Allow" in the Starvault Video Creator tab. If no tab opened, they can open this link: ${link()}`)
})
pass('list_formats', 'Canvas presets for YouTube, TikTok, Shorts, thumbnails and banners.', {}, READ)
pass('list_templates', 'Ready-made Starvault scenes and their parameters, and then the scenes the person saved, whose id starts with "my:".', {}, READ)
pass('list_videos', 'Ready-made videos: whole sequences with cuts, music and places for the person\'s footage, and the values each one asks for.', {}, READ)
pass('make_video', 'Makes a ready-made video in a new project and opens it, or adds it to the open one. The answer lists the places for footage: fill them with fill_slot. Numbers of a patch must come from the person, never invent them.', {
  video: z.string().describe('Id from list_videos'), values: z.record(z.string(), z.string()).optional().describe('What list_videos asks for, such as {"hero":"mars"}'), format: z.enum(['landscape', 'vertical', 'square']).optional(), lang: z.enum(['en', 'pt']).optional().describe('Language of the words in the video'), name: z.string().optional(),
  samples: z.boolean().optional().describe('true puts official clips in the places, false leaves them empty'), music: z.boolean().optional().describe('Music from the official trailers, on by default'), into: z.enum(['new', 'open']).optional(), at: z.number().min(0).optional().describe('With into: "open", where it goes. What comes after moves later. The end by default'),
})
pass('fill_slot', 'Puts a video or an image in a place for footage. Time, size and transition stay.', { id: z.string().describe('From footagePlaces'), asset: z.string(), from: z.number().min(0).optional().describe('Second of the footage where it starts') })
pass('calculator_builds', 'Builds and duels the person saved in the Starvault calculator in this browser, with the items matched to the kit. Damage numbers are not saved there. Also fromCalculator: the strategy board, the two teams and the range view saved there, for add_from_calculator.', { text: z.string().optional().describe('JSON copied from the calculator in another browser') }, READ)
pass('add_calculator_build', 'Adds a saved build as the item build scene, with copies and the official total price, or a duel as the versus scene.', {
  id: z.string().describe('From calculator_builds'), as: z.enum(['build', 'versus']).optional(), side: z.number().int().min(0).max(1).optional().describe('Which side of a duel, 0 by default'), hero: z.string().optional().describe('Needed when the build does not say its hero'), title: z.string().optional(), start: z.number().min(0).optional(), text: z.string().optional().describe('The same text given to calculator_builds'),
})
pass('add_from_calculator', 'Puts what the calculator saved on the open project, at start. plan: the strategy as a tactical board that plays step by step (change it after with build_board). teams: a versus and each team\'s line-up, or in an image both teams by their bases on the map. range: a still board with each hero and an arrow to where it aims. Heroes the kit has no picture of show their name.', {
  kind: z.enum(['plan', 'teams', 'range']), start: z.number().min(0).optional(), lang: z.enum(['en', 'pt']).optional().describe('Language of the words the scenes write'),
})
pass('list_heroes', 'Heroes, their ids and accent colours.', {}, READ)
pass('search_assets', 'Finds kit assets and imported media. Categories: gameplay, breakdown, trailer, render, portrait, skill, item, olditem (no longer in the game), gear, model, npc, keyart, concept, screenshot, logo, stream, sfx, user. Items come with the official type, price, stack limit and description, and the search also looks in the description.', {
  query: z.string().optional().describe('English or Portuguese words'), type: z.enum(['image', 'video', 'audio']).optional(), category: z.string().optional(), hero: z.string().optional().describe('Hero id'), limit: z.number().int().optional(), offset: z.number().int().optional(),
}, READ)
tool('view_asset', 'Shows a kit asset: the picture, or a strip of ten frames for a video.', { asset: z.string() }, READ, async ({ asset }) => {
  const r = await call('asset_preview', { asset })
  return { content: [{ type: 'image', data: r.data.toString('base64'), mimeType: r.result.type }, { type: 'text', text: JSON.stringify(r.result.asset) }] }
})
pass('list_projects', 'Projects saved in this browser.', {}, READ)
pass('create_project', 'Creates a project and opens it.', { name: z.string(), format: z.string().optional().describe('Id from list_formats, landscape by default'), kind: z.enum(['video', 'image']).optional(), width: z.number().optional(), height: z.number().optional(), fps: z.number().optional() })
pass('open_project', 'Opens a saved project.', { id: z.string(), takeover: z.boolean().optional().describe('Move it here when another tab has it open') })
pass('make_formats', 'Copies a project into other sizes in one step. The original is not changed. Scenes are laid out again for each shape.', { project: z.string().optional().describe('Project id, the open project by default'), formats: z.array(z.string()).optional().describe('Ids from list_formats of the same kind. All the other sizes by default'), footage: z.enum(['whole', 'crop']).optional().describe('For full-frame footage with another shape. whole, the default, shows all of it over a blurred copy of itself. crop fills the frame') })
pass('translate_project', 'Copies a project into English or Portuguese: sample words, official names, types, prices and descriptions. Words the person wrote stay and come back in leftToTranslate.', { to: z.enum(['en', 'pt']), project: z.string().optional().describe('Project id, the open project by default') })
pass('get_project', 'The open project: tracks and clips, without fields that have their default value.', {}, READ)
pass('get_clip', 'Every field of one clip.', { id: z.string() }, READ)
pass('set_project', 'Renames the project or changes its format, size, frame rate or background. Clips are re-fitted to a new size.', { name: z.string().optional(), format: z.string().optional(), width: z.number().optional(), height: z.number().optional(), fps: z.number().optional(), background: z.string().optional(), ducking: z.number().min(0).max(1).optional().describe('How much other sounds go down under clips with voice: true. 0 is off, 0.7 is the default') })
pass('apply_template', 'Adds a ready-made scene as normal, editable clips. The params are in list_templates. Add lang: "pt" for official descriptions in Portuguese. The channel brand, when the person has one, fills in its words, colours and logo. A scene the person saved works the same way, with its "my:" id: text, hero (id), skill (number), item (id), image (asset) and color (#rrggbb) params.', { template: z.string(), start: z.number().min(0).optional(), duration: z.number().optional(), params: z.record(z.string(), z.string()).optional(), brand: z.boolean().optional().describe('false leaves the channel brand out') })
pass('save_scene', 'Saves clips of the open project as a scene of the person, to use again in any project and size. Without ids it takes the whole project. Texts, heroes, items, pictures and colours become params by themselves; pass fields with the keys to keep only some. Imported videos become places for footage and imported sounds stay out. It stays in this browser. Only the person can share it.', { name: z.string().min(1).max(80), author: z.string().max(60).optional(), about: z.string().max(200).optional().describe('One sentence'), tag: z.enum(['opening', 'caption', 'hero', 'item', 'versus', 'footage', 'tournament', 'ending', 'cover', 'other']).optional(), ids: z.array(z.string()).optional(), fields: z.array(z.string()).optional(), replace: z.string().optional().describe('Id of a saved scene, such as my:s1ab, that this one takes the place of') })
pass('get_brand', 'The channel brand saved in this browser: name, @handle, logo and two colours. New scenes use it. Empty fields are not set.', {}, READ)
pass('set_brand', 'Changes the channel brand. Fields left out stay as they are, and "" clears one. It is for every project, so change it only when the person asks.', { name: z.string().max(60).optional(), handle: z.string().max(60).optional(), logo: z.string().optional().describe('An imported image, such as user:m1ab. Use import_media first'), color: z.string().optional().describe('Main colour, instead of violet'), color2: z.string().optional().describe('Highlight colour, instead of gold'), apply: z.boolean().optional().describe('Also give the brand to the scenes already in the open project. Words and colours changed by hand stay') })
pass('add_clip', 'Adds a video, image, sound, text or shape.', newClip)
pass('update_clip', 'Changes any field of a clip, including its time and track.', { id: z.string(), track: z.string().optional(), patch: clipPatch })
pass('set_keyframes', 'Replaces the keyframes of one property. An empty list removes the animation.', { id: z.string(), prop: z.enum(['x', 'y', 'scale', 'rotation', 'opacity']), keys: z.array(key) })
pass('split_clip', 'Cuts a clip in two at a timeline time. Returns the right half.', { id: z.string(), at: sec('Timeline seconds') })
pass('remove_clips', 'Deletes clips. ripple closes the gap. It can be undone.', { ids: z.array(z.string()), ripple: z.boolean().optional() }, { ...WRITE, destructiveHint: true })
pass('add_track', 'Adds an empty track on top.', { kind: z.enum(['visual', 'audio']), name: z.string().optional() })
pass('update_track', 'Renames, mutes, hides, locks or reorders a track.', { id: z.string(), name: z.string().optional(), muted: z.boolean().optional(), hidden: z.boolean().optional(), locked: z.boolean().optional(), layer: z.number().int().optional().describe('0 is the bottom') })
pass('remove_track', 'Deletes a track and its clips. It can be undone.', { id: z.string() }, { ...WRITE, destructiveHint: true })
pass('add_arrow', 'Adds an arrow or a route that draws itself. Good for pointing at something in a tutorial.', { from: point.optional().describe('[x, y] in canvas pixels'), to: point.optional().describe('[x, y] in canvas pixels, where the arrowhead is'), points: z.array(point).min(2).max(200).optional().describe('Instead of from and to, for a way with turns'), color: color.optional(), edge: color.optional().describe('Dark edge that keeps it visible over any picture'), width: z.number().optional().describe('Thickness in pixels'), start: sec('Seconds on the timeline').optional(), duration: z.number().positive().optional(), name: z.string().optional(), track: z.string().optional(), ...z.object(routeLook).partial().shape })
const side = z.enum(['chaos', 'order', 'neutral']).describe('chaos is red, order is blue, neutral is gold'), part = z.number().min(0).max(1)
pass('build_board', 'Makes a tactical board: the map, hero portraits as tokens, and steps with ways, arrows, zones and labels that play one after the other. Give id to change a board: tokens and steps replace the old ones, the rest stays. Returns the id of the board.', {
  id: z.string().optional().describe('Of a board that exists, from get_board'), start: sec('Seconds on the timeline, for a new board').optional(), map: z.string().optional().describe('kit:map-top, the official map, when left out. Or an imported image'), size: z.number().min(0.03).max(0.2).optional().describe('Width of the portraits, as a part of the map'), keep: z.boolean().optional().describe('What earlier steps drew stays, faded. True when left out'),
  tokens: z.array(z.object({ id: z.string().optional(), hero: z.string(), side, x: part, y: part })).max(24).optional().describe('Where each hero starts. x and y go from 0 to 1 over the map'),
  steps: z.array(z.object({
    text: z.string().optional().describe('A short sentence shown during the step'), dur: z.number().min(0.5).max(60).optional().describe('Seconds. 3 when left out'),
    lines: z.array(z.object({ token: z.string().optional().describe('Hero or token id that walks this way. Leave out for a plain arrow'), points: z.array(point).min(1).max(200).describe('From 0 to 1 over the map. With a token the first point can be left out: it always starts where the token is'), side: side.optional(), curve: z.boolean().optional(), dash: z.boolean().optional() })).optional(),
    zones: z.array(z.object({ side: side.optional(), kind: z.enum(['ellipse', 'rect']).optional(), x: part, y: part, w: part, h: part })).optional(), labels: z.array(z.object({ side: side.optional(), x: part, y: part, text: z.string() })).optional(),
  })).min(1).max(12).optional(),
})
pass('get_board', 'The tactical boards of the open project: tokens, steps, and where the map is on the canvas.', {}, READ)
pass('add_captions', 'Adds subtitles on their own track, from SRT text or a list.', { srt: z.string().optional(), captions: z.array(z.object({ start: z.number(), end: z.number(), text: z.string() })).optional(), style: clipPatch.optional() })
const where = z.string().optional().describe('Id of a caption track. The top one by default')
pass('get_captions', 'The captions on the timeline: id, time and text of each line, words the model was not sure about, and names it corrected. Change them with the caption ops of edit.', { track: where, from: z.number().min(0).optional(), to: z.number().optional(), words: z.boolean().optional().describe('Also the time of every word, as [word, start, end]'), format: z.enum(['lines', 'srt']).optional().describe('srt returns the text of a .srt file') }, READ)
tool('transcribe', 'Listens to the voice on the timeline and writes captions, with the current word highlighted as it is said. The speech model runs in the person\'s browser and the sound never leaves it. The first time, the model has to be downloaded once: without download: true it stops and says how big it is, so ask the person first. Takes from a few seconds to about half of the length of the sound, more with model precise on a slow device.', {
  clips: z.array(z.string()).optional().describe('Clips to listen to. The narration by default, or a file of the person before the clips of the game'), track: z.string().optional().describe('Listen to one track'), everything: z.boolean().optional().describe('Listen to all that is heard'),
  language: z.string().optional().describe('Such as "en" or "pt". Found out from the sound when left out, but say it when you know it'), model: z.enum(['light', 'precise']).optional().describe('light by default. precise is a bigger download, slower, and better with game noise and in Portuguese'), download: z.boolean().optional().describe('true only after the person agreed to the download'),
  names: z.array(z.string()).optional().describe('Names that are said, such as nicks and teams. The names of the game are known'), fix_names: z.boolean().optional().describe('Corrects the names of the game, on by default'), replace: z.boolean().optional().describe('true, the default, takes the place of captions that are at the same time. false writes on a new track'),
  style: z.enum(['clean', 'brush', 'gold', 'block', 'punch']).optional(), look: z.enum(['none', 'color', 'box', 'pop', 'fill', 'show']).optional().describe('How the word being said stands out'), color: color.optional(), lines: z.union([z.literal(1), z.literal(2)]).optional(), place: z.enum(['low', 'middle', 'top']).optional(),
}, WRITE, async (a, extra) => {
  const progressToken = extra?._meta?.progressToken; let last = 0
  return text((await call('transcribe', a, { idle: 600000, onProgress: (p, message) => { if (progressToken !== undefined && Date.now() - last > 1000) { last = Date.now(); extra.sendNotification({ method: 'notifications/progress', params: { progressToken, progress: p, total: 1, message } }).catch(() => {}) } } })).result)
})
pass('set_marks', 'Marks the best moments on the timeline. Replaces the marks that are there. get_project lists them.', { times: z.array(z.number().min(0)).max(500).describe('Timeline seconds. Empty to remove every mark') })
pass('highlight_cut', 'Keeps only the seconds around each mark and joins the parts, as one undo step. If other layers have clips it stops and lists them, so the person can choose.', {
  before: z.number().min(0).max(60).optional().describe('Seconds kept before each mark, 4 by default'), after: z.number().min(0).max(60).optional().describe('Seconds kept after each mark, 2 by default'),
  tracks: z.union([z.literal('all'), z.array(z.string())]).optional().describe('Other layers to cut in the same places, so they stay in sync. Layers left out are not cut and only stop at the new end'),
  beat: z.boolean().optional().describe('Round the parts to the beat of the music'),
}, { ...WRITE, destructiveHint: true })
pass('get_beats', 'The beat of the music: tempo, every beat and the strong ones. Without clip and asset, the beat the whole timeline follows. It listens to the file first, which takes a moment for long music. certainty goes from 0 to 1, and the tempo can be half or double of what a person would tap.', { clip: z.string().optional().describe('Clip id. Beats come in timeline seconds'), asset: z.string().optional().describe('A sound or video, such as user:m1ab. Beats come in seconds of the file'), from: z.number().min(0).optional(), to: z.number().min(0).optional() }, READ)
pass('set_tempo', 'Corrects the tempo of a sound in this project, when get_beats got it wrong.', { clip: z.string().optional(), asset: z.string().optional(), bpm: z.number().min(0).max(400).optional().describe('0 says that this sound has no beat'), at: z.number().min(0).optional().describe('A strong beat, in seconds of the file. Found by itself when left out'), reset: z.boolean().optional().describe('Go back to the beat that was found') })
pass('cut_on_beat', 'Puts the clips of one picture layer one after another and trims the end of each, so every change lands on a beat of the music. Never uses more footage than a clip has. One undo step.', {
  ids: z.array(z.string()).optional().describe('Clips of one layer. Everything on the layer by default'), track: z.string().optional().describe('The main picture layer by default'), every: z.union([z.literal(1), z.literal(2), z.literal(4), z.literal(8)]).optional().describe('Beats between changes, 4 by default'), lengths: z.enum(['same', 'near']).optional().describe('same, the default, gives every clip the same number of beats. near keeps each clip close to the length it has'),
}, { ...WRITE, destructiveHint: true })
pass('edit', 'Runs several changes as one undo step. If a step fails nothing changes.', { ops: z.array(z.object({ op: z.string(), as: z.string().optional() }).catchall(z.any())).min(1).max(200).describe('Example: [{"op":"add_clip","asset":"kit:jumppad","as":"a"},{"op":"update_clip","id":"$a","patch":{"volume":0.3}}]') })
pass('publish_draft', 'Title, description, chapters and hashtags for publishing the open project, drafted from its heroes, skills, items and scenes, with checks per network. Pass a text to save your own version: the person sees it in the Publish panel. A field you leave out keeps its draft, which follows the timeline.', { title: z.string().optional(), description: z.string().optional(), chapters: z.string().optional().describe('One per line, such as "00:00 Intro"'), tags: z.string().optional().describe('Such as "#STARVAULT #Mars"'), lang: z.enum(['en', 'pt']).optional().describe('Language of the draft'), reset: z.boolean().optional().describe('Forget what was written and go back to the draft') })
pass('undo', 'Undoes the last change.', {})
pass('redo', 'Redoes the last undone change.', {})
pass('select', 'Selects clips, so the person sees which ones you mean.', { ids: z.array(z.string()) })
pass('seek', 'Moves the playhead.', { time: z.number().min(0) })
tool('import_media', 'Brings a video, image or sound from this computer into the editor. It is stored in the browser and not uploaded.', { path: z.string().describe('Absolute path'), name: z.string().optional() }, WRITE, async ({ path, name }) => {
  if (!isAbsolute(path)) throw new Error('path must be absolute')
  if (!MEDIA.has(extname(path).toLowerCase())) throw new Error(`Not a supported media file. Use ${[...MEDIA].join(' ')}`)
  if (!existsSync(path) || !statSync(path).isFile()) throw new Error(`File not found: ${path}`)
  const id = randomUUID(); files.set(id, { path, size: statSync(path).size })
  try { return text((await call('import_media', { file: id, name: name ? name.replace(/\.\w+$/, '') + extname(path) : basename(path) }, { idle: 600000 })).result) } finally { files.delete(id) }
})
tool('render_frame', 'Renders the project at a time and returns the picture. Several times return one contact sheet.', { time: z.number().min(0).optional().describe('The playhead by default'), times: z.array(z.number().min(0)).max(12).optional(), width: z.number().optional() }, READ, async a => {
  const r = await call('render_frame', a)
  return { content: [{ type: 'image', data: r.data.toString('base64'), mimeType: r.result.type }] }
})
tool('export', 'Renders the final file and saves it on this computer. The browser does the work, so a long video takes a while. A transparent background works in .webm (a Media Source in OBS), .gif, .apng and .zip (one PNG per frame).', {
  path: z.string().describe('Absolute path ending in .mp4, .webm, .gif, .apng, .zip, .png, .jpg or .webp'), overwrite: z.boolean().optional(), height: z.number().optional().describe('Short side in pixels, such as 1080 or 720'), width: z.number().optional().describe('For images and animated pictures'), fps: z.number().optional(),
  quality: z.enum(['draft', 'standard', 'high']).optional(), from: z.number().optional(), to: z.number().optional(), time: z.number().optional().describe('Which moment to save when the file is an image'), transparent: z.boolean().optional(),
  for: z.enum(['emoji', 'sticker']).optional().describe('Discord emoji (.gif) or sticker (.apng): square, short, and made smaller until Discord accepts it'), square: z.enum(['fit', 'crop']).optional(), plays: z.number().min(0).optional().describe('GIF and APNG: 0 repeats forever'),
  colors: z.number().min(0).max(256).optional().describe('GIF and APNG. 0 keeps every color in an APNG'), dither: z.enum(['pattern', 'fine', 'none']).optional(), max_bytes: z.number().optional().describe('GIF and APNG: gives up colors and frames until the file is smaller'),
}, { ...WRITE, destructiveHint: true }, async ({ path, overwrite, ...a }, extra) => {
  if (!isAbsolute(path)) throw new Error('path must be absolute')
  const to = resolve(path), format = extname(to).slice(1).toLowerCase()
  if (!['mp4', 'webm', 'gif', 'apng', 'zip', 'png', 'jpg', 'webp'].includes(format)) throw new Error('The file name must end in .mp4, .webm, .gif, .apng, .zip, .png, .jpg or .webp')
  if (!existsSync(dirname(to))) throw new Error(`Folder not found: ${dirname(to)}`)
  if (existsSync(to) && !overwrite) throw new Error(`${to} already exists. Pass overwrite: true or choose another name`)
  const progressToken = extra?._meta?.progressToken; let last = 0
  const onProgress = (p, message) => { if (progressToken !== undefined && Date.now() - last > 1000) { last = Date.now(); extra.sendNotification({ method: 'notifications/progress', params: { progressToken, progress: p, total: 1, message } }).catch(() => {}) } }
  const r = await call('export', { ...a, format }, { saveTo: to, onProgress })
  return text({ saved: to, bytes: statSync(to).size, codec: r.result.codec, ...(r.result.note && { note: r.result.note }) })
})

await server.connect(new StdioServerTransport())
log(`ready, version ${VERSION}`)
const bye = () => { page?.close(); http.close(); process.exit(0) }
process.stdin.on('end', bye); process.on('SIGINT', bye); process.on('SIGTERM', bye)
