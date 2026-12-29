/* Puts the window together as its description says (layout.mjs): which part stands at which edge, and in which line there.
 *
 * The engine has its own ideas about three things, and they stay where it looks for them. The edge with the open pages is always its own place for
 * them: #sidebar-container at the side, #TabsToolbar in a line. The bar above the page is always #nav-bar, also when nothing stands in it, because
 * the box opens out of there (box.mjs). All other edges are ours. */

import { allParts, EDGES, isBlock, isColumn, layoutFor, PAGES, pagesAt, whereIs, write } from './layout.mjs'
import { make } from './make.mjs'
import { addPart, move, partOf, putAway } from './parts.mjs'
import { isMac } from './shown-keys.mjs'
import { text } from './texts.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { AIWindow: 'moz-src:///browser/components/aiwindow/ui/modules/AIWindow.sys.mjs' })

const { prefs } = Services
const root = document.documentElement
const byId = id => document.getElementById(id)

/** Nothing for the usual one, the name of one that is ready, or a description. */
export const LAYOUT = 'custom.layout'
/** Whoever hears this with their own window has other parts or other room in it now. */
export const ARRANGED = 'custom-window-arranged'
/** The engine moves its list of pages when these change. */
export const AT_SIDE = 'sidebar.verticalTabs'
export const AT_LEFT = 'sidebar.position_start'
const EASY = 'custom.easy'
/** Everything around the page waits for the mouse, whatever the description says. */
export const ONLY = 'custom.layout.only'

/** Where the engine has the pages now. Whether a line of them stands above or below the page it does not know (layoutFor). */
const placeNow = () => (!prefs.getBoolPref(AT_SIDE) ? 'top' : prefs.getBoolPref(AT_LEFT, true) ? 'left' : 'right')
const chosen = () => prefs.getStringPref(LAYOUT, '')
/** One that a page has opened. */
const isSmall = !toolbar.visible

/** The buttons of the window stand there on a Mac, and on Linux where the system has them. */
const buttonsLeft = isMac || matchMedia('(-moz-gtk-csd-reversed-placement)').matches
root.toggleAttribute('buttons-left', buttonsLeft)

export const layoutNow = () => layoutFor({ chosen: chosen(), place: placeNow(), isEasy: prefs.getBoolPref(EASY, false), isSmall, buttonsLeft, isOnly: prefs.getBoolPref(ONLY, false) })

/** Somebody arranges the window now (arrange.mjs). Then every edge shows itself, also one where nothing stands. */
let isOpen = false
/** Also those edges show themselves then that have nothing in them. */
let isWhole = false
/** So wide a column without anything is meanwhile. */
const EMPTY = 64

/* ---- The edges */

const ours = Object.fromEntries(['top', 'left', 'right', 'bottom', 'float'].map(edge => [edge, make('div', { id: `edge-${edge}`, className: 'edge', hidden: true, dataset: { edge } })]))

/** The element of an edge, and what holds the pages in it: from the first of these parts to the last one. */
function placeOf(edge, hasPages) {
  if (edge === 'bar') return { host: byId('nav-bar') }
  if (!hasPages) return { host: ours[edge] }
  if (isColumn(edge)) return { host: byId('sidebar-container'), first: document.querySelector('.rail-heading'), last: document.querySelector('sidebar-main') }
  const strip = byId('TabsToolbar')
  const holder = strip.querySelector('.toolbar-items')
  return { host: strip, first: holder, last: holder }
}

/** So wide is a column in which somebody has not said it: enough for a few words, or only for pictures under each other. On a Mac the buttons of the
 * window can stand above these (mac.css). */
const [WIDE, SLIM, SLIM_WITH_BUTTONS] = [200, 57, 78]
/** In Easy mode a bar is never lower than this. */
const EASY_BAR = 60

/** Somebody can have put the buttons of the window away. Then they lie in the corner where every window of this system has them, and come when the mouse is
 * there. */
const corner = make('div', { id: 'corner', className: 'own', hidden: true })
/** They stand at an edge that has slid away (edge-hide.mjs). */
let areGone = false
/** Windows remembers where they were seen last, and would go on taking a press there for one on them. These take their names over, in a place where
 * nobody presses (edges.css). */
