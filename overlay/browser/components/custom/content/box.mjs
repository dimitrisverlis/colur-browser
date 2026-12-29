/* One box for everything: addresses, searches, open pages, history and our own settings. The field and
 * the search behind it are Firefox's, with all they know about addresses. What people see is ours: the
 * box opens large in the middle, only when it is needed, with our own list under it. On the home page
 * it lies in the page's own field and waits there for the first letter. */

import { buildList } from './box-list.mjs'
import { homeField, isHome } from './home.mjs'
import { isOwnHome } from './home-parts.mjs'
import { text } from './texts.mjs'

const root = document.documentElement

/** 'new' is the box on a page that has only just opened, 'here' on any other one. 'home' is the box at rest on the home page. */
const state = () => root.getAttribute('box')

/** The page that somebody has just opened. The box waits until it has said where its field is, or it would jump there. */
let fresh = null
/** Longer than this nobody waits for the box. */
const LATEST = 700

/** Whoever has put the field far down on their home page still finds room below the box for what it shows. So far down it lies then at most, as a part of
 * the height of the window. */
const LOWEST = 0.4

/** Over the field of the home page, or in the middle without one. */
function lay(field) {
  const { style } = gURLBar
  if (field) {
    const { left, width, zoom } = field
    const top = isOwnHome() && state() !== 'home' ? Math.min(field.top, innerHeight * LOWEST) : field.top
    // The line around the window takes a little room before everything in it.
    const edge = parseFloat(getComputedStyle(document.body).borderTopWidth)
    style.setProperty('--box-top', `${(top - edge) / zoom}px`)
    style.setProperty('--box-middle', `${(left - edge + width / 2) / zoom}px`)
    style.setProperty('--box-width', `${width / zoom}px`)
    style.setProperty('zoom', zoom)
  } else {
    for (const name of ['--box-top', '--box-middle', '--box-width', 'zoom']) style.removeProperty(name)
  }
}

/** With `isNew` it starts empty, on a page that has only just opened. */
export function openBox({ isNew = false, words = '' } = {}) {
  fresh = null
  // In the small windows that pages open, Firefox locks its address field.
  if (gURLBar.readOnly) gURLBar.readOnly = false
  root.setAttribute('box', isNew ? 'new' : 'here')
  lay(homeField())
  gURLBar.focus()
  if (isNew || words) gURLBar.value = words
  // All of it, from its end to its beginning. The field shows where the selection ends, and of a long
  // address the beginning is what counts: it says whose page this is.
  else gURLBar.inputField.setSelectionRange(0, gURLBar.value.length, 'backward')
  gURLBar.startQuery({ searchString: words, event: new CustomEvent('command') })
}

let list

export function closeBox() {
  if (!state()) return
  root.removeAttribute('box')
  list.clear()
  // What was typed and not used is forgotten, so the bar always tells the truth about the page.
  gURLBar.handleRevert()
}

/** On the home page: shows the box as soon as it has the keyboard, and follows the page when it moves. */
export function restBox() {
  const field = gURLBar.focused ? homeField() : null
  if (!field) {
    if (state() === 'home') closeBox()
    return
  }
  if (fresh === gBrowser.selectedBrowser) {
    openBox({ isNew: true })
    return
  }
  if (!state()) root.setAttribute('box', 'home')
  lay(field)
}

/** Whoever opens another page gets the box on it at once, whichever way they did it. The page of an extension that stands in the place of
 * ours has its own things to do. */
function followNew() {
  const TOPIC = 'browser-open-newtab-start'
  const opened = async ({ wrappedJSObject: made }) => {
    const browser = await made
    if (browser?.documentGlobal !== window || browser !== gBrowser.selectedBrowser || BROWSER_NEW_TAB_URL.startsWith('moz-extension:')) return
    // Whoever is writing already has it.
    if (gURLBar.value) return
    // It can have been open over the page before.
    closeBox()
    fresh = browser
    setTimeout(() => fresh === browser && browser === gBrowser.selectedBrowser && gURLBar.focused && openBox({ isNew: true }), LATEST)
    restBox()
  }
  Services.obs.addObserver(opened, TOPIC)
  window.addEventListener('unload', () => Services.obs.removeObserver(opened, TOPIC), { once: true })
}

