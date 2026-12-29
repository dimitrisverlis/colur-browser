/* The bar above the page: which page this is and whose it is, in words. Pressing the name opens the
 * box with the full address, the star keeps the page, and the last button opens all there is to do
 * with it. */

import { nameOf } from './hints.mjs'
import { isHome } from './home.mjs'
import { leavePage } from './leave-page.mjs'
import { icon, make, pictureButton, siteOf, stay } from './make.mjs'
import { addPart } from './parts.mjs'
import { takeIn } from './places.mjs'
import { toggleShapes } from './shapes.mjs'
import { text } from './texts.mjs'
import { say } from './toast.mjs'
import { uriOf } from './uri.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  PlacesUtils: 'resource://gre/modules/PlacesUtils.sys.mjs',
  takeOut: 'resource://custom/kept.sys.mjs',
})

/** For pages without a picture of their own. Asking the browser for one here would also stop the window
 * from starting: its store of page pictures opens only after the window has loaded. */
const GLOBE = import.meta.resolve('./icons/globe.svg')

const { STATE_IS_SECURE, STATE_CERT_USER_OVERRIDDEN } = Ci.nsIWebProgressListener

const isWeb = ({ scheme }) => scheme === 'http' || scheme === 'https'

/** The site that made this page by itself: with a `blob:` address, or in an empty window that it opened and filled.
 * Such a page can call itself whatever it likes, but it belongs to that site. Nothing for all other pages. */
function maker(browser) {
  const known = XULBrowserWindow._securityURIOverride(browser)
  if (known) return known
  // In front of a PDF the engine sees only its own viewer. The address still says where it came from.
  const { currentURI } = browser
  const { origin } = currentURI.schemeIs('blob') ? new URL(currentURI.spec) : {}
  return origin && origin !== 'null' ? Services.io.newURI(origin) : null
}

/** 'safe', 'unsafe', or nothing for pages that do not come from the internet or never arrived. */
export function safety(browser = gBrowser.selectedBrowser) {
  const made = maker(browser)
  const uri = made ?? browser.currentURI
  if (!isWeb(uri) || browser.documentURI?.spec.startsWith('about:neterror')) return null
  if (uri.schemeIs('http')) return browser.contentPrincipal?.isOriginPotentiallyTrustworthy ? null : 'unsafe'
  const state = browser.securityUI?.state ?? 0
  return made || (state & STATE_IS_SECURE && !(state & STATE_CERT_USER_OVERRIDDEN)) ? 'safe' : 'unsafe'
}

export function whose(browser = gBrowser.selectedBrowser) {
  const { scheme, displaySpec } = maker(browser) ?? uriOf(browser)
  if (scheme === 'http' || scheme === 'https') return siteOf(displaySpec)
  if (scheme === 'file') return text.ownFile
  if (scheme === 'moz-extension') return text.fromExtension
  return ''
}

/** The same in two parts. Of a long name only the end belongs to somebody, so in the bar that end is always in sight. */
export function whoseParts(browser) {
  const uri = maker(browser) ?? uriOf(browser)
  if (!isWeb(uri)) return [make('b', {}, whose(browser))]
  const { before, owned } = nameOf(uri)
  // Both give way at their beginning, and that is where the dots stand then. Anybody can begin a name with that of a bank.
  const cut = (tag, words) => make(tag, { dir: 'rtl' }, make('bdi', { dir: 'ltr' }, words))
  return [before && cut('span', before), cut('b', owned)].filter(Boolean)
}

export const canBeKept = (browser = gBrowser.selectedBrowser) => /^(https?|file|ftp)$/.test(uriOf(browser).scheme)
/** A page that was opened by a link has no address before it answers. */
export const isOnItsWay = tab => tab.hasAttribute('busy') && uriOf(tab.linkedBrowser).spec === 'about:blank'

/** All the places where the page of this tab is kept. */
async function placesOf(url) {
  const found = []
  await lazy.PlacesUtils.bookmarks.fetch({ url }, bookmark => found.push(bookmark))
  return found
}

/** Keeps a page among the favourites, or takes it out again when it is there already. With `only` it never does that,
 * for whoever pressed something that is called «add». */
export async function keep({ url, title }, { only = false } = {}) {
  const { bookmarks } = lazy.PlacesUtils
  const kept = await placesOf(url)
  if (!kept.length) {
    const { guid } = await bookmarks.insert({ parentGuid: bookmarks.unfiledGuid, url, title })
    // Somebody may have taken it off the home page once.
    takeIn(url)
    say(text.pageKept, { undo: () => bookmarks.remove(guid) })
    return
  }
  if (only) {
    say(text.pageKept)
    return
  }
  const undo = await lazy.takeOut(kept.map(({ guid }) => guid))
  say(text.pageNotKept, { undo })
}

export async function keepPage({ linkedBrowser: browser, label: title } = gBrowser.selectedTab, how) {
  if (canBeKept(browser)) await keep({ url: uriOf(browser).spec, title }, how)
}

