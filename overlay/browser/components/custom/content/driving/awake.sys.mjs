/* A page that an extension uses goes on as if somebody looked at it, also behind another one and in a window that is minimised: it draws, its
 * clocks run at full speed, and it is told that it can be seen. For whoever looks at another page nothing changes. That is one half of
 * Emulation.setFocusEmulationEnabled. The other half makes the page believe that it has the keyboard (in-page/focus.sys.mjs). */

import { check } from './errors.sys.mjs'

/** The number of a tab → its <browser> of now. The number stays when a tab goes to another page or into another window. */
const kept = new Map()
/** The windows with such a tab → the pages of others that rest there, because the window cannot be seen. */
const windows = new Map()

const browserOf = browserId => BrowsingContext.getCurrentTopByBrowserId(browserId)?.embedderElement
const isKept = browser => [...kept.values()].includes(browser)

/** The engine has a list of tabs that go on although they are not in front, for those that are printed. One that has closed or sleeps may never
 * stay in it: from then on every second change of tabs would fail in that window, or never come to an end (AsyncTabSwitcher.sys.mjs). */
const dropFromList = browser => browser.documentGlobal?.gBrowser?._printPreviewBrowsers.delete(browser)

/** When somebody leaves a tab, the engine tells the computer that its process may rest (deprioritize in AsyncTabSwitcher.sys.mjs). For the
 * process of a page that is kept awake this takes it back. */
function prefer() {
  for (const browser of kept.values()) {
    const page = browser.frameLoader?.remoteTab
    if (page) page.priorityHint = true
  }
}

/** A window that cannot be seen stops drawing, and with it every page in it. As long as it goes on for one of them, nobody would tell the others
 * that they cannot be seen any more. So this happens here. */
function settleOthers(window) {
  const { gBrowser } = window
  const isHidden = window.windowState === window.STATE_MINIMIZED || window.isFullyOccluded
  if (isHidden) {
    const others = gBrowser.tabs.map(tab => tab.linkedBrowser).filter(browser => browser.docShellIsActive && !isKept(browser))
    for (const browser of others) browser.docShellIsActive = false
    windows.get(window).push(...others)
  } else {
    for (const browser of windows.get(window).splice(0)) if (browser.isConnected) browser.docShellIsActive = gBrowser.shouldActivateDocShell(browser)
  }
}

/** A tab closes, goes into another window, or is put to sleep. The engine says so before it changes tabs. */
function leave({ detail, target: tab, type }) {
  for (const [browserId, browser] of [...kept]) {
    if (browser !== tab.linkedBrowser) continue
    dropFromList(browser)
    // In the other window it gets another <browser>, as soon as the engine is done here.
    if (type === 'TabClose' && detail.adoptedBy) Services.tm.dispatchToMainThread(() => kept.has(browserId) && wake(browserId))
    else letRest(browserId)
  }
}

const HEARD = {
  TabBrowserDiscarded: leave,
  TabClose: leave,
  TabSwitchDone: prefer,
  occlusionstatechange: ({ currentTarget }) => settleOthers(currentTarget),
  sizemodechange: ({ currentTarget }) => settleOthers(currentTarget),
  // The list of tabs hears it first and wakes what is in front.
  visibilitychange: ({ currentTarget }) => settleOthers(currentTarget),
}

function followWindows() {
  const needed = new Set([...kept.values()].map(browser => browser.documentGlobal).filter(window => window && !window.closed))
  for (const window of new Set([...needed, ...windows.keys()])) {
    const isNeeded = needed.has(window)
    if (isNeeded === windows.has(window)) continue
    for (const [type, listener] of Object.entries(HEARD)) window[isNeeded ? 'addEventListener' : 'removeEventListener'](type, listener)
    if (isNeeded) windows.set(window, [])
    if (!window.closed) {
      window.browsingContext.forceAppWindowActive = isNeeded
      settleOthers(window)
    }
    if (!isNeeded) windows.delete(window)
  }
}

const watcher = {
  observe(context) {
    const { browserId } = context
    if (context.isActive || !kept.has(browserId) || BrowsingContext.getCurrentTopByBrowserId(browserId) !== context) return
    // Whoever has just put it to rest is still at it, for example after printing.
    Services.tm.dispatchToMainThread(() => kept.has(browserId) && wake(browserId))
  },
}
const CHANGE = 'browsing-context-active-change'

