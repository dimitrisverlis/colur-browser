// chrome.debugger: who may take which page, what an extension hears when it may not, and how the person sees and ends it.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { driver, skip, slowSite } from './lib/driver.mjs'
import { complaints } from './lib/window.mjs'

/** A link over the whole page, and the page to which it leads. That one calls what our parts put something in front of. */
const LINK = '<!doctype html><title>Link</title><a href="/form" style="position: fixed; inset: 0">Form</a>'
const CHECKED = `<!doctype html><title>Form</title><input id="one"><script>
  check = () => [() => document.hasFocus(), () => one.focus(), () => one.blur()].flatMap(work => { try { work(); return [] } catch (error) { return [String(error)] } })
</script>`
/** Code with all rights in a document: `inside(context, code)`. And whether an extension has a session at a tab. */
const INSIDE = `
  const { Session } = ChromeUtils.importESModule('resource://custom/driving/session.sys.mjs')
  const isUsed = tab => Boolean(Session.of(tab.linkedBrowser.browserId))
  const load = (tab, address) => tab.linkedBrowser.fixupAndLoadURIString(address, { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() })
  const inside = (context, code) => context.currentWindowGlobal.getActor('MarionetteCommands').executeScript(code, [], { sandboxName: 'system', newSandbox: true, timeout: 10_000, filename: 'test', line: 0 })
`

test('taking a page and letting go of it', { skip, timeout: 170_000 }, async t => {
  const browser = await driver(t)
  const { ask, attach, detach, heard, run, send, tabs } = browser

  await t.test('the names are those of Chrome', async () => {
    const { functions, reasons } = await ask('names')
    assert.deepEqual(functions, ['DetachReason', 'TargetInfoType', 'attach', 'detach', 'getTargets', 'onDetach', 'onEvent', 'sendCommand'])
    assert.deepEqual(reasons, { TARGET_CLOSED: 'target_closed', CANCELED_BY_USER: 'canceled_by_user' })
  })

  await t.test('without having taken it there is nothing to do', async () => {
    const [tabId] = tabs
    assert.deepEqual(await ask('send', { tabId }, 'Page.enable'), { error: `Debugger is not attached to the tab with id: ${tabId}.` })
    assert.deepEqual(await ask('detach', { tabId }), { error: `Debugger is not attached to the tab with id: ${tabId}.` })
    assert.deepEqual(await ask('attach', { tabId: 9999 }), { error: 'No tab with given id 9999.' })
    assert.deepEqual(await ask('attach', {}), { error: 'Either tab id or extension id must be specified.' })
    assert.deepEqual(await ask('attach', { tabId }, '9.9'), { error: 'Requested protocol version is not supported: 9.9.' })
    assert.deepEqual((await ask('targets')).filter(({ attached }) => attached), [])
  })

  await t.test('it takes a page, and everybody can see it', async () => {
    const [tabId] = tabs
    assert.deepEqual(await ask('attach', { tabId }), { value: null })
    assert.deepEqual(await ask('attach', { tabId }), { error: `Another debugger is already attached to the tab with id: ${tabId}.` })
    assert.deepEqual((await ask('targets')).filter(({ attached }) => attached).map(one => one.tabId), [tabId])
    const seen = await run(`const sign = $('#driven-here'); return { words: sign.querySelector('.driven-words').textContent, isShown: !sign.hidden, list: tabs().map(tab => tab.hasAttribute('driven')), line: panel(tabs()[0]).hasAttribute('driven') }`)
    assert.deepEqual(seen, { words: 'Driver is using this page', isShown: true, list: [true, false, false, false], line: true })
  })

  await t.test('what nobody knows is said as in Chrome', async () => {
    const [tabId] = tabs
    assert.deepEqual(await ask('send', { tabId }, 'Page.nothing'), { error: `{"code":-32601,"message":"'Page.nothing' wasn't found"}` })
    assert.deepEqual(await ask('send', { tabId }, 'Browser.nothing'), { error: `{"code":-32601,"message":"'Browser.nothing' wasn't found"}` })
  })

  await t.test('it lets go, and the sign stays for a moment', async () => {
    await detach()
    assert.deepEqual(await heard(), [])
    const signs = `[!$('#driven-here').hidden, tabs()[0].hasAttribute('driven')]`
    assert.deepEqual(await run(`return ${signs}`), [true, true])
    assert.deepEqual(await run(`await until(() => $('#driven-here').hidden, 7000); return ${signs}`), [false, false])
  })

  await t.test('the person stops it, and it has to be asked again', async () => {
    const [tabId] = tabs
    await attach()
    assert.equal(await run(`await press('#driven-here .driven-stop'); return $('#toast').textContent.includes('Driver has stopped')`), true)
    assert.deepEqual(await heard('canceled_by_user'), [{ source: { tabId }, reason: 'canceled_by_user' }])
    assert.match((await ask('attach', { tabId })).error, /^The user has stopped this/)
    await run(`Drivers.touch(args[0])`)
    await attach()
    await detach()
  })

  await t.test('it ends with the page', async () => {
    const [, tabId] = tabs
    await attach(1)
    await run(`gBrowser.removeTab(tabs()[1])`)
    assert.deepEqual(await heard('target_closed'), [{ source: { tabId }, reason: 'target_closed' }])
    assert.deepEqual(await ask('send', { tabId }, 'Page.enable'), { error: `No tab with given id ${tabId}.` })
    // The other page still has its sign for a moment.
    assert.equal(await run(`return until(() => $('#driven-here').hidden, 7000)`), true)
  })

  assert.deepEqual(await complaints(browser), [])
})