/** Closes the box, and the keyboard goes back to the page. */
function putDown() {
  closeBox()
  gBrowser.selectedBrowser.focus()
}

/** The panel at the side, if there is one that can take the keyboard. */
const panel = () => (SidebarController.isOpen ? SidebarController.browser.contentDocument?.getElementById('webext-panels-browser') : null)
const enterPanel = () => {
  closeBox()
  panel().focus()
}

/** From the page to the address, to the panel, and to the page again, or the other way round. */
function goAround(isBack) {
  const isInPanel = document.getElementById('sidebar-box').contains(document.activeElement)
  const round = [putDown, openBox, ...(panel() ? [enterPanel] : [])]
  const now = gURLBar.focused ? 1 : isInPanel && panel() ? 2 : 0
  round.at((now + (isBack ? -1 : 1)) % round.length)()
}

/** `commands()` gives the things of ours that can be found by their name. */
export function buildBox({ commands }) {
  list = buildList({ commands, close: putDown })
  gURLBar.append(list.element, list.foot)
  gURLBar.controller.addListener({ onQueryStarted: list.start, onQueryResults: list.show })

  // Firefox lifts its address field above everything else in the window. Up there the glass cannot see
  // the page behind it, so ours stays inside the window like everything else.
  gURLBar.removeAttribute('popover')
  gURLBar.showPopover = () => {}

  const { inputField } = gURLBar
  gURLBar._setPlaceholder = () => {
    inputField.removeAttribute('data-l10n-id')
    inputField.placeholder = text.question
  }
  gURLBar._setPlaceholder()

  const where = gURLBar._whereToOpen
  gURLBar._whereToOpen = function (event) {
    const place = where.call(this, event)
    if (place !== 'current') return place
    // Ctrl and Enter make a whole address out of a word. With Shift too it opens in a window of its own, as in Chrome.
    return event?.key === 'Enter' && event.ctrlKey && event.shiftKey ? 'window' : place
  }

  // Firefox puts the cursor in the field on a new page. The box opens once somebody types.
  inputField.addEventListener('input', () => {
    if (state() === 'new' || state() === 'here') return
    fresh = null
    root.setAttribute('box', 'here')
    lay(homeField())
  })
  inputField.addEventListener('focus', restBox)
  inputField.addEventListener('blur', () => {
    // Another program came to the front: the box waits with the words in it.
    if (Services.focus.activeWindow === window) setTimeout(() => gURLBar.focused || closeBox())
  })
  gBrowser.tabContainer.addEventListener('TabSelect', ({ detail: { previousTab } }) => {
    fresh = null
    if (state() === 'home') closeBox()
    // What was typed and not used does not wait on the page that was left.
    else if (state()) previousTab.linkedBrowser.userTypedValue = null
    restBox()
  })

  // Firefox remembers for every page whether the keyboard was in its address field. On all but the home page nobody
  // would see that it is there again.
  const { _adjustFocusAfterTabSwitch: giveBack } = gBrowser
  gBrowser._adjustFocusAfterTabSwitch = function (tab) {
    const { linkedBrowser: browser } = tab
    if (!tab.isEmpty && !isHome(browser)) gURLBar.getBrowserState(browser).urlbarFocused = false
    giveBack.call(this, tab)
  }

  // Nobody can see this field while the box is closed, so the keyboard does not stop there. F6 leads to the address in
  // every browser, and here it opens the box. The panel at the side is a window of its own, and its keys come through here too.
  inputField.tabIndex = -1
  root.setAttribute('retargetdocumentfocus', 'page-name')
  window.addEventListener(
    'keydown',
    event => {
      if (event.key !== 'F6' || event.ctrlKey || event.altKey || event.metaKey) return
      event.preventDefault()
      goAround(event.shiftKey)
    },
    true,
  )
  inputField.addEventListener(
    'keydown',
    event => {
      if (!state() || event.isComposing) return
      const isEscape = event.key === 'Escape'
      // At rest the list is closed. An arrow opens it.
      if (state() === 'home' && !isEscape) {
        if (event.key === 'ArrowDown') openBox()
        return
      }
      if (!isEscape && !list.key(event)) return
      event.preventDefault()
      event.stopImmediatePropagation()
      if (isEscape) putDown()
    },
    true,
  )

  window.openLocation = () => openBox()
  followNew()
}
