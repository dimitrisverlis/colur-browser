/* What our home page shows, and what it asks the window for. The page itself knows nothing about this
 * person. The window tells it, and only our own page is told. */

import { followFeatures, has } from './features.mjs'
import { wayOf } from './home-layout.mjs'
import { hasPhotos, KIND, lookNow, PHOTOS } from './home-look.mjs'
import { fetchMore } from './home-net.mjs'
import { foldersOnHome, HOME_PREFS, homeNow, homeShape } from './home-parts.mjs'
import { siteOf } from './make.mjs'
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
/** So many of the last pages have room there, and so many beside something else. */
const LAST = 6
const BESIDE = 4
/** Of all folders of favourites on the page, with the folders in them. Thousands of pages would only keep it waiting. */
const MOST_KEPT = 240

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

/** Shows our home page, also when somebody has another one in its place. */
export function showHome() {
  if (isHome(gBrowser.selectedBrowser)) return
  gBrowser.selectedTab = gBrowser.visibleTabs.find(({ linkedBrowser }) => isHome(linkedBrowser)) ?? gBrowser.addTrustedTab(HOME)
}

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

const openHomes = () => gBrowser.tabs.map(({ linkedBrowser }) => linkedBrowser).filter(browser => tellers.has(browser) && isHome(browser))
function tellTo(browser, what, name) {
  try {
    tellers.get(browser)(what, name)
  } catch {
    // This page is asleep. It asks by itself when it wakes up.
  }
}

/** Where that field lies in the window, while the home page is the page in use. */
export function homeField(browser = gBrowser.selectedBrowser) {
  const field = isHome(browser) && fields.get(browser)
  if (!field) return null
  const { left, top } = browser.getBoundingClientRect()
  const { fullZoom: zoom } = browser
  return { left: left + field.left * zoom, top: top + field.top * zoom, width: field.width * zoom, zoom }
}

/* ---- Somebody arranges the page (arrange-home.mjs). It only says where each of its parts is, and the window does all the rest. */

const boxes = new WeakMap()
let arranging = null
const arranged = () => ({ isOn: Boolean(arranging), room: arranging?.room ?? 0 })

/** Meanwhile the page shows a place for every part, also for one that has nothing to show, and leaves `room` at its foot for the drawer. `hear()` is
 * called whenever something on it has another place. Nothing ends it. */
export function arrangeHome(how) {
  arranging = how
  for (const browser of openHomes()) tellTo(browser, arranged(), 'arrange')
}
/** { all, parts: { [id]: box } }, each box as { left, top, width, height } in the page, or null while it is not in front. */
export const homeBoxes = () => (isHome(gBrowser.selectedBrowser) ? (boxes.get(gBrowser.selectedBrowser) ?? null) : null)
export const scrollHome = by => tellTo(gBrowser.selectedBrowser, by, 'scroll')

/* ---- */

/** Without what came from the phone the page is still a home page. */
const NOTHING = { pages: [], isAny: true }
const fromPhone = many =>
  lastElsewhere(many).catch(error => {
    console.error(error)
    return NOTHING
  })

/** As much of a folder as the page can show: pages of the web, and folders with more of them. `room` says how many more there can be. */
function itemsOf({ children }, room, depth = 0) {
  const some = children.filter(({ isFolder, address }) => (isFolder ? depth < 4 : /^https?:/.test(address))).slice(0, room.left)
  room.left -= some.length
  return some.map(one => (one.isFolder ? { name: one.title, items: itemsOf(one, room, depth + 1) } : { address: one.address, name: one.title || siteOf(one.address) }))
}
const pagesOf = items => items.flatMap(one => (one.items ? pagesOf(one.items) : [one]))
async function foldersNow(find) {
  const room = { left: MOST_KEPT }
  const found = await Promise.all(foldersOnHome().map(async name => [name, await find(name)]))
  const all = found.filter(([, folder]) => folder).map(([name, folder]) => [name, { title: folder.name, items: itemsOf(folder, room) }])
  await Promise.all(all.flatMap(([, { items }]) => pagesOf(items)).map(async page => (page.image = await pictureOf(page.address))))
  return Object.fromEntries(all)
}