const standIns = make('div', { id: 'stand-ins', 'aria-hidden': 'true', hidden: true }, ...['min', 'max', 'close'].map(which => make('i', { dataset: { which } })))

const showStandIns = () => (standIns.hidden = !(areGone || (!corner.hidden && !corner.hasAttribute('shown'))))
export function setButtonsGone(value) {
  areGone = value
  showStandIns()
}

/* ---- The buttons of extensions belong to the engine, which makes them, takes them away and puts them into its bar again. */

/** Those that somebody has put onto the bar, in their order: { id, button }. In a narrow window the engine keeps some of them in its list. */
const extensionButtons = () =>
  CustomizableUI.getWidgetIdsInArea(CustomizableUI.AREA_NAVBAR)
    .filter(id => CustomizableUI.isWebExtensionWidget(id))
    .map(id => CustomizableUI.getWidget(id).forWindow(window).node)
    .filter(button => button && !button.hasAttribute('overflowedItem'))
    .map(button => ({ id: `addon:${button.dataset.extensionid}`, button }))

/* ---- The lines */

/** Every line that is there now, with the names of what stands in it. */
let lines = []
/** The description by which the window is put together now. */
let shown = null

/** An extension that was put into the bar, or one of all other parts. */
const elementOf = (id, extensions) => (id.startsWith('addon:') ? extensions.find(one => one.id === id)?.button : partOf(id, shown.ways?.[id]))

/** One that is somewhere else for the moment stays there (favourites-bar.mjs). Gives back whether anything has changed. */
function fill({ line, ids }, extensions, used) {
  let isNew = false
  const named = new Set(lines.flatMap(({ ids: all }) => all))
  // They stand before the button that lists all of them, except for those that somebody has put elsewhere.
  const others = named.has('addons') ? extensions.filter(({ id }) => !named.has(id)).map(({ button }) => button) : []
  const parts = ids.flatMap(id => [...(id === 'addons' ? others : []), elementOf(id, extensions)]).filter(Boolean)
  // From the last one to the first, so that whatever stands right already is left alone.
  let next = null
  for (const part of parts.reverse()) {
    used.add(part)
    if (part.hasAttribute('elsewhere')) continue
    if (part.parentNode !== line || followerOf(part) !== next) isNew = move(part, line, next) || isNew
    next = part
  }
  return isNew
}

/** What stands behind this one. The button for whatever does not fit does not count (edge-fit.mjs). */
const followerOf = ({ nextElementSibling: next }) => (next?.matches('.line-rest') ? next.nextElementSibling : next)

const tell = () => Services.obs.notifyObservers(window, ARRANGED)

/** Puts every part to where it belongs. */
export function refill() {
  const used = new Set()
  const extensions = extensionButtons()
  const isNew = lines.map(line => fill(line, extensions, used)).includes(true)
  const buttons = partOf('controls')
  const areAway = !used.has(buttons)
  if (areAway) move(buttons, corner)
  corner.hidden = !areAway
  showStandIns()
  putAway(used.add(buttons))
  for (const { button } of extensions) button.toggleAttribute('unplaced', !used.has(button))
  // The engine has taken one off its bar, but only looks for it there.
  for (const button of document.querySelectorAll('[data-edge] .unified-extensions-item')) if (!used.has(button) && !gNavToolbox.contains(button)) button.remove()
  if (isNew) tell()
}

function addLine(ids, isBelowPages, stand) {
  const isOne = ids.length === 1
  const line = make('div', { className: 'line own', ...(!isOne && { role: 'toolbar', 'aria-label': text.tools }) })
  line.classList.toggle('block', isOne && isBlock(ids[0]))
  line.classList.toggle('foot', isBelowPages && !line.classList.contains('block'))
  stand(line)
  lines.push({ line, ids })
}

