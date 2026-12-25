/* What happens at the moment a page stops, so that the page that tells about it can keep its word: the one that
 * stopped still has its name and comes back where it was, and every page that can be seen says what happened. */

import { TabCrashHandler, UnsubmittedCrashHandler } from 'resource:///modules/ContentCrashHandlers.sys.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  CrashSubmit: 'resource://gre/modules/CrashSubmit.sys.mjs',
  PrivateBrowsingUtils: 'resource://gre/modules/PrivateBrowsingUtils.sys.mjs',
  SessionHistory: 'resource://gre/modules/sessionstore/SessionHistory.sys.mjs',
  SessionStore: 'resource:///modules/sessionstore/SessionStore.sys.mjs',
  TabStateCache: 'resource:///modules/sessionstore/TabStateCache.sys.mjs',
  setTimeout: 'resource://gre/modules/Timer.sys.mjs',
})

const addressIn = history => history?.entries[history.index - 1]?.url
/** Where a page is, and where it will come back. */
const addressOf = ({ permanentKey }) => addressIn(lazy.TabStateCache.get(permanentKey)?.history)

/** The history of a page, and in it the page that was just on its way. The engine adds that one only once it has arrived. */
function withComing({ sessionHistory: history, mostRecentLoadingSessionHistoryEntry: coming }) {
  if (!coming) return history
  const at = history.index + 1
  return { count: at + 1, index: at, requestedIndex: -1, getEntryAtIndex: n => (n === at ? coming : history.getEntryAtIndex(n)) }
}

/** Firefox writes down only every fifteen seconds where a page is. One that stops sooner would come back empty and
 * without its name. The window still knows all of it, so it is written down now. */
function keepPlace(browser, needsRestart) {
  const { browsingContext, currentURI, permanentKey } = browser
  if (!browsingContext?.sessionHistory) return
  // Before the browser has started again nothing can arrive. Then the page that somebody wanted opens, too.
  const isEmpty = !browsingContext.sessionHistory.count
  const history = isEmpty || needsRestart ? withComing(browsingContext) : browsingContext.sessionHistory
  if (!history.count) return
  const now = lazy.SessionHistory.collectFromParent(currentURI?.spec, true, history)
  // What was typed and how far somebody had read were noted for the page before this one.
  const isOther = addressOf(browser) !== addressIn(now)
  lazy.TabStateCache.update(permanentKey, { historychange: now, ...(isOther && { formdata: null, scroll: null }) })
}

/** Until a page has loaded, Firefox would call it by its address in the list of pages. It keeps the name it had. */
const keepName = tab => (tab._labelIsInitialTitle = true)

/** One that stopped while it was loading cannot say that this has ended. The bar would offer to stop it for ever. */
function endLoading({ selected, linkedBrowser, documentGlobal: { gBrowser } }) {
  if (!selected || !gBrowser._isBusy) return
  const { STATE_STOP, STATE_IS_NETWORK } = Ci.nsIWebProgressListener
  gBrowser._isBusy = false
  gBrowser._callProgressListeners(null, 'onStateChange', [linkedBrowser.webProgress, null, STATE_STOP | STATE_IS_NETWORK, 0], true, false)
}

/** Whether this report tells of the browser of this person. The engine writes into each of them in which folder that was. That stays on this
 * computer and is never sent. */
async function isOwn(id) {
  const { path } = Services.dirsvc.get('UAppData', Ci.nsIFile)
  const { ProfileDirectory: folder } = await IOUtils.readJSON(PathUtils.join(path, 'Crash Reports', 'pending', `${id}.extra`)).catch(() => ({}))
  return !folder || folder.toLowerCase() === PathUtils.profileDir.toLowerCase()
}

/* ---- How often it happens. This is kept in memory only, and only for as long as it matters. */

const LATELY = 10 * 60_000
let stops = []

const isPrivate = browser => lazy.PrivateBrowsingUtils.isBrowserPrivate(browser)

