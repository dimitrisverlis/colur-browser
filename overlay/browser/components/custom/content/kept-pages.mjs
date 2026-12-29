/* Pages that have a place of their own in the window (kept-part.mjs). Each belongs to one favourite and opens there, as a tile or as a line that stays
 * when the page closes. It is a page of the window like all others, only that the list does not show it a second time. The engine hides pages for
 * extensions and for a page of its own in the same way.
 *
 * Which favourite a page belongs to is written into the session, so it finds its place again after a restart, and when somebody closes it by mistake
 * and opens it again. */

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { SessionStore: 'resource:///modules/sessionstore/SessionStore.sys.mjs' })

/** Under this name the session keeps the favourite of a page. On the page itself stands its name in the engine. */
const VALUE = 'custom-kept'
const MARK = 'kept'

/** The favourite → its page in this window. */
const pages = new Map()
const followers = new Set()
const tell = () => followers.forEach(hear => hear())

/** Calls `hear` whenever a page gets a place, loses it or closes. */
export const followKeptPages = hear => followers.add(hear)

export const keptPageOf = guid => pages.get(guid) ?? null
export const isKeptPage = tab => tab.hasAttribute(MARK)

/** Links to other sites open in a page of the list, so that this one stays where it is. The engine has this for pages that somebody has pinned. */
function stayThere(tab, value) {
  if (tab.linkedPanel) tab.linkedBrowser.browsingContext.isAppTab = value
}

/** Puts a page to its favourite. From now on the list does not show it, also while it is in front. */
export function takePage(tab, { guid }) {
  if (tab.pinned) gBrowser.unpinTab(tab)
  if (tab.group) gBrowser.ungroupTab(tab)
  const before = pages.get(guid)
  if (before && before !== tab) letGo(before)
  pages.set(guid, tab)
  tab.setAttribute(MARK, guid)
  lazy.SessionStore.setCustomTabValue(tab, VALUE, guid)
  stayThere(tab, true)
  if (!tab.hidden) {
    // The engine itself hides none that is in front.
    tab.setAttribute('hidden', 'true')
    gBrowser.clearMultiSelectedTabs()
    gBrowser.tabContainer._invalidateCachedVisibleTabs()
    gBrowser.tabContainer._updateCloseButtons()
    gBrowser.replaceInSuccession(tab, tab.successor)
    gBrowser.setSuccessor(tab, null)
    tab.dispatchEvent(new CustomEvent('TabHide', { bubbles: true }))
  }
  tell()
}

/** The page goes to the list, like any other one. */
export function letGo(tab) {
  const guid = tab.getAttribute(MARK)
  if (pages.get(guid) === tab) pages.delete(guid)
  tab.removeAttribute(MARK)
  if (tab.closing) return
  lazy.SessionStore.deleteCustomTabValue(tab, VALUE)
  stayThere(tab, false)
  gBrowser.showTab(tab)
  tell()
}

/** Opens the page of a favourite, or turns to it when it is open. */
export function openKeptPage(one, { isBehind = false } = {}) {
  // One that sleeps since the last start may not have been heard of yet.
  const sleeping = () => gBrowser.tabs.find(tab => !tab.closing && lazy.SessionStore.getCustomTabValue(tab, VALUE) === one.guid)
  let tab = pages.get(one.guid) ?? sleeping()
  if (tab && !isKeptPage(tab)) takePage(tab, one)
  if (!tab) {
    tab = gBrowser.addTrustedTab(one.address, { skipAnimation: true, inBackground: true, relatedToCurrent: false })
    takePage(tab, one)
  }
  if (!isBehind) gBrowser.selectedTab = tab
  return tab
}

/** The page of a favourite that has no place in the window any more goes to the list. */
export function settleKeptPages(hasPlace) {
  for (const [guid, tab] of [...pages]) if (!hasPlace(guid)) letGo(tab)
}

/** When each page was in front the last time. */
const usedAt = new WeakMap()

/** When the last page of the list closes, one of these takes its place in front, and the window stays. The engine counts only pages that it sees, so
 * for that moment it sees the one that was used last. */
function closeOne(begin, tab, options) {
  const open = [...pages.values()].filter(one => one !== tab && !one.closing)
  const isLast = open.length > 0 && !gBrowser.tabs.some(one => one !== tab && one.isOpen && !one.hidden)
  if (!isLast) return begin.call(gBrowser, tab, options)
  const when = one => (one.selected ? Infinity : (usedAt.get(one) ?? 0))
  const next = open.reduce((last, one) => (when(one) > when(last) ? one : last))
  Object.defineProperty(next, 'hidden', { configurable: true, value: false })
  try {
    return begin.call(gBrowser, tab, options)
  } finally {
    delete next.hidden
    gBrowser.tabContainer._invalidateCachedVisibleTabs()
  }
}

export function buildKeptPages() {
  const { _beginRemoveTab: begin, _findTabToBlurTo: find, showTab: show, selectTabAtIndex: select } = gBrowser
  gBrowser._beginRemoveTab = (tab, options) => closeOne(begin, tab, options)
  // Whoever closes a page that came out of one of these is there again. The engine leads back only to those that the list shows.
  gBrowser._findTabToBlurTo = (tab, others = []) => {
    const { owner } = tab
    const isBack = tab.selected && owner && isKeptPage(owner) && !owner.closing && !others.includes(owner)
    return isBack ? owner : find.call(gBrowser, tab, others)
  }
  // The engine shows each page that comes to the front.
  gBrowser.showTab = tab => (isKeptPage(tab) ? undefined : show.call(gBrowser, tab))

  const { tabContainer } = gBrowser
  tabContainer.addEventListener('TabSelect', ({ detail: { previousTab } }) => {
    for (const tab of [previousTab, gBrowser.selectedTab]) if (tab) usedAt.set(tab, performance.now())
  })
  tabContainer.addEventListener('TabClose', ({ target: tab }) => {
    if (!isKeptPage(tab)) return
    if (pages.get(tab.getAttribute(MARK)) === tab) pages.delete(tab.getAttribute(MARK))
    tell()
  })
  /** What the session knows about a page. Two can say the same: then the one that is there already stays. */
  const remember = tab => {
    const guid = lazy.SessionStore.getCustomTabValue(tab, VALUE)
    if (guid && pages.get(guid) !== tab) {
      if (pages.has(guid)) {
        lazy.SessionStore.deleteCustomTabValue(tab, VALUE)
        show.call(gBrowser, tab)
      } else takePage(tab, { guid })
    } else if (!guid && isKeptPage(tab)) letGo(tab)
  }
  // When somebody opens one again that had been closed.
  tabContainer.addEventListener('SSTabRestoring', ({ target: tab }) => remember(tab))
  // After a restart most pages sleep, and the engine only tells of the window. Hidden they are already, because the session says so.
  window.addEventListener('SSWindowRestored', () => [...gBrowser.tabs].forEach(remember))
  // One that slept has no page of its own until somebody turns to it.
  tabContainer.addEventListener('TabBrowserInserted', ({ target: tab }) => isKeptPage(tab) && stayThere(tab, true))

  /** With Ctrl and a number they come before those of the list, as the pinned ones do in Chrome. `inOrder` says which come first. */
  return inOrder => {
    gBrowser.selectTabAtIndex = (at, event) => {
      const first = inOrder()
      if (at < 0 || at >= first.length) return select.call(gBrowser, at < 0 ? at : at - first.length, event)
      openKeptPage(first[at])
      event?.preventDefault()
      event?.stopPropagation()
      return undefined
    }
  }
}
