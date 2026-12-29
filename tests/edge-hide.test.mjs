// Edges that wait for the mouse, with the whole window for the page meanwhile, and the small bar that lies over the page.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { complaints, trial } from './lib/window.mjs'

const isMac = process.platform === 'darwin'
/** On a Mac the bars stay beside the page on the whole screen, except for whoever wants them to leave as everywhere else. */
const LEAVE = { 'browser.fullscreen.autohide': true }

const HELP = `
  const { prefs } = Services
  /** One of our own keys. */
  const ours = letter => key(letter, ${isMac ? '{ ctrlKey: true, altKey: true }' : '{ altKey: true, shiftKey: true }'})
  const until = async (test, ms = 4000) => { const end = Date.now() + ms; for (;;) { const value = await test(); if (value || Date.now() > end) return value; await wait(30) } }
  const lay = async (edges, more = {}) => {
    const lines = words => (Array.isArray(words) ? words : [words]).map(line => line.split(' '))
    prefs.setStringPref('custom.layout', typeof edges === 'string' ? edges : JSON.stringify({ edges: Object.fromEntries(Object.entries(edges).map(([edge, words]) => [edge, lines(words)])), ...more }))
    await wait(500)
  }
  const host = edge => all('[data-edge="' + edge + '"]').find(one => !one.hidden && one.checkVisibility())
  const page = () => box(gBrowser.selectedBrowser)
  /** Whether the page has all of the window, up to the line around it. */
  const isWhole = () => { const { left, top, right, bottom } = page(); return left < 2 && top < 2 && right > innerWidth - 2 && bottom > innerHeight - 2 }
  const isThere = edge => !host(edge).hasAttribute('gone')
  const isOutside = edge => { const { left, top, right, bottom } = box(host(edge)); return right <= 1 || bottom <= 1 || left >= innerWidth - 1 || top >= innerHeight - 1 }
  const inThePage = () => mouse('mousemove', [innerWidth / 2, innerHeight / 2])
  const away = async edge => { inThePage(); await until(() => !isThere(edge)); await wait(250); return isOutside(edge) }
  const sign = () => ($('#whose').checkVisibility() ? $('#whose').textContent : null)
  const ALL = { top: 'menu clock', bar: 'back address controls', left: 'pages', right: ['downloads', 'history'], bottom: 'settings addons' }
`

async function begin(t, settings = {}) {
  const browser = await trial(t, { settings: { 'sidebar.verticalTabs': true, ...LEAVE, ...settings } })
  return { ...browser, run: (code, ...args) => browser.hands(HELP + code, ...args) }
}

