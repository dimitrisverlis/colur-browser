// Extensions and somebody new: a second browser of the same person begins with those of the first one and with what they have stored, and one
// that began with everything of a Firefox hears that the extensions from there can come too.
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { skip, zip } from './lib/crx.mjs'
import { oldFirefox } from './lib/old-browser.mjs'
import { two } from './lib/people.mjs'

/** Stores something in every place that an extension has, and says on its button what is there. */
const NOTES = `
  const asked = one => new Promise((resolve, reject) => { one.onsuccess = () => resolve(one.result); one.onerror = () => reject(one.error) })
  const box = async how => { const one = indexedDB.open('own', 1); one.onupgradeneeded = () => one.result.createObjectStore('box'); return (await asked(one)).transaction('box', how).objectStore('box') }
  const tell = async () => browser.browserAction.setTitle({ title: JSON.stringify({
    near: (await browser.storage.local.get()).word, large: (await browser.storage.local.get()).large?.length, far: (await browser.storage.sync.get()).word, old: localStorage.word, own: await asked((await box('readonly')).get('word')),
    rules: (await browser.declarativeNetRequest.getDynamicRules()).length }) })
  // So much that the engine puts it into a file beside the database.
  const large = () => Array.from({ length: 40 }, () => String.fromCharCode(...crypto.getRandomValues(new Uint8Array(65536)))).join('')
  browser.runtime.onInstalled.addListener(async () => {
    await browser.storage.local.set({ word: 'near', large: large() }); await browser.storage.sync.set({ word: 'far' }); localStorage.word = 'old'; await asked((await box('readwrite')).put('own', 'word'))
    await browser.declarativeNetRequest.updateDynamicRules({ addRules: [{ id: 1, condition: { urlFilter: 'advert' }, action: { type: 'block' } }] })
    await browser.tabs.create({ url: 'welcome.html' }); tell()
  })
  browser.runtime.onStartup.addListener(tell); tell()`

const extension = (id, name, script) =>
  zip({
    'manifest.json': JSON.stringify({ manifest_version: 2, name, version: '1.2', permissions: ['storage', 'unlimitedStorage', 'declarativeNetRequest'], background: { scripts: ['own.js'] }, browser_action: {}, browser_specific_settings: { gecko: { id } } }),
    'own.js': script,
    'welcome.html': '<!doctype html><title>Welcome</title>',
  })

const LOOK = `
  const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs')
  const { ExtensionPermissions } = ChromeUtils.importESModule('resource://gre/modules/ExtensionPermissions.sys.mjs')
  const { ownExtensions } = ChromeUtils.importESModule('resource://custom/own-extensions.sys.mjs')
  const { isPinned } = await import('chrome://custom/content/addons.mjs')
  const { ExtensionParent } = ChromeUtils.importESModule('resource://gre/modules/ExtensionParent.sys.mjs')
  const written = id => { const policy = WebExtensionPolicy.getByID(id); return policy && ExtensionParent.apiManager.global.browserActionFor?.(policy.extension)?.action.getContextData(gBrowser.selectedTab).title }
  const stored = async id => { const title = await until(() => written(id)?.startsWith('{') && written(id)); return title ? JSON.parse(title) : title }
  /** What an extension keeps on this computer. */
  const store = async id => { const { ExtensionStorageIDB: idb } = ChromeUtils.importESModule('resource://gre/modules/ExtensionStorageIDB.sys.mjs'); return idb.open(idb.getStoragePrincipal(WebExtensionPolicy.getByID(id).extension), true) }`

/** Whatever the first one opens is part of this test too, and believes the same. Nobody answers there for Mozilla. */
const UNSIGNED = `
  const KEY = 'MOZ_MARIONETTE_PREF_STATE_ACROSS_RESTARTS'; Services.env.set(KEY, JSON.stringify({ ...JSON.parse(Services.env.get(KEY)), 'xpinstall.signatures.required': false, 'custom.webstore.test.mozilla': 'http://127.0.0.1:9', 'security.dialog_enable_delay': 100 }))`

