/* Extensions that use pages in the place of the person (chrome.debugger): who does it now and where, and the stop. One for the whole
 * program. Every window shows what stands here (driven.mjs). */

import { clearTimeout, setTimeout } from 'resource://gre/modules/Timer.sys.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  AutoCompleteParent: 'resource://gre/actors/AutoCompleteParent.sys.mjs',
  LoginManagerParent: 'resource://gre/modules/LoginManagerParent.sys.mjs',
})

/** They let go of a page and take it again for each step. The sign stays for so long after the last one, as in Chrome. */
const STAYS = 5000

/** The id of an extension → { name, pages }, and in `pages` the number of a tab → { cancel, timer }. A tab keeps its number (browserId) on
 * every page and in every window. */
const using = new Map()
const followers = new Set()
const now = () => [...using].map(([id, { name, pages }]) => ({ id, name, pages: [...pages.keys()] }))
const tell = () => followers.forEach(show => show(now()))

function forget(id, page) {
  const pages = using.get(id)?.pages
  clearTimeout(pages?.get(page)?.timer)
  if (!pages?.delete(page)) return
  if (!pages.size) using.delete(id)
  tell()
}

/* ---- After a stop an extension waits until the person turns to it again */

const stopped = new Map()
const touched = new Map()

/** Documents that the person has seen coming → when that was: they have brought the page to the front, or have opened it there. */
const met = new WeakMap()
/** The id of an extension → those of its pages that were in front at the stop, each in its window → whether that window had the keyboard. */
const seenThen = new Map()
/** The id of an extension → when it has opened its panel by itself. */
const opened = new Map()
const pageOf = browser => browser?.browsingContext?.currentWindowGlobal ?? null
const tabOf = browser => browser?.documentGlobal?.gBrowser?.getTabForBrowser(browser) ?? null
/** With these somebody closes a page or goes to another one. */
const HELD = ['Alt', 'AltGraph', 'Control', 'Meta', 'Shift']
const isForBrowser = ({ altKey, ctrlKey, key, metaKey, type }) => type === 'keydown' && (altKey || ctrlKey || metaKey || HELD.includes(key))

/** From now on it waits. */
function wait(id) {
  const views = [...(WebExtensionPolicy.getByID(id)?.extension?.views ?? [])]
  // A page behind others can come to the front without the person.
  const seen = views.map(({ xulBrowser }) => xulBrowser).filter(browser => pageOf(browser) && (tabOf(browser)?.selected ?? true))
  const { activeWindow } = Services.focus
  seenThen.set(id, new WeakMap(seen.map(browser => [pageOf(browser), browser.documentGlobal.browsingContext.topChromeWindow === activeWindow])))
  stopped.set(id, Date.now())
}
/** Whether a press in a page of the extension means the extension. */
function isMeant(id, browser, { type }) {
  const page = pageOf(browser)
  const time = stopped.get(id)
  if (!page) return false
  const hadKeys = seenThen.get(id).get(page)
  // The extension can bring another window to the front, but it has no mouse there.
  if (hadKeys || (hadKeys === false && type === 'mousedown') || met.get(page) > time) return true
  // Nobody presses a panel at the side with the mouse without knowing it. But one that the extension has just opened can take the keys of somebody
  // who writes.
  const isPanel = browser.documentGlobal.browsingContext.embedderElement?.id === 'sidebar'
  return isPanel && (type === 'mousedown' || !(opened.get(id) > time))
}

/* ---- What an extension has pressed counts for the page as a press of the person, but not for the extension itself */

const made = new Map()
/** For so long a press counts, for web pages and for extensions. */
const PRESS_LASTS = Services.prefs.getIntPref('dom.user_activation.transient.timeout', 5000)

/* ---- On these pages nothing of the person is filled in. An extension could choose from the lists at the fields with keys that it makes, and
 * read what came. */

const isUsed = ({ browserId }) => [...using.values()].some(({ pages }) => pages.has(browserId))

/** Documents in which an extension has been. It can have left a script there, which waits until nobody uses the page any more. So as long as one
 * of them lives, the browser fills in nothing in all that such a script can reach: the tabs of its group (BrowsingContext.group). */
const been = new WeakSet()
/** The numbers of all tabs in which that has ever happened. */
const beenAt = new Set()
function mark(page) {
  been.add(page)
  beenAt.add(page.browsingContext.top.browserId)
}
/** The outermost documents that can reach a page. Of its own tab only the one that is there now: those before it sleep in the memory of the
 * engine, or are just going away. */
const topsAround = ({ group, top }) => group.getToplevels().filter(one => one === top || one.browserId !== top.browserId)
const pagesIn = context => context.getAllBrowsingContextsInSubtree().map(({ currentWindowGlobal: page }) => page).filter(Boolean)
const isLeft = ({ browsingContext: context }) => Boolean(context) && topsAround(context).some(top => pagesIn(top).some(page => been.has(page)))

