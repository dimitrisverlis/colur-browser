/* Pages that nobody has looked at for a while go to sleep, for whoever wants that (setting-pages.mjs). They take no memory any more, stay in the
 * list, and open where they were as soon as somebody presses them. The engine does this by itself only when the computer has no memory left. */

import { clearInterval, setInterval } from 'resource://gre/modules/Timer.sys.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  Drivers: 'resource://custom/driving/drivers.sys.mjs',
  PrivateBrowsingUtils: 'resource://gre/modules/PrivateBrowsingUtils.sys.mjs',
  SessionStore: 'resource:///modules/sessionstore/SessionStore.sys.mjs',
  webrtcUI: 'resource:///modules/webrtcUI.sys.mjs',
})

const { prefs } = Services
/** After how many minutes. With 0 no page sleeps. */
const AFTER = 'custom.pages.sleep'
const MINUTE = 60_000

/** When each page was seen last. The engine only knows when somebody chose it, but some lie as a window beside the one in use. */
const seen = new WeakMap()
const isSeen = ({ selected, linkedBrowser }) => selected || linkedBrowser.docShellIsActive

/** What somebody has written into a page would come back into its fields, but only there. What a page builds out of it would be gone. The
 * engine also notes some fields in which nothing stands. */
const isWritten = ({ id = {}, xpath = {}, innerHTML = '', children = [] }) => Boolean(innerHTML) || [...Object.values(id), ...Object.values(xpath)].some(value => value !== '') || children.some(one => one && isWritten(one))
const isWrittenIn = tab => isWritten(JSON.parse(lazy.SessionStore.getTabState(tab)).formdata ?? {})

/** Those that do something, or in which something could be lost. */
const isBusy = tab => {
  const { linkedBrowser: browser } = tab
  return (
    tab.pinned ||
    tab.undiscardable ||
    tab.soundPlaying ||
    tab.pictureinpicture ||
    tab.hasAttribute('busy') ||
    !browser.isRemoteBrowser ||
    lazy.PrivateBrowsingUtils.isBrowserPrivate(browser) ||
    lazy.webrtcUI.browserHasStreams(browser) ||
    browser.browsingContext?.currentWindowGlobal?.hasActivePeerConnections() ||
    lazy.Drivers.isDriven(browser.browserId)
  )
}

/** Looks at all pages, and lets those sleep that were seen before this time. */
export async function letSleep(before) {
  for (const { gBrowser } of Services.wm.getEnumerator('navigator:browser')) {
    for (const tab of [...(gBrowser?.tabs ?? [])]) {
      if (!tab.linkedPanel) continue
      if (isSeen(tab)) seen.set(tab, Date.now())
      else if (Math.max(seen.get(tab) ?? 0, tab.lastAccessed) < before && !isBusy(tab)) {
        await gBrowser.prepareDiscardBrowser(tab)
        // A page that would ask before it closes stays awake too: the engine sees that itself.
        if (!isSeen(tab) && !isWrittenIn(tab)) gBrowser.discardBrowser(tab)
      }
    }
  }
}

let timer = null

function begin() {
  clearInterval(timer)
  const minutes = prefs.getIntPref(AFTER, 0)
  if (minutes) timer = setInterval(() => letSleep(Date.now() - minutes * MINUTE).catch(console.error), MINUTE)
}

export function startSleeping() {
  prefs.addObserver(AFTER, begin)
  begin()
}
