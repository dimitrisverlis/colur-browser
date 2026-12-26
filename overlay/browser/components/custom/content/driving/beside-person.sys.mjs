/* What a page may not do to the person while an extension presses something in it (hands.sys.mjs): open a list in front of them, take their
 * mouse, ask for their clipboard, or bring itself and what it opens to the front. For the page such a press is one of a person, so it may do
 * all of this. For each of these the engine has one place for all windows, and something of ours stands there as long as somebody has hands, and
 * for a moment after that. */

import { setTimeout } from 'resource://gre/modules/Timer.sys.mjs'
import { Session } from './session.sys.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  BrowserDOMWindow: 'resource:///modules/BrowserDOMWindow.sys.mjs',
  ClickHandlerParent: 'resource:///actors/ClickHandlerParent.sys.mjs',
  ClipboardContextMenu: 'resource://gre/modules/ClipboardContextMenu.sys.mjs',
  PointerLockParent: 'resource:///actors/PointerLockParent.sys.mjs',
})

const { OPEN_NEWTAB, OPEN_NEWTAB_BACKGROUND, OPEN_NEWTAB_FOREGROUND } = Ci.nsIBrowserDOMWindow

/** For so long a window that is just being opened comes to the front by itself. */
const OPENING = 3000

/** For so long the hands stay after their end. The page hears of the end a little later than we do, and when it is busy much later. Until then
 * their last press counts there for as long as any press, and what it has asked for has to arrive here too. */
const STAYS = Services.prefs.getIntPref('dom.user_activation.transient.timeout', 5000) + 1000
/** Those that stay, by the number of the tab. The same extension or another one can have new hands in it meanwhile. */
const staying = new Map()

const allHandsOf = ({ top: { browserId } }) => [Session.of(browserId)?.parts.hands, staying.get(browserId)].filter(Boolean)
const handsOf = context => (context ? allHandsOf(context)[0] : null)
/** What a page does now comes from a press of the extension, and not from one of the person. */
const isMade = context => Boolean(context) && allHandsOf(context).some(({ hasPressed }) => hasPressed)

/* ---- In the page in front */

/** Lists, calendars, colours and suggestions open in our window, take the keyboard, and hear nothing of the keys of the extension. Without them
 * the arrow keys change what is chosen, as in a page behind others. */
const withoutLists = ({ get }) => ({
  get() {
    return !isMade(this) && get.call(this)
  },
})

/** A page may read what the person has copied when they say yes. For that a button opens under their mouse. */
const withoutQuestion = ({ value: askPerson }) => ({
  value(page) {
    if (!isMade(page?.browsingContext)) return askPerson.call(this, page)
    return Promise.reject(Components.Exception('', Cr.NS_ERROR_DOM_NOT_ALLOWED_ERR))
  },
})

/** A page that wants the mouse for itself alone gets that of the person. It has to give it back at once. */
const withoutMouse = ({ value: receive }) => ({
  value(message) {
    const { browsingContext } = this
    if (message.name !== 'PointerLock:Entered' || !isMade(browsingContext)) return receive.call(this, message)
    browsingContext.topChromeWindow?.document.exitPointerLock()
  },
})

/* ---- What a page opens */

/** The engine brings a window to the front before it opens something in it (URILoadingHelper.sys.mjs, BrowserDOMWindow.sys.mjs), also one that
 * the person has minimised. Meanwhile none of them moves. */
function quietly(work) {
  const windows = [...Services.wm.getEnumerator('navigator:browser')].map(window => [window, Object.getOwnPropertyDescriptor(window, 'focus')])
  for (const [window, before] of windows) Object.defineProperty(window, 'focus', { ...before, value() {} })
  try {
    return work()
  } finally {
    for (const [window, before] of windows) Object.defineProperty(window, 'focus', before)
  }
}

/** What a page behind others opens stays behind too. A small window has no room for other pages: they come into the last large one, where the
 * person can be busy with something else. */
const pagesBehind = ({ value: open }) => ({
  value(uri, params, where, ...how) {
    const hands = handsOf(params?.openWindowInfo?.parent)
    const isAway = hands?.isAwayFrom()
    const isKept = isAway && (hands.isBehind || !this.win.toolbar.visible) && [OPEN_NEWTAB, OPEN_NEWTAB_FOREGROUND].includes(where)
    const work = () => open.call(this, uri, params, isKept ? OPEN_NEWTAB_BACKGROUND : where, ...how)
    const browser = isAway ? quietly(work) : work()
    hands?.keepBehind(browser)
    return browser
  },
})

/** With Ctrl or the middle button a link opens in a page behind. With Shift it would open in a window of its own, and with both in front. */
const linksBehind = ({ value: receive }) => ({
  value(message) {
    if (!handsOf(this.browsingContext)?.isAwayFrom()) return receive.call(this, message)
    if (message.data?.shiftKey) Object.assign(message.data, { shiftKey: false, ctrlKey: true })
    return quietly(() => receive.call(this, message))
  },
})

/** A small window of a page (window.open with a size). The engine opens it by itself, before all others and with the keyboard. When the person
 * was not at the page that wanted it, the window in which they were gets the keyboard back at once. */
const smallWindows = {
  observe(window, topic) {
    const { activeWindow: before } = Services.focus
    if (topic !== 'domwindowopened' || !before) return
    const giveBack = () => {
      const { initialOpenWindowInfo: asked } = window.docShell.treeOwner.QueryInterface(Ci.nsIInterfaceRequestor).getInterface(Ci.nsIAppWindow)
      const hands = handsOf(asked?.parent)
      if (!hands?.isAwayFrom(before)) return
      hands.keepBehind(window.gBrowser.selectedBrowser)
      before.focus()
    }
    window.addEventListener('activate', giveBack, { once: true })
    // Whoever comes to it later is the person.
    setTimeout(() => window.removeEventListener('activate', giveBack), OPENING)
  },
}

/* ---- */

const guarded = new Set()
const undo = []

function replace(owner, name, make) {
  const before = Object.getOwnPropertyDescriptor(owner, name)
  Object.defineProperty(owner, name, { ...before, ...make(before) })
  undo.push(() => Object.defineProperty(owner, name, before))
}

/** From now on, for the page of these hands. */
export function guard(hands) {
  guarded.add(hands)
  if (guarded.size > 1) return
  Services.ww.registerNotification(smallWindows)
  replace(CanonicalBrowsingContext.prototype, 'canOpenModalPicker', withoutLists)
  replace(lazy.ClipboardContextMenu, 'confirmUserPaste', withoutQuestion)
  replace(lazy.PointerLockParent.prototype, 'receiveMessage', withoutMouse)
  for (const name of ['createContentWindowInFrame', 'openURIInFrame']) replace(lazy.BrowserDOMWindow.prototype, name, pagesBehind)
  replace(lazy.ClickHandlerParent.prototype, 'receiveMessage', linksBehind)
}

/** They are at their end, and the page can still do something with their last press. `leave()` is called when that is over. */
export function stay(hands, browserId) {
  staying.get(browserId)?.leave()
  staying.set(browserId, hands)
  setTimeout(() => {
    if (staying.get(browserId) === hands) staying.delete(browserId)
    hands.leave()
  }, STAYS)
}

export function endGuard(hands) {
  if (!guarded.delete(hands) || guarded.size) return
  Services.ww.unregisterNotification(smallWindows)
  for (const one of undo.splice(0)) one()
}