/** Every new document, before its first script. */
function hearNew(page) {
  const { browsingContext: context, documentChannel: channel, documentURI: uri } = page
  if (!context) return
  const { browserId } = context.top
  const isActive = [...using.values()].some(({ pages }) => pages.get(browserId)?.cancel)
  // What stands in the place of this one goes away, with all frames in it.
  const gone = new Set(context.getAllBrowsingContextsInSubtree())
  const others = topsAround(context).flatMap(top => top.getAllBrowsingContextsInSubtree()).filter(one => !gone.has(one))
  // A page that a script has made (javascript:, blob:) has not come from its website. The script goes on in it.
  const isMade = uri?.schemeIs('blob') || (!(channel instanceof Ci.nsIHttpChannel) && beenAt.has(browserId))
  if (isActive || isMade || others.some(one => been.has(one.currentWindowGlobal))) mark(page)
}

/** Also in a window that such a page has opened, or that has opened it: the one can read what stands in the other. */
const isTheirs = ({ browsingContext: context }) => Boolean(context) && [context.top, ...context.group.getToplevels()].some(isUsed)

/** This stays for as long as the program runs. */
let isGuarding = false
function guardFields() {
  if (isGuarding) return
  isGuarding = true
  Services.obs.addObserver(hearNew, 'window-global-created')
  const { AutoCompleteParent, LoginManagerParent } = lazy
  const { receiveMessage } = AutoCompleteParent.prototype
  AutoCompleteParent.prototype.receiveMessage = function (message) {
    return message.name === 'AutoComplete:StartSearch' && isTheirs(this) ? Promise.resolve([]) : receiveMessage.call(this, message)
  }
  const { sendLoginDataToChild } = LoginManagerParent.prototype
  LoginManagerParent.prototype.sendLoginDataToChild = async function (...how) {
    const found = await sendLoginDataToChild.apply(this, how)
    return isTheirs(this) || isLeft(this) ? { ...found, logins: [], importable: undefined } : found
  }
}

export const Drivers = {
  /** The numbers of the tabs that an extension uses now. */
  pagesOf: id => [...(using.get(id)?.pages.keys() ?? [])],
  /** Whether any of them uses this page now. */
  isDriven: page => [...using.values()].some(({ pages }) => pages.has(page)),

  /** Calls `show` with [{ id, name, pages }], now and whenever something changes. Gives back what ends that. */
  follow(show) {
    followers.add(show)
    show(now())
    return () => followers.delete(show)
  },

  /** The person has pressed something of this extension: its button, its keys, a line of ours for it, or anything in a page of its own. What
   * an extension presses by itself never comes this way. */
  touch: id => void touched.set(id, Date.now()),
  /** A press or a key in a page of the extension. It can bring such a page to the front itself, under the hands of somebody who writes. So only
   * those count that were in front at the stop, and those that the person has brought there. */
  pressIn({ id }, browser, event) {
    if (!isForBrowser(event) && (!stopped.has(id) || isMeant(id, browser, event))) Drivers.touch(id)
  },
  /** The person has brought this page to the front, or has opened it there. */
  meet(browser) {
    const page = pageOf(browser)
    if (page) met.set(page, Date.now())
  },
  /** The extension has opened its panel by itself. */
  opens: id => void opened.set(id, Date.now()),
  /** When the person has stopped it, or 0. */
  stoppedAt: id => stopped.get(id) ?? 0,
  /** The person has said no when it asked. That counts like a stop: it does not ask again before they turn to it. */
  refuse: wait,
  mayBegin: id => !stopped.has(id) || (touched.get(id) ?? 0) > stopped.get(id),

  /** An extension has pressed something or a key in this tab. */
  press: browserId => void made.set(browserId, Date.now()),
  /** Whether an extension has been in this document, now or before. */
  hasBeenIn: page => been.has(page),
  hasPressed: browserId => Date.now() - (made.get(browserId) ?? 0) < PRESS_LASTS,

  /** It uses this tab from now on. `cancel` is called when the person stops it. */
  begin({ id, name }, browserId, cancel) {
    guardFields()
    const context = BrowsingContext.getCurrentTopByBrowserId(browserId)
    if (context) for (const top of topsAround(context)) for (const page of pagesIn(top)) mark(page)
    // Some signs cannot be seen, or turn around what comes after them.
    const shown = name.replace(/[\p{Cc}\p{Default_Ignorable_Code_Point}\p{Cf}\u2800]/gu, '').trim() || id
    if (!using.has(id)) using.set(id, { name: shown, pages: new Map() })
    const { pages } = using.get(id)
    clearTimeout(pages.get(browserId)?.timer)
    pages.set(browserId, { cancel })
    // A list that the person has open could still be chosen from.
    const open = lazy.AutoCompleteParent.getCurrentActor()
    if (open && isTheirs(open)) open.closePopup()
    tell()
  },

  /** It has let go of the tab, or the tab is gone (`isGone`). */
  end({ id }, browserId, { isGone = false } = {}) {
    const one = using.get(id)?.pages.get(browserId)
    if (!one) return
    one.cancel = null
    clearTimeout(one.timer)
    if (isGone) forget(id, browserId)
    else one.timer = setTimeout(forget, STAYS, id, browserId)
  },

  /** Ends it everywhere. */
  stop(id) {
    const { pages } = using.get(id) ?? {}
    if (!pages) return
    wait(id)
    using.delete(id)
    for (const { cancel, timer } of pages.values()) {
      clearTimeout(timer)
      cancel?.()
    }
    tell()
  },
}
