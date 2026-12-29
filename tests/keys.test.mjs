// The keys are those of Chrome: https://support.google.com/chrome/answer/157179
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { complaints, trial } from './lib/window.mjs'

const [ctrl, alt, shift] = [{ accelKey: true }, { altKey: true }, { shiftKey: true }]
const [ctrlShift, altShift] = [{ ...ctrl, ...shift }, { ...alt, ...shift }]

/** Each key of Chrome, and what of ours or of the engine has to hear of it. What is not a key of the window itself stands in the tests below. */
const ALL = [
  ['New window', 'n', ctrl, 'cmd_newNavigator'],
  ['Private window', 'N', ctrlShift, 'Tools:PrivateBrowsing'],
  ['New page', 't', ctrl, 'cmd_newNavigatorTabNoEvent'],
  ['Open again what was closed', 'T', ctrlShift, 'History:RestoreLastClosedTabOrWindowOrSession'],
  ['The first page', '1', ctrl, 'key_selectTab1'],
  ['The eighth page', '8', ctrl, 'key_selectTab8'],
  ['The last page', '9', ctrl, 'key_selectLastTab'],
  ['Home', 'KEY_Home', alt, 'goHome'],
  ['Back', 'KEY_ArrowLeft', alt, 'Browser:Back'],
  ['Forward', 'KEY_ArrowRight', alt, 'Browser:Forward'],
  ['Close the page', 'w', ctrl, 'cmd_close'],
  ['Close the window', 'W', ctrlShift, 'cmd_closeWindow'],
  ['The whole screen', 'KEY_F11', {}, 'View:FullScreen'],
  ['The menu', 'f', alt, 'key_menu'],
  ['The menu too', 'e', alt, 'key_menu2'],
  ['The favourites bar', 'B', ctrlShift, 'viewBookmarksToolbarKb'],
  ['All favourites', 'O', ctrlShift, 'Browser:ShowAllBookmarks'],
  ['History', 'h', ctrl, 'key_gotoHistory'],
  ['Downloads', 'j', ctrl, 'Tools:Downloads'],
  ['What takes how much', 'KEY_Escape', shift, 'View:AboutProcesses'],
  ['The bar', 'T', altShift, 'key_bar'],
  ['Find', 'f', ctrl, 'cmd_find'],
  ['Find on', 'KEY_F3', {}, 'cmd_findAgain'],
  ['Find on too', 'g', ctrl, 'cmd_findAgain'],
  ['Find backwards', 'G', ctrlShift, 'cmd_findPrevious'],
  ['Clear the history', 'KEY_Delete', ctrlShift, 'Tools:Sanitize'],
  ['Help', 'KEY_F1', {}, 'key_help'],
  ['Who is there', 'M', ctrlShift, 'key_people'],
  ['Report a problem', 'I', altShift, 'key_report'],
  ['What waits for an answer', 'A', altShift, 'key_waiting'],
  ['Two pages beside each other', 'N', altShift, 'key_beside'],
  // Chrome has nothing like it.
  ['Only the page', 'H', altShift, 'key_only'],
  ['Search among the open pages', 'A', ctrlShift, 'key_openPages'],
  ['The address', 'l', ctrl, 'Browser:OpenLocation'],
  ['The address too', 'd', alt, 'Browser:OpenLocation'],
  ['Search', 'k', ctrl, 'Tools:Search'],
  ['Search too', 'e', ctrl, 'Tools:Search'],
  ['Print', 'p', ctrl, 'cmd_print'],
  ['Print with the window of Windows', 'P', ctrlShift, 'key_printBySystem'],
  ['Save the page', 's', ctrl, 'Browser:SavePage'],
  ['Load again', 'KEY_F5', {}, 'Browser:Reload'],
  ['Load again too', 'r', ctrl, 'Browser:Reload'],
  ['Load everything anew', 'KEY_F5', shift, 'Browser:ReloadSkipCache'],
  ['Load everything anew too', 'R', ctrlShift, 'Browser:ReloadSkipCache'],
  ['Load everything anew as well', 'KEY_F5', ctrl, 'Browser:ReloadSkipCache'],
  ['Open a file', 'o', ctrl, 'Browser:OpenFile'],
  ['What the page is made of', 'u', ctrl, 'View:PageSource'],
  ['Keep this page', 'd', ctrl, 'Browser:AddBookmarkAs'],
  ['Keep all pages', 'D', ctrlShift, 'bookmarkAllTabsKb'],
  ['Larger', '+', ctrl, 'cmd_fullZoomEnlarge'],
  ['Smaller', '-', ctrl, 'cmd_fullZoomReduce'],
  ['As large as before', '0', ctrl, 'cmd_fullZoomReset'],
  ['The tools', 'I', ctrlShift, 'key_toggleToolbox'],
  ['The tools too', 'KEY_F12', {}, 'key_toggleToolboxF12'],
  ['The console', 'J', ctrlShift, 'key_consoleAsInChrome'],
  ['Look at a part of the page', 'C', ctrlShift, 'key_inspector'],
]

