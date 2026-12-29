// A new version: it is found, fetched, checked and put in. One that somebody else has signed is refused, and so is an older one of ours.
// It needs a packed program and its update:
//   node scripts/package.mjs && node scripts/make-update.mjs && PROGRAM=… BUILD=release node --test tests/update.test.mjs
// With OLD=<colur.exe of a version that is out> it begins with that one, as for somebody who has it.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, generateKeyPairSync } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { brand } from '../scripts/lib/brand.mjs'
import { isSignedBy, sign } from '../scripts/lib/mar.mjs'
import { noteOf, systemHere } from '../scripts/lib/systems.mjs'
import { root } from '../scripts/moz.mjs'
import { launch } from './lib/browser.mjs'
import { connect } from './lib/marionette.mjs'
import { ownFolder } from './lib/own-folder.mjs'
import { openReleases } from './lib/releases.mjs'

const program = process.env.PROGRAM
/** What belongs together: a folder with the program in it. On a Mac that is the program itself, and all that is no program lies in one part of it. */
const isMac = process.platform === 'darwin'
const whole = program && (isMac ? path.resolve(program, '../../..') : path.dirname(program))
const inside = (folder, ...parts) => path.join(folder, isMac ? 'Contents/Resources' : '', ...parts)
const updates = whole && path.join(whole, isMac ? '../..' : '..', 'update')
const skip = !(updates && existsSync(updates)) && 'there is no packed program with an update'

/** The program that somebody has until now. */
const before = whole && process.env.OLD && !isMac ? path.dirname(process.env.OLD) : whole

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

/** A release with `file` in it, and with a note that says when it was built. */
async function shop(file, build = SOON) {
  const files = { 'new.mar': file }
  const there = await openReleases(files)
  files[noteOf(systemHere)] = readFileSync(path.join(updates, noteOf(systemHere)), 'utf8')
    .replace(/URL="[^"]*\.mar"/, `URL="${there.folder}new.mar"`)
    .replace(/hashValue="[^"]*" size="[^"]*"/, `hashValue="${createHash('sha512').update(file).digest('hex')}" size="${file.length}"`)
    .replace(/buildID="[^"]*"/, `buildID="${build}"`)
  return { ...there, address: `${there.page}/download/${noteOf(systemHere)}` }
}

/** An older copy of the program in a folder of its own, that looks for new versions at `address`. */
function oldCopy(address) {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'browser-update-'))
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
async function update(t, file, build) {
  const server = await shop(file, build)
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
    await Promise.race([done, new Promise(resolve => setTimeout(resolve, 60000))])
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
  return { seen: found.seen, history, copy, asked: server.asked }
}

test('everybody is told to look in the newest release, and what lies there fits', { skip }, () => {
  const said = readFileSync(inside(whole, 'application.ini'), 'utf8')
  assert.equal(/^URL=(.*)$/m.exec(said)[1].trim(), `${brand.downloadPage}/download/${noteOf(systemHere)}`)
  assert.ok(isSignedBy(readFileSync(path.join(updates, NAME)), readFileSync(path.join(root, 'overlay/toolkit/mozapps/update/updater/release_primary.der'))))
})

test('our own update goes in', { timeout: 170_000, skip }, async t => {
  const { seen, history, copy, asked } = await update(t, readFileSync(path.join(updates, NAME)))
  assert.equal(seen.at(-1), 'READY_FOR_RESTART', `${seen.join(' > ')} ${JSON.stringify(history)}`)
  assert.equal(history[0]?.state, 'succeeded', JSON.stringify(history))
  assert.deepEqual(mark(copy), mark(whole))
  // It went the way over the two other addresses, for the note and for the file.
  assert.ok(asked.some(one => one.startsWith(`GET /latest/download/${noteOf(systemHere)}`)) && asked.some(one => one.startsWith('GET /assets/2')), asked.join('\n'))
})

/** From now on: everything that the card in this window says, and how much was here then. */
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
const [COMING, PREPARING, READY] = ['A new version is on its way', 'The new version is being prepared', 'There is a new version']

