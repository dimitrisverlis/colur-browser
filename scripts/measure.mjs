// How heavy the browser is: its memory, what the graphics card has to do for each picture, and how long the window stands still when somebody does
// something. It measures one program after the other, so that a new version can be put beside the last one, or beside the original Firefox of the same
// engine. Everything happens in a profile that is thrown away, and on Windows on a desktop that nobody sees.
// Usage: node scripts/measure.mjs memory|drawing|actions <program> [<program> …]
//        SIZE=3840,2080,2    the window in points of the screen, and how many of them make one of a page (1920,1040,1.25: a usual laptop)
//        PAGE=<address>      another page than the one that this makes itself
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { launch } from '../tests/lib/browser.mjs'
import { site } from '../tests/lib/site.mjs'

const isWindows = process.platform === 'win32'
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const [width, height, scale] = (process.env.SIZE ?? '1920,1040,1.25').split(',').map(Number)

const LINES = Array.from({ length: 160 }, (_, at) => `<p style="border-inline-start: 24px solid hsl(${at * 24} 70% 55%)">${'Some words of a page that somebody scrolls through, with a colour at their side. '.repeat(4)}</p>`).join('')
/** It scrolls by itself while somebody wants that, and counts its pictures. */
const PAGE = `<!doctype html><title>Page</title><style>body { margin: 0; background: #fff; color: #111827; font: 18px/1.5 system-ui } p { margin: 0 0 18px; padding: 6px 18px }</style>${LINES}
<script>let drawn = 0, turn = 0
const move = mine => time => { if (mine !== turn) return; drawn++; scrollTo({ top: (time * 0.6) % (document.documentElement.scrollHeight - innerHeight), behavior: 'instant' }); requestAnimationFrame(move(mine)) }
window.begin = () => requestAnimationFrame(move(++turn)); window.end = () => void turn++; window.count = () => drawn</script>`

/** A browser as somebody has it who does not come for the first time: what a new one fetches and prepares is done. */
async function open(program, settings = {}) {
  const web = await site({ '/': PAGE, '/other': '<!doctype html><title>Other</title><p>Another page.</p>' })
  const browser = await launch({
    program,
    visible: 'hidden',
    settings: {
      'intl.locale.requested': 'en-US',
      'custom.guide.done': true,
      'browser.aboutwelcome.enabled': false,
      'datareporting.policy.dataSubmissionEnabled': false,
      'layout.css.devPixelsPerPx': String(scale),
      // On the desktop that nobody sees the program for the graphics card only opens without its walls.
      ...(isWindows && { 'security.sandbox.gpu.level': 0 }),
      ...settings,
    },
    args: ['--width', String(Math.round(width / scale)), '--height', String(Math.round(height / scale))],
  })
  await wait(2500)
  await browser.goto(process.env.PAGE ?? web.url)
  await browser.chrome(`document.documentElement.removeAttribute('remotecontrol')`)
  return {
    ...browser,
    web,
    async close() {
      await browser.close()
      await web.close()
    },
  }
}

/* ---- Memory */

/** Of each program: what only it has in the memory of the computer, and what it has on the graphics card. A card without a memory of its own takes that
 * from the computer too, so there both count. In megabytes. */
function usageOf(programs) {
  if (!isWindows) return programs.map(({ memory, ...one }) => ({ ...one, own: memory / 2 ** 20, card: 0 }))
  const ask = `$ids = ${programs.map(({ pid }) => pid).join(',')}; $out = @{}; foreach ($id in $ids) { $out["$id"] = @(0, 0) }
    Get-CimInstance Win32_PerfFormattedData_PerfProc_Process -Property IDProcess, WorkingSetPrivate | Where-Object { $ids -contains $_.IDProcess } | ForEach-Object { $out["$($_.IDProcess)"][0] = $_.WorkingSetPrivate / 1MB }
    $seen = Get-Counter '\\GPU Process Memory(*)\\Dedicated Usage', '\\GPU Process Memory(*)\\Shared Usage' -ErrorAction SilentlyContinue
    foreach ($one in $seen.CounterSamples) { if ($one.InstanceName -match 'pid_(\\d+)_' -and $out.ContainsKey($matches[1])) { $out[$matches[1]][1] += $one.CookedValue / 1MB } }
    ConvertTo-Json $out -Compress`
  const numbers = JSON.parse(execFileSync('powershell', ['-NoProfile', '-Command', ask], { encoding: 'utf8', windowsHide: true }))
  return programs.map(one => ({ ...one, own: numbers[one.pid][0], card: numbers[one.pid][1] }))
}

async function memory(program) {
  const browser = await open(program)
  try {
    const look = async name => {
      const all = usageOf(await browser.chrome(`const { pid, memory, children } = await ChromeUtils.requestProcInfo(); return [{ pid, memory, type: 'window' }, ...children.map(({ pid, memory, type }) => ({ pid, memory, type }))]`))
      const sum = (key, type) => Math.round(all.filter(one => !type || one.type === type).reduce((total, one) => total + one[key], 0))
      console.log(`  ${name.padEnd(34)} ${String(sum('own') + sum('card')).padStart(5)} MB   of the computer ${String(sum('own')).padStart(4)} (window ${sum('own', 'window')}), of the card ${String(sum('card')).padStart(4)}`)
    }
    await wait(12_000)
    await look('one page')
    if (!(await browser.chrome(`return Boolean(document.getElementById('open-history'))`))) return
    await browser.chrome(`
      const wait = ms => new Promise(resolve => setTimeout(resolve, ms)), $ = selector => document.querySelector(selector)
      for (const id of ['history', 'settings', 'downloads', 'bookmarks']) { $('#open-' + id).click(); await wait(600); $('#' + id + ' .glass-close').click(); await wait(300) }
      for (let turn = 0; turn < 8; turn++) { $('#rail-brand').click(); await wait(300) }`)
    await look('after windows and the menu')
    await wait(6000)
    await look('six seconds later')
  } finally {
    await browser.close()
  }
}

