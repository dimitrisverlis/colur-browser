// The same favourites here and in a real Chromium, with everything that lies between the two: the extension, the entry by which it finds the
// small program, and the letters. Only the number of the test stands in that entry's name, and it goes again afterwards.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { helperPath } from './lib/bridge.mjs'
import { launch } from './lib/browser.mjs'
import { chromium, chromiumPath } from './lib/chromium.mjs'

const skip = (process.platform !== 'win32' || process.env.BUILD === 'quick' || !existsSync(helperPath())) ? 'needs the full version on Windows' : !chromiumPath() && 'needs a Chromium: npx playwright install chromium'
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

const HELP = `
  const Bridge = ChromeUtils.importESModule('resource://custom/bridge.sys.mjs')
  const { PlacesUtils: { bookmarks } } = ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs')
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
  const until = async (test, ms = 90_000) => { const end = Date.now() + ms; for (;;) { const value = await test(); if (value || Date.now() > end) return value; await wait(100) } }
  const has = async title => (await bookmarks.search({ title })).length
`

test('the same favourites here and in a real Chromium', { timeout: 300_000, skip }, async t => {
  const boxes = mkdtempSync(path.join(os.tmpdir(), 'bridge-'))
  const name = `custom.browser_bridge_test_${path.basename(boxes).slice(7).toLowerCase()}`
  const entry = `HKCU\\Software\\Chromium\\NativeMessagingHosts\\${name}`
  const browser = await launch({ kind: 'release', settings: { 'custom.guide.done': true, 'intl.locale.requested': 'en-US', 'custom.bridge.test': boxes } })
  t.after(async () => {
    const reg = (...words) => spawnSync('reg', words, { encoding: 'utf8', windowsHide: true }).stdout?.trim()
    reg('delete', entry, '/f')
    // The one above it stays for whoever has others in it.
    const above = path.win32.dirname(entry)
    if (reg('query', above) === '') reg('delete', above, '/f')
    await browser.close()
    rmSync(boxes, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
  })
  const run = (code, ...args) => browser.chrome(HELP + code, ...args)

  // The browser itself writes the extension down, for whoever adds it by hand.
  const folder = await run(`await Bridge.turnOn(); await bookmarks.insert({ parentGuid: bookmarks.toolbarGuid, title: 'Bread', url: 'https://bread.test/' }); return Bridge.putExtension()`)
  const manifest = JSON.parse(readFileSync(path.join(folder, 'manifest.json'), 'utf8'))
  assert.doesNotMatch(readFileSync(path.join(folder, '_locales', 'el', 'messages.json'), 'utf8'), /\{\{/)
  // It asks for the favourites only when somebody has pressed yes.
  assert.deepEqual([manifest.permissions, manifest.optional_permissions], [['alarms', 'nativeMessaging', 'storage'], ['background', 'bookmarks']])
  const worker = path.join(folder, 'worker.js')
  writeFileSync(worker, readFileSync(worker, 'utf8').replace("'custom.browser_bridge'", `'${name}'`))
  const id = await run(`return Services.prefs.getStringPref('custom.bridge.id')`)
  const start = path.join(boxes, 'letter-box.bat')
  writeFileSync(start, `@echo off\r\n"${helperPath()}" --boxes "${boxes}" %*\r\n`)
  const about = path.join(boxes, 'about.json')
  writeFileSync(about, JSON.stringify({ name, description: 'Test', path: start, type: 'stdio', allowed_origins: [`chrome-extension://${id}/`] }))
  assert.equal(spawnSync('reg', ['add', entry, '/ve', '/t', 'REG_SZ', '/d', about, '/f'], { stdio: 'ignore', windowsHide: true }).status, 0)

  const { page, press: pressThere } = await chromium(t, { extensions: [folder] })
  // Its page opens by itself. The number is the one that this browser lets in.
  const there = await page(`${id}/page.html`)
  const words = () => there.run(`return [...document.querySelectorAll('#place p')].map(one => one.textContent)`)
  const press = async label => {
    for (let n = 0; n < 60; n++) {
      if (await there.run(`const one = [...document.querySelectorAll('button')].find(each => each.textContent === ${JSON.stringify(label)}); one?.click(); return Boolean(one)`)) return
      await wait(100)
    }
    throw new Error(`No button: ${label} beside ${await words()}`)
  }
  const pictures = process.env.PICTURES
  const look = async what => pictures && writeFileSync(path.join(pictures, `extension-${what}.png`), await there.picture(1100, 640))
  await look('off')
  await press('Yes, keep them the same')
  assert.ok(await pressThere('Allow'), 'Chromium asks nothing')
  for (let n = 0; n < 100 && !(await words())[0]?.startsWith('Go on in'); n++) await wait(100)
  assert.match((await words())[0], /^Go on in /)
  await look('next')
  // Everything that it has is here within seconds.
  await there.run(`await chrome.bookmarks.create({ parentId: '1', title: 'Milk', url: 'https://milk.test/' }); const { id } = await chrome.bookmarks.create({ parentId: '1', title: 'Recipes' }); await chrome.bookmarks.create({ parentId: id, title: 'Cake', url: 'https://cake.test/' })`)
  // Now this browser knows how many there are. After a yes both are the same.
  const first = await run(`await until(async () => (await Bridge.bridgeState()).first?.comes === 2, 30_000); const { first, from } = await Bridge.bridgeState(); return { ...first, from }`)
  assert.deepEqual(first, { comes: 2, goes: 1, same: 0, changesHere: 0, changesThere: 0, from: 'Chromium' })
  await run(`await Bridge.join(); await until(async () => await has('Cake'))`)
  const inThere = title => there.run(`return (await chrome.bookmarks.search({ title: ${JSON.stringify(title)} })).length`)
  // It sleeps, and looks once a minute.
  for (let n = 0; n < 90 && !(await inThere('Bread')); n++) await wait(1000)
  assert.equal(await inThere('Bread'), 1)

  // A change there is here within seconds, and one from here is there within a minute.
  await there.run(`const [one] = await chrome.bookmarks.search({ title: 'Milk' }); await chrome.bookmarks.update(one.id, { title: 'Goat milk' })`)
  assert.ok(await run(`return until(() => has('Goat milk'), 20_000)`))
  await run(`const [one] = await bookmarks.search({ title: 'Cake' }); await bookmarks.update({ guid: one.guid, title: 'Apple cake' })`)
  for (let n = 0; n < 90 && !(await inThere('Apple cake')); n++) await wait(1000)
  assert.deepEqual([await inThere('Apple cake'), await inThere('Cake')], [1, 0])
  assert.ok(Date.now() - (await run(`return (await Bridge.bridgeState()).seen`)) < 65_000)
  assert.match((await words())[0], /^Your favourites are the same here and in /)
  // Nobody is signed in there, so nothing goes to a phone from it.
  assert.ok((await words()).includes('Nobody is signed in to this browser, so nothing goes from here to your phone.'))
  await look('on')

  // Somebody ends it there, and is asked once more. Here nothing goes, and the window says so.
  await press('Stop this')
  await press('No')
  await press('Stop this')
  await press('Yes, stop it')
  assert.equal(await run(`return until(async () => (await Bridge.bridgeState()).kind === 'ended')`), true)
  assert.equal(await run(`return has('Apple cake')`), 1)
  // It has given back what it was allowed, and Chromium does not have to stay open for it any more.
  assert.deepEqual(await there.run(`return (await chrome.permissions.getAll()).permissions`), ['alarms', 'nativeMessaging', 'storage'])
  await look('stopped')
})