function layEdge(edge, all, hasPages) {
  const { host, first, last } = placeOf(edge, hasPages)
  host.dataset.edge = edge
  if (edge === 'bar') {
    const line = byId('nav-bar-customization-target')
    line.classList.add('line', 'own')
    host.toggleAttribute('empty', !all.length)
    lines.push({ line, ids: all[0] ?? [] })
  } else if (!hasPages) {
    host.hidden = !all.length && !isWhole
    for (const ids of all) addLine(ids, false, line => host.append(line))
  } else {
    // In a column the pages have a line for themselves. Everywhere else they stand in the middle of the only one.
    const [line] = all
    const at = isColumn(edge) ? all.findIndex(ids => ids.includes(PAGES)) : line.indexOf(PAGES)
    const [before, after] = isColumn(edge) ? [all.slice(0, at), all.slice(at + 1)] : [[line.slice(0, at)], [line.slice(at + 1)]]
    for (const ids of before) addLine(ids, false, one => first.before(one))
    for (const ids of after.reverse()) addLine(ids, isColumn(edge), one => last.after(one))
  }
}

const setLength = (name, length) => (length ? root.style.setProperty(name, `${length}px`) : root.style.removeProperty(name))

/** What the styles have to know (edges.css). */
function mark({ edges, sizes = {}, ways = {} }, place) {
  root.setAttribute('pages-at', place)
  root.setAttribute('arranged', isSmall || !chosen() ? 'usual' : 'own')
  root.toggleAttribute('arranging', isOpen)
  root.toggleAttribute('columns', isWhole || Boolean(edges.left ?? edges.right))
  root.toggleAttribute('no-bar', !edges.bar && !isWhole)
  const hides = hidesNow()
  root.setAttribute('hides', hides.join(' '))
  for (const edge of ['left', 'right']) {
    const all = edges[edge]
    const isOurs = edge !== place && (all || isWhole)
    const isSlim = all?.every(line => line.length === 1 && !isBlock(line[0]) && !['address', 'search', 'menu', 'clock'].includes(line[0]) && !ways[line[0]]?.named)
    const slim = isMac && all?.flat().includes('controls') ? SLIM_WITH_BUTTONS : SLIM
    setLength(`--${edge}-own`, isOurs && (sizes[edge] ? Math.max(sizes[edge], isSlim ? slim : 0) : !all ? EMPTY : isSlim ? slim : WIDE))
  }
  for (const edge of ['top', 'bottom']) setLength(`--${edge}-own`, sizes[edge])
  setLength('--look-bar-height', sizes.bar && Math.max(sizes.bar, prefs.getBoolPref(EASY, false) ? EASY_BAR : 0))
  for (const part of document.querySelectorAll('[data-part]')) part.toggleAttribute('named', Boolean(ways[part.dataset.part]?.named))
  byId('page-bar').dataset.shows = ways.address?.shows ?? ''
  for (const name of ['high', 'close', 'lines']) gBrowser.tabContainer.dataset[name] = ways.pages?.[name] ?? ''
  // Under the bar runs a line while a page loads. Without a bar it runs above the page.
  const loading = byId('page-line')
  const over = edges.bar && !hides.includes('bar') ? byId('nav-bar') : byId('tabbrowser-tabbox')
  if (loading.parentNode !== over) over.append(loading)
}

let now = ''

/** The edge at which a part belongs now, or nothing when it stands nowhere. */
export const edgeOf = id => (shown ? whereIs(shown, id)?.edge : undefined)

/** On the whole screen the engine lets all edges leave together, in a way of its own. On a Mac they stay beside the page instead, and everywhere for whoever wants that. */
const LEAVE = 'browser.fullscreen.autohide'
const doAllLeave = () => root.hasAttribute('inDOMFullscreen') || (root.hasAttribute('inFullscreen') && prefs.getBoolPref(LEAVE, true))

/** The edges that wait for the mouse now, each for itself. While somebody arranges the window all of them are there. */
export function hidesNow() {
  if (isOpen || isSmall || !shown || doAllLeave()) return []
  const { edges, hides = [] } = shown
  return EDGES.filter(edge => edges[edge] && (hides.includes(edge) || (prefs.getBoolPref(ONLY, false) && edge !== 'float')))
}
/** The element of an edge as it is now. */
export const hostOf = edge => placeOf(edge, edge === pagesAt(shown)).host

