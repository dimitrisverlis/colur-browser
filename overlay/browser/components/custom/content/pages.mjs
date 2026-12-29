/* Pages as windows. A page can leave its place and lie over another one, or take one half of the space
 * while another page has the other half. It stays the same page, only its place changes.
 *
 * For Firefox one page is always the one in use. Here that is the page that has the keyboard, in a
 * window or not, so its shortcuts and commands reach the right page by themselves.
 *
 * Its entry in the list of pages is also the place where its window goes when it is put away. */

import { has } from './features.mjs'
import { area, beside, control, edges, Floating, prepare, showActive, showLanding, topmost } from './floating.mjs'
import { firstPlace, fit, pageSize, snapRect, snapZone } from './geometry.mjs'
import { isKeptPage } from './kept-pages.mjs'
import { make, pictureButton, stay } from './make.mjs'
import { text } from './texts.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { Session: 'resource://custom/driving/session.sys.mjs' })

const GLOBE = import.meta.resolve('./icons/globe.svg')
const DRAGGED = 'application/x-moz-tabbrowser-tab'

const pages = new Map()
/** The page that fills the space under the windows, or what they leave of it. */
let behind = null

const panelOf = tab => document.getElementById(tab.linkedPanel)

/** The picture and the name of a page, for its title bar. */
function nameplate() {
  const picture = make('img', { alt: '', width: 16, height: 16 })
  const title = make('h2')
  const name = tab => {
    title.textContent = tab.label
    picture.src = tab.getAttribute('image') || GLOBE
  }
  return { parts: [picture, title], name }
}

class PageWindow extends Floating {
  constructor(tab) {
    super(panelOf(tab), firstPlace(pageSize(area()), area(), pages.size))
    this.tab = tab
    this.listed = tab
    const { parts, name } = nameplate()
    this.name = () => name(tab)
    const bar = make(
      'header',
      { className: 'glass-bar', on: stay },
      ...parts,
      control('minus', text.minimise, () => this.minimise(), 'glass-minimise'),
      control('square', text.shapes.full, () => this.fill()),
      control('x', text.closePage, () => gBrowser.removeTab(tab, { isUserTriggered: true }), 'glass-close'),
    )
    bar.addEventListener('dblclick', event => {
      if (!event.target.closest('button')) this.fill()
    })
    this.parts = make('div', { className: 'page-window-parts own' }, bar, ...edges())
    this.frame.classList.add('page-window')
    this.frame.append(this.parts)
    tab.setAttribute('floats', '')
    tab.undiscardable = true
    pages.set(tab, this)
    this.name()
  }

  /** To the front, and with the keyboard. */
  raise() {
    if (this.tab.selected) super.raise()
    else gBrowser.selectedTab = this.tab
    if (!this.frame.contains(document.activeElement)) this.tab.linkedBrowser.focus()
  }

  /** Its page is the one in use now. */
  lift() {
    this.bringBack()
    super.raise()
  }

  show({ focus = true } = {}) {
    if (focus) this.raise()
    else this.lift()
    update()
  }

  changed() {
    this.tab.toggleAttribute('away', this.away)
  }

  setZone(zone, share) {
    if (zone === 'full') this.fill()
    else super.setZone(zone, share)
  }

  async minimise() {
    await this.putAway()
    if (this.tab.selected) gBrowser.selectedTab = nextTo(this)
    update()
  }

  /** A page like all others again. */
  release() {
    const { frame, tab } = this
    pages.delete(tab)
    this.parts.remove()
    frame.classList.remove('page-window')
    for (const name of ['active', 'zone', 'away', 'returned']) frame.removeAttribute(name)
    for (const name of ['left', 'top', 'width', 'height', 'z-index']) frame.style.removeProperty(name)
    for (const name of ['floats', 'away']) tab.removeAttribute(name)
    tab.undiscardable = Boolean(lazy.Session.of(tab.linkedBrowser.browserId))
    this.leave()
  }

  /** And it takes the whole space. */
  fill() {
    this.release()
    setBehind(this.tab)
    gBrowser.selectedTab = this.tab
    update()
  }

  /** And it waits in the list, while the page behind stays in sight. */
  end() {
    this.release()
    if (this.tab.selected) gBrowser.selectedTab = behind
    update()
  }
}

/** The page that takes over when this window goes away. */
const nextTo = leaving => topmost(win => win instanceof PageWindow && win !== leaving)?.tab ?? behind

function setBehind(tab) {
  if (behind) panelOf(behind)?.classList.remove('page-behind')
  behind = tab
  panelOf(tab)?.classList.add('page-behind')
  rest?.name(tab)
}

/* ---- What is left of the space when a window fills one side: the page in it has a title bar as well */

let rest

