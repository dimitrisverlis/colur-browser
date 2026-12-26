/* Tabs as extensions from the Chrome Web Store know them. In Chrome a tab that was told to go somewhere says so at once: where it is going
 * (pendingUrl), and that it is loading. Here it looks for a moment as if it had arrived already, and Claude would read the old page. The engine
 * knows better: it writes a note of each load before that begins (CanonicalBrowsingContext). But it never takes away the notes of those that bring
 * no page, such as a file that is saved. So this also listens to what happens in all tabs, as long as there is an extension from the store.
 *
 * For as long, chrome.webNavigation tells of a load in Chrome's way: once that it begins, and that its page is there only after the debugger. */

import { ExtensionParent } from 'resource://gre/modules/ExtensionParent.sys.mjs'
import { setTimeout } from 'resource://gre/modules/Timer.sys.mjs'
import { WebNavigationManager } from 'resource://gre/modules/WebNavigation.sys.mjs'
import { WebstorePackage } from './webstore-package.sys.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  Session: 'resource://custom/driving/session.sys.mjs',
  WebNavigationFrames: 'resource://gre/modules/WebNavigationFrames.sys.mjs',
})

const { tabTracker, windowTracker } = ExtensionParent.apiManager.global
const { LOCATION_CHANGE_SAME_DOCUMENT, STATE_IS_NETWORK, STATE_IS_WINDOW, STATE_START, STATE_STOP } = Ci.nsIWebProgressListener

/** What has not begun so long after its note never will, for example an address for another program. */
const SOON = 3000
const BLANK = 'about:blank'

/** By what a tab keeps on every page: { address, until, done, asked, since }. `address` is where it is going, from the begin of a load until its
 * page is there. `done` has the numbers of the notes of which nothing is still to come, and `asked` the last one that has not begun yet. */
const states = new WeakMap()
function stateOf({ permanentKey }) {
  if (!states.has(permanentKey)) states.set(permanentKey, { address: null, until: Infinity, done: new Set(), asked: 0, since: 0 })
  return states.get(permanentKey)
}
const newestNote = ({ browsingContext }) => browsingContext?.mostRecentLoadingSessionHistoryEntry ?? null

/** Where a tab is going. Null when it is there. */
function goalOf(browser) {
  const state = stateOf(browser)
  const newest = newestNote(browser)
  if (newest && !state.done.has(newest.ID)) {
    // It was told to go there just now, and the page's own process has not begun yet.
    if (state.asked !== newest.ID) Object.assign(state, { asked: newest.ID, since: Date.now() })
    if (Date.now() - state.since < SOON) return newest.URI.spec
    state.done.add(newest.ID)
  }
  return Date.now() < state.until ? state.address : null
}

/* ---- What happens to a load */

const followers = new Set()

const listener = {
  onStateChange(browser, { isTopLevel }, request, flags, status) {
    if (!isTopLevel || !(flags & STATE_IS_NETWORK) || !(request instanceof Ci.nsIChannel)) return
    const state = stateOf(browser)
    const newest = newestNote(browser)
    const { originalURI, URI } = request
    // Somebody can have sent the tab elsewhere meanwhile. That load is still to come.
    if ([originalURI.spec, URI.spec].includes(newest?.URI.spec)) state.done.add(newest.ID)
    if (flags & STATE_START) return void Object.assign(state, { address: originalURI.spec, until: Infinity })
    if (!(flags & STATE_STOP)) return
    const { address } = state
    const isCutOff = [Cr.NS_BINDING_ABORTED, Cr.NS_BINDING_CANCELLED_OLD_LOAD].includes(status)
    // The page that says what went wrong comes right afterwards.
    if (!isCutOff && !Components.isSuccessCode(status)) return void (state.until = Date.now() + SOON)
    state.address = null
    if (isCutOff || (address && address !== BLANK)) for (const follow of followers) follow(browser, { url: originalURI.spec, hasPage: !address })
  },
  onLocationChange(browser, { isTopLevel }, request, uri, flags) {
    if (!isTopLevel || flags & LOCATION_CHANGE_SAME_DOCUMENT) return
    const state = stateOf(browser)
    // The empty page that a new tab begins with belongs to no load.
    if (!request && uri.spec === BLANK && state.address !== BLANK) return
    state.address = null
    // A page that comes back out of the memory was never loaded, and its note stays.
    const newest = newestNote(browser)
    if (newest?.URI.spec === uri.spec) state.done.add(newest.ID)
  },
}

/* ---- What the engine tells of a load (chrome.webNavigation) */

const { fire, onStateChange } = WebNavigationManager

/** A tab → the number of the note of the load that has begun there and has neither arrived nor failed. */
const begun = new WeakMap()

/** Whether a load has begun already. A new one has a new note. Of what a page loads by itself there is none, and then only the engine's own word is
 * left. That is not always right when the computer is busy. */
function hasBegun({ embedderElement: browser, mostRecentLoadingSessionHistoryEntry: note, webProgress }, uri) {
  const isSame = Boolean(note) && begun.get(browser) === note.ID && note.URI.equalsExceptRef(uri)
  if (browser && note) begun.set(browser, note.ID)
  return isSame || Boolean(webProgress?.isLoadingDocument)
}

