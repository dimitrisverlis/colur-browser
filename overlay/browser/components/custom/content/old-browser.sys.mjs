/* The other browsers on this computer and the people who use them. For this only their own list of names is read. What
 * somebody keeps there stays closed until that person asks for it (chrome-files.sys.mjs). */

import { AppConstants } from 'resource://gre/modules/AppConstants.sys.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { setTimeout: 'resource://gre/modules/Timer.sys.mjs' })
for (const [name, file] of Object.entries({ Chrome: 'chrome-files', Firefox: 'firefox-files' })) {
  ChromeUtils.defineLazyGetter(lazy, name, () => ChromeUtils.importESModule(`resource://custom/${file}.sys.mjs`))
}
ChromeUtils.defineESModuleGetters(lazy, {
  ChromeMigrationUtils: 'resource:///modules/ChromeMigrationUtils.sys.mjs',
  PlacesUtils: 'resource://gre/modules/PlacesUtils.sys.mjs',
})

/** A test has other browsers of its own, from the first moment on, and never looks at those of whoever works here. What people get believes
 * that too, but only while another program drives it (Marionette): that one can do anything here anyway. */
const isTest = !AppConstants.MOZ_REQUIRE_SIGNING || Services.env.exists('MOZ_MARIONETTE')
const forTests = isTest ? Services.prefs.getStringPref('custom.elsewhere.test', '') : ''
if (forTests) {
  const places = Services.dirsvc.QueryInterface(Ci.nsIProperties)
  for (const name of { win: ['LocalAppData', 'AppData'], macosx: ['ULibDir'], linux: ['Home'] }[AppConstants.platform]) {
    places.get(name, Ci.nsIFile)
    places.undefine(name)
    const folder = Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile)
    folder.initWithPath(forTests)
    places.set(name, folder)
  }
}

/** All of these are built like Chrome and keep the same files. `place` is the engine's word for the folder where they
 * lie, and `image` is its picture of them. */
const BROWSERS = [
  { id: 'chrome', name: 'Chrome', place: 'Chrome', image: 'chrome' },
  { id: 'edge', name: 'Edge', place: 'Edge', image: 'edge' },
  { id: 'brave', name: 'Brave', place: 'Brave', image: 'brave' },
  { id: 'opera', name: 'Opera', place: 'Opera', image: 'opera' },
  { id: 'opera-gx', name: 'Opera GX', place: 'Opera GX', image: 'operagx' },
  { id: 'vivaldi', name: 'Vivaldi', place: 'Vivaldi', image: 'vivaldi' },
  { id: 'chromium', name: 'Chromium', place: 'Chromium', image: 'chromium' },
  { id: 'chrome-beta', name: 'Chrome Beta', place: 'Chrome Beta', image: 'chrome' },
  { id: 'chrome-canary', name: 'Chrome Canary', place: 'Canary', image: 'canary' },
  { id: 'edge-beta', name: 'Edge Beta', place: 'Edge Beta', image: 'edgebeta' },
]

/** What reads the files of this person: { favouritesIn, visitsIn, picturesIn, choicesIn, addressesIn, devicesIn }. For somebody who can
 * be followed there are also { obstaclesIn, wordForFavourites, wordForHistory, wordForDevices, wordForSettings }. */
export const readerFor = ({ browser }) => (browser.isLikeFirefox ? lazy.Firefox : lazy.Chrome)

/** Whether one can see quickly what has changed there. From Firefox it would all have to be copied each time. */
export const canFollow = person => 'wordForHistory' in readerFor(person)

/** Whether that browser is open now. This file is only there for so long, beside its people. On other systems than Windows it has no such
 * file, and nothing is known. */
export const isOpen = async ({ folder }) => AppConstants.platform !== 'win' || (await Promise.all([PathUtils.parent(folder), folder].map(place => IOUtils.exists(PathUtils.join(place, 'lockfile'))))).includes(true)

const PICTURES = 'chrome://browser/content/migration/brands/'

