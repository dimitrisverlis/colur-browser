/* The panel at the side, as extensions from the Chrome Web Store know it (chrome.sidePanel). In Chrome a tab can have a panel of its own, beside
 * the one for all tabs of a window, and the page in a panel goes on while another tab is in front: what Claude is doing runs in there. The engine
 * has a single place for all of this, and throws the page in it away as soon as something else is shown. So here the pages stay in that place, out
 * of sight, until somebody closes them or their tab. When a tab goes to another window, the page goes along.
 *
 * The place is a document of the engine (SidebarController, webext-panels.js). All extensions share it, also those that are not from the store.
 * What one of these shows there keeps its page too while a panel of ours stands in front of it. */

import { ExtensionParent } from 'resource://gre/modules/ExtensionParent.sys.mjs'
import { ExtensionUtils } from 'resource://gre/modules/ExtensionUtils.sys.mjs'
import { setTimeout } from 'resource://gre/modules/Timer.sys.mjs'
import { Drivers } from './driving/drivers.sys.mjs'

const { ExtensionError } = ExtensionUtils
/** The tabs and windows of the engine's own functions for extensions. */
const { tabTracker, windowTracker } = ExtensionParent.apiManager.global

/** Those that open their panel with their button. */
const BUTTONS = 'custom.webstore.panels'
const onButton = () => Services.prefs.getStringPref(BUTTONS, '').split(' ').filter(Boolean)

/** By these names the engine finds what is in front in the place. */
const FRONT = { stack: 'webext-panels-stack', browser: 'webext-panels-browser' }
/** And by this one we find all pages of ours in there. */
const MARK = 'webstore-panel'
const pagesIn = ({ SidebarController: place }) => [...(place.browser.contentDocument?.getElementsByClassName(MARK) ?? [])]
/** The small windows that pages and extensions open have no such place. */
const hasPlace = ({ SidebarController: place }) => !place.inSingleTabWindow

/** The id of an extension → its WebstorePanel. */
const panels = new Map()
/** The engine has another name for the panel of an extension. */
const panelNamed = (window, id) => panels.get(window.SidebarController.sidebars.get(id)?.extensionId)

/** What is open: a tab, or a window for all of its tabs without a panel of their own → { owner, panel, address, stack }. An owner has one panel at
 * a time, whichever extension it belongs to. `stack` is the element around the page. It is there from the first time that somebody sees it. */
const open = new WeakMap()
const windowOf = owner => owner.documentGlobal ?? owner
const ownersIn = window => [window, ...window.gBrowser.tabs]
const allWindows = () => [...windowTracker.browserWindows()].filter(window => window.gBrowser)

const isThere = ({ enabled, path }) => Boolean(enabled && path)

/** What has to stand at the side of a window now: what the tab in front has for itself, or else what is there for all of them. An extension can
 * have said that it has nothing for a tab, although its panel is open for the others. */
function wantedIn(window) {
  const tab = window.gBrowser.selectedTab
  const one = open.get(tab) ?? open.get(window)
  return one && isThere(one.panel.optionsOf(tab)) ? one : null
}

/** The page of a panel ends. */
function discard(one) {
  one.stack?.remove()
  one.stack = null
}

function forget(owner) {
  discard(open.get(owner))
  open.delete(owner)
}

function close(owner) {
  const panel = open.get(owner)?.panel
  if (!panel) return
  forget(owner)
  panel.tell('panel-closed', owner)
}

/** Whoever closes the place closes what the tab in front has, and what is there for all tabs. The panels of other tabs stay. */
function closeIn(window) {
  close(window.gBrowser.selectedTab)
  close(window)
}

/* ---- What stands there without being ours */

/** The panel of an extension that is not from the store is there for all tabs. While one of ours takes its place, for example for a single tab, it is
 * covered, and comes back as it was: a window → { id, address, stack }. `id` is the engine's name for it, `address` what the engine has loaded
 * there, and `stack` the element around its page, as soon as that waits out of sight. */
const covered = new WeakMap()

/** What the engine would load for this panel now. Its page can have gone on to another address by itself. */
function addressOf(window, id) {
  const policy = WebExtensionPolicy.getByID(window.SidebarController.sidebars.get(id)?.extensionId)
  return ExtensionParent.apiManager.global.sidebarActionFor(policy?.extension)?.panel
}