/** When a page comes into another process, the engine says a second time that its load begins, now with the address to which the server has sent it.
 * Claude takes that for another load, and waits five seconds for a page that is there already. */
function beginOnce(context, uri, status, flags) {
  if (!context.parent && flags & STATE_IS_WINDOW) {
    if (flags & STATE_START && hasBegun(context, uri)) return
    // The process that gives the page away says that it was cut off.
    if (flags & STATE_STOP && status !== Cr.NS_BINDING_ABORTED) begun.delete(context.embedderElement)
  }
  onStateChange.call(this, context, uri, status, flags)
}

/** So long the page waits at most until the debugger has told of it. */
const PATIENCE = 200
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
/** A tab in which something waits → a promise for the last of it. */
const waiting = new WeakMap()

/** In Chrome Page.frameNavigated comes before onCommitted, and Claude counts on that. Here both come from the process of the page, each in its own
 * way. So onCommitted waits, and everything that comes after it stays behind it. */
function fireInOrder(type, browser, context, extra) {
  const before = waiting.get(browser)
  const isThere = type === 'onCommitted' && !context.parent
  if (isThere) begun.delete(browser)
  const arrival = isThere ? lazy.Session.of(context.browserId)?.parts.frames?.wait : null
  if (!before && !arrival) return fire.call(this, type, browser, context, extra)
  // The words are found now, because the frame can be gone afterwards.
  const words = []
  fire.call({ listeners: new Map([[type, [details => words.push(details)]]]) }, type, browser, context, extra)
  const turn = Promise.allSettled([before, arrival && Promise.race([arrival, pause(PATIENCE)])]).then(() => {
    if (waiting.get(browser) === turn) waiting.delete(browser)
    for (const details of words) for (const listener of this.listeners.get(type) ?? []) listener(details)
  })
  waiting.set(browser, turn)
}

/* ---- What an extension sees */

/** The page that a new tab begins with. In Chrome it has another name, by which extensions know that there is nothing in it yet. */
const NEW = /^about:(?:home|newtab|privatebrowsing)$/
const inChrome = address => (NEW.test(address) ? 'chrome://newtab/' : address)

/** `tab` is what the engine has made for one extension and one tab (ext-browser.js). */
function mend(tab) {
  const { extension, nativeTab } = tab
  // One that sleeps would wake up from being asked.
  const goal = () => (nativeTab.linkedPanel ? goalOf(nativeTab.linkedBrowser) : null)
  const theirs = Object.getPrototypeOf(tab)
  const mayKnow = address => extension.hasPermission('tabs') || extension.allowedOrigins.matches(address)
  return Object.defineProperties(tab, {
    status: { get: () => (goal() ? 'loading' : Reflect.get(theirs, 'status', tab)) },
    mutedInfo: {
      get() {
        const info = Reflect.get(theirs, 'mutedInfo', tab)
        // An extension looks for its own name here, to take away only what it has done itself. It knows the 32 letters.
        return WebstorePackage.isStoreId(info.extensionId) ? { ...info, extensionId: WebstorePackage.nameOf(info.extensionId) } : info
      },
    },
    convert: {
      value(...how) {
        const all = theirs.convert.apply(tab, how)
        const address = goal()
        if (all.url) all.url = inChrome(all.url)
        if (address && address !== BLANK && mayKnow(address)) all.pendingUrl = inChrome(address)
        return all
      },
    },
  })
}

const served = new Set()

export const WebstoreTabs = {
  /** An extension runs from now on. Gives back what ends it. */
  serve({ id, tabManager }) {
    const { wrapTab } = tabManager
    tabManager.wrapTab = nativeTab => mend(wrapTab.call(tabManager, nativeTab))
    if (!served.size) {
      windowTracker.addListener('progress', listener)
      Object.assign(WebNavigationManager, { fire: fireInOrder, onStateChange: beginOnce })
      // Of what was noted before this, nothing is still to come.
      const tabs = [...windowTracker.browserWindows()].flatMap(({ gBrowser }) => gBrowser?.tabs ?? [])
      for (const { linkedBrowser: browser, linkedPanel } of tabs) if (linkedPanel) stateOf(browser).done.add(newestNote(browser)?.ID)
    }
    served.add(id)
    return () => {
      if (!served.delete(id) || served.size) return
      windowTracker.removeListener('progress', listener)
      Object.assign(WebNavigationManager, { fire, onStateChange })
    }
  },

  /** Calls `tell` when a load in a tab has ended without a page, such as a file that is saved, or was cut off in the middle, with what Chrome
   * says about it (webNavigation.onErrorOccurred). Gives back what ends that. */
  followNothing({ tabManager }, tell) {
    const follow = (browser, { url, hasPage }) => {
      const tab = tabTracker.getTabForBrowser(browser)
      if (!tab || !tabManager.canAccessTab(tab)) return
      const documentId = hasPage ? { documentId: lazy.WebNavigationFrames.getDocumentId(browser.browsingContext) } : {}
      tell({ error: 'net::ERR_ABORTED', frameId: 0, parentFrameId: -1, tabId: tabTracker.getId(tab), timeStamp: Date.now(), url, ...documentId })
    }
    followers.add(follow)
    return () => void followers.delete(follow)
  },
}