test('around the use of a page', { skip, timeout: 170_000 }, async t => {
  const browser = await driver(t, { pages: { '/link': LINK, '/form': CHECKED } })
  const { ask, attach, detach, heard, send, tabs, web } = browser
  const run = (code, ...how) => browser.run(INSIDE + code, ...how)
  const go = (which, address, title) => run('load(tabs()[args[1]], args[2]); await until(() => tabs()[args[1]].label === args[3] && !tabs()[args[1]].hasAttribute("busy"))', which, address, title)
  const value = async (expression, how = {}) => (await send('Runtime.evaluate', { expression, returnByValue: true, ...how })).result.value
  const mouse = (type, x = 50, y = 50) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 })

  await t.test('whoever lets go while the next page arrives leaves nothing in it', async () => {
    const left = []
    for (let round = 0; round < 40; round++) {
      if (round === 20) await attach(2)
      await go(0, `${web.url}link`, 'Link')
      await attach()
      await send('Runtime.enable')
      await send('Page.addScriptToEvaluateOnNewDocument', { source: 'window.mine = 1', worldName: 'other' })
      await send('Emulation.setFocusEmulationEnabled', { enabled: true })
      assert.deepEqual(await ask('pressAndLeave', { tabId: tabs[0] }, { x: 50, y: 50 }, round % 20), { value: null })
      await run('await until(() => tabs()[0].label === "Form" && !tabs()[0].hasAttribute("busy"))')
      // With another page in use the other half is still there, and has to be empty.
      const seen = await run(`return JSON.parse(await inside(tabs()[0].linkedBrowser.browsingContext, \`
        const actor = window.windowGlobalChild.getExistingActor('CustomDriven')
        return JSON.stringify([...window.wrappedJSObject.check(), ...Object.keys(actor?.parts ?? {})])\`))`)
      if (seen.length) left.push([round, ...seen])
    }
    await detach(2)
    assert.deepEqual(left, [])
    await heard()
  })

  await t.test('what the extension has pressed does not count for the page any more when it lets go', async () => {
    await go(0, web.url, 'Page one')
    await attach()
    await mouse('mousePressed')
    await mouse('mouseReleased')
    assert.equal(await value('navigator.userActivation.isActive'), true)
    await detach()
    assert.equal(await browser.inPage('return navigator.userActivation.isActive'), false)
  })

  await t.test('pictures and presses go on while the next page does not come', async () => {
    const slow = await slowSite(t)
    await attach()
    await value(`presses = 0; addEventListener('mousedown', () => fetch('/two?' + ++presses)); 1`)
    await send('Page.enable')
    const going = await browser.start('send', { tabId: tabs[0] }, 'Page.navigate', { url: slow.url })
    await slow.asked()
    const waiting = await browser.start('send', { tabId: tabs[0] }, 'Runtime.evaluate', { expression: 'document.title' })
    // The site answers only after all of this.
    assert.ok((await send('Page.captureScreenshot')).data)
    await mouse('mousePressed')
    await mouse('mouseReleased')
    assert.equal(await browser.inPage('return window.presses'), 1)
    assert.ok((await send('Page.captureScreenshot')).data)
    const later = await browser.start('send', { tabId: tabs[0] }, 'Runtime.evaluate', { expression: 'document.title + 2' })
    slow.answer()
    await going()
    assert.deepEqual([(await waiting()).value.result.value, (await later()).value.result.value], ['Late', 'Late2'])
    await detach()
    await heard()
  })

  await t.test('a page that is used is not put to sleep, and afterwards it may be', async () => {
    const may = which => run('return !tabs()[args[1]].undiscardable', which)
    assert.equal(await may(1), true)
    await attach(1)
    assert.equal(await may(1), false)
    await detach(1)
    assert.equal(await may(1), true)
    // Also one that was a window when the extension took it, or that goes back to its place just after the extension has let go.
    const turn = () => run(`tabs()[1].querySelector('.tab-window').click(); await wait(300)`)
    await turn()
    assert.equal(await may(1), false)
    await attach(1)
    await turn()
    assert.equal(await may(1), false)
    await detach(1)
    assert.equal(await may(1), true)
    await turn()
    await attach(1)
    await detach(1)
    assert.equal(await may(1), false)
    await turn()
    await run(`gBrowser.selectedTab = tabs()[0]`)
    assert.equal(await may(1), true)
  })

  await t.test('a page that sleeps comes back as it was, also when its tab began empty', async () => {
    const tabId = await run(`
      const { ExtensionParent } = ChromeUtils.importESModule('resource://gre/modules/ExtensionParent.sys.mjs')
      const tab = gBrowser.addTrustedTab('about:blank'); gBrowser.selectedTab = tab; await wait(300)
      load(tab, args[1]); await until(() => tab.label === 'Page two' && !tab.hasAttribute('busy')); await wait(300)
      await sleep(tab)
      return ExtensionParent.apiManager.global.tabTracker.getId(tab)`, `${web.url}two`)
    assert.deepEqual(await ask('attach', { tabId }), { value: null })
    const { value: said } = await ask('send', { tabId }, 'Runtime.evaluate', { expression: 'document.title' })
    assert.equal(said.result.value, 'Page two')
    await ask('detach', { tabId })
    await run('gBrowser.removeTab(tabs().at(-1))')
  })

  await t.test('a page that writes itself anew with an address of javascript: stays', async () => {
    await go(0, web.url, 'Page one')
    await attach()
    await heard()
    await value(`location.href = 'javascript:"<title>Made</title>text"'; 1`)
    await run('await until(() => tabs()[0].label === "Made")')
    assert.equal(await value('document.title'), 'Made')
    assert.deepEqual(await heard(), [])
    await detach()
  })

  await t.test('a page of before does not come back out of the memory without us', async () => {
    await go(0, web.url, 'Page one')
    await browser.inPage(`location.href = '/two'`)
    await run('await until(() => tabs()[0].label === "Page two" && !tabs()[0].hasAttribute("busy"))')
    await attach()
    await send('Page.enable')
    await send('Page.addScriptToEvaluateOnNewDocument', { source: 'window.mine = 1' })
    await value('history.back(); 1')
    await run('await until(() => tabs()[0].label === "Page one" && !tabs()[0].hasAttribute("busy"))')
    assert.equal(await value('window.mine'), 1)
    await detach()
    await heard()
  })

  await t.test('without the right to its website an extension loses a page, and does not get it again', async () => {
    const [tabId] = tabs
    const CHANGE = `const { ExtensionPermissions } = ChromeUtils.importESModule('resource://gre/modules/ExtensionPermissions.sys.mjs'); await ExtensionPermissions[args[1]](args[0], { permissions: [], origins: ['<all_urls>'], data_collection: [] }, extension())`
    await run(`${CHANGE.replaceAll('args[1]', '"add"')}`)
    await attach()
    await run(CHANGE, 'remove')
    assert.deepEqual(await heard('target_closed'), [{ source: { tabId }, reason: 'target_closed' }])
    assert.equal(await run('return isUsed(tabs()[0])'), false)
    assert.match((await ask('attach', { tabId })).error, /^Cannot access contents of the page/)
    await run(CHANGE, 'add')
    await attach()
    await detach()
  })

  assert.deepEqual(await complaints(browser), [])
})

