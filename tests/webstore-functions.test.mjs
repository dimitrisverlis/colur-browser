// What Chrome gives to extensions and our engine has not, proved by two small extensions that are written in Chrome's way:
// one with a worker, a small window, a panel at the side, a page that nobody sees and scripts in web pages (lib/worker), and
// one with a module as its worker, a page in the developer tools and one in a box without rights (lib/module).
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { root } from '../scripts/moz.mjs'
import { crx, maker, nameOfExtension, nameOfStore, skip, store, zip } from './lib/crx.mjs'
import { complaints, trial } from './lib/window.mjs'

const sold = store()
function filesOf(name) {
  const folder = path.join(root, 'tests', 'lib', name)
  const all = readdirSync(folder, { recursive: true, withFileTypes: true }).filter(one => one.isFile())
  return Object.fromEntries(all.map(one => path.join(one.parentPath, one.name)).map(file => [path.relative(folder, file).replaceAll('\\', '/'), readFileSync(file)]))
}
const files = {
  ...filesOf('worker'),
  // The engine reads a file of this size in several pieces.
  'large.js': `globalThis.large = '${'x'.repeat(250_000)}'`,
}
const modules = { ...Object.fromEntries(['answer.js', 'page.html', 'page.js', 'panel.html', 'panel.js'].map(name => [name, files[name]])), ...filesOf('module') }
/** The same rules for requests twice: in a list of the package, and to be added while it runs. */
const rules = { listed: JSON.parse(files['rules.json']), added: JSON.parse(String(files['rules.json']).replaceAll('/listed/', '/added/')) }
const dot = { type: 'image/svg+xml', body: files['pictures/dot.svg'] }
const ruled = Object.fromEntries([...rules.listed, ...rules.added].map(({ condition }) => [condition.urlFilter, dot]))
/** An extension of the usual kind that has locked one of its pages into a box itself. That page would like to read a file. */
const locked = zip({
  'manifest.json': JSON.stringify({ manifest_version: 3, name: 'Locked', version: '1', browser_specific_settings: { gecko: { id: 'locked@custom.invalid' } } }),
  'page.html': '<!doctype html><script src="page.js"></script><iframe sandbox="allow-scripts" src="box.html"></iframe>',
  'page.js': "addEventListener('message', ({ data }) => (document.title = data))",
  'box.html': '<!doctype html><script src="box.js"></script>',
  'box.js': "fetch('manifest.json').then(() => 'has read it', () => 'cannot read it').then(said => parent.postMessage(said, '*'))",
})
const page = `<!doctype html><title>Page</title><h1>Hello</h1><img src="/dot.png" alt=""><button id="open" style="position: fixed; inset: 0 auto auto 0; width: 200px; height: 100px">Open</button>`

const HELP = `
  const [id] = args
  const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs')
  const { ExtensionParent } = ChromeUtils.importESModule('resource://gre/modules/ExtensionParent.sys.mjs')
  const until = async (test, ms = 5000) => { const end = Date.now() + ms; for (;;) { const value = await test(); if (value || Date.now() > end) return value; await wait(50) } }
  const extension = () => WebExtensionPolicy.getByID(id).extension
  const isOpen = () => SidebarController.isOpen && SidebarController.sidebars.get(SidebarController.currentID).extensionId === id
  const sleep = async () => { await extension().terminateBackground({ ignoreDevToolsAttached: true, disableResetIdleForTest: true }); return extension().backgroundState }
  /** The button in the web page, pressed as a person does. */
  const pressInPage = async () => { const { left, top } = gBrowser.selectedBrowser.getBoundingClientRect(); await press([left + 60, top + 50]) }
  const show = async at => { gBrowser.selectedTab = tabs()[at]; await wait(300) }
`

