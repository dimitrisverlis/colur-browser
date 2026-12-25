/* The places of this person: what they keep, where they go often, and where they stopped last time. */

import { FIRST_PLACES } from './first-places.mjs'
import { siteOf } from './make.mjs'
import { language } from './texts.mjs'
import { otherKeyboard, plain } from './words.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  devicesNow: 'resource://custom/follow.sys.mjs',
  newestKept: 'resource://custom/kept.sys.mjs',
  notCleared: 'resource://custom/moving-in.sys.mjs',
  pagesThere: 'resource://custom/account.sys.mjs',
  timesElsewhere: 'resource://custom/moving-in.sys.mjs',
  wasClearedElsewhere: 'resource://custom/moving-in.sys.mjs',
  NewTabUtils: 'resource://gre/modules/NewTabUtils.sys.mjs',
  pagesElsewhere: 'resource://custom/moving-in.sys.mjs',
  PlacesUtils: 'resource://gre/modules/PlacesUtils.sys.mjs',
  SearchService: 'moz-src:///toolkit/components/search/SearchService.sys.mjs',
})

const DAY = 24 * 60 * 60 * 1000

const isWeb = address => /^https?:/.test(address)

/** One place, whether or not it is written with «www.» and a slash at the end. */
const keyOf = address => {
  const { pathname, search } = new URL(address)
  return siteOf(address) + pathname.replace(/\/$/, '') + search
}

/* ---- What this person changed about them: which ones should stay away, and in which order they stand. Only a mark of
 * each address is written down. Whoever clears the history does not find it here again. */

/** The same for every way to write an address, and nobody can read the address from it. */
function markOf(address) {
  const hash = Cc['@mozilla.org/security/hash;1'].createInstance(Ci.nsICryptoHash)
  const letters = new TextEncoder().encode(keyOf(address))
  hash.init(hash.SHA256)
  hash.update(letters, letters.length)
  return hash.finish(true).slice(0, 20)
}

const WITHOUT = 'custom.places.without'
const ORDER = 'custom.places.order'

const listOf = name => {
  try {
    return JSON.parse(Services.prefs.getStringPref(name, '[]'))
  } catch {
    return []
  }
}
const setList = (name, list) => Services.prefs.setStringPref(name, JSON.stringify(list.slice(0, 200)))

export const leaveOut = address => setList(WITHOUT, [markOf(address), ...listOf(WITHOUT)])
export const takeIn = address => setList(WITHOUT, listOf(WITHOUT).filter(one => one !== markOf(address)))
export const setOrder = addresses => setList(ORDER, addresses.map(markOf))

/** Up to `count` places: the newest favourites, then the sites visited most, then well known ones. */
export async function usualPlaces(count) {
  const without = new Set(listOf(WITHOUT))
  const enough = count + without.size
  const [kept, often] = await Promise.all([
    // Whoever still goes often to one that came from another browser finds it among the sites visited most.
    lazy.newestKept(enough),
    lazy.NewTabUtils.activityStreamLinks.getTopSites({
      numItems: enough,
      includeFavicon: false,
      // One visit may have been a mistake. A place is where somebody goes again and again.
      topsiteFrecency: lazy.PlacesUtils.history.pageFrecencyThreshold(30, 3, false),
    }),
  ])
  const seen = new Set()
  const keptSites = new Set(kept.map(({ address }) => siteOf(address)))
  const places = [
    ...kept.map(({ address, title }) => ({ address, name: title || siteOf(address) })),
    ...often.filter(({ url }) => !keptSites.has(siteOf(url))).map(({ url }) => ({ address: url, name: siteOf(url) })),
    ...FIRST_PLACES.map(place => ({ ...place, name: place.name[language] })),
  ]
    .filter(({ address }) => isWeb(address) && !without.has(markOf(address)))
    .filter(({ address }) => !seen.has(keyOf(address)) && seen.add(keyOf(address)))
    .slice(0, count)
  const order = listOf(ORDER)
  const rank = ({ address }) => (order.includes(markOf(address)) ? order.indexOf(markOf(address)) : order.length)
  return places.sort((a, b) => rank(a) - rank(b))
}

/** Of these pages those to which somebody wants to go back: no front pages, no searches, and first one of each site. */
async function worthIt(pages, count, without) {
  await lazy.SearchService.init()
  const seen = new Set(without.filter(isWeb).map(keyOf))
  const good = pages
    .filter(({ address, name }) => isWeb(address) && name && new URL(address).pathname.length > 1)
    .filter(({ address }) => !seen.has(keyOf(address)) && seen.add(keyOf(address)) && !lazy.SearchService.parseSubmissionURL(address).engine)
    .map(page => ({ ...page, site: siteOf(page.address) }))
  const sites = new Set()
  const first = good.filter(({ site }) => !sites.has(site) && sites.add(site))
  return [...new Set([...first, ...good])].slice(0, count)
}

const isPhone = ({ kind }) => kind === 'phone' || kind === 'tablet'

/** The `pages` this person looked at last on the phone, and those that are open there (phone.mjs). Of some accounts only the open ones
 * come. Without any from a phone they are those of another device. `isAny` says whether anything came from there at all, also when it was
 * cleared here since. */
