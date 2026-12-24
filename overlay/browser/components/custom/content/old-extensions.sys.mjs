/* Which extensions somebody has in the other browser, and which of them can come here. What is fetched, from where, and
 * whether it is safe is decided in webstore.sys.mjs. */

import { settingsIn } from './chrome-files.sys.mjs'

/** Only a test puts another store here. */
export const Store = { open: () => ChromeUtils.importESModule('resource://custom/webstore.sys.mjs') }

/** They were installed by the person, and not by the browser itself, by a company, or from a folder. */
const FROM_STORE = 1

const read = async (...way) => IOUtils.readJSON(PathUtils.join(...way), { decompress: false })

const LONGEST_NAME = 100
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
  const [size] = Object.keys(icons ?? {}).map(Number).filter(one => one >= 32).sort((a, b) => a - b)
  if (!size || !/\.png$/i.test(icons[size])) return ''
  return `data:image/png;base64,${(await IOUtils.read(PathUtils.join(folder, ...wayTo(icons[size])))).toBase64()}`
}

/** What cannot be read of one of them is left out, and takes none of the others away. */
const orNothing = asked => asked.catch(() => '')

/** { id, name, image, isOn, isVpn } of each, without themes and apps. */
export async function extensionsOf({ folder, browser }) {
  const get = await settingsIn(folder)
  const all = Object.entries(get('extensions.settings') ?? {}).filter(([, one]) => one?.location === FROM_STORE && one.from_webstore && !one.was_installed_by_default && one.path)
  const found = await Promise.all(
    all.map(([id, { path, state, disable_reasons: reasons }]) =>
      orNothing(
        (async () => {
          const own = PathUtils.join(folder, 'Extensions', ...wayTo(path))
          const manifest = await read(own, 'manifest.json')
          if (manifest.theme || manifest.app) return null
          const [name, image] = await Promise.all([nameOf(manifest, own, browser.language), pictureOf(manifest, own)].map(orNothing))
          return {
            id,
            name: String(name || id).slice(0, LONGEST_NAME),
            image,
            isOn: state !== 0 && !(Array.isArray(reasons) ? reasons.length : reasons),
            isVpn: Array.isArray(manifest.permissions) && manifest.permissions.includes('proxy'),
          }
        })(),
      ),
    ),
  )
  return found.filter(Boolean)
}

/** The same with what can be done about each: { …, from: 'firefox' | 'chrome' | null, here, covered, instead, add(browser) }.
 * `instead` is the name of another extension that does the same work here. When two of theirs would lead to the same one, only one
 * of them stands there. */
export async function extensionsFor(person) {
  const all = await extensionsOf(person)
  if (!all.length) return []
  const offers = await Store.open().offersFor(all.map(({ id }) => id))
  const lines = all.map((one, at) => ({ ...one, ...offers[at], ...(offers[at].isOther ? { name: one.name, instead: offers[at].name } : { name: offers[at].name ?? one.name }) }))
  const isTheOne = one => {
    const same = lines.filter(({ twin }) => twin === one.twin)
    return one === (same.find(({ isOther }) => !isOther) ?? same[0])
  }
  return lines.filter(one => !one.twin || isTheOne(one)).sort((a, b) => a.name.localeCompare(b.name))
}
