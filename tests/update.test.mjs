// A new version: it is found, fetched, checked and put in. One that somebody else has signed is refused, and so is an older one of ours.
// It needs a packed program and its update:
//   node scripts/package.mjs && node scripts/make-update.mjs && PROGRAM=… BUILD=release node --test tests/update.test.mjs
// With OLD=<colur.exe of a version that is out> it begins with that one, as for somebody who has it.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, generateKeyPairSync } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { brand } from '../scripts/lib/brand.mjs'
import { buildIn } from '../scripts/lib/build-number.mjs'
import { isSignedBy, sign } from '../scripts/lib/mar.mjs'
import { noteOf, systemHere } from '../scripts/lib/systems.mjs'
import { root } from '../scripts/moz.mjs'
import { forNow, launch } from './lib/browser.mjs'
import { connect, patience } from './lib/marionette.mjs'
import { ownFolder } from './lib/own-folder.mjs'
import { openReleases } from './lib/releases.mjs'

const program = process.env.PROGRAM
/** What belongs together: a folder with the program in it. On a Mac that is the program itself, and all that is no program lies in one part of it. */
const isMac = process.platform === 'darwin'
const whole = program && (isMac ? path.resolve(program, '../../..') : path.dirname(program))
const inside = (folder, ...parts) => path.join(folder, isMac ? 'Contents/Resources' : '', ...parts)
const updates = whole && path.join(whole, isMac ? '../..' : '..', 'update')
/** Only one that is signed has its note beside it (make-update.mjs). */
const skip = !(updates && existsSync(path.join(updates, noteOf(systemHere)))) && 'there is no packed program with a signed update'

/** The program that somebody has until now. */
const before = whole && process.env.OLD && !isMac ? path.dirname(process.env.OLD) : whole

const buildOf = folder => /^BuildID=(\d{14})/m.exec(readFileSync(inside(folder, 'application.ini'), 'utf8'))[1]

/** A picture that every version brings along. The old copy has something else in its place. */
const MARK = { win32: 'browser/VisualElements/VisualElements_70.png', linux: 'browser/chrome/icons/default/default64.png', darwin: 'firefox.icns' }[process.platform]

/** An update file without its signature, to be signed by somebody else. */
function unsigned(file) {
  const length = 8 + file.readUInt32BE(24)
  const head = Buffer.from(file.subarray(0, 20))
  head.writeUInt32BE(file.readUInt32BE(4) - length, 4)
  head.writeBigUInt64BE(BigInt(file.length - length), 8)
  head.writeUInt32BE(0, 16)
  const body = Buffer.from(file.subarray(20 + length))
  for (let at = head.readUInt32BE(4) - 20 + 4; at < body.length; at = body.indexOf(0, at + 12) + 1) body.writeUInt32BE(body.readUInt32BE(at) - length, at)
  return Buffer.concat([head, body])
}

const [NAME] = skip ? [] : readdirSync(updates).filter(one => one.endsWith('.mar'))
const SOON = '20990101000000'
const LONG_AGO = '20200101000000'
const NEXT = '99.0.0'

/** A release with `file` in it, and with a note that says when it was built and which version that is. `renew` puts another one in its place. */
async function shop(file, { build = SOON, version = NEXT, pace } = {}) {
  const files = {}
  const there = await openReleases(files, { pace })
  function renew(next, when = SOON, called = NEXT) {
    files['new.mar'] = next
    files[noteOf(systemHere)] = readFileSync(path.join(updates, noteOf(systemHere)), 'utf8')
      .replace(/URL="[^"]*\.mar"/, `URL="${there.folder}new.mar"`)
      .replace(/hashValue="[^"]*" size="[^"]*"/, `hashValue="${createHash('sha512').update(next).digest('hex')}" size="${next.length}"`)
      .replace(/buildID="[^"]*"/, `buildID="${when}"`)
      .replace(/displayVersion="[^"]*"/, `displayVersion="${called}"`)
  }
  renew(file, build, version)
  return { ...there, renew, address: `${there.page}/download/${noteOf(systemHere)}` }
}

/** An older copy of the program in a folder of its own, that looks for new versions at `address`. On a Mac the engine keeps what it has fetched by the place of the
 * program, and the system opens the new version by its real one. So no part of the way to it may be a link (`forNow`). */
