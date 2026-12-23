/* What happens at the moment a page stops, so that the page that tells about it can keep its word: the one that
 * stopped still has its name and comes back where it was, and every page that can be seen says what happened. */

import { TabCrashHandler, UnsubmittedCrashHandler } from 'resource:///modules/ContentCrashHandlers.sys.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  CrashSubmit: 'resource://gre/modules/CrashSubmit.sys.mjs',
  PrivateBrowsingUtils: 'resource://gre/modules/PrivateBrowsingUtils.sys.mjs',
  SessionHistory: 'resource://gre/modules/sessionstore/SessionHistory.sys.mjs',
  TabStateCache: 'resource:///modules/sessionstore/TabStateCache.sys.mjs',
  setTimeout: 'resource://gre/modules/Timer.sys.mjs',
})

const addressIn = history => history?.entries[history.index - 1]?.url

/** Firefox writes down only every fifteen seconds where a page is. One that stops sooner would come back empty and
 * without its name. The window still knows all of it, so it is written down now. */
function keepPlace({ browsingContext, currentURI, permanentKey }) {
  const history = browsingContext?.sessionHistory
  if (!history?.count) return
  const now = lazy.SessionHistory.collectFromParent(currentURI?.spec, true, history)
  const before = lazy.TabStateCache.get(permanentKey)?.history
  // What was typed and how far somebody had read were noted for the page before this one.
  const isOther = addressIn(before) !== addressIn(now)
  lazy.TabStateCache.update(permanentKey, { historychange: now, ...(isOther && { formdata: null, scroll: null }) })
}

/* ---- How often it happens. This is kept in memory only, and only for as long as it matters. */

const LATELY = 10 * 60_000
let stops = []

const isPrivate = browser => lazy.PrivateBrowsingUtils.isBrowserPrivate(browser)

function count(browser) {
  const { currentURI, frameLoader } = browser
  const now = Date.now()
  stops = stops.filter(({ when }) => now - when < LATELY)
  // One process can take several pages with it. A process that did not even start has no number.
  stops.push({ address: currentURI?.specIgnoringRef, process: frameLoader?.childID || now, when: now, isPrivate: isPrivate(browser) })
}

const amount = (list, name) => new Set(list.map(one => one[name])).size

/** How many times the page in `browser` stopped lately, and how many others did, each at a moment of its own. What
 * happened in private windows is not told outside of them, nor the other way round. */
export function stopsLately(browser) {
  const lately = stops.filter(stop => Date.now() - stop.when < LATELY && stop.isPrivate === isPrivate(browser))
  const own = lately.filter(({ address }) => address === browser.currentURI.specIgnoringRef)
  const others = lately.filter(one => !own.some(({ process }) => process === one.process))
  return { times: amount(own, 'process'), others: Math.min(amount(others, 'address'), amount(others, 'process')) }
}

/** All open pages that say that they stopped. A page that waits to be loaded would wake up if it were asked for more
 * than whether it is there at all. */
export const stoppedTabs = () =>
  [...Services.wm.getEnumerator('navigator:browser')]
    .flatMap(({ gBrowser }) => gBrowser?.tabs ?? [])
    .filter(({ linkedPanel, linkedBrowser }) => linkedPanel && linkedBrowser.documentURI?.spec.startsWith('about:tabcrashed'))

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
function loadOnceBack(browser) {
  const tab = browser.documentGlobal.gBrowser.getTabForBrowser(browser)
  tab?.addEventListener('SSTabRestoring', () => tab.hasAttribute('pending') && canBeSeen(browser) && browser.reload(), { once: true })
}

export function handleCrashes() {
  const { onSelectedBrowserCrash: tell, onBackgroundBrowserCrash: bringBackLater } = TabCrashHandler
  const prepare = browser => {
    try {
      count(browser)
      keepPlace(browser)
      loadOnceBack(browser)
    } catch (error) {
      // Whatever goes wrong here, people have to hear that their page stopped.
      console.error(error)
    }
  }

  // Firefox calls the first of these for the page in use. All others come back by themselves once somebody turns to
  // them. But in our window a page can be seen without being the one in use, and it must not just turn blank.
  TabCrashHandler.onSelectedBrowserCrash = function (browser, needsRestart) {
    prepare(browser)
    tell.call(this, browser, needsRestart)
  }
  TabCrashHandler.onBackgroundBrowserCrash = function (browser, needsRestart) {
    prepare(browser)
    const say = canBeSeen(browser) ? tell : bringBackLater
    say.call(this, browser, needsRestart)
  }

  // This is how reports go out by themselves. One about which a page still asks has to wait for the answer.
  const { submitReports } = UnsubmittedCrashHandler
  UnsubmittedCrashHandler.submitReports = function (ids, ...how) {
    submitReports.call(this, ids.filter(id => !keptBack.has(id) && !isAsked(id)), ...how)
  }

  // A part of a page that stopped says so in its own place. Firefox would also ask above the page whether to send a
  // report. Here the settings have answered that already.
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