const fromRoot = ([root, ...way]) => PathUtils.join(Services.dirsvc.get(root, Ci.nsIFile).path, ...way)

/** Where the engine does not look: a browser that it does not know on this system, and those that came to Linux as a package with a home of its
 * own (Flatpak). */
const packed = (name, ...way) => ['Home', '.var', 'app', name, 'config', ...way]
const ELSEWHERE = {
  macosx: { 'Chrome Beta': [['ULibDir', 'Application Support', 'Google', 'Chrome Beta']] },
  linux: {
    Chrome: [packed('com.google.Chrome', 'google-chrome')],
    Edge: [['Home', '.config', 'microsoft-edge'], packed('com.microsoft.Edge', 'microsoft-edge')],
    'Edge Beta': [['Home', '.config', 'microsoft-edge-beta']],
    Brave: [packed('com.brave.Browser', 'BraveSoftware', 'Brave-Browser')],
    Chromium: [packed('org.chromium.Chromium', 'chromium')],
    Opera: [packed('com.opera.Opera', 'opera')],
    Vivaldi: [packed('com.vivaldi.Vivaldi', 'vivaldi')],
  },
}[AppConstants.platform]

async function folderOf(place) {
  const known = await lazy.ChromeMigrationUtils.getDataPath(place)
  if (known) return known
  for (const way of ELSEWHERE?.[place] ?? []) if (await IOUtils.exists(fromRoot(way))) return fromRoot(way)
  return null
}

/** One of these lies in the folder of everybody who has used such a browser. */
const TRACES = ['History', 'Bookmarks', 'AccountBookmarks', 'EncryptedBookmarks2', 'EncryptedAccountBookmarks2']

const isUsed = async folder => (await Promise.all(TRACES.map(name => IOUtils.exists(PathUtils.join(folder, name))))).includes(true)

/** The names of the people, and the language in which that browser speaks. It puts a new list in the place of the old one every now and
 * then, and in that moment there is none, or half of one. `isRead` is whether there was one. Without it the usual folders are tried. */
async function listIn(folder, tries = 4) {
  try {
    const { profile, intl } = await IOUtils.readJSON(PathUtils.join(folder, 'Local State'))
    return { names: profile?.info_cache ?? {}, language: intl?.app_locale, isRead: true }
  } catch (error) {
    if (tries === 1) return { names: {}, isRead: false }
    await new Promise(resolve => lazy.setTimeout(resolve, error.name === 'NotFoundError' ? 50 : 250))
    return listIn(folder, tries - 1)
  }
}

/** Nobody can read the account from this. It only shows later whether it is still the same one. */
const markOf = account => (account ? lazy.PlacesUtils.sha256(account).slice(0, 16) : '')

/** Their number for a colour also holds how much of it shines through. */
const colourOf = number => (Number.isInteger(number) ? `#${(number & 0xffffff).toString(16).padStart(6, '0')}` : '')

async function peopleOf({ place, id, name, image }) {
  const folder = await folderOf(place)
  if (!folder || !(await IOUtils.exists(folder))) return []

  const { names, language, isRead } = await listIn(folder)
  const known = Object.entries(names).filter(([, one]) => !one.is_ephemeral && !one.is_omitted_from_profile_list)
  // Opera kept everything in the first folder for a long time and has no list of names there.
  const people = known.length ? known : [['Default', {}], ['', {}]]
  const browser = { id, name, language, image: `${PICTURES}${image}.png` }
  const found = await Promise.all(
    people.map(async ([at, one]) => {
      const own = at ? PathUtils.join(folder, at) : folder
      return (await isUsed(own))
        ? {
            id: `${id}/${at}`,
            browser,
            folder: own,
            name: one.gaia_name || one.name || '',
            mail: one.user_name ?? '',
            account: markOf(one.gaia_id || one.user_name),
            isKnown: isRead,
            colour: colourOf(one.profile_highlight_color),
            used: one.active_time ? new Date(one.active_time * 1000) : null,
          }
        : null
    }),
  )
  return found.filter(Boolean)
}