function oldCopy(address) {
  const folder = mkdtempSync(path.join(forNow, 'browser-update-'))
  const copy = isMac ? path.join(folder, path.basename(whole)) : folder
  cpSync(before, copy, { recursive: true, verbatimSymlinks: true })
  writeFileSync(inside(copy, MARK), 'old')
  mkdirSync(inside(copy, 'distribution'), { recursive: true })
  writeFileSync(inside(copy, 'distribution', 'policies.json'), JSON.stringify({ policies: { AppUpdateURL: address } }))
  return { folder, copy }
}

const mark = copy => readFileSync(inside(copy, MARK))

/** The engine keeps what it fetched in a place for all users, one folder for every copy of the program. */
function forgetPlace(place, folder) {
  if (place && (/[\\/]updates[\\/][0-9A-F]{8,16}$/i.test(place) || place.includes(path.basename(folder)))) rmSync(place, { recursive: true, force: true })
}

/** Starts the old copy, lets it fetch the new version, closes it and starts it once more. */
async function update(t, file, how) {
  const server = await shop(file, how)
  const { folder, copy } = oldCopy(server.address)
  const old = path.join(copy, path.relative(whole, program))
  // The new version is put together in a copy of this folder. So the file about its data has to lie there from the beginning.
  const own = ownFolder({ program: old })
  const start = () => launch({ kind: 'release', program: old, visible: 'hidden', env: own.env, settings: { 'intl.locale.requested': 'en-US', 'custom.guide.done': true, 'app.update.log': true, 'app.update.disabledForTesting': false } })
  let place
  t.after(async () => {
    await server.close()
    own.forget()
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
    forgetPlace(place, folder)
  })

  const first = await start()
  const found = await first.chrome(`
    const { AppUpdater } = ChromeUtils.importESModule('resource://gre/modules/AppUpdater.sys.mjs')
    const updater = new AppUpdater(), seen = [], names = Object.fromEntries(Object.entries(AppUpdater.STATUS).map(([name, value]) => [value, name]))
    const done = new Promise(resolve => updater.addListener(status => { if (seen.at(-1) !== names[status]) seen.push(names[status]); if (/READY_FOR_RESTART|FAILED|ERROR|MANUAL|NO_UPDATE/.test(names[status])) resolve() }))
    updater.check()
    await Promise.race([done, new Promise(resolve => setTimeout(resolve, ${50_000 * patience}))])
    await new Promise(resolve => setTimeout(resolve, 600))
    return { seen, place: Services.dirsvc.get('UpdRootD', Ci.nsIFile).path }`)
  place = found.place
  await first.close()

  const after = await start()
  const { history } = await after.chrome(`
    const manager = Cc['@mozilla.org/updates/update-manager;1'].getService(Ci.nsIUpdateManager)
    for (let n = 0; n < 60 && !(await manager.getHistory()).length; n++) await new Promise(resolve => setTimeout(resolve, 250))
    return { history: (await manager.getHistory()).map(({ state, errorCode }) => ({ state, errorCode })) }`)
  await after.close()
  const log = path.join(place, 'updates', 'last-update.log')
  return { seen: found.seen, history, copy, asked: server.asked, said: `${found.seen.join(' > ')} ${JSON.stringify(history)}\n${existsSync(log) ? readFileSync(log, 'utf8').slice(-3000) : `Nothing in ${place}`}` }
}

test('everybody is told to look in the newest release, and what lies there fits', { skip }, () => {
  const said = readFileSync(inside(whole, 'application.ini'), 'utf8')
  assert.equal(/^URL=(.*)$/m.exec(said)[1].trim(), `${brand.downloadPage}/download/${noteOf(systemHere)}`)
  assert.ok(isSignedBy(readFileSync(path.join(updates, NAME)), readFileSync(path.join(root, 'overlay/toolkit/mozapps/update/updater/release_primary.der'))))
  // The program itself knows its number, and the note has to say the same. The other tests start it with an application.ini of their own, which hides that.
  const note = readFileSync(path.join(updates, noteOf(systemHere)), 'utf8')
  assert.deepEqual([/buildID="(\d+)"/.exec(note)[1], /displayVersion="([^"]+)"/.exec(note)[1]], [buildIn(whole), brand.version])
})

test('our own update goes in', { timeout: 170_000, skip }, async t => {
  const { seen, history, copy, asked, said } = await update(t, file())
  assert.equal(seen.at(-1), 'READY_FOR_RESTART', said)
  assert.equal(history[0]?.state, 'succeeded', said)
  assert.deepEqual(mark(copy), mark(whole))
  // It went the way over the two other addresses, for the note and for the file.
  assert.ok(asked.some(one => one.startsWith(`GET /latest/download/${noteOf(systemHere)}`)) && asked.some(one => one.startsWith('GET /assets/2')), asked.join('\n'))
})