function cover(window, id) {
  if (covered.get(window)?.id !== id) covered.set(window, { id, address: addressOf(window, id), stack: null })
}

/** It is closed for good. */
function endCovered(window) {
  discard(covered.get(window) ?? {})
  covered.delete(window)
}

/** Its page is in front again. False when there is none that could come back: then the engine loads it. */
function comeBack(window, id) {
  const one = covered.get(window)
  if (one?.id !== id) return false
  covered.delete(window)
  // The extension can want another page there meanwhile.
  if (one.address !== addressOf(window, id)) discard(one)
  if (one.stack) bringForward(one.stack)
  return Boolean(one.stack)
}

/** A page can close itself, and it can stop. For the engine that always means the one in front. */
function hearCovered(event) {
  const { currentTarget: stack, type } = event
  const window = stack.documentGlobal.browsingContext.topChromeWindow
  const one = covered.get(window)
  if (one?.stack !== stack) return
  event.stopPropagation()
  if (type === 'DOMWindowClose') endCovered(window)
  else discard(one)
}

/* ---- The place in a window */

/** While something here opens and closes the place, no person has done it. */
let isQuiet = false
function quietly(work) {
  isQuiet = true
  try {
    work()
  } finally {
    isQuiet = false
  }
}

/** Out of sight a page goes on like one in a tab behind others. */
function setSeen(stack, isSeen) {
  const browser = stack.querySelector('browser')
  Object.assign(stack, { hidden: !isSeen, id: isSeen ? FRONT.stack : '' })
  Object.assign(browser, { docShellIsActive: isSeen, id: isSeen ? FRONT.browser : '' })
}
function bringForward(stack) {
  setSeen(stack, true)
  stack.documentGlobal.updatePosition()
}

/** Whatever is in front makes way for something else. */
function putAside(window) {
  const stack = window.SidebarController.browser.contentDocument?.getElementById(FRONT.stack)
  if (!stack) return
  if (!stack.classList.contains(MARK)) {
    // The person has opened something else in the place of this one, and has not only gone to another tab.
    if (!covered.has(window)) return void stack.remove()
    covered.get(window).stack = stack
    for (const type of ['DOMWindowClose', 'oop-browser-crashed']) stack.addEventListener(type, hearCovered, true)
  }
  setSeen(stack, false)
}

const guarded = new WeakSet()
/** Changes three things that the engine does with the place, for as long as the window is there. */
function guard(window) {
  const { SidebarController: place } = window
  if (guarded.has(place)) return
  guarded.add(place)
  const { _loadSidebarExtension: load, hide, removeExtension } = place

  // It loads the page of an extension a moment after the panel was opened. Something else can stand there by then.
  place._loadSidebarExtension = function (id) {
    if (this.currentID === id && !comeBack(window, id)) load.call(this, id)
  }

  // An extension that goes, or gets a new version, takes only its own panel along. Nobody has closed what waits behind it.
  place.removeExtension = function (id) {
    if (covered.get(window)?.id === id) discard(covered.get(window))
    quietly(() => removeExtension.call(this, id))
  }

  // When it closes the place it also empties it. As long as pages go on in there out of sight, it only gets to hide it.
  place.hide = function (...how) {
    if (this.isOpen && !isQuiet) {
      closeIn(window)
      endCovered(window)
    }
    const pages = pagesIn(window)
    if (!pages.length && !covered.has(window)) return hide.apply(this, how)
    const { browser } = this
    // The engine tells this one to empty itself, and nothing happens.
    this._browser = { contentWindow: browser.contentWindow, docShell: null, setAttribute() {} }
    try {
      return hide.apply(this, how)
    } finally {
      this._browser = browser
      for (const stack of pages) stack.querySelector('browser').docShellIsActive = false
    }
  }
}

/** Puts the page that is wanted into the place, and loads it if it is not there yet. */
function put(window) {
  const { SidebarController: place } = window
  const one = wantedIn(window)
  const inner = place.browser.contentWindow
  // To open the place takes a moment, and meanwhile something else can have happened.
  if (!one || place.currentID !== one.panel.bar.id || !inner?.loadPanel) return
  const { panel, stack } = one
  const address = panel.addressFor(one.owner)
  const isRight = one.address === address && stack?.isConnected
  if (inner.document.getElementById(FRONT.stack) !== stack) putAside(window)
  if (isRight) return void (stack.ownerDocument === inner.document ? bringForward(stack) : bring(window, one))
  discard(one)
  inner.loadPanel(panel.extension.id, address, panel.bar.browserStyle)
  Object.assign(one, { address, stack: adopt(one, inner.document.getElementById(FRONT.stack)) })
}