/* ---- Firefox, and those that were built from it as this one was. They keep the same files. Their people have no accounts and mostly no
 * names, so only their folders are asked, and when they were used. */

const FIREFOXES = [
  { id: 'firefox', name: 'Firefox', win: ['Mozilla', 'Firefox'], macosx: 'Firefox', linux: '.mozilla/firefox', packed: 'org.mozilla.firefox', newer: 'mozilla/firefox' },
  { id: 'zen', name: 'Zen', win: ['zen'], macosx: 'zen', linux: '.zen', packed: 'app.zen_browser.zen' },
  { id: 'waterfox', name: 'Waterfox', win: ['Waterfox'], macosx: 'Waterfox', linux: '.waterfox', packed: 'net.waterfox.waterfox' },
  { id: 'librewolf', name: 'LibreWolf', win: ['librewolf'], macosx: 'LibreWolf', linux: '.librewolf', packed: 'io.gitlab.librewolf-community' },
  { id: 'floorp', name: 'Floorp', win: ['Floorp'], macosx: 'Floorp', linux: '.floorp', packed: 'one.ablaze.floorp' },
]

/** Where one of these can keep the list of its people. On Linux that has changed with the years, and one from a package has a home of its own. */
function placesOf({ win, macosx, linux, packed, newer }) {
  if (AppConstants.platform === 'win') return [['AppData', ...win]]
  if (AppConstants.platform === 'macosx') return [['ULibDir', 'Application Support', macosx]]
  const own = ['.var', 'app', packed]
  const ways = [linux, [...own, linux], ['snap', packed.split('.').at(-1), 'common', linux], ...(newer ? [['.config', newer], [...own, 'config', newer]] : [])]
  return ways.map(way => ['Home', ...[way].flat().flatMap(part => part.split('/'))])
}

/** The parts of such a list of settings: { name: { key: value } }. */
const partsOf = words =>
  Object.fromEntries(
    words
      .split(/^\[(.+)\]\r?$/m)
      .slice(1)
      .flatMap((name, at, all) => (at % 2 ? [] : [[name, Object.fromEntries(all[at + 1].matchAll(/^(\w+)=(.*?)\r?$/gm).map(([, key, value]) => [key, value]))]])),
  )

async function peopleOfFirefox({ id, name: called, ...where }) {
  return (await Promise.all(placesOf(where).map(way => peopleIn(fromRoot(way), id, called)))).flat()
}

async function peopleIn(folder, id, called) {
  const list = PathUtils.join(folder, 'profiles.ini')
  if (!(await IOUtils.exists(list))) return []
  const people = Object.entries(partsOf(await IOUtils.readUTF8(list))).filter(([name, one]) => /^Profile\d+$/.test(name) && one.Path)
  const found = await Promise.all(
    people.map(async ([, { Name: name, Path: path, IsRelative: isRelative }]) => {
      const own = isRelative === '1' ? PathUtils.join(folder, ...path.split('/')) : path
      const about = await IOUtils.stat(PathUtils.join(own, 'places.sqlite')).catch(() => null)
      return about && { id: `${id}/${path}`, folder: own, title: name, used: new Date(about.lastModified) }
    }),
  )
  const all = found.filter(Boolean)
  // With only one of them its name means nothing to anybody.
  return all.map(({ title, ...one }) => ({ ...one, browser: { id, name: called, image: '', isLikeFirefox: true }, name: all.length > 1 ? title : '', mail: '', account: '', colour: '' }))
}

/** Everybody who uses one of these browsers on this computer, whoever used it last first. */
export async function peopleElsewhere() {
  const found = await Promise.all(
    [...BROWSERS.map(browser => peopleOf(browser)), ...FIREFOXES.map(browser => peopleOfFirefox(browser))].map(people =>
      people.catch(error => {
        console.error(error)
        return []
      }),
    ),
  )
  return found.flat().sort((a, b) => (b.used ?? 0) - (a.used ?? 0))
}