test('a second browser of the same person has their extensions, and everything that these have stored', { skip, timeout: 100_000 }, async t => {
  const { first, second } = await two(t, {
    settings: { 'xpinstall.signatures.required': false },
    make(data) {
      const all = [['notes@test.invalid', 'Notes', NOTES], ['asleep@test.invalid', 'Asleep', NOTES], ['vault@test.invalid', 'My Password Manager', NOTES], ['gone@test.invalid', 'Gone', NOTES]]
      for (const [id, name, script] of all) writeFileSync(path.join(data, `${id}.xpi`), extension(id, name, script))
    },
    before: `${UNSIGNED}; ${LOOK}
      const folder = Services.dirsvc.get('AppData', Ci.nsIFile).path
      for (const id of ['notes', 'asleep', 'vault', 'gone']) {
        const install = await AddonManager.getInstallForFile(await IOUtils.getFile(PathUtils.join(folder, id + '@test.invalid.xpi')))
        await install.install(); await until(() => written(id + '@test.invalid')?.includes('"rules":1'))
      }
      const { extension } = WebExtensionPolicy.getByID('notes@test.invalid')
      await ExtensionPermissions.add('notes@test.invalid', { permissions: ['debugger', 'internal:privateBrowsingAllowed'], origins: [], data_collection: [] }, extension)
      await (await AddonManager.getAddonByID('asleep@test.invalid')).disable(); await (await AddonManager.getAddonByID('gone@test.invalid')).uninstall(true)
      const { setPinned } = await import('chrome://custom/content/addons.mjs'); setPinned(await AddonManager.getAddonByID('notes@test.invalid'), true)
      // The engine writes the oldest of these places down only a few seconds later.
      await until(() => IOUtils.exists(PathUtils.join(PathUtils.profileDir, 'storage', 'default', 'moz-extension+++' + extension.uuid, 'ls', 'data.sqlite'))); await wait(1800)`,
  })
  const seen = browser =>
    browser.run(`${LOOK}
      const mine = (await until(async () => { const some = await ownExtensions(); return some.length > 2 && some })) ?? (await ownExtensions())
      const notes = await AddonManager.getAddonByID('notes@test.invalid')
      return {
        names: mine.map(({ name, isActive }) => name + (isActive ? '' : ' (off)')).sort(),
        notes: await stored('notes@test.invalid'),
        vault: await stored('vault@test.invalid'),
        isPinned: isPinned(notes),
        may: (await ExtensionPermissions.get('notes@test.invalid')).permissions,
        welcomes: pages().filter(address => address.startsWith('moz-extension:')).length,
      }`)
  const everything = { near: 'near', large: 40 * 65536, far: 'far', old: 'old', own: 'own', rules: 1 }
  const names = ['Asleep (off)', 'My Password Manager', 'Notes']
  const before = await seen(first)
  assert.deepEqual(before, { names, notes: everything, vault: everything, isPinned: true, may: ['debugger', 'internal:privateBrowsingAllowed'], welcomes: 4 })
  // Whether one of them may use pages is asked anew, and a sign-in stays where it was. Nobody is welcomed once more.
  assert.deepEqual(await seen(second), { names, notes: everything, vault: { rules: 0 }, isPinned: true, may: ['internal:privateBrowsingAllowed'], welcomes: 0 })

  await t.test('one that was turned off has its things too, and what one browser changes stays there', async () => {
    const [other, mine] = [
      await second.run(`${LOOK}; await (await AddonManager.getAddonByID('asleep@test.invalid')).enable(); const own = await store('notes@test.invalid'); await own.set({ word: 'changed' }); return [await stored('asleep@test.invalid'), (await own.get('word')).word]`),
      await first.run(`${LOOK}; return (await (await store('notes@test.invalid')).get('word')).word`),
    ]
    assert.deepEqual([other, mine], [[everything, 'changed'], 'near'])
  })
})

test('whoever does not want them, and somebody else, begins without any', { skip, timeout: 100_000 }, async t => {
  const make = data => writeFileSync(path.join(data, 'notes.xpi'), extension('notes@test.invalid', 'Notes', NOTES))
  const install = `${UNSIGNED}; ${LOOK}; const install = await AddonManager.getInstallForFile(await IOUtils.getFile(PathUtils.join(Services.dirsvc.get('AppData', Ci.nsIFile).path, 'notes.xpi'))); await install.install()`
  const settings = { 'xpinstall.signatures.required': false }
  const count = browser => browser.run(`${LOOK}; await wait(500); return (await ownExtensions()).length`)
  const seen = await Promise.all([
    two(t, { settings, make, kind: 'For somebody else', name: 'Nikos', before: install }).then(({ second }) => count(second)),
    two(t, { settings, make, before: `${install}; const off = new MutationObserver(() => { const one = $('#people .moving-part [role="switch"]'); if (one?.ariaChecked === 'true') one.click() }); off.observe(document.documentElement, { childList: true, subtree: true })` }).then(({ second }) => count(second)),
  ])
  assert.deepEqual(seen, [0, 0])
})