/** On a Mac Chrome has other keys for these, and ours follow the same rule: no letter together with the option key alone, because that writes a sign. What is
 * null there Chrome has not on a Mac either. */
const [ctrlAlt, control] = [{ ...ctrl, ...alt }, { ctrlKey: true, ...alt }]
const ON_MAC = {
  'Home': ['H', ctrlShift],
  'Back': ['[', ctrl],
  'Forward': [']', ctrl],
  'The whole screen': ['f', { ...ctrl, ctrlKey: true }],
  'The menu': null,
  'The menu too': null,
  'All favourites': ['b', ctrlAlt],
  'History': ['y', ctrl],
  'Downloads': ['l', ctrlAlt],
  'The bar': ['t', control],
  'Clear the history': ['KEY_Backspace', ctrlShift],
  'Report a problem': ['i', control],
  'What waits for an answer': ['a', control],
  'Two pages beside each other': ['n', control],
  'Only the page': ['h', control],
  'The address too': null,
  'Search too': ['f', ctrlAlt],
  'Print with the window of Windows': ['p', ctrlAlt],
  'Load everything anew': null,
  'Load everything anew as well': null,
  'The tools': ['i', ctrlAlt],
  'The console': ['j', ctrlAlt],
  'Look at a part of the page': ['c', ctrlAlt],
}
const isMac = process.platform === 'darwin'
/** What goes together with our own letters, as code. */
const OURS = isMac ? '{ ctrlKey: true, altKey: true }' : '{ altKey: true, shiftKey: true }'
const KEYS = isMac ? ALL.filter(([name]) => ON_MAC[name] !== null).map(([name, letter, how, id]) => [name, ...(ON_MAC[name] ?? [letter, how]), id]) : ALL

