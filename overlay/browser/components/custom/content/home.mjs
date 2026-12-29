/* What our home page shows, and what it asks the window for. The page itself knows nothing about this
 * person. The window tells it, and only our own page is told. */

import { followFeatures, has } from './features.mjs'
import { hasPhotos, KIND, lookNow, PHOTOS } from './home-look.mjs'
import { fetchMore } from './home-net.mjs'
import { lastElsewhere, lastPages, leaveOut, pictureOf, setOrder, takeIn, usualPlaces } from './places.mjs'
import { text } from './texts.mjs'
import { say } from './toast.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  albums: 'resource://custom/home-pictures.sys.mjs',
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
/** Another photograph shows now, or there are more or fewer of them (home-pictures.sys.mjs). */
const OTHER_PHOTO = 'custom-home-picture'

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
  const [hasClock, hasPlaces, hasLast, wantsPhone] = ['clock', 'places', 'last', 'phone'].map(name => prefs.getBoolPref(`custom.home.${name}`, true))
  const hasPhone = wantsPhone && has('phone')
  const [usual, { pages: phone, isAny }] = await Promise.all([hasPlaces ? usualPlaces(PLACES) : [], hasPhone ? fromPhone() : NOTHING])
  const open = gBrowser.tabs.map(({ linkedBrowser }) => linkedBrowser.currentURI.spec)
  const last = hasLast ? await lastPages(phone.length ? BESIDE : LAST, [...open, ...[...usual, ...phone].map(({ address }) => address)]) : []
  const withPicture = async place => ({ ...place, image: place.icon ? null : await pictureOf(place.address) })
  const [places, lastHere, lastThere] = await Promise.all([usual, last, phone].map(list => Promise.all(list.map(withPicture))))
  const lacksPhone = !isAny && lazy.waitsForPhone() && !prefs.getBoolPref(TOLD, false)
  return { ...look, hasClock, places: hasPlaces ? places : null, last: lastHere, phone: lastThere, lacksPhone, canRestore: hasLast && lazy.SessionStore.canRestoreLastSession }
}

/* ---- The photograph behind it. The page only hears which one it is, and asks for the picture itself when that is another one than it has. */

/** Which one each page has. */
const shown = new WeakMap()
const albumNow = () => {
  const { kind } = lookNow()
  return hasPhotos(kind) && !lazy.PrivateBrowsingUtils.isWindowPrivate(window) ? lazy.albums[kind] : null
}

async function photoFor(browser, isNew = false) {
  const album = albumNow()
  const one = await album?.current({ isNew, shown: shown.get(browser) })
  if (!one) return null
  shown.set(browser, one.id)
  const { id, title, maker, licence, licenceAddress, page } = one
  const { much, blur } = lookNow().photos
  return { id, title, maker, licence, licenceAddress, page, much, blur, isMany: (await album.all()).length > 1 }
}

/** What a page is called before it has said its own name. That is almost always the home page. */
function nameUnnamed() {
  const { tabContainer, selectedTab } = gBrowser
  const before = tabContainer.emptyTabTitle
  const name = lazy.PrivateBrowsingUtils.isWindowPrivate(window) ? text.privateWindow : text.home
  Object.defineProperty(tabContainer, 'emptyTabTitle', { value: name })
  if (selectedTab.label === before) selectedTab.label = name
}

/** `ask(words)` opens the box, `moved()` hears that the field has another place now, `openPhone()` opens the window with all that came from the
 * phone, and `openLook()` the one in which somebody says what they want behind the page. */
export function buildHome({ ask, moved, openPhone, openLook }) {
  nameUnnamed()
  const answers = {
    async ready(browser, hasPhoto, tell) {
      tellers.set(browser, tell)
      // The photograph is what fills the page, so it does not wait for all the rest.
      photoFor(browser, !hasPhoto).then(one => {
        tell(one, 'photo')
        waitForNext()
        fetchMore()
      }, console.error)
      const now = await contents()
      told.set(browser, JSON.stringify(now))
      tell(now)
    },
    field(browser, field) {
      fields.set(browser, field)
      if (browser === gBrowser.selectedBrowser) moved()
    },
    async picture(browser, id, tell) {
      // They can have chosen something else, or thrown it away, before the page has asked.
      const album = albumNow()
      if (!album || id !== shown.get(browser) || !(await IOUtils.exists(album.pathOf(id)))) return
      tell(await File.createFromFileName(album.pathOf(id)), 'picture')
    },
    async step(browser, by) {
      shown.delete(browser)
      await albumNow()?.step(by < 0 ? -1 : 1)
      fetchMore()
    },
    async refuse(browser, id) {
      if (lookNow().kind !== 'net' || id !== shown.get(browser)) return
      await lazy.albums.net.remove(id)
      fetchMore()
    },
    look: () => openLook(),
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
  Services.obs.addObserver(hear, ACCOUNT)
  const hearSetting = (_subject, _topic, name) => ['clock', 'places', 'last', 'phone'].some(one => name === `custom.home.${one}`) && hear()
  prefs.addObserver('custom.home.', hearSetting)
  followFeatures(hear)

  const renewPhotos = async () => {
    for (const browser of gBrowser.tabs.map(({ linkedBrowser }) => linkedBrowser).filter(one => tellers.has(one) && isHome(one))) {
      const one = await photoFor(browser)
      try {
        tellers.get(browser)(one, 'photo')
      } catch {
        // This page is asleep. It asks by itself when it wakes up.
      }
    }
    waitForNext()
  }
  const hearPhotos = () => renewPhotos().catch(console.error)
  Services.obs.addObserver(hearPhotos, OTHER_PHOTO)
  for (const name of [KIND, PHOTOS]) prefs.addObserver(name, hearPhotos)

  let next
  /** The next photograph comes by itself while somebody has the page in sight. Whoever comes back to it later gets it then. */
  async function waitForNext() {
    clearTimeout(next)
    const left = isHome(gBrowser.selectedBrowser) ? await albumNow()?.left() : null
    clearTimeout(next)
    if (Number.isFinite(left)) next = setTimeout(() => document.hidden || hearPhotos(), left + 50)
  }

  window.addEventListener('unload', () => {
    clearTimeout(next)
    Services.obs.removeObserver(renew, MOVED)
    Services.obs.removeObserver(hear, ACCOUNT)
    Services.obs.removeObserver(hearPhotos, OTHER_PHOTO)
    prefs.removeObserver('custom.home.', hearSetting)
    for (const name of [KIND, PHOTOS]) prefs.removeObserver(name, hearPhotos)
  })
}
