// Who may talk to an extension from the Chrome Web Store: the websites that it names, other extensions, and programs of this
// computer. And that nobody else finds out that it is there. All of them exist only while this runs (lib/talker).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { root } from '../scripts/moz.mjs'
import { launch } from './lib/browser.mjs'
import { crx, maker, nameOfExtension, nameOfStore, skip, store } from './lib/crx.mjs'

/** Made for this test. It belongs to nobody and protects nothing. */
const IDENTITY = {
  key: `-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgfgJ+DzN7DRwcp/ZX
sHjsAkAjjmDu66FyFcy6qs9JBaShRANCAASFglEpt+1cg4l52LC0ZBbOaBY0q1xi
KDQ/CISK/Er4fYiS2qP7y7Xvw4/6xnzLDZQrcgan9ZirWv7s6qC2+hdE
-----END PRIVATE KEY-----`,
  cert: `-----BEGIN CERTIFICATE-----
MIIBvDCCAWKgAwIBAgIUQNGzUed1xPZYMULSgr/5ssHt35YwCgYIKoZIzj0EAwIw
FDESMBAGA1UEAwwJc2hvcC50ZXN0MCAXDTI2MTIyNDA3NTY1MFoYDzIxMjYxMTMw
MDc1NjUwWjAUMRIwEAYDVQQDDAlzaG9wLnRlc3QwWTATBgcqhkjOPQIBBggqhkjO
PQMBBwNCAASFglEpt+1cg4l52LC0ZBbOaBY0q1xiKDQ/CISK/Er4fYiS2qP7y7Xv
w4/6xnzLDZQrcgan9ZirWv7s6qC2+hdEo4GPMIGMMB0GA1UdDgQWBBSTJNOOnWoX
iAZYxg53XHgBjgoD7zAfBgNVHSMEGDAWgBSTJNOOnWoXiAZYxg53XHgBjgoD7zAP
BgNVHRMBAf8EBTADAQH/MDkGA1UdEQQyMDCCCXNob3AudGVzdIILKi5zaG9wLnRl
c3SCCnF1aWV0LnRlc3SCCm90aGVyLnRlc3QwCgYIKoZIzj0EAwIDSAAwRQIhAJ09
ZP0T/gSaD1mM6e9cHbAwP7aV2WIqzg5Id4Mh9IJaAiAqPs520/n6G/EuQ2ybFCkW
RvSYsFko4ix6FKdfbMQ74A==
-----END CERTIFICATE-----`,
}

const NOBODY = 'Could not establish connection. Receiving end does not exist.'
const TALKER = path.join(root, 'tests', 'lib', 'talker')
const read = name => readFileSync(path.join(TALKER, name), 'utf8')
const sold = store()

/** The talker, or another one that is like it, with another manifest and with something to do before it listens. */
function pack(changes = {}, first = '') {
  const made = maker()
  const manifest = { ...JSON.parse(read('manifest.json')), ...changes }
  return { name: nameOfExtension(made), title: manifest.name, bytes: crx({ 'manifest.json': JSON.stringify(manifest), 'back.js': first + read('back.js') }, { maker: made, store: sold }) }
}

/** Every page notes in its first line whether it has `chrome`. /tells asks who it is and shows the answer in its title, or gives
 * it to the page around it. /around has it in it twice, the second time locked into a box. */
const PAGES = {
  '/tells': `<script>
    const [name, label] = location.search.slice(1).split('&')
    const tell = answer => (parent === window ? (document.title = JSON.stringify(answer)) : parent.postMessage([label, answer], '*'))
    if (typeof chrome === 'undefined') tell(null)
    else chrome.runtime.sendMessage(name, { ask: 'who' }, tell)
  </script>`,
  '/around': `<script>
    const heard = {}
    addEventListener('message', ({ data: [label, answer] }) => {
      heard[label] = answer
      if ('free' in heard && 'box' in heard) document.title = JSON.stringify(heard)
    })
    for (const label of ['free', 'box']) {
      const frame = document.createElement('iframe')
      if (label === 'box') frame.sandbox = 'allow-scripts'
      frame.src = 'https://www.shop.test/tells' + location.search + '&' + label
      document.documentElement.append(frame)
    }
  </script>`,
}

