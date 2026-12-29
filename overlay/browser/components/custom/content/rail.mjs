/* What stands around the open pages: our name with the menu behind it, the search, the tools, and how wide the column with the pages is. Firefox
 * moves its list of pages to the side or to the top as soon as the setting changes. Where each of these parts is then says the description of the
 * window (layout.mjs, edges.mjs). */

import { words as arranging } from './arrange-words.mjs'
import { lastClosed, newWindow, privateWindow, reopen } from './commands.mjs'
import { AT_LEFT } from './edges.mjs'
import { allWindowsPart, entries } from './entries.mjs'
import { between } from './geometry.mjs'
import { openList, part } from './list.mjs'
import { icon, make, pictureButton, stay } from './make.mjs'
import { addPart } from './parts.mjs'
import { faceOf, followMe } from './people.mjs'
import { arrangeByHand, canArrange } from './setting-arrange.mjs'
import { change, SETTINGS, settingWords } from './setting-list.mjs'
import { KEYS_CHANGED, keysOf } from './shown-keys.mjs'
import { brand, text } from './texts.mjs'

const { PrivateBrowsingUtils } = ChromeUtils.importESModule('resource://gre/modules/PrivateBrowsingUtils.sys.mjs')

const { prefs } = Services
const root = document.documentElement
const isMac = Services.appinfo.OS === 'Darwin'

const LEAST = 200
const MOST = 420

const isAtSide = () => SETTINGS.pagesPlace.read() !== 'top'
const isAtRight = () => !prefs.getBoolPref(AT_LEFT, true)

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
export const WIDTH = 'custom.rail.width'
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
    // At the right it gets wider the other way round.
    const way = isAtRight() ? -1 : 1
    edge.setPointerCapture(pointerId)
    edge.toggleAttribute('pulled', true)
    edge.addEventListener('pointermove', ({ clientX }) => setWidth((width = between(before + way * (clientX - from), LEAST, MOST))), { signal })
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

/** Opens the menu for somebody who has pressed its key, or closes it. Also when somebody has put its button away (popup.mjs). */
export const pressMenu = () => document.getElementById('rail-brand').click()

/** Our name, with the menu behind it. Whoever is not alone here sees their own name and picture there. A private window says so in its
 * place. */
function brandButton(openMenu) {
  const isPrivate = PrivateBrowsingUtils.isWindowPrivate(window)
  const button = make('button', { type: 'button', id: 'rail-brand', className: 'rail-brand', title: text.menu, 'aria-haspopup': 'dialog', on: { click: openMenu } })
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
      list: 'room',
      tiles: [
        { icon: 'plus', words: text.newPage, press: newPage },
        { icon: 'app-window', words: text.newWindow, press: newWindow },
        { icon: 'eye-off', words: text.privately, press: privateWindow },
      ],
      lines: [closed && { id: 'reopen', icon: 'undo-2', words: `${text.reopen}: ${closed}`, press: () => reopen() }],
    }),
    allWindowsPart(),
    part({
      id: 'place',
      list: 'room',
      lines: [
        { id: 'pagesPlace', icon: atSide ? 'panel-top' : 'panel-left', words: atSide ? text.pagesToTop : text.pagesToSide, press: () => change(SETTINGS.pagesPlace, atSide ? 'top' : isAtRight() ? 'right' : 'side') },
        atSide && { id: 'fold', icon: foldPicture(), words: isNarrow() ? text.unfoldRail : text.foldRail, press: fold },
        canArrange() && { id: 'onlyPage', icon: 'maximize', words: settingWords.onlyPage.title, checked: SETTINGS.onlyPage.read(), press: () => change(SETTINGS.onlyPage, !SETTINGS.onlyPage.read()) },
        canArrange() && { id: 'arrange', icon: 'layout-grid', words: arranging.open, press: arrangeByHand },
        { id: 'settings', icon: 'settings', words: text.settings, press: () => openSettings() },
      ],
    }),
  ]
}

/** It points to where the column goes. */
const foldPicture = () => (isNarrow() === isAtRight() ? 'chevrons-left' : 'chevrons-right')

export function buildRail({ tools, openMenu, search, newPage, openSettings }) {
  const side = document.getElementById('sidebar-container')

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
  const folder = pictureButton('chevrons-left', text.foldRail, fold, { id: 'rail-fold' })

  addPart('menu', brandButton(openMenu))
  addPart('search', find)
  addPart('windows', entries)
  addPart('fold', folder)
  for (const { id, title, icon: picture, press } of tools) {
    const button = addPart(id, pictureButton(picture, title, press, { id: `open-${id}`, className: 'glass-control tool', on: stay }))
    button.append(make('span', { className: 'rail-word' }, title))
  }
  // It goes wherever the pages go.
  side.prepend(make('div', { className: 'rail-heading own' }, make('h2', {}, text.pages), pictureButton('plus', text.newPage, newPage)))
  side.append(buildEdge(side))

  /** Firefox moves pages about by its own idea of how wide its side menu is. */
  const tellFirefox = async () => {
    await SidebarController.promiseInitialized
    if (isAtSide()) SidebarController._state.launcherExpanded = !isNarrow()
  }

  const followFold = () => {
    folder.replaceChildren(icon(foldPicture()))
    folder.title = folder.ariaLabel = isNarrow() ? text.unfoldRail : text.foldRail
    tellFirefox()
  }
  followers.add(followFold)
  followFold()
  Services.obs.addObserver(followFold, 'tabstrip-orientation-change')
  prefs.addObserver(AT_LEFT, followFold)
  window.addEventListener('unload', () => {
    Services.obs.removeObserver(followFold, 'tabstrip-orientation-change')
    prefs.removeObserver(AT_LEFT, followFold)
  })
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
  document.addEventListener(
    'contextmenu',
    event => {
      const { target } = event
      if (!target.closest?.('[data-edge], #navigator-toolbox') || target.closest('.tabbrowser-tab, .window-entry, .unified-extensions-item, #urlbar, #favourites-bar, .kept-item')) return
      openList(event, listOfRoom({ newPage, openSettings }))
    },
    true,
  )

  // On the whole screen (F11) the menu comes and goes together with the bars.
  const comeAndGo = (toolbox, topic, state) => {
    if (toolbox !== gNavToolbox) return
    root.toggleAttribute('alone', state === 'hidden')
    const target = FullScreen.getMouseTargetRect()
    if (state !== 'shown' || !target) return
    // They stay until the mouse is well inside the page.
    target.top = gNavToolbox.getBoundingClientRect().height + 50
    const { innerWidth, innerHeight } = window
    for (const { dataset, offsetWidth, offsetHeight } of document.querySelectorAll('#browser > [data-edge], #edge-bottom')) {
      if (dataset.edge === 'left' && offsetWidth) target.left = offsetWidth + 50
      if (dataset.edge === 'right' && offsetWidth) target.right = innerWidth - offsetWidth - 50
      if (dataset.edge === 'bottom' && offsetHeight) target.bottom = innerHeight - offsetHeight - 50
    }
  }
  Services.obs.addObserver(comeAndGo, 'fullscreen-nav-toolbox')
  window.addEventListener('unload', () => Services.obs.removeObserver(comeAndGo, 'fullscreen-nav-toolbox'))
}
