// The sign that an extension uses a page now: in the bar of every window, around the page, on its entry in the list, over whatever fills the
// whole screen. One press on it ends it.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { driver, skip } from './lib/driver.mjs'
import { complaints } from './lib/window.mjs'

const HELP = `
  const other = { id: 'other@example.com', name: 'Other' }
  const said = (from = window) => { const one = from.nodeType ? from : from.document.getElementById('driven-here'); return one.checkVisibility() ? one.querySelector('.driven-words').textContent : null }
  const signs = (win = window) => [...win.gBrowser.tabs].map(tab => tab.hasAttribute('driven'))
  const says = () => $('#toast > span:not(.glass-icon)')?.textContent
  const gone = () => until(() => !said(), 7000)
`

/** Whatever somebody has made of their window: the names of arrangements that are ready, and some of their own (layout.mjs). */
const ARRANGED = {
  side: { 'custom.layout': 'side' },
  line: { 'custom.layout': 'line', 'sidebar.verticalTabs': false },
  right: { 'sidebar.position_start': false },
  hidden: { 'custom.layout': 'page' },
  'without an address': { 'custom.layout': JSON.stringify({ edges: { left: [['menu'], ['pages']] } }) },
  'the address at the right': { 'custom.layout': JSON.stringify({ edges: { left: [['pages']], right: [['controls'], ['address'], ['star', 'here']] } }) },
  'the address below': { 'custom.layout': JSON.stringify({ edges: { left: [['pages']], bottom: [['back', 'address', 'star', 'controls']] } }) },
}

test('in every arrangement of the window one press ends it', { skip, timeout: 170_000 }, async t => {
  const browser = await driver(t)
  await browser.attach()
  for (const [name, settings] of Object.entries(ARRANGED)) {
    await t.test(name, async () => {
      const wrong = await browser.run(
        HELP +
          `const { prefs } = Services, wrong = []
           const set = (one, value) => (typeof value === 'boolean' ? prefs.setBoolPref(one, value) : prefs.setStringPref(one, value))
           for (const [one, value] of Object.entries(args[1])) set(one, value)
           const canPress = one => one.checkVisibility({ visibilityProperty: true }) && one.contains(document.elementFromPoint(...middle(one)))
           for (const easy of [false, true]) for (const width of [480, 700, 1000, 1320]) {
             prefs.setBoolPref('custom.easy', easy); window.resizeTo(width, 860); await wait(500)
             const where = width + (easy ? ' easy' : ''), signs = all('.driven-sign').filter(one => one.checkVisibility()), stops = all('.driven-stop').filter(canPress), over = $('#driven-over'), whose = $('#whose')
             if (signs.length !== 1) wrong.push(where + ': ' + signs.length + ' signs')
             if (stops.length !== 1) wrong.push(where + ': ' + stops.length + ' buttons that can be pressed')
             if (signs.some(one => box(one).left < 0 || box(one).right > innerWidth + 0.5)) wrong.push(where + ': it reaches out of the window')
             if (over.checkVisibility() && whose.checkVisibility() && box(over).top < box(whose).bottom) wrong.push(where + ': it lies over whose page this is')
             if (over.checkVisibility() && !said($('#driven-over'))) wrong.push(where + ': it says nothing')
           }
           for (const one of [...Object.keys(args[1]), 'custom.easy']) prefs.clearUserPref(one)
           window.resizeTo(1320, 860); await wait(300); return wrong`,
        settings,
      )
      assert.deepEqual(wrong, [])
    })
  }
  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})

