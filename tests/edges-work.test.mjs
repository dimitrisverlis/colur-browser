// What has to work wherever somebody has put things: everybody sees whose page it is, the buttons of the window can be found, extensions open beside
// their buttons, what does not fit into a line is not lost, and on the whole screen all edges come and go.
import assert from 'node:assert/strict'
import path from 'node:path'
import { test } from 'node:test'
import { root } from '../scripts/moz.mjs'
import { complaints, trial } from './lib/window.mjs'

const isMac = process.platform === 'darwin'
/** On a Mac the bars stay beside the page on the whole screen, except for whoever wants them to leave as everywhere else. */
const LEAVE = { 'browser.fullscreen.autohide': true }

const HELP = `
  const { prefs } = Services
  const until = async (test, ms = 5000) => { const end = Date.now() + ms; for (;;) { const value = await test(); if (value || Date.now() > end) return value; await wait(30) } }
  const isSeen = one => Boolean(one?.checkVisibility({ visibilityProperty: true }) && box(one).width && box(one).height)
  /** Puts the window together: the edges with their lines, as words. */
  const lay = async (edges, more = {}) => {
    const lines = words => (Array.isArray(words) ? words : [words]).map(line => line.split(' '))
    prefs.setStringPref('custom.layout', edges === null ? '' : typeof edges === 'string' ? edges : JSON.stringify({ edges: Object.fromEntries(Object.entries(edges).map(([edge, words]) => [edge, lines(words)])), ...more }))
    await wait(350)
  }
  const at = id => $('.line > [data-part="' + id + '"]')?.closest('[data-edge]').dataset.edge
  const sign = () => (isSeen($('#whose')) ? $('#whose').textContent : null)
`

const ASKS = `<!doctype html><title>Page asks</title><style>* { position: fixed; left: 40px; width: 200px; height: 30px }</style>
<button style="top:120px" onclick="navigator.mediaDevices.getUserMedia({ video: true }).then(stream => (window.stream = stream), () => {})">Call</button><input style="top:180px" type="password"><input style="top:240px">`

