// An extension that stores something in every place that it has, for the tests in which such things go somewhere else: to a second browser of
// the same person (own-extensions.test.mjs), and through a file and back (copies.test.mjs).
import { zip } from './crx.mjs'

/** What it says when everything is there. */
export const EVERYTHING = { near: 'near', large: 40 * 65536, far: 'far', old: 'old', own: 'own', rules: 1 }

/** Stores something in every place that an extension has, and says on its button what is there. */
export const NOTES = `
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

export const extension = (id, name, script) =>
  zip({
    'manifest.json': JSON.stringify({ manifest_version: 2, name, version: '1.2', permissions: ['storage', 'unlimitedStorage', 'declarativeNetRequest'], background: { scripts: ['own.js'] }, browser_action: {}, browser_specific_settings: { gecko: { id } } }),
    'own.js': script,
    'welcome.html': '<!doctype html><title>Welcome</title>',
  })

export const LOOK = `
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
export const UNSIGNED = `
  const KEY = 'MOZ_MARIONETTE_PREF_STATE_ACROSS_RESTARTS'; Services.env.set(KEY, JSON.stringify({ ...JSON.parse(Services.env.get(KEY)), 'xpinstall.signatures.required': false, 'custom.webstore.test.mozilla': 'http://127.0.0.1:9', 'security.dialog_enable_delay': 100 }))`