/** From now on this element belongs to a panel. */
function adopt(one, stack) {
  stack.classList.add(MARK)
  // A page can close itself. The engine would close whatever is in front.
  const closed = event => {
    event.stopPropagation()
    const { owner } = one
    close(owner)
    arrange(windowOf(owner))
  }
  // One that has stopped is loaded anew when somebody turns to it: to its tab or to the button of the extension. Not at once, because it can stop
  // each time.
  const crashed = event => {
    event.stopPropagation()
    discard(one)
  }
  stack.addEventListener('DOMWindowClose', closed, true)
  stack.addEventListener('oop-browser-crashed', crashed, true)
  return stack
}

/* ---- A page goes along when its tab goes to another window */

/** An element and all that is around it, beginning with the window. */
const around = element => (element ? [...around(element.parentElement ?? element.documentGlobal.browsingContext.embedderElement), element] : [])

/** Takes a page out of one element and puts it into another, as the engine does with the pages of tabs, and says whether that has worked. The engine
 * only does it with what is drawn. So what is out of sight is there for this one step, and that is too short for the screen. */
function handOver(from, to) {
  const [theirs, ours] = [from, to].map(stack => stack.querySelector('browser'))
  const { browsingContext: page } = theirs
  // Its window can have closed.
  if (page && to.isConnected) {
    const all = [from, to].flatMap(around)
    const hidden = all.filter(one => one.hidden)
    for (const one of hidden) one.hidden = false
    // By this question the engine gets each of them ready. It changes the size of nothing, so the websites beside them do not notice.
    for (const one of all) void one.documentGlobal.getComputedStyle(one).display
    ours.swapDocShells(theirs)
    for (const one of hidden) one.hidden = true
  }
  from.remove()
  return Boolean(page) && ours.browsingContext === page
}

/** The window from which a tab comes can close in the next moment, and the place in the other one is perhaps not open yet. So the page waits there,
 * out of sight. */
function park(window, one) {
  const { stack: from } = one
  const to = window.document.importNode(from, true)
  to.style.position = 'fixed'
  window.document.body.append(to)
  one.stack = adopt(one, to)
  if (handOver(from, to)) setSeen(to, false)
  else discard(one)
}

/** Fetches the page of a panel into the place. */
async function bring(window, one) {
  const { address, panel, stack: from } = one
  const inner = window.SidebarController.browser.contentWindow
  const isReady = inner.getBrowser({ browserStyle: panel.bar.browserStyle, extension: panel.extension, uri: address, viewType: 'sidebar' })
  const to = adopt(one, inner.document.getElementById(FRONT.stack))
  one.stack = to
  await isReady
  const isHere = handOver(from, to)
  // Somebody can have closed it meanwhile.
  if (one.stack !== to) return
  if (isHere) return void setSeen(to, true)
  discard(one)
  put(window)
}

/** In a new window the engine first brings the place back as it was before. Until then nothing here touches it. */
const ready = new WeakSet()

/** Shows at the side of a window what has to be there now. When somebody has just asked for it, the keyboard may go along (side-panel.mjs). */
function arrange(window, isAsked = false) {
  if (!ready.has(window)) return
  const { SidebarController: place } = window
  const { currentID: now } = place
  const wanted = wantedIn(window)?.panel.bar.id
  const isOurs = Boolean(panelNamed(window, now))
  quietly(() => {
    if (wanted && now && !isOurs) cover(window, now)
    if (wanted && isAsked) return void place.show(wanted)
    if (wanted) return void (wanted === now ? put(window) : place.showInitially(wanted))
    if (now && !isOurs) return
    const { id } = covered.get(window) ?? {}
    if (place.sidebars.has(id)) {
      putAside(window)
      place.showInitially(id)
    } else {
      endCovered(window)
      place.hide()
    }
  })
}

/** The place shows a panel of ours, and nobody here has opened it. */
function take(window, panel) {
  const tab = window.gBrowser.selectedTab
  if (wantedIn(window)?.panel !== panel && isThere(panel.optionsOf(tab))) panel.mark(window, tab)
}