export async function lastElsewhere(count) {
  const devices = [...lazy.devicesNow(), ...(await lazy.pagesThere().catch(() => []))]
  const there = devices.flatMap(({ pages, kind }) => pages.map(page => ({ ...page, kind })))
  const open = await lazy.notCleared(there)
  const pages = [...(await lazy.pagesElsewhere(60)), ...open].sort((a, b) => b.when - a.when)
  const theirs = pages.some(isPhone) ? pages.filter(isPhone) : pages
  const good = await worthIt(
    theirs.map(({ address, title, when, kind }) => ({ address, name: title || siteOf(address), when, kind })),
    count,
    [],
  )
  return { pages: good, isAny: [...pages, ...there].some(isPhone) || (devices.some(isPhone) && (await lazy.wasClearedElsewhere())) }
}

/** The pages this person looked at last on this computer. What they opened on the phone since then is somewhere else (lastElsewhere). */
export async function lastPages(count, without) {
  const since = Date.now() - 7 * DAY
  const [connection, elsewhere] = await Promise.all([
    lazy.PlacesUtils.promiseDBConnection(),
    // Without that memory the home page still has this list.
    lazy.timesElsewhere(since).catch(error => {
      console.error(error)
      return new Set()
    }),
  ])
  const rows = await connection.executeCached(
    `SELECT url, title, last_visit_date FROM moz_places
     WHERE last_visit_date > :since AND hidden = 0 AND title NOTNULL ORDER BY last_visit_date DESC LIMIT :most`,
    { since: since * 1000, most: 100 + Math.min(elsewhere.size, 1000) },
  )
  const pages = rows.map(row => ({ address: row.getResultByName('url'), name: row.getResultByName('title'), when: row.getResultByName('last_visit_date') / 1000 }))
  return worthIt(
    pages.filter(({ when }) => !elsewhere.has(when)),
    count,
    without,
  )
}

/** The picture of a page as data, for our home page, which cannot ask the browser for one. */
export async function pictureOf(address) {
  const found = await lazy.PlacesUtils.favicons.getFaviconForPage(Services.io.newURI(address), 64)
  return found?.dataURI.spec ?? null
}

/* ---- «φαψεβοοκ» */

export const WELL_KNOWN = `facebook.com youtube.com google.com gmail.com instagram.com skroutz.gr gov.gr wikipedia.org
  outlook.com yahoo.gr yahoo.com tiktok.com twitter.com linkedin.com netflix.com spotify.com booking.com airbnb.gr
  amazon.de ebay.com temu.com viber.com whatsapp.com messenger.com pinterest.com reddit.com paypal.com revolut.com
  alpha.gr eurobank.gr piraeusbank.gr nbg.gr efka.gov.gr aade.gr dypa.gov.gr eopyy.gov.gr cosmote.gr vodafone.gr nova.gr
  e-shop.gr plaisio.gr public.gr kotsovolos.gr efood.gr wolt.com box.gr xe.gr car.gr spitogatos.gr insomnia.gr
  protothema.gr in.gr kathimerini.gr tovima.gr tanea.gr ethnos.gr iefimerida.gr newsbomb.gr news247.gr newsit.gr
  sport24.gr gazzetta.gr sdna.gr ertflix.gr megatv.com antenna.gr alphatv.gr skai.gr star.gr meteo.gr chatgpt.com
  zoom.us microsoft.com office.com apple.com dropbox.com github.com stackoverflow.com`.split(/\s+/)

/** The same names written by ear, with Greek letters. */
const BY_EAR = {
  φεισμπουκ: 'facebook.com', γιουτουμπ: 'youtube.com', γιουτιουμπ: 'youtube.com', γκουγκλ: 'google.com', τζιμειλ: 'mail.google.com',
  ινσταγκραμ: 'instagram.com', σκρουτζ: 'skroutz.gr', τικτοκ: 'tiktok.com', νετφλιξ: 'netflix.com', βαιμπερ: 'viber.com',
  μεσεντζερ: 'messenger.com', μπουκινγκ: 'booking.com', γιαχου: 'yahoo.gr', τουιτερ: 'twitter.com', βικιπαιδεια: 'el.wikipedia.org',
  γουικιπιντια: 'el.wikipedia.org', τσατ: 'chatgpt.com', ιφουντ: 'efood.gr', αμαζον: 'amazon.de', λινκεντιν: 'linkedin.com',
}

const place = host => ({ address: `https://${host}/`, name: host.replace(/^www\./, '') })

/** The site that was meant when somebody typed Greek letters: written by ear, or with the keyboard in the
 * wrong language, if the same keys lead to a place this person knows or that everybody knows. */
export async function meantSite(words) {
  if (!/^[\p{Script=Greek};.\-\d/]{3,}$/u.test(words)) return null
  const heard = Object.keys(BY_EAR).find(name => name.startsWith(plain(words)))
  if (heard) return place(BY_EAR[heard])
  const meant = otherKeyboard(words)
  const connection = await lazy.PlacesUtils.promiseDBConnection()
  const known = await connection.executeCached(
    `SELECT host FROM moz_origins WHERE prefix IN ('http://', 'https://') AND (host LIKE :start OR host LIKE :www) ORDER BY frecency DESC LIMIT 1`,
    { start: `${meant}%`, www: `www.${meant}%` },
  )
  const host = known[0]?.getResultByName('host') ?? WELL_KNOWN.find(site => site.startsWith(meant))
  return host ? place(host) : null
}