// Two people have the same program open, and nobody asks for anything.
test('it is found by itself, every open browser says so, and one press changes over', { timeout: 240_000, skip: skip || (Boolean(process.env.OLD) && 'an older one says it in another way') }, async t => {
  const server = await shop(readFileSync(path.join(updates, NAME)))
  const { folder, copy } = oldCopy(server.address)
  const program = path.join(copy, path.relative(whole, process.env.PROGRAM))
  const own = ownFolder({ program })
  const settings = { 'intl.locale.requested': 'en-US', 'custom.guide.done': true, 'app.update.disabledForTesting': false, 'custom.update.every': 2, 'browser.sessionstore.interval': 500 }
  const open = [1, 2].map(() => launch({ kind: 'release', program, visible: 'hidden', env: own.env, settings }))
  let place
  let last
  t.after(async () => {
    await last?.quit()
    for (const one of await Promise.allSettled(open)) await one.value?.close()
    await server.close()
    own.forget()
    rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 300 })
    forgetPlace(place, folder)
  })
  const browsers = await Promise.all(open)
  await Promise.all(browsers.map(one => one.chrome(FOLLOW)))
  place = await browsers[0].chrome(`return Services.dirsvc.get('UpdRootD', Ci.nsIFile).path`)
  const saidIn = one => one.chrome(`for (let n = 0; n < 550 && said.at(-1)?.words !== args[0]; n++) await new Promise(resolve => setTimeout(resolve, 100)); return said`, READY)
  const until = async one => {
    for (let n = 0; n < 3; n++) if ((await saidIn(one)).at(-1)?.words === READY) break
    return saidIn(one)
  }
  const all = await Promise.all(browsers.map(until))
  // One of them has fetched it, and the other one only hears that it is there.
  const at = all.findIndex(said => said.length > 1)
  assert.deepEqual(all[at]?.map(({ words }) => words), [COMING, PREPARING, READY], JSON.stringify(all))
  assert.deepEqual(all[1 - at], [{ words: READY, shares: [] }])
  const [{ shares }] = all[at]
  assert.ok(shares.length > 1 && shares.every((share, n) => !n || share >= shares[n - 1]) && shares.at(-1) <= 100, shares.join())

  // The other one changes over. For that the first has to be closed, and here nobody else can do it (people.test.mjs).
  const other = browsers[1 - at]
  const port = await other.chrome(`gBrowser.addTrustedTab('about:license'); await new Promise(resolve => setTimeout(resolve, 1500)); document.querySelector('#update .primary').click()
    await new Promise(resolve => setTimeout(resolve, 300)); return [document.querySelector('#update strong').textContent, Services.prefs.getIntPref('marionette.port')]`)
  assert.equal(port[0], 'Updating')
  await browsers[at].close()
  await other.exited
  last = await connect({ port: port[1], timeout: 90_000 })
  const { state, pages } = await last.chrome(`
    const manager = Cc['@mozilla.org/updates/update-manager;1'].getService(Ci.nsIUpdateManager)
    for (let n = 0; n < 100 && !((await manager.getHistory()).length && gBrowser.tabs.length > 1); n++) await new Promise(resolve => setTimeout(resolve, 250))
    return { state: (await manager.getHistory())[0]?.state, pages: gBrowser.tabs.map(tab => tab.linkedBrowser.currentURI.spec) }`)
  assert.equal(state, 'succeeded')
  assert.ok(pages.includes('about:license'), pages.join())
  assert.deepEqual(mark(copy), mark(whole))
})

test('one that somebody else has signed is refused', { timeout: 170_000, skip }, async t => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 4096 })
  const { seen, history, copy } = await update(t, sign(unsigned(readFileSync(path.join(updates, NAME))), privateKey.export({ type: 'pkcs8', format: 'pem' })))
  assert.equal(mark(copy).toString(), 'old', `it went in: ${seen.join(' > ')} ${JSON.stringify(history)}`)
  assert.notEqual(history[0]?.state, 'succeeded')
})

// Everybody gets the same note, so also somebody who has this version, or tries a newer one.
test('the same version again is no update, and an older one neither', { timeout: 170_000, skip }, async t => {
  const [, build] = /^BuildID=(\d{14})/m.exec(readFileSync(inside(before, 'application.ini'), 'utf8'))
  for (const one of [build, String(Number(build) - 1)]) {
    const { seen, history, copy, asked } = await update(t, Buffer.from('nobody fetches this'), one)
    assert.deepEqual([seen.at(-1), history.length, mark(copy).toString()], ['NO_UPDATES_FOUND', 0, 'old'])
    assert.ok(!asked.some(address => address.includes('new.mar')), asked.join('\n'))
  }
})

// Whoever gets into the place where the updates lie can write any note, and older files of ours are signed too. Only the computer with the key can try it.
const key = skip ? '' : path.join(path.dirname(execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: root, encoding: 'utf8' }).trim()), 'secrets', 'update-primary.key')
test('an older one of ours is refused, whatever the note says', { timeout: 170_000, skip: skip || (!existsSync(key) && 'the key is not here') }, async t => {
  const file = readFileSync(path.join(updates, NAME))
  const version = Buffer.from(`.${brand.version}\0`)
  const at = file.indexOf(version)
  assert.ok(at > 0 && file.indexOf(version, at + 1) === -1, 'its version does not stand there once')
  Buffer.from(`.${brand.version.replace(/\d/g, '0')}\0`).copy(file, at)
  const { seen, history, copy } = await update(t, sign(unsigned(file), readFileSync(key)))
  assert.equal(mark(copy).toString(), 'old', `it went in: ${seen.join(' > ')} ${JSON.stringify(history)}`)
  assert.notEqual(history[0]?.state, 'succeeded')
})
