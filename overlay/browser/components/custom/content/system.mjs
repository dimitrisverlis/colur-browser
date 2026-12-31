/* What this browser is to the computer: whether links open with it, its icon on the desktop, and the other
 * browser that is always there. */

import { brand } from './texts.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  PrivateBrowsingUtils: 'resource://gre/modules/PrivateBrowsingUtils.sys.mjs',
  ShellService: 'moz-src:///browser/components/shell/ShellService.sys.mjs',
  WindowsLaunchOnLogin: 'resource://gre/modules/WindowsLaunchOnLogin.sys.mjs',
})

const isWindows = Services.appinfo.OS === 'WINNT'

/** Windows offers a program for opening links only when it was installed, not when it merely lies in a folder. */
function lookForUs() {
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

/** The box asks with each letter that somebody writes, and it cannot change meanwhile: the installer closes the browser first. */
let known
const isInstalled = () => (known ??= lookForUs())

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

/* ---- Opening together with Windows */

/** A copy that was never installed may be gone tomorrow. */
export const canOpenWithWindows = () => isWindows && isInstalled()

/** Windows has a list of its own for this, and what stands there counts. */
export async function opensWithWindows() {
  const { isEnabled, isAllowedByPolicy: isAllowed } = await lazy.WindowsLaunchOnLogin.getLaunchOnLoginEnablementDetails()
  return isEnabled && isAllowed
}

export async function openWithWindows(isWanted) {
  if (!isWanted) return lazy.WindowsLaunchOnLogin.removeLaunchOnLogin()
  await lazy.WindowsLaunchOnLogin.createLaunchOnLogin()
  if (await opensWithWindows()) return undefined
  throw new Error('It is turned off in the settings of Windows')
}

/** What comes when somebody wants that, by the names of the sentences about it. Windows 11 has one button for it, and in older ones one has to look for the
 * browser in a list. A Mac asks. On Linux nothing more is needed. */
export const howLinksCome = isWindows ? (Number(Services.sysinfo.getProperty('build')) >= 22000 ? 'linksPress' : 'linksHint') : Services.appinfo.OS === 'Darwin' ? 'linksAsk' : 'linksHere'

const ICON = `${brand}.lnk`

/** Whether an icon on the desktop is missing and can be put there. A copy that was never installed may be
 * gone tomorrow, so nothing on the desktop should point to it. */
export async function lacksIcon() {
  if (!isWindows || !isInstalled()) return false
  return !(await IOUtils.exists(PathUtils.join(Services.dirsvc.get('Desk', Ci.nsIFile).path, ICON)))
}

export function addIcon() {
  const program = Services.dirsvc.get('XREExeF', Ci.nsIFile)
  const { defaultGroupId } = Cc['@mozilla.org/windows-taskbar;1'].getService(Ci.nsIWinTaskbar)
  return Cc['@mozilla.org/browser/shell-service;1']
    .getService(Ci.nsIWindowsShellService)
    .createShortcut(program, [], brand, program, 0, defaultGroupId, 'Desktop', ICON)
}

/* ---- Other browsers on this computer */

/** Where Windows knows this program to be: for this person, or for everybody. */
function programNamed(name) {
  if (!isWindows) return null
  const key = Cc['@mozilla.org/windows-registry-key;1'].createInstance(Ci.nsIWindowsRegKey)
  for (const root of [key.ROOT_KEY_CURRENT_USER, key.ROOT_KEY_LOCAL_MACHINE]) {
    try {
      key.open(root, `SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\${name}`, key.ACCESS_READ)
      const program = Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile)
      program.initWithPath(key.readStringValue('').replaceAll('"', ''))
      if (program.exists()) return program
    } catch {
      // Not there.
    } finally {
      key.close()
    }
  }
  return null
}

function start(program, words) {
  const process = Cc['@mozilla.org/process/util;1'].createInstance(Ci.nsIProcess)
  process.init(program)
  process.runwAsync(words, words.length)
}

const PROGRAMS = { chrome: 'chrome.exe', edge: 'msedge.exe', brave: 'brave.exe', firefox: 'firefox.exe', floorp: 'floorp.exe', librewolf: 'librewolf.exe', opera: 'opera.exe', vivaldi: 'vivaldi.exe', waterfox: 'waterfox.exe', zen: 'zen.exe' }

const otherProgram = ({ browser }) => (Object.hasOwn(PROGRAMS, browser.id) ? programNamed(PROGRAMS[browser.id]) : null)

export const canOpenOther = person => Boolean(otherProgram(person))

/** Opens a page of the internet in another browser, as this person. */
export const openInOther = (person, address) => start(otherProgram(person), [`--profile-directory=${PathUtils.filename(person.folder)}`, address])

/** Opens another browser with the pages of this person (old-browser.sys.mjs). Firefox and its relatives also go to a page of their own, like
 * `about:logins`. All the others refuse that from outside. */
export const openOther = (person, address) =>
  start(otherProgram(person), person.browser.isLikeFirefox ? ['-profile', person.folder, '-new-tab', address] : [`--profile-directory=${PathUtils.filename(person.folder)}`])

/* ---- The list of Windows with the people and programs to whom something can be given. */

export const canShareWithOthers = isWindows

export const shareWithOthers = ({ address, title }) => Cc['@mozilla.org/windows-ui-utils;1'].getService(Ci.nsIWindowsUIUtils).shareUrl(address, title)

/* ---- Edge comes with every Windows. It has the key for films that other browsers do not get. */

const edge = () => programNamed(PROGRAMS.edge)

export const hasEdge = () => Boolean(edge())

export function openInEdge({ currentURI: { spec } }) {
  start(edge(), lazy.PrivateBrowsingUtils.isWindowPrivate(window) ? ['--inprivate', spec] : [spec])
}
