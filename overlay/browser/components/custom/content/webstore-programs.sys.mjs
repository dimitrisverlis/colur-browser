/* Programs of this computer that work together with an extension, such as password managers. Those that are made for Chrome
 * say only there where they are and which extensions they know. So for an extension of the Chrome Web Store the engine asks
 * here when its own place has nothing (NativeManifests), and starts what it gets as Chrome does (NativeMessaging). */

import { AppConstants } from 'resource://gre/modules/AppConstants.sys.mjs'
import { ExtensionUtils } from 'resource://gre/modules/ExtensionUtils.sys.mjs'
import { WebstorePackage } from './webstore-package.sys.mjs'

const lazy = {}
// Only Windows has this file.
ChromeUtils.defineESModuleGetters(lazy, { WindowsRegistry: 'resource://gre/modules/WindowsRegistry.sys.mjs' })

const { ExtensionError } = ExtensionUtils

/** In Chrome's own words, because extensions look for them. */
const MISSING = 'Specified native messaging host not found.'
const FORBIDDEN = 'Access to the specified native messaging host is forbidden.'

/** Where Chrome keeps its files about programs: for this person first, then for the whole computer. */
const FOLDERS = {
  linux: ['~/.config/google-chrome/NativeMessagingHosts', '/etc/opt/chrome/native-messaging-hosts'],
  macosx: ['~/Library/Application Support/Google/Chrome/NativeMessagingHosts', '/Library/Google/Chrome/NativeMessagingHosts'],
}

const isWindows = AppConstants.platform === 'win'

/** On Windows the registry says where the file is. */
function fromRegistry(name) {
  const { ROOT_KEY_CURRENT_USER: person, ROOT_KEY_LOCAL_MACHINE: computer, WOW64_32, WOW64_64 } = Ci.nsIWindowsRegKey
  const read = (root, view) => lazy.WindowsRegistry.readRegKey(root, `SOFTWARE\\Google\\Chrome\\NativeMessagingHosts\\${name}`, '', view)
  return read(person, WOW64_32) || read(person, WOW64_64) || read(computer, WOW64_32) || read(computer, WOW64_64)
}

async function fromFolders(name) {
  const home = Services.dirsvc.get('Home', Ci.nsIFile).path
  for (const folder of FOLDERS[AppConstants.platform]) {
    const file = `${folder.replace('~', home)}/${name}.json`
    if (await IOUtils.exists(file)) return file
  }
  return null
}

const read = async path => JSON.parse((await IOUtils.readUTF8(path)).replace(/^\uFEFF/, ''))

/** Whoever tries out extensions here must not start the programs of this computer with them. So a build for tests knows only
 * the one that the test has brought. */
const mayStart = name => AppConstants.MOZ_REQUIRE_SIGNING || WebstorePackage.forTests('program') === name

export const WebstorePrograms = {
  /** The program with this name, if it knows exactly this extension: its file, what stands in it, and what it is told when it
   * starts. Null for whatever is not about programs or not from the store. */
  async find(type, name, { extension }) {
    if (type !== 'stdio' || !WebstorePackage.isStoreId(extension.id)) return null
    const path = mayStart(name) && (isWindows ? fromRegistry(name) : await fromFolders(name))
    const manifest = path ? await read(path).catch(() => null) : null
    if (manifest?.name !== name || manifest.type !== 'stdio' || !manifest.path) throw new ExtensionError(MISSING)
    const origin = `chrome-extension://${WebstorePackage.nameOf(extension.id)}/`
    if (!manifest.allowed_origins?.includes(origin)) throw new ExtensionError(FORBIDDEN)
    // The number of the window that wants it. An extension in the background has none.
    return { path, manifest, arguments: isWindows ? [origin, '--parent-window=0'] : [origin] }
  },
}