/** Puts the window together anew, but only when something in the description has changed. */
function lay() {
  const layout = layoutNow()
  const words = [chosen() ? 'own' : 'usual', isOpen, isWhole, prefs.getBoolPref(ONLY, false), doAllLeave(), write(layout)].join(' ')
  if (words === now) return
  now = words
  shown = layout
  const before = lines.map(({ line }) => line).filter(line => line.id !== 'nav-bar-customization-target')
  const place = pagesAt(layout)
  lines = []
  for (const edge of EDGES) layEdge(edge, layout.edges[edge] ?? [], edge === place)
  // There the engine has a place of its own now.
  ours[place].hidden = true
  refill()
  mark(layout, place)
  for (const line of before) line.remove()
  tell()
}

/* ---- For whoever arranges the window (arrange.mjs) */

/** With `true` every edge shows itself, until somebody says `false`. Those with nothing in them can stay away meanwhile. */
export function showAllEdges(value, { isEmptyToo = value } = {}) {
  isOpen = value
  isWhole = isEmptyToo
  lay()
}

/** The same description, with each button of an extension under its own name. Otherwise they only stand beside the one that lists all of them. */
export function withExtensions(layout) {
  const named = new Set(allParts(layout))
  const others = extensionButtons().map(({ id }) => id).filter(id => !named.has(id))
  return { ...layout, edges: Object.fromEntries(Object.entries(layout.edges).map(([edge, all]) => [edge, all.map(line => line.flatMap(id => (id === 'addons' ? [...others, id] : [id])))])) }
}

export const within = (one, whole) => ({ left: Math.max(one.left, whole.left), top: Math.max(one.top, whole.top), right: Math.min(one.right, whole.right), bottom: Math.min(one.bottom, whole.bottom) })
export const around = rects => ({ left: Math.min(...rects.map(({ left }) => left)), top: Math.min(...rects.map(({ top }) => top)), right: Math.max(...rects.map(({ right }) => right)), bottom: Math.max(...rects.map(({ bottom }) => bottom)) })

/** Where everything of this description lies in the window, for landing.mjs. What nobody can see is not among it. */
export const isThere = ({ left, top, right, bottom }) => right > left && bottom > top

/** There they stay (inCorner in layout.mjs), so nobody can take them in their hand. */
const isFixed = id => buttonsLeft && id === 'controls'

export function measure(layout) {
  const place = pagesAt(layout)
  const extensions = extensionButtons()
  // The one that lies over the page comes first, because it lies over the others too.
  return ['float', 'top', 'bar', 'left', 'right', 'bottom'].flatMap(edge => {
    const { host, first, last } = placeOf(edge, edge === place)
    const rect = host.getBoundingClientRect()
    if (!isThere(rect)) return []
    const lines = (layout.edges[edge] ?? []).flatMap((ids, row) => {
      const parts = ids.flatMap((id, at) => {
        if (isFixed(id)) return []
        const elements = id === PAGES ? [first, last] : [elementOf(id, extensions)]
        // The favourites can be on the home page for the moment, and in a low window a part of a column is out of sight.
        const rects = elements.filter(one => host.contains(one)).map(one => within(one.getBoundingClientRect(), rect)).filter(isThere)
        return rects.length ? [{ id, at, rect: around(rects) }] : []
      })
      if (!parts.length) return []
      const { top, bottom } = around(parts.map(part => part.rect))
      return [{ row, rect: isColumn(edge) ? { left: rect.left, right: rect.right, top, bottom } : rect, parts }]
    })
    return [{ edge, rect, lines }]
  })
}

/* ---- */