function wake(browserId) {
  const browser = browserOf(browserId)
  const { gBrowser } = browser?.documentGlobal ?? {}
  if (!gBrowser?.getTabForBrowser(browser)) return
  const before = kept.get(browserId)
  if (before && before !== browser) dropFromList(before)
  if (!kept.size) Services.obs.addObserver(watcher, CHANGE)
  kept.set(browserId, browser)
  if (!browser.docShellIsActive || !gBrowser._printPreviewBrowsers.has(browser)) gBrowser.activateBrowserForPrintPreview(browser)
  followWindows()
  prefer()
}

function letRest(browserId) {
  const browser = kept.get(browserId)
  if (!kept.delete(browserId)) return
  if (!kept.size) Services.obs.removeObserver(watcher, CHANGE)
  dropFromList(browser)
  followWindows()
  const { gBrowser } = browser.documentGlobal ?? {}
  if (!gBrowser?.getTabForBrowser(browser)?.linkedPanel) return
  browser.docShellIsActive = gBrowser.shouldActivateDocShell(browser)
  const page = browser.frameLoader?.remoteTab
  if (page) page.priorityHint = browser.docShellIsActive
}

export default class Awake {
  /** Whether the extension has asked for it, and whether something was pressed in the page. */
  #isWanted = false
  #isUsed = false
  #isOn = false
  /** The documents that lead to the keyboard, from the page inwards, by the numbers of their contexts. */
  #way = new Set()
  /** Counts how often it has looked for that way. */
  #round = 0

  constructor(session) {
    this.session = session
  }

  end() {
    letRest(this.session.browserId)
  }

  'Emulation.setFocusEmulationEnabled'(params) {
    this.#isWanted = check(params, { enabled: 'boolean' }).enabled
    this.#change()
  }

  /** For whoever presses something in the page (hands.sys.mjs): in Chrome that gives the page the keyboard, and here one that rests would lose
   * half of it. From then on it stays awake until the extension lets go of it. */
  keep() {
    this.#isUsed = true
    this.#change()
  }

  #change() {
    const isOn = this.#isWanted || this.#isUsed
    if (isOn === this.#isOn) return
    this.#isOn = isOn
    this.#way = new Set()
    const { session } = this
    if (isOn) {
      session.note('focus', true)
      wake(session.browserId)
      session.toAll('focus.start')
    } else {
      letRest(session.browserId)
      session.toAll('focus.end')
      // Last of all. Otherwise a document could read here that it is over before it hears that nobody sees it any more.
      session.note('focus', false)
    }
  }

  /** From the documents (in-page/focus.sys.mjs). */
  async hear(what, data, context) {
    // There is a new document in a frame.
    if (what === 'began') return this.#way.has(context.id) && this.#hold(context, true)
    // Something was pressed in a frame, and the documents around it do not know that the keyboard has gone there.
    if (what === 'taken' && context.parent) await this.session.ask(context.parent, 'focus.give', context.id).catch(() => {})
    // It may have `moved` from one of them to another.
    return this.settle(context)
  }

  #hold(context, isHeld) {
    this.session.inside(context)?.sendAsyncMessage('focus.hold', isHeld)
  }

  /** Finds the document that has the keyboard, and tells those that lead to it and those that do not do so any more. Each knows only its own
   * frames. `asked` hears it in any case. */
  async settle(asked) {
    const { session } = this
    const round = ++this.#round
    const way = new Set()
    for (let context = session.top; context; ) {
      way.add(context.id)
      const id = await session.ask(context, 'focus.frame').catch(() => null)
      if (round !== this.#round || session.isOver || !this.#isOn) return
      context = context.children.find(child => child.id === id)
    }
    const before = this.#way
    this.#way = way
    const changed = session.contexts.filter(context => context === asked || before.has(context.id) !== way.has(context.id))
    // Who loses it hears that first.
    for (const isHeld of [false, true]) for (const context of changed) if (way.has(context.id) === isHeld) this.#hold(context, isHeld)
  }
}