function buildRest() {
  if (rest) return
  const { parts, name } = nameplate()
  const alone = () => {
    for (const win of beside()) {
      if (win instanceof PageWindow) win.release()
      else win.minimise()
    }
    gBrowser.selectedTab = behind
    behind.linkedBrowser.focus()
    update()
  }
  const bar = make(
    'header',
    { className: 'glass-bar', on: stay },
    ...parts,
    control('square', text.shapes.full, alone),
    control('x', text.closePage, () => gBrowser.removeTab(behind, { isUserTriggered: true }), 'glass-close'),
  )
  bar.addEventListener('pointerdown', ({ target }) => {
    if (target.closest('button')) return
    gBrowser.selectedTab = behind
    behind.linkedBrowser.focus()
  })
  bar.addEventListener('dblclick', ({ target }) => target.closest('button') || alone())
  const element = make('div', { id: 'rest' }, bar)
  prepare().prepend(element)
  rest = { name, showActive: () => element.toggleAttribute('active', Boolean(panelOf(behind)?.contains(document.activeElement))) }
  document.addEventListener('focusin', rest.showActive)
  document.addEventListener('focusout', () => setTimeout(rest.showActive))
}

/** The page used last among those that are no windows. One with a place of its own (kept-pages.mjs) is not in the list, but somebody can see it. */
const lastPage = (...not) =>
  [...gBrowser.visibleTabs, ...gBrowser.tabs.filter(isKeptPage)].filter(tab => !pages.has(tab) && !tab.closing && !not.includes(tab)).sort((a, b) => b.lastAccessed - a.lastAccessed)[0]

/* ---- Firefox lets every page rest except the one in use. These are all those that can be seen. */

const onScreen = () => {
  const windows = [...pages.values()].filter(win => !win.away).map(win => win.tab)
  if (!windows.length) return []
  return [...new Set([gBrowser.selectedTab, behind, ...windows])].filter(tab => tab?.linkedPanel && !tab.closing).map(tab => tab.linkedBrowser)
}

let awake = []
function update() {
  showActive()
  rest?.showActive()
  const now = onScreen()
  for (const browser of awake) {
    if (!now.includes(browser) && browser.isConnected) browser.docShellIsActive = gBrowser.shouldActivateDocShell(browser)
  }
  for (const browser of now) {
    browser.docShellIsActive = !document.hidden
    // Without this Windows lets its process rest, as if nobody looked at the page.
    const page = browser.frameLoader?.remoteTab
    if (page) page.priorityHint = !document.hidden
  }
  awake = now
}

/* ---- */

/** How a page is shown now: 'full', 'window', or the side that it fills. */
export function shapeOf(tab) {
  const win = pages.get(tab)
  return win ? (win.zone ?? 'window') : 'full'
}

/** Whether nobody would miss this page, if it were put to sleep. When it is the only one there, another one takes its place. Beside and under
 * windows there would be a hole. And one that an extension uses has work to do. */
export const canSleep = tab => !tab.hasAttribute('driven') && (!pages.size || (tab !== behind && !pages.has(tab)))

export function setShape(tab, shape, rect) {
  let win = pages.get(tab)
  if (shape === 'full') return win?.fill()
  if (!win) {
    buildRest()
    // Something has to be there under the window.
    const under = lastPage(tab) ?? gBrowser.addTrustedTab(BROWSER_NEW_TAB_URL, { skipAnimation: true })
    gBrowser.selectedTab = tab
    win = new PageWindow(tab)
    // Firefox loads a page that it only remembers from the last time as soon as somebody turns to it.
    gBrowser.selectedTab = under
  }
  gBrowser.selectedTab = tab
  win.setZone(shape === 'window' ? null : shape)
  if (rect) win.place(rect)
  tab.linkedBrowser.focus()
  update()
  return win
}

/** A button on every entry of the list makes its page a window, or a page like the others again. */
function addButton(tab) {
  const button = pictureButton('picture-in-picture-2', text.shapes.window, () => setShape(tab, pages.has(tab) ? 'full' : 'window'), { className: 'tab-window', tabindex: '-1' })
  for (const type of ['mousedown', 'click', 'dblclick']) button.addEventListener(type, event => event.stopPropagation())
  tab.querySelector('.tab-close-button').before(button)
}

/** A page that is dragged out of the list becomes a window where it is dropped. Over the window with the favourites, and over those on the home
 * page, it is kept there instead (favourites.mjs). */