/** Several at once. Those that are there already stay as they are, also when this is taken back. */
export async function keepPages(tabs) {
  const { bookmarks } = lazy.PlacesUtils
  const added = []
  const pages = tabs.filter(tab => canBeKept(tab.linkedBrowser))
  if (!pages.length) {
    const late = tabs.filter(isOnItsWay).length
    say(late ? text.pagesNotYet(late, tabs.length) : text.pagesRefused(tabs.length, tabs.length), { picture: 'info' })
    return
  }
  for (const { linkedBrowser: browser, label: title } of pages) {
    const url = uriOf(browser).spec
    if ((await placesOf(url)).length) continue
    added.push((await bookmarks.insert({ parentGuid: bookmarks.unfiledGuid, url, title })).guid)
    takeIn(url)
  }
  say(text.pagesKept, added.length ? { undo: () => Promise.all(added.map(guid => bookmarks.remove(guid))) } : {})
}

/** What the page in front uses now, by the engine's names for it. */
export const USES = { camera: 'video', microphone: 'mic', screen: 'monitor' }

export function buildPageBar({ openAddress, openHere }) {
  const lock = make('span', { className: 'page-lock' })
  const uses = make('span', { className: 'page-uses', role: 'img', hidden: true })
  const picture = make('img', { alt: '', width: 18, height: 18 })
  const title = make('span')
  const site = make('span', { className: 'page-site' })
  const name = make(
    'button',
    { type: 'button', id: 'page-name', title: text.changeAddress, on: { click: openAddress } },
    picture,
    make('strong', {}, title),
    uses,
    lock,
    site,
  )
  const word = make('span', { className: 'page-word' }, text.keep)
  const button = (id, picture, title, press, more) => pictureButton(picture, title, press, { id, className: 'glass-control page-button', ...more })
  const star = button('page-star', 'star', text.keepPage, () => keepPage())
  const here = button('open-here', 'sliders-horizontal', text.here, openHere, { on: stay })
  const shape = button('page-shape', 'picture-in-picture-2', text.shapeTitle, () => toggleShapes(shape), { 'aria-haspopup': 'dialog' })
  const leave = button('page-leave', 'log-out', text.work.leave, () => leavePage())
  star.append(word)
  shape.append(make('span', { className: 'page-word' }, text.shape))
  here.append(make('span', { className: 'page-word' }, text.here))
  leave.append(make('span', { className: 'page-word' }, text.leave))
  // The sign that an extension uses the page stands in there too (driven.mjs).
  addPart('address', make('div', { id: 'page-bar', className: 'own' }, name))
  for (const [id, part] of Object.entries({ star, shape, here, leave })) addPart(id, part)
  const line = make('div', { id: 'page-line' })
  document.getElementById('nav-bar').append(line)

  const showStar = async () => {
    const url = uriOf(gBrowser.selectedBrowser).spec
    star.hidden = !canBeKept()
    const isKept = !star.hidden && Boolean((await placesOf(url)).length)
    if (url !== uriOf(gBrowser.selectedBrowser).spec) return
    star.ariaPressed = String(isKept)
    star.title = star.ariaLabel = isKept ? text.unkeepPage : text.keepPage
    word.textContent = isKept ? text.isKept : text.keep
  }

  const show = () => {
    const { selectedTab: tab, selectedBrowser: browser } = gBrowser
    const safe = safety(browser)
    const isBusy = tab.hasAttribute('busy')
    // An empty window that a site opened has no name of its own.
    const isUnnamed = !browser.contentTitle && maker(browser)
    title.textContent = isUnnamed ? whose(browser) : tab.label
    site.replaceChildren(...(isUnnamed ? [] : whoseParts(browser)))
    name.title = [whose(browser), text.changeAddress].filter(Boolean).join('  ·  ')
    const use = tab.getAttribute('sharing')
    uses.hidden = !USES[use]
    uses.title = uses.ariaLabel = text.uses[use] ?? ''
    uses.replaceChildren(...(USES[use] ? [icon(USES[use])] : []))
    picture.src = tab.getAttribute('image') || GLOBE
    lock.dataset.safety = safe ?? ''
    lock.replaceChildren(...(safe === 'safe' ? [icon('lock')] : safe ? [icon('triangle-alert'), text.notSafe] : []))
    line.toggleAttribute('busy', isBusy)
    leave.hidden = isHome(browser)
  }

  const showAll = () => {
    show()
    showStar()
  }
  gBrowser.tabContainer.addEventListener('TabSelect', showAll)
  gBrowser.tabContainer.addEventListener('TabAttrModified', event => {
    if (event.target.selected) show()
  })
  gBrowser.addProgressListener({
    QueryInterface: ChromeUtils.generateQI(['nsIWebProgressListener', 'nsISupportsWeakReference']),
    onLocationChange: showAll,
    onSecurityChange: show,
  })
  show()

  window.addEventListener('load', () => {
    const events = ['bookmark-added', 'bookmark-removed']
    lazy.PlacesUtils.observers.addListener(events, showStar)
    window.addEventListener('unload', () => lazy.PlacesUtils.observers.removeListener(events, showStar))
    showStar()
  }, { once: true })
}
