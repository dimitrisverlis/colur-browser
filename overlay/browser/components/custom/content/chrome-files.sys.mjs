/* Reads what Chrome, and every browser built like it, keeps in the folder of one person. It only reads, and only after
 * that person asked for it. The file with their passwords is never opened. */

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  setTimeout: 'resource://gre/modules/Timer.sys.mjs',
  Sqlite: 'resource://gre/modules/Sqlite.sys.mjs',
})

const wait = ms => new Promise(resolve => lazy.setTimeout(resolve, ms))

/** Their clock counts the millionths of a second since 1601. */
const SINCE_1601 = 11_644_473_600_000

/** Such a time is too long for a number here, so its last three digits go while it is still written out. */
const timeOf = theirs => Math.max(0, Number(String(theirs ?? '').slice(0, -3)) - SINCE_1601)

const isMissing = error => error.name === 'NotFoundError'

/** They put a new file in the place of the old one. In that moment there may be none, or one that cannot be opened. */
async function readList(path, tries = 4) {
  try {
    return await IOUtils.readJSON(path)
  } catch (error) {
    if (isMissing(error) || tries === 1) throw error
    await wait(250)
    return readList(path, tries - 1)
  }
}

/* ---- Favourites. Whoever is signed in there has a second set, which belongs to the account. Newer versions lock both
 * files and take the open ones away, and then only the file that the browser itself writes helps (favourites-file.sys.mjs). */

const SETS = [
  { id: 'account', open: 'AccountBookmarks', locked: 'EncryptedAccountBookmarks2' },
  { id: 'computer', open: 'Bookmarks', locked: 'EncryptedBookmarks2' },
]

function favourite({ type, guid, name = '', url, date_added: added, children }) {
  const one = { theirs: guid, title: name, added: timeOf(added) }
  if (type === 'folder') return { ...one, children: (children ?? []).map(favourite) }
  return { ...one, address: url ?? '' }
}

/** Both sets, that of the account first: { sets: [{ id, bar, other, phone }], isLocked, isBroken }. When one of them is locked
 * or cannot be read, the other one is still there. */
export async function favouritesIn(folder) {
  const sets = []
  let isLocked = false
  let isBroken = false
  for (const { id, open, locked } of SETS) {
    try {
      const { bookmark_bar: bar, other, synced: phone } = (await readList(PathUtils.join(folder, open))).roots
      const [first, second, third] = [bar, other, phone].map(root => (root?.children ?? []).map(favourite))
      sets.push({ id, bar: first, other: second, phone: third })
    } catch (error) {
      if (isMissing(error)) isLocked ||= await IOUtils.exists(PathUtils.join(folder, locked))
      else {
        console.error(error)
        isBroken = true
      }
    }
  }
  return { sets, isLocked, isBroken }
}

/* ---- Their databases. They stay open in the other browser, which writes into them whenever it likes. A look into the
 * middle of that would show things that do not belong together. So a copy is taken in a quiet moment, and it is gone as
 * soon as it has been read. */

export const COPIES = PathUtils.join(PathUtils.localProfileDir, 'moving')

/** Besides the database itself: what is not in it yet, and how it was before a change that has not ended. */
const PARTS = ['', '-wal', '-journal']

const TRIES = 12

async function stateOf(path) {
  try {
    const { size, lastModified } = await IOUtils.stat(path)
    return `${size} ${lastModified}`
  } catch (error) {
    if (!isMissing(error)) throw error
    return ''
  }
}

async function quietCopy(from, to) {
  const look = () => Promise.all(PARTS.map(part => stateOf(from + part)))
  for (let left = TRIES; left; left--) {
    const before = await look()
    if (!before[0]) return false
    try {
      // The database comes first. If somebody writes into it meanwhile, the other two still know how it was before.
      for (const [at, part] of PARTS.entries()) {
        if (before[at]) await IOUtils.copy(from + part, to + part)
        else await IOUtils.remove(to + part, { ignoreAbsent: true })
      }
      if (String(await look()) === String(before)) return true
    } catch (error) {
      if (left === 1) throw error
    }
    await wait(300)
  }
  throw new Error(`Never quiet: ${PathUtils.filename(from)}`)
}

