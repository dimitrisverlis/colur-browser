// Our window on the hidden desktop, with a few pages of a small website open, and with a mouse and a keyboard that
// do what a person's do. The code of a test runs in the window itself and can use everything in HANDS.
import { launch } from './browser.mjs'
import { site } from './site.mjs'

/** How many times longer a test waits on a computer that is known to be slow (PATIENCE). */
export const patience = Number(process.env.PATIENCE) || 1

/** What the code of a test can use in the window. */
export const HANDS = `
  const hands = { window, parent: window, _EU_Ci: Ci, _EU_Cc: Cc, KeyboardEvent: window.KeyboardEvent, navigator: window.navigator, setTimeout: (...how) => window.setTimeout(...how) }
  Services.scriptloader.loadSubScript('chrome://remote/content/external/EventUtils.js', hands)
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms * ${patience}))
  const $ = selector => document.querySelector(selector)
  const all = selector => [...document.querySelectorAll(selector)]
  const middle = element => { const r = element.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2] }
  const box = element => { const r = element.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height } }
  const mouse = (type, [x, y], more = {}) => hands.synthesizeMouseAtPoint(x, y, { type, ...more }, window)
  /** Presses something, or a point of the window. */
  const press = async (target, more = {}) => {
    const at = Array.isArray(target) ? target : middle(typeof target === 'string' ? $(target) : target)
    mouse('mousemove', at)
    mouse('mousedown', at, more)
    if (more.button === 2) mouse('contextmenu', at, more)
    mouse('mouseup', at, more)
    await wait(260)
  }
  const drag = async (from, to, steps = 10) => {
    mouse('mousemove', from)
    mouse('mousedown', from)
    for (let step = 1; step <= steps; step++) {
      mouse('mousemove', [from[0] + ((to[0] - from[0]) * step) / steps, from[1] + ((to[1] - from[1]) * step) / steps])
      await wait(16)
    }
    mouse('mouseup', to)
    await wait(260)
  }
  const key = async (name, more = {}) => { hands.synthesizeKey(name, more, window); await wait(60) }
  const type = async words => { for (const letter of words) hands.synthesizeKey(letter, {}, window); await wait(700) }
  const tabs = () => gBrowser.tabs
  const panel = tab => document.getElementById(tab.linkedPanel)
  const shape = tab => (tab.hasAttribute('floats') ? (panel(tab).getAttribute('zone') ?? 'window') : 'full')
  const shapes = () => tabs().map(shape).join(' ')
  const used = () => gBrowser.selectedTab.label
  /** The list of lines that is open now, and a way to choose one of them by its picture. */
  const list = () => all('menupopup').filter(one => one.state === 'open').at(-1)
  const choose = async picture => {
    const line = [...list().querySelectorAll('menuitem')].find(one => one.style.getPropertyValue('--menuitem-icon').includes('/' + picture + '.svg'))
    if (!line) throw new Error('No line with the picture ' + picture)
    list().activateItem(line)
    await wait(300)
  }
  // On the desktop that nobody sees Windows does not always bring the next window to the front when one has closed. One that was put away on
  // purpose would come back by this on Linux and on a Mac.
  if (!Services.focus.activeWindow && window.windowState !== window.STATE_MINIMIZED) { window.focus(); await wait(50) }
`

const page = name => `<!doctype html><title>Page ${name}</title><h1>Hello</h1><p>Some words to find on this page ${name}.</p>`

/** The same tests with the window arranged otherwise: LAYOUT=side node --test … (layout.mjs). Not every test means that one. */
const { LAYOUT = '' } = process.env

/** Opens it with three pages, "Page one" in use. It is closed and its data deleted when the test is over. With the `profile` and the `web` of an
 * earlier one, which has ended, it goes on where that was and opens nothing by itself. */
export async function trial(t, { settings = {}, pages = {}, args = [], web: known, ...options } = {}) {
  const web = known ?? await site({ '/': page('one'), '/two': page('two'), '/three': page('three'), ...pages })
  const browser = await launch({
    visible: 'hidden',
    settings: { 'intl.locale.requested': 'en-US', 'custom.guide.done': true, 'ui.prefersReducedMotion': 1, ...(LAYOUT && { 'custom.layout': LAYOUT }), ...settings },
    args: ['--width', '1320', '--height', '860', ...args],
    ...options,
  })
  t.after(async () => {
    try {
      await browser.close()
    } finally {
      if (!known) await web.close()
    }
  })
  // The engine does not always take the size of the window off the line before it looks for addresses there. Then it opens the number.
  await browser.chrome(`
    const { selectedBrowser: page } = gBrowser
    if (!/1320|0\\.0\\.5\\.40/.test([page.currentURI.spec, page.userTypedValue, page.webProgress.documentRequest?.name].join(' '))) return
    window.resizeTo(1320, 860); page.stop(); page.fixupAndLoadURIString('about:blank', { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() })
    await new Promise(resolve => setTimeout(resolve, 800))`)
  const hands = (code, ...args) => browser.chrome(HANDS + code, ...args)
  if (known) return { ...browser, web, hands }
  await browser.goto(web.url)
  await hands(
    `document.documentElement.removeAttribute('remotecontrol')
     for (const name of ['two', 'three']) gBrowser.addTrustedTab(args[0] + name)
     while (tabs().some(tab => !tab.label.startsWith('Page'))) await wait(50)
     gBrowser.selectedBrowser.focus()`,
    web.url,
  )
  return { ...browser, web, hands }
}

// A page that is left before its letters have arrived stops loading them (NS_BINDING_ABORTED), and one that is left while it is still being drawn
// has its script stopped (ProcessHangMonitor.cpp). Nothing is wrong then.
// An error page can also be left before its parts have come: at its start the engine sometimes takes the size of the window for an address (trial).
const LEFT_EARLY = ['status=2152398850', 'Script terminated by timeout', 'Loading failed for the module with source “chrome://custom/content/error-']

/** What our own code complained about. Nothing is what it should be. For extensions out of Chrome's store the engine writes down
 * every refusal that is meant to be so, with the names of our modules in it (webstore-*). */
export const complaints = async browser => {
  const all = await browser.chrome(`return Services.console.getMessageArray().map(one => one.message ?? String(one)).filter(one => /\\/custom\\/content\\/|resource:\\/\\/custom\\/(?!webstore-)/.test(one)).map(one => one.slice(0, 400))`)
  return all.filter(one => !LEFT_EARLY.some(words => one.includes(words)))
}
