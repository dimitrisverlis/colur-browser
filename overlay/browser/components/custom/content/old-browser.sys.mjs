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

/** What reads the files of this person: { favouritesIn, visitsIn, picturesIn, choicesIn, addressesIn }. */
export const readerFor = ({ browser }) => (browser.id === 'firefox' ? lazy.Firefox : lazy.Chrome)

const PICTURES = 'chrome://browser/content/migration/brands/'

/** One of these lies in the folder of everybody who has used such a browser. */
const TRACES = ['History', 'Bookmarks', 'AccountBookmarks', 'EncryptedBookmarks2', 'EncryptedAccountBookmarks2']

const isUsed = async folder => (await Promise.all(TRACES.map(name => IOUtils.exists(PathUtils.join(folder, name))))).includes(true)

/** The names of the people, and the language in which that browser speaks. It writes this list anew every now and then, and in
 * that moment there may be half of one. A list that cannot be read is as good as none: then the usual folders are tried. */
async function listIn(folder, tries = 3) {
  try {
    const { profile, intl } = await IOUtils.readJSON(PathUtils.join(folder, 'Local State'))
    return { names: profile?.info_cache ?? {}, language: intl?.app_locale }
  } catch (error) {
    if (error.name === 'NotFoundError' || tries === 1) return { names: {} }
    await new Promise(resolve => lazy.setTimeout(resolve, 250))
    return listIn(folder, tries - 1)
  }
}

/** Nobody can read the account from this. It only shows later whether it is still the same one. */
const markOf = account => (account ? lazy.PlacesUtils.sha256(account).slice(0, 16) : '')

/** Their number for a colour also holds how much of it shines through. */
const colourOf = number => (Number.isInteger(number) ? `#${(number & 0xffffff).toString(16).padStart(6, '0')}` : '')

async function peopleOf({ place, id, name, image }) {
  const folder = await lazy.ChromeMigrationUtils.getDataPath(place)
  if (!folder) return []

  const { names, language } = await listIn(folder)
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
            colour: colourOf(one.profile_highlight_color),
            used: one.active_time ? new Date(one.active_time * 1000) : null,
          }
        : null
    }),
  )
  return found.filter(Boolean)
}

/* ---- Firefox. Its people have no accounts and mostly no names, so only its folders are asked, and when they were used. */

const FIREFOX = { win: ['AppData', 'Mozilla', 'Firefox'], macosx: ['ULibDir', 'Application Support', 'Firefox'], linux: ['Home', '.mozilla', 'firefox'] }

/** The parts of such a list of settings: { name: { key: value } }. */
const partsOf = words =>
  Object.fromEntries(
    words
      .split(/^\[(.+)\]\r?$/m)
      .slice(1)
      .flatMap((name, at, all) => (at % 2 ? [] : [[name, Object.fromEntries(all[at + 1].matchAll(/^(\w+)=(.*?)\r?$/gm).map(([, key, value]) => [key, value]))]])),
  )

async function peopleOfFirefox() {
  const [root, ...way] = FIREFOX[AppConstants.platform]
  const folder = PathUtils.join(Services.dirsvc.get(root, Ci.nsIFile).path, ...way)
  const list = PathUtils.join(folder, 'profiles.ini')
  if (!(await IOUtils.exists(list))) return []
  const people = Object.entries(partsOf(await IOUtils.readUTF8(list))).filter(([name, one]) => /^Profile\d+$/.test(name) && one.Path)
  const found = await Promise.all(
    people.map(async ([, { Name: name, Path: path, IsRelative: isRelative }]) => {
      const own = isRelative === '1' ? PathUtils.join(folder, ...path.split('/')) : path
      const about = await IOUtils.stat(PathUtils.join(own, 'places.sqlite')).catch(() => null)
      return about && { id: `firefox/${path}`, folder: own, title: name, used: new Date(about.lastModified) }
    }),
  )
  const all = found.filter(Boolean)
  // With only one of them its name means nothing to anybody.
  return all.map(({ title, ...one }) => ({ ...one, browser: { id: 'firefox', name: 'Firefox', image: '' }, name: all.length > 1 ? title : '', mail: '', account: '', colour: '' }))
}

/** Everybody who uses one of these browsers on this computer, whoever used it last first. */
export async function peopleElsewhere() {
  const found = await Promise.all(
    [...BROWSERS.map(browser => peopleOf(browser)), peopleOfFirefox()].map(people =>
      people.catch(error => {
        console.error(error)
        return []
      }),
    ),
  )
  return found.flat().sort((a, b) => (b.used ?? 0) - (a.used ?? 0))
}