/** Lets `work` ask a copy of this database. Without such a file nothing is asked. */
export async function ask(folder, name, work) {
  await IOUtils.makeDirectory(COPIES, { ignoreExisting: true })
  const place = await IOUtils.createUniqueDirectory(COPIES, 'copy')
  try {
    const path = PathUtils.join(place, name)
    if (!(await quietCopy(PathUtils.join(folder, name), path))) return null
    const database = await lazy.Sqlite.openConnection({ path })
    try {
      return await work(database)
    } finally {
      await database.close()
    }
  } finally {
    await IOUtils.remove(place, { recursive: true, ignoreAbsent: true })
  }
}

export const listOf = rows => rows.map(row => name => row.getResultByName(name))

/* ---- History. Every visit has a number that is never used again, so what is new is what has a higher one. Visits from
 * a phone or another computer lie among them, with the mark of that device. */

/** What the other browser itself shows as history: no parts of pages, no pages that only led on, nothing loaded anew. */
const SHOWN = `u.hidden = 0 AND (v.transition & 0x20000000) AND (v.transition & 255) NOT IN (3, 4, 8)
  AND (u.url GLOB 'http://*' OR u.url GLOB 'https://*' OR u.url GLOB 'file://*')`

const AT_ONCE = 1000

/** Goes through visits part by part, until there are no more or `each` gives back false. `next` has those after a number,
 * and `count` how many these are altogether. */
export async function inParts(after, { count, next }, each) {
  let at = after
  let done = 0
  const all = await count(at)
  while (done < all) {
    const visits = await next(at)
    if (!visits.length) return
    done += visits.length
    at = visits.at(-1).number
    if ((await each(visits, { done, all })) === false) return
  }
}

/** Their numbers for the way that led to a page, with ours. Everything else counts as a link. */
const WAYS = { 1: 'TYPED', 2: 'BOOKMARK', 9: 'TYPED' }

/** Calls `each` with some visits at a time, the oldest first, until there are no more or it gives back false. `after` is
 * the number of the last one that is known and `time` its time, and `elsewhere` asks for those from other devices instead of
 * this one. */
export const visitsIn = (folder, { after = 0, time = 0, elsewhere = false }, each) =>
  ask(folder, 'History', async database => {
    const names = listOf(await database.execute('PRAGMA table_info(visits)')).map(get => get('name'))
    // Older versions do not know where a visit was made.
    if (elsewhere && !names.includes('originator_cache_guid')) return
    const device = names.includes('originator_cache_guid') ? `AND IFNULL(v.originator_cache_guid, '') ${elsewhere ? '<>' : '='} ''` : ''
    const from = `FROM visits v JOIN urls u ON u.id = v.url WHERE v.id > :after AND ${SHOWN} ${device}`

    // Whoever clears the whole history there begins with the number one again. Then the last number is smaller than the one we
    // know, or that number belongs to another visit now. The numbers in the table are not enough for that, because the last
    // visits may have been deleted one by one. The database itself remembers which number was given last.
    const given = names.includes('originator_cache_guid') ? "(SELECT seq FROM sqlite_sequence WHERE name = 'visits')" : 'NULL'
    const [last] = listOf(await database.execute(`SELECT IFNULL(${given}, IFNULL(MAX(id), 0)) AS id FROM visits`)).map(get => get('id'))
    const [same] = listOf(await database.execute(`SELECT visit_time / 1000 - ${SINCE_1601} AS time FROM visits WHERE id = :after`, { after })).map(get => get('time'))
    const isNew = last < after || (time && same !== undefined && same !== time)
    await inParts(
      isNew ? 0 : after,
      {
        count: async at => listOf(await database.execute(`SELECT COUNT(*) AS number ${from}`, { after: at }))[0]('number'),
        async next(at) {
          const rows = await database.execute(
            `SELECT v.id AS id, v.visit_time / 1000 - ${SINCE_1601} AS time, v.transition & 255 AS way, u.url AS address, u.title AS title ${from} ORDER BY v.id LIMIT ${AT_ONCE}`,
            { after: at },
          )
          return listOf(rows).map(get => ({ number: get('id'), time: get('time'), way: WAYS[get('way')] ?? 'LINK', address: get('address'), title: get('title') ?? '' }))
        },
      },
      each,
    )
  })

/* ---- The small pictures of pages */