test('without the address in sight', { timeout: 150_000 }, async t => {
  const browser = await trial(t, {
    pages: { '/asks': ASKS, '/again': '<title>Page again</title>' },
    settings: { 'sidebar.verticalTabs': true, ...LEAVE, 'network.dns.localDomains': 'shop.test', 'media.navigator.streams.fake': true, 'media.navigator.permission.fake': true, 'security.notification_enable_delay': 0 },
  })
  const run = (code, ...args) => browser.hands(HELP + code, ...args)
  const own = browser.web.url.replace('127.0.0.1', 'localhost')

  await t.test('each new site says for a moment whose it is, and another page of the same one does not', async () => {
    await run(`await lay({ bar: 'back forward reload controls', left: ['menu', 'pages'] })`)
    await browser.goto(own)
    const first = await run('return sign()')
    const seen = await run('const start = Date.now(); await until(() => !sign(), 7000); return { gone: !sign(), after: Date.now() - start > 1500 }')
    await browser.goto(`${own}again`)
    assert.deepEqual({ first, ...seen, again: await run('await wait(200); return sign()') }, { first: 'localhost', gone: true, after: true, again: null })
  })

  await t.test('while somebody writes a password it is there, and beside any other field it is not', async () => {
    await browser.goto(`${own}asks`)
    const seen = await run(`
      await until(() => !sign(), 7000)
      const { left, top } = box(gBrowser.selectedBrowser)
      await press([left + 100, top + 255]); hands.synthesizeKey('a', {}, window); await wait(900); const other = sign()
      await press([left + 100, top + 195]); hands.synthesizeKey('b', {}, window); await wait(500)
      return { other, secret: sign() }`)
    assert.deepEqual(seen, { other: null, secret: 'localhost' })
  })

  await t.test('a question of the page hangs from it, and it stays for as long as the page sees somebody', async () => {
    const seen = await run(`
      await until(() => !sign(), 7000)
      const { left, top } = box(gBrowser.selectedBrowser), popup = $('#notification-popup')
      await press([left + 100, top + 135]); await until(() => popup.state === 'open'); await wait(300)
      const under = popup.screenY - mozInnerScreenY - box($('#whose')).bottom, middleOf = popup.screenX - mozInnerScreenX + popup.getBoundingClientRect().width / 2
      const asked = { sign: sign(), under: under > -12 && under < 40, near: Math.abs(middleOf - middle($('#whose'))[0]) < 260 }
      await wait(4300); const stays = sign()
      popup.querySelector('.popup-notification-primary-button').click(); await until(() => gBrowser.selectedTab.getAttribute('sharing')); await wait(4500)
      return { asked, stays, films: sign(), picture: Boolean($('#whose [style*="video"]')), sharing: gBrowser.selectedTab.getAttribute('sharing') }`)
    assert.deepEqual(seen, { asked: { sign: 'localhost', under: true, near: true }, stays: 'localhost', films: 'localhost', picture: true, sharing: 'camera' })
    await browser.page('stream.getTracks().forEach(track => track.stop())')
    assert.equal(await run(`await until(() => !sign(), 7000); return sign()`), null)
  })

  await t.test('where the connection is not safe it never goes away, and a press on it opens the address', async () => {
    await browser.goto(`${browser.web.url.replace('127.0.0.1', 'shop.test')}again`)
    const seen = await run(`
      await wait(4600); const stays = sign()
      await press('#whose'); await wait(300); const isOpen = gURLBar.focused; await key('VK_ESCAPE')
      const covered = document.elementFromPoint(...middle($('#whose'))).closest('#whose') !== null
      return { stays, isOpen, covered }`)
    assert.deepEqual(seen, { stays: 'shop.testNot safe', isOpen: true, covered: true })
  })

  await t.test('with the address in sight it is not there, wherever that stands', async () => {
    const seen = await run(`
      const said = []
      for (const edges of [null, 'side', { bottom: 'menu address controls', left: 'pages' }, { right: ['address'], left: 'pages' }]) { await lay(edges); said.push(at('address'), sign()) }
      // Its name alone does not say whose it is.
      await lay({ bar: 'address controls', left: 'pages' }, { ways: { address: { shows: 'name' } } }); said.push(sign())
      return said`)
    assert.deepEqual(seen, ['bar', null, 'left', null, 'bottom', null, 'right', null, 'shop.testNot safe'])
  })

  await t.test('where nobody can read it the sign is there all the same: in a very narrow column, in one that was moved up, and on the whole screen', async () => {
    const seen = await run(`
      const said = {}, unsafe = 'shop.testNot safe'
      await lay({ right: ['address'], left: 'pages' }, { sizes: { right: 44 } }); said.narrow = sign() === unsafe
      await lay({ right: ['address'], left: 'pages' }, { sizes: { right: 240 } }); said.wide = sign()
      // A description out of a file can say less than that.
      await lay({ right: ['address'], left: 'pages' }, { sizes: { right: 1 } }); said.tiny = [box($('#edge-right')).width > 100, sign()]
      await lay({ left: ['address', ...'menu search downloads history bookmarks new star here shape addons back forward reload clock'.split(' '), 'pages', 'settings'] }); window.resizeTo(1320, 480); await wait(400); said.top = sign()
      const column = $('#sidebar-container'); column.scrollTop = column.scrollHeight; await wait(300); said.moved = [column.scrollTop > 60, sign() === unsafe]; column.scrollTop = 0; await wait(300); said.back = sign(); window.resizeTo(1320, 860)
      await lay('page'); window.fullScreen = true; await until(() => document.documentElement.hasAttribute('alone')); await wait(400); said.whole = sign() === unsafe
      window.fullScreen = false; await until(() => !document.documentElement.hasAttribute('inFullscreen')); await wait(500)
      // Whoever has changed nothing never saw it there.
      await lay(null); window.fullScreen = true; await until(() => document.documentElement.hasAttribute('alone')); await wait(400); said.usual = sign()
      window.fullScreen = false; await until(() => !document.documentElement.hasAttribute('inFullscreen')); await wait(500); return said`)
    assert.deepEqual(seen, { narrow: true, wide: null, tiny: [true, null], top: null, moved: [true, true], back: null, whole: true, usual: null })
  })

  await t.test('the favourites find a place when somebody turns them on, and no arrangement of theirs is written over', async () => {
    const seen = await run(`
      const { bookmarks } = PlacesUtils, mine = JSON.stringify({ edges: { bar: [['back', 'address', 'controls']], left: [['menu'], ['pages']] } }), said = {}
      await bookmarks.insert({ parentGuid: bookmarks.toolbarGuid, url: 'https://bread.test/', title: 'Bread' }); prefs.setStringPref('custom.layout.own', mine)
      prefs.setBoolPref('sidebar.verticalTabs', false); await lay('line'); await wait(500); prefs.setBoolPref('custom.favourites.bar', true); await wait(600); said.line = [at('favourites'), isSeen($('#favourites-bar .bar-item'))]
      await bookmarks.insert({ parentGuid: bookmarks.toolbarGuid, url: 'https://milk.test/', title: 'Milk' }); await wait(400); const next = OpenBrowserWindow(); await until(() => next.gBrowserInit?.delayedStartupFinished, 15000); await wait(600); next.close(); await wait(300); window.focus()
      said.same = [prefs.getStringPref('custom.layout'), prefs.getStringPref('custom.layout.own') === mine]
      prefs.setBoolPref('sidebar.verticalTabs', true); await wait(500)
      // One of their own without them stays without them, until somebody asks for them.
      prefs.setStringPref('custom.layout', mine); await wait(400); said.without = at('favourites') ?? null; document.getElementById('viewBookmarksToolbarKb').doCommand(); await wait(500); said.asked = [at('favourites'), prefs.getBoolPref('custom.favourites.bar'), $('#nav-bar .line, #nav-bar-customization-target').lastElementChild.dataset.part]
      prefs.clearUserPref('custom.favourites.bar'); prefs.clearUserPref('custom.layout.own'); await bookmarks.eraseEverything(); await lay(null); return said`)
    // On a Mac the buttons of the window are in the other corner.
    assert.deepEqual(seen, { line: ['top', true], same: ['line', true], without: null, asked: ['bar', true, isMac ? 'favourites' : 'controls'] })
  })

  await t.test('the buttons of the window come out of their corner, and Windows does not look for them where they were', { skip: process.platform !== 'win32' && 'only Windows asks a window for that' }, async () => {
    const seen = await run(`
      const { ctypes } = ChromeUtils.importESModule('resource://gre/modules/ctypes.sys.mjs')
      const user = ctypes.open('user32.dll')
      const send = user.declare('SendMessageW', ctypes.winapi_abi, ctypes.intptr_t, ctypes.voidptr_t, ctypes.uint32_t, ctypes.uintptr_t, ctypes.intptr_t)
      const handle = ctypes.voidptr_t(ctypes.UInt64(docShell.treeOwner.QueryInterface(Ci.nsIInterfaceRequestor).getInterface(Ci.nsIBaseWindow).nativeHandle))
      /** What Windows hears there: 9 is the button that makes the window as large as the screen. */
      const hit = async ([x, y]) => { await wait(120); const [left, top] = [(x + mozInnerScreenX) * devicePixelRatio, (y + mozInnerScreenY) * devicePixelRatio].map(Math.round); return Number(send(handle, 0x84, 0, (top << 16) | (left & 0xffff)).toString()) }
      await lay(null); const large = middle($('.line .titlebar-max')), before = await hit(large)
      await lay({ bar: 'back address', left: ['menu', 'pages'] }); mouse('mousemove', [600, 400]); await wait(300)
      const away = [isSeen($('#corner')) && getComputedStyle($('#corner')).opacity, await hit(large) === 9]
      mouse('mousemove', [innerWidth - 30, 3]); await wait(300)
      const there = [getComputedStyle($('#corner')).opacity, await hit(middle($('#corner .titlebar-max')))]
      await press($('#corner .titlebar-max')); await until(() => windowState === STATE_MAXIMIZED); const isLarge = windowState === STATE_MAXIMIZED
      restore(); await wait(500); mouse('mousemove', [600, 400]); await wait(300)
      const gone = getComputedStyle($('#corner')).opacity
      await lay(null); const back = [$('#corner').hidden, await hit(middle($('.line .titlebar-max')))]
      user.close()
      return { before, away, there, isLarge, gone, back }`)
    assert.deepEqual(seen, { before: 9, away: ['0', false], there: ['1', 9], isLarge: true, gone: '0', back: [true, 9] })
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})

test('extensions and full lines', { timeout: 150_000 }, async t => {
  const browser = await trial(t, { settings: { 'sidebar.verticalTabs': true } })
  const run = (code, ...args) => browser.hands(HELP + `
    const ID = 'helper@custom.invalid', button = () => $('[data-edge] .unified-extensions-item[data-extensionid="' + ID + '"]')
    const small = () => all('panel').find(one => one.state === 'open' && one.querySelector('browser'))
    const open = async () => { await press(button()); await until(small); await wait(200); const { screenX, screenY } = small(), { width, height } = small().getBoundingClientRect(), left = screenX - mozInnerScreenX, top = screenY - mozInnerScreenY; small().hidePopup(); await wait(200); return { left, top, right: left + width, bottom: top + height } }
  ` + code, ...args)

  await t.test('the button of an extension goes along, and its small window opens beside it', async () => {
    const seen = await run(`
      const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs')
      const where = Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile); where.initWithPath(args[0]); await AddonManager.installTemporaryAddon(where); await WebExtensionPolicy.getByID(ID).readyPromise; await wait(300)
      const { extension } = WebExtensionPolicy.getByID(ID), { widget } = ChromeUtils.importESModule('resource://gre/modules/ExtensionParent.sys.mjs').ExtensionParent.apiManager.global.browserActionFor(extension)
      gUnifiedExtensions.pinToToolbar(widget.id, true); await wait(200)
      const said = {}, place = () => button()?.closest('[data-edge]').dataset.edge, near = (a, b) => Math.abs(a - b) < 26
      await lay(null); let from = box(button()), to = await open(); said.usual = [place(), near(to.top, from.bottom)]
      await lay('side'); from = box(button()); to = await open(); said.side = [place(), button().nextElementSibling.dataset.part, near(to.left, from.right), to.right <= innerWidth]
      await lay({ right: ['addon:' + ID, 'line:1', 'addons'], left: 'pages', bar: 'address controls' }); from = box(button()); to = await open(); said.right = [place(), near(to.right, from.left)]
      await lay({ bottom: 'addon:' + ID, left: 'pages', bar: 'address controls' }); from = box(button()); to = await open(); said.bottom = [place(), near(to.bottom, from.top)]
      // The engine makes its button anew, and knows nothing about our edges.
      const addon = await AddonManager.getAddonByID(ID); await addon.disable(); const off = place() ?? 'away'; await addon.enable(); await until(button); await wait(300); said.anew = [off, place()]
      return said`, path.join(root, 'tests', 'lib', 'helper'))
    assert.deepEqual(seen, { usual: ['bar', true], side: ['left', 'addons', true, true], right: ['right', true], bottom: ['bottom', true], anew: ['away', 'bottom'] })
  })

  await t.test('whoever drops it on the page has it in the list again, and gets it back with one press', async () => {
    const seen = await run(`
      await lay(null); await press($('#nav-bar'), { button: 2 }); await choose('layout-grid'); await until(() => $('#arranging')); await wait(250)
      const frame = () => $('[data-arrange="addon:' + ID + '"]'), chip = () => $('[data-choice="addon:' + ID + '"]'), page = box($('#tabbrowser-tabbox'))
      await drag(middle(frame()), middle($('[data-arrange-edge="right"]'))); const said = [button().closest('[data-edge]').dataset.edge]
      await drag(middle(frame()), [page.left + 200, page.top + 80]); said.push(button() ? 'there' : 'away', chip().textContent)
      const [undo] = all('.arrange-body > footer > .glass-control'); await press(undo); await wait(200); said.push(button()?.closest('[data-edge]').dataset.edge)
      await drag(middle(frame()), [page.left + 200, page.top + 80]); chip().scrollIntoView(); await wait(50); await press(chip()); await wait(200); said.push(button()?.closest('[data-edge]').dataset.edge)
      await key('VK_ESCAPE'); await wait(200)
      return said`)
    assert.deepEqual(seen, ['right', 'away', 'Helper', 'right', 'bar'])
  })

  await t.test('what does not fit into a line waits behind its last button, and works from there', async () => {
    const seen = await run(`
      await lay({ bar: 'back forward reload address star do:find do:print do:pdf do:picture do:address do:share shape here downloads history bookmarks settings addons controls', left: ['menu', 'pages'] })
      const rest = () => $('#nav-bar .line-rest'), hidden = () => all('#nav-bar [squeezed]').map(one => one.dataset.part ?? 'extension'), wide = () => Math.round(box($('#page-bar')).width)
      const said = { all: [isSeen(rest()), hidden().length] }
      window.resizeTo(760, 860); await wait(500)
      said.few = [isSeen(rest()), hidden().length > 5, wide() >= 190, box($('.line .titlebar-close')).right <= innerWidth, hidden().includes('settings')]
      const gone = hidden().length
      await press(rest()); await until(list); const lines = [...list().querySelectorAll('menuitem')].map(one => one.label)
      said.lines = [lines.length === gone, lines.includes('Settings')]
      list().activateItem([...list().querySelectorAll('menuitem')].find(one => one.label === 'Settings')); await until(() => $('#settings')); await wait(200)
      // It stands in the line now, because somebody uses it.
      said.used = [Boolean($('#settings')), hidden().includes('settings'), isSeen($('#open-settings')), box($('.line .titlebar-close')).right <= innerWidth]
      $('#settings .glass-close').click()
      window.resizeTo(1320, 860); await wait(500); said.again = [isSeen(rest()), hidden().length]
      return said`)
    assert.deepEqual(seen, { all: [false, 0], few: [true, true, true, true, true], lines: [true, true], used: [true, false, true, true], again: [false, 0] })
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})

test('the whole screen', { timeout: 100_000 }, async t => {
  const browser = await trial(t, { settings: { 'sidebar.verticalTabs': true, ...LEAVE } })
  const run = (code, ...args) => browser.hands(HELP + code, ...args)

  await t.test('all edges leave with F11, and come back with the mouse', async () => {
    const seen = await run(`
      await lay({ top: 'menu clock', bar: 'back address controls', left: 'pages', right: ['downloads', 'history'], bottom: 'settings addons' })
      gBrowser.selectedBrowser.focus(); window.fullScreen = true; await until(() => document.documentElement.hasAttribute('alone')); await wait(500)
      const outside = one => { const { left, top, right, bottom } = box(one); return right <= 1 || bottom <= 1 || left >= innerWidth - 1 || top >= innerHeight - 1 }
      const edges = () => ['#edge-top', '#nav-bar', '#sidebar-container', '#edge-right', '#edge-bottom'].map($), page = () => box(gBrowser.selectedBrowser)
      const whole = page(), said = { page: [whole.left, whole.top, Math.round(whole.right - innerWidth), Math.round(whole.bottom - innerHeight)], away: edges().map(outside) }
      const height = innerHeight
      mouse('mousemove', [400, 0]); FullScreen.showNavToolbox(); await until(() => !document.documentElement.hasAttribute('alone')); await wait(600)
      said.there = edges().map(outside); said.page2 = page().top
      // Between the columns the mouse is in the page, and over one of them it is not.
      const { left, right, top, bottom } = FullScreen.getMouseTargetRect(); const isIn = one => { const [x, y] = middle(one); return x > left && x < right && y > top && y < bottom }
      said.inside = [isIn(gBrowser.selectedBrowser), ...edges().map(isIn)]
      window.fullScreen = false; await until(() => !document.documentElement.hasAttribute('inFullscreen')); await wait(500)
      const now = page(); said.back = [Math.round(now.left - box($('#sidebar-container')).right), Math.round(box($('#edge-right')).left - now.right), Math.round(now.top - box($('#nav-bar')).bottom), Math.round(box($('#edge-bottom')).top - now.bottom)]
      return said`)
    assert.deepEqual(seen, {
      page: [0, 0, 0, 0],
      away: [true, true, true, true, true],
      there: [false, false, false, false, false],
      page2: 0,
      inside: [true, false, false, false, false, false],
      back: [0, 0, 0, 0],
    })
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})