/* ---- By itself, as 0.13.1 was the first to do it. */

const FIRST = '20261229151730'
const byItself = { timeout: 240_000, skip: skip || (buildOf(before) < FIRST && 'an older one says it in another way') }
/** The setup, the folder with what is prepared and the updater's own file are like this only there. */
const onWindows = { ...byItself, skip: byItself.skip || (process.platform !== 'win32' && 'only for Windows') }

/** Everything that the card in this window says from now on, and how much was here then. */
const FOLLOW = `
  const card = document.getElementById('update')
  window.said = []
  const hear = () => {
    if (card.hidden) return
    const words = card.querySelector('strong').textContent, share = card.querySelector('.update-share > span')?.textContent
    if (said.at(-1)?.words !== words) said.push({ words, shares: [] })
    if (share) said.at(-1).shares.push(parseInt(share))
  }
  new MutationObserver(hear).observe(card, { attributes: true, childList: true, subtree: true, characterData: true })
  hear()`
const [COMING, PREPARING, READY, FAILED] = ['A new version is on its way', 'The new version is being prepared', 'There is a new version', 'The new version did not arrive']
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

/** An older copy of the program for several starts, and a GitHub that has `file`. It looks every two seconds, and nobody presses anything. One that `isFixed` lies
 * where only the system may write. What was `build` long ago is nothing new. */
async function stay(t, file, { build, pace, isFixed = false } = {}) {
  const server = await shop(file, { build, pace })
  const { folder, copy } = oldCopy(server.address)
  const allow = rights => execFileSync('chmod', ['-R', rights, folder])
  if (isFixed) allow('a-w')
  const own = ownFolder({ program: path.join(copy, path.relative(whole, program)) })
  const profile = mkdtempSync(path.join(forNow, 'browser-test-'))
  const open = new Set()
  let place
  t.after(async () => {
    for (const one of open) await one.close()
    await server.close()
    own.forget()
    if (isFixed) allow('u+w')
    for (const one of [folder, profile]) rmSync(one, { recursive: true, force: true, maxRetries: 20, retryDelay: 300 })
    forgetPlace(place, folder)
  })
  return {
    copy,
    renew: server.renew,
    fetched: () => server.asked.filter(one => one.endsWith('/new.mar')).length,
    isOld: () => mark(copy).toString() === 'old',
    /** Somebody opens it. The same person comes back to what they had, and `isOther` is somebody else. */
    async start({ isOther = false } = {}) {
      const browser = await launch({
        kind: 'release',
        program: path.join(copy, path.relative(whole, program)),
        visible: 'hidden',
        env: own.env,
        settings: { 'intl.locale.requested': 'en-US', 'custom.guide.done': true, 'app.update.disabledForTesting': false, 'custom.update.every': 2, 'browser.sessionstore.interval': 500 },
        ...(!isOther && { profile }),
      })
      open.add(browser)
      await browser.chrome(FOLLOW)
      place ??= await browser.chrome(`return Services.dirsvc.get('UpdRootD', Ci.nsIFile).path`)
      return {
        ...browser,
        /** All that the card has said, as soon as it says `last`. */
        async until(last) {
          let said = []
          for (let n = 0; n < 3 * patience && said.at(-1)?.words !== last; n++) said = await browser.chrome(`for (let n = 0; n < 500 && said.at(-1)?.words !== args[0]; n++) await new Promise(resolve => setTimeout(resolve, 100)); return said`, last)
          return said
        },
        hint: () => browser.chrome(`return document.querySelector('#update p').textContent`),
        engine: () => browser.chrome(`const { currentState, STATE_PENDING } = Cc['@mozilla.org/updates/update-service;1'].getService(Ci.nsIApplicationUpdateService); return currentState === STATE_PENDING`),
        /** It has been closed for `minutes` when somebody opens it again. */
        async leave(minutes = 0) {
          open.delete(browser)
          await browser.quit()
          await browser.exited
          const closed = path.join(place, 'updates', '0', 'closed')
          if (minutes && existsSync(closed)) utimesSync(closed, Date.now() / 1000 - minutes * 60, Date.now() / 1000 - minutes * 60)
        },
      }
    },
  }
}

const file = () => readFileSync(path.join(updates, NAME))
const signedByOthers = () => sign(unsigned(file()), generateKeyPairSync('rsa', { modulusLength: 4096 }).privateKey.export({ type: 'pkcs8', format: 'pem' }))