test('edges that wait for the mouse', { timeout: 200_000 }, async t => {
  const browser = await begin(t)
  const { run } = browser

  await t.test('the page has all of the window, and each edge comes when the mouse goes there', async () => {
    const seen = await run(`
      inThePage(); await lay(ALL, { hides: ['top', 'bar', 'left', 'right', 'bottom'] }); await until(() => !isThere('bottom'))
      const said = { whole: isWhole(), away: ['top', 'bar', 'left', 'right', 'bottom'].map(isOutside) }
      const spots = { left: [2, 400], right: [innerWidth - 3, 400], bottom: [600, innerHeight - 3], bar: [600, 12] }
      said.came = []
      for (const [edge, spot] of Object.entries(spots)) {
        mouse('mousemove', spot); await until(() => isThere(edge)); await wait(250)
        said.came.push(edge + (isThere(edge) && !isOutside(edge) && isWhole() ? '' : ' did not come') + (await away(edge) ? '' : ' did not go'))
      }
      return said`)
    assert.deepEqual(seen, { whole: true, away: [true, true, true, true, true], came: ['left', 'right', 'bottom', 'bar'] })
  })

  await t.test('the bar and what lies above it come together, one below the other', async () => {
    const seen = await run(`
      mouse('mousemove', [600, 12]); await until(() => isThere('bar')); await wait(250)
      const [top, bar] = [box(host('top')), box(host('bar'))]; await away('bar')
      return { top: Math.round(top.top) < 2, below: Math.abs(bar.top - top.bottom) < 2, gone: [isThere('top'), isThere('bar')] }`)
    assert.deepEqual(seen, { top: true, below: true, gone: [false, false] })
  })

  await t.test('whoever only passes by brings nothing, and one stays while it is used', async () => {
    const seen = await run(`
      const said = []
      mouse('mousemove', [2, 400]); await wait(20); inThePage(); await wait(400); said.push(isThere('left'))
      mouse('mousemove', [2, 400]); await until(() => isThere('left')); await wait(200)
      // A list that has come out of it.
      await press(tabs()[1], { button: 2 }); await until(list); inThePage(); await wait(700); said.push(isThere('left'))
      list().hidePopup(); await until(() => !isThere('left')); said.push(isThere('left'))
      // The keyboard, with nobody near.
      await ours('T'); await wait(250); said.push(isThere('bar'), Boolean(document.activeElement.closest('[data-edge]')))
      await wait(600); said.push(isThere('bar'))
      await key('KEY_F6', { accelKey: true }); await until(() => !isThere('bar')); said.push(isThere('bar'))
      return said`)
    assert.deepEqual(seen, [false, true, false, true, true, true, false])
  })

  await t.test('without the address in sight the page says whose it is, and with it no longer', async () => {
    await browser.goto(browser.web.url.replace('127.0.0.1', 'localhost'))
    const seen = await run(`
      const first = sign(); mouse('mousemove', [600, 12]); await until(() => isThere('bar')); await wait(200); const there = sign()
      await away('bar'); const said = { first, there }; if (${isMac}) return said
      await key('f', { altKey: true }); await wait(200); said.menu = box($('#menu')).left > 0 && box($('#menu')).top > 0; await key('KEY_Escape'); said.closed = !$('#menu'); return said`)
    // A Mac has no key for the menu: there is one at the top of its screen.
    assert.deepEqual(seen, { first: 'localhost', there: null, ...(!isMac && { menu: true, closed: true }) })
  })

  await t.test('Windows does not look for the buttons of the window where they are not', { skip: process.platform !== 'win32' && 'only Windows asks a window for that' }, async () => {
    const seen = await run(`
      const { ctypes } = ChromeUtils.importESModule('resource://gre/modules/ctypes.sys.mjs')
      const user = ctypes.open('user32.dll')
      const send = user.declare('SendMessageW', ctypes.winapi_abi, ctypes.intptr_t, ctypes.voidptr_t, ctypes.uint32_t, ctypes.uintptr_t, ctypes.intptr_t)
      const handle = ctypes.voidptr_t(ctypes.UInt64(docShell.treeOwner.QueryInterface(Ci.nsIInterfaceRequestor).getInterface(Ci.nsIBaseWindow).nativeHandle))
      const hit = async ([x, y]) => { await wait(120); const [left, top] = [(x + mozInnerScreenX) * devicePixelRatio, (y + mozInnerScreenY) * devicePixelRatio].map(Math.round); return Number(send(handle, 0x84, 0, (top << 16) | (left & 0xffff)).toString()) }
      mouse('mousemove', [600, 12]); await until(() => isThere('bar')); await wait(300)
      const large = middle($('.line .titlebar-max')), there = await hit(large); await away('bar'); await wait(200); const gone = await hit(large) === 9; user.close()
      return { there, gone }`)
    assert.deepEqual(seen, { there: 9, gone: false })
  })

  await t.test('on the whole screen all of them go together, and afterwards each waits for the mouse again', async () => {
    const seen = await run(`
      gBrowser.selectedBrowser.focus(); window.fullScreen = true; await until(() => document.documentElement.hasAttribute('alone')); await wait(500)
      const hides = document.documentElement.getAttribute('hides'), gone = ['top', 'bar', 'left', 'right', 'bottom'].map(isOutside)
      window.fullScreen = false; await until(() => !document.documentElement.hasAttribute('inFullscreen')); inThePage(); await until(() => !isThere('left')); await wait(500)
      return { hides, gone, whole: isWhole(), again: ['bar', 'left', 'bottom'].map(isOutside) }`)
    assert.deepEqual(seen, { hides: '', gone: [true, true, true, true, true], whole: true, again: [true, true, true] })
  })

  await t.test('where the bars stay on the whole screen, each edge goes on waiting for the mouse', async () => {
    const seen = await run(`
      const root = document.documentElement; prefs.setBoolPref('browser.fullscreen.autohide', false)
      gBrowser.selectedBrowser.focus(); window.fullScreen = true; await until(() => root.hasAttribute('inFullscreen')); inThePage(); await until(() => !isThere('left')); await wait(500)
      const said = { waits: root.getAttribute('hides').split(' ').length, gone: ['top', 'bar', 'left', 'right', 'bottom'].map(isOutside), whole: isWhole() }
      mouse('mousemove', [2, 400]); await until(() => isThere('left')); await wait(250); said.came = !isOutside('left') && isWhole(); said.went = await away('left')
      // Somebody wants them to leave together after all, and then again not.
      prefs.setBoolPref('browser.fullscreen.autohide', true); await wait(300); said.together = root.getAttribute('hides')
      prefs.setBoolPref('browser.fullscreen.autohide', false); await wait(300); said.again = root.getAttribute('hides').split(' ').length
      window.fullScreen = false; await until(() => !root.hasAttribute('inFullscreen')); prefs.setBoolPref('browser.fullscreen.autohide', true); inThePage(); await until(() => !isThere('left')); await wait(500)
      said.back = isWhole(); return said`)
    assert.deepEqual(seen, { waits: 5, gone: [true, true, true, true, true], whole: true, came: true, went: true, together: '', again: 5, back: true })
  })

  await t.test('one alone can hide, and the others stay where they are', async () => {
    const seen = await run(`
      await lay({ bar: 'back address controls', left: ['menu', 'pages'], right: 'clock' }, { hides: ['left'] }); await away('left')
      const said = [Math.round(page().left) < 2, Math.round(page().top) > 40, Math.round(box(host('right')).left - page().right)]
      mouse('mousemove', [2, 400]); await until(() => isThere('left')); await wait(250); said.push(Math.abs(box(host('left')).top - box($('#nav-bar')).bottom) < 2); await away('left')
      await lay({ bar: 'back address controls', left: ['menu', 'pages'] }, { hides: ['bar'] }); await away('bar'); said.push(Math.round(page().top) < 2, Math.abs(page().left - box(host('left')).right) < 2)
      // Over the column the bar does not come.
      mouse('mousemove', [60, 10]); await wait(400); said.push(isThere('bar')); return said`)
    assert.deepEqual(seen, [true, true, 0, true, true, true, false])
  })

  await t.test('one key hides all of it and brings it back, and so does its message', async () => {
    const seen = await run(`
      await lay(''); inThePage(); const said = [isWhole()], pressIt = async () => { await ours('H'); await wait(300) }
      await pressIt(); await until(() => !isThere('bar')); await wait(300); said.push(isWhole(), $('#toast').textContent.includes('mouse'))
      await pressIt(); await until(() => !isWhole()); said.push(isWhole())
      await pressIt(); await until(() => !isThere('bar')); $('#toast .glass-button').click(); await wait(500); said.push(isWhole(), prefs.getBoolPref('custom.layout.only', false))
      await lay('page'); inThePage(); await until(() => !isThere('left')); await wait(300); said.push(isWhole()); await lay(''); return said`)
    assert.deepEqual(seen, [false, true, true, false, false, false, true])
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})

test('the small bar over the page', { timeout: 150_000 }, async t => {
  const browser = await begin(t)
  const { run } = browser

  await t.test('parts can stand there, and it stays inside of the page', async () => {
    const seen = await run(`
      await lay({ bar: 'address controls', left: ['menu', 'pages'], float: 'back forward reload do:find' })
      const at = box($('#edge-float')), space = page()
      await press($('#edge-float .do-button')); const find = await until(() => gFindBarInitialized && !gFindBar.hidden); await key('KEY_Escape')
      return { inside: at.left > space.left && at.right < space.right && at.top > space.top, middle: Math.abs((at.left + at.right) / 2 - (space.left + space.right) / 2) < 3, find: Boolean(find), parts: all('#edge-float .line > [data-part]').length }`)
    assert.deepEqual(seen, { inside: true, middle: true, find: true, parts: 4 })
  })

  await t.test('it is dragged by its grip, goes right into a corner when it is near one, and keeps its place in a window of another size', async () => {
    const seen = await run(`
      const float = $('#edge-float'), grip = () => middle(float.querySelector('.float-grip')), space = page()
      await drag(grip(), [space.right - box(float).width - 20, space.bottom - 60]); const isInCorner = () => [page().right - box(float).right, page().bottom - box(float).bottom].every(one => Math.abs(one - 12) < 1.5), corner = isInCorner()
      const { across, down } = JSON.parse(prefs.getStringPref('custom.layout')).ways.float
      window.resizeTo(1000, 700); await wait(500); const smaller = isInCorner()
      window.resizeTo(1320, 860); await wait(500)
      await drag(grip(), [grip()[0] - 330, grip()[1] - 240]); const free = JSON.parse(prefs.getStringPref('custom.layout')).ways.float
      return { corner, across, down, smaller, free: free.across > 0 && free.across < 1 && free.down > 0 && free.down < 1 }`)
    assert.deepEqual(seen, { corner: true, across: 1, down: 1, smaller: true, free: true })
  })

  await t.test('while arranging it is one more edge, and can wait for the mouse like the others', async () => {
    const seen = await run(`
      await lay({ bar: 'back forward address controls', left: ['menu', 'pages'] })
      await press([box($('#nav-bar')).left + 3, box($('#nav-bar')).top + 4], { button: 2 }); await choose('layout-grid'); await until(() => $('#arranging')); await wait(250)
      const edge = () => $('[data-arrange-edge="float"]'), said = [edge().hasAttribute('empty')]
      await drag(middle($('[data-arrange="forward"]')), middle(edge())); said.push($('.line > [data-part="forward"]').closest('[data-edge]').dataset.edge)
      const { left, top } = box(edge()); await press([left + 9, top + 23]); await until(() => $('#arrange-ways')); $('#arrange-ways [data-value="near"]').click(); await wait(200)
      await key('KEY_Escape'); await wait(100); await press($('.arrange-body .primary')); await wait(300)
      inThePage(); await until(() => $('#edge-float').hasAttribute('gone')); said.push($('#edge-float').hasAttribute('gone'))
      mouse('mousemove', middle($('#edge-float'))); await until(() => !$('#edge-float').hasAttribute('gone')); said.push($('#edge-float').hasAttribute('gone'))
      return said`)
    assert.deepEqual(seen, [true, 'float', true, false])
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})