async function contents(findFolder) {
  const look = { easy: document.documentElement.hasAttribute('easy') }
  if (lazy.PrivateBrowsingUtils.isWindowPrivate(window)) return { ...look, isPrivate: true }
  // What it shows is for the person to say (home-parts.mjs).
  const layout = homeNow()
  const rows = layout.edges.home
  const [hasPlaces, hasLast, wantsPhone] = ['home:places', 'home:last', 'home:phone'].map(id => rows.some(line => line.includes(id)))
  const hasPhone = wantsPhone && has('phone')
  const manyOf = name => wayOf(layout, `home:${name}`).many
  const [usual, { pages: phone, isAny }, folders] = await Promise.all([hasPlaces ? usualPlaces(manyOf('places')) : [], hasPhone ? fromPhone(manyOf('phone') || BESIDE) : NOTHING, foldersNow(findFolder)])
  const open = gBrowser.tabs.map(({ linkedBrowser }) => linkedBrowser.currentURI.spec)
  // Without anything from the phone nothing of it stands beside the last pages.
  const isAlone = rows.some(line => line.includes('home:last') && line.every(id => id === 'home:last' || (id === 'home:phone' && !phone.length)))
  const last = hasLast ? await lastPages(manyOf('last') || (isAlone ? LAST : BESIDE), [...open, ...[...usual, ...phone].map(({ address }) => address)]) : []
  const withPicture = async place => ({ ...place, image: place.icon ? null : await pictureOf(place.address) })
  const [places, lastHere, lastThere] = await Promise.all([usual, last, phone].map(list => Promise.all(list.map(withPicture))))
  const lacksPhone = !isAny && lazy.waitsForPhone() && !prefs.getBoolPref(TOLD, false)
  return { ...look, places: hasPlaces ? places : null, last: lastHere, phone: lastThere, folders, lacksPhone, canRestore: hasLast && lazy.SessionStore.canRestoreLastSession }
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
 * phone, and `openLook()` the one in which somebody says what they want behind the page. `folders` are the favourites that can stand on it
 * (kept-part.mjs): `find(name)` gives one of them, and `follow(hear)` says when something in them has changed. */
export function buildHome({ ask, moved, openPhone, openLook, folders }) {
  nameUnnamed()
  const answers = {
    async ready(browser, hasPhoto, tell) {
      tellers.set(browser, tell)
      // Where everything stands comes first, so that nothing moves later.
      if (!lazy.PrivateBrowsingUtils.isWindowPrivate(window)) tell(homeShape(), 'shape')
      if (arranging) tell(arranged(), 'arrange')
      // The photograph is what fills the page, so it does not wait for all the rest.
      photoFor(browser, !hasPhoto).then(one => {
        tell(one, 'photo')
        waitForNext()
        fetchMore()
      }, console.error)
      const now = await contents(folders.find)
      told.set(browser, JSON.stringify(now))
      tell(now)
    },
    boxes(browser, found) {
      boxes.set(browser, found)
      if (browser === gBrowser.selectedBrowser) arranging?.hear()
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
      const show = async () => tell(await contents(folders.find))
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
    const open = openHomes()
    if (!['done', 'new', 'devices', 'pictures'].includes(what) || !open.length) return
    const now = await contents(folders.find)
    // Whoever is just looking at something there would lose it for nothing.
    const words = JSON.stringify(now)
    for (const browser of open.filter(one => told.get(one) !== words)) {
      tellTo(browser, now)
      told.set(browser, words)
    }
  }
  Services.obs.addObserver(renew, MOVED)
  // Pages of other devices also come with the account at Mozilla (account.sys.mjs).
  const hear = () => renew(null, '', 'devices').catch(console.error)
  Services.obs.addObserver(hear, ACCOUNT)
  /** The same parts at other places are there at once, and what is in them comes after that. */
  const reshape = () => {
    for (const browser of openHomes()) tellTo(browser, homeShape(), 'shape')
    hear()
  }
  const hearSetting = (_subject, _topic, name) => HOME_PREFS.includes(name) && !lazy.PrivateBrowsingUtils.isWindowPrivate(window) && reshape()
  prefs.addObserver('custom.home.', hearSetting)
  followFeatures(() => !lazy.PrivateBrowsingUtils.isWindowPrivate(window) && reshape())
  folders.follow(() => foldersOnHome().length && hear())

  const renewPhotos = async () => {
    for (const browser of openHomes()) tellTo(browser, await photoFor(browser), 'photo')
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