function takeDropped(space) {
  const isOverKept = part => Boolean(part?.closest?.('#bookmarks .glass-body, #favourites-bar, .kept-part'))
  const tabOf = ({ dataTransfer, target }) => {
    if (isOverKept(target) || !has('windows')) return null
    const tab = dataTransfer.mozTypesAt(0)[0] === DRAGGED && dataTransfer.mozGetDataAt(DRAGGED, 0)
    return tab && tab.ownerDocument === document && tab.matches('.tabbrowser-tab') ? tab : null
  }
  const landing = event => {
    const { left, top } = space.getBoundingClientRect()
    const [x, y] = [event.clientX - left, event.clientY - top]
    const zone = snapZone(x, y, area())
    const size = pageSize(area())
    return { zone, rect: zone ? snapRect(zone, area()) : fit({ ...size, left: x - size.width / 2, top: y - 20 }, area()) }
  }
  const listen = (type, act) =>
    space.addEventListener(
      type,
      event => {
        const tab = tabOf(event)
        if (!tab) return
        event.preventDefault()
        event.stopPropagation()
        act(event, tab)
      },
      true,
    )
  listen('dragover', event => {
    prepare()
    event.dataTransfer.dropEffect = 'move'
    showLanding(landing(event).rect)
  })
  listen('drop', (event, tab) => {
    const { zone, rect } = landing(event)
    event.dataTransfer.dropEffect = 'move'
    showLanding(null)
    setShape(tab, zone ?? 'window', zone ? null : rect)
  })
  space.addEventListener('dragleave', event => {
    if ((!space.contains(event.relatedTarget) || isOverKept(event.relatedTarget)) && document.getElementById('glass-layer')) showLanding(null)
  })
}

export function buildPages() {
  const { tabContainer, tabpanels } = gBrowser
  behind = gBrowser.selectedTab
  Object.defineProperty(gBrowser, 'splitViewBrowsers', { configurable: true, get: onScreen })
  document.addEventListener('visibilitychange', update)

  for (const tab of gBrowser.tabs) addButton(tab)
  tabContainer.addEventListener('TabOpen', ({ target }) => addButton(target))
  tabContainer.addEventListener('TabAttrModified', ({ target: tab }) => {
    if (tab === behind) rest?.name(tab)
    else pages.get(tab)?.name()
  })

  tabContainer.addEventListener('TabSelect', ({ target: tab }) => {
    const win = pages.get(tab)
    if (win) win.lift()
    else setBehind(tab)
    update()
  })

  // A press on the entry of a window puts it away when it is in front, and brings it to the front when it is not.
  // Firefox turns to a page as soon as the mouse goes down, so how it was has to be seen before that.
  let wasInFront = false
  const windowOf = ({ button, target }) => (button === 0 ? pages.get(target.closest('.tabbrowser-tab')) : undefined)
  tabContainer.addEventListener('mousedown', event => (wasInFront = Boolean(windowOf(event)?.isInFront)), true)
  tabContainer.addEventListener('click', event => {
    const win = windowOf(event)
    const isPlain = !(event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
    if (!win || !isPlain || event.target.closest('.tab-close-button, .tab-audio-button')) return
    if (wasInFront) win.minimise()
    else win.show()
  })

  // Whoever clicks in a page that can be seen wants to use it.
  tabpanels.addEventListener(
    'focus',
    ({ target }) => {
      const panel = target.closest?.('.browserSidebarContainer')
      if (!pages.size || !panel || panel.id === gBrowser.selectedTab.linkedPanel) return
      const tab = [...pages.keys(), behind].find(one => one.linkedPanel === panel.id)
      if (tab) gBrowser.selectedTab = tab
    },
    true,
  )

  // When the page in use is closed, what was in sight stays there. Firefox would turn to the next one in the list.
  const { _findTabToBlurTo: neighbour } = gBrowser
  gBrowser._findTabToBlurTo = function (tab, without = []) {
    const win = pages.get(tab)
    const next = win ? nextTo(win) : tab === behind && pages.size ? (lastPage(tab, ...without) ?? nextTo(null)) : null
    return tab.selected && next && next !== tab && !next.closing && !without.includes(next) ? next : neighbour.call(this, tab, without)
  }

  tabContainer.addEventListener('TabClose', ({ target: tab }) => {
    // While others see this screen, Firefox turns to the other page only after this.
    if (tab.selected) gBrowser.setSuccessor(tab, gBrowser._findTabToBlurTo(tab))
    const win = pages.get(tab)
    if (win) {
      pages.delete(tab)
      win.leave()
    } else if (tab === behind && pages.size) {
      // Several pages can close in one go, so which one lies under the windows now is known only after that. Without
      // any, the last window fills the space.
      queueMicrotask(() => {
        if (behind !== tab || !pages.size) return
        const used = gBrowser.selectedTab
        const under = lastPage(tab)
        if (!under) (pages.get(used) ?? [...pages.values()][0]).fill()
        else if (used !== under) {
          gBrowser.selectedTab = under
          if (!used.closing) gBrowser.selectedTab = used
        }
      })
    }
    update()
  })

  takeDropped(document.getElementById('tabbrowser-tabbox'))
}
