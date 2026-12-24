/* What this browser is to the computer: whether links open with it, its icon on the desktop, and the other
 * browser that is always there. */

import { brand } from './texts.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  PrivateBrowsingUtils: 'resource://gre/modules/PrivateBrowsingUtils.sys.mjs',
  ShellService: 'moz-src:///browser/components/shell/ShellService.sys.mjs',
})

const isWindows = Services.appinfo.OS === 'WINNT'

/** Windows offers a program for opening links only when it was installed, not when it merely lies in a folder. */
function isInstalled() {
  const key = Cc['@mozilla.org/windows-registry-key;1'].createInstance(Ci.nsIWindowsRegKey)
  return [key.ROOT_KEY_CURRENT_USER, key.ROOT_KEY_LOCAL_MACHINE].some(root => {
    try {
      key.open(root, 'Software\\RegisteredApplications', key.ACCESS_READ)
      return Array.from({ length: key.valueCount }, (_, at) => key.getValueName(at)).some(name => name.startsWith(brand))
    } catch {
      return false
    } finally {
      key.close()
    }
  })
}

/** 'yes', 'no', or null where nothing can be done about it. */
export async function opensLinks() {
  try {
    if (await lazy.ShellService.isDefaultBrowser(false, false)) return 'yes'
    return !isWindows || isInstalled() ? 'no' : null
  } catch {
    return null
  }
}

/** Windows lets only the person choose, in its own settings. Since Windows 11 they open right at this browser, and one
 * press is enough. */
export function chooseBrowser() {
  if (isWindows) Cc['@mozilla.org/browser/shell-service;1'].getService(Ci.nsIWindowsShellService).launchModernSettingsDialogDefaultApps()
  else lazy.ShellService.setDefaultBrowser(false)
}

/** Whether there is one button for it there. Before, one has to look for the browser in a list. */
export const isOnePress = isWindows && Number(Services.sysinfo.getProperty('build')) >= 22000

const ICON = `${brand}.lnk`

/** Whether an icon on the desktop is missing and can be put there. A copy that was never installed may be
 * gone tomorrow, so nothing on the desktop should point to it. */
export async function lacksIcon() {
  if (!isWindows || !isInstalled()) return false
  return !(await IOUtils.exists(PathUtils.join(Services.dirsvc.get('Desk', Ci.nsIFile).path, ICON)))
}

export function addIcon() {
  const program = Services.dirsvc.get('XREExeF', Ci.nsIFile)
  const { defaultAppUserModelId } = Cc['@mozilla.org/windows-taskbar;1'].getService(Ci.nsIWinTaskbar)
  return Cc['@mozilla.org/browser/shell-service;1']
    .getService(Ci.nsIWindowsShellService)
    .createShortcut(program, [], brand, program, 0, defaultAppUserModelId, 'Desktop', ICON)
}

/* ---- The list of Windows with the people and programs to whom something can be given. */

export const canShareWithOthers = isWindows

export const shareWithOthers = ({ address, title }) => Cc['@mozilla.org/windows-ui-utils;1'].getService(Ci.nsIWindowsUIUtils).shareUrl(address, title)

/* ---- Edge comes with every Windows. It has the key for films that other browsers do not get. */

function edge() {
  if (!isWindows) return null
  const key = Cc['@mozilla.org/windows-registry-key;1'].createInstance(Ci.nsIWindowsRegKey)
  try {
    key.open(key.ROOT_KEY_LOCAL_MACHINE, 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\msedge.exe', key.ACCESS_READ)
    const program = Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile)
    program.initWithPath(key.readStringValue(''))
    return program.exists() ? program : null
  } catch {
    return null
  } finally {
    key.close()
  }
}

export const hasEdge = () => Boolean(edge())

export function openInEdge({ currentURI: { spec } }) {
  const process = Cc['@mozilla.org/process/util;1'].createInstance(Ci.nsIProcess)
  process.init(edge())
  const words = lazy.PrivateBrowsingUtils.isWindowPrivate(window) ? ['--inprivate', spec] : [spec]
  process.runwAsync(words, words.length)
}