test('somebody else here has one that they would like too, and only that comes', { skip, timeout: 100_000 }, async t => {
  const { second } = await two(t, {
    kind: 'For somebody else',
    name: 'Nikos',
    settings: { 'xpinstall.signatures.required': false },
    make: data => writeFileSync(path.join(data, 'notes.xpi'), extension('notes@test.invalid', 'Notes', NOTES)),
    before: `${UNSIGNED}; ${LOOK}; const install = await AddonManager.getInstallForFile(await IOUtils.getFile(PathUtils.join(Services.dirsvc.get('AppData', Ci.nsIFile).path, 'notes.xpi'))); await install.install(); await until(() => written('notes@test.invalid')?.includes('"rules":1')); await (await store('notes@test.invalid')).set({ word: 'hers' }); await wait(1800)`,
  })
  const seen = await second.run(`${LOOK}
    await until(() => $('#guide .guide-page')); $('#guide .glass-close').click(); await wait(300)
    window.openPreferences(); await until(() => $('#settings [data-section="addons"]')); $('#settings [data-section="addons"]').click()
    const row = await until(() => all('#settings .set-row').find(one => one.querySelector('strong')?.textContent === 'Extensions from another browser')); row.querySelector('button').click()
    const board = () => $('#extensions'), title = () => board()?.querySelector('h3').textContent
    const go = async words => { await wait(1100); const one = await until(() => [...board().querySelectorAll('.people-foot button')].find(one => one.textContent === words && !one.closest('[inert]'))); one.click() }
    const [maria] = await until(() => { const some = [...board()?.querySelectorAll('.moving .set-row') ?? []]; return some.length && some })
    const who = maria.querySelector('.set-words').textContent; maria.click()
    await go('Bring it'); await until(() => title() === 'What they will be able to do'); await go('Add it'); await until(() => title() === 'The extensions are here', 15000)
    return { who: who.startsWith('Maria'), said: board().querySelector('.moving .set-hint').textContent, own: (await ownExtensions()).map(({ name }) => name), word: (await until(async () => { const has = await (await store('notes@test.invalid')).get('word'); return has.word && has })).word }`)
  // Nobody can say what lies among the things of just any extension, so these stay with her.
  assert.deepEqual(seen, { who: true, said: 'Added', own: ['Notes'], word: 'near' })
})

test('whoever has got everything from a Firefox hears that the extensions from there can come too', { timeout: 100_000 }, async t => {
  const list = [
    { id: 'helper@test.invalid', type: 'extension', location: 'app-profile', defaultLocale: { name: 'Helper' }, active: true },
    { id: 'colours@test.invalid', type: 'theme', location: 'app-profile', defaultLocale: { name: 'Colours' }, active: true },
  ]
  const { second } = await two(t, {
    make(data) {
      const folder = oldFirefox(data)
      mkdirSync(path.join(folder, 'extensions'))
      writeFileSync(path.join(folder, 'extensions.json'), JSON.stringify({ schemaVersion: 37, addons: list }))
    },
    before: `
      const { PlacesUtils } = ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs')
      await PlacesUtils.withConnectionWrapper('test', database => database.execute('PRAGMA wal_checkpoint(TRUNCATE)')); await wait(1000)
      // The one that was made for this test (lib/safe.mjs).
      const [there] = await IOUtils.getChildren(PathUtils.join(Services.dirsvc.get('AppData', Ci.nsIFile).path, 'Mozilla', 'Firefox', 'Profiles'))
      for (const name of ['places.sqlite', 'favicons.sqlite', 'cert9.db', 'key4.db']) await IOUtils.copy(PathUtils.join(PathUtils.profileDir, name), PathUtils.join(there, name))
      window.chosen = 'Firefox'`,
  })
  const seen = await second.run(`
    const toast = () => $('#toast:not([hidden])')
    await until(() => toast()?.textContent.includes('from Firefox')); toast().querySelector('.glass-control').click()
    const words = await until(() => toast()?.querySelector('span:not(.glass-icon)').textContent); const button = await until(() => !toast().inert && toast().querySelector('.glass-button'))
    button.click(); await until(() => $('#extensions [role="switch"]')); return [words, button.textContent, all('#extensions [role="switch"] strong').map(one => one.textContent), Services.prefs.prefHasUserValue('custom.people.from.person')]`)
  assert.deepEqual(seen, ['You also have an extension in Firefox. Shall it come here?', 'Look at it', ['Helper'], false])
})
