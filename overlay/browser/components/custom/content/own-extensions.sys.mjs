/* The extensions of this person for one more browser of their own (people.mjs). Both have the same engine, so all of it can lie there before
 * that browser opens for the first time: what the engine itself knows of them, as its own copy for safekeeping takes it too
 * (AddonsBackupResource.sys.mjs), and what each of them has stored, which that copy leaves out.
 *
 * Password managers and wallets come with nothing of what they have stored: their sign-in in two places is one too many. And one that may
 * use pages in the place of the person asks about that anew (driving/gate.sys.mjs).
 *
 * A copy for safekeeping takes them the same way (copies.sys.mjs), and as a whole when it is locked. */

import { quietCopy } from './chrome-files.sys.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  AddonManager: 'resource://gre/modules/AddonManager.sys.mjs',
  ExtensionPreferencesManager: 'resource://gre/modules/ExtensionPreferencesManager.sys.mjs',
  ExtensionSettingsStore: 'resource://gre/modules/ExtensionSettingsStore.sys.mjs',
  Preferences: 'resource://gre/modules/Preferences.sys.mjs',
  Sqlite: 'resource://gre/modules/Sqlite.sys.mjs',
})

const { filename, join, profileDir } = PathUtils

/** Those that Mozilla offers, as of 26 December 2026. */
const KEEPERS = new Set([
  '{446900e4-71c2-419f-a6a7-df9c091e268b}', // Bitwarden
  '{d634138d-c276-4fc8-924b-40a0ea21d284}', // 1Password
  'support@lastpass.com',
  'jetpack-extension@dashlane.com',
  '78272b6fa58f4a1abaac99321d503a20@proton.me',
  'KeeperFFStoreExtension@KeeperSecurityInc',
  'nordpassStandalone@nordsecurity.com',
  'idsafe@norton.com',
  'jid1-jAUWJuglb1SqUQ@jetpack', // Zoho Vault
  'passbolt@passbolt.com',
  '{3dce78ca-2a07-4017-9111-998d4f826625}', // Psono
  'keepassxc-browser@keepassxc.org',
  'password-manager-firefox-extension@apple.com',
  'plugin@okta.com',
  'webextension@metamask.io',
  '{7c42eea1-b3e4-4be4-a56f-82a5852b12dc}', // Phantom
  'ronin-wallet@axieinfinity.com',
])
/** There are many more, and most of them say in their name what they are. */
const SOUNDS_SO = /pass(word|wort|key|bolt)|keepass|\bpass\b|κωδικ|wallet|πορτοφ|vault|authenticator|metamask|phantom|keplr|tronlink|\bokta\b/i

const isKeeper = ({ id, name }) => KEEPERS.has(id) || SOUNDS_SO.test(name)

/** What this person has added, without what was removed a moment ago. */
export async function ownExtensions() {
  const { AddonManager: manager } = lazy
  const all = await manager.getAddonsByTypes(['extension'])
  return all.filter(one => one.scope === manager.SCOPE_PROFILE && !one.hidden && !one.isSystem && !one.isBuiltin && !one.temporarilyInstalled && !(one.pendingOperations & manager.PENDING_UNINSTALL))
}

const LIST = 'extensions.json'
const PROFILE = 'app-profile'
/** What each of them has changed about the browser, and how all of them were at its last start. */
const FILES = ['extension-settings.json', 'addonStartup.json.lz4']
/** What each of them may do. */
const PERMISSIONS = 'extension-preferences.json'
/** Folders with one file, in the place of which the engine puts a new one for every change. */
const STORES = ['extension-store', 'extension-store-menus', 'extension-store-permissions', 'extension-store-userscripts']
const SYNCED = 'storage-sync-v2.sqlite'

/** What is not there is left out. */
async function copy(target, ...way) {
  const from = join(profileDir, ...way)
  if (await IOUtils.exists(from)) await IOUtils.copy(from, join(target, ...way), { recursive: true })
}

/** The list itself, and the package of each. */
async function copyList(target, own) {
  const list = await IOUtils.readJSON(join(profileDir, LIST))
  const ids = new Set(own.map(({ id }) => id))
  const addons = list.addons.filter(({ id, location, type }) => location !== PROFILE || type !== 'extension' || ids.has(id))
  await IOUtils.makeDirectory(join(target, 'extensions'), { ignoreExisting: true })
  for (const { id, location } of addons) if (location === PROFILE) await copy(target, 'extensions', `${id}.xpi`)
  await IOUtils.writeJSON(join(target, LIST), { ...list, addons })
}

/** The other browser asks for itself whether one of them may use pages in the place of the person. */
async function copyPermissions(target) {
  const from = join(profileDir, PERMISSIONS)
  if (!(await IOUtils.exists(from))) return
  const all = Object.entries(await IOUtils.readJSON(from)).map(([id, one]) => [id, { ...one, permissions: (one.permissions ?? []).filter(name => name !== 'debugger') }])
  await IOUtils.writeJSON(join(target, PERMISSIONS), Object.fromEntries(all))
}