test('the sign', { skip, timeout: 170_000 }, async t => {
  const browser = await driver(t, {
    files: { 'other.html': '<!doctype html><title>Other page</title><textarea></textarea>' },
    manifest: { action: { default_popup: 'page.html' }, permissions: ['debugger', 'scripting', 'storage', 'tabs', 'sidePanel'], side_panel: { default_path: 'other.html' } },
  })
  const { ask, attach, detach, heard, tabs } = browser
  const run = (code, ...how) => browser.run(HELP + code, ...how)

  await t.test('nobody uses anything', async () => assert.deepEqual(await run('return [said(), signs()]'), [null, [false, false, false, false]]))

  await t.test('the page in front, and then another one is in front', async () => {
    await attach()
    assert.deepEqual(await run('return [said(), signs(), panel(tabs()[0]).hasAttribute("driven")]'), ['Driver is using this page', [true, false, false, false], true])
    assert.equal(await run('gBrowser.selectedTab = tabs()[1]; await wait(50); return said()'), 'Driver is using another page')
  })

  await t.test('two pages, and it lets go of one again and again', async () => {
    await attach(1)
    assert.equal(await run('return said()'), 'Driver is using 2 pages')
    await run('window.seen = new Set(); window.watching = setInterval(() => window.seen.add(said()), 5)')
    for (let n = 0; n < 3; n++) {
      await detach(1)
      await attach(1)
    }
    assert.deepEqual(await run('clearInterval(window.watching); return [...window.seen]'), ['Driver is using 2 pages'])
  })

  await t.test('it covers nothing in the bar, whatever the width', async () => {
    const wrong = await run(`
      const wrong = []
      for (const [width, easy] of [[480, false], [640, false], [900, false], [1320, false], [480, true], [640, true], [900, true], [1050, true], [1320, true]]) {
        Services.prefs.setBoolPref('custom.easy', easy)
        window.resizeTo(width, 860)
        await wait(300)
        const parts = [...$('#page-bar').children, ...$('#nav-bar-customization-target').children].filter(one => !['urlbar-container', 'page-bar'].includes(one.id) && one.checkVisibility() && box(one).width).sort((a, b) => box(a).left - box(b).left)
        const stop = $('#driven-here .driven-stop')
        const here = width + (easy ? ' easy' : '')
        parts.forEach((one, at) => parts[at + 1] && box(one).right > box(parts[at + 1]).left + 0.5 && wrong.push(here + ': ' + one.id + ' over ' + parts[at + 1].id))
        if (!stop.contains(document.elementFromPoint(...middle(stop))) || box(stop).width < 30) wrong.push(here + ': the stop cannot be pressed')
      }
      Services.prefs.clearUserPref('custom.easy')
      window.resizeTo(1320, 860)
      await wait(300)
      return wrong`)
    assert.deepEqual(wrong, [])
  })

  await t.test('no picture of the page has it', async () => {
    const colours = await run(`
      gBrowser.selectedTab = tabs()[0]; await wait(200)
      const { currentWindowGlobal } = gBrowser.selectedBrowser.browsingContext
      const picture = await currentWindowGlobal.drawSnapshot(null, 1, 'white')
      const pen = new OffscreenCanvas(picture.width, picture.height).getContext('2d')
      pen.drawImage(picture, 0, 0)
      return [[0, 0], [picture.width - 2, 5], [5, picture.height - 2]].map(([x, y]) => [...pen.getImageData(x, y, 1, 1).data].join())`)
    assert.deepEqual(new Set(colours), new Set(['255,255,255,255']))
  })

  await t.test('a second extension', async () => {
    const seen = await run(`
      Drivers.begin(other, tabs()[2].linkedBrowser.browserId, () => (window.ended = 'Other'))
      return [said(), signs()]`)
    assert.deepEqual(seen, ['2 extensions are using pages', [true, true, true, false]])
  })

  await t.test('another window says it too, and so does a page that moves there', async () => {
    const seen = await run(`
      const win = OpenBrowserWindow(); await until(() => win.gBrowserInit?.delayedStartupFinished, 15000)
      const before = [said(win), signs(win)]
      win.gBrowser.adoptTab(tabs()[2]); await until(() => signs(win).includes(true))
      window.second = win
      return [before, signs(win).filter(Boolean).length, signs()]`)
    assert.deepEqual(seen, [['2 extensions are using pages', [false]], 1, [true, true, false]])
  })

  await t.test('one press in any of them ends all of it, and says so', async () => {
    const seen = await run(`
      const { second } = window; second.focus(); await wait(100)
      second.document.querySelector('#driven-here .driven-stop').click(); await wait(100)
      const seen = [said(), said(second), signs(), window.ended, second.document.querySelector('#toast > span:not(.glass-icon)').textContent]
      second.close(); window.focus(); await wait(200)
      return seen`)
    assert.deepEqual(seen, [null, null, [false, false, false], 'Other', 'The extensions have stopped. What they did so far stays.'])
    assert.deepEqual((await heard('canceled_by_user')).map(({ reason, source: { tabId } }) => [reason, tabs.indexOf(tabId)]), [['canceled_by_user', 0], ['canceled_by_user', 1]])
  })

  await t.test('the button on an entry of the list ends it without turning to that page', async () => {
    await run('Drivers.touch(args[0])')
    await attach(1)
    const seen = await run(`
      const button = tabs()[1].querySelector('.tab-driven'), title = button.title
      await press(button)
      return [title, said(), gBrowser.selectedTab === tabs()[0], says()]`)
    assert.deepEqual(seen, ['Driver is using this page. Stop', null, true, 'Driver has stopped. What it did so far stays. To go on, ask it again.'])
  })

  await t.test('the list of a page and the list of extensions end it as well', async () => {
    await run('Drivers.touch(args[0])')
    await attach(0)
    const line = await run(`
      await press(tabs()[0], { button: 2 }); await until(list)
      const line = [...list().querySelectorAll('menuitem')].find(one => one.label === 'Stop Driver')
      list().activateItem(line); await wait(200)
      return [Boolean(line), said()]`)
    assert.deepEqual(line, [true, null])
    await run('Drivers.touch(args[0])')
    await attach(0)
    const row = await run(`
      await press('#open-addons, #unified-extensions-button'); await until(() => $('.glass-row[data-state]'))
      const row = [...all('.glass-row[data-state]')].find(one => one.textContent.includes('Driver'))
      const state = row.querySelector('.glass-note').textContent
      const stop = [...row.querySelectorAll('button')].find(one => one.textContent === 'Stop')
      await press(stop)
      return [state, said()]`)
    assert.deepEqual(row, ['Is using this page now', null])
  })

  await t.test('after a stop it goes on only when the person turns to it', async () => {
    const isWaiting = async () => /^The user has stopped this/.test((await ask('attach', { tabId: tabs[0] })).error)
    const stop = () => run(`await press('#driven-here .driven-stop')`)
    await run('Drivers.touch(args[0]); gBrowser.selectedTab = tabs()[0]')
    await attach(0)
    await stop()
    // It brings a page of its own to the front, and somebody goes on writing or closes it.
    await ask('openTab', `${browser.home}page.html`)
    await run('await until(() => gBrowser.selectedTab.label === "Worker page"); await wait(200); window.count = tabs().length; await key("a")')
    assert.equal(await isWaiting(), true)
    await run('await key("KEY_Control"); await key("w", { accelKey: true }); await until(() => tabs().length < window.count); gBrowser.selectedTab = tabs()[0]')
    assert.equal(await isWaiting(), true)
    await run('gBrowser.selectedBrowser.focus()')
    await ask('openPopup')
    await run('await until(() => all("panel").some(one => one.state === "open")); await wait(300)')
    // An extension compares this with chrome.runtime.id, which has 32 letters.
    const [own] = (await ask('targets')).filter(({ tabId }) => tabId === undefined)
    assert.deepEqual([own.type, own.extensionId], ['page', browser.id.slice(0, 32)])
    await run('await key("a"); all("panel").filter(one => one.state === "open").forEach(one => one.hidePopup()); await wait(200)')
    assert.equal(await isWaiting(), true)
    // One that was there already behind the others, a copy of it, and one in a window of its own.
    const WORKER = 'tabs().find(tab => tab.label === "Worker page")'
    const lies = await run(`return ChromeUtils.importESModule('resource://gre/modules/ExtensionParent.sys.mjs').ExtensionParent.apiManager.global.tabTracker.getId(${WORKER})`)
    await ask('api', 'tabs.update', lies, { active: true })
    await run('await wait(200); gBrowser.selectedBrowser.focus(); await key("a")')
    assert.equal(await isWaiting(), true)
    await run('gBrowser.selectedTab = tabs()[0]')
    await ask('api', 'tabs.duplicate', lies)
    await run('await until(() => gBrowser.selectedTab.label === "Worker page" && !gBrowser.selectedTab.hasAttribute("busy")); await wait(300); gBrowser.selectedBrowser.focus(); await key("a"); gBrowser.removeCurrentTab(); gBrowser.selectedTab = tabs()[0]')
    assert.equal(await isWaiting(), true)
    await ask('api', 'windows.create', { url: [`${browser.home}page.html`] })
    await run(`
      const win = await until(() => [...Services.wm.getEnumerator('navigator:browser')].find(one => one !== window && one.gBrowser?.selectedTab?.label === 'Worker page'))
      win.focus(); win.gBrowser.selectedBrowser.focus(); await wait(200); hands.synthesizeKey('a', {}, win); await wait(100); win.close(); await until(() => win.closed); window.focus(); await wait(200)`)
    assert.equal(await isWaiting(), true)
    // One in another window, which the extension brings to the front. There only the mouse counts.
    await run('Drivers.touch(args[0])')
    const { id: windowId } = await ask('api', 'windows.create', { url: `${browser.home}page.html` })
    const OTHER = `const win = await until(() => [...Services.wm.getEnumerator('navigator:browser')].find(one => one !== window && one.gBrowser?.selectedTab?.label === 'Worker page'));`
    await run(`${OTHER} await wait(300); window.focus(); await until(() => Services.focus.activeWindow === window)`)
    await attach(0)
    await stop()
    await ask('api', 'windows.update', windowId, { focused: true })
    await run(`${OTHER} await until(() => Services.focus.activeWindow === win); win.gBrowser.selectedBrowser.focus(); await wait(200); hands.synthesizeKey('a', {}, win); await wait(100)`)
    assert.equal(await isWaiting(), true)
    await run(`${OTHER} hands.synthesizeMouseAtCenter(win.gBrowser.selectedBrowser, {}, win); await wait(100); win.close(); await until(() => win.closed); window.focus(); await wait(200)`)
    await attach(0)
    await stop()
    // The person turns to it in the list of pages, but not with the keys that take them away from there.
    await run(`await press(${WORKER}); gBrowser.selectedBrowser.focus(); await wait(200); await key("KEY_Control"); await key("c", { accelKey: true })`)
    assert.equal(await isWaiting(), true)
    await run('await key("a"); gBrowser.selectedTab = tabs()[0]')
    await attach(0)
    await stop()
    // The same with the keys.
    await run(`gBrowser.selectedTab = tabs()[(tabs().indexOf(${WORKER}) || 1) - 1]; await key('KEY_PageDown', { ctrlKey: true }); if (gBrowser.selectedTab !== ${WORKER}) throw new Error('Another page'); gBrowser.selectedBrowser.focus(); await wait(200); await key('a'); gBrowser.selectedTab = tabs()[0]`)
    await attach(0)
    await stop()
    // One that the person has opened with the field for addresses.
    await run(`
      await key('t', { accelKey: true }); await wait(300); gURLBar.focus(); gURLBar.value = extension().baseURL + 'page.html'; await key('KEY_Enter')
      await until(() => gBrowser.selectedTab.label === 'Worker page'); gBrowser.selectedBrowser.focus(); await wait(200)`)
    assert.equal(await isWaiting(), true)
    await run('await key("a"); gBrowser.removeCurrentTab(); gBrowser.selectedTab = tabs()[0]')
    await attach(0)
    await detach(0)
    await run('await gone()')
  })

  await t.test('its panel at the side counts, but not for keys when it has opened it by itself', async () => {
    const isWaiting = async () => /^The user has stopped this/.test((await ask('attach', { tabId: tabs[0] })).error)
    const PANEL = `const place = () => SidebarController.browser.contentWindow, page = () => place().document.getElementById('webext-panels-browser')
      const ready = async () => { await until(() => page()?.contentTitle === 'Other page'); await wait(300); page().focus(); await wait(100) }
      const { id } = [...SidebarController.sidebars].map(([id, one]) => ({ id, ...one })).find(one => one.extensionId === args[0]);`
    const open = 'await SidebarController.show(id); await ready();'
    const type = `hands.synthesizeKey('a', {}, place()); await wait(100);`
    const stop = () => run('Drivers.stop(args[0])')
    // Opened after the stop, without the button of the extension.
    await attach(0)
    await stop()
    await run(PANEL + open)
    assert.equal(await isWaiting(), true)
    await run(PANEL + type)
    await attach(0)
    // The press before the stop does not open it any more.
    await run('SidebarController.hide(); await wait(200)')
    const { windowId } = await ask('api', 'tabs.get', tabs[0])
    const show = () => ask('api', 'sidePanel.open', { windowId }).then(() => 'open', ({ message }) => message)
    await run(`extension().tabManager.addActiveTabPermission(gBrowser.selectedTab)`)
    await stop()
    assert.match(await show(), /user gesture/)
    // A press in a page opens it, and somebody goes on writing.
    await run(`const api = await extension().apiManager.asyncGetAPI('webstore', extension()); api.pressed = Date.now()`)
    assert.equal(await show(), 'open')
    await run(PANEL + 'await ready();' + type)
    assert.equal(await isWaiting(), true)
    await run(PANEL + 'const { left, top } = page().getBoundingClientRect(); hands.synthesizeMouseAtPoint(left + 60, top + 40, {}, place()); await wait(100); SidebarController.hide()')
    await attach(0)
    await detach(0)
    await run('await gone()')
  })

  await t.test('a name that nobody can see, or that turns the sentence around', async () => {
    const seen = await run(`
      const names = ['\\u200b', '\\u202eevil\\u0007', 'A\\u200bB', '\\u3164\\u2800\\ufe0f'].map((name, at) => {
        const id = at + '@example.com'
        Drivers.begin({ id, name }, tabs()[0].linkedBrowser.browserId, () => {})
        const words = said()
        Drivers.stop(id)
        return words
      })
      return names`)
    assert.deepEqual(seen, ['0@example.com is using this page', 'evil is using this page', 'AB is using this page', '3@example.com is using this page'])
  })

  await t.test('on the whole screen it lies over the page', async () => {
    await run('Drivers.touch(args[0])')
    await attach(0)
    await run('gBrowser.selectedTab = tabs()[0]; document.documentElement.setAttribute("inDOMFullscreen", "true"); await wait(100)')
    const seen = await run(`
      const over = $('#driven-over'), [x, y] = middle(over.querySelector('.driven-stop'))
      const seen = [over.matches(':popover-open'), over.querySelector('.driven-words').textContent, over.contains(document.elementFromPoint(x, y))]
      document.documentElement.removeAttribute('inDOMFullscreen'); await wait(100)
      return [...seen, over.matches(':popover-open')]`)
    assert.deepEqual(seen, [true, 'Driver is using this page', true, false])
    await detach(0)
    await run('await gone()')
  })

  await t.test('a very long name gives way, and the rest can still be read', async () => {
    const seen = await run(`
      Drivers.begin({ id: 'long@example.com', name: 'The assistant with a name that is much longer than any bar could ever hold' }, tabs()[0].linkedBrowser.browserId, () => {}); await wait(100)
      const line = $('#driven-here .driven-words'), name = line.querySelector('b'), range = document.createRange(); range.selectNode(line.lastChild)
      const end = range.getBoundingClientRect(), stop = box($('#driven-here .driven-stop'))
      const seen = [name.scrollWidth > name.clientWidth, end.right <= stop.left, box($('#driven-here')).right <= box($('#page-star')).left]
      Drivers.stop('long@example.com')
      return seen`)
    assert.deepEqual(seen, [true, true, true])
  })

  assert.deepEqual(await ask('targets').then(all => all.filter(({ attached }) => attached)), [])
  assert.deepEqual(await complaints(browser), [])
})
