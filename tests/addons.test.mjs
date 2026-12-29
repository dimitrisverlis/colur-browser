// Extensions: our list behind the puzzle button, their buttons on the bar, their own small windows, and the settings.
import assert from 'node:assert/strict'
import path from 'node:path'
import { test } from 'node:test'
import { root } from '../scripts/moz.mjs'
import { complaints, trial } from './lib/window.mjs'

const HELP = `
  const [folder] = args
  const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs')
  const until = async (test, ms = 5000) => { const end = Date.now() + ms; for (;;) { const value = await test(); if (value || Date.now() > end) return value; await wait(50) } }
  const bring = async name => { const where = Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile); where.initWithPath(PathUtils.join(folder, name)); const addon = await AddonManager.installTemporaryAddon(where); await WebExtensionPolicy.getByID(addon.id).readyPromise; await wait(200) }
  const popup = () => $('#addons')
  const openPopup = async () => { if (!popup()) await press('#unified-extensions-button'); await until(popup); await wait(150) }
  const row = name => [...popup().querySelectorAll('li')].find(one => one.querySelector('.glass-title').textContent === name)
  const words = element => element.querySelector('.glass-note').textContent
  const onBar = () => all('#nav-bar .unified-extensions-item').map(one => one.dataset.extensionid)
  const said = () => $('#toast:not([hidden]) > span:not(.glass-icon)')?.textContent ?? null
  const answer = async () => { $('#toast .glass-button').click(); await wait(500) }
`