/** The engine hears a few presses only in places of its own (navigator-toolbox.js). */
function hearPresses() {
  const buttonAt = ({ target }, which, ...places) => {
    const button = target.closest?.(which)
    return button && !places.some(place => place.contains(button)) ? button : null
  }
  for (const type of ['mousedown', 'keypress']) window.addEventListener(type, event => buttonAt(event, '#unified-extensions-button', gNavToolbox) && gUnifiedExtensions.togglePanel(event))
  window.addEventListener('click', event => {
    const button = buttonAt(event, '#back-button, #forward-button, #reload-button', gNavToolbox, byId('sidebar-container'))
    if (button) checkForMiddleClick(button, event)
  })
}

/** So near to its corner the mouse has to be, and so far it may go while they are there. */
const [CORNER, SHOWN] = [{ width: 150, height: 20 }, { width: 170, height: 60 }]

function followCorner() {
  let isShown = false
  const show = value => {
    isShown = value
    corner.toggleAttribute('shown', value)
    showStandIns()
  }
  const listener = {
    getMouseTargetRect() {
      if (corner.hidden) return { left: 1, right: 0, top: 1, bottom: 0 }
      const { width, height } = isShown ? SHOWN : CORNER
      return { ...(buttonsLeft ? { left: 0, right: width } : { left: innerWidth - width, right: innerWidth }), top: -20, bottom: height }
    },
    onMouseEnter: () => show(true),
    onMouseLeave: () => show(false),
  }
  MousePosTracker.addListener(listener)
  // Whoever goes from button to button with the keyboard finds them there too.
  corner.addEventListener('focusin', () => show(true))
  corner.addEventListener('focusout', () => show(false))
}

/** After all parts are made. */
export function buildEdges() {
  const space = byId('browser')
  gNavToolbox.prepend(ours.top)
  space.prepend(ours.left)
  space.append(ours.right)
  space.after(ours.bottom)
  byId('tabbrowser-tabbox').append(ours.float)
  document.body.append(corner, standIns)

  addPart('back', byId('back-button'))
  addPart('forward', byId('forward-button'))
  addPart('reload', byId('stop-reload-button'))
  addPart('addons', byId('unified-extensions-button'))
  const buttons = addPart('controls', document.querySelector('#nav-bar > .titlebar-buttonbox-container'))
  // Only in a private window (forget-private.mjs).
  const forget = byId('reset-pbm-toolbar-button')
  if (forget) addPart('forget', forget)
  // The engine puts whatever does not fit into its bar into a list of its own. Ours give way by themselves.
  for (const one of [buttons, ...document.querySelectorAll('[data-part]')]) one.setAttribute('overflows', 'false')

  // The names of buttons (hints.mjs). All other edges lie in something that has this already.
  ours.bottom.setAttribute('tooltip', 'aHTMLTooltip')
  // Whenever the pages go to the side or back, the engine puts two buttons of its own beside those of the window, wherever these stand. Nobody ever
  // sees the two, and in a line of ours it could not find them again.
  lazy.AIWindow._updateToolbarButtonPositions = () => {}

  lay()
  hearPresses()
  followCorner()

  for (const name of [LAYOUT, AT_LEFT, EASY, ONLY, LEAVE]) prefs.addObserver(name, lay)
  Services.obs.addObserver(lay, 'tabstrip-orientation-change')
  // The engine is about to measure the bars, and then moves them out of sight.
  for (const type of ['willenterfullscreen', 'willexitfullscreen']) window.addEventListener(type, lay)
  const engine = {
    onWidgetAfterDOMChange(button, _next, _container, wasRemoved) {
      if (button.ownerDocument === document && !wasRemoved && button.classList.contains('unified-extensions-item')) refill()
    },
    onWidgetUnderflow: button => button.ownerDocument === document && refill(),
    // It is in the engine's list now, and the others have its room.
    onWidgetOverflow: button => button.ownerDocument === document && tell(),
    onWidgetRemoved: id => CustomizableUI.isWebExtensionWidget(id) && refill(),
  }
  CustomizableUI.addListener(engine)
  window.addEventListener('unload', () => {
    for (const name of [LAYOUT, AT_LEFT, EASY, ONLY, LEAVE]) prefs.removeObserver(name, lay)
    Services.obs.removeObserver(lay, 'tabstrip-orientation-change')
    CustomizableUI.removeListener(engine)
  })
}

