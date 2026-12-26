// A browser with a small extension of our own (lib/driver) that uses pages as Claude and ChatGPT do: everything goes through
// chrome.debugger. The test speaks with it from one of its pages, in a tab of its own behind the others.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { root } from '../../scripts/moz.mjs'
import { crx, maker, nameOfExtension, nameOfStore, store } from './crx.mjs'
import { trial } from './window.mjs'

export { skip } from './crx.mjs'

/** A website whose only page answers only when it is told to: { url, asked(), answer() }. `asked()` waits until somebody has come. */
export async function slowSite(t) {
  const waiting = []
  const server = createServer((request, response) => (request.url === '/' ? waiting.push(response) : response.writeHead(404).end()))
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  return {
    url: `http://127.0.0.1:${server.address().port}/`,
    async asked() {
      for (const end = Date.now() + 10_000; !waiting.length; ) {
        if (Date.now() > end) throw new Error('Nobody has come to the slow website')
        await new Promise(resolve => setTimeout(resolve, 10))
      }
    },
    answer: () => waiting.splice(0).forEach(one => one.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' }).end('<!doctype html><title>Late</title><p>Late</p>')),
  }
}

const fileOf = (folder, name) => readFileSync(path.join(root, 'tests', 'lib', folder, name))
const FILES = {
  'manifest.json': fileOf('driver', 'manifest.json'),
  'worker.js': fileOf('driver', 'worker.js'),
  ...Object.fromEntries(['answer.js', 'page.html', 'page.js'].map(name => [name, fileOf('worker', name)])),
}

/** Code with all rights in the window of the browser can use these. */
const HELP = `
  const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs')
  const { Drivers } = ChromeUtils.importESModule('resource://custom/driving/drivers.sys.mjs')
  /** Puts a page behind the first one to sleep. */
  const sleep = async tab => { gBrowser.selectedTab = tabs()[0]; await wait(100); await gBrowser.prepareDiscardBrowser(tab); gBrowser.discardBrowser(tab, true); await until(() => !tab.linkedPanel) }
  const until = async (test, ms = 5000) => { const end = Date.now() + ms; for (;;) { const value = await test(); if (value || Date.now() > end) return value; await wait(20) } }
  const extension = () => WebExtensionPolicy.getByID(args[0]).extension
`

/** `isAllowed: false` is an extension that was here before this browser could do that: the person has not said yes yet. Gives back what
 * trial() gives, and:
 *   tabs                the numbers of the three pages, as extensions know them
 *   ask(what, …)        something out of lib/driver/worker.js
 *   start(what, …)      the same without waiting. It gives back a function that waits for the answer
 *   attach(at = 0), detach(at = 0), send(method, params, at = 0), heard(name)   for the page at this place in the list
 *   run(code, …)        code in the window of the browser. Its own arguments begin at args[1]
 *   inPage(code, …)     code in the first page, also when it is not in front
 *   id, home            the id of the extension and the address of its files
 *   place               the folder into which files are saved */
export async function driver(t, { isAllowed = true, settings = {}, manifest = {}, files = {}, ...options } = {}) {
  const [made, sold] = [maker(), store()]
  const id = `${nameOfExtension(made)}@webstore.invalid`
  const place = mkdtempSync(path.join(os.tmpdir(), 'driver-'))
  t.after(() => rmSync(place, { recursive: true, force: true }))
  const browser = await trial(t, {
    ...options,
    settings: {
      'custom.webstore.test.key': nameOfStore(sold),
      'security.notification_enable_delay': 0,
      'browser.download.folderList': 2,
      'browser.download.dir': place,
      // Otherwise the engine soon puts its own list of closed websites in the place of ours.
      'extensions.remoteSettings.disabled': true,
      ...settings,
    },
  })
  const run = (code, ...more) => browser.hands(HELP + code, id, ...more)

  const file = path.join(place, 'driver.crx')
  const about = { ...JSON.parse(FILES['manifest.json']), ...manifest }
  writeFileSync(file, crx({ ...FILES, ...files, 'manifest.json': JSON.stringify(about) }, { maker: made, store: sold }))
  const [address, home] = await run(
    `const file = Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile)
     file.initWithPath(args[1])
     const install = await AddonManager.getInstallForFile(file, 'application/x-xpinstall', { source: 'webstore' })
     await install.install()
     await extension().promiseBackgroundStarted()
     const { ExtensionPermissions } = ChromeUtils.importESModule('resource://gre/modules/ExtensionPermissions.sys.mjs')
     if (args[2]) await ExtensionPermissions.add(args[0], { permissions: ['debugger'], origins: [], data_collection: [] }, extension())
     // Its page stands at the end of the list, and the first page stays in front.
     const tab = gBrowser.addTrustedTab(extension().baseURL + 'page.html')
     await until(() => tab.label === 'Worker page')
     return [tab.linkedBrowser.currentURI.spec, extension().baseURL]`,
    file,
    isAllowed,
  )

  const places = {}
  await browser.send('Marionette:SetContext', { value: 'content' })
  for (const handle of await browser.send('WebDriver:GetWindowHandles')) {
    await browser.send('WebDriver:SwitchToWindow', { handle, focus: false })
    places[await browser.page('return location.href')] = handle
  }
  /** Code in a page that need not be in front. */
  const at = async (where, code, ...how) => {
    await browser.send('Marionette:SetContext', { value: 'content' })
    await browser.send('WebDriver:SwitchToWindow', { handle: where, focus: false })
    return browser.page(code, ...how)
  }
  const [first] = Object.entries(places).find(([one]) => one === browser.web.url) ?? []
  const inPage = (code, ...how) => at(places[first], code, ...how)
  const said = answer => {
    if (answer?.error && Object.keys(answer).length === 1) throw new Error(answer.error)
    return answer?.value
  }

  let last = 0
  const ask = (what, ...how) => at(places[address], `return JSON.parse(JSON.stringify((await window.ask('worker', ...args)) ?? null))`, what, ...how)
  const start = async (what, ...how) => {
    const name = `asked${++last}`
    await at(places[address], `window[args[0]] = window.ask('worker', ...args.slice(1)); window[args[0]].catch(() => {})`, name, what, ...how)
    return () => at(places[address], `return JSON.parse(JSON.stringify((await window[args[0]]) ?? null))`, name)
  }
  const tabs = await ask('tabs', browser.web.url)
  return {
    ...browser,
    ask,
    home,
    id,
    inPage,
    run,
    start,
    tabs,
    place,
    attach: async (which = 0) => said(await ask('attach', { tabId: tabs[which] })),
    detach: async (which = 0) => said(await ask('detach', { tabId: tabs[which] })),
    send: async (method, params, which = 0) => said(await ask('send', { tabId: tabs[which] }, method, params)),
    heard: (name, ms = 5000) => ask('heard', name, ms),
  }
}
