/* Where the open pages stand: in our menu at the side, or in a strip at the top of the window. Firefox moves its
 * list of pages from one to the other as soon as the setting changes. What stands around the list is ours, and
 * what is needed in both places moves along. */

import { lastClosed, newWindow, privateWindow, reopen } from './commands.mjs'
import { allWindowsPart, entries } from './entries.mjs'
import { between } from './geometry.mjs'
import { openList, part } from './list.mjs'
import { icon, make, pictureButton, stay } from './make.mjs'
import { faceOf, followMe } from './people.mjs'
import { change, SETTINGS } from './setting-list.mjs'
import { KEYS_CHANGED, keysOf } from './shown-keys.mjs'
import { brand, text } from './texts.mjs'

const { PrivateBrowsingUtils } = ChromeUtils.importESModule('resource://gre/modules/PrivateBrowsingUtils.sys.mjs')

const { prefs } = Services
const root = document.documentElement
const isMac = Services.appinfo.OS === 'Darwin'

const LEAST = 200
const MOST = 420

const isAtSide = () => SETTINGS.pagesPlace.read() === 'side'

/** Firefox asks for its own side menu by this name and keeps the list of pages in it. Ours only holds that list. */
class PagesHolder extends HTMLElement {
  get expanded() {
    return this.hasAttribute('expanded')
  }
  set expanded(value) {
    this.toggleAttribute('expanded', Boolean(value))
  }
  requestUpdate() {}
  get updateComplete() {
    return Promise.resolve(true)
  }
}
customElements.define('sidebar-main', PagesHolder)

/* ---- How wide it is. Folded it shows only pictures. A small window has no room for more, and there the button
 * opens it for this window alone. Written on the window before anything is painted. */

const NARROW = 'custom.rail.narrow'
const WIDTH = 'custom.rail.width'
const small = matchMedia('(width < 800px)')
let isOpenAnyway = false

const isNarrow = () => (small.matches ? !isOpenAnyway : prefs.getBoolPref(NARROW, false))
const setWidth = width => root.style.setProperty('--rail-width', `${Math.round(width)}px`)

const followers = new Set()
function measure() {
  root.toggleAttribute('narrow', isNarrow())
  const width = prefs.getIntPref(WIDTH, 0)
  if (width) setWidth(between(width, LEAST, MOST))
  else root.style.removeProperty('--rail-width')
  for (const follow of followers) follow()
}
measure()
prefs.addObserver('custom.rail.', measure)
window.addEventListener('unload', () => prefs.removeObserver('custom.rail.', measure))
small.addEventListener('change', () => {
  isOpenAnyway = false
  measure()
})

function fold() {
  if (small.matches) {
    isOpenAnyway = !isOpenAnyway
    measure()
  } else prefs.setBoolPref(NARROW, !isNarrow())
}

/** Whoever wants more or less of the names pulls the edge. Two quick presses bring back how it was made. */
function buildEdge(side) {
  const edge = make('div', { id: 'rail-edge', on: { dblclick: () => prefs.clearUserPref(WIDTH) } })
  edge.addEventListener('pointerdown', ({ button, pointerId, clientX: from }) => {
    if (button) return
    const listen = new AbortController()
    const { signal } = listen
    const before = side.getBoundingClientRect().width
    let width
    edge.setPointerCapture(pointerId)
    edge.toggleAttribute('pulled', true)
    edge.addEventListener('pointermove', ({ clientX }) => setWidth((width = between(before + clientX - from, LEAST, MOST))), { signal })
    const stop = () => {
      listen.abort()
      edge.removeAttribute('pulled')
      if (width) prefs.setIntPref(WIDTH, Math.round(width))
    }
    for (const type of ['pointerup', 'pointercancel']) edge.addEventListener(type, stop, { signal })
  })
  return edge
}

/* ---- */

/** Opens the menu for somebody who has pressed its key, or closes it. */
export const pressMenu = () => [...document.querySelectorAll('.rail-brand')].find(one => one.checkVisibility())?.click()

/** Our name, with the menu behind it. Whoever is not alone here sees their own name and picture there. A private window says so in its
 * place. */
function brandButton(openMenu, properties = {}) {
  const isPrivate = PrivateBrowsingUtils.isWindowPrivate(window)
  const button = make('button', { type: 'button', className: 'rail-brand', title: text.menu, 'aria-haspopup': 'dialog', on: { click: openMenu }, ...properties })
  followMe(me => {
    const name = me?.name ?? brand
    button.ariaLabel = `${text.menu} ${name}`
    button.replaceChildren(
      me ? faceOf(me) : make('img', { src: 'chrome://branding/content/icon64.png', alt: '' }),
      make('strong', {}, ...(isPrivate ? [icon('eye-off'), text.privately] : [name])),
      icon('chevron-down'),
    )
  })
  return button
}