/** Calls `each` with { address, picture, data } for those of these addresses that have one. */
export const picturesIn = (folder, addresses, each) =>
  ask(folder, 'Favicons', async database => {
    for (let at = 0; at < addresses.length; at += AT_ONCE) {
      const some = addresses.slice(at, at + AT_ONCE)
      const rows = await database.execute(
        `SELECT m.page_url AS address, f.url AS picture, b.image_data AS data
         FROM icon_mapping m JOIN favicons f ON f.id = m.icon_id JOIN favicon_bitmaps b ON b.icon_id = f.id
         WHERE m.page_url IN (${some.map(() => '?').join()}) AND b.image_data NOTNULL ORDER BY b.width`,
        some,
      )
      // Each comes in a few sizes, the largest last.
      const largest = new Map(listOf(rows).map(get => [get('address'), { address: get('address'), picture: get('picture'), data: get('data') }]))
      await each([...largest.values()])
    }
  })

/* ---- What somebody changed in the settings there, as far as it means something here */

/** They count in steps of a fifth. */
const sizeOf = level => (level ? 1.2 ** level : 1)

/** The size of letters that they call medium. */
const USUAL_LETTERS = 16

/** All settings of one person, as a function that gives the one with this name. */
export async function settingsIn(folder) {
  const lists = await Promise.all(
    ['Secure Preferences', 'Preferences'].map(name =>
      readList(PathUtils.join(folder, name)).catch(error => {
        if (!isMissing(error)) console.error(error)
        return {}
      }),
    ),
  )
  // Whoever is signed in there has some of them in the account.
  return path => {
    for (const list of lists.flatMap(one => [one.account_values, one])) {
      const value = list?.[path] ?? path.split('.').reduce((at, name) => at?.[name], list)
      if (value !== undefined) return value
    }
    return undefined
  }
}

/** { hasBar, size, sizes, downloads, asksWhere, search, restores }. Whatever is as that browser came is left out. */
export async function choicesIn(folder) {
  const get = await settingsIn(folder)
  const letters = (get('webkit.webprefs.default_font_size') ?? USUAL_LETTERS) / USUAL_LETTERS
  const whole = sizeOf(get('partition.default_zoom_level')?.x)
  const sizes = Object.entries(get('partition.per_host_zoom_levels')?.x ?? {}).map(([host, level]) => ({ host, size: sizeOf(level?.zoom_level ?? level) }))
  return {
    hasBar: get('bookmark_bar.show_on_all_tabs') === true,
    size: whole === 1 ? letters : whole,
    sizes: sizes.filter(({ host, size }) => host.includes('.') && Number.isFinite(size) && Math.abs(size - whole) > 0.01),
    downloads: get('download.default_directory') ?? '',
    asksWhere: get('download.prompt_for_download') === true,
    search: get('default_search_provider_data.template_url_data')?.short_name ?? '',
    restores: get('session.restore_on_startup') === 1,
  }
}

/* ---- Addresses for filling in forms. Each lies there in pieces, and every kind of piece has a number. */

const PIECES = { 3: 'given-name', 5: 'family-name', 7: 'name', 9: 'email', 14: 'tel', 30: 'line1', 31: 'line2', 33: 'address-level2', 34: 'address-level1', 35: 'postal-code', 36: 'country', 60: 'organization', 77: 'street-address' }

/** In the shape in which the engine keeps them here. */
export const addressesIn = async folder =>
  (await ask(folder, 'Web Data', async database => {
    const tables = listOf(await database.execute("SELECT name FROM sqlite_master WHERE type = 'table'")).map(get => get('name'))
    // Before 2023 they lay in other tables. Nobody has such an old one any more, except on a computer that is never used.
    if (!tables.includes('address_type_tokens')) return []
    const rows = listOf(await database.execute('SELECT guid, type, value FROM address_type_tokens')).map(get => ({ guid: get('guid'), piece: PIECES[get('type')], value: String(get('value') ?? '').trim() }))
    const all = Map.groupBy(
      rows.filter(({ piece, value }) => piece && value),
      ({ guid }) => guid,
    )
    return [...all.values()].map(pieces => {
      const { line1, line2, 'given-name': given, 'family-name': family, ...address } = Object.fromEntries(pieces.map(({ piece, value }) => [piece, value]))
      address.name ??= [given, family].filter(Boolean).join(' ')
      address['street-address'] ??= [line1, line2].filter(Boolean).join('\n')
      return Object.fromEntries(Object.entries(address).filter(([, value]) => value))
    })
  })) ?? []
