// Extensions from the Chrome Web Store: what only our own build of the engine can do (patches/webstore-origins.patch, webstore-worker.patch and
// driving.patch). The quick build runs Mozilla's program, and the full one believes no store but the real one. So this needs a full version that
// believes the store of the tests, for this one trial (docs/webstore.md says how):
//   BUILD=quick PROGRAM=obj-release/dist/bin/… node --test tests/webstore-compiled.test.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { test } from 'node:test'
import { root } from '../scripts/moz.mjs'
import { driver } from './lib/driver.mjs'

const skip = !/obj-release.dist.bin/.test(process.env.PROGRAM ?? '') && 'needs a full version that believes the store of the tests'
const WORKER = readFileSync(path.join(root, 'tests', 'lib', 'driver', 'worker.js'), 'utf8')
const ANOTHER = `chrome-extension://${'b'.repeat(32)}`

const FILES = {
  // First of all it looks where it is, as many do, and then it gives itself both names.
  'worker.js': `
    const found = [typeof window, typeof self, 'window' in self]
    self.window = self
    var document = 'mine'
    const names = [found, document, window === self, typeof importScripts]
    ${WORKER}
    chrome.runtime.onMessage.addListener((message, sender, answer) => void (message === 'names' && answer(names)))`,
  'around.html': '<!doctype html><title>Around</title><script src="around.js"></script><body>',
  'around.js': `
    const heard = []
    addEventListener('message', ({ data, origin }) => heard.push([data, origin]))
    const said = what => (document.title = 'Said ' + JSON.stringify(what))
    if (!location.hash) chrome.runtime.sendMessage('names', said)
    addEventListener('load', () => {
      if (!location.hash) return
      const frame = document.createElement('iframe')
      frame.onload = () => {
        frame.contentWindow.postMessage('hello', '*')
        setTimeout(() => said(heard), 500)
      }
      frame.src = location.hash.slice(1)
      document.body.append(frame)
    })`,
}

test('what only our own build of the engine can do', { skip, timeout: 100_000 }, async t => {
  let ours
  const told = []
  const server = http.createServer(async (request, response) => {
    let body = ''
    for await (const part of request) body += part
    if (request.url === '/tell') told.push(JSON.parse(body))
    const rules = request.url === '/named' ? { 'content-security-policy': `frame-ancestors ${ours}` } : {}
    response.writeHead(200, { 'content-type': 'text/html', ...rules })
    response.end(`<!doctype html><title>Website</title><script>
      const tell = what => fetch('/tell', { method: 'POST', body: JSON.stringify(what) })
      addEventListener('message', ({ data, origin }) => tell([data, origin]))
      tell(['around', ...location.ancestorOrigins])
      for (const to of ['${ours}', '${ANOTHER}']) parent.postMessage('for ' + to, to)
    </script>`)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => (server.closeAllConnections(), server.close()))
  const site = `http://127.0.0.1:${server.address().port}`

  const browser = await driver(t, { files: FILES })
  ours = `chrome-extension://${browser.id.split('@')[0]}`
  /** Opens the page of the extension, with a website in it, and gives back what it says. */
  const said = async (address = '') => {
    told.length = 0
    const title = await browser.run(
      `const tab = gBrowser.addTrustedTab(args[1])
       const title = await until(() => /^Said /.test(tab.label) && tab.linkedBrowser.contentTitle, 8000)
       gBrowser.removeTab(tab)
       return title`,
      `${browser.home}around.html${address && `#${address}`}`,
    )
    return JSON.parse(title.slice('Said '.length))
  }

  await t.test('its background is no page: it can give itself the names that a page has', async () => {
    assert.deepEqual(await said(), [['undefined', 'object', false], 'mine', true, 'function'])
  })

  await t.test('a website that names it knows it by its name in Chrome', async () => {
    assert.deepEqual(await said(`${site}/named`), [[`for ${ours}`, site]])
    assert.deepEqual(told, [['around', ours], ['hello', ours]])
  })

  await t.test('all others hear the word of the engine', async () => {
    await said(`${site}/other`)
    const here = browser.home.slice(0, -1)
    assert.deepEqual(told, [['around', here], ['hello', here]])
  })

  await t.test('no website can draw a part of itself a second time', async () => {
    assert.deepEqual(await browser.inPage(`return ['-moz-element(#a)', 'none'].map(value => CSS.supports('background-image', value))`), [false, true])
  })

  await t.test('an endless script in a world of its own ends, and the page goes on', async () => {
    const { attach, detach, send } = browser
    await attach()
    const { frameTree } = await send('Page.getFrameTree')
    const { executionContextId: contextId } = await send('Page.createIsolatedWorld', { frameId: frameTree.frame.id, worldName: 'mine' })
    await assert.rejects(send('Runtime.evaluate', { expression: 'for (;;);', contextId, timeout: 300 }), /Execution was terminated/)
    const before = Date.now()
    assert.equal((await send('Runtime.evaluate', { expression: '1 + 1' })).result.value, 2)
    assert.ok(Date.now() - before < 2000)
    await detach()
  })
})