test('extensions', { timeout: 90_000 }, async t => {
  const browser = await trial(t)
  const run = code => browser.hands(HELP + code, path.join(root, 'tests', 'lib'))

  await t.test('without any, there is something good to begin with', async () => {
    const seen = await run(`await openPopup(); const names = all('#addons .glass-title').map(one => one.textContent), head = $('#addons h3').textContent; await key('VK_ESCAPE'); await wait(200); return { names, head, closed: !popup() }`)
    assert.deepEqual(seen, {
      names: ['No adverts', 'Videos without sponsors', 'Radio from all over the world', 'Your passwords on your phone too', 'Mozilla', 'Chrome Web Store'],
      head: 'Free, and checked by Mozilla',
      closed: true,
    })
  })

  await t.test('one is there, with a sentence about what it does here', async () => {
    assert.deepEqual(await run(`await bring('helper'); await openPopup(); return [words(row('Helper')), onBar()]`), ['Works on this page', []])
  })

  await t.test('its small window opens under the puzzle button', async () => {
    const seen = await run(`
      await press(row('Helper').querySelector('.addon'))
      const small = await until(() => all('panel').find(one => one.state === 'open' && one.querySelector('browser')))
      const button = box($('#unified-extensions-button')), left = small.screenX - mozInnerScreenX, top = small.screenY - mozInnerScreenY
      const near = left < button.right && left + small.getBoundingClientRect().width > button.left && Math.abs(top - button.bottom) < 24
      small.hidePopup(); await wait(200)
      return { near, listGone: !popup() }`)
    assert.deepEqual(seen, { near: true, listGone: true })
  })

  await t.test('it goes onto the bar and away from it again', async () => {
    const pin = `await openPopup(); await press(row('Helper').querySelector('.glass-actions button')); await key('VK_ESCAPE'); return onBar()`
    assert.deepEqual(await run(pin), ['helper@custom.invalid'])
    assert.deepEqual(await run(pin), [])
    assert.deepEqual(await run(pin), ['helper@custom.invalid'])
  })

  await t.test('the right button on the bar opens our list for it, and its settings lie over the page', async () => {
    const seen = await run(`
      await press('#nav-bar .unified-extensions-item', { button: 2 }); await until(list)
      const lines = [...list().querySelectorAll('menuitem')].map(one => one.label)
      await choose('settings')
      const tab = await until(() => tabs().find(one => one.label === 'Helper settings'))
      const as = shape(tab)
      gBrowser.removeTab(tab)
      return { lines, as }`)
    assert.deepEqual(seen, { lines: ['Do not show it in the window', 'Its settings', 'Remove'], as: 'window' })
  })

  await t.test('whoever removes it by mistake gets it back as it was', async () => {
    const seen = await run(`
      await openPopup(); await press(row('Helper').querySelector('.glass-actions button:last-child')); await until(list)
      await choose('trash-2'); await wait(400)
      const message = said(), gone = !popup() || !row('Helper'), bar = onBar()
      await answer()
      return { message, gone, bar, back: onBar() }`)
    assert.deepEqual(seen, { message: 'Removed: Helper', gone: true, bar: [], back: ['helper@custom.invalid'] })
  })

  await t.test('the settings say what it can do, and what else it may', async () => {
    const seen = await run(`
      await key('VK_ESCAPE'); await openPopup(); await press('#addons .popup-head button'); await wait(600)
      const one = $('[data-addon="helper@custom.invalid"]')
      await press(one.querySelector('.addon')); await wait(500)
      const switches = [...one.querySelectorAll('.addon-more [role="switch"]')]
      const text = one.textContent
      const before = (await browser_permissions()).join()
      switches[0].click(); await wait(500)
      const after = (await browser_permissions()).join()
      $('.glass-close').click()
      return { access: text.includes('See and change everything on every page'), version: text.includes('1.2'), switches: switches.length, before, after }
      async function browser_permissions() { const { ExtensionPermissions } = ChromeUtils.importESModule('resource://gre/modules/ExtensionPermissions.sys.mjs'); return (await ExtensionPermissions.get('helper@custom.invalid')).permissions.filter(name => name === 'bookmarks') }`)
    assert.deepEqual(seen, { access: true, version: true, switches: 2, before: '', after: 'bookmarks' })
  })

  await t.test('one that takes over the new page says so once, and can be turned off there', async () => {
    const seen = await run(`
      await bring('painter')
      $('#cmd_newNavigatorTab').doCommand()
      await until(() => gBrowser.selectedTab.label === 'Painted page')
      await until(() => said()?.startsWith('Painter'))
      const page = gBrowser.selectedTab.label, message = said()
      if (message) await answer()
      await wait(600)
      const addon = await AddonManager.getAddonByID('painter@custom.invalid')
      return { page, message, on: addon.isActive }`)
    assert.deepEqual(seen, { page: 'Painted page', message: 'Painter: changed the new page', on: false })
  })

  await t.test('one that only has a side panel opens it from our list', async () => {
    const seen = await run(`
      await bring('sider'); await openPopup()
      await press(row('Sider').querySelector('.addon')); await wait(700)
      const open = SidebarController.isOpen, title = $('#sidebar-box > .glass-bar h2').textContent
      const second = getComputedStyle($('#sidebar').contentDocument.getElementById('sidebar-panel-header')).display
      await openPopup(); await press(row('Sider').querySelector('.addon')); await wait(500)
      return { open, title, second, closed: !SidebarController.isOpen }`)
    assert.deepEqual(seen, { open: true, title: 'Sider', second: 'none', closed: true })
  })

  await t.test('the sites that one always has stand there by name, once each, and nothing says it twice', async () => {
    const seen = await run(`
      await BrowserAddonUI.openAddonsMgr('addons://shortcuts/' + encodeURIComponent('sider@custom.invalid'))
      const more = await until(() => $('[data-addon="sider@custom.invalid"] footer')?.parentElement), sites = more.querySelector('details')
      const read = selector => [...sites.querySelectorAll(selector)].map(one => one.textContent)
      const seen = { can: more.querySelector('h5').textContent, sentences: more.querySelectorAll('ul').length, title: read('strong'), names: read('div.set-row'), switches: read('[role="switch"]') }
      $('#settings .glass-close').click()
      return seen`)
    assert.deepEqual(seen, { can: 'What it can do', sentences: 0, title: ['See and change everything on these sites'], names: ['one.example', 'two.example'], switches: [] })
  })

  await t.test('its keys can be changed, but not to keys that do something already', async () => {
    const seen = await run(`
      await BrowserAddonUI.openAddonsMgr('addons://shortcuts/' + encodeURIComponent('sider@custom.invalid'))
      const rows = await until(() => { const all = [...document.querySelectorAll('[data-addon="sider@custom.invalid"] .addon-more .set-row')].filter(one => one.querySelector('.set-keys')); return all.length ? all : null })
      const name = one => one.querySelector('strong').textContent, field = one => one.querySelector('.set-keys')
      const names = rows.map(name), first = rows.map(one => field(one).textContent)
      const say = rows.find(one => name(one) === 'Say it loud')
      const set = async (letter, more) => { field(say).focus(); field(say).click(); await key(letter, more); await wait(250) }
      await set('k', { accelKey: true }); const taken = say.querySelector('.set-hint').textContent, still = field(say).textContent
      await key('VK_ESCAPE'); await wait(100)
      const open = Boolean($('#settings'))
      await set('u', { altKey: true, shiftKey: true })
      const [command] = (await WebExtensionPolicy.getByID('sider@custom.invalid').extension.shortcuts.allCommands()).filter(one => one.name === 'shout')
      $('#settings .glass-close').click()
      return { names, first, taken, still, open, now: field(say).textContent, engine: command.shortcut }`)
    assert.deepEqual(seen, {
      names: ['Say it loud', 'Its side panel'],
      first: ['Ctrl Shift Y', 'None'],
      taken: 'These keys already do something else in the browser',
      still: 'Press the new keys…',
      open: true,
      now: 'Alt Shift U',
      engine: 'Alt+Shift+U',
    })
  })

  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})