test('the background of an extension that uses a page', { skip, timeout: 120_000 }, async t => {
  const browser = await driver(t, { settings: { 'extensions.background.idle.timeout': 500 } })
  const { attach, detach, run, send } = browser
  const state = () => run('return extension().backgroundState')
  const asleep = () => run('return until(() => extension().backgroundState === "stopped")')

  await t.test('it does not fall asleep, whoever has taken the page', async () => {
    assert.equal(await asleep(), true)
    await attach()
    await run('await wait(1500)')
    assert.equal(await state(), 'running')
    // It was asleep when the page was taken, and wakes up with an event.
    await run('await extension().terminateBackground({ disableResetIdleForTest: true }); await until(() => extension().backgroundState === "stopped")')
    await send('Page.enable')
    await run('await wait(1500)')
    assert.equal(await state(), 'running')
    await detach()
    assert.equal(await asleep(), true)
  })

  await t.test('when the process of the extensions ends, what they hold goes on', async () => {
    await attach()
    await send('Fetch.enable', { patterns: [{ urlPattern: '*two*' }] })
    await browser.inPage(`fetch('/two?held').then(({ status }) => (document.title = 'Got ' + status))`)
    await browser.heard('Fetch.requestPaused')
    assert.equal(await run('return tabs()[0].label'), 'Page one')
    await run(`
      const [view] = extension().views
      Cc['@mozilla.org/processtools-service;1'].getService(Ci.nsIProcessToolsService).kill(view.xulBrowser.browsingContext.currentWindowGlobal.osPid)`)
    assert.equal(await run('await until(() => tabs()[0].label !== "Page one"); return tabs()[0].label'), 'Got 200')
    assert.deepEqual(await run('return Drivers.pagesOf(args[0])'), [])
  })
})
