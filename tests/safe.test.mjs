// What belongs to whoever works on this computer is out of reach for every test (lib/safe.mjs). Everything here only looks, so that it does no
// harm either when that does not hold any more.
import assert from 'node:assert/strict'
import path from 'node:path'
import { test } from 'node:test'
import { forNow } from './lib/browser.mjs'
import { crowd } from './lib/people.mjs'
import { THEIRS } from './lib/safe.mjs'
import { trial } from './lib/window.mjs'

const NAMES = Object.keys(THEIRS)
/** The real one of whoever works here. */
const HOME = process.platform === 'win32' ? 'APPDATA' : 'HOME'
/** The folders of the system as the browser sees them, and what happens when a test asks for a file in the real ones. */
const LOOK = `
  const places = Object.fromEntries(args[0].map(name => [name, Services.dirsvc.get(name, Ci.nsIFile).path]))
  const downloads = await ChromeUtils.importESModule('resource://gre/modules/Downloads.sys.mjs').Downloads.getPreferredDownloadsDirectory()
  const real = Services.env.get(args[1])
  const refused = {}
  for (const [name, path] of Object.entries({ theirs: PathUtils.join(real, 'Mozilla'), upwards: [PathUtils.tempDir, '..', '..', 'Roaming', 'Mozilla'].join(args[2]), own: PathUtils.join(PathUtils.profileDir, 'prefs.js') })) {
    try { refused[name] = 'exists: ' + await IOUtils.exists(path) } catch (error) { refused[name] = error.message.replace(/ touch .*/, '') }
  }
  try { await IOUtils.copy(PathUtils.join(PathUtils.profileDir, 'not there'), PathUtils.join(real, 'not there either')); refused.copy = 'done' } catch (error) { refused.copy = error.message.replace(/ touch .*/, '') }
  return { places, downloads, refused }`
const REFUSED = { theirs: 'A test may not', upwards: 'A test may not', own: 'exists: true', copy: 'A test may not' }
const isMadeUp = where => where.toLowerCase().startsWith(forNow.toLowerCase() + path.sep)

test('a browser that a test opens has made-up folders, and its files only', { timeout: 60_000 }, async t => {
  const browser = await trial(t)
  const { places, downloads, refused } = await browser.chrome(LOOK, NAMES, HOME, path.sep)
  assert.deepEqual(Object.entries({ ...places, downloads }).filter(([, where]) => !isMadeUp(where)), [])
  assert.deepEqual(refused, REFUSED)
})

test('so has every one of several people', { timeout: 60_000 }, async t => {
  const people = crowd(t)
  const first = await people.start({ settings: { 'custom.guide.done': true } })
  const { places, downloads, refused } = await first.run(LOOK, NAMES, HOME, path.sep)
  assert.deepEqual(Object.entries({ ...places, downloads }).filter(([, where]) => !isMadeUp(where)), [])
  assert.deepEqual(refused, REFUSED)
})
