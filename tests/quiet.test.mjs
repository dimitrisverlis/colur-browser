// With whom does the browser talk when nobody touches it? Everything it wants goes through a door that writes down the
// names. A new name here means that a new version of the engine wants something that nobody has looked at yet.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { launch } from './lib/browser.mjs'

/** Each of them has a reason. */
const KNOWN = {
  'firefox.settings.services.mozilla.com': 'lists of extensions and certificates that were withdrawn, and of what follows people around',
  'firefox-settings-attachments.cdn.mozilla.net': 'the same lists',
  'content-signature-2.cdn.mozilla.net': 'whether these lists are real',
  'push.services.mozilla.com': 'messages of pages that somebody allowed, and urgent changes of these lists',
  'detectportal.firefox.com': 'whether the network wants a sign-in first, as in a hotel',
  'aus5.mozilla.org': 'where the parts for locked films and for video calls are',
  'ciscobinary.openh264.org': 'the part for video calls',
  'update.googleapis.com': 'the part for locked films',
  'dl.google.com': 'the part for locked films',
  'edgedl.me.gvt1.com': 'the part for locked films',
  'redirector.gvt1.com': 'the part for locked films',
}
/** Google hands the part for locked films out under its main name too, about every fourth time. Nothing else may be asked for
 * there. */
const GOOGLE = 'www.google.com'
const isPart = ({ hostname, pathname }) => hostname === GOOGLE && pathname.startsWith('/dl/release2/chrome_component/')
const SECONDS = 62

test('it talks only with those that it needs', { timeout: 120_000 }, async t => {
  const asked = new Set()
  const door = http.createServer((request, response) => {
    const address = new URL(request.url)
    if (!isPart(address)) asked.add(address.hostname)
    response.writeHead(204).end()
  })
  door.on('connect', ({ url }, socket, head) => {
    const [host, port] = url.split(':')
    asked.add(host)
    const other = net.connect(Number(port), host, () => {
      socket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      other.write(head)
      other.pipe(socket).pipe(other)
    })
    const end = () => [other, socket].forEach(one => one.destroy())
    other.on('error', end)
    socket.on('error', end)
  })
  await new Promise(resolve => door.listen(0, '127.0.0.1', resolve))
  const { port } = door.address()
  const folder = mkdtempSync(path.join(os.tmpdir(), 'quiet-test-'))
  const temporary = path.join(folder, 'temporary')
  mkdirSync(temporary)
  const browser = await launch({
    visible: 'hidden',
    env: { TEMP: temporary, TMP: temporary },
    settings: { 'security.remote_settings.intermediates.enabled': true, 'custom.guide.done': true, 'network.proxy.type': 1, 'network.proxy.http': '127.0.0.1', 'network.proxy.http_port': port, 'network.proxy.ssl': '127.0.0.1', 'network.proxy.ssl_port': port },
  })
  const shop = http.createServer((request, response) => response.writeHead(200, { 'content-type': 'application/octet-stream' }).end('MZ, but nothing that runs'))
  await new Promise(resolve => shop.listen(0, '127.0.0.1', resolve))
  t.after(async () => {
    await browser.close()
    for (const one of [door, shop]) {
      one.close()
      one.closeAllConnections()
    }
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
  })
  // When the way there is locked (https), only the name goes through the door. What is asked for behind it the engine knows.
  await browser.chrome(`window.toGoogle = []; Services.obs.addObserver(one => { const { URI } = one.QueryInterface(Ci.nsIHttpChannel); if (URI.host === '${GOOGLE}') window.toGoogle.push(URI.spec) }, 'http-on-modify-request')`)
  const isUnseen = asked.has(GOOGLE)
  // Without a key of ours nobody could say whether a downloaded program is harmful, so nobody hears of it.
  const isHere = await browser.chrome(`
    const { Downloads } = ChromeUtils.importESModule('resource://gre/modules/Downloads.sys.mjs')
    const one = await Downloads.createDownload({ source: args[0], target: args[1] })
    await one.start()
    return one.succeeded`, `http://127.0.0.1:${shop.address().port}/program.exe`, path.join(folder, 'program.exe'))
  assert.ok(isHere)
  await new Promise(resolve => setTimeout(resolve, SECONDS * 1000))
  const toGoogle = await browser.chrome('return window.toGoogle')
  if (!isUnseen && toGoogle.length && toGoogle.every(address => isPart(new URL(address)))) asked.delete(GOOGLE)
  // Our own places have no address yet (brand.json).
  assert.deepEqual([...asked].filter(name => !Object.hasOwn(KNOWN, name) && !name.endsWith('.invalid')), [])
  assert.ok(asked.size > 0, 'the door was never used, so this says nothing')
  // The certificates between a site and those who vouch for it come as one file. The engine itself would leave it there.
  const { count, theirFolder } = await browser.chrome(`const { RemoteSecuritySettings } = ChromeUtils.importESModule('resource://gre/modules/psm/RemoteSecuritySettings.sys.mjs')
    const all = await RemoteSecuritySettings.init().IntermediatePreloadsClient.client.db.list(); return { count: all.filter(one => one.cert_import_complete).length, theirFolder: PathUtils.tempDir }`)
  assert.ok(count > 1000, `only ${count} of them have come`)
  assert.equal(theirFolder.toLowerCase(), temporary.toLowerCase())
  assert.deepEqual(readdirSync(temporary).filter(name => name.endsWith('.zip')), [])
})