/** All websites whose address ends with .test. Stands where the internet would be, so nothing leaves this computer. */
async function websites() {
  const answer = (request, response) => {
    const { pathname } = new URL(request.url, 'https://shop.test')
    // Nobody keeps a page for later that somebody has left, except one.
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', ...(pathname === '/before' ? {} : { 'cache-control': 'no-store' }) })
    response.end(`<!doctype html><title>Page</title><script>document.documentElement.dataset.first = typeof chrome</script>${PAGES[pathname] ?? ''}`)
  }
  const safe = https.createServer(IDENTITY, answer)
  const door = http.createServer(answer).on('connect', (request, socket) => {
    if (!request.url.endsWith('.test:443')) return socket.end('HTTP/1.1 502 No\r\n\r\n')
    socket.write('HTTP/1.1 200 Yes\r\n\r\n')
    safe.emit('connection', socket)
  })
  await new Promise(resolve => door.listen(0, '127.0.0.1', resolve))
  const { port } = door.address()
  return {
    settings: { 'network.proxy.type': 1, 'network.proxy.http': '127.0.0.1', 'network.proxy.http_port': port, 'network.proxy.ssl': '127.0.0.1', 'network.proxy.ssl_port': port },
    close: () => {
      safe.closeAllConnections()
      door.closeAllConnections()
      return new Promise(resolve => door.close(resolve))
    },
  }
}

const INSIDE = `
  const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs')
  const { ExtensionPermissions } = ChromeUtils.importESModule('resource://gre/modules/ExtensionPermissions.sys.mjs')
  const until = async (test, ms = 8000) => { const end = Date.now() + ms; for (;;) { const value = await test(); if (value || Date.now() > end) return value; await new Promise(resolve => setTimeout(resolve, 40)) } }
  const idOf = name => name + '@webstore.invalid'
  /** What a page shows in its title, in a window of its own kind. */
  const shown = async (address, isPrivate) => {
    const window = OpenBrowserWindow({ private: isPrivate })
    await until(() => window.gBrowserInit?.delayedStartupFinished)
    const { linkedBrowser } = window.gBrowser.addTrustedTab(address)
    const title = await until(() => /^[[{n]/.test(linkedBrowser.contentTitle) && linkedBrowser.contentTitle)
    window.close()
    return JSON.parse(title)
  }
`

