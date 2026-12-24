/* What our home page shows, and what it asks the window for. The page itself knows nothing about this
 * person. The window tells it, and only our own page is told. */

import { lastPages, leaveOut, pictureOf, setOrder, takeIn, usualPlaces } from './places.mjs'
import { text } from './texts.mjs'
import { say } from './toast.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  PrivateBrowsingUtils: 'resource://gre/modules/PrivateBrowsingUtils.sys.mjs',
  SessionStore: 'resource:///modules/sessionstore/SessionStore.sys.mjs',
})
const { homes } = ChromeUtils.importESModule('resource://custom/actors/HomeParent.sys.mjs')

const HOME = 'about:home'
/** All of these show our home page (AboutRedirector.cpp and AboutNewTabRedirector.sys.mjs). */
const HOMES = [HOME, 'about:newtab', 'about:privatebrowsing', 'about:welcome']
const PLACES = 8
const LAST = 6

const { prefs } = Services

export const isHome = browser => HOMES.includes(browser.currentURI.spec.split(/[?#]/)[0])

/** Shows the home page in place of the page in `browser`, which is forgotten. */
export function becomeHome(browser) {
  browser.fixupAndLoadURIString(HOME, {
    loadFlags: Ci.nsIWebNavigation.LOAD_FLAGS_REPLACE_HISTORY,
    triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
  })
}

/** Goes to the page that is home here, which may lie behind the other pages already. */
export function goHome() {
  const tab = gBrowser.visibleTabs.find(({ linkedBrowser }) => isHome(linkedBrowser)) ?? gBrowser.addTrustedTab(HOME)
  gBrowser.selectedTab = tab
}

/* ---- The field on the page is only drawn. The box lies down exactly over it. */

const fields = new WeakMap()
/** What the window can say to each home page that is open. */
const tellers = new WeakMap()

/** Where that field lies in the window, while the home page is the page in use. */
export function homeField(browser = gBrowser.selectedBrowser) {
  const field = isHome(browser) && fields.get(browser)
  if (!field) return null
  const { left, top } = browser.getBoundingClientRect()
  const { fullZoom: zoom } = browser
  return { left: left + field.left * zoom, top: top + field.top * zoom, width: field.width * zoom, zoom }
}

/* ---- */

async function contents() {
  const look = { easy: document.documentElement.hasAttribute('easy') }
  if (lazy.PrivateBrowsingUtils.isWindowPrivate(window)) return { ...look, isPrivate: true }
  const usual = await usualPlaces(PLACES)
  const open = gBrowser.tabs.map(({ linkedBrowser }) => linkedBrowser.currentURI.spec)
  const last = prefs.getBoolPref('custom.home.last', true) ? await lastPages(LAST, [...open, ...usual.map(({ address }) => address)]) : []
  const withPicture = async place => ({ ...place, image: place.icon ? null : await pictureOf(place.address) })
  return {
    ...look,
    places: await Promise.all(usual.map(withPicture)),
    last: await Promise.all(last.map(withPicture)),
    canRestore: lazy.SessionStore.canRestoreLastSession,
  }
}

/** What a page is called before it has said its own name. That is almost always the home page. */
function nameUnnamed() {
  const { tabContainer, selectedTab } = gBrowser
  const before = tabContainer.emptyTabTitle
  const name = lazy.PrivateBrowsingUtils.isWindowPrivate(window) ? text.privateWindow : text.home
  Object.defineProperty(tabContainer, 'emptyTabTitle', { value: name })
  if (selectedTab.label === before) selectedTab.label = name
}

/** `ask(words)` opens the box, `moved()` hears that the field has another place now. */
export function buildHome({ ask, moved }) {
  nameUnnamed()
  const answers = {
    async ready(browser, _, tell) {
      tellers.set(browser, tell)
      tell(await contents())
    },
    field(browser, field) {
      fields.set(browser, field)
      if (browser === gBrowser.selectedBrowser) moved()
    },
    ask: (browser, words) => ask(String(words).slice(0, 8)),
    order: (browser, addresses) => setOrder(addresses.map(String)),
    restore: () => lazy.SessionStore.restoreLastSession(),
    without(browser, address, tell) {
      const show = async () => tell(await contents())
      leaveOut(address)
      show()
      say(text.notOnHome, {
        undo() {
          takeIn(address)
          show()
        },
      })
    },
  }
  homes.set(window, (browser, name, data, tell) => {
    if (isHome(browser) && Object.hasOwn(answers, name)) answers[name](browser, data, tell)
  })

  // After somebody has moved in (moving-in.sys.mjs), a home page that is open already shows their places too, and then the
  // small pictures of them.
  const renew = async (_subject, _topic, what) => {
    const open = gBrowser.tabs.map(({ linkedBrowser }) => linkedBrowser).filter(browser => tellers.has(browser) && isHome(browser))
    if (!what || !open.length) return
    const now = await contents()
    for (const browser of open) {
      try {
        tellers.get(browser)(now)
      } catch {
        // This page is asleep. It asks by itself when it wakes up.
      }
    }
  }
  Services.obs.addObserver(renew, 'custom-moved-in')
  window.addEventListener('unload', () => Services.obs.removeObserver(renew, 'custom-moved-in'))
}
