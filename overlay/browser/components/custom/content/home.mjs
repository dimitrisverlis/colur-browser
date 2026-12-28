/* What our home page shows, and what it asks the window for. The page itself knows nothing about this
 * person. The window tells it, and only our own page is told. */

import { pictureFile, pictureState } from './home-picture.mjs'
import { lastElsewhere, lastPages, leaveOut, pictureOf, setOrder, takeIn, usualPlaces } from './places.mjs'
import { text } from './texts.mjs'
import { say } from './toast.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  PrivateBrowsingUtils: 'resource://gre/modules/PrivateBrowsingUtils.sys.mjs',
  SessionStore: 'resource:///modules/sessionstore/SessionStore.sys.mjs',
  waitsForPhone: 'resource://custom/follow.sys.mjs',
})
const { homes } = ChromeUtils.importESModule('resource://custom/actors/HomeParent.sys.mjs')

const HOME = 'about:home'
/** Somebody can have a page of their own in its place (setting-start.mjs). */
const OWN = 'browser.startup.homepage'
/** All of these show our home page (AboutRedirector.cpp and AboutNewTabRedirector.sys.mjs). */
const HOMES = [HOME, 'about:newtab', 'about:privatebrowsing', 'about:welcome']
const PLACES = 8
const LAST = 6
/** Beside the pages from the phone there is room for so many, and the other way round. */
const BESIDE = 4

const { prefs } = Services

/** Whoever wants the pages of their phone, and gets none, hears once what is needed for that. */
const TOLD = 'custom.phone.told'
export function noteTold() {
  if (prefs.getBoolPref(TOLD, false)) return
  prefs.setBoolPref(TOLD, true)
  Services.obs.notifyObservers(null, MOVED, 'devices')
}
/** Something has come from another browser (moving-in.sys.mjs), or is not worth saying any more. */
const MOVED = 'custom-moved-in'
const ACCOUNT = 'custom-account'
/** Somebody has chosen another picture of their own (setting-look.mjs). */
const NEW_PICTURE = 'custom-home-picture'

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
  const own = prefs.prefHasUserValue(OWN) && prefs.getStringPref(OWN)
  const isThere = own ? ({ currentURI }) => currentURI.spec === own : isHome
  const tab = gBrowser.visibleTabs.find(({ linkedBrowser }) => isThere(linkedBrowser)) ?? gBrowser.addTrustedTab(own || HOME)
  gBrowser.selectedTab = tab
}

/* ---- The field on the page is only drawn. The box lies down exactly over it. */

const fields = new WeakMap()
/** What the window can say to each home page that is open, and what it has said last. */
const tellers = new WeakMap()
const told = new WeakMap()

/** Where that field lies in the window, while the home page is the page in use. */
export function homeField(browser = gBrowser.selectedBrowser) {
  const field = isHome(browser) && fields.get(browser)
  if (!field) return null
  const { left, top } = browser.getBoundingClientRect()
  const { fullZoom: zoom } = browser
  return { left: left + field.left * zoom, top: top + field.top * zoom, width: field.width * zoom, zoom }
}

/* ---- */

/** Without what came from the phone the page is still a home page. */
const NOTHING = { pages: [], isAny: true }
const fromPhone = () =>
  lastElsewhere(BESIDE).catch(error => {
    console.error(error)
    return NOTHING
  })

async function contents() {
  const look = { easy: document.documentElement.hasAttribute('easy') }
  if (lazy.PrivateBrowsingUtils.isWindowPrivate(window)) return { ...look, isPrivate: true }
  // What it shows is for the person to say (setting-start.mjs).
  const [hasClock, hasPlaces, hasLast, hasPhone] = ['clock', 'places', 'last', 'phone'].map(name => prefs.getBoolPref(`custom.home.${name}`, true))
  const [usual, { pages: phone, isAny }] = await Promise.all([hasPlaces ? usualPlaces(PLACES) : [], hasPhone ? fromPhone() : NOTHING])
  const open = gBrowser.tabs.map(({ linkedBrowser }) => linkedBrowser.currentURI.spec)
  const last = hasLast ? await lastPages(phone.length ? BESIDE : LAST, [...open, ...[...usual, ...phone].map(({ address }) => address)]) : []
  const withPicture = async place => ({ ...place, image: place.icon ? null : await pictureOf(place.address) })
  const [places, lastHere, lastThere] = await Promise.all([usual, last, phone].map(list => Promise.all(list.map(withPicture))))
  const lacksPhone = !isAny && lazy.waitsForPhone() && !prefs.getBoolPref(TOLD, false)
  // The page asks for the picture itself when this is another one than it has.
  const picture = prefs.getStringPref('custom.home.picture', 'theme') === 'own' ? await pictureState() : null
  return { ...look, picture, hasClock, places: hasPlaces ? places : null, last: lastHere, phone: lastThere, lacksPhone, canRestore: hasLast && lazy.SessionStore.canRestoreLastSession }
}

/** What a page is called before it has said its own name. That is almost always the home page. */
function nameUnnamed() {
  const { tabContainer, selectedTab } = gBrowser
  const before = tabContainer.emptyTabTitle
  const name = lazy.PrivateBrowsingUtils.isWindowPrivate(window) ? text.privateWindow : text.home
  Object.defineProperty(tabContainer, 'emptyTabTitle', { value: name })
  if (selectedTab.label === before) selectedTab.label = name
}

/** `ask(words)` opens the box, `moved()` hears that the field has another place now, and `openPhone()` opens the window with all
 * that came from the phone. */
export function buildHome({ ask, moved, openPhone }) {
  nameUnnamed()
  const answers = {
    async ready(browser, _, tell) {
      const now = await contents()
      tellers.set(browser, tell)
      told.set(browser, JSON.stringify(now))
      tell(now)
    },
    field(browser, field) {
      fields.set(browser, field)
      if (browser === gBrowser.selectedBrowser) moved()
    },
    async picture(browser, _, tell) {
      if (await pictureState()) tell(await pictureFile(), 'picture')
    },
    ask: (browser, words) => ask(String(words).slice(0, 8)),
    order: (browser, addresses) => setOrder(addresses.map(String)),
    restore: () => lazy.SessionStore.restoreLastSession(),
    phone: openPhone,
    enough: noteTold,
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
  // small pictures of them. The same goes for what comes by itself later.
  const renew = async (_subject, _topic, what) => {
    const open = gBrowser.tabs.map(({ linkedBrowser }) => linkedBrowser).filter(browser => tellers.has(browser) && isHome(browser))
    if (!['done', 'new', 'devices', 'pictures'].includes(what) || !open.length) return
    const now = await contents()
    // Whoever is just looking at something there would lose it for nothing.
    const words = JSON.stringify(now)
    for (const browser of open.filter(one => told.get(one) !== words)) {
      try {
        tellers.get(browser)(now)
        told.set(browser, words)
      } catch {
        // This page is asleep. It asks by itself when it wakes up.
      }
    }
  }
  Services.obs.addObserver(renew, MOVED)
  // Pages of other devices also come with the account at Mozilla (account.sys.mjs).
  const hear = () => renew(null, '', 'devices').catch(console.error)
  for (const topic of [ACCOUNT, NEW_PICTURE]) Services.obs.addObserver(hear, topic)
  prefs.addObserver('custom.home.', hear)
  window.addEventListener('unload', () => {
    Services.obs.removeObserver(renew, MOVED)
    for (const topic of [ACCOUNT, NEW_PICTURE]) Services.obs.removeObserver(hear, topic)
    prefs.removeObserver('custom.home.', hear)
  })
}