const withoutPlace = address => address?.replace(/#.*/, '')

function count(browser) {
  const now = Date.now()
  stops = stops.filter(({ when }) => now - when < LATELY)
  // One process can take several pages with it. A process that did not even start has no number.
  stops.push({ address: withoutPlace(addressOf(browser)), process: browser.frameLoader?.childID || now, when: now, isPrivate: isPrivate(browser) })
}

const amount = (list, name) => new Set(list.map(one => one[name])).size

/** How many times the page in `browser` stopped lately, and how many others did, each at a moment of its own. What
 * happened in private windows is not told outside of them, nor the other way round. */
export function stopsLately(browser) {
  const lately = stops.filter(stop => Date.now() - stop.when < LATELY && stop.isPrivate === isPrivate(browser))
  const own = lately.filter(({ address }) => address === withoutPlace(addressOf(browser)))
  const others = lately.filter(one => !own.some(({ process }) => process === one.process))
  return { times: amount(own, 'process'), others: Math.min(amount(others, 'address'), amount(others, 'process')) }
}

/** Whether a page says that it stopped. One that waits to be loaded would wake up if it were asked for more than whether
 * it is there at all. */
const isStopped = ({ linkedPanel, linkedBrowser }) => Boolean(linkedPanel) && linkedBrowser.documentURI?.spec.startsWith('about:tabcrashed')

export const stoppedTabs = () => [...Services.wm.getEnumerator('navigator:browser')].flatMap(({ gBrowser }) => gBrowser?.tabs ?? []).filter(isStopped)

/** Where it was, with what was typed. For the engine a page has not stopped any more once it was moved to another
 * window, and it would do nothing. */
export function openAgain(tab) {
  if (tab.hasAttribute('crashed')) lazy.SessionStore.reviveCrashedTab(tab)
  else lazy.SessionStore.setTabState(tab, lazy.SessionStore.getTabState(tab))
}

/** Whether a page can still be found in the history some other day. */
export const keepsHistory = () => Services.prefs.getBoolPref('places.history.enabled', true) && !Services.prefs.getBoolPref('privacy.sanitize.sanitizeOnShutdown', false)

/* ---- Reports. With them turned on, the engine sends those that still wait ten minutes after it was opened. */

/** Whether an open page asks about this report right now. */
const isAsked = dumpID => stoppedTabs().some(({ linkedBrowser }) => TabCrashHandler.getDumpID(linkedBrowser) === dumpID)

const keptBack = new Set()

/** Whoever said no to a report meant any other day as well. It only goes out if somebody asks for exactly that. */
export function keepBack(dumpID) {
  if (!dumpID || keptBack.has(dumpID)) return
  keptBack.add(dumpID)
  lazy.CrashSubmit.ignore(dumpID).catch(console.error)
}

/* ---- */

const canBeSeen = browser => browser.documentGlobal.gBrowser.splitViewBrowsers.includes(browser)

/** Firefox loads a page that came back only when somebody turns to it. One that can be seen loads at once. */
function loadOnceBack(tab) {
  const { linkedBrowser: browser } = tab
  const once = (event, act) => tab.addEventListener(event, act, { once: true })
  once('SSTabRestoring', () => {
    keepName(tab)
    if (tab.hasAttribute('pending') && canBeSeen(browser)) browser.reload()
  })
  // Whatever is opened here from now on has its own name, or none.
  once('SSTabRestored', () => delete tab._labelIsInitialTitle)
}

/** Whoever loads a page that stopped once more, from the bar or with a key, wants it as it was. Firefox would begin it
 * afresh, without what was typed. */
function reloadAsItWas({ gBrowser }) {
  if (Object.hasOwn(gBrowser, 'reloadTab')) return
  const { reloadWithFlags, reloadTab } = gBrowser
  // The page about it presses its own button, so that its report goes along.
  const press = ({ linkedBrowser }) => linkedBrowser.browsingContext.currentWindowGlobal.getActor('CustomCrashed').sendAsyncMessage('again')
  gBrowser.reloadWithFlags = function (flags) {
    if (this.selectedTabs.every(isStopped)) this.selectedTabs.forEach(press)
    else reloadWithFlags.call(this, flags)
  }
  gBrowser.reloadTab = function (tab) {
    if (isStopped(tab)) press(tab)
    else reloadTab.call(this, tab)
  }
}

export function handleCrashes() {
  const { onSelectedBrowserCrash: tell, onBackgroundBrowserCrash: bringBackLater, willShowCrashedTab } = TabCrashHandler
  const prepare = (browser, needsRestart) => {
    try {
      const tab = browser.documentGlobal.gBrowser.getTabForBrowser(browser)
      keepPlace(browser, needsRestart)
      count(browser)
      keepName(tab)
      endLoading(tab)
      loadOnceBack(tab)
      reloadAsItWas(tab.documentGlobal)
    } catch (error) {
      // Whatever goes wrong here, people have to hear that their page stopped.
      console.error(error)
    }
  }

  // Firefox calls the first of these for the page in use. All others come back by themselves once somebody turns to
  // them. But in our window a page can be seen without being the one in use, and it must not just turn blank.
  TabCrashHandler.onSelectedBrowserCrash = function (browser, needsRestart) {
    prepare(browser, needsRestart)
    tell.call(this, browser, needsRestart)
  }
  TabCrashHandler.onBackgroundBrowserCrash = function (browser, needsRestart) {
    prepare(browser, needsRestart)
    const say = canBeSeen(browser) ? tell : bringBackLater
    say.call(this, browser, needsRestart)
  }

  // Whoever turns to a page that stopped in the background gets it back without a word. With reports turned off, Firefox
  // would first ask for one there. The settings have answered that already.
  TabCrashHandler.willShowCrashedTab = function (browser) {
    if (UnsubmittedCrashHandler.autoSubmit || !this.browserMap.get(browser)) return willShowCrashedTab.call(this, browser)
    keepBack(this.getDumpID(browser))
    return false
  }

  // This is how reports go out by themselves. One about which a page still asks has to wait for the answer. And several people can have a
  // browser here (people.sys.mjs), with one folder for all of their reports: each says for themselves whether theirs may go.
  const { submitReports } = UnsubmittedCrashHandler
  UnsubmittedCrashHandler.submitReports = async function (ids, ...how) {
    const own = await Promise.all(ids.map(isOwn))
    submitReports.call(this, ids.filter((id, at) => own[at] && !keptBack.has(id) && !isAsked(id)), ...how)
  }

  // A part of a page that stopped says so in its own place, and here as well nobody is asked about a report.
  const sent = new Set()
  TabCrashHandler.showSubFrameNotification = async (browser, childID, dumpID) => {
    if (!dumpID || sent.has(dumpID)) return
    if (!UnsubmittedCrashHandler.autoSubmit) {
      keepBack(dumpID)
      return
    }
    sent.add(dumpID)
    // A whole page may have stopped with it. That one asks, and Firefox forgets the report once it was sent from there.
    lazy.setTimeout(() => {
      if (TabCrashHandler.childMap.get(childID) === dumpID) UnsubmittedCrashHandler.submitReports([dumpID], lazy.CrashSubmit.SUBMITTED_FROM_AUTO)
    }, 1000)
  }

  ChromeUtils.registerWindowActor('CustomCrashed', {
    parent: { esModuleURI: 'resource://custom/actors/CrashedParent.sys.mjs' },
    child: {
      esModuleURI: 'resource://custom/actors/CrashedChild.sys.mjs',
      events: { DOMDocElementInserted: { capture: true }, 'crashed:say': { wantUntrusted: true } },
    },
    matches: ['about:tabcrashed*'],
    remoteTypes: ['parent'],
  })
  ChromeUtils.registerWindowActor('CustomCrashedPart', {
    child: {
      esModuleURI: 'resource://custom/actors/CrashedPartChild.sys.mjs',
      events: { DOMContentLoaded: {}, click: {} },
    },
    matches: ['about:framecrashed*'],
    allFrames: true,
  })
}