/** Somebody opens or closes the place in another way, for example with the cross above it, or for another extension. */
function hear({ currentTarget, detail }) {
  const window = currentTarget.documentGlobal
  if (isQuiet || !ready.has(window)) return
  const id = detail?.viewId
  // An extension can have another page for each tab. Then the engine opens what is open once more.
  if (id && id === window.SidebarController.currentID) return
  // Whoever asks for what is covered gets it back as it was (comeBack).
  if (covered.get(window)?.id !== id) endCovered(window)
  const panel = panelNamed(window, id)
  if (!panel) return closeIn(window)
  take(window, panel)
  // The engine is still at it. If there is nothing to show, it closes again.
  setTimeout(arrange, 0, window)
}

const boxEvents = (window, work) => ['sidebar-show', 'sidebar-hide'].forEach(type => window.document.getElementById('sidebar-box')?.[work](type, hear))
async function listen(window) {
  boxEvents(window, 'addEventListener')
  const { SidebarController: place } = window
  await place.promiseInitialized
  if (window.closed || !panels.size) return
  guard(window)
  ready.add(window)
  const panel = panelNamed(window, place.currentID)
  if (panel) take(window, panel)
  arrange(window)
}
function leave(window) {
  boxEvents(window, 'removeEventListener')
  ready.delete(window)
}

/* ---- The panel of one extension */

export class WebstorePanel {
  static onButton = onButton
  static setOnButton = (id, yes) => Services.prefs.setStringPref(BUTTONS, [...onButton().filter(one => one !== id), ...(yes ? [id] : [])].join(' '))