/* ---- Drawing */

/** What can lie over the page, and how it goes away again. */
const OVER = {
  nothing: ['', ''],
  'a window': [`document.querySelector('#open-history').click()`, `document.querySelector('#history .glass-close').click()`],
  'the search in a page': [`gLazyFindCommand('onFindCommand')`, `document.querySelector('findbar:not([hidden])').close()`],
  'the box': [`document.querySelector('#rail-search').click()`, `gURLBar.view.close(); gURLBar.blur()`],
}

/** The processor plays the graphics card here (WARP), so that the time that it takes is the work of the card. That says nothing about how long a real one needs, but
 * twice as much of it is twice as much for every card, and a weak one is where somebody notices. */
async function drawing(program) {
  const browser = await open(program, isWindows ? { 'layers.d3d11.force-warp': true, 'layout.frame_rate': 60 } : { 'gfx.webrender.software': true, 'layout.frame_rate': 60 })
  const used = () => browser.chrome(`const { cpuTime, children } = await ChromeUtils.requestProcInfo(); return { window: cpuTime / 1e6, card: (children.find(({ type }) => type === 'gpu') ?? { cpuTime }).cpuTime / 1e6 }`)
  try {
    const isOurs = await browser.chrome(`return Boolean(document.getElementById('open-history'))`)
    for (const [name, [come, go]] of Object.entries(OVER).slice(0, isOurs ? undefined : 1)) {
      await browser.chrome(come)
      await wait(700)
      await browser.page('window.begin()')
      await wait(800)
      const [before, first] = [await used(), await browser.page('return window.count()')]
      await wait(3000)
      const [after, last] = [await used(), await browser.page('return window.count()')]
      await browser.page('window.end()')
      await browser.chrome(go)
      const each = part => ((after[part] - before[part]) / Math.max(1, last - first)).toFixed(1).padStart(6)
      console.log(`  a page that moves, over it ${name.padEnd(22)} ${each('card')} ms of the card for each picture, ${each('window')} of the window`)
    }
  } finally {
    await browser.close()
  }
}

/* ---- What somebody does */

const press = selector => `document.querySelector('${selector}').click()`
const key = name => `EventUtils.synthesizeKey('${name}', {}, window)`
const ACTIONS = {
  'a new page': ['BrowserCommands.openTab()', 'gBrowser.removeTab(gBrowser.selectedTab)'],
  'to another page': ['gBrowser.selectedTab = gBrowser.tabs[gBrowser.selectedTab === gBrowser.tabs[0] ? 1 : 0]', ''],
  'the box opens': [press('#rail-search'), ''],
  'a letter in the box': [key('s'), ''],
  'the box closes': [key('KEY_Escape'), key('KEY_Escape')],
  'the settings open': [press('#open-settings'), press('#settings .glass-close')],
  'the menu opens': [press('#rail-brand'), press('#rail-brand')],
}

/** The longest time in which the window can do nothing else, in the middle of several tries. */
async function actions(program) {
  const browser = await open(program)
  try {
    const isOurs = await browser.chrome(`gBrowser.addTrustedTab(args[0] + 'other'); await new Promise(resolve => setTimeout(resolve, 1500)); return Boolean(document.getElementById('open-history'))`, browser.web.url)
    for (const [name, [act, undo]] of Object.entries(ACTIONS).slice(0, isOurs ? undefined : 2)) {
      const all = await browser.chrome(`
        const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
        const EventUtils = { window, parent: window, _EU_Ci: Ci, _EU_Cc: Cc, KeyboardEvent: window.KeyboardEvent, navigator: window.navigator, setTimeout: (...how) => window.setTimeout(...how) }
        Services.scriptloader.loadSubScript('chrome://remote/content/external/EventUtils.js', EventUtils)
        const all = []
        for (let turn = 0; turn < 5; turn++) {
          let last = performance.now(), longest = 0, isOn = true
          const channel = new MessageChannel()
          channel.port1.onmessage = () => { const now = performance.now(); longest = Math.max(longest, now - last); last = now; if (isOn) channel.port2.postMessage(0) }
          channel.port2.postMessage(0)
          ${act}
          await wait(600)
          isOn = false
          all.push(longest)
          ${undo}
          await wait(350)
        }
        return all`)
      console.log(`  ${name.padEnd(22)} ${all.toSorted((a, b) => a - b)[2].toFixed(0).padStart(4)} ms`)
    }
  } finally {
    await browser.close()
  }
}

const WAYS = { memory, drawing, actions }

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [way, ...programs] = process.argv.slice(2)
  if (!Object.hasOwn(WAYS, way) || !programs.length) {
    console.error('Usage: node scripts/measure.mjs memory|drawing|actions <program> [<program> …]')
    process.exit(2)
  }
  console.log(`${way}, ${width} × ${height}, ${scale} points for each`)
  for (const program of programs) {
    console.log(path.resolve(program))
    await WAYS[way](path.resolve(program))
  }
}
