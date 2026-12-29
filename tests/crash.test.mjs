// The whole browser falls over. It comes back by itself with all pages and says so. What happened goes out only if the
// person agreed to that, and never holds a word about their pages.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { after, test } from 'node:test'
import { root } from '../scripts/moz.mjs'
import { launch, programPath } from './lib/browser.mjs'
import { startCrashReceiver } from './lib/crash-receiver.mjs'
import { connect, patience } from './lib/marionette.mjs'
import { ownFolder } from './lib/own-folder.mjs'
import { site } from './lib/site.mjs'

const { name, version } = JSON.parse(readFileSync(path.join(root, 'brand.json'), 'utf8'))
const isWindows = process.platform === 'win32'
const skip = !existsSync(process.env.PROGRAM ?? programPath('release')) && 'needs the full version'

/** Where all copies of the browser keep reports that wait. Whoever works here can have some of their own, so these get another place. */
const own = skip ? null : ownFolder()
const place = own && path.join(own.roaming, 'Crash Reports')
after(() => own?.forget())
const waiting = () => (existsSync(path.join(place, 'pending')) ? readdirSync(path.join(place, 'pending')) : [])

/** How long ago the last crash was, for whoever asks. */
function setLastCrash(seconds) {
  mkdirSync(place, { recursive: true })
  writeFileSync(path.join(place, 'LastCrash'), String(Math.floor(Date.now() / 1000) - seconds))
}

/** The programs that somebody sees after a crash, each with its number. */
const reporters = () =>
  (isWindows
    ? execFileSync('powershell', ['-NoProfile', '-Command', `Get-Process crashreporter -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Id) $($_.MainWindowTitle)" }; exit 0`], { encoding: 'utf8' })
    : spawnSync('pgrep', ['-l', '-x', 'crashreporter'], { encoding: 'utf8' }).stdout
  ).trim().split(/\r?\n/).filter(Boolean)

const FALL = `
  const { ctypes } = ChromeUtils.importESModule('resource://gre/modules/ctypes.sys.mjs')
  setTimeout(() => { ctypes.cast(ctypes.intptr_t(8), ctypes.PointerType(ctypes.int32_t)).contents.value = 1 }, 100)`

/** Starts it with two pages, lets it fall over, and gives back what comes after it. */
async function fall(t, { agrees, since }) {
  const receiver = await startCrashReceiver()
  const web = await site({ '/': '<!doctype html><title>Page one</title>', '/bank': '<!doctype html><title>Page two</title>' })
  const before = new Set(waiting())
  setLastCrash(since)
  const browser = await launch({
    kind: 'release',
    visible: 'hidden',
    settings: { 'intl.locale.requested': 'en-US', 'custom.guide.done': true, 'browser.crashReports.unsubmittedCheck.autoSubmit2': agrees, 'browser.sessionstore.interval': 500 },
    env: { ...own.env, MOZ_CRASHREPORTER_DISABLE: '', MOZ_CRASHREPORTER: '1', MOZ_CRASHREPORTER_URL: receiver.url },
  })
  t.after(async () => {
    for (const one of reporters()) process.kill(Number(one.split(' ')[0]))
    await receiver.close()
    await web.close()
    for (const file of waiting()) if (!before.has(file)) rmSync(path.join(place, 'pending', file), { force: true })
    rmSync(browser.profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
  })
  await browser.goto(web.url)
  await browser.chrome(`gBrowser.addTrustedTab(args[0]); await new Promise(resolve => setTimeout(resolve, 2500))`, `${web.url}bank?account=GR16`)
  const { 'marionette.port': port } = Object.fromEntries([...readFileSync(path.join(browser.profile, 'user.js'), 'utf8').matchAll(/user_pref\("([^"]+)", (.+)\);/g)].map(([, key, value]) => [key, JSON.parse(value)]))
  browser.chrome(FALL).catch(() => {})
  await new Promise(resolve => setTimeout(resolve, 1500))
  return { receiver, port, browser }
}

/** The browser that came back by itself. On a Mac the one that fell over still takes calls for a while, until all about it is written down. */
async function comeBack(port) {
  const end = Date.now() + 40_000 * patience
  let browser
  while (!browser) {
    browser = await connect({ port, timeout: Math.max(0, end - Date.now()) }).catch(async error => {
      if (Date.now() > end) throw error
      await new Promise(resolve => setTimeout(resolve, 500))
    })
  }
  await browser.chrome(`for (let n = 0; n < 100 && gBrowser.tabs.length < 2; n++) await new Promise(resolve => setTimeout(resolve, 100)); await new Promise(resolve => setTimeout(resolve, 1200))`)
  return browser
}

const SEND = `
  const { UnsubmittedCrashHandler } = ChromeUtils.importESModule('resource:///modules/ContentCrashHandlers.sys.mjs')
  await UnsubmittedCrashHandler.checkForUnsubmittedCrashReports()
  await new Promise(resolve => setTimeout(resolve, 2500))`

test('it comes back by itself, and tells us when the person agreed', { timeout: 120_000, skip }, async t => {
  const begin = Date.now() / 1000
  const { receiver, port, browser } = await fall(t, { agrees: true, since: 100_000 })
  const back = await comeBack(port)
  const seen = await back.chrome(`return { pages: gBrowser.tabs.map(tab => tab.label), says: document.querySelector('#toast > span:not(.glass-icon)')?.textContent, window: Boolean(document.querySelector('#page-bar')) }`)
  assert.deepEqual(seen, { pages: ['Page one', 'Page two'], says: 'The browser closed suddenly and opened again, with your pages', window: true })
  assert.deepEqual(reporters(), [], 'a window stands there that nobody needs')

  await back.chrome(SEND)
  await back.quit()
  await browser.exited
  // Reports of other copies may have waited there too.
  const own = receiver.reports.map(({ fields }) => fields).filter(({ CrashTime, ProcessType = 'main' }) => Number(CrashTime) > begin && ProcessType === 'main')
  assert.equal(own.length, 1)
  const [fields] = own
  const allowed = new Set(readFileSync(path.join(root, 'overlay/toolkit/crashreporter/OurReportFields.txt'), 'utf8').split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith('#')))
  assert.deepEqual(Object.keys(fields).filter(one => one !== 'extra' && !allowed.has(one)), [])
  assert.equal(fields.ProductName, name)
  // Two versions of ours can stand on the same version of the engine.
  assert.equal(fields.Version, version)
  assert.ok(fields.StackTraces, 'nobody could repair anything without it')
  assert.doesNotMatch(JSON.stringify(receiver.reports), /127\.0\.0\.1|bank|account|GR16|Users|\/home\//)
})

test('it says nothing to us when the person did not agree', { timeout: 120_000, skip }, async t => {
  const { receiver, port, browser } = await fall(t, { agrees: false, since: 100_000 })
  const back = await comeBack(port)
  await back.chrome(SEND)
  await back.quit()
  await browser.exited
  assert.equal(receiver.reports.length, 0)
})

test('when it falls over again and again it asks first', { timeout: 120_000, skip }, async t => {
  const { receiver } = await fall(t, { agrees: true, since: 20 })
  let there = []
  for (let n = 0; n < 40 && !there.length; n++) {
    await new Promise(resolve => setTimeout(resolve, 250))
    there = reporters()
  }
  assert.equal(there.length, 1)
  assert.equal(receiver.reports.length, 0)
})
