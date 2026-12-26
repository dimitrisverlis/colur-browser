// What the tests about moving in share: our window beside other browsers, which are folders made for one test
// (old-browser.mjs), and words for what a person reads and presses there. Nobody's own data is touched.
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { trial } from './window.mjs'

export const DAY = 24 * 60 * 60 * 1000
const NOON = new Date().setHours(12, 0, 0, 0) - 3 * DAY
/** So many days before that, and a few seconds that are different for each. */
export const ago = (days, seconds = 0) => NOON - days * DAY + seconds * 1000

const HELP = `
  const { bringFrom, bringFile, takeBack, whatCame, whatGoes, wasSomebodyElse, forgetTraces, now: going } = ChromeUtils.importESModule('resource://custom/moving-in.sys.mjs')
  const { peopleElsewhere } = ChromeUtils.importESModule('resource://custom/old-browser.sys.mjs')
  const { favouritesInFile } = ChromeUtils.importESModule('resource://custom/favourites-file.sys.mjs')
  const { PlacesUtils } = ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs')
  const { bookmarks } = PlacesUtils
  const until = async (test, ms = 8000) => { const end = Date.now() + ms; for (;;) { const value = await test(); if (value || Date.now() > end) return value; await wait(40) } }

  // What the modules do, without any window.
  const person = async name => (await peopleElsewhere()).find(one => one.id === 'chrome/' + name)
  const bring = async (name = 'Default', how) => { const { pictures, ...result } = await bringFrom(await person(name), how); await pictures; return result }
  const file = async (name, words, how) => { const { pictures, ...result } = await bringFile(name, favouritesInFile(words), how); await pictures; return result }
  const names = list => (list ?? []).map(one => one.typeCode === bookmarks.TYPE_FOLDER ? [one.title, ...names(one.children)] : one.title)
  const inside = async guid => names((await PlacesUtils.promiseBookmarksTree(guid)).children)
  const kept = async () => ({ bar: await inside(bookmarks.toolbarGuid), other: await inside(bookmarks.unfiledGuid), phone: await inside(bookmarks.mobileGuid) })
  const find = async title => (await bookmarks.search({ title })).find(one => one.title === title)
  const visited = async () => (await (await PlacesUtils.promiseDBConnection()).execute('SELECT h.url AS url, h.title AS title, v.visit_date / 1000 AS time, v.visit_type AS type FROM moz_historyvisits v JOIN moz_places h ON h.id = v.place_id ORDER BY v.visit_date')).map(row => ['url', 'title', 'time', 'type'].map(name => row.getResultByName(name)))
  const sites = async () => (await visited()).map(([url]) => url).filter(url => url.endsWith('.test/')).map(url => url.replace('https://', '').replace('.test/', ''))
  /** As if nothing had ever come. */
  const anew = async () => {
    await bookmarks.eraseEverything()
    await PlacesUtils.history.clear()
    await wait(300)
    await IOUtils.remove(PathUtils.join(PathUtils.profileDir, 'moved-in.sqlite'), { ignoreAbsent: true })
    for (const name of ['custom.favourites.since', 'custom.favourites.bar', 'custom.favourites.bar.came']) Services.prefs.clearUserPref(name)
  }

  // What a person sees and presses.
  const win = () => $('#moving'), guide = () => $('#guide'), card = () => $('#google-passwords')
  /** One that can be pressed. What comes by itself has to stand there for a moment first. */
  const button = (words, from) => [...from.querySelectorAll('button')].find(one => one.checkVisibility() && !one.disabled && !one.closest('[inert]') && one.textContent === words)
  const push = async (words, from) => { const one = await until(() => button(words, from)); if (!one) throw new Error('No button: ' + words); one.scrollIntoView({ block: 'center' }); const top = document.elementFromPoint(...middle(one)); if (!one.contains(top)) throw new Error(words + ' lies under ' + (top?.closest('[id]')?.id ?? 'something')); await press(one) }
  const buttons = from => [...from.querySelectorAll('button')].filter(one => one.checkVisibility()).map(one => one.textContent).filter(Boolean)
  const lines = from => [...from.querySelectorAll('.moving .set-words')].map(one => [...one.children].map(line => line.textContent).filter(Boolean))
  const panelOf = title => [...win().querySelectorAll('.moving .set-panel')].find(one => one.querySelector('strong')?.textContent === title)
  const steps = from => [...from.querySelectorAll('.moving-steps > li')].map(one => one.textContent)
  const heading = from => from.querySelector('.moving-body > header h3, .guide-page > header h3').textContent
  const fromSettings = async (words, section = 'help') => {
    window.openPreferences()
    await until(() => $('#settings [data-section="' + section + '"]'))
    await press('#settings [data-section="' + section + '"]')
    const row = await until(() => all('#settings .set-row').find(one => one.querySelector('strong')?.textContent === words))
    row.scrollIntoView({ block: 'center' })
    await press(row.querySelector('button'))
    $('#settings .glass-close').click()
  }
  const open = async () => { await fromSettings('From another browser'); await until(() => win()?.querySelector('.moving .set-panel')) }
  const openAgain = async () => { $('#moving .glass-close')?.click(); await wait(150); await open() }
  /** Everything is here, and what else there is has been looked at. */
  const came = from => until(() => !going.work && !from.querySelector('progress') && lines(from)[0]?.[1]?.startsWith('From '))
  const said = () => $('#toast:not([hidden]) > span:not(.glass-icon)')?.textContent ?? null
`

