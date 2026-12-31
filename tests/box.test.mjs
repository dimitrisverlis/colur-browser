// The box in the middle of the window, where everything is looked for, with real keys.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { complaints, trial } from './lib/window.mjs'

const HELP = `
  const rows = () => all('#box-list [role=option]').map(row => row.textContent.trim())
  const chosen = () => $('#box-list [aria-selected]')?.textContent.trim() ?? null
  const state = () => document.documentElement.getAttribute('box')
  const home = () => gBrowser.currentURI.spec === 'about:newtab'
  const until = async (test, ms = 4000) => { const end = Date.now() + ms; for (;;) { const value = await test(); if (value || Date.now() > end) return value; await wait(20) } }
  const ask = async words => { await key('k', { accelKey: true }); await wait(300); await key('KEY_Backspace'); await type(words) }
  /** Goes down until this row is chosen. */
  const down = async start => { for (let n = 0; n < 20 && !start.test(chosen() ?? ''); n++) await key('KEY_ArrowDown') }
`

test('the box', { timeout: 120_000 }, async t => {
  const browser = await trial(t, { pages: { '/typed': '<title>Page typed</title>', '/new': '<title>Page new</title>' } })
  const base = browser.web.url
  const look = code => browser.hands(HELP + code, base, base.slice(7))
  const step = (name, code, wanted) => t.test(name, async () => assert.deepEqual(await look(code), wanted))

  await step('Ctrl+K opens it with the other open pages, Escape closes it', `await key('k', { accelKey: true }); await wait(500); const seen = [state(), rows().filter(row => row.includes('Page')).length]; await key('KEY_Escape'); await wait(200); return [...seen, state(), gURLBar.focused]`, ['here', 2, null, false])
  await step('Down and Enter go to an open page', `await key('k', { accelKey: true }); await wait(300); await key('KEY_ArrowDown'); const name = chosen(); await key('KEY_Enter'); await wait(400); return [name.includes(used()), state()]`, [true, null])
  await step('an address and Enter open it here', `const count = tabs().length; await ask(args[1] + 'typed'); await key('KEY_Enter'); await wait(900); return [gBrowser.currentURI.spec === args[0] + 'typed', tabs().length - count, state()]`, [true, 0, null])
  await step('Ctrl+T opens another page with the box on it, and an address opens there', `const count = tabs().length; await key('t', { accelKey: true }); await until(state); const seen = [state(), gURLBar.value, tabs().length - count, home()]; await type(args[1] + 'new'); await key('KEY_Enter'); await wait(900); return [...seen, gBrowser.currentURI.spec === args[0] + 'new', tabs().length - count, state()]`, ['new', '', 1, true, true, 1, null])
  await step('Ctrl+T and Escape leave the home page, and the keyboard is on it', `const count = tabs().length; await key('t', { accelKey: true }); await until(state); await key('KEY_Escape'); await wait(200); return [tabs().length - count, state(), home(), document.activeElement === gBrowser.selectedBrowser]`, [1, null, true, true])
  await step('the button, the menu, a double click beside the pages and the line of a page do the same', `
    const seen = [], opened = async (name, open) => {
      const count = tabs().length; await open(); await until(() => state() === 'new'); await wait(150)
      // It lies on the field of the page, and does not jump there from somewhere else.
      const { left, top } = box(gURLBar), at = [left, top]; await wait(300); const later = box(gURLBar)
      seen.push([name, tabs().length - count, state(), gURLBar.focused, home(), Math.abs(at[0] - later.left) + Math.abs(at[1] - later.top) < 1])
      gBrowser.removeTab(gBrowser.selectedTab); await wait(150)
    }
    await opened('button', () => press('.rail-heading .glass-control'))
    await opened('menu', async () => { await press('#rail-brand'); await wait(200); await press('#menu .tiles button') })
    await opened('beside', async () => { const { left, right, bottom } = box(tabs().at(-1)), at = [(left + right) / 2, bottom + 40]; for (const clickCount of [1, 2]) hands.synthesizeMouseAtPoint(...at, { clickCount }, window) })
    await opened('line', () => gBrowser.addAdjacentNewTab(tabs()[0]))
    return seen`, ['button', 'menu', 'beside', 'line'].map(name => [name, 1, 'new', true, true, true]))
  await step('whoever writes at once loses no letter', `
    const seen = []
    for (const late of [0, 25, 90]) {
      hands.synthesizeKey('t', { accelKey: true }, window); if (late) await wait(late)
      for (const letter of 'qw') hands.synthesizeKey(letter, {}, window)
      await wait(600); seen.push([gURLBar.value, Boolean(state()), home()]); await key('KEY_Escape'); gBrowser.removeTab(gBrowser.selectedTab); await wait(150)
    }
    return seen`, Array(3).fill(['qw', true, true]))
  await step('an open page that is chosen there takes the place of the new one', `const count = tabs().length, name = used(); await key('t', { accelKey: true }); await until(() => $('.box-card')); await wait(200); await press($('.box-card')); await wait(300); return [tabs().length - count, used() === name, state()]`, [0, true, null])
  await step('in a private window too, and only in the window where somebody wanted it', `const next = OpenBrowserWindow({ private: true }); await new Promise(resolve => next.addEventListener('load', resolve, { once: true })); await next.delayedStartupPromise; await wait(500); next.BrowserCommands.openTab(); const there = () => next.document.documentElement.getAttribute('box'); await until(() => there() === 'new'); const seen = [there(), next.gBrowser.tabs.length, next.gBrowser.currentURI.spec, state()]; next.close(); await wait(400); window.focus(); await wait(200); return seen`, ['new', 2, 'about:privatebrowsing', null])
  await step('whoever goes elsewhere before it has come does not get it there', `const first = gBrowser.selectedTab; BrowserCommands.openTab(); gBrowser.selectedTab = first; await wait(900); const seen = state(); gBrowser.removeTab(tabs().at(-1)); await wait(150); return seen`, null)
  await step('on a slow computer Enter right behind the last letter is still about all of the words', `
    const { receiveResults } = gURLBar.controller, { _loadURL } = gURLBar, seen = []
    gURLBar._loadURL = (url, event, where) => seen.push(new URL(url).searchParams.get('q'))
    // What it has found for the first letter is there at once, and everything else takes longer than the engine waits.
    gURLBar.controller.receiveResults = function (context) { const tell = () => receiveResults.call(this, context); context.searchString.length > 1 ? setTimeout(tell, 1500) : tell() }
    await key('k', { accelKey: true }); await wait(300); await key('KEY_Backspace'); await type('l'); for (const letter of 'arge grey seals') hands.synthesizeKey(letter, {}, window); await wait(500); await key('KEY_Enter')
    await until(() => seen.length); Object.assign(gURLBar.controller, { receiveResults }); gURLBar._loadURL = _loadURL; await wait(1600); await key('KEY_Escape'); await key('KEY_Escape'); return seen`, ['large grey seals'])
  await step('a setting changes in it with Enter, and it stays open', `await ask('light'); await down(/^Light or dark/); await key('KEY_Enter'); await wait(500); const seen = [Services.prefs.getIntPref('ui.systemUsesDarkTheme', -1), state()]; await key('KEY_Escape'); Services.prefs.clearUserPref('ui.systemUsesDarkTheme'); return seen`, [0, 'here'])
  await step('a window opens by its name', `await ask('downloa'); await down(/^Downloads/); await key('KEY_Enter'); await wait(400); const seen = [Boolean($('#downloads')), state()]; $('#downloads .glass-close').click(); return seen`, [true, null])
  await step('whoever asks for the memory finds which page takes how much', `await ask('memory'); await down(/^What slows the browser down/); await key('KEY_Enter'); await until(() => gBrowser.currentURI.spec === 'about:processes'); await wait(300); const seen = [gBrowser.currentURI.spec, state()]; gBrowser.removeTab(gBrowser.selectedTab); await wait(200); return seen`, ['about:processes', null])
  await step('Greek letters typed by mistake', `await ask('φαψεβο'); await wait(500); const found = rows().some(row => /facebook\\.com/.test(row)); await key('KEY_Escape'); return found`, true)
  await step('a name written by ear', `await ask('σκρουτ'); await wait(500); const found = rows().some(row => /skroutz\\.gr/.test(row)); await key('KEY_Escape'); return found`, true)
  await step('a press on the picture of an open page', `await press('#rail-search'); await wait(300); const name = $('.box-card .card-name').textContent; await press($('.box-card')); await wait(300); return [name === used(), state()]`, [true, null])
  await step('a page is closed from its picture, and the box stays', `const count = tabs().length; await press('#rail-search'); await wait(300); $('.box-card .box-remove').click(); await wait(300); const seen = state(); await key('KEY_Escape'); return [tabs().length - count, seen]`, [-1, 'here'])
  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})

