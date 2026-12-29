// The whole way from the button of an extension to a finished action, without chrome.debugger itself: signing in without a window, a website of
// the maker in the panel, messages between all of them, tabs, and what goes on behind other tabs. The extension is made like Claude, and in small
// parts like ChatGPT, and the websites do what theirs do. All of them exist only while this runs.
//
// Two things need the compiled engine (patches/webstore-origins.patch), and nobody can try them in the quick build: what the website sees of the
// page around it (location.ancestorOrigins, event.origin). Here it takes the address that it finds there.
//
// The second test has several extensions that share the place at the side, also an ordinary one.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { crx, maker, nameOfStore, store, zip } from './lib/crx.mjs'
import { driver, skip } from './lib/driver.mjs'
import { identity } from './lib/identity.mjs'
import { complaints, trial } from './lib/window.mjs'

/* ---- The websites. shop.test belongs to the maker of the extension, quiet.test is a page that somebody reads, and other.test has nothing to do
 * with any of this. */

const reports = `const tell = (what, value) => fetch('/tell?' + what, { method: 'POST', body: JSON.stringify(value) })`

const PAGES = {
  '/read': () => ({
    body: `<!doctype html><title>Read</title><p>Words of the page</p><script>
      addEventListener('paste', event => {
        const { clipboardData: data } = event
        event.preventDefault()
        document.title = [data.getData('text/plain'), data.getData('text/html'), ...Array.from(data.files, ({ name }) => name)].join()
      })
      addEventListener('copy', event => (event.preventDefault(), event.clipboardData.setData('text/plain', 'copied')))
    </script>`,
  }),
  '/next': () => ({ body: '<!doctype html><title>Next</title>' }),
  '/file': () => ({ headers: { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="file.bin"' }, body: 'abc' }),
  '/echo': ({ origin = 'none' }) => ({ headers: { 'access-control-allow-origin': origin }, body: origin }),
  '/login': () => ({ headers: { 'set-cookie': 'signed=in; Path=/; Secure; SameSite=Lax' }, body: 'fine' }),
  // The page itself decides, and only for whoever has no tab around it.
  '/authorize': (headers, name) => ({
    body: `<!doctype html><title>Authorize</title><script>
      addEventListener('load', () => setTimeout(async () => {
        const { isInTab } = await chrome.runtime.sendMessage('${name}', 'who')
        if (!isInTab && document.cookie.includes('signed=in')) location.replace('https://${name}.chromiumapp.org/back?code=1')
      }, 100))</script>`,
  }),
  '/chat': (headers, name) => ({
    headers: { 'content-security-policy': `img-src 'self'; frame-ancestors 'self' chrome-extension://${name} chrome-extension://${'b'.repeat(32)}` },
    body: `<!doctype html><title>Chat</title><button style="position: fixed; inset: 0; width: 100%; height: 100%">Chat</button><script>
      ${reports}
      const around = location.ancestorOrigins[0]
      addEventListener('message', ({ origin, ports: [port], source }) => {
        if (source !== parent || origin !== around) return
        const left = ['start', 'newTab', 'text']
        port.onmessage = ({ data }) => (tell(left.shift(), data), left.length && port.postMessage(left[0]))
        port.postMessage(left[0])
      })
      chrome.runtime.sendMessage('${name}', 'who', who => (tell('who', who), parent.postMessage('ready', around)))
      new WebSocket('wss://shop.test/voice?for=${name}')
    </script>`,
  }),
  // These let in every extension of Chrome, each in one of the ways to write it. The first one tells what it reads about its own rules.
  '/any': () => ({
    headers: { 'content-security-policy': "img-src 'none'; frame-ancestors chrome-extension:", 'x-frame-options': 'DENY' },
    body: `<!doctype html><title>Any</title><script>
      ${reports}
      addEventListener('securitypolicyviolation', ({ originalPolicy }) => tell('rules', originalPolicy))
      new Image().src = '/dot.png'
    </script>`,
  }),
  '/star': () => ({ headers: { 'content-security-policy': 'frame-ancestors chrome-extension://*' }, body: '<!doctype html><title>Star</title>' }),
  // Here another website stands between the extension and the one that names it.
  '/between': () => ({ body: '<!doctype html><title>Between</title><iframe src="https://other.test/inner"></iframe>' }),
  '/inner': (headers, name) => ({
    headers: { 'content-security-policy': `frame-ancestors https://shop.test chrome-extension://${name}` },
    body: '<!doctype html><title>Inner</title>',
  }),
  '/closed': () => ({
    headers: { 'content-security-policy': `frame-ancestors chrome-extension://${'b'.repeat(32)}` },
    body: '<!doctype html><title>Closed</title>',
  }),
  '/tell': () => ({ body: 'fine' }),
  '/moved': () => ({ status: 302, headers: { location: '/next?moved' } }),
  // What a page that nobody sees could bring up.
  '/password': () => ({ status: 401, headers: { 'www-authenticate': 'Basic realm="The computer needs your password"' }, body: 'no' }),
  '/unnamed': () => ({ headers: { 'content-type': 'application/octet-stream' }, body: 'abc' }),
  '/holds': () => ({ body: '<!doctype html><title>Holds</title><iframe src="/file"></iframe>' }),
  '/outside': () => ({ body: '<!doctype html><title>Outside</title><script>location.href = "mailto:somebody@shop.test"</script>' }),
  '/missing': () => ({ status: 404 }),
}

/** Asks again and again until there is an answer. */
async function until(test, ms = 5000) {
  for (const end = Date.now() + ms; ; ) {
    const value = await test()
    if (value || Date.now() > end) return value
    await new Promise(resolve => setTimeout(resolve, 30))
  }
}

/** Stands where the internet would be, so nothing leaves this computer. `about.name` are the 32 letters of the extension. */
async function websites(t, about) {
  const seen = []
  /** To whom the browser wanted to speak at all. */
  const wanted = new Set()
  const lines = new Set()
  const answer = async (request, response) => {
    const { pathname, search } = new URL(request.url, 'https://shop.test')
    const { headers, method } = request
    let body = ''
    for await (const part of request) body += part
    seen.push({ body, headers, host: headers.host, method, path: pathname + search })
    // One never answers.
    if (pathname === '/never') return
    const page = PAGES[pathname]?.(headers, about.name) ?? { status: 404 }
    response.writeHead(page.status ?? 200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', ...page.headers })
    response.end(page.body)
  }
  const safe = https.createServer(identity('shop.test', '*.shop.test', 'quiet.test', 'other.test'), answer).on('upgrade', ({ headers, url }, socket) => {
    seen.push({ headers, host: headers.host, method: 'SOCKET', path: url })
    const key = createHash('sha1').update(`${headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')
    socket.on('error', () => {})
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${key}\r\n\r\n`)
  })
  const door = http.createServer(answer).on('connect', ({ url }, socket) => {
    lines.add(socket)
    socket.on('error', () => {})
    wanted.add(url.split(':')[0])
    if (!url.endsWith('.test:443')) return socket.end('HTTP/1.1 502 No\r\n\r\n')
    socket.write('HTTP/1.1 200 Yes\r\n\r\n')
    safe.emit('connection', socket)
  })
  await new Promise(resolve => door.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    for (const line of lines) line.destroy()
    door.close()
  })
  const { port } = door.address()
  const find = (method, path) => seen.findLast(one => one.method === method && one.path === path)
  return {
    seen,
    wanted,
    settings: {
      'network.proxy.type': 1,
      'network.proxy.http': '127.0.0.1',
      'network.proxy.http_port': port,
      'network.proxy.ssl': '127.0.0.1',
      'network.proxy.ssl_port': port,
      'network.proxy.no_proxies_on': '127.0.0.1',
    },
    /** What came to this address last, as soon as something has. */
    got: (method, path) => until(() => find(method, path)),
    /** What the page in the panel has told. */
    async told(what) {
      const { body } = (await this.got('POST', `/tell?${what}`)) ?? {}
      return body && JSON.parse(body)
    },
  }
}

/* ---- The extension */

const MANIFEST = {
  name: 'Helper',
  action: { default_title: 'Open it' },
  commands: { open: { suggested_key: { default: 'Ctrl+E' }, description: 'Open' }, stop: { suggested_key: { default: 'Alt+Shift+Y' }, description: 'Stop' } },
  content_scripts: [{ matches: ['https://quiet.test/*'], js: ['answer.js', 'beside.js'] }],
  devtools_page: 'tools.html',
  externally_connectable: { matches: ['https://shop.test/*'] },
  host_permissions: ['https://shop.test/*', 'https://quiet.test/*', 'http://127.0.0.1/*'],
  permissions: [
    'debugger', 'declarativeNetRequestWithHostAccess', 'downloads', 'identity', 'scripting', 'sidePanel', 'storage', 'tabGroups', 'tabs', 'webNavigation',
  ],
  sandbox: { pages: ['box.html'] },
}

const page = (title, script) =>
  `<!doctype html><meta charset="utf-8"><title>${title}</title><script src="answer.js"></script><script src="${script}"></script><body></body>`

const FILES = {
  'worker.js': `
    importScripts('answer.js')
    const { id } = chrome.runtime
    const loaded = async tabId => {
      for (let tries = 0; tries < 200 && (await chrome.tabs.get(tabId)).status !== 'complete'; tries++) await wait(20)
      return chrome.tabs.get(tabId)
    }
    const failed = work => Promise.resolve().then(work).then(value => ({ value: value ?? null }), error => ({ error: error.message }))
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

    // What Claude asks before it does anything for a page: is this a page of my own, and the panel of this very tab?
    const isOwnPage = sender => sender.tab === undefined && sender.id === id && sender.url.startsWith(\`chrome-extension://\${id}/\`)
    let group
    const tools = {
      async start(tabId) {
        const { windowId } = await chrome.tabs.get(tabId)
        group = await chrome.tabs.group({ tabIds: [tabId], createProperties: { windowId } })
        return (await chrome.tabGroups.update(group, { title: 'Helper', color: 'orange' })).title
      },
      /** This tab stays open to the end, and so does the window further down. The page for new tabs asks for something, and wants to hear the answer. */
      async newTab(tabId) {
        const { windowId } = await chrome.tabs.get(tabId)
        const tab = await chrome.tabs.create({ windowId, url: 'chrome://newtab/', active: false })
        await chrome.tabs.group({ tabIds: tab.id, groupId: group })
        for (let tries = 0; tries < 100 && (await loaded(tab.id)).url !== 'chrome://newtab/'; tries++) await wait(20)
        return (await chrome.tabs.query({ groupId: group })).map(({ url }) => url)
      },
      async text(tabId) {
        const frame = await chrome.webNavigation.getFrame({ tabId, frameId: 0 })
        const [{ result }] = await chrome.scripting.executeScript({ target: { tabId, documentIds: [frame.documentId] }, func: () => document.body.innerText })
        return [frame.documentLifecycle, frame.frameType, result.trim()]
      },
    }
    chrome.runtime.onMessage.addListener(({ tool, tabId }, sender, answer) => {
      if (!tool) return
      if (!isOwnPage(sender) || Number(new URL(sender.url).searchParams.get('tabId')) !== tabId) return void answer('refused')
      failed(() => tools[tool](tabId)).then(({ value, error }) => answer(value ?? error))
      return true
    })
    chrome.runtime.onMessageExternal.addListener((message, { origin, tab }, answer) => answer({ origin, isInTab: tab !== undefined }))
    const openPanel = (tabId, path = \`side.html?tabId=\${tabId}\`) => {
      chrome.sidePanel.setOptions({ tabId, path, enabled: true })
      return chrome.sidePanel.open({ tabId })
    }
    chrome.action.onClicked.addListener(({ id: tabId }) => openPanel(tabId))
    const closed = []
    chrome.sidePanel.onClosed.addListener(({ tabId }) => closed.push(tabId))
    const lost = []
    const lose = ({ documentId, error, tabId, url }) => lost.push([tabId, new URL(url).pathname, error, typeof documentId])
    chrome.webNavigation.onErrorOccurred.addListener(lose, { url: [{ hostSuffix: '.test' }] })

    const inShort = ({ pendingUrl, status, url }) => [status, url, pendingUrl ?? null]
    const quietly = { interactive: false, abortOnLoadForNonInteractive: false }
    const post = address => fetch(address, { method: 'POST', body: 'x' }).then(answer => answer.text(), error => error.name)
    serve('worker', {
      name: () => id,
      tabs: async address => (await chrome.tabs.query({})).filter(({ url }) => url.startsWith(address)).map(({ id }) => id),
      login: () => fetch('https://shop.test/login', { credentials: 'include' }).then(answer => answer.text()),
      async signIn(url, more) {
        const { value, error } = await failed(() => chrome.identity.launchWebAuthFlow({ url, ...quietly, ...more }))
        return value ?? error
      },
      /** The same with a function at the end. */
      signInWith: url => new Promise(resolve => {
        chrome.identity.launchWebAuthFlow({ url, ...quietly }, value => resolve([value ?? null, chrome.runtime.lastError?.message]))
      }),
      origins: () => Promise.all(['https://shop.test/echo', 'https://other.test/echo'].map(post)),
      rules: addRules => failed(() => chrome.declarativeNetRequest.updateSessionRules({ addRules })),

      /** The panel of a tab, if it is there at all. */
      panel: (tabId, what) => chrome.runtime.sendMessage({ where: \`panel \${tabId}\`, what, how: [] }).then(answer => answer?.value ?? null, () => null),
      openPanel: (tabId, path) => failed(() => openPanel(tabId, path)),
      setPanel: options => failed(() => chrome.sidePanel.setOptions(options)),
      closed: () => closed.splice(0),
      sides: async () => (await chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] })).length,

      async open(url, more) {
        const tab = await chrome.tabs.create({ url, active: false, ...more })
        return (await loaded(tab.id)).id
      },
      async go(tabId, url) {
        const answer = await chrome.tabs.update(tabId, { url })
        const soon = await chrome.tabs.get(tabId)
        return [answer, soon, await loaded(tabId)].map(inShort)
      },
      async mute(tabId) {
        const { mutedInfo } = await chrome.tabs.update(tabId, { muted: true })
        return mutedInfo.extensionId === id
      },
      lost: () => lost.splice(0),
      /** What it hears on the way to a page that it uses, in this order. */
      async way(tabId, url) {
        const target = { tabId }
        await chrome.debugger.attach(target, '1.3')
        await chrome.debugger.sendCommand(target, 'Page.enable')
        const heard = []
        const names = ['onBeforeNavigate', 'onCommitted', 'onDOMContentLoaded', 'onCompleted']
        const note = (name, url) => heard.push(\`\${name} \${new URL(url).pathname}\`)
        const listeners = names.map(name => ({ frameId, tabId: tab, url }) => tab === tabId && !frameId && note(name, url))
        const hear = (source, method, { frame }) => method === 'Page.frameNavigated' && note(method, frame.url)
        names.forEach((name, at) => chrome.webNavigation[name].addListener(listeners[at]))
        chrome.debugger.onEvent.addListener(hear)
        await chrome.tabs.update(tabId, { url })
        for (let tries = 0; tries < 200 && !heard.some(one => one.startsWith('onCompleted')); tries++) await wait(20)
        await wait(50)
        names.forEach((name, at) => chrome.webNavigation[name].removeListener(listeners[at]))
        chrome.debugger.onEvent.removeListener(hear)
        await chrome.debugger.detach(target)
        return heard
      },
      small: async () => (await chrome.windows.create({ url: 'page.html', type: 'popup' })).id,
      closeWindow: id => chrome.windows.remove(id),
      /** As older code writes it: null, and a function at the end. */
      async withNull() {
        const called = work => new Promise(resolve => work(null, value => resolve(value ?? chrome.runtime.lastError.message)))
        const last = await called(chrome.windows.getLastFocused)
        const made = await called(chrome.windows.create)
        if (made.id) await chrome.windows.remove(made.id)
        return [last, made].map(one => one.type ?? one)
      },
      beside: (tabId, what) => chrome.tabs.sendMessage(tabId, { where: 'beside', what, how: [] }).then(({ value, error }) => value ?? error),
      tools: what => chrome.runtime.sendMessage({ where: 'tools', what, how: [] }).then(({ value, error }) => value ?? error, () => null),
      frames: async tabId => [await chrome.webNavigation.getFrame({ tabId, frameId: 987654 }), await chrome.webNavigation.getAllFrames({ tabId: 987654 })],
      badge: tabId => failed(async () => {
        for (const how of [{ tabId, text: '1' }, { tabId }]) await chrome.action.setBadgeText(how)
        return chrome.action.getBadgeText({ tabId })
      }),
      keys: async () => Object.fromEntries((await chrome.commands.getAll()).map(({ name, shortcut }) => [name, shortcut])),
      settings: () => failed(() => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' })),
      async windows() {
        chrome.windows.onFocusChanged.addListener(() => {}, { windowTypes: ['normal'] })
        const { id: front } = await chrome.windows.getLastFocused()
        const small = await chrome.windows.create({ url: 'page.html', type: 'popup' })
        const last = await chrome.windows.getLastFocused({ windowTypes: ['normal'] })
        await chrome.windows.remove(small.id)
        // On Linux the system takes a moment to give the keyboard back, and as long as nobody has it a new window gets it.
        for (let n = 0; n < 60 && !(await chrome.windows.get(front)).focused; n++) await new Promise(resolve => setTimeout(resolve, 50))
        const behind = await chrome.windows.create({ url: 'chrome://newtab', focused: false, type: 'normal' })
        const now = await chrome.windows.getLastFocused()
        return [last.id === front, behind.focused, now.id === front]
      },
    })`,

  // One of these stands beside each tab that has one.
  'side.html': page('Side', 'side.js'),
  'side.js': `
    const tabId = Number(new URLSearchParams(location.search).get('tabId'))
    const born = Math.random()
    let beats = 0
    setInterval(() => beats++, 50)
    serve(\`panel \${tabId}\`, { state: () => ({ born, beats, seen: document.visibilityState }), leave: () => void setTimeout(() => close(), 50) })
    addEventListener('DOMContentLoaded', () => {
      const frame = document.createElement('iframe')
      frame.style = 'position: fixed; inset: 0; width: 100%; height: 100%; border: 0'
      frame.setAttribute('sandbox', 'allow-scripts allow-same-origin')
      frame.src = 'https://shop.test/chat'
      const { port1, port2 } = new MessageChannel()
      port1.onmessage = async ({ data: tool }) => port1.postMessage(await chrome.runtime.sendMessage({ tool, tabId }))
      addEventListener('message', ({ data, origin, source }) => {
        if (source === frame.contentWindow && origin === 'https://shop.test' && data === 'ready') source.postMessage('tools', origin, [port2])
      })
      document.body.append(frame)
    })`,

  // Beside a web page.
  'beside.js': `
    serve('beside', {
      paste() {
        const data = new DataTransfer()
        data.setData('text/plain', 'Hello')
        data.setData('text/html', '<b>Hello</b>')
        data.items.add(new File(['x'], 'x.txt'))
        // As ChatGPT finds it: on the window of the element.
        const { ClipboardEvent } = document.body.ownerDocument.defaultView
        const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, composed: true, clipboardData: data })
        const goesOn = document.body.dispatchEvent(event)
        return [goesOn, event.type, event.clipboardData === data, event instanceof ClipboardEvent, document.title]
      },
      // Somebody who listens writes into it, and the script reads it afterwards.
      copy() {
        const data = new DataTransfer()
        document.body.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true, composed: true, clipboardData: data }))
        return data.getData('text/plain')
      },
      // The same data a second time, and an event without any.
      again() {
        const data = new DataTransfer()
        data.setData('text/plain', 'twice')
        const [one, two] = [1, 2].map(() => new ClipboardEvent('paste', { clipboardData: data, composed: true }))
        return [one, two, new ClipboardEvent('paste')].map(({ clipboardData }) => clipboardData.getData('text/plain'))
      },
    })`,

  // A page without the rights of the extension, which has a module as its only script.
  'box.html': '<!doctype html><title>Box</title><script type="module" crossorigin src="/box.js"></script>',
  'box.js': `parent.postMessage([new Function('return 6 * 7')(), import.meta.url.split(':')[0], self.origin], '*')`,

  'tools.html': page('Tools', 'tools.js'),
  'tools.js': `
    const { tabId } = chrome.devtools.inspectedWindow
    const heard = []
    chrome.debugger.onEvent.addListener((source, method) => heard.push(method))
    const called = (work, ...how) => new Promise(resolve => work(...how, value => resolve(chrome.runtime.lastError?.message ?? value ?? null)))
    serve('tools', {
      async use() {
        const target = { tabId }
        const said = [await called(chrome.debugger.attach, target, '1.3'), await called(chrome.debugger.sendCommand, target, 'Page.enable')]
        await chrome.tabs?.reload?.(tabId)
        return [...said, await called(chrome.debugger.detach, target)]
      },
    })`,
}

/** Code in the window of the browser can use these too. */
const HERE = `
  const { ExtensionParent } = ChromeUtils.importESModule('resource://gre/modules/ExtensionParent.sys.mjs')
  const { tabTracker } = ExtensionParent.apiManager.global
  const front = (from = window) => from.SidebarController.browser.contentDocument?.getElementById('webext-panels-browser')
  const isOpen = ({ SidebarController: place } = window) => place.isOpen && place.sidebars.get(place.currentID).extensionId === args[0]
  /** What is in front at the side of a window: the end of its address, or nothing. */
  const side = (from = window) => (isOpen(from) && front(from)?.currentURI.spec.split('/').at(-1)) || null
  const show = async id => { gBrowser.selectedTab = tabTracker.getTab(id); await wait(250) }
  const pressButton = async () => { ExtensionParent.apiManager.global.browserActionFor(extension()).triggerAction(window); await until(side); await wait(100) }
`

test('from the button to a finished action', { skip, timeout: 150_000 }, async t => {
  const about = {}
  const sites = await websites(t, about)
  const browser = await driver(t, { files: FILES, manifest: MANIFEST, settings: sites.settings })
  const { ask, home, id } = browser
  about.name = id.slice(0, 32)
  const run = (code, ...how) => browser.run(HERE + code, ...how)
  // The certificate is nobody's.
  await run(`Cc['@mozilla.org/security/certoverride;1'].getService(Ci.nsICertOverrideService).setDisableAllSecurityChecksAndLetAttackersInterceptMyData(true)`)
  assert.equal(await ask('name'), about.name)

  await t.test('whoever is signed in at the website is signed in without a window', async () => {
    const address = 'https://shop.test/authorize?prompt=none'
    const waits = await ask('signIn', address, { timeoutMsForNonInteractive: 1200 })
    assert.match(waits, /^User interaction required\. Try setting/, 'the page waits for somebody')
    assert.equal(await ask('login'), 'fine')
    assert.equal(await ask('signIn', address), `https://${about.name}.chromiumapp.org/back?code=1`)
    assert.deepEqual(await ask('signInWith', address), [`https://${about.name}.chromiumapp.org/back?code=1`, null])
    assert.equal(await ask('signIn', address, { abortOnLoadForNonInteractive: true }), 'User interaction required.')
  })

  await t.test('it says in the words of Chrome why that did not work, and leaves nothing behind', async () => {
    assert.equal(await ask('signIn', 'https://shop.test/missing'), 'Authorization page could not be loaded.')
    assert.equal(await ask('signIn', 'https://shop.test/never', { timeoutMsForNonInteractive: 400 }), 'Authorization page load timed out.')
    assert.equal(await ask('signIn', 'file:///C:/'), 'The auth url has an invalid scheme. Only http:// and https:// schemes are allowed.')
    assert.equal(sites.wanted.has(`${about.name}.chromiumapp.org`), false, 'the address of the extension is never asked')
    const left = await run(`
      const { PlacesUtils } = ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs')
      const visited = await PlacesUtils.history.fetch('https://shop.test/authorize?prompt=none')
      return { visited, tabs: tabs().length }`)
    assert.deepEqual(left, { visited: null, tabs: 4 })
  })

  await t.test('nothing comes up from the page that nobody sees: no question for a password, no file, no other program', async () => {
    await run(`
      const { Downloads } = ChromeUtils.importESModule('resource://gre/modules/Downloads.sys.mjs')
      window.saved = await Downloads.getList(Downloads.ALL)
      window.cameUp = []
      // Each of them closes at once, because the whole window waits for the one with the password.
      window.watcher = opened => opened.addEventListener('load', () => {
        const { href } = opened.location
        // In this one the engine keeps the page that nobody sees.
        if (href === 'chrome://global/content/win.xhtml') return
        window.cameUp.push(href)
        opened.setTimeout(() => opened.close())
      }, { once: true })
      Services.ww.registerNotification(window.watcher)`)
    const said = {}
    for (const name of ['password', 'file', 'unnamed', 'holds', 'outside']) {
      said[name] = await ask('signIn', `https://shop.test/${name}`, { timeoutMsForNonInteractive: 1200 })
    }
    const seen = await run(`
      await wait(300)
      Services.ww.unregisterNotification(window.watcher)
      return [window.cameUp, (await window.saved.getAll()).map(one => one.source.url)]`)
    assert.deepEqual(seen, [[], []])
    const failed = 'Authorization page could not be loaded.'
    assert.deepEqual([said.password, said.file, said.unnamed], [failed, failed, failed])
    for (const name of ['holds', 'outside']) assert.match(said[name], /^User interaction required/, name)
  })

  await t.test('servers that it may reach hear its name, and all others the word of the engine', async () => {
    const [name, ours] = [`chrome-extension://${about.name}`, home.slice(0, -1)]
    assert.deepEqual(await ask('origins'), [name, ours])
  })

  await t.test('a key that the browser needs itself is none of its keys, and the settings open only after a press', async () => {
    assert.deepEqual(await ask('keys'), { open: '', stop: 'Alt+Shift+Y' })
    assert.deepEqual(await ask('settings'), { error: 'Illegal URL: chrome://extensions/shortcuts' })
    // A press in a page of its own counts for all of the extension.
    await run(`
      gBrowser.selectedTab = tabs().find(tab => tab.label === 'Worker page')
      await wait(300)
      const { left, top } = gBrowser.selectedBrowser.getBoundingClientRect()
      await press([left + 300, top + 300])`)
    assert.deepEqual(await ask('settings'), { value: null })
    const seen = await run(`
      const more = await until(() => $('#settings [data-addon="' + args[0] + '"] footer'))
      $('#settings .glass-close').click()
      gBrowser.selectedTab = tabs()[0]
      return [Boolean(more), tabs().length]`)
    assert.deepEqual(seen, [true, 4], 'they open where this extension is, and there is no new tab')
  })

  const reading = await ask('open', 'https://quiet.test/read')
  const other = await ask('open', 'https://quiet.test/read?other')

  await t.test('a press on the button brings the website of its maker into the panel, and that can use the extension', async () => {
    // The rule with which a website speaks to a person: it gives a key to its socket, and to nothing else.
    const action = { type: 'modifyHeaders', requestHeaders: [{ header: 'Authorization', operation: 'set', value: 'key' }] }
    const condition = { urlFilter: `|wss://shop.test/voice?*for=${about.name}`, resourceTypes: ['websocket'] }
    assert.deepEqual(await ask('rules', [{ id: 1, action, condition }]), { value: null })
    assert.equal(await run('await show(args[1]); await pressButton(); return side()', reading), `side.html?tabId=${reading}`)
    assert.deepEqual(await sites.told('who'), { origin: 'https://shop.test', isInTab: false })
    assert.equal((await sites.got('SOCKET', `/voice?for=${about.name}`)).headers.authorization, 'key')
    assert.equal(await sites.told('start'), 'Helper')
    assert.deepEqual((await sites.told('newTab')).sort(), ['chrome://newtab/', 'https://quiet.test/read'])
    assert.deepEqual(await sites.told('text'), ['active', 'outermost_frame', 'Words of the page'])
  })

  /** Where a new frame in a page of the extension arrives, and the first frame inside of it. */
  const inFrame = address => run(`
    const { linkedBrowser: browser } = tabs().find(tab => tab.label === 'Worker page')
    const count = browser.browsingContext.children.length
    browser.messageManager.loadFrameScript('data:,' + encodeURIComponent(\`
      const frame = content.document.createElement('iframe')
      frame.src = '\${args[1]}'
      content.document.body.append(frame)\`), false)
    const at = context => { const { documentURI, isInitialDocument } = context?.currentWindowGlobal ?? {}; return isInitialDocument === false ? documentURI.spec.split('&')[0] : null }
    const frame = () => browser.browsingContext.children[count]
    const outer = await until(() => at(frame()))
    return [outer, args[2] ? await until(() => at(frame().children[0])) : null]`, address, /between/.test(address))

  await t.test('a website that names another extension stays closed to this one', async () => {
    assert.deepEqual(await inFrame('https://other.test/closed'), ['about:neterror?e=cspBlocked', null])
  })

  await t.test('one that lets in all extensions of Chrome opens, and reads nothing of the number that every person has another of', async () => {
    for (const address of ['https://other.test/any', 'https://other.test/star']) assert.deepEqual(await inFrame(address), [address, null])
    // What the engine does not know it leaves out here.
    assert.equal(await sites.told('rules'), "img-src 'none'")
    assert.deepEqual(await inFrame('https://shop.test/between'), ['https://shop.test/between', 'https://other.test/inner'])
  })

  await t.test('after a stop it waits until the person turns to it, also to the website in its panel', async () => {
    const stopped = work => run(`
      Drivers.begin(extension(), 0, () => {})
      Drivers.stop(args[0])
      await wait(20)
      const before = Drivers.mayBegin(args[0])
      ${work}
      return [before, Drivers.mayBegin(args[0])]`)
    // The middle of the panel belongs to a page of another process.
    const inPanel = `
      const { left, top } = SidebarController.browser.getBoundingClientRect()
      const { width, height } = box(front())
      await press([left + width / 2, top + height / 2])`
    assert.deepEqual(await stopped(inPanel), [false, true])
    assert.equal(await run('return document.activeElement === SidebarController.browser'), true)
    assert.deepEqual(await stopped("await key('a')"), [false, true])
    const inPage = `
      const { left, top } = gBrowser.selectedBrowser.getBoundingClientRect()
      await press([left + 30, top + 100])`
    assert.deepEqual(await stopped(inPage), [false, false], 'a press in the page itself is not meant for it')
  })

  await t.test('the page in a panel goes on while another tab is in front, and comes back as it was', async () => {
    const first = await ask('panel', reading, 'state')
    assert.equal(first.seen, 'visible')
    assert.equal(await run('await show(args[1]); return isOpen()', other), false)
    // A page that nobody sees hears a clock only once in a second.
    const { born, seen } = await until(async () => {
      const now = await ask('panel', reading, 'state')
      return now.beats > first.beats + 1 && now
    })
    assert.deepEqual([born, seen], [first.born, 'hidden'])
    // The other tab gets one too, and both of them live.
    assert.equal(await run('await pressButton(); return side()'), `side.html?tabId=${other}`)
    const second = await ask('panel', other, 'state')
    assert.deepEqual([second.born === born, await ask('sides')], [false, 2])
    assert.equal(await run('await show(args[1]); return side()', reading), `side.html?tabId=${reading}`)
    const back = await ask('panel', reading, 'state')
    assert.deepEqual([back.born, back.seen, (await ask('panel', other, 'state')).seen], [born, 'visible', 'hidden'])
    assert.deepEqual(await ask('closed'), [], 'nobody has closed anything')
  })

  await t.test('whoever closes the panel ends its page, and not those of other tabs', async () => {
    assert.equal(await run(`$('#sidebar-box .glass-bar button').click(); await wait(200); return isOpen()`), false)
    assert.deepEqual([await ask('panel', reading, 'state'), await ask('closed')], [null, [reading]])
    assert.equal((await ask('panel', other, 'state')).seen, 'hidden')
    // A page can close itself, also when nobody sees it, and then nothing else closes.
    assert.equal(await run('await show(args[1]); await pressButton(); return side()', reading), `side.html?tabId=${reading}`)
    await ask('panel', other, 'leave')
    assert.equal(await until(async () => !(await ask('panel', other, 'state'))), true)
    assert.deepEqual([await run('return side()'), await ask('closed'), await ask('sides')], [`side.html?tabId=${reading}`, [other], 1])
  })

  await t.test('it ends with its tab, with another page for it, and when the extension turns it off', async () => {
    const third = await ask('open', 'https://quiet.test/read?third')
    assert.equal(await run('await show(args[1]); await pressButton(); await show(args[2]); return side()', third, other), null)
    assert.equal(await ask('sides'), 2)
    await run('gBrowser.removeTab(tabTracker.getTab(args[1])); await wait(100)', third)
    assert.equal(await ask('sides'), 1)

    const { born } = await ask('panel', reading, 'state')
    const path = `side.html?tabId=${reading}`
    await ask('setPanel', { tabId: reading, path })
    assert.equal((await ask('panel', reading, 'state')).born, born, 'the same address once more changes nothing')
    await ask('setPanel', { tabId: reading, path: `${path}&more` })
    assert.equal(await ask('panel', reading, 'state'), null)
    assert.equal(await run('await show(args[1]); await until(side); return side()', reading), `${path}&more`)
    await ask('setPanel', { tabId: reading, enabled: false })
    assert.deepEqual([await ask('panel', reading, 'state'), await run('return isOpen()'), await ask('sides')], [null, false, 0])
  })

  await t.test('a tab that goes to another window takes its panel along, and the page in it goes on', async () => {
    const path = `side.html?tabId=${other}`
    assert.equal(await run('await show(args[1]); await pressButton(); return side()', other), path)
    const { born } = await ask('panel', other, 'state')
    const state = async () => {
      const now = await ask('panel', other, 'state')
      return [now?.born === born, now?.seen, await ask('sides')]
    }
    const alone = await run(`
      const moved = (window.moved = gBrowser.replaceTabWithWindow(gBrowser.selectedTab))
      await until(() => moved.gBrowserInit?.delayedStartupFinished && side(moved))
      await wait(100)
      return [side(moved), isOpen()]`)
    assert.deepEqual([alone, await state()], [[path, false], [true, 'visible', 1]])
    // It is the last one there, so that window closes while the page is on its way.
    const back = await run(`
      gBrowser.adoptTab(tabTracker.getTab(args[1]), { tabIndex: 1, selectTab: true })
      await until(() => window.moved.closed && side())
      await wait(100)
      return [side(), window.moved.closed]`, other)
    assert.deepEqual([back, await state()], [[path, true], [true, 'visible', 1]])
    await run('gBrowser.removeTab(tabTracker.getTab(args[1])); await wait(100)', other)
    assert.equal(await ask('sides'), 0)
  })

  await t.test('a tab says at once where it is going, and that a file is no page', async () => {
    const [here, next, file] = ['read', 'next', 'file'].map(name => `https://quiet.test/${name}`)
    await ask('lost')
    assert.deepEqual(await ask('go', reading, next), [['loading', here, next], ['loading', here, next], ['complete', next, null]])
    assert.deepEqual(await ask('lost'), [])
    assert.deepEqual(await ask('go', reading, file), [['loading', next, file], ['loading', next, file], ['complete', next, null]])
    assert.deepEqual(await ask('lost'), [[reading, '/file', 'net::ERR_ABORTED', 'undefined']])
    assert.equal(await ask('mute', reading), true, 'it knows its own name in there')
  })

  await t.test('of a page to which a server has sent on it hears once that it begins, and that it is there only after the debugger', async () => {
    const wanted = ['onBeforeNavigate /moved', 'Page.frameNavigated /next', 'onCommitted /next', 'onDOMContentLoaded /next', 'onCompleted /next']
    // From one website to another the page changes its process, and then within one website.
    for (const host of ['other', 'other', 'quiet', 'quiet', 'other']) {
      assert.deepEqual(await ask('way', reading, `https://${host}.test/moved`), wanted, host)
    }
    await ask('go', reading, 'https://quiet.test/next')
  })

  await t.test('a small window has no side, so no panel is said to be open there', async () => {
    const small = await ask('small')
    const seen = await run(`
      const { windowTracker } = ExtensionParent.apiManager.global
      const small = windowTracker.getWindow(args[1], null)
      await until(() => small.gBrowserInit?.delayedStartupFinished)
      const api = await extension().apiManager.asyncGetAPI('webstore', extension())
      const told = []
      const tell = (type, how) => told.push(how)
      api.on('panel-opened', tell)
      const tabId = tabTracker.getId(small.gBrowser.selectedTab)
      // As after a press of the person.
      api.pressed = Date.now()
      api.panel.set({ path: 'page.html' })
      const said = [{ windowId: args[1] }, { tabId }].map(where => {
        try {
          return api.panel.show(where, { canAccessWindow: () => true }) ?? 'opened'
        } catch (error) {
          return error.message.replace(/\\d+/, 'N')
        }
      })
      api.panel.set({ enabled: false })
      api.off('panel-opened', tell)
      return [said, told, small.SidebarController.isOpen]`, small)
    await ask('closeWindow', small)
    assert.deepEqual(seen, [['No active side panel for windowId: N', 'No active side panel for tabId: N'], [], false])
  })

  await t.test('and small things: frames, badge, windows', async () => {
    assert.deepEqual(await ask('frames', reading), [null, null], 'to ask for what is not there is no mistake')
    assert.deepEqual(await ask('badge', reading), { value: '' })
    assert.deepEqual(await ask('windows'), [true, false, true])
    assert.deepEqual(await ask('withNull'), ['normal', 'normal'])
  })

  await t.test('a script beside a page can paste and copy with events of its own', async () => {
    const tab = await ask('open', 'https://quiet.test/read?paste')
    assert.deepEqual(await ask('beside', tab, 'paste'), [false, 'paste', true, true, 'Hello,<b>Hello</b>,x.txt'])
    assert.equal(await ask('beside', tab, 'copy'), 'copied')
    assert.deepEqual(await ask('beside', tab, 'again'), ['twice', 'twice', ''])
  })

  await t.test('a page in a box can run a module', async () => {
    const said = await run(`
      const browser = tabs().find(tab => tab.label === 'Worker page').linkedBrowser
      return new Promise(resolve => {
        browser.messageManager.addMessageListener('said', ({ data }) => resolve(data))
        browser.messageManager.loadFrameScript('data:,' + encodeURIComponent(\`
          const frame = content.document.createElement('iframe')
          content.addEventListener('message', ({ data, source }) => source === frame.contentWindow && sendAsyncMessage('said', Array.from(data)))
          frame.src = 'box.html'
          content.document.body.append(frame)\`), false)
      })`)
    assert.deepEqual(said, [42, 'blob', 'null'])
  })

  await t.test('a page of it in the developer tools can use the page too', async () => {
    await run(`
      const { require } = ChromeUtils.importESModule('resource://devtools/shared/loader/Loader.sys.mjs')
      const { gDevTools } = require('devtools/client/framework/devtools')
      window.tools = await gDevTools.showToolboxForTab(tabTracker.getTab(args[1]), { toolId: 'webconsole' })`, reading)
    assert.deepEqual(await until(() => ask('tools', 'use')), [null, {}, null])
    await run('await window.tools.destroy()')
  })

  await t.test('nothing went wrong on the way', async () => {
    assert.deepEqual(await complaints(browser), [])
  })
})

/* ---- Several extensions at the side */

/** One of the store, with a panel for all tabs (`forAll`) or for each tab alone. Its button opens it. */
const beside = (name, { forAll = false, version = '1.0' } = {}) => ({
  'manifest.json': JSON.stringify({
    manifest_version: 3, name, version, minimum_chrome_version: '116', action: {}, permissions: ['sidePanel'],
    background: { service_worker: 'back.js' },
    ...(forAll ? { side_panel: { default_path: 'side.html' } } : {}),
  }),
  'back.js': `chrome.action.onClicked.addListener(({ id: tabId, windowId }) => {
    if (${forAll}) return chrome.sidePanel.open({ windowId })
    chrome.sidePanel.setOptions({ tabId, path: 'side.html', enabled: true })
    chrome.sidePanel.open({ tabId })
  })`,
  'side.html': '<!doctype html><title>Side</title><input>',
})
/** One that is not from the store. */
const ORDINARY = {
  'manifest.json': JSON.stringify({
    manifest_version: 2, name: 'Ordinary', version: '1.0', browser_specific_settings: { gecko: { id: 'ordinary@custom.invalid' } },
    background: { scripts: ['back.js'] }, sidebar_action: { default_panel: 'side.html', open_at_install: false },
  }),
  'back.js': '',
  'side.html': '<!doctype html><title>Side</title><input>',
}

const SIDES = `
  const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs')
  const { ExtensionParent } = ChromeUtils.importESModule('resource://gre/modules/ExtensionParent.sys.mjs')
  const { browserActionFor, sidebarActionFor } = ExtensionParent.apiManager.global
  const until = async (test, ms = 5000) => { const end = Date.now() + ms; for (;;) { const value = await test(); if (value || Date.now() > end) return value; await wait(20) } }
  const extension = id => WebExtensionPolicy.getByID(id)?.extension
  const place = () => SidebarController.browser.contentDocument
  const front = () => (SidebarController.isOpen ? place().getElementById('webext-panels-browser') : null)
  /** Whose page is in front at the side. */
  const side = () => (front() ? (WebExtensionPolicy.getByURI(front().currentURI)?.name ?? 'an empty page') : 'nothing')
  /** Says whether it is so in the end. */
  const shows = async name => { await until(() => side() === name, 3000); await wait(150); return side() }
  const at = async (which, name) => { gBrowser.selectedTab = tabs()[which]; return shows(name) }
  const pressButton = async (id, name) => { browserActionFor(extension(id)).triggerAction(window); return shows(name) }
  const openOrdinary = async id => { sidebarActionFor(extension(id)).open(window); return shows('Ordinary') }
  const cross = async () => { $('#sidebar-box .glass-bar button').click(); return shows('nothing') }
  /** Code in a page at the side. */
  const inside = (browser, code) => new Promise(resolve => {
    const { messageManager: line } = browser
    const name = 'said' + Math.random()
    line.addMessageListener(name, ({ data }) => resolve(data))
    const script = '{ const field = content.document.querySelector("input"); sendAsyncMessage("' + name + '", ' + code + ') }'
    line.loadFrameScript('data:,' + encodeURIComponent(script), false)
  })
  const write = words => inside(front(), 'field.value = "' + words + '"')
  const words = () => inside(front(), 'field.value')
`

test('several extensions share the place at the side', { skip, timeout: 120_000 }, async t => {
  const sold = store()
  const folder = mkdtempSync(path.join(os.tmpdir(), 'sides-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const browser = await trial(t, { settings: { 'custom.webstore.test.key': nameOfStore(sold), 'xpinstall.signatures.required': false } })
  const run = (code, ...how) => browser.hands(SIDES + code, ...how)
  const makers = { single: maker(), whole: maker() }
  const add = (name, content) => {
    const file = path.join(folder, name)
    writeFileSync(file, content)
    return run(`
      const install = await AddonManager.getInstallForFile(await IOUtils.getFile(args[0]), 'application/x-xpinstall', { source: 'webstore' })
      const { id } = await install.install()
      await extension(id).promiseBackgroundStarted()
      return id`, file)
  }
  const addSingle = version => add(`single-${version}.crx`, crx(beside('Single', { version }), { maker: makers.single, store: sold }))
  const single = await addSingle('1.0')
  const whole = await add('whole.crx', crx(beside('Whole', { forAll: true }), { maker: makers.whole, store: sold }))
  const ordinary = await add('ordinary.xpi', zip(ORDINARY))

  await t.test('an ordinary one keeps its page and what was typed there, while a panel for one tab takes its place', async () => {
    const seen = await run(`
      const [ordinary, single] = args
      const seen = [await openOrdinary(ordinary)]
      await write('a long message')
      seen.push(await at(1, 'Ordinary'), await pressButton(single, 'Single'))
      await write('for this tab')
      seen.push(await at(0, 'Ordinary'), await words(), await at(1, 'Single'), await words(), await at(2, 'Ordinary'), await words())
      return seen`, ordinary, single)
    assert.deepEqual(seen, ['Ordinary', 'Ordinary', 'Single', 'Ordinary', 'a long message', 'Single', 'for this tab', 'Ordinary', 'a long message'])
  })

  await t.test('whoever asks for the ordinary one gets it as it was, and it stays on all tabs', async () => {
    const seen = await run(`
      const seen = [await at(1, 'Single'), await openOrdinary(args[0]), await words()]
      return [...seen, await at(0, 'Ordinary'), await at(1, 'Ordinary'), await words()]`, ordinary)
    assert.deepEqual(seen, ['Single', 'Ordinary', 'a long message', 'Ordinary', 'Ordinary', 'a long message'])
  })

  await t.test('whoever closes the place closes both, and nothing is left in it', async () => {
    const seen = await run(`
      const seen = [await at(1, 'Ordinary'), await pressButton(args[0], 'Single'), await cross(), await at(0, 'nothing')]
      return [...seen, place()?.querySelectorAll('browser').length ?? 0]`, single)
    assert.deepEqual(seen, ['Ordinary', 'Single', 'nothing', 'nothing', 0])
  })

  await t.test('an ordinary one that closes itself out of sight does not come back, and nothing else closes', async () => {
    const seen = await run(`
      const [ordinary, single] = args
      await at(0, 'nothing')
      await openOrdinary(ordinary)
      const own = front()
      const seen = [await at(1, 'Ordinary'), await pressButton(single, 'Single')]
      own.messageManager.loadFrameScript('data:,content.wrappedJSObject.close()', false)
      await until(() => !own.isConnected)
      return [...seen, own.isConnected, await shows('Single'), await at(0, 'nothing'), await at(1, 'Single'), await cross()]`, ordinary, single)
    assert.deepEqual(seen, ['Ordinary', 'Single', false, 'Single', 'nothing', 'Single', 'nothing'])
  })

  await t.test('an ordinary one with another page for each tab takes the place of none', async () => {
    const seen = await run(`
      const [ordinary, single] = args
      const bar = sidebarActionFor(extension(ordinary))
      const give = named => [0, 2].forEach(which => bar.setProperty(tabs()[which], 'panel', named ? extension(ordinary).baseURL + 'side.html?' + which : null))
      const end = () => front().currentURI.query
      give(true)
      const seen = [await at(0, 'nothing'), await openOrdinary(ordinary), end(), await at(1, 'Ordinary'), end(), await pressButton(single, 'Single')]
      await write('for this tab')
      seen.push(await at(2, 'Ordinary'), end(), await at(1, 'Single'), await words(), await at(0, 'Ordinary'), end(), await cross())
      give(false)
      return [...seen, await at(1, 'Single'), await cross()]`, ordinary, single)
    assert.deepEqual(seen, [
      'nothing', 'Ordinary', '0', 'Ordinary', '', 'Single', 'Ordinary', '2', 'Single', 'for this tab', 'Ordinary', '0', 'nothing', 'Single', 'nothing',
    ])
  })

  await t.test('when one goes that stands in front of an ordinary one, that is there again as it was', async () => {
    const seen = await run(`
      const [ordinary, single] = args
      await openOrdinary(ordinary)
      await write('still here')
      const seen = [await pressButton(single, 'Single')]
      const addon = await AddonManager.getAddonByID(single)
      await addon.disable()
      seen.push(await shows('Ordinary'), front() && (await words()))
      await addon.enable()
      return [...seen, await cross()]`, ordinary, single)
    assert.deepEqual(seen, ['Single', 'Ordinary', 'still here', 'nothing'])
  })

  await t.test('a new version of one closes its own panel, and not that of another one', async () => {
    assert.equal(await run(`await at(0, 'nothing'); return pressButton(args[0], 'Whole')`, whole), 'Whole')
    await run("await write('at work')")
    // The order in which the engine ends its parts is another one from the second time on.
    for (const version of ['2.0', '3.0', '4.0']) {
      assert.deepEqual(await run(`return [await at(1, 'Whole'), await pressButton(args[0], 'Single')]`, single), ['Whole', 'Single'], version)
      await addSingle(version)
      const seen = await run(`
        const { version } = await AddonManager.getAddonByID(args[0])
        return [await shows('Whole'), await words(), await at(0, 'Whole'), await words(), version]`, single)
      assert.deepEqual(seen, ['Whole', 'at work', 'Whole', 'at work', version])
    }
  })

  await t.test('F6 leads from the page to the address, to the panel and back, and with Shift the other way round', async () => {
    const seen = await run(`
      const where = () => {
        const { activeElement } = document
        if (gURLBar.focused) return 'address'
        if (activeElement === gBrowser.selectedBrowser) return 'page'
        return activeElement === SidebarController.browser && place().activeElement === front() ? 'panel' : activeElement?.id
      }
      const round = async how => {
        gBrowser.selectedBrowser.focus()
        const seen = []
        for (let count = 0; count < 4; count++) {
          await key('VK_F6', how)
          await wait(150)
          seen.push(where())
        }
        gBrowser.selectedBrowser.focus()
        return seen.join(' ')
      }
      const seen = [await shows('Whole'), await round({}), await round({ shiftKey: true })]
      return [...seen, await cross(), await round({}), await round({ shiftKey: true })]`)
    assert.deepEqual(seen, [
      'Whole', 'address panel page address', 'panel address page panel',
      'nothing', 'address page address page', 'address page address page',
    ])
  })

  await t.test('when the process of the extensions stops, a panel in front begins anew as soon as somebody turns to it', async () => {
    const seen = await run(`
      const seen = [await at(1, 'nothing'), await pressButton(args[0], 'Single')]
      const { osPid } = front().browsingContext.currentWindowGlobal.domProcess
      Cc['@mozilla.org/processtools-service;1'].getService(Ci.nsIProcessToolsService).kill(osPid)
      await until(() => !front())
      await wait(300)
      return [...seen, await at(0, 'nothing'), await at(1, 'Single'), await words()]`, single)
    assert.deepEqual(seen, ['nothing', 'Single', 'nothing', 'Single', ''])
  })

  await t.test('nothing went wrong on the way', async () => {
    assert.deepEqual(await complaints(browser), [])
  })
})
