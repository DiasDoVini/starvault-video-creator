// What the Starvault calculator saves in this browser (strategy, teams, range view, builds) made into projects, in a real Chrome.
// The data is made up by hand; only its shape follows what the calculator saves.
// Usage: node tests/calcplan.mjs <site url> <folder for the results>
import { mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { launch, sleep, step } from './chrome.mjs'

const site = process.argv[2] ?? 'http://localhost:5173/', out = resolve(process.argv[3] ?? join(tmpdir(), 'starvault-calcplan')); mkdirSync(out, { recursive: true })
const { cdp, js, until, shot, problems, close } = await launch(out, 9391)
const want = (ok, text) => { if (!ok) throw new Error(text) }
const run = (cmd, params = {}) => js(`return window.starvault.run(${JSON.stringify(cmd)}, ${JSON.stringify(params)})`)
const clips = async () => (await run('get_project')).tracks.flatMap(t => t.clips)
const ids = [0, 1].flatMap(t => [0, 1, 2, 3, 4].map(i => `${t}-${i}`)), at = dx => Object.fromEntries(ids.map((id, k) => [id, k < 5 ? [0.1 + (k % 5) * 0.03 + dx, 0.88 - (k % 5) * 0.03] : [0.88 - (k % 5) * 0.03 - dx, 0.1 + (k % 5) * 0.03]]))
const PLAN = { on: true, teams: [['marte', 'dr-j-stern', 'caleo', 'nitro', 'kali'], ['artheya', 'nemesis', 'hbv', 'ten-c-jones', 'zara-lex']].map(l => ({ level: 10, sl: 3, credits: 14000, siege: 0, heroes: l.map(hero => ({ hero, kit: 'sim' })) })),
  steps: [{ name: 'Start', pos: at(0), arrows: [] }, { name: 'Blue pushes the middle', pos: { ...at(0), '0-0': [0.45, 0.55], '0-3': [0.4, 0.6] }, arrows: [{ t: 1, a: [0.8, 0.2], b: [0.55, 0.45] }] }, { name: 'Take the tower', pos: { ...at(0), '0-0': [0.6, 0.4], '0-3': [0.55, 0.45] }, arrows: [] }], routes: {}, calm: [] }
const TEAMS = { teams: [['marte', 'dr-j-stern', 'caleo', 'nitro', 'kali'], ['artheya', 'nemesis', 'hbv', 'ten-c-jones', 'zara-lex']], at: 3 }
const RANGE = { on: true, list: [{ hero: 'daniel-slater', at: [0.3, 0.7], aim: [0.55, 0.5] }, { hero: 'nitro', at: [0.6, 0.6], aim: [0.7, 0.4] }], sel: 0, sl: 3, hide: [] }
const side = hero => ({ hero, level: 10, sl: 3, hp: 100, cards: [['fury-glyph', 2], ['omni-ward', 1]], mast: [null, null, null], plan: [] })
const SAVED = { v: 1, list: [{ id: 'd1', kind: 'duel', name: 'Mars vs Stern', at: 1766000000000, data: { sides: [side('marte'), side('dr-j-stern')], dist: 10, maxTime: 60, abil: {}, rules: {}, v: 2 } }] }
const seed = (o) => js(`for (const [k, v] of Object.entries(${JSON.stringify(o)})) v === null ? localStorage.removeItem(k) : localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v))`)
const page = async kind => { await js(`location.hash = '#/calculator${kind ? `?kind=${kind}` : ''}'`); await until(`document.querySelector('.calc-page') && !document.body.innerText.includes('Loading the kit')`); await sleep(400) }
const format = id => js(`const s=document.querySelector('.calc-format select'), set=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set; set.call(s,${JSON.stringify(id)}); s.dispatchEvent(new Event('change',{bubbles:true}))`)
const make = async title => { want(await js(`const li=[...document.querySelectorAll('.calc-extras > li')].find(l=>l.querySelector('strong').textContent===${JSON.stringify(title)}); if(!li) return false; li.querySelector('.btn.primary').click(); return true`), `no ${title} on the page`); await until(`location.hash.startsWith('#/edit/') && document.querySelector('.stage canvas') && window.starvault`, 30000); await sleep(1200) }
const board = async () => (await run('get_board')).boards[0]
const wide = () => js(`return document.documentElement.scrollWidth <= innerWidth + 1`)

try {
  await cdp('Page.navigate', { url: site }); await until(`document.querySelector('.slot') && window.starvault`); await sleep(400)
  await seed({ sv_plan: PLAN, sv_teams: TEAMS, sv_range: RANGE, sv_saved: SAVED })
  await page('plan')
  const titles = await js(`return [...document.querySelectorAll('.calc-extras > li strong')].map(e=>e.textContent)`)
  want(JSON.stringify(titles) === JSON.stringify(['Strategy on the map', 'Teams', 'Heroes and where they aim']), `blocks: ${titles}`)
  want(await js(`return document.querySelector('.calc-extras > li.asked strong').textContent === 'Strategy on the map' && document.body.innerText.includes('Mars vs Stern') && document.body.innerText.includes('Nitro')`), 'the page does not show everything')
  await shot('1-page'); step('the page lists the strategy first, the teams, the range view and the duel', titles)

  await make('Strategy on the map')
  const b = await board(), p = await run('get_project')
  want(b.tokens.length === 10 && b.steps.length === 3 && p.kind === 'video' && p.width === 1920, `board: ${JSON.stringify({ t: b.tokens.length, s: b.steps.length, k: p.kind })}`)
  const nitro = (await clips()).find(c => c.name === 'Nitro')
  want(nitro?.type === 'text' && nitro.text.text === 'NITRO' && nitro.keys?.x?.length > 1, `nitro: ${JSON.stringify(nitro)?.slice(0, 300)}`)
  await run('seek', { time: 5.5 }); await sleep(700); await shot('2-plan-video'); step('the strategy is a tactical board video, with Nitro as a name tag', { steps: b.steps.map(s => s.text) })

  await page('teams'); await format('post'); await make('Teams')
  const pic = await run('get_project'), tb = await board()
  want(pic.kind === 'image' && pic.height === 1350 && tb.tokens.length === 10, `teams picture: ${pic.kind} ${tb.tokens.length}`)
  await sleep(500); await shot('3-teams-picture'); step('the teams as a picture: both by their bases')

  await page('teams'); await format('vertical'); await make('Teams')
  const words = (await clips()).filter(c => c.text).map(c => c.text.text), groups = new Set((await clips()).map(c => c.group).filter(Boolean))
  want(groups.size === 3 && ['Blue team', 'Red team', 'Nitro', 'Player 1'].every(w => words.includes(w)), `teams video: ${groups.size} ${words}`)
  await run('seek', { time: 6 }); await sleep(700); await shot('4-teams-vertical'); step('the teams as a vertical video: versus and line-ups', words.length)

  await page('range'); await format('thumbnail'); await make('Heroes and where they aim')
  const rb = await board()
  want(rb.tokens.length === 2 && rb.steps[0].lines.length === 2, `range: ${JSON.stringify(rb.steps[0].lines.length)}`)
  await sleep(500); await shot('5-range-picture'); step('the range view as a picture')

  // in the editor, the same things go into the open project
  await js(`[...document.querySelectorAll('.rail button')].find(b=>/Scenes/.test(b.textContent))?.click()`); await sleep(300)
  await js(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='From the calculator').click()`); await until(`document.querySelector('dialog[open] .calc-extras')`); await sleep(300); await shot('6-dialog')
  const before = (await clips()).length
  await js(`[...document.querySelectorAll('dialog[open] .calc-extras > li')].find(l=>l.querySelector('strong').textContent==='Strategy on the map').querySelector('.btn.primary').click()`); await until(`!document.querySelector('dialog[open]')`)
  want((await run('get_board')).boards.length === 2 && (await clips()).length > before, 'the dialog did not add the strategy')
  step('the dialog in the editor adds to the open project')

  // agents
  const listed = await run('calculator_builds')
  want(listed.fromCalculator.plan.steps.length === 3 && listed.fromCalculator.teams.blue[3].hero === null && listed.fromCalculator.range.heroes.length === 2, 'calculator_builds lacks fromCalculator')
  await run('create_project', { name: 'Agent', kind: 'video', width: 1080, height: 1080 }); await until(`document.title.startsWith('Agent')`); await sleep(400)
  const added = await run('add_from_calculator', { kind: 'teams', start: 1, lang: 'pt' })
  want(added.result.ids.length > 5 && added.result.end > 10, `agent: ${JSON.stringify(added).slice(0, 200)}`)
  step('agents list and add them')

  // the button for a build makes a new project too
  await page(); await format('landscape')
  await js(`[...document.querySelectorAll('.calc-page button')].find(b=>b.textContent==='Make a versus').click()`); await until(`location.hash.startsWith('#/edit/') && document.querySelector('.stage canvas')`, 30000); await sleep(800)
  want((await clips()).some(c => c.text?.text === 'Mars') && (await run('get_project')).name === 'Versus', 'the duel did not become a versus')
  step('a duel becomes a new versus project')

  // phone
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 780, deviceScaleFactor: 2, mobile: true }); await page('plan'); await sleep(500)
  want(await wide(), 'the page is wider than the phone'); await shot('7-phone')
  await js(`scrollTo(0, document.body.scrollHeight)`); await sleep(300); await shot('8-phone-end')
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
  step('the page fits a phone')

  // nothing saved, and saved by a broken or hostile page
  await seed({ sv_plan: null, sv_teams: null, sv_range: null, sv_saved: null }); await page('teams')
  want(await js(`return !!document.querySelector('.calc-empty') && [...document.querySelectorAll('.calc-empty a')].some(a=>a.href.endsWith('teams.html'))`), 'no empty state with the way to the teams'); await shot('9-empty')
  await seed({ sv_plan: '{"teams":[{"heroes":[{"hero":"<img src=x onerror=alert(1)>"},{"hero":"__proto__"}]}],"steps":[{"pos":{"0-0":["1e999",null]},"arrows":"x"}]}', sv_teams: '[[1,2,3]]', sv_range: '{"list":[{"hero":"kali","at":[0,0],"aim":["a"]}]}', sv_saved: '{"v":1,"list":"x"}' }); await page()
  want(await js(`return !!document.querySelector('.calc-empty')`), 'hostile data was shown as something')
  step('empty and hostile storage')

  if (problems.length) throw new Error(`Page errors:\n${problems.join('\n')}`)
  console.log('PASS')
} catch (e) { console.error('FAIL', e.message, problems); await shot('fail').catch(() => {}); process.exitCode = 1 } finally { await close() }
process.exit()
