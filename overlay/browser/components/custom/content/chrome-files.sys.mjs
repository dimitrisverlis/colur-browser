/* Reads what Chrome, and every browser built like it, keeps in the folder of one person. It only reads, and only after
 * that person asked for it. The file with their passwords is never opened. */

import { readDevices } from './chrome-devices.sys.mjs'

export { wordForDevices } from './chrome-devices.sys.mjs'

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

/** They put a new file in the place of the old one. In that moment there may be none, or one that cannot be opened. But most people do
 * not have all of these files. */
async function readList(path, tries = 4) {
  try {
    return await IOUtils.readJSON(path)
  } catch (error) {
    if (tries === 1 || (isMissing(error) && tries < 4)) throw error
    await wait(isMissing(error) ? 50 : 250)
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

/** How many there are in each folder, one folder after the other. */
const sizesOf = one => (one?.children ? [one.children.length, ...one.children.flatMap(sizesOf)] : [])

/** A word for these favourites that is another one after every change among them. Their files are also written anew when somebody
 * only opens one of them. The sum in there does not say in which folder each of them is. */
export async function wordForFavourites(folder) {
  const words = SETS.map(async ({ open }) => {
    const path = PathUtils.join(folder, open)
    const state = await stateOf(path)
    if (!state) return ''
    const { checksum, roots } = await readList(path)
    return checksum ? `${checksum} ${Object.values(roots ?? {}).flatMap(sizesOf)}` : state
  })
  return JSON.stringify(await Promise.all(words))
}

/* ---- Their databases. They stay open in the other browser, which writes into them whenever it likes. A look into the
 * middle of that would show things that do not belong together. So a copy is taken in a quiet moment, and it is gone as
 * soon as it has been read. Whoever only has a short question can ask the database itself (askQuickly). */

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

/** So much of it at once. */
const PIECE = 4 * 1024 * 1024
/** In a file as large as this, these few bytes are locked by whoever has it open. There is never anything in them. */
const LOCKED = { at: 2 ** 30, size: 512 }

/** Copies a file piece by piece. When Windows does that in one go, nobody else can open the file for writing meanwhile. If the other
 * browser began at that moment, it would have to do without its history until the next time. */
async function copy(from, to) {
  await IOUtils.write(to, new Uint8Array())
  for (let at = 0; ; ) {
    const bytes = at === LOCKED.at ? new Uint8Array(LOCKED.size) : await IOUtils.read(from, { offset: at, maxBytes: PIECE })
    if (!bytes.length) return
    await IOUtils.write(to, bytes, { mode: 'append' })
    at += bytes.length
  }
}

/** Copies a database with everything beside it. Without one it gives back false. */
export async function quietCopy(from, to) {
  const look = () => Promise.all(PARTS.map(part => stateOf(from + part)))
  for (let left = TRIES; left; left--) {
    const before = await look()
    if (!before[0]) return false
    try {
      // The database comes first. If somebody writes into it meanwhile, the other two still know how it was before.
      for (const [at, part] of PARTS.entries()) {
        if (before[at]) await copy(from + part, to + part)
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
    return (await quietCopy(PathUtils.join(folder, name), path)) ? await askAt({ path }, work) : null
  } finally {
    await IOUtils.remove(place, { recursive: true, ignoreAbsent: true })
  }
}

async function askAt(how, work) {
  const database = await lazy.Sqlite.openConnection(how)
  try {
    return await work(database)
  } finally {
    await database.close()
  }
}

/** The first bytes of the journal from the moment in which changes go into the database itself. Until then they are all zero, and
 * afterwards the journal is empty again. */
const GOING_IN = [0xd9, 0xd5, 0x05, 0xf9, 0x20, 0xa1, 0x63, 0xd7]

/** How a database is now, as a word that is another one after every change. While changes go into it there is none. */
async function quietState(path) {
  const state = await stateOf(path)
  const beginning = await IOUtils.read(`${path}-journal`, { maxBytes: GOING_IN.length }).catch(() => [])
  return GOING_IN.every((byte, at) => beginning[at] === byte) ? null : state
}

/** Lets `work` ask the database itself, without a copy. A large history would otherwise be copied every few minutes. The answer
 * counts only when nothing has changed meanwhile, as far as Windows says, and when it is the same twice. So `work` asks briefly,
 * does nothing else, and gives back plain values. */
export async function askQuickly(folder, name, work) {
  const path = PathUtils.join(folder, name)
  // Each connection keeps what it has read, and two of them would share that.
  const once = async () => JSON.stringify((await askAt({ path, ignoreLockingMode: true, sharedMemoryCache: false }, work)) ?? null)
  for (let left = TRIES; left; left--) {
    if (await isBehind(path)) break
    const before = await quietState(path)
    if (before === '') return null
    try {
      if (before) {
        const answer = await once()
        if ((await once()) === answer && (await quietState(path)) === before) return JSON.parse(answer)
      }
    } catch (error) {
      // What was read in the middle of a change may make no sense at all.
      if ((await quietState(path)) === before) throw error
    }
    await wait(300)
  }
  return ask(folder, name, work)
}

/** With the newer kind of journal the newest is not in the database yet, sometimes for hours. Only a copy of both together tells. Google
 * tries that out with some people. */
const isBehind = async path => /^[1-9]/.test(await stateOf(`${path}-wal`))

/** Such a copy is not worth it every few minutes, only to see that somebody has stayed on a page. When it was taken last, and what the
 * word was. */
const SELDOM = 20 * 60 * 1000
const copied = new Map()

/** Whether that browser was cut off in the middle of a change, as by a power cut, and has not run since. Until then only a copy with the
 * journal beside it can be read. */
async function isCutOff(path) {
  const state = async () => String(await Promise.all([path, `${path}-journal`].map(stateOf)))
  if ((await quietState(path)) !== null) return false
  const before = await state()
  await wait(1000)
  return (await quietState(path)) === null && (await state()) === before
}

/** A word for the state of their history: the number of the last visit. It costs next to nothing to ask for it. */
export async function wordForHistory(folder) {
  const path = PathUtils.join(folder, 'History')
  const beside = (await isBehind(path)) ? '-wal' : (await isCutOff(path)) ? '-journal' : ''
  if (beside) {
    const last = copied.get(folder)
    if (last && Date.now() - last.when < SELDOM) return last.word
    const word = String(await Promise.all([path, path + beside].map(stateOf)))
    copied.set(folder, { word, when: Date.now() })
    return word
  }
  return String(await askQuickly(folder, 'History', async database => listOf(await database.execute("SELECT seq FROM sqlite_sequence WHERE name = 'visits'")).map(get => get('seq'))[0]))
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

/** What a database with visits can be asked: `from` which number on they are new, and `count` and `next` (inParts). It begins with the
 * visits after that number. Left to itself SQLite would rather go through all pages that were ever opened, every time. */
async function askerOf(database, { after = 0, time = 0, elsewhere = false }) {
  const names = listOf(await database.execute('PRAGMA table_info(visits)')).map(get => get('name'))
  // Older versions do not know where a visit was made.
  const hasDevice = names.includes('originator_cache_guid')
  if (elsewhere && !hasDevice) return null
  const device = hasDevice ? `AND IFNULL(v.originator_cache_guid, '') ${elsewhere ? '<>' : '='} ''` : ''
  const from = `FROM visits v CROSS JOIN urls u ON u.id = v.url WHERE v.id > :after AND ${SHOWN} ${device}`

  // Whoever clears the whole history there begins with the number one again. Then the last number is smaller than the one we
  // know, or that number belongs to another visit now. The numbers in the table are not enough for that, because the last
  // visits may have been deleted one by one. The database itself remembers which number was given last.
  const given = hasDevice ? "(SELECT seq FROM sqlite_sequence WHERE name = 'visits')" : 'NULL'
  const [last] = listOf(await database.execute(`SELECT IFNULL(${given}, IFNULL(MAX(id), 0)) AS id FROM visits`)).map(get => get('id'))
  const [same] = listOf(await database.execute(`SELECT visit_time / 1000 - ${SINCE_1601} AS time FROM visits WHERE id = :after`, { after })).map(get => get('time'))
  const isNew = last < after || (time && same !== undefined && same !== time)
  return {
    from: isNew ? 0 : after,
    count: async at => listOf(await database.execute(`SELECT COUNT(*) AS number ${from}`, { after: at }))[0]('number'),
    async next(at) {
      const rows = await database.execute(
        `SELECT v.id AS id, v.visit_time / 1000 - ${SINCE_1601} AS time, v.transition & 255 AS way, ${hasDevice ? "IFNULL(v.originator_cache_guid, '')" : "''"} AS device,
           u.url AS address, u.title AS title ${from} ORDER BY v.id LIMIT ${AT_ONCE}`,
        { after: at },
      )
      return listOf(rows).map(get => ({ number: get('id'), time: get('time'), way: WAYS[get('way')] ?? 'LINK', device: get('device'), address: get('address'), title: get('title') ?? '' }))
    },
  }
}

/** Calls `each` with some visits at a time, the oldest first, until there are no more or it gives back false. What is wanted stands in
 * `which`, one after the other: { after, time, elsewhere }. `after` is the number of the last one that is known and `time` its time, and
 * `elsewhere` asks for those from other devices instead of this one. `each` also hears which of these it is. With `isQuick` only a few
 * new ones are expected, and no copy is taken for them. */
export async function visitsIn(folder, which, each, { isQuick = false } = {}) {
  if (isQuick) {
    const few = await askQuickly(folder, 'History', async database => {
      const found = []
      for (const one of which) {
        const asker = await askerOf(database, one)
        if (asker && (await asker.count(asker.from)) > AT_ONCE) return null
        found.push(asker ? await asker.next(asker.from) : [])
      }
      return found
    })
    if (few) {
      for (const [at, visits] of few.entries()) if (visits.length && (await each(visits, { done: visits.length, all: visits.length }, which[at])) === false) return
      return
    }
  }
  await ask(folder, 'History', async database => {
    let isWanted = true
    for (const one of which) {
      const asker = isWanted && (await askerOf(database, one))
      if (asker) await inParts(asker.from, asker, async (visits, state) => (isWanted = (await each(visits, state, one)) !== false))
    }
  })
}

/* ---- The small pictures of pages */

async function picturesOf(database, addresses) {
  const rows = await database.execute(
    `SELECT m.page_url AS address, f.url AS picture, b.image_data AS data
     FROM icon_mapping m JOIN favicons f ON f.id = m.icon_id JOIN favicon_bitmaps b ON b.icon_id = f.id
     WHERE m.page_url IN (${addresses.map(() => '?').join()}) AND b.image_data NOTNULL ORDER BY b.width`,
    addresses,
  )
  // Each comes in a few sizes, the largest last.
  return [...new Map(listOf(rows).map(get => [get('address'), { address: get('address'), picture: get('picture'), data: new Uint8Array(get('data')).toBase64() }])).values()]
}

/** Calls `each` with { address, picture, data } for those of these addresses that have one, with the data as letters. With `isQuick`
 * no copy is taken. */
export async function picturesIn(folder, addresses, each, { isQuick = false } = {}) {
  if (isQuick && addresses.length <= AT_ONCE) return each((await askQuickly(folder, 'Favicons', database => picturesOf(database, addresses))) ?? [])
  return ask(folder, 'Favicons', async database => {
    for (let at = 0; at < addresses.length; at += AT_ONCE) await each(await picturesOf(database, addresses.slice(at, at + AT_ONCE)))
  })
}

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

/** The other devices of this person, with what is open there, and whether that browser hears of it (chrome-devices.sys.mjs). */
export const devicesIn = async folder => readDevices(folder, await settingsIn(folder))

/** Somebody can have chosen a phrase of their own for what goes to Google. There are two kinds of that, an old one and a new one. */
const OWN_PHRASES = [3, 4]
/** What stands there for an account that belongs to nobody's work or school. */
const NO_WORK = ['', 'NO_HOSTED_DOMAIN', 'google.com']

const hashOf = async words => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(words))).toBase64()

/** What decides in Chrome whether the history of somebody's other devices comes to this computer. `hasHistory` is whether that is on, or
 * undefined when nothing is known about it. It never comes for whoever has a phrase of their own (`hasPhrase`), or an account from work
 * or school (`isManaged`). `isPaused` is whether Chrome waits for them to sign in again. Whoever has been signed in for years may still
 * have the old kind of sign-in (`isOldKind`), with other switches for it. */
export async function obstaclesIn(folder) {
  const setting = await settingsIn(folder)
  const account = setting('google.services.account_id') ?? ''
  const isOldKind = setting('google.services.consented_to_sync') === true
  const chosen = account && setting('sync.selected_types_per_account')?.[await hashOf(account)]
  const isOn = isOldKind ? setting('sync.keep_everything_synced') !== false || setting('sync.typed_urls') === true : chosen?.['sync.typed_urls'] === true
  const work = (setting('account_info') ?? []).find(one => one.account_id === account)?.hd ?? ''
  return {
    hasHistory: isOldKind || account ? isOn : undefined,
    hasPhrase: OWN_PHRASES.includes(setting('sync.cached_passphrase_type')),
    isManaged: !NO_WORK.includes(work),
    isPaused: setting('sync.cached_persistent_auth_error') === true,
    isOldKind,
  }
}

/** A word for the state of their settings. */
export const wordForSettings = async folder => String(await Promise.all(['Preferences', 'Secure Preferences'].map(name => stateOf(PathUtils.join(folder, name)))))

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
