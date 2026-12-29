// A new version: it is found, fetched, checked and put in, and one that somebody else has signed is refused.
// It needs a packed program and its update:
//   node scripts/package.mjs && node scripts/make-update.mjs && PROGRAM=… BUILD=release node --test tests/update.test.mjs
import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { root } from '../scripts/moz.mjs'
import { sign } from '../scripts/lib/mar.mjs'
import { noteOf, systemHere } from '../server/lib/systems.mjs'
import { createServer } from '../server/server.mjs'
import { launch } from './lib/browser.mjs'
import { ownFolder } from './lib/own-folder.mjs'

const program = process.env.PROGRAM
/** What belongs together: a folder with the program in it. On a Mac that is the program itself, and all that is no program lies in one part of it. */
const isMac = process.platform === 'darwin'
const whole = program && (isMac ? path.resolve(program, '../../..') : path.dirname(program))
const inside = (folder, ...parts) => path.join(folder, isMac ? 'Contents/Resources' : '', ...parts)
const updates = whole && path.join(whole, isMac ? '../..' : '..', 'update')
const skip = !(updates && existsSync(updates)) && 'there is no packed program with an update'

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

/** Our own server on this computer, with the new version in it. */
async function shop(file) {
  const data = mkdtempSync(path.join(os.tmpdir(), 'browser-server-'))
  const server = createServer({ data, password: 'nobody asks for this here' })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  const note = readFileSync(path.join(updates, noteOf(systemHere)), 'utf8')
    .replace(/URL="[^"]*\.mar"/, `URL="${base}/files/new.mar"`)
    .replace(/hashValue="[^"]*" size="[^"]*"/, `hashValue="${createHash('sha512').update(file).digest('hex')}" size="${file.length}"`)
    .replace(/buildID="[^"]*"/, 'buildID="20990101000000"')
  mkdirSync(path.join(data, 'updates'), { recursive: true })
  writeFileSync(path.join(data, 'updates', noteOf(systemHere)), note)
  writeFileSync(path.join(data, 'updates', 'new.mar'), file)
  return {
    address: `${base}/update/6/%PRODUCT%/%VERSION%/%BUILD_ID%/%BUILD_TARGET%/%LOCALE%/%CHANNEL%/%OS_VERSION%/default/default/update.xml`,
    async close() {
      await new Promise(resolve => {
        server.close(resolve)
        server.closeAllConnections()
      })
      rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    },
  }
}

/** An older copy of the program in a folder of its own, that looks for new versions at `address`. */
function oldCopy(address) {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'browser-update-'))
  const copy = isMac ? path.join(folder, path.basename(whole)) : folder
  cpSync(whole, copy, { recursive: true, verbatimSymlinks: true })
  writeFileSync(inside(copy, MARK), 'old')
  mkdirSync(inside(copy, 'distribution'), { recursive: true })
  writeFileSync(inside(copy, 'distribution', 'policies.json'), JSON.stringify({ policies: { AppUpdateURL: address } }))
  return { folder, copy }
}

const mark = copy => readFileSync(inside(copy, MARK))

/** Starts the old copy, lets it fetch the new version, closes it and starts it once more. */
async function update(t, file) {
  const server = await shop(file)
  const { folder, copy } = oldCopy(server.address)
  const old = path.join(copy, path.relative(whole, program))
  // The new version is put together in a copy of this folder. So the file about its data has to lie there from the beginning.
  const own = ownFolder({ program: old })
  const start = () => launch({ kind: 'release', program: old, visible: 'hidden', env: own.env, settings: { 'intl.locale.requested': 'en-US', 'custom.guide.done': true, 'app.update.log': true } })
  let place
  t.after(async () => {
    await server.close()
    own.forget()
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
    // The engine keeps what it fetched in a place for all users, one folder for every copy of the program.
    if (place && (/[\\/]updates[\\/][0-9A-F]{8,16}$/i.test(place) || place.includes(path.basename(folder)))) rmSync(place, { recursive: true, force: true })
  })

  const before = await start()
  const found = await before.chrome(`
    const { AppUpdater } = ChromeUtils.importESModule('resource://gre/modules/AppUpdater.sys.mjs')
    const updater = new AppUpdater(), seen = [], names = Object.fromEntries(Object.entries(AppUpdater.STATUS).map(([name, value]) => [value, name]))
    const done = new Promise(resolve => updater.addListener(status => { if (seen.at(-1) !== names[status]) seen.push(names[status]); if (/READY_FOR_RESTART|FAILED|ERROR|MANUAL|NO_UPDATE/.test(names[status])) resolve() }))
    updater.check()
    await Promise.race([done, new Promise(resolve => setTimeout(resolve, 60000))])
    await new Promise(resolve => setTimeout(resolve, 600))
    return { seen, place: Services.dirsvc.get('UpdRootD', Ci.nsIFile).path }`)
  place = found.place
  await before.close()

  const after = await start()
  const { history } = await after.chrome(`
    const manager = Cc['@mozilla.org/updates/update-manager;1'].getService(Ci.nsIUpdateManager)
    for (let n = 0; n < 60 && !(await manager.getHistory()).length; n++) await new Promise(resolve => setTimeout(resolve, 250))
    return { history: (await manager.getHistory()).map(({ state, errorCode }) => ({ state, errorCode })) }`)
  await after.close()
  return { seen: found.seen, history, copy }
}

test('our own update goes in', { timeout: 170_000, skip }, async t => {
  const [name] = readdirSync(updates).filter(one => one.endsWith('.mar'))
  const { seen, history, copy } = await update(t, readFileSync(path.join(updates, name)))
  assert.equal(seen.at(-1), 'READY_FOR_RESTART', `${seen.join(' > ')} ${JSON.stringify(history)}`)
  assert.equal(history[0]?.state, 'succeeded', JSON.stringify(history))
  assert.deepEqual(mark(copy), mark(whole))
})

test('one that somebody else has signed is refused', { timeout: 170_000, skip }, async t => {
  const [name] = readdirSync(updates).filter(one => one.endsWith('.mar'))
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 4096 })
  const { seen, history, copy } = await update(t, sign(unsigned(readFileSync(path.join(updates, name))), privateKey.export({ type: 'pkcs8', format: 'pem' })))
  assert.equal(mark(copy).toString(), 'old', `it went in: ${seen.join(' > ')} ${JSON.stringify(history)}`)
  assert.notEqual(history[0]?.state, 'succeeded')
})
