/* Which extensions somebody has in another browser, or somebody else in this one, and which of them can come here. What is fetched, from
 * where, and whether it is safe is decided in webstore.sys.mjs and by the engine. */

import { settingsIn } from './chrome-files.sys.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  AddonManager: 'resource://gre/modules/AddonManager.sys.mjs',
  everybody: 'resource://custom/people.sys.mjs',
  peopleElsewhere: 'resource://custom/old-browser.sys.mjs',
  WebstorePackage: 'resource://custom/webstore-package.sys.mjs',
})

/** Only a test puts another store here. */
export const Store = { open: () => ChromeUtils.importESModule('resource://custom/webstore.sys.mjs') }

const read = async (...way) => IOUtils.readJSON(PathUtils.join(...way), { decompress: false })

const LONGEST_NAME = 100
const shortened = name => String(name).slice(0, LONGEST_NAME)

/** Of several sizes the smallest one that is still sharp here. */
const LEAST = 32
const sizeOf = icons =>
  Object.keys(icons ?? {})
    .map(Number)
    .filter(one => one >= LEAST)
    .sort((a, b) => a - b)[0]
const isPicture = name => /\.png$/i.test(name)
const asAddress = bytes => `data:image/png;base64,${bytes.toBase64()}`

/** What cannot be read of one of them is left out, and takes none of the others away. */
const orNothing = asked => asked.catch(() => '')

/* ---- Chrome and its relatives */

/** They were installed by the person, and not by the browser itself, by a company, or from a folder. */
const FROM_STORE = 1

/** The way to a file as they write it. None of it may lead out of its folder. */
const wayTo = path => path.split(/[\\/]/).filter(part => part && part !== '..')

/** Its name can stand in a file of its own for each language. */
async function nameOf({ name, default_locale: usual }, folder, language) {
  const [, key] = /^__MSG_(.+)__$/.exec(name) ?? []
  if (!key) return name
  for (const one of [language?.replace('-', '_'), language?.split('-')[0], usual, 'en'].filter(Boolean)) {
    const sentences = await read(folder, '_locales', one, 'messages.json').catch(() => null)
    const found = sentences && Object.keys(sentences).find(id => id.toLowerCase() === key.toLowerCase())
    if (found) return sentences[found].message
  }
  return ''
}

async function pictureOf({ icons }, folder) {
  const size = sizeOf(icons)
  return size && isPicture(icons[size]) ? asAddress(await IOUtils.read(PathUtils.join(folder, ...wayTo(icons[size])))) : ''
}

async function extensionsOfChrome({ folder, browser }) {
  const get = await settingsIn(folder)
  const all = Object.entries(get('extensions.settings') ?? {}).filter(([, one]) => one?.location === FROM_STORE && one.from_webstore && !one.was_installed_by_default && one.path)
  return Promise.all(
    all.map(([id, { path, state, disable_reasons: reasons }]) =>
      orNothing(
        (async () => {
          const own = PathUtils.join(folder, 'Extensions', ...wayTo(path))
          const manifest = await read(own, 'manifest.json')
          if (manifest.theme || manifest.app) return null
          const [name, image] = await Promise.all([nameOf(manifest, own, browser.language), pictureOf(manifest, own)].map(orNothing))
          return {
            id,
            name: shortened(name || id),
            image,
            isOn: state !== 0 && !(Array.isArray(reasons) ? reasons.length : reasons),
            isVpn: Array.isArray(manifest.permissions) && manifest.permissions.includes('proxy'),
          }
        })(),
      ),
    ),
  )
}

/* ---- Firefox, its relatives, and somebody else here. They keep one list of all, and each as one file that its maker has signed. */

