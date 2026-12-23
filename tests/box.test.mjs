// The box in the middle of the window, where everything is looked for, with real keys.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { complaints, trial } from './lib/window.mjs'

const HELP = `
  const rows = () => all('#box-list [role=option]').map(row => row.textContent.trim())
  const chosen = () => $('#box-list [aria-selected]')?.textContent.trim() ?? null
  const state = () => document.documentElement.getAttribute('box')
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
  await step('Ctrl+T, an address and Enter open another page', `const count = tabs().length; await key('t', { accelKey: true }); await wait(300); const seen = [state(), gURLBar.value]; await type(args[1] + 'new'); await key('KEY_Enter'); await wait(900); return [...seen, gBrowser.currentURI.spec === args[0] + 'new', tabs().length - count, state()]`, ['new', '', true, 1, null])
  await step('Ctrl+T and Escape leave no empty page behind', `const count = tabs().length; await key('t', { accelKey: true }); await wait(300); await key('KEY_Escape'); await wait(200); return [tabs().length - count, state()]`, [0, null])
  await step('a setting changes in it with Enter, and it stays open', `await ask('light'); await down(/^Colours/); await key('KEY_Enter'); await wait(500); const seen = [Services.prefs.getIntPref('ui.systemUsesDarkTheme', -1), state()]; await key('KEY_Escape'); Services.prefs.clearUserPref('ui.systemUsesDarkTheme'); return seen`, [0, 'here'])
  await step('a window opens by its name', `await ask('downloa'); await down(/^Downloads/); await key('KEY_Enter'); await wait(400); const seen = [Boolean($('#downloads')), state()]; $('#downloads .glass-close').click(); return seen`, [true, null])
  await step('it can calculate', `await ask('12*12+6'); const found = rows().some(row => /= 150/.test(row)); await key('KEY_Escape'); return found`, true)
  await step('Greek letters typed by mistake', `await ask('φαψεβο'); await wait(500); const found = rows().some(row => /facebook\\.com/.test(row)); await key('KEY_Escape'); return found`, true)
  await step('a name written by ear', `await ask('σκρουτ'); await wait(500); const found = rows().some(row => /skroutz\\.gr/.test(row)); await key('KEY_Escape'); return found`, true)
  await step('a press on the picture of an open page', `await press('#rail-search'); await wait(300); const name = $('.box-card .card-name').textContent; await press($('.box-card')); await wait(300); return [name === used(), state()]`, [true, null])
  await step('a page is closed from its picture, and the box stays', `const count = tabs().length; await press('#rail-search'); await wait(300); $('.box-card .box-remove').click(); await wait(300); const seen = state(); await key('KEY_Escape'); return [tabs().length - count, seen]`, [-1, 'here'])
  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})