/** A program on this computer that says one word to whoever connects. */
async function program(t) {
  const server = http.createServer()
  server.on('upgrade', ({ headers }, socket) => {
    const answer = createHash('sha1').update(`${headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${answer}\r\n\r\n`)
    socket.write(Buffer.from([0x81, 5, ...Buffer.from('hello')]))
    socket.on('error', () => {})
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.closeAllConnections())
  t.after(() => server.close())
  return `ws://127.0.0.1:${server.address().port}/`
}

test('functions of Chrome', { skip, timeout: 170_000 }, async t => {
  const made = maker()
  const id = `${nameOfExtension(made)}@webstore.invalid`
  const place = mkdtempSync(path.join(os.tmpdir(), 'functions-'))
  t.after(() => rmSync(place, { recursive: true, force: true }))
  const browser = await trial(t, {
    settings: { 'custom.webstore.test.key': nameOfStore(sold), 'security.notification_enable_delay': 0, 'xpinstall.signatures.required': false },
    pages: { '/two': page, '/three': page, ...ruled },
  })
  const run = (code, ...more) => browser.hands(HELP + code, id, ...more)

  const add = async (name, content, by) => {
    const file = path.join(place, `${name}.crx`)
    writeFileSync(file, by ? crx(content, { maker: by, store: sold }) : content)
    return run(
      `const file = Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile)
       file.initWithPath(args[1])
       const install = await AddonManager.getInstallForFile(file, 'application/x-xpinstall', { source: 'webstore' })
       const addon = await install.install()
       const policy = WebExtensionPolicy.getByID(addon.id)
       if (policy.extension.manifest.background) await policy.extension.promiseBackgroundStarted()
       return policy.mozExtensionHostname`,
      file,
    )
  }
  const host = await add('worker', files, made)
  // The test speaks with every place of the extension from one of its pages.
  await browser.goto(`moz-extension://${host}/page.html`)
  const ask = (where, what, ...how) => browser.page('return JSON.parse(JSON.stringify((await window.ask(...args)) ?? null))', where, what, ...how)

  const button = 'ExtensionParent.apiManager.global.browserActionFor(extension())'
  const noPress = { open: '`sidePanel.open()` may only be called in response to a user gesture.', request: 'This function must be called during a user gesture' }
  const [, two, three] = await browser.page('return (await chrome.tabs.query({})).map(({ id }) => id)')

  await t.test('the worker loads more scripts, also large ones, and knows where it is', async () => {
    assert.equal(await ask('worker', 'imported'), 'small,const,250000')
    assert.deepEqual([await ask('worker', 'importMissing'), await ask('worker', 'importOutside'), await ask('worker', 'importBroken')].map(({ error }) => error), ['Cannot load nowhere.js', 'Not a file of this extension: https://example.com/x.js', 'broken on purpose'])
    assert.equal(await ask('worker', 'place'), '/back/worker.js,the worker,true,true,undefined')
  })

  await t.test('it is new only once, and not each time it is woken', async () => {
    assert.deepEqual([await ask('worker', 'events'), await ask('worker', 'starts')], [['install', 'activate', 'installed: install'], 1])
    assert.equal(await run('return sleep()'), 'stopped')
    assert.deepEqual([await ask('worker', 'events'), await ask('worker', 'starts')], [[], 2])
  })

  await t.test('it has its name and its manifest as in Chrome', async () => {
    const letters = nameOfExtension(made)
    const { manifest, ...names } = await ask('worker', 'names')
    assert.deepEqual(names, { id: letters, self: letters, name: 'Worker', worker: 'back/worker.js', version: '1.2', back: `https://${letters}.chromiumapp.org/done`, words: 'Hello you' })
    assert.equal(manifest, Object.keys(JSON.parse(files['manifest.json'])).join())
    const { id: from, documentLifecycle, url } = await ask('worker', 'sender')
    assert.deepEqual([from, documentLifecycle, url], [letters, 'active', `moz-extension://${host}/page.html`])
  })

  await t.test('whoever calls with a function at the end hears why something failed', async () => {
    const no = what => ['nothing', `${what} is not available in this browser.`, 'undefined']
    assert.deepEqual(await ask('worker', 'callbacks'), {
      good: [[], 'none', 'undefined'],
      tab: ['nothing', 'No tab with id: 987654.', 'undefined'],
      window: ['nothing', 'No window with id: 987654.', 'undefined'],
      attach: ['nothing', 'No tab with given id 987654.', 'undefined'],
      record: no('chrome.tabCapture'),
      screen: ['', 'chrome.desktopCapture is not available in this browser.', 'undefined'],
      token: no('chrome.identity.getAuthToken'),
      proxy: no('chrome.proxy'),
      awake: no('chrome.power'),
      discard: 'No tab with id: 987654.',
      enabled: [true, 'none', 'undefined'],
      menu: [['nothing', 'none', 'undefined'], ['nothing', 'Cannot create item with duplicate id one', 'undefined']],
    })
    assert.deepEqual(await ask('worker', 'promises'), {
      tab: { error: 'Could not establish connection. Receiving end does not exist.' },
      window: { error: 'No window with id: 987654.' },
      page: { error: 'Cannot access a chrome:// URL' },
      attach: { error: 'No tab with given id 987654.' },
    })
    assert.equal(await ask('worker', 'vpn'), 'not_controllable')
    assert.deepEqual(await ask('worker', 'otherVpn'), { error: 'chrome.proxy is not available in this browser.' }, 'nor is there another way to it')
    assert.equal(await ask('worker', 'none'), 'undefined,undefined')
    assert.equal(await ask('worker', 'noProgram'), 'Specified native messaging host not found.,port')
    assert.deepEqual(await ask('worker', 'nobody'), ['Could not establish connection. Receiving end does not exist.', 'undefined', 'Attempting to use a disconnected port object'])
  })

  await t.test('a page that nobody sees works for the worker, also while that sleeps', async () => {
    assert.deepEqual([await ask('worker', 'hidden'), await ask('worker', 'unhide')], [{ has: false, contexts: [] }, { error: 'No current offscreen document.' }])
    const wrong = []
    for (const how of [{ reasons: [] }, { reasons: ['FUN'] }, { url: 'nowhere.html' }, { url: 'https://example.com/' }]) wrong.push((await ask('worker', 'hide', how)).error)
    assert.deepEqual(wrong, ["Error at property 'reasons': it needs at least one of offscreen.Reason.", "Error at property 'reasons': it needs at least one of offscreen.Reason.", 'Page failed to load.', 'Invalid URL.'])
    assert.deepEqual([await ask('worker', 'hide'), await ask('worker', 'hide')], [{}, { error: 'Only a single offscreen document may be created.' }])
    assert.deepEqual([await ask('worker', 'hidden'), await ask('worker', 'contexts')], [{ has: true, contexts: ['OFFSCREEN_DOCUMENT,/hidden.html'] }, 'BACKGROUND,OFFSCREEN_DOCUMENT,TAB'])
    assert.deepEqual([await ask('hidden', 'here'), await ask('hidden', 'runtime')], ['runtime', 'connect,getURL,id,lastError,onConnect,onConnectExternal,onMessage,onMessageExternal,sendMessage'])
    assert.equal(await ask('worker', 'toPages', 'one'), 'heard one')
    assert.deepEqual(await ask('worker', 'silence'), ['nothing', 'The message port closed before a response was received.', 'undefined'])
    assert.equal(await run('return sleep()'), 'stopped')
    assert.equal(await ask('hidden', 'parse', '<p>still here</p>'), 'still here')
    assert.deepEqual([await ask('hidden', 'heard'), await ask('hidden', 'tellWorker')], [[{ word: 'one' }], 3])
    assert.equal(await ask('worker', 'tangled'), 'true,{"a":1}', 'what cannot be copied is left out of a message')
    assert.deepEqual([await ask('worker', 'unhide'), (await ask('worker', 'hidden')).has], [{}, false])
  })

  await t.test('a connection lasts as long as the worker is awake', async () => {
    const heard = () => browser.page('return window.heard')
    await browser.page(`
      window.heard = []
      const port = chrome.runtime.connect({ name: 'page' })
      port.onMessage.addListener(word => window.heard.push(word))
      port.onDisconnect.addListener(() => window.heard.push(['end', chrome.runtime.lastError ?? null]))
      port.postMessage('one')
      await new Promise(resolve => setTimeout(resolve, 200))`)
    assert.deepEqual(await heard(), ['page heard one'])
    assert.equal(await run('return sleep()'), 'stopped')
    assert.deepEqual(await heard(), ['page heard one', ['end', null]])
  })

  await t.test('scripts in web pages have what they have in Chrome', async () => {
    assert.equal(await ask([two, 'script'], 'onWindow'), `true,true,${nameOfExtension(made)}`)
    assert.deepEqual([await ask([two, 'script'], 'toMain'), await ask([two, 'script'], 'manifest'), await ask([two, 'script'], 'who')], ['hello undefined', 'Worker', 'true,active'])
    assert.equal(await ask([two, 'script'], 'own'), 'dingding,true,true,true,false')
    assert.equal(await ask([two, 'script'], 'handOver'), 'true,hellohello,hello undefined')
    assert.equal(await ask([two, 'script'], 'background'), `url("moz-extension://${host}/pictures/dot.svg")`)
    await assert.rejects(ask([two, 'script'], 'session'), /Access to storage is not allowed from this context/)
    await ask('worker', 'openSession', true)
    await ask('worker', 'setSession', { a: 1 })
    assert.deepEqual([await ask([two, 'script'], 'session'), await ask([two, 'script'], 'heard')], [{ secret: { a: 1 } }, ['session secret']])
    await ask([two, 'script'], 'setSession', 'of a script')
    assert.deepEqual(await ask('worker', 'getSession'), { secret: 'of a script' })
  })

  await t.test('a page of the extension inside a web page has what scripts there have', async () => {
    await ask([two, 'script'], 'frame')
    assert.equal(await ask([two, 'inside'], 'who'), true)
    const address = `moz-extension://${host}/inside.html`
    assert.deepEqual([await ask([two, 'script'], 'frame', true), await ask([two, 'script'], 'frame', true, true)], [address, address], "also under Chrome's own word")
    const { frameId, id: from, tab, url } = await ask([two, 'inside'], 'askWorker')
    assert.deepEqual([frameId > 0, tab.id, from, url], [true, two, nameOfExtension(made), `moz-extension://${host}/inside.html`])
    assert.deepEqual(await ask([two, 'inside'], 'has'), ['Worker', 'of a script', 7, true])
  })

  await t.test("Chrome's own word for the files of an extension leads to them, but not for web pages", async () => {
    const picture = `const picture = new Image(); return new Promise(resolve => { picture.onload = () => resolve(picture.naturalWidth); picture.onerror = () => resolve('no'); picture.src = 'chrome-extension://' + args[0] + '/pictures/dot.svg' })`
    assert.equal(await browser.page(picture, nameOfExtension(made)), 7)
    assert.equal(await browser.page("return (await (await fetch('chrome-extension://' + chrome.runtime.id + '/back/data.json')).json()).beside"), 'the worker')
    assert.equal(await ask('worker', 'chromeAddress'), true)
    assert.equal(await ask([two, 'script'], 'picture'), 7)
    assert.equal(await ask([two, 'script'], 'pictureOfPage'), 'no')
  })

  await t.test('names of files count from the top of the package, also for a page in a folder', async () => {
    const page = await run('const tab = gBrowser.addTrustedTab(args[1]); await until(() => tab.label === "In a folder"); return ExtensionParent.apiManager.global.tabTracker.getId(tab)', `moz-extension://${host}/folder/deep.html`)
    assert.deepEqual(await ask('deep', 'open'), ['Small window', 'Panel', 'Small window'])
    assert.deepEqual(await ask('deep', 'send', two), ['Page', 'rgb(1, 2, 3)', 'rgb(0, 0, 0)', 'named.js', 'named.css'])
    await run('gBrowser.removeTab(ExtensionParent.apiManager.global.tabTracker.getTab(args[1]))', page)
  })

  await t.test('rules for requests mean the same as in Chrome, in a list of the package and when they are added later', async () => {
    await ask('worker', 'addRules', rules.added)
    assert.equal(await browser.page('return chrome.declarativeNetRequest.ResourceType.WEBTRANSPORT'), 'webtransport')
    // The third is not meant for this site, the others have a condition or a kind of request that does not exist here.
    assert.deepEqual(await ask('worker', 'pictures', two, Object.keys(ruled)), ['/listed/3', '/listed/5', '/listed/6', '/added/3', '/added/5', '/added/6'])
  })

  await t.test('messages on the desktop have buttons, and can change', async () => {
    // Nobody shall see these. So the test takes the place of the desktop.
    await run(`
      const shown = (window.shownAlerts = [])
      const desktop = {
        QueryInterface: ChromeUtils.generateQI(['nsIAlertsService']),
        showAlert(alert, listener) { shown.push({ alert, listener }); listener.observe(null, 'alertshow', '') },
        closeAlert(name) { for (const one of shown) if (one.alert.name === name) one.listener.observe(null, 'alertfinished', '') },
      }
      Components.manager.QueryInterface(Ci.nsIComponentRegistrar).registerFactory(Services.uuid.generateUUID(), 'desktop', '@mozilla.org/alerts-service;1', { createInstance: iid => desktop.QueryInterface(iid) })`)
    const shown = () => run("return window.shownAlerts.splice(0).map(({ alert }) => ({ name: alert.name, title: alert.title, text: alert.text, buttons: alert.actions.map(({ title }) => title), stays: alert.requireInteraction }))")
    const options = { type: 'basic', iconUrl: 'pictures/dot.svg', title: 'Title', message: 'Words' }
    assert.equal(await ask('worker', 'allowed'), 'granted')
    assert.equal(await ask('worker', 'notify', 'one', { ...options, buttons: [{ title: 'Yes' }, { title: 'No' }], requireInteraction: true }), 'one')
    await run('await until(() => window.shownAlerts.length)')
    await run("const [{ alert, listener }] = window.shownAlerts; listener.observe(alert.actions[1], 'alertclickcallback', '')")
    assert.deepEqual([await shown(), await ask('worker', 'buttons')], [[{ name: 'one', title: 'Title', text: 'Words', buttons: ['Yes', 'No'], stays: true }], [['one', 1]]])
    assert.deepEqual([await ask('worker', 'renew', 'one', { message: 'Other words' }), await ask('worker', 'renew', 'nobody', {})], [true, false])
    await run('await until(() => window.shownAlerts.length)')
    assert.deepEqual([await shown(), await ask('worker', 'ended')], [[{ name: 'one', title: 'Title', text: 'Other words', buttons: ['Yes', 'No'], stays: true }], []])
    assert.notEqual(await ask('worker', 'notify', options), '')
    await run('await until(() => window.shownAlerts.length)')
    assert.deepEqual((await shown()).map(({ buttons, stays }) => [buttons, stays]), [[[], false]])
  })

  /** Whether the place at the side is open, and which page is in front there. Those of other tabs go on behind it. */
  const seen = `
    await wait(500)
    const { pathname, search } = URL.parse(isOpen() && SidebarController.browser.contentDocument.getElementById('webext-panels-browser')?.currentURI.spec) ?? {}
    return { open: isOpen(), at: pathname ? pathname + search : null }`
  const panel = async () => ({ ...(await run(seen)), told: await ask('worker', 'panel') })
  const opened = (path, tabId) => ({ opened: { path, ...(tabId ? { tabId } : {}) }, inWindow: 'number' })
  const closed = (path, tabId) => ({ closed: { path, ...(tabId ? { tabId } : {}) }, inWindow: 'number' })

  await t.test('the panel opens after a press in a web page, and never without one', async () => {
    assert.deepEqual([await ask('worker', 'open', { tabId: two }), await ask('worker', 'want', 'history')], [{ error: noPress.open }, { error: noPress.request }])
    assert.equal(await run('await show(1); await pressInPage(); return until(isOpen)'), true)
    assert.equal(await ask('worker', 'opened'), 'open')
    assert.deepEqual(await panel(), { open: true, at: '/panel.html', told: [opened('panel.html')] })
  })

  await t.test('every page can have its own panel, or none', async () => {
    assert.deepEqual(await ask('worker', 'setPanel', { tabId: three, path: 'panel.html?three' }), {})
    assert.deepEqual([await ask('worker', 'getPanel', { tabId: three }), await ask('worker', 'getPanel', {})], [{ path: 'panel.html?three', enabled: true, tabId: three }, { path: 'panel.html', enabled: true }])
    await run('await show(2)')
    assert.deepEqual(await panel(), { open: true, at: '/panel.html', told: [] }, 'its own is not open yet')
    assert.deepEqual(await ask('worker', 'open', { tabId: three }), {})
    assert.deepEqual(await panel(), { open: true, at: '/panel.html?three', told: [opened('panel.html?three', three)] })
    await run('await show(1)')
    assert.deepEqual(await panel(), { open: true, at: '/panel.html', told: [] })
    await ask('worker', 'setPanel', { tabId: two, enabled: false })
    assert.deepEqual(await panel(), { open: false, at: null, told: [] })
    assert.match((await ask('worker', 'open', { tabId: two })).error, /^No active side panel for tabId: /)
    await run('await show(2)')
    assert.deepEqual(await panel(), { open: true, at: '/panel.html?three', told: [] }, 'back where it was open')
  })

  await t.test('it closes by the extension and by the cross above it', async () => {
    assert.deepEqual(await ask('worker', 'close', { tabId: three }), {})
    assert.deepEqual(await panel(), { open: true, at: '/panel.html', told: [closed('panel.html?three', three)] }, 'the one for all pages is left')
    assert.match((await ask('worker', 'close', { tabId: three })).error, /^No active side panel for tabId: /)
    await run("$('#sidebar-box .glass-bar button').click()")
    assert.deepEqual(await panel(), { open: false, at: null, told: [closed('panel.html')] })
    assert.deepEqual([await ask('worker', 'close', { tabId: three }), await ask('worker', 'close', {})], [{}, { error: 'At least one of `tabId` and `windowId` must be provided' }])
    assert.match((await ask('worker', 'setPanel', { path: 'https://example.com/' })).error, /^Not a page of this extension/)
  })

  await t.test('it opens with keys', async () => {
    assert.equal(await run("await key('u', { altKey: true, shiftKey: true }); return until(isOpen)"), true)
    assert.deepEqual([await ask('worker', 'opened'), (await panel()).told], ['open', [opened('panel.html')]])
    await run("SidebarController.hide()")
  })

  await t.test('the button of the extension opens it, also after its worker has slept', async () => {
    const toggle = `${button}.triggerAction(window); await wait(500); return isOpen()`
    assert.deepEqual([await ask('worker', 'getBehavior'), await run(toggle), await ask('worker', 'presses')], [{ openPanelOnActionClick: false }, false, [three]])
    await ask('worker', 'panel')
    await ask('worker', 'setBehavior', { openPanelOnActionClick: true })
    assert.equal(await run('return sleep()'), 'stopped')
    assert.deepEqual([await run(toggle), await run(toggle), await run(toggle)], [true, false, true])
    assert.deepEqual([await ask('worker', 'getBehavior'), await ask('worker', 'presses'), await ask('worker', 'panel')], [{ openPanelOnActionClick: true }, [], [opened('panel.html?three', three), closed('panel.html?three', three), opened('panel.html?three', three)]])
    await ask('worker', 'setBehavior', { openPanelOnActionClick: false })
  })

  await t.test('a press counts for a while when an extension asks for more, also when its worker asks', async () => {
    const answer = button => run(`
      const popup = $('#notification-popup'), question = await until(() => popup.state === 'open' && popup.querySelector('popupnotification'))
      await wait(100)
      const from = question.querySelector('b').textContent
      question.${button}.click()
      await until(() => popup.state === 'closed')
      return from`)
    await run('await show(0); const { left, top } = gBrowser.selectedBrowser.getBoundingClientRect(); await press([left + 30, top + 20])')
    assert.deepEqual([await answer('button'), await answer('secondaryButton')], ['Worker', 'Worker'])
    assert.deepEqual(await browser.page('while (window.answers.length < 3) await new Promise(resolve => setTimeout(resolve, 20)); return window.answers'), [false, true, { value: false }])
  })

  await t.test('of a private window it hears nothing, and gets no panel in there', async () => {
    const [tabId, windowId] = await run(`
      const { tabTracker, windowTracker } = ExtensionParent.apiManager.global
      window.secret = OpenBrowserWindow({ private: true })
      await until(() => window.secret.gBrowserInit?.delayedStartupFinished)
      return [tabTracker.getId(window.secret.gBrowser.selectedTab), windowTracker.getId(window.secret)]`)
    const tab = { error: `No tab with id: ${tabId}.` }
    await ask('worker', 'panel')
    assert.deepEqual([await ask('worker', 'setPanel', { tabId, path: 'panel.html' }), await ask('worker', 'open', { tabId }), await ask('worker', 'close', { tabId })], [tab, tab, tab])
    await assert.rejects(ask('worker', 'getPanel', { tabId }), { message: new RegExp(tab.error) })
    assert.deepEqual(await ask('worker', 'open', { windowId }), { error: `No window with id: ${windowId}.` })
    assert.deepEqual([await ask('worker', 'panel'), await run('const side = window.secret.SidebarController.isOpen; window.secret.close(); return side')], [[], false])
  })

  await t.test('and many small things', async () => {
    assert.deepEqual([await ask('worker', 'may'), await ask('worker', 'alarm'), await ask('worker', 'screens')], ['true,false,true,true', 'later', true])
    assert.equal(await ask('worker', 'sizes'), '10485760,10485760,8192,512')
    assert.deepEqual(await ask('worker', 'managed'), [{}, { a: 1 }])
    assert.equal(await ask('worker', 'call', await program(t)), 'hello', 'it can speak with programs on this computer')
    assert.equal(await ask('worker', 'picture'), '/small.html')
    await run(`${button}.triggerAction(window); await wait(500)`)
    assert.equal(await ask('small', 'title'), 'Small window')
    await run("all('panel').find(one => one.state === 'open' && one.querySelector('browser')).hidePopup()")
    await ask('worker', 'noPopup')
    // Linux has no voices by itself.
    if (process.platform !== 'linux') assert.match(await ask('worker', 'say', 'Some words'), /^start,(word,)*end$/)
    await run('gBrowser.reloadTab(tabs()[1]); await wait(900)')
    const seen = await ask('worker', 'requests')
    assert.deepEqual(seen.find(({ path }) => path === '/dot.png'), { initiator: browser.web.url.slice(0, -1), path: '/dot.png', frameType: 'outermost_frame' })
  })

  await t.test('a worker can be a module, with parts of its own', async () => {
    const other = await add('module', modules, maker())
    await browser.goto(`moz-extension://${other}/page.html`)
    assert.deepEqual([await ask('module', 'parts'), await ask('module', 'events')], ['wordword,true,the module', ['install', 'activate']])
    assert.equal(await browser.page('return [typeof chrome.sidePanel, typeof chrome.offscreen].join()'), 'undefined,undefined', 'nobody has allowed these')
  })

  await t.test('an extension removes what single websites have stored', async () => {
    const [here, elsewhere] = [{ origins: [new URL(browser.web.url).origin] }, { origins: ['https://example.com'] }]
    const all = { cacheStorage: true, cookies: true, localStorage: true, webSQL: true }
    assert.equal(await ask('module', 'remove', two, elsewhere, all), 'fine | cookie=1 | item | cache')
    assert.equal(await ask('module', 'remove', two, { excludeOrigins: here.origins }, all), 'fine | cookie=1 | item | cache')
    assert.equal(await ask('module', 'remove', two, here, { cookies: true, history: true }), "At least one data type doesn't support filtering by origin. | cookie=1 | item | cache")
    assert.equal(await ask('module', 'remove', two, here, { cacheStorage: true }), 'fine | cookie=1 | item | ')
    assert.equal(await ask('module', 'remove', two, here, { cookies: true, localStorage: true }), 'fine |  |  | cache')
  })

  await t.test('it gets the small pictures of websites', async () => {
    const seen = await browser.page(
      `const address = new URL(chrome.runtime.getURL('/_favicon/'))
       address.searchParams.set('pageUrl', args[0])
       address.searchParams.set('size', '24')
       const picture = new Image()
       picture.src = address.href
       await picture.decode()
       return [picture.naturalWidth, (await (await fetch(address)).blob()).type]`,
      browser.web.url,
    )
    assert.deepEqual(seen, [24, 'image/png'])
  })

  await t.test('some of its pages live in a box, and may run texts as scripts there', async () => {
    const said = await browser.page(`
      const frame = document.createElement('iframe')
      const heard = new Promise(resolve => addEventListener('message', ({ data, origin, source }) => source === frame.contentWindow && resolve([data, origin])))
      frame.addEventListener('load', () => frame.contentWindow.postMessage('fetch("back/data.json").then(answer => answer.json()).then(({ beside }) => beside + 6 * 7)', '*'))
      frame.src = 'box.html'
      document.body.append(frame)
      const [said, origin] = await heard
      // The next page in the same frame is a usual one.
      const next = new Promise(resolve => frame.addEventListener('load', resolve, { once: true }))
      frame.src = 'panel.html'
      await next
      return [said, origin, frame.contentDocument?.title, typeof frame.contentWindow.chrome?.runtime]`)
    assert.deepEqual(said, ['the module42,null,undefined', 'null', 'Panel', 'object'])
  })

  await t.test('but nobody else gets out of a box by that', async () => {
    const other = await add('locked', locked)
    await run('const tab = (gBrowser.selectedTab = gBrowser.addTrustedTab(args[1])); await until(() => /it$/.test(tab.label)); window.said = tab.label; gBrowser.removeTab(tab)', `moz-extension://${other}/page.html`)
    assert.equal(await run('return window.said'), 'cannot read it')
  })

  await t.test('it has a page in the developer tools', async () => {
    await run(`
      const { require } = ChromeUtils.importESModule('resource://devtools/shared/loader/Loader.sys.mjs')
      window.tools = await require('devtools/client/framework/devtools').gDevTools.showToolboxForTab(tabs()[1], { toolId: 'webconsole' })`)
    // Its page comes a little after them.
    const isThere = () => ask('tools', 'name').then(() => true, () => false)
    for (let tries = 0; tries < 60 && !(await isThere()); tries++) await new Promise(resolve => setTimeout(resolve, 50))
    assert.deepEqual([await ask('tools', 'name'), await ask('tools', 'title')], ['Module,32', 'Page'])
    assert.deepEqual([await ask('tools', 'panel'), await ask('tools', 'side')], ['function', 'function'])
    await run('await window.tools.selectTool(window.tools.getAdditionalTools()[0].id)')
    assert.equal(await ask('panel', 'address'), '/panel.html')
    assert.deepEqual(await run('const names = window.tools.getAdditionalTools().map(({ label }) => label); await window.tools.destroy(); return names'), ['Module'])
  })

  await t.test('nothing went wrong on the way', async () => {
    assert.deepEqual(await complaints(browser), [])
    const errors = await run("return Services.console.getMessageArray().filter(one => one instanceof Ci.nsIScriptError && !(one.flags & 1) && one.sourceName.includes('custom/webstore')).map(one => one.errorMessage)")
    assert.deepEqual(errors, ['NS_ERROR_FILE_NOT_FOUND: Not a file of this extension'], 'only the web page did not get its picture')
  })
})