const FOLDERS = `
  const at = where => { const one = Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile); one.initWithPath(where); return one }
  const places = Services.dirsvc.QueryInterface(Ci.nsIProperties)
  for (const [name, where] of Object.entries(args[0])) { try { places.get(name, Ci.nsIFile) } catch {} try { places.undefine(name) } catch {} places.set(name, at(where)) }`

/** One that has been closed says nothing any more. */
export const forgetKey = (browser, key) =>
  Promise.race([browser.exited, browser.chrome(`await Cc['@mozilla.org/security/oskeystore;1'].getService(Ci.nsIOSKeyStore).asyncDeleteSecret(args[0])`, key).catch(() => {})])

/** Our window, which takes folders made here for those of the person. `make` fills the one where programs keep their data,
 * and `old` is what it gives back. */
export async function beside(t, make = () => null, { settings = {}, key: given, ...options } = {}) {
  const where = mkdtempSync(path.join(os.tmpdir(), 'moving-'))
  // What is locked away has a key in Windows. Each test makes one of its own, and takes it away again (secret.sys.mjs).
  const key = given ?? `browser test ${path.basename(where)}`
  let opened
  t.after(() => opened && forgetKey(opened, key))
  const [data, documents, downloads] = ['data', 'documents', 'downloads'].map(name => path.join(where, name))
  for (const folder of [data, documents, downloads]) mkdirSync(folder)
  const old = make(data)
  const clean = () => rmSync(where, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
  const browser = await trial(t, { settings: { 'browser.download.folderList': 2, 'browser.download.dir': downloads, 'custom.secret.name': key, 'custom.elsewhere.test': data, ...settings }, ...options }).catch(error => {
    clean()
    throw error
  })
  opened = browser
  // The browser closes before that. It may just be reading something in there.
  t.after(clean)
  await browser.hands(FOLDERS, { LocalAppData: data, AppData: data, Docs: documents, DfltDwnld: downloads, Desk: downloads })
  return { data, documents, downloads, old, browser, key, run: (code, ...args) => browser.hands(HELP + code, ...args) }
}

/** What our modules for the whole program complained about. They write into another list than the window does. */
export const moduleComplaints = browser =>
  browser.chrome(`return Cc['@mozilla.org/consoleAPI-storage;1'].getService(Ci.nsIConsoleAPIStorage).getEvents()
    .filter(one => one.level === 'error' && one.filename.startsWith('resource://custom/')).map(one => one.filename + ':' + one.lineNumber + ' ' + one.arguments.map(String).join(' '))`)
