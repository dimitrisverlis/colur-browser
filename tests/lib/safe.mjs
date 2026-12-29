// No test may reach what belongs to whoever works on this computer. One that asks Windows for the folder in which programs keep their data
// gets the real one, and could put its empty files in the place of somebody's favourites and passwords. So every browser that a test drives
// gets made-up folders before any code of the test runs in it, and that code can only touch files that belong to the test (marionette.mjs).
import { realpathSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { root } from '../../scripts/moz.mjs'

/** Where people and their programs keep things, by the engine's word, and what it is called in the made-up folder. The folder with the data of
 * other browsers is the made-up one itself: that is where the tests about them put these (old-browser.mjs). */
const EVERYWHERE = { Home: 'home', Desk: 'desktop', Docs: 'documents', DfltDwnld: 'downloads' }
export const THEIRS = {
  win32: { ...EVERYWHERE, AppData: '', LocalAppData: '', LocalAppDataLow: '', Pict: 'pictures' },
  darwin: { ...EVERYWHERE, ULibDir: '', UsrPrfs: 'preferences', Pct: 'pictures' },
  linux: { ...EVERYWHERE, Home: '' },
}[process.platform]

/** Whether something lies in a folder, for the code that runs in the browser. Windows does not tell large letters from small ones. */
const IS_IN = `((file, folder) => { const plain = name => (name + ${JSON.stringify(path.sep)})${process.platform === 'win32' ? '.toLowerCase()' : ''}; return plain(file).startsWith(plain(folder)) })`

/** Runs in the browser. Folders that are made up already stay. */
export const MAKE_UP = `
  const places = Services.dirsvc.QueryInterface(Ci.nsIProperties)
  const made = Services.prefs.getStringPref('custom.elsewhere.test', '') || PathUtils.join(PathUtils.profileDir, 'nobody')
  const isIn = ${IS_IN}
  for (const [name, called] of Object.entries(${JSON.stringify(THEIRS)})) {
    let now = null
    try { now = places.get(name, Ci.nsIFile).path } catch {}
    if (now !== null && isIn(now, made)) continue
    const where = called ? PathUtils.join(made, called) : made
    await IOUtils.makeDirectory(where, { createAncestors: true, ignoreExisting: true })
    try { places.undefine(name) } catch {}
    const folder = Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile)
    folder.initWithPath(where)
    places.set(name, folder)
  }`

/** The same one as PathUtils.tempDir. On a Mac that is only a link to it. */
const TEMPORARY = realpathSync(os.tmpdir())

/** Takes the place of IOUtils in the code of a test. It says no to every file outside of the folders of tests, of this browser, and of this
 * repository, also when somebody only wants to look. */
export const OWN_FILES = `new Proxy(IOUtils, {
  get(all, name) {
    const work = all[name]
    if (typeof work !== 'function') return work
    return (...how) => {
      const own = [PathUtils.tempDir, PathUtils.profileDir, PathUtils.localProfileDir, Services.dirsvc.get('UAppData', Ci.nsIFile).path, Services.dirsvc.get('GreD', Ci.nsIFile).path, ${JSON.stringify(root)}, ${JSON.stringify(TEMPORARY)}]
      for (const path of how.slice(0, ['copy', 'move'].includes(name) ? 2 : 1)) {
        // One that leads up again could lead out of them.
        const isOwn = !/(^|[\\\\/])\\.\\.([\\\\/]|$)/.test(path) && own.some(folder => ${IS_IN}(path, folder))
        if (typeof path === 'string' && !isOwn) throw new Error('A test may not touch ' + path)
      }
      return work.apply(all, how)
    }
  },
})`