// A search engine often suggests the same number, and that would look right too. So only our own line counts here, and nobody is asked for suggestions.
test('sums', { timeout: 60_000 }, async t => {
  // It copies something, and windows on the desktop that nobody sees share the clipboard with whoever works here.
  const browser = await trial(t, { visible: false, settings: { 'browser.search.suggest.enabled': false } })
  const OURS = `const ours = () => rows().filter(row => row.startsWith('=')), leave = async () => { await key('KEY_Escape'); await key('KEY_Escape') };`
  const step = (name, code, wanted) => t.test(name, async () => assert.deepEqual(await browser.hands(HELP + OURS + code), wanted))
  const sum = number => `= ${number}Copy the result`

  await step(
    'the line says what comes out',
    `const seen = []; for (const words of ['12*12+6', '12*7', '10/4', '2+3*4', '(2+3)*4']) { await ask(words); await until(() => ours().length); seen.push(...ours()); await leave() } return seen`,
    [150, 84, 2.5, 14, 20].map(sum),
  )
  await step('it changes while somebody goes on typing', `await ask('12*1'); const seen = ours(); await type('2'); seen.push(...ours()); await leave(); return seen`, [12, 144].map(sum))
  await step('what nobody can calculate has no line', `await ask('10/0'); await wait(300); const seen = ours(); await leave(); return seen`, [])
  await step(
    'Enter on it copies the number alone, and says so',
    `await ask('12*12+6'); await down(/^= /); await key('KEY_Enter'); await wait(400)
     const parcel = Cc['@mozilla.org/widget/transferable;1'].createInstance(Ci.nsITransferable), found = {}; parcel.init(null); parcel.addDataFlavor('text/plain')
     Services.clipboard.getData(parcel, Ci.nsIClipboard.kGlobalClipboard, window.browsingContext.currentWindowContext); parcel.getTransferData('text/plain', found)
     return [found.value.QueryInterface(Ci.nsISupportsString).data, $('#toast:not([hidden])')?.textContent.trim(), state()]`,
    ['150', 'The result was copied', null],
  )
  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})