test('who may talk to an extension from the store', { skip, timeout: 90_000 }, async t => {
  const web = await websites()
  const folder = mkdtempSync(path.join(os.tmpdir(), 'talker-'))
  const program = programFor(t, folder)
  const browser = await launch({
    settings: { 'custom.guide.done': true, 'custom.webstore.test.key': nameOfStore(sold), 'custom.webstore.test.program': program.name, 'intl.locale.requested': 'en-US', ...web.settings },
  })
  t.after(async () => {
    await browser.close()
    await web.close()
    rmSync(folder, { recursive: true, force: true })
  })
  const { goto } = browser
  const inside = (code, ...args) => browser.chrome(INSIDE + code, ...args)
  const page = (code, ...args) => browser.page(`const { runtime } = window.chrome ?? {}; ${code}`, ...args)
  /** With a function at the end, which hears the answer and the error. */
  const ask = (name, message) => page('return new Promise(resolve => runtime.sendMessage(args[0], args[1], answer => resolve([answer, runtime.lastError?.message])))', name, message)
  const install = async ({ title, bytes }) => {
    const file = path.join(folder, `${title}.crx`)
    writeFileSync(file, bytes)
    await inside(`const addon = await (await AddonManager.getInstallForFile(await IOUtils.getFile(args[0]), null, { source: 'webstore' })).install(); await WebExtensionPolicy.getByID(addon.id).readyPromise`, file)
  }

  const talker = pack()
  // The certificate above is nobody's.
  await inside(`Cc['@mozilla.org/security/certoverride;1'].getService(Ci.nsICertOverrideService).setDisableAllSecurityChecksAndLetAttackersInterceptMyData(true)`)

  await t.test('a page that was open before the extension came can talk to it at once', async () => {
    await goto('https://www.shop.test/before')
    await goto('https://www.shop.test/')
    assert.deepEqual(await page('return [document.documentElement.dataset.first, typeof chrome]'), ['undefined', 'undefined'])
    await install(talker)
    assert.deepEqual(await ask(talker.name, { ask: 'back', n: 1 }), [{ n: 1 }, null])
    // Also one to which somebody goes back. It does not load again.
    await browser.send('WebDriver:Back')
    assert.deepEqual(await page('return [document.documentElement.dataset.first, typeof chrome]'), ['undefined', 'object'])
  })

  await t.test('only pages that it names have chrome, from their first line on', async () => {
    const seen = {}
    for (const address of ['https://shop.test/', 'https://www.shop.test/deep/page', 'https://news.test/talk/1', 'https://news.test/', 'https://shop.test.other.test/', 'https://other.test/', 'http://www.shop.test/', 'http://plain.test/']) {
      await goto(address)
      seen[address] = await page('return document.documentElement.dataset.first + " " + (runtime ? Object.keys(runtime) : typeof chrome)')
    }
    const all = 'object connect,sendMessage,lastError'
    assert.deepEqual(seen, {
      'https://shop.test/': all,
      'https://www.shop.test/deep/page': all,
      'https://news.test/talk/1': all,
      // Another folder, another site, and what was named too widely or without a safe connection.
      'https://news.test/': 'undefined undefined',
      'https://shop.test.other.test/': 'undefined undefined',
      'https://other.test/': 'undefined undefined',
      'http://www.shop.test/': 'undefined undefined',
      'http://plain.test/': 'undefined undefined',
    })
  })

  await t.test('it answers at once, later, and with a promise, and the page hears it either way', async () => {
    await goto('https://www.shop.test/')
    assert.deepEqual(await ask(talker.name, { ask: 'later' }), ['later', null])
    assert.deepEqual(await ask(talker.name, { ask: 'promise' }), ['promised', null])
    assert.equal(await page(`return runtime.sendMessage(args[0], { ask: 'later' })`, talker.name), 'later')
    assert.deepEqual(await page(`return runtime.sendMessage(args[0], { ask: 'back', list: [1], nothing: undefined, work() {}, day: new Date(0) })`, talker.name), { list: [1], day: '1970-01-01T00:00:00.000Z' })
  })

  await t.test('it hears who is asking', async () => {
    const { documentId, contextId, ...who } = await page(`return runtime.sendMessage(args[0], { ask: 'who' })`, talker.name)
    assert.deepEqual(who, { id: null, url: 'https://www.shop.test/', origin: 'https://www.shop.test', tab: 'number', frameId: 0, envType: 'content_child', documentLifecycle: 'active' })
    assert.match(documentId, /^[\da-f-]{36}$/)
  })

  await t.test('a page inside another one can talk to it too, but not one that is locked into a box', async () => {
    await goto(`https://other.test/around?${talker.name}`)
    const { free, box } = JSON.parse(await page(`for (let i = 0; i < 100 && document.title === 'Page'; i++) await new Promise(resolve => setTimeout(resolve, 50)); return document.title`))
    assert.equal(box, null)
    assert.equal(free.url, `https://www.shop.test/tells?${talker.name}&free`)
    assert.ok(free.frameId > 0)
    assert.equal(await page('return typeof chrome'), 'undefined')
  })

  const quiet = pack({ name: 'Quiet', externally_connectable: undefined })
  await t.test('whoever is not named hears the same as if the extension was not there', async () => {
    await install(quiet)
    await goto('https://www.shop.test/')
    for (const name of [quiet.name, 'a'.repeat(32)]) {
      assert.deepEqual(await ask(name, 'hello'), [null, NOBODY])
      assert.equal(await page(`return runtime.sendMessage(args[0], 'hello').catch(error => [error instanceof window.Error, error.message].join())`, name), `true,${NOBODY}`)
      assert.equal(await page(`return new Promise(resolve => runtime.connect(args[0]).onDisconnect.addListener(() => resolve(runtime.lastError?.message)))`, name), NOBODY)
    }
    assert.equal(await page('return typeof runtime.lastError'), 'undefined')
  })

  await t.test('what makes no sense is said at once', async () => {
    const said = await page(`
      const says = work => { try { work(); return 'nothing' } catch (error) { return error instanceof window.Error ? error.message : 'something else' } }
      const ring = {}; ring.ring = ring
      const port = runtime.connect(args[0]); port.disconnect()
      return [() => runtime.sendMessage({ ask: 'now' }), () => runtime.connect(), () => runtime.sendMessage('Talker', 1), () => runtime.sendMessage(args[0], ring), () => port.postMessage(ring), () => port.postMessage(1)].map(says)`, talker.name)
    assert.deepEqual(said, [
      'chrome.runtime.sendMessage() called from a webpage must specify an Extension ID (string) for its first argument.',
      'chrome.runtime.connect() called from a webpage must specify an Extension ID (string) for its first argument.',
      "Invalid extension id: 'Talker'",
      'Could not serialize message.',
      'Could not serialize message.',
      'Attempt to postMessage on disconnected port',
    ])
  })

  await t.test('a line stays open in both directions until one of them ends it', async () => {
    const talk = `
      const port = runtime.connect(args[0], { name: 'line' }), heard = []
      port.onMessage.addListener(word => { heard.push(word); if (heard.length === 1) port.postMessage(['a', 1]); else args[1] === 'page' ? port.disconnect() : port.postMessage('end') })
      port.onDisconnect.addListener(one => heard.push([one === port, runtime.lastError ?? 'no error']))
      for (let i = 0; i < 100 && heard.length < (args[1] === 'page' ? 2 : 3); i++) await new Promise(resolve => setTimeout(resolve, 30))
      return heard`
    const heard = [{ name: 'line', origin: 'https://www.shop.test' }, { heard: ['a', 1] }]
    assert.deepEqual(await page(talk, talker.name, 'extension'), [...heard, [true, 'no error']])
    assert.deepEqual(await page(talk, talker.name, 'page'), heard)
    assert.equal((await ask(talker.name, { ask: 'now' }))[0].left, 'line')
  })

  await t.test('it is woken when it sleeps', async () => {
    const sleep = `const { extension } = WebExtensionPolicy.getByID(idOf(args[0])); await extension.terminateBackground(); return extension.backgroundState`
    assert.equal(await inside(sleep, talker.name), 'stopped')
    assert.deepEqual(await ask(talker.name, { ask: 'now' }), [{ times: 1, left: null }, null])
    assert.equal(await inside(sleep, talker.name), 'stopped')
    assert.deepEqual(await page(`return new Promise(resolve => runtime.connect(args[0], { name: 'morning' }).onMessage.addListener(resolve))`, talker.name), { name: 'morning', origin: 'https://www.shop.test' })
  })

  await t.test('it hears a page that says something and goes away before it is awake', async () => {
    const sleepy = pack({ name: 'Sleepy' }, 'for (const end = Date.now() + 700; Date.now() < end; );')
    await install(sleepy)
    await goto('https://www.shop.test/')
    await inside('await until(() => WebExtensionPolicy.getByID(idOf(args[0])).extension.backgroundState === "running"); await WebExtensionPolicy.getByID(idOf(args[0])).extension.terminateBackground()', sleepy.name)
    await page(`runtime.sendMessage(args[0], 'signed in').catch(() => {}); location.href = 'https://www.shop.test/welcome'`, sleepy.name)
    await inside(`await until(() => gBrowser.currentURI.spec.endsWith('/welcome') && WebExtensionPolicy.getByID(idOf(args[0])).extension.backgroundState === 'running')`, sleepy.name)
    assert.deepEqual((await ask(sleepy.name, { ask: 'last' }))[0], ['signed in', 'https://www.shop.test/', 'https://www.shop.test', 'number'])
  })

  await t.test('in private windows only when it may be there', async () => {
    const address = `https://www.shop.test/tells?${talker.name}`
    assert.equal(await inside('return shown(args[0], true)', address), null)
    await inside(`await ExtensionPermissions.add(idOf(args[0]), { permissions: ['internal:privateBrowsingAllowed'], origins: [] }); const addon = await AddonManager.getAddonByID(idOf(args[0])); await addon.disable(); await addon.enable()`, talker.name)
    assert.equal((await inside('return shown(args[0], true)', address)).url, address)
  })

  await t.test('other extensions reach it as its maker has said', async () => {
    const friend = pack({ name: 'Friend', externally_connectable: { ids: [talker.name] } })
    const stranger = pack({ name: 'Stranger' })
    await install(friend)
    await install(stranger)
    await goto('https://www.shop.test/')
    const reach = async ({ name }) => (await ask(talker.name, { ask: 'other', id: name }))[0]
    assert.deepEqual(await reach(friend), { from: 'Talker' })
    // Names nobody, so every extension may.
    assert.deepEqual(await reach(quiet), { from: 'Talker' })
    // Names only websites.
    assert.equal(await reach(stranger), NOBODY)
  })

  await t.test('programs of this computer', { skip: process.platform !== 'win32' }, async t => {
    const start = async (words, more) => (await ask(talker.name, { ask: 'program', name: program.name, words, ...more }))[0]
    const started = [`chrome-extension://${talker.name}/`, '--parent-window=0']
    await t.test('one that names the extension is started as Chrome does it, and talks with it', async () => {
      program.knows(talker.name)
      assert.deepEqual(await start(['one', { two: 2 }, 'end']), [[{ started, word: 'one' }, { started, word: { two: 2 } }], 'Native host has exited.'])
      assert.deepEqual(await start(['only'], { once: true }), [{ started, word: 'only' }, null])
    })
    await t.test('one that names another extension is not', async () => {
      program.knows('b'.repeat(32))
      const forbidden = 'Access to the specified native messaging host is forbidden.'
      assert.deepEqual(await start(['one']), [[], forbidden])
      assert.deepEqual(await start(['one'], { once: true }), [null, forbidden])
    })
    await t.test('and one that is not there is missed in the words of Chrome', async () => {
      program.leave()
      const missing = 'Specified native messaging host not found.'
      assert.deepEqual(await start(['one']), [[], missing])
      assert.deepEqual(await start(['one'], { once: true }), [null, missing])
    })
  })

  await t.test('when it goes, nobody finds it any more', async () => {
    await inside('for (const addon of await AddonManager.getAddonsByTypes(["extension"])) if (addon.id.endsWith("@webstore.invalid")) await addon.uninstall()')
    assert.deepEqual(await ask(talker.name, { ask: 'now' }), [null, NOBODY])
    await goto('https://www.shop.test/')
    assert.equal(await page('return typeof chrome'), 'undefined')
  })

  await t.test('nothing went wrong on the way', async () => {
    const said = await inside('return Services.console.getMessageArray().map(one => one.message ?? String(one)).filter(one => /webstore-(websites|programs|bridge)|WebsitesChild/.test(one)).map(one => one.slice(0, 400))')
    // The engine notes when it cannot start a program.
    assert.deepEqual(said.filter(one => !/native messaging host/.test(one)), [])
  })
})

/** A program of ours, and the entry by which Chrome would find it. The entry has a name that nobody else has, stands only under
 * this person, and is taken away again, also when a test before was broken off. */
function programFor(t, folder) {
  const name = 'invalid.custom_browser.test'
  const registry = (...how) => process.platform === 'win32' && spawnSync('reg', [how[0], `HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\${name}`, ...how.slice(1), '/f'], { stdio: 'ignore', windowsHide: true })
  const leave = () => registry('delete')
  const about = path.join(folder, 'program.json')
  writeFileSync(path.join(folder, 'program.cmd'), `@"${process.execPath}" "${path.join(TALKER, 'program.mjs')}" %*\r\n`)
  t.after(leave)
  return {
    name,
    leave,
    knows(extension) {
      writeFileSync(about, JSON.stringify({ name, description: 'For a test', path: 'program.cmd', type: 'stdio', allowed_origins: [`chrome-extension://${extension}/`] }))
      registry('add', '/ve', '/d', about)
    },
  }
}