/** As the engine wants them. Nothing else can be the name of a file. */
const ID = /^(?:\{[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\}|[\w.-]*@[\w.-]+)$/i
const fileOf = (folder, id) => PathUtils.join(folder, 'extensions', `${id}.xpi`)

const MOST = 256 * 1024

async function pictureInside(path, icons) {
  const size = sizeOf(icons)
  if (!size || !isPicture(icons[size])) return ''
  const zip = Cc['@mozilla.org/libjar/zip-reader;1'].createInstance(Ci.nsIZipReader)
  zip.open(await IOUtils.getFile(path))
  try {
    const name = wayTo(icons[size]).join('/')
    if (zip.getEntry(name).realSize > MOST) return ''
    const stream = Cc['@mozilla.org/binaryinputstream;1'].createInstance(Ci.nsIBinaryInputStream)
    stream.setInputStream(zip.getInputStream(name))
    return asAddress(Uint8Array.from(stream.readByteArray(stream.available())))
  } finally {
    zip.close()
  }
}

async function extensionsOfFirefox({ folder }) {
  const { addons = [] } = await read(folder, 'extensions.json').catch(error => {
    // Nobody there has ever had one.
    if (error.name === 'NotFoundError') return {}
    throw error
  })
  const all = addons.filter(({ id, type, location, hidden }) => type === 'extension' && location === 'app-profile' && !hidden && ID.test(id))
  return Promise.all(
    all.map(async ({ id, defaultLocale, icons, active, userDisabled }) => ({
      id,
      name: shortened(defaultLocale?.name || id),
      image: await orNothing(pictureInside(fileOf(folder, id), icons)),
      isOn: Boolean(active) && !userDisabled,
      isVpn: false,
    })),
  )
}

/** { id, name, image, isOn, isVpn } of each, without themes and apps. */
export const extensionsOf = async person => (await (person.browser.isLikeFirefox ? extensionsOfFirefox : extensionsOfChrome)(person)).filter(Boolean)

/* ---- What can be done about them */

/** The same as offersFor in webstore.sys.mjs, for what was made for this engine. Those of Chrome's store are known here by another name.
 * `spare` is the file that lies there, for when nobody offers it any more, or without the internet. */
async function offersForFirefox({ folder }, ids) {
  const { fetchFromFile, fetchFromMozilla, offersFor } = Store.open()
  const { idOf, isStoreId, nameOf: storeName } = lazy.WebstorePackage
  return Promise.all(
    ids.map(async id => {
      const file = fileOf(folder, id)
      const spare = async () => fetchFromFile(id, file)
      if (isStoreId(id)) return { ...(await offersFor([storeName(id)]))[0], id: storeName(id), twin: idOf(storeName(id)), isOther: false }
      const addon = await lazy.AddonManager.getAddonByID(id)
      const isHere = Boolean(addon && !(addon.pendingOperations & lazy.AddonManager.PENDING_UNINSTALL))
      return { id, from: 'firefox', here: isHere, covered: false, name: null, twin: id, isOther: false, fetch: () => fetchFromMozilla(id), spare }
    }),
  )
}

/** The same with what can be done about each: { …, person, from: 'firefox' | 'chrome' | null, here, covered, instead, fetch, spare }.
 * `instead` is the name of another extension that does the same work here. When two of theirs would lead to the same one, only one
 * of them stands there. */
export async function extensionsFor(person) {
  const all = await extensionsOf(person)
  if (!all.length) return []
  const ids = all.map(({ id }) => id)
  const offers = await (person.browser.isLikeFirefox ? offersForFirefox(person, ids) : Store.open().offersFor(ids))
  const lines = all.map((one, at) => ({ ...one, ...offers[at], person, ...(offers[at].isOther ? { name: one.name, instead: offers[at].name } : { name: offers[at].name ?? one.name }) }))
  const isTheOne = one => {
    const same = lines.filter(({ twin }) => twin === one.twin)
    return one === (same.find(({ isOther }) => !isOther) ?? same[0])
  }
  return lines.filter(one => !one.twin || isTheOne(one)).sort((a, b) => a.name.localeCompare(b.name))
}

/** Everybody who may have some: the others who have a browser here, and then those of other browsers. Only their names are read for this. */
export async function peopleWithExtensions() {
  const [here, elsewhere] = await Promise.all([lazy.everybody().catch(() => []), lazy.peopleElsewhere()])
  const ours = here.filter(({ isMe }) => !isMe).map(({ id, name, look, folder }) => ({ id: `here/${id}`, name, look, folder, mail: '', browser: { id: 'here', name: '', image: '', isLikeFirefox: true } }))
  return [...ours, ...elsewhere]
}