  /** `api` is the part of the extension that asks (webstore-parent.js), `bar` and `button` are what the engine has for its panel and its button. */
  constructor(api, bar, button) {
    const { extension } = api
    // What it shows for all tabs, and what for single ones: { path, enabled }.
    Object.assign(this, { api, bar, extension, all: { path: extension.manifest.webstore.side_panel?.default_path, enabled: true }, own: new WeakMap() })

    if (!panels.size) {
      windowTracker.addOpenListener(listen)
      for (const window of allWindows()) listen(window)
    }
    panels.set(extension.id, this)
    tabTracker.on('tab-adopted', this.#move)
    tabTracker.on('tab-removed', this.#remove)

    // The engine writes down for each window how the page of an extension comes into the place. It knows only one page.
    const { createMenuItem, updateWindow } = bar
    const takeOver = window => {
      const entry = window.SidebarController.sidebars.get(bar.id)
      if (entry) entry.onload = () => put(window)
    }
    bar.createMenuItem = (window, ...how) => {
      createMenuItem.call(bar, window, ...how)
      takeOver(window)
    }
    allWindows().forEach(takeOver)
    // It calls this whenever another tab comes to the front.
    bar.updateWindow = window => {
      if (!extension.canAccessWindow(window)) return
      updateWindow.call(bar, window)
      arrange(window)
    }
    if (button) this.#takeButton(button)
  }

  shutdown() {
    tabTracker.off('tab-adopted', this.#move)
    tabTracker.off('tab-removed', this.#remove)
    for (const window of allWindows()) {
      ownersIn(window).filter(this.#has).forEach(forget)
      // The engine takes this extension out of the place by itself. Another one can have something to show there.
      if (wantedIn(window) || covered.has(window)) arrange(window)
    }
    panels.delete(this.extension.id)
    if (panels.size) return
    windowTracker.removeOpenListener(listen)
    for (const window of allWindows()) leave(window)
  }

  /** A press on the button of the extension opens and closes the panel, for those that want this. */
  #takeButton(button) {
    const { getPopupUrl, triggerClickOrPopup } = button
    const isMeant = tab => onButton().includes(this.extension.id) && isThere(this.optionsOf(tab)) && hasPlace(tab.documentGlobal)
    button.getPopupUrl = (tab, ...how) => (isMeant(tab) ? undefined : getPopupUrl.call(button, tab, ...how))
    button.triggerClickOrPopup = (tab, how) => {
      if (!isMeant(tab)) return triggerClickOrPopup.call(button, tab, how)
      if (!button.isShownForTab(tab)) return
      this.extension.tabManager.addActiveTabPermission(tab)
      const window = tab.documentGlobal
      const isOpen = wantedIn(window)?.panel === this
      if (isOpen) closeIn(window)
      else this.mark(window, tab)
      arrange(window, !isOpen)
    }
  }

  /** A tab that goes to another window takes its panel along. */
  #move = (type, now, before) => {
    if (this.own.has(before)) this.own.set(now, this.own.get(before))
    if (!this.#has(before)) return
    const window = now.documentGlobal
    const one = Object.assign(open.get(before), { owner: now })
    open.set(now, one)
    open.delete(before)
    // A new window cannot take anything yet. The other one stays open then, because only a tab that is not alone gets a window of its own.
    if (one.stack && window.browserDOMWindow) park(window, one)
    arrange(window)
  }

  #remove = (type, { nativeTab }) => this.#has(nativeTab) && forget(nativeTab)

  #has = owner => open.get(owner)?.panel === this

  optionsOf = owner => this.own.get(owner) ?? this.all
  addressFor = owner => this.extension.baseURI.resolve(this.optionsOf(owner).path)

  tell(what, owner) {
    const window = windowOf(owner)
    const tab = owner === window ? {} : { tabId: tabTracker.getId(owner) }
    this.api.emit(what, { windowId: windowTracker.getId(window), path: this.optionsOf(owner).path, ...tab })
  }

  /** It is open from now on: for a tab, if it has something for this one alone, or else for the whole window. */
  mark(window, tab) {
    const own = this.own.get(tab)
    const owner = own && isThere(own) ? tab : window
    if (this.#has(owner)) return
    close(owner)
    open.set(owner, { owner, panel: this })
    this.tell('panel-opened', owner)
  }

  /** A tab by its number. Of one in a private window an extension hears nothing if it may not be there. */
  #tabOf(id) {
    const tab = id == null ? null : tabTracker.getTab(id)
    if (tab && !this.extension.canAccessWindow(tab.documentGlobal)) throw new ExtensionError(`Invalid tab ID: ${id}`)
    return tab
  }

  /** The tab and the window that somebody means. */
  #meant({ tabId, windowId }, context) {
    if (tabId == null && windowId == null) throw new ExtensionError('At least one of `tabId` and `windowId` must be provided')
    const tab = this.#tabOf(tabId)
    const window = windowId == null ? tab.documentGlobal : windowTracker.getWindow(windowId, context)
    if (tab && tab.documentGlobal !== window) throw new ExtensionError('The specified tab does not belong to the specified window.')
    return { tab, window }
  }

  /* ---- What the extension can ask for */

  set({ tabId, path, enabled }) {
    const { extension } = this
    const tab = this.#tabOf(tabId)
    if (path != null && !extension.baseURI.resolve(path).startsWith(extension.baseURL)) throw new ExtensionError(`Not a page of this extension: ${path}`)
    const options = { ...this.optionsOf(tab), ...(path == null ? {} : { path }), ...(enabled == null ? {} : { enabled }) }
    const windows = tab ? [tab.documentGlobal] : allWindows().filter(window => extension.canAccessWindow(window))
    const owners = (tab ? [tab] : windows).filter(this.#has)
    // One that is turned off does not come back by itself when it is turned on again.
    if (!options.enabled) for (const owner of owners) close(owner)
    if (tab) this.own.set(tab, options)
    else this.all = options
    // Another page takes the place of the one that is there, also out of sight.
    for (const one of owners.map(owner => open.get(owner))) if (one?.stack && one.address !== this.addressFor(one.owner)) discard(one)
    for (const window of windows) arrange(window)
  }

  get({ tabId }) {
    const own = this.own.get(this.#tabOf(tabId))
    return own ? { ...own, tabId } : this.all
  }

  show(where, context) {
    const { tab, window } = this.#meant(where, context)
    if (!this.api.isPressed) throw new ExtensionError('`sidePanel.open()` may only be called in response to a user gesture.')
    const canOpen = hasPlace(window) && isThere(this.optionsOf(tab))
    if (!canOpen) throw new ExtensionError(`No active side panel for ${tab ? `tabId: ${where.tabId}` : `windowId: ${where.windowId}`}`)
    Drivers.opens(this.extension.id)
    this.mark(window, tab)
    arrange(window, wantedIn(window)?.panel === this)
  }

  hide(where, context) {
    const { tab, window } = this.#meant(where, context)
    if (tab && !this.#has(tab) && this.#has(window)) throw new ExtensionError(`No active side panel for tabId: ${where.tabId}`)
    if (this.#has(tab ?? window)) close(tab ?? window)
    arrange(window)
  }
}