/** The list for the empty room around the pages: what opens something, all windows at once, and this place itself. */
function listOfRoom({ newPage, openSettings }) {
  const closed = lastClosed()
  const atSide = isAtSide()
  return [
    part({
      id: 'new',
      tiles: [
        { icon: 'plus', words: text.newPage, press: newPage },
        { icon: 'app-window', words: text.newWindow, press: newWindow },
        { icon: 'eye-off', words: text.privately, press: privateWindow },
      ],
      lines: [closed && { icon: 'undo-2', words: `${text.reopen}: ${closed}`, press: () => reopen() }],
    }),
    allWindowsPart(),
    part({
      id: 'place',
      lines: [
        { icon: atSide ? 'panel-top' : 'panel-left', words: atSide ? text.pagesToTop : text.pagesToSide, press: () => change(SETTINGS.pagesPlace, atSide ? 'top' : 'side') },
        atSide && { icon: isNarrow() ? 'chevrons-right' : 'chevrons-left', words: isNarrow() ? text.unfoldRail : text.foldRail, press: fold },
        { icon: 'settings', words: text.settings, press: () => openSettings() },
      ],
    }),
  ]
}

export function buildRail({ tools, openMenu, search, newPage, openSettings }) {
  const side = document.getElementById('sidebar-container')
  const strip = document.getElementById('TabsToolbar')

  const find = make(
    'button',
    { type: 'button', id: 'rail-search', title: text.searchHint, on: { click: search } },
    icon('search'),
    make('span', {}, text.search),
    make('kbd', {}, isMac ? '⌘K' : 'Ctrl K'),
  )
  // Somebody can have chosen others for it.
  const showKeys = () => (find.lastElementChild.textContent = keysOf('key_search'))
  Services.obs.addObserver(showKeys, KEYS_CHANGED)
  window.addEventListener('unload', () => Services.obs.removeObserver(showKeys, KEYS_CHANGED), { once: true })
  const heading = make('div', { className: 'rail-heading' }, make('h2', {}, text.pages), pictureButton('plus', text.newPage, newPage))
  const toolbar = make(
    'div',
    { className: 'rail-tools own strip-part', role: 'toolbar', 'aria-label': text.tools },
    ...tools.map(({ id, title, icon: picture, press }) => {
      const button = pictureButton(picture, title, press, { id: `open-${id}`, on: stay })
      button.append(make('span', { className: 'rail-word' }, title))
      return button
    }),
  )
  const folder = pictureButton('chevrons-left', text.foldRail, fold, { id: 'rail-fold' })
  const foot = make('footer', { className: 'rail-foot own' }, folder)

  side.prepend(make('header', { className: 'rail-head own' }, brandButton(openMenu, { id: 'rail-brand' }), find, heading))
  side.append(foot, buildEdge(side))
  strip.prepend(make('div', { className: 'strip-head own strip-part' }, brandButton(openMenu)))

  /** Firefox moves pages about by its own idea of how wide its side menu is. */
  const tellFirefox = async () => {
    await SidebarController.promiseInitialized
    if (isAtSide()) SidebarController._state.launcherExpanded = !isNarrow()
  }

  const settle = () => {
    if (isAtSide()) {
      foot.before(entries)
      foot.prepend(toolbar)
    } else strip.append(entries, toolbar)
    tellFirefox()
  }
  Services.obs.addObserver(settle, 'tabstrip-orientation-change')
  window.addEventListener('unload', () => Services.obs.removeObserver(settle, 'tabstrip-orientation-change'))
  settle()

  const followFold = () => {
    folder.replaceChildren(icon(isNarrow() ? 'chevrons-right' : 'chevrons-left'))
    folder.title = folder.ariaLabel = isNarrow() ? text.unfoldRail : text.foldRail
    tellFirefox()
  }
  followers.add(followFold)
  followFold()
  SidebarController.handleToolbarButtonClick = fold

  // This key opens the menu in every program.
  window.addEventListener(
    'keydown',
    event => {
      if (event.key !== 'F10' || event.shiftKey || event.ctrlKey || event.altKey) return
      event.preventDefault()
      pressMenu()
    },
    true,
  )

  // Pages and extensions have lists of their own. Everywhere else around them ours opens.
  side.removeAttribute('context')
  for (const place of [side, gNavToolbox]) {
    place.addEventListener(
      'contextmenu',
      event => {
        if (!event.target.closest('.tabbrowser-tab, .window-entry, .unified-extensions-item, #urlbar, #favourites-bar')) openList(event, listOfRoom({ newPage, openSettings }))
      },
      true,
    )
  }

  // On the whole screen (F11) the menu comes and goes together with the bars.
  const comeAndGo = (toolbox, topic, state) => {
    if (toolbox !== gNavToolbox) return
    root.toggleAttribute('alone', state === 'hidden')
    const target = FullScreen.getMouseTargetRect()
    if (state !== 'shown' || !target) return
    // They stay until the mouse is well inside the page.
    target.top = gNavToolbox.getBoundingClientRect().height + 50
    if (isAtSide()) target.left = side.getBoundingClientRect().width + 50
  }
  Services.obs.addObserver(comeAndGo, 'fullscreen-nav-toolbox')
  window.addEventListener('unload', () => Services.obs.removeObserver(comeAndGo, 'fullscreen-nav-toolbox'))
}