// Two people have the same program open, and nobody asks for anything.
test('it is found by itself, every open browser says so, and one press changes over', byItself, async t => {
  const { copy, start } = await stay(t, file(), { pace: 20 })
  const browsers = await Promise.all([start(), start({ isOther: true })])
  const all = await Promise.all(browsers.map(one => one.until(READY)))
  // One of them has fetched it, and the other one only hears that it is there.
  const at = all.findIndex(said => said.length > 1)
  assert.deepEqual(all[at]?.map(({ words }) => words), [COMING, PREPARING, READY], JSON.stringify(all))
  assert.deepEqual(all[1 - at], [{ words: READY, shares: [] }])
  const [{ shares }] = all[at]
  assert.ok(shares.length > 1 && shares.every((share, n) => !n || share >= shares[n - 1]) && shares.at(-1) <= 100, shares.join())

  // The other one changes over. For that the first has to be closed, and here nobody else can do it (people.test.mjs).
  const other = browsers[1 - at]
  const [says, port] = await other.chrome(`gBrowser.addTrustedTab('about:license'); await new Promise(resolve => setTimeout(resolve, 1500)); document.querySelector('#update .primary').click()
    await new Promise(resolve => setTimeout(resolve, 300)); return [document.querySelector('#update strong').textContent, Services.prefs.getIntPref('marionette.port')]`)
  assert.equal(says, 'Updating')
  await browsers[at].leave()
  // Whoever has started it still waits, because the new one belongs to the old one. Its line is cut when the old one ends.
  while (await other.chrome('return true').catch(() => false)) await wait(200)
  const last = await connect({ port, timeout: 90_000 * patience })
  t.after(() => last.quit())
  const { state, pages } = await last.chrome(`
    const manager = Cc['@mozilla.org/updates/update-manager;1'].getService(Ci.nsIUpdateManager)
    for (let n = 0; n < 100 && !((await manager.getHistory()).length && gBrowser.tabs.length > 1); n++) await new Promise(resolve => setTimeout(resolve, 250))
    return { state: (await manager.getHistory())[0]?.state, pages: gBrowser.tabs.map(tab => tab.linkedBrowser.currentURI.spec) }`)
  await last.quit()
  assert.equal(state, 'succeeded')
  assert.ok(pages.includes('about:license'), pages.join())
  assert.deepEqual(mark(copy), mark(whole))
})

test('when whoever has fetched it closes theirs, the other browser goes on with it and fetches nothing twice', byItself, async t => {
  const { copy, fetched, renew, start } = await stay(t, file(), { build: LONG_AGO })
  const browsers = await Promise.all([start(), start({ isOther: true })])
  // An engine that begins later than the other one has it ready would know of it from the start.
  for (const one of browsers) await one.chrome(`await Cc['@mozilla.org/updates/update-service;1'].getService(Ci.nsIApplicationUpdateService).init()`)
  renew(file())
  const all = await Promise.all(browsers.map(one => one.until(READY)))
  const at = all.findIndex(said => said.length > 1)
  const [first, other] = [browsers[at], browsers[1 - at]]
  assert.equal(await other.engine(), false)
  const before = fetched()
  await first.leave()
  for (let n = 0; n < 60 && !(await other.engine()); n++) await wait(200)
  assert.equal(await other.engine(), true)
  // Our own look takes a moment longer. Right in the middle of it the next one would fetch it once more.
  await wait(3000)
  // The engine's own look of the day.
  await other.chrome(`await Cc['@mozilla.org/updates/update-service;1'].getService(Ci.nsIApplicationUpdateService).checkForBackgroundUpdates(); await new Promise(resolve => setTimeout(resolve, 3000))`)
  assert.equal(fetched(), before)
  await other.leave()
  const next = await start()
  await next.leave()
  assert.deepEqual(mark(copy), mark(whole))
})

test('whoever installs the program anew while a version waits still gets it', onWindows, async t => {
  const { copy, isOld, start } = await stay(t, file())
  const first = await start()
  await first.until(READY)
  await first.leave()
  // What the setup leaves behind: the program as it was, without what lay prepared in its folder (setup/work.cpp).
  rmSync(path.join(copy, 'updated'), { recursive: true, maxRetries: 10, retryDelay: 200 })
  const second = await start()
  assert.ok(isOld())
  assert.deepEqual((await second.until(READY)).map(({ words }) => words), [COMING, PREPARING, READY])
  await second.leave()
  const third = await start()
  await third.leave()
  assert.deepEqual(mark(copy), mark(whole))
})