test('the keys of Chrome', { timeout: 110_000 }, async t => {
  const browser = await trial(t, { settings: { 'custom.report.address': 'http://127.0.0.1:9/' } })
  const { hands } = browser
  const step = (name, code, expected, { skip } = {}) => t.test(name, { skip }, async () => assert.deepEqual(await hands(`const until = async test => { for (let n = 0; n < 80; n++) { const value = await test(); if (value) return value; await wait(50) } return false }; ${code}`), expected))

  await t.test('each of them does what it does there', async () => {
    const heard = await hands(
      `await delayedStartupPromise; await wait(500)
       let last = []
       // Whoever hears of a key out here comes before everybody else, and keeps them from doing it.
       const hear = event => { last.push(event.target.id); event.stopImmediatePropagation(); event.preventDefault() }
       window.windowRoot.addEventListener('command', hear, true)
       // There is nowhere to go back or on to, and the page is as large as it was.
       for (const id of ['Browser:Back', 'Browser:Forward', 'cmd_fullZoomReset']) document.getElementById(id).removeAttribute('disabled')
       const found = []
       for (const [name, letter, how] of args[0]) { last = []; gBrowser.selectedBrowser.focus(); await key(letter, how); for (let n = 0; n < 20 && !last.length; n++) await wait(20); found.push([name, last.join()]) }
       window.windowRoot.removeEventListener('command', hear, true)
       return found`,
      KEYS,
    )
    assert.deepEqual(heard, KEYS.map(([name, , , id]) => [name, id]))
  })

  await step(
    'no key opens the whole browser anew without a question, as Mozilla has it for itself (patches/helpers.patch)',
    `const { commands, keys } = Object.groupBy(document.querySelectorAll('command[id*="estart"], key[id*="estart"], key[command*="estart"]'), one => one.localName + 's'); return [commands, keys].map(all => (all ?? []).map(one => one.id))`,
    [[], []],
  )

  await step(
    'Ctrl Shift N opens a private window, and the old key of Firefox does not',
    `const { PrivateBrowsingUtils } = ChromeUtils.importESModule('resource://gre/modules/PrivateBrowsingUtils.sys.mjs')
     const windows = () => [...Services.wm.getEnumerator('navigator:browser')], count = windows().length
     await key('N', { accelKey: true, shiftKey: true }); await until(() => windows().length > count)
     const fresh = windows().find(one => one !== window); await fresh?.delayedStartupPromise
     const isPrivate = Boolean(fresh) && PrivateBrowsingUtils.isWindowPrivate(fresh)
     fresh?.close(); await until(() => windows().length === count); window.focus(); await wait(300)
     return [isPrivate, windows().length === count]`,
    [true, true],
  )

  await step(
    'Alt F opens the menu, Escape closes it, and X after it closes the browser',
    `let left = 0; const { goQuitApplication: before } = window; window.goQuitApplication = () => left++
     gBrowser.selectedBrowser.focus(); await key('f', { altKey: true }); const isOpen = Boolean(await until(() => $('#menu')))
     const bar = document.getElementById('toolbar-menubar'), isTheirs = Boolean(bar?.checkVisibility() && !bar.hasAttribute('inactive'))
     await key('KEY_Escape'); await wait(200); const isClosed = !$('#menu')
     await key('x'); const quiet = left
     await key('f', { altKey: true }); await until(() => $('#menu')); await key('x'); await wait(200)
     const seen = { isOpen, isTheirs, isClosed, quiet, left, isGone: !$('#menu') }; window.goQuitApplication = before; return seen`,
    { isOpen: true, isTheirs: false, isClosed: true, quiet: 0, left: 1, isGone: true },
    { skip: isMac && 'A Mac has its own menu for this, at the top of the screen' },
  )

  await step('F1 leads to the help', `await key('KEY_F1'); await until(() => $('#settings')); const seen = $('#settings .set-nav [aria-selected="true"]')?.dataset.section; $('#settings .glass-close').click(); await wait(200); return seen`, 'help')
  await step('a problem can be reported', `await key('I', ${OURS}); const seen = Boolean(await until(() => $('#report'))); $('#report .glass-close').click(); await wait(200); return seen`, true)
  await step('the box begins with the open pages', `await key('A', { accelKey: true, shiftKey: true }); await until(() => document.documentElement.getAttribute('box')); await wait(500); const seen = $('#urlbar').textContent.includes('Page two'); await key('KEY_Escape'); await wait(200); return seen`, true)
  await step('two pages stand beside each other, and the same key ends it', `gBrowser.selectedTab = tabs()[1]; await wait(200); gBrowser.selectedTab = tabs()[0]; await wait(200); await key('N', ${OURS}); await wait(400); const both = shapes(); await key('N', ${OURS}); await wait(400); return [both, shapes()]`, ['left full full', 'full full full'])
  await step('the keyboard goes to the bar, and back to the page', `gBrowser.selectedBrowser.focus(); await key('T', ${OURS}); await wait(150); const inBar = Boolean(document.activeElement.closest('#nav-bar')); await key('KEY_F6', { accelKey: true }); await wait(150); return [inBar, document.activeElement === gBrowser.selectedBrowser]`, [true, true])
  await step('the keyboard goes to what waits for an answer', `const { say } = await import('chrome://custom/content/toast.mjs'); say('Something', { undo() {} }); await wait(200); await key('A', ${OURS}); await wait(150); const seen = Boolean(document.activeElement.closest('#toast')); await key('KEY_Escape'); await wait(150); return seen`, true)
  await step(
    'Ctrl Shift P prints with the window of the system, and Ctrl P with ours',
    `const seen = [], { handleSystemPrintDialog, _openTabModalPrint } = PrintUtils
     PrintUtils.handleSystemPrintDialog = async () => (seen.push('system'), false); PrintUtils._openTabModalPrint = () => seen.push('ours')
     gBrowser.selectedBrowser.focus(); await key('P', ${isMac ? '{ accelKey: true, altKey: true }' : '{ accelKey: true, shiftKey: true }'}); await until(() => seen.length === 1); await key('p', { accelKey: true }); await until(() => seen.length === 2)
     Object.assign(PrintUtils, { handleSystemPrintDialog, _openTabModalPrint }); return [seen, Services.prefs.prefHasUserValue('print.prefer_system_dialog')]`,
    [['system', 'ours'], false],
  )
  await step('Alt and a press on a link fetches it', `const { BrowserUtils } = ChromeUtils.importESModule('resource://gre/modules/BrowserUtils.sys.mjs'); return BrowserUtils.whereToOpenLink({ altKey: true, button: 0 }, false, false)`, 'save')
  await step('pages are changed with Ctrl Tab and Ctrl Page Down, and closed with Ctrl F4', `gBrowser.selectedTab = tabs()[0]; const at = () => tabs().indexOf(gBrowser.selectedTab), seen = []; await key('KEY_Tab', { ctrlKey: true }); seen.push(at()); await key('KEY_PageDown', { ctrlKey: true }); seen.push(at()); await key('KEY_Tab', { ctrlKey: true, shiftKey: true }); seen.push(at()); await key('KEY_PageUp', { ctrlKey: true }); seen.push(at()); gBrowser.selectedTab = tabs()[2]; const count = tabs().length; await key(${isMac ? "'w', { accelKey: true }" : "'KEY_F4', { ctrlKey: true }"}); await until(() => tabs().length < count); return [...seen, count - tabs().length]`, [1, 2, 1, 0, 1])
  await step(
    'in the box Ctrl makes a whole address, Alt opens another page, and Shift another window',
    `const seen = [], { _loadURL } = gURLBar; gURLBar._loadURL = (url, event, where) => seen.push([String(url), where])
     for (const [words, how] of [['example', { ctrlKey: true }], ['example', { ctrlKey: true, shiftKey: true }], ['a.test', { altKey: true }], ['a.test', { shiftKey: true }]]) { gBrowser.selectedBrowser.focus(); await key('l', { accelKey: true }); await wait(200); await type(words); await key('KEY_Enter', how); await wait(400); await key('KEY_Escape'); await wait(100) }
     gURLBar._loadURL = _loadURL; return seen`,
    [['https://www.example.com/', 'current'], ['https://www.example.com/', 'window'], ['http://a.test/', 'tab'], ['http://a.test/', 'window']],
  )
  await step(
    'Shift Delete forgets a page that is suggested, and nothing else',
    `const { PlacesUtils } = ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs')
     await PlacesUtils.history.insertMany(['one', 'two'].map(name => ({ url: 'https://zebra.test/' + name, title: 'Zebra ' + name, visits: [{}, {}] })))
     const kept = async () => (await Promise.all(['one', 'two'].map(name => PlacesUtils.history.fetch('https://zebra.test/' + name)))).filter(Boolean).length
     const chosen = () => $('#box-list [aria-selected="true"]')?.textContent ?? ''
     gBrowser.selectedBrowser.focus(); await key('l', { accelKey: true }); await wait(200); await type('zebra'); await until(() => $('#urlbar').textContent.includes('Zebra two'))
     await key('KEY_Delete', { shiftKey: true }); const first = await kept()
     for (let n = 0; n < 8 && !chosen().includes('Zebra '); n++) await key('KEY_ArrowDown')
     const [name] = /Zebra (one|two)/.exec(chosen()) ?? []; await key('KEY_Delete', { shiftKey: true }); await until(async () => (await kept()) === 1); const after = chosen()
     await key('KEY_Escape'); await wait(150); return [first, await kept(), Boolean(name) && !after.includes(name)]`,
    [2, 1, true],
  )
  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})
