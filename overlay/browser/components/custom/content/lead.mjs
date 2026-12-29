/* Firefox's own shortcuts, commands, calls and pages lead to our windows. */

import { openAccount } from './account.mjs'
import { openBox } from './box.mjs'
import { openClear } from './clear.mjs'
import { has } from './features.mjs'
import { toggleBar } from './favourites-bar.mjs'
import { becomeHome, goHome, isHome } from './home.mjs'
import { chromeKeys } from './keys.mjs'
import { openMoving } from './moving.mjs'
import { keep, keepPage, keepPages } from './page-bar.mjs'
import { takePicture } from './picture.mjs'
import { arrangeByHand, canArrange } from './setting-arrange.mjs'
import { openSettings } from './settings.mjs'
import { text } from './texts.mjs'
import { say } from './toast.mjs'
import { hasVault, openVault } from './vault.mjs'
import { openWindow, toggleWindow } from './windows.mjs'

/** Parts of Firefox that have no place in this browser. */
const UNUSED = ['viewGenaiChatSidebarKb', 'viewOpenTabsSidebarKb', 'Tools:AIWindow', 'Tools:ClassicWindow', 'Tools:ChatsHistory']
/** Those that do something only while the browser has what they are for (features.mjs). */
const OF_FEATURES = { 'View:ReaderView': 'reading' }

/** The parts of Firefox's settings page, as they are named in its addresses, and where they are here. */
const SETTINGS_PARTS = { privacy: 'safety', search: 'start', home: 'start', languages: 'language', 'general-translations': 'language' }

/** Whoever asks for one of Firefox's own pages, by typing its address or from inside Firefox, gets our
 * window over the page they are on. Behind the address lies only an empty page (AboutRedirector.cpp). */
function leadPages(windows) {
  const windowOf = address => {
    const [, page, part] = /^about:(\w+)[^#]*#?(.*)$/.exec(address?.spec ?? address) ?? []
    return Object.hasOwn(windows, page) ? () => windows[page](part) : null
  }

  for (const name of ['openTrustedLinkIn', 'openLinkIn', 'switchToTabHavingURI']) {
    const go = window[name]
    window[name] = (address, ...rest) => {
      const open = windowOf(address)
      if (!open) return go(address, ...rest)
      open()
      return true
    }
  }

  const leave = browser => {
    const tab = gBrowser.getTabForBrowser(browser)
    if (!tab || isHome(browser)) return
    if (browser.canGoBack) browser.goBack()
    else if (gBrowser.tabs.length > 1) gBrowser.removeTab(tab)
    else becomeHome(browser)
  }
  gBrowser.addTabsProgressListener({
    onLocationChange(browser, progress, request, location) {
      const open = progress.isTopLevel && windowOf(location)
      if (!open) return
      open()
      setTimeout(leave, 0, browser)
    },
  })
}

export function leadToOurs({ downloads, history, bookmarks, here }) {
  const showHistory = () => toggleWindow(history)
  const showBookmarks = () => toggleWindow(bookmarks)
  /** Whoever has the locked file finds all of them there (vault.mjs). */
  const openPasswords = () => (!has('passwords') ? openSettings('hasPasswords') : hasVault() ? openVault() : openSettings('passwords'))
  const openPart = part => (part === 'general-migrate' ? openMoving() : part === 'sync' ? openAccount() : openSettings(SETTINGS_PARTS[part]))
  leadPages({
    preferences: openPart,
    settings: openPart,
    addons: () => openSettings('addons'),
    logins: openPasswords,
    loginsimportreport: openPasswords,
    protections: () => openSettings('safety'),
    downloads: () => openWindow(downloads),
    firefoxview: () => openWindow(history),
    opentabs: () => {},
  })
  const commands = {
    ...Object.fromEntries(UNUSED.map(id => [id, () => {}])),
    ...chromeKeys,
    'Tools:Search': () => openBox(),
    goHome,
    'Tools:Downloads': () => toggleWindow(downloads),
    'Tools:Addons': () => openSettings('addons'),
    'Tools:Sanitize': openClear,
    cmd_CustomizeToolbars: () => (canArrange() ? arrangeByHand() : openSettings('look')),
    'View:PageInfo': () => toggleWindow(here),
    'Browser:AddBookmarkAs': () => keepPage(),
    'Browser:Screenshot': takePicture,
    key_gotoHistory: showHistory,
    'Browser:ShowAllHistory': showHistory,
    'History:SearchHistory': showHistory,
    viewBookmarksSidebarKb: showBookmarks,
    viewBookmarksToolbarKb: toggleBar,
    cmd_file_importFromAnotherBrowser: openMoving,
    cmd_help_importFromAnotherBrowser: openMoving,
    'Browser:ShowAllBookmarks': showBookmarks,
    'Browser:SearchBookmarks': showBookmarks,
  }
  window.addEventListener(
    'command',
    event => {
      const { id } = event.target
      const run = commands[id] ?? (has(OF_FEATURES[id]) ? null : () => {})
      if (!run) return
      event.stopImmediatePropagation()
      run()
    },
    true,
  )

  const tell = type => say(type === 'start' ? text.downloadStarted : text.downloadEnded, { picture: 'download', button: [downloads.title, () => openWindow(downloads)] })

  // Firefox opens its own panel when a download starts. Ours opens instead, without taking the keyboard. While something
  // is being asked over the page it would only lie in the way, and also over a window that waits for this very file
  // (moving-file.mjs).
  const isAsked = () => [...document.querySelectorAll('.dialogOverlay[topmost], .glass-window .moving-waits')].some(one => one.checkVisibility({ visibilityProperty: true }))
  DownloadsPanel.showPanel = byPerson => {
    if (byPerson !== true && isAsked()) return tell('start')
    const win = openWindow(downloads, { focus: byPerson === true })
    if (byPerson !== true && !win.isInFront) win.pause()
  }
  // Where it does not open its panel it draws something on a button that is not here: when somebody chose the place
  // of the file, when another one is on its way already, and each time one has ended, well or not.
  DownloadsIndicatorView.showEventNotification = type => {
    if (!document.getElementById(downloads.id)?.checkVisibility()) tell(type)
  }

  window.openPreferences = part => (/sync/i.test(part) ? openAccount() : openSettings())

  // Two of its keys and lines still led to its own window for a new favourite: all open pages (Ctrl Shift D), and a part of a
  // page. Pinned pages are open all the time, so they are only meant when there are no others.
  const openPages = () => {
    const others = gBrowser.visibleTabs.filter(({ pinned }) => !pinned)
    return others.length ? others : gBrowser.visibleTabs
  }
  PlacesCommandHook.bookmarkTabs = (tabs = openPages()) => keepPages(tabs)
  PlacesCommandHook.bookmarkLink = (url, title) => keep({ url: String(url), title }, { only: true })

  // The large window of Firefox for favourites, history and downloads.
  PlacesCommandHook.showPlacesOrganizer = where => openWindow(/History/i.test(where) ? history : /Downloads/i.test(where) ? downloads : bookmarks)
}