/** What an extension may send to other devices. Whatever has to do with an account at Mozilla stays: the other browser has another one, or
 * none. */
async function copySynced(target, keepers) {
  const to = join(target, SYNCED)
  if (!(await quietCopy(join(profileDir, SYNCED), to))) return
  const database = await lazy.Sqlite.openConnection({ path: to })
  try {
    for (const table of ['storage_sync_mirror', 'meta']) await database.execute(`DELETE FROM ${table}`)
    for (const { id } of keepers) await database.execute('DELETE FROM storage_sync_data WHERE ext_id = :id', { id })
    // Until then it could still be read in the file.
    await database.execute('VACUUM')
  } finally {
    await database.close()
  }
}

/** A folder with databases that are open at this moment, and with files that belong to them. */
async function copyStorage(from, to) {
  await IOUtils.makeDirectory(to, { ignoreExisting: true })
  for (const path of await IOUtils.getChildren(from)) {
    const name = filename(path)
    const target = join(to, name)
    if (name.endsWith('.sqlite')) await quietCopy(path, target)
    else if ((await IOUtils.stat(path)).type === 'directory') await copyStorage(path, target)
    // The parts of a database come together with it.
    else if (!/\.sqlite-(wal|shm|journal)$/.test(name)) await IOUtils.copy(path, target)
  }
}

const UUIDS = 'extensions.webextensions.uuids'
/** The engine gives each of them a number of its own, under which it stores everything. */
const uuids = () => JSON.parse(Services.prefs.getStringPref(UUIDS, '{}'))
const DEFAULTS = ['storage', 'default']

/** What one of them has stored for itself. Several folders can belong to it. */
async function copyThings(target, { id }, placeOf) {
  const uuid = uuids()[id]
  await copy(target, 'browser-extension-data', id)
  if (!uuid) return
  await copy(target, 'extension-dnr', `${uuid}.json.lz4`)
  const place = join(profileDir, ...DEFAULTS)
  const folders = (await IOUtils.getChildren(place, { ignoreAbsent: true })).filter(path => filename(path).startsWith(`moz-extension+++${uuid}`))
  for (const from of folders) {
    const to = join(target, ...placeOf(filename(from)))
    try {
      await copyStorage(from, to)
    } catch (error) {
      // Half of it would be worse than nothing.
      await IOUtils.remove(to, { recursive: true, ignoreAbsent: true })
      throw error
    }
  }
}

/** Where their buttons are, and what the Chrome Web Store has said about them (webstore-package.sys.mjs, webstore-panels.sys.mjs). */
const KEPT = ['browser.uiCustomization.state', 'custom.webstore.marks', 'custom.webstore.panels']
const MIGRATED = 'extensions.webextensions.ExtensionStorageIDB.migrated.'

/** The settings of the engine that have to do with them, as { name: value }. */
async function settingsFor(own) {
  const { ExtensionPreferencesManager: manager, ExtensionSettingsStore: store, Preferences: preferences } = lazy
  await store.initialize()
  const ids = new Set(own.map(({ id }) => id))
  // The engine sets these only once, when one of them asks for it.
  const changed = [...(await manager.getManagedPrefDetails())].filter(([, setting]) => ids.has(store.getSetting('prefs', setting)?.id)).map(([name]) => name)
  const names = [...changed, ...KEPT, ...own.map(({ id }) => MIGRATED + id)].filter(name => preferences.isSet(name))
  return { ...Object.fromEntries(names.map(name => [name, preferences.get(name)])), [UUIDS]: JSON.stringify(Object.fromEntries(Object.entries(uuids()).filter(([id]) => ids.has(id)))) }
}

/** Puts them into the folder of a browser that has never been open: { settings, without }. The settings have to stand there too, and
 * `without` has the names of those that come without what they have stored, although they should not. When it `isWhole` nothing is left out
 * on purpose, and `placeOf` can give the folders of what they have stored another place there. */
export async function copyExtensions(target, { isWhole = false, placeOf = name => [...DEFAULTS, name] } = {}) {
  const own = await ownExtensions()
  const [keepers, others] = isWhole ? [[], own] : [own.filter(isKeeper), own.filter(one => !isKeeper(one))]
  await copyList(target, own)
  for (const name of [...FILES, ...STORES]) await copy(target, name)
  await copyPermissions(target)
  await copySynced(target, keepers)
  const without = []
  for (const one of others) {
    try {
      await copyThings(target, one, placeOf)
    } catch (error) {
      console.error(error)
      without.push(one.name)
    }
  }
  return { settings: await settingsFor(others), without }
}