test('one that never comes in goes away again, and people hear where to get it', onWindows, async t => {
  const { copy, fetched, isOld, start } = await stay(t, file())
  const first = await start()
  await first.until(READY)
  await first.leave()
  // A virus scanner, for example, takes away what should put it in.
  rmSync(path.join(copy, 'updater.exe'), { maxRetries: 10, retryDelay: 200 })
  // Whoever opens it again at once is only too quick for the old one. That says nothing about the version.
  for (const minutes of [0, 0, 5, 5]) {
    const one = await start()
    await one.until(READY)
    await wait(3000)
    assert.equal(await one.engine(), true)
    await one.leave(minutes)
  }
  const last = await start()
  await last.until(READY)
  for (let n = 0; n < 60 && (await last.engine()); n++) await wait(200)
  assert.deepEqual([await last.engine(), await last.hint(), isOld()], [false, 'It cannot come in by itself here. Get it from our page.', true])
  // It is not fetched again for a while.
  const before = fetched()
  await wait(6000)
  assert.equal(fetched(), before)
})

const onLinux = { ...byItself, skip: byItself.skip || (process.platform !== 'linux' && 'only a package for Linux is installed like that') }
test('where only the system may change the program people hear of a new version all the same, and where to get it', onLinux, async t => {
  const { fetched, isOld, start } = await stay(t, file(), { isFixed: true })
  const browser = await start()
  assert.deepEqual((await browser.until(READY)).map(({ words }) => words), [READY])
  assert.equal(await browser.hint(), 'It cannot come in by itself here. Get it from our page.')
  await wait(5000)
  assert.deepEqual([fetched(), isOld()], [0, true])
  await browser.leave()
})

test('one that is refused is not fetched again and again, and the next one comes at once', byItself, async t => {
  // On Linux it would be here before anybody saw it coming.
  const { copy, fetched, renew, start } = await stay(t, signedByOthers(), { pace: 40 })
  const browser = await start()
  const said = await browser.until(FAILED)
  assert.deepEqual(said.map(({ words }) => words), [COMING, PREPARING, FAILED])
  const before = fetched()
  await wait(8000)
  assert.equal(fetched(), before)
  assert.equal(await browser.engine(), false)
  // Somebody has mended it.
  renew(file(), String(Number(SOON) + 1))
  assert.deepEqual((await browser.until(READY)).map(({ words }) => words), [COMING, PREPARING, FAILED, COMING, PREPARING, READY])
  await browser.leave()
  const next = await start()
  await next.leave()
  assert.deepEqual(mark(copy), mark(whole))
})

test('one that somebody else has signed is refused', { timeout: 170_000, skip }, async t => {
  const { history, copy, said } = await update(t, signedByOthers())
  assert.equal(mark(copy).toString(), 'old', `it went in: ${said}`)
  assert.notEqual(history[0]?.state, 'succeeded')
})

// Everybody gets the same note, so also somebody who has this version, or tries a newer one. And when the number of the build in it is wrong, as in that of 0.13.1,
// nobody gets the version that they have once more.
test('the same version again is no update, and an older one neither', { timeout: 200_000, skip }, async t => {
  const build = buildOf(before)
  const notes = [{ build }, { build: String(Number(build) - 1) }, ...(process.env.OLD ? [] : [{ version: brand.version }, { version: '0.1.0' }])]
  for (const one of notes) {
    const { seen, history, copy, asked } = await update(t, Buffer.from('nobody fetches this'), one)
    assert.deepEqual([seen.at(-1), history.length, mark(copy).toString()], ['NO_UPDATES_FOUND', 0, 'old'], JSON.stringify(one))
    assert.ok(!asked.some(address => address.includes('new.mar')), asked.join('\n'))
  }
})

// Whoever gets into the place where the updates lie can write any note, and older files of ours are signed too. Only the computer with the key can try it.
const key = skip ? '' : path.join(path.dirname(execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: root, encoding: 'utf8' }).trim()), 'secrets', 'update-primary.key')
test('an older one of ours is refused, whatever the note says', { timeout: 170_000, skip: skip || (!existsSync(key) && 'the key is not here') }, async t => {
  const bytes = file()
  const version = Buffer.from(`.${brand.version}\0`)
  const at = bytes.indexOf(version)
  assert.ok(at > 0 && bytes.indexOf(version, at + 1) === -1, 'its version does not stand there once')
  Buffer.from(`.${brand.version.replace(/\d/g, '0')}\0`).copy(bytes, at)
  const { history, copy, said } = await update(t, sign(unsigned(bytes), readFileSync(key)))
  assert.equal(mark(copy).toString(), 'old', `it went in: ${said}`)
  assert.notEqual(history[0]?.state, 'succeeded')
})
