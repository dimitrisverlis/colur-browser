// A folder that looks like the one of Chrome, with people, favourites, history and small pictures that nobody ever had.
// Its files are made like Chrome's own (version 159), so that a test never needs the real ones of whoever works here.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { number, writeLevelDb } from './leveldb.mjs'

/** Chrome counts the millionths of a second since 1601. */
export const chromeTime = ms => (BigInt(Math.round(ms)) + 11_644_473_600_000n) * 1000n

const FIRST = 0x10000000
const LAST = 0x20000000
/** How a visit came about: Chrome's number for it, and that it was not one step of a longer way. */
export const WAY = { link: FIRST | LAST, typed: 1 | FIRST | LAST, reload: 8 | FIRST | LAST, frame: 3 | FIRST | LAST, ledOn: FIRST }

const HISTORY = `
  CREATE TABLE urls(id INTEGER PRIMARY KEY AUTOINCREMENT, url LONGVARCHAR, title LONGVARCHAR, visit_count INTEGER DEFAULT 0 NOT NULL, typed_count INTEGER DEFAULT 0 NOT NULL, last_visit_time INTEGER NOT NULL, hidden INTEGER DEFAULT 0 NOT NULL);
  CREATE TABLE visits(id INTEGER PRIMARY KEY AUTOINCREMENT, url INTEGER NOT NULL, visit_time INTEGER NOT NULL, from_visit INTEGER, external_referrer_url TEXT, transition INTEGER DEFAULT 0 NOT NULL, segment_id INTEGER, visit_duration INTEGER DEFAULT 0 NOT NULL, incremented_omnibox_typed_score BOOLEAN DEFAULT FALSE NOT NULL, opener_visit INTEGER, originator_cache_guid TEXT, originator_visit_id INTEGER, originator_from_visit INTEGER, originator_opener_visit INTEGER, is_known_to_sync BOOLEAN DEFAULT FALSE NOT NULL, consider_for_ntp_most_visited BOOLEAN DEFAULT FALSE NOT NULL, visited_link_id INTEGER DEFAULT 0 NOT NULL, app_id TEXT);
  CREATE INDEX urls_url_index ON urls (url);
  CREATE INDEX visits_url_index ON visits (url);
  CREATE INDEX visits_time_index ON visits (visit_time);`

const FAVICONS = `
  CREATE TABLE favicons(id INTEGER PRIMARY KEY, url LONGVARCHAR NOT NULL, icon_type INTEGER DEFAULT 1);
  CREATE TABLE favicon_bitmaps(id INTEGER PRIMARY KEY, icon_id INTEGER NOT NULL, last_updated INTEGER DEFAULT 0, image_data BLOB, width INTEGER DEFAULT 0, height INTEGER DEFAULT 0, last_requested INTEGER DEFAULT 0);
  CREATE TABLE icon_mapping(id INTEGER PRIMARY KEY, page_url LONGVARCHAR NOT NULL, icon_id INTEGER);`

const WEB_DATA = `
  CREATE TABLE addresses (guid VARCHAR PRIMARY KEY, use_count INTEGER NOT NULL DEFAULT 0, use_date INTEGER NOT NULL DEFAULT 0, date_modified INTEGER NOT NULL DEFAULT 0, language_code VARCHAR, label VARCHAR, record_type INTEGER);
  CREATE TABLE address_type_tokens (guid VARCHAR, type INTEGER, value VARCHAR, verification_status INTEGER DEFAULT 0, observations BLOB, PRIMARY KEY (guid, type));`

/** Chrome's numbers for the pieces of an address. */
const PIECES = { given: 3, family: 5, name: 7, email: 9, phone: 14, town: 33, region: 34, code: 35, country: 36, company: 60, street: 77 }

/** A blue square, one by one. */
export const PICTURE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgCP/6HwAD8wJMlHKmvgAAAABJRU5ErkJggg==', 'base64')

let last = 0
const newGuid = () => `00000000-0000-4000-8000-${String(++last).padStart(12, '0')}`

/** What stands in the file: { title, address, added, guid } for a page, and { title, children } for a folder. */
const node = ({ title, address, added = 0, guid = newGuid(), children }) => ({
  date_added: String(chromeTime(added)),
  guid,
  id: String(++last),
  name: title,
  ...(children ? { type: 'folder', children: children.map(node) } : { type: 'url', url: address }),
})

/* What its devices tell each other, written as Chrome does it (components/sync/protocol): fields with a number, which hold a number,
 * words, or more fields. */

const SHAPES = { computer: 1, phone: 2, tablet: 3 }

const message = fields =>
  Buffer.concat(
    fields
      .filter(([, value]) => value !== undefined)
      .flatMap(([field, value]) => {
        if (typeof value === 'number') return [number(field * 8), number(BigInt.asUintN(64, BigInt(value)))]
        const bytes = Array.isArray(value) ? message(value) : Buffer.from(value)
        return [number(field * 8 + 2), number(bytes.length), bytes]
      }),
  )

/** Chrome names what belongs to a device by its id and a number, in a small box of its own (base::Pickle). */
function boxed(id, at) {
  const words = Buffer.from(id)
  const body = Buffer.alloc(8 + Math.ceil(words.length / 4) * 4)
  body.writeInt32LE(words.length, 0)
  words.copy(body, 4)
  body.writeInt32LE(at, body.length - 4)
  const size = Buffer.alloc(4)
  size.writeUInt32LE(body.length)
  return Buffer.concat([size, body])
}

const named = (name, rest = '') => Buffer.concat([Buffer.from(name), Buffer.from(rest)])

const VERSION = '159.0.8154.113'
/** Their numbers for Windows and Android. */
const SYSTEMS = { computer: 1, phone: 5, tablet: 5 }

/** Everything about one device: what it is, and what is open on it. Of a page only one step of its way shows. One that is `alone` has
 * never told its pages, and `wishes` are the numbers of what it wants to hear and tell. `agent` is how it calls itself, and `isOld` that
 * it still names its pages as before 2021. */
function aboutDevice({ id, name, kind = 'phone', seen = Date.now(), pages = [], isAlone = false, model = 'SM-0000', maker = 'maker', wishes = [50119], version = VERSION, system = SYSTEMS[kind], agent = 'Chrome', isOld = false }) {
  const tag = isOld ? `session_sync${id}` : id
  const shape = SHAPES[kind]
  const tabs = pages.map(({ address, title, when = seen, used = when, isClosed = false }, at) => ({
    isClosed,
    number: at + 5,
    fields: [
      [1, at + 5],
      [2, 1],
      [3, at],
      [4, 1],
      [7, [[2, 'https://earlier.test/'], [4, 'Before'], [9, when - 1000]]],
      [7, [[2, address], [4, title], [9, when]]],
      [7, [[2, 'https://later.test/'], [4, 'After'], [9, when - 500]]],
      [14, used],
    ],
  }))
  const session = [
    [named('sessions-dt-', boxed(tag, -1)), message([[1, tag], [2, [[2, [[1, 1], ...tabs.filter(({ isClosed }) => !isClosed).map(tab => [4, tab.number])]], [3, name], [5, shape]]], [4, -1]])],
    ...tabs.map(({ fields }, at) => [named('sessions-dt-', boxed(tag, at)), message([[1, tag], [3, fields], [4, at]])]),
  ]
  const about = [[1, id], [2, name], [4, agent], [5, version || undefined], [8, seen], [11, model], [12, maker], [14, wishes.map(wish => [2, wish])], [17, version ? [[1, version]] : undefined], [19, system], [20, shape]]
  return [[named('device_info-dt-', id), message(about)], ...(isAlone ? [] : session)]
}

class Person {
  constructor(folder) {
    this.folder = folder
    mkdirSync(folder, { recursive: true })
  }

  /** Writes a set of favourites: that of the computer, or that of the account. */
  favourites({ bar = [], other = [], phone = [] }, file = 'Bookmarks') {
    const root = (name, children) => node({ title: name, children })
    writeFileSync(path.join(this.folder, file), JSON.stringify({ checksum: '', roots: { bookmark_bar: root('Bookmarks bar', bar), other: root('Other bookmarks', other), synced: root('Mobile bookmarks', phone) }, version: 1 }))
  }

  remove(...names) {
    for (const name of names) rmSync(path.join(this.folder, name), { force: true })
  }

  #ask(name, tables, work) {
    const database = new DatabaseSync(path.join(this.folder, name))
    try {
      if (!database.prepare('SELECT COUNT(*) AS number FROM sqlite_master').get().number) database.exec(tables)
      database.exec('BEGIN')
      work(database)
      database.exec('COMMIT')
    } finally {
      database.close()
    }
  }

  /** Adds visits: { address, title, time, way, device, hidden }. */
  visits(all) {
    this.#ask('History', HISTORY, database => this.#write(database, all))
  }

  #write(database, all) {
    const known = database.prepare('SELECT id FROM urls WHERE url = ?')
    const page = database.prepare('INSERT INTO urls (url, title, visit_count, last_visit_time, hidden) VALUES (?, ?, 1, ?, ?)')
    const visit = database.prepare('INSERT INTO visits (url, visit_time, transition, originator_cache_guid) VALUES (?, ?, ?, ?)')
    for (const { address, title = address, time, way = WAY.link, device = '', hidden = 0 } of all) {
      const id = known.get(address)?.id ?? page.run(address, title, chromeTime(time), hidden).lastInsertRowid
      visit.run(id, chromeTime(time), way, device)
    }
  }

  /** Adds visits with the newer kind of journal, as Google tries it out with some people: they stay in a file beside the database. Gives
   * back what closes it. */
  visitsBehind(all) {
    const database = new DatabaseSync(path.join(this.folder, 'History'))
    database.exec('PRAGMA locking_mode = EXCLUSIVE; PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0')
    this.#write(database, all)
    return () => database.close()
  }

  /** So many pages that were only parts of other ones. Chrome keeps them too, and shows them nowhere. */
  many(count) {
    this.#ask('History', HISTORY, database => {
      const { last } = database.prepare('SELECT IFNULL(MAX(id), 0) AS last FROM urls').get()
      const each = `WITH RECURSIVE each (at) AS (SELECT 1 UNION ALL SELECT at + 1 FROM each WHERE at < ${count})`
      database.exec(`${each} INSERT INTO urls (id, url, title, last_visit_time) SELECT ${last} + at, 'https://part.test/' || at, 'A part', ${chromeTime(0)} FROM each`)
      database.exec(`${each} INSERT INTO visits (url, visit_time, transition, originator_cache_guid) SELECT ${last} + at, ${chromeTime(0)} + at, ${WAY.frame}, '' FROM each`)
    })
  }

  /** One of its files that makes no sense, as after a power cut. */
  broken(name, words = '') {
    writeFileSync(path.join(this.folder, name), words)
  }

  /** Deletes the newest visit as Chrome does it: the visit, and its page when no other one led there. */
  forgetNewest() {
    this.#ask('History', HISTORY, database => {
      const { id, url } = database.prepare('SELECT id, url FROM visits ORDER BY id DESC LIMIT 1').get()
      database.prepare('DELETE FROM visits WHERE id = ?').run(id)
      if (!database.prepare('SELECT COUNT(*) AS number FROM visits WHERE url = ?').get(url).number) database.prepare('DELETE FROM urls WHERE id = ?').run(url)
    })
  }

  /** Small pictures for these pages. */
  pictures(pages) {
    this.#ask('Favicons', FAVICONS, database => {
      for (const { address, picture } of pages) {
        const { lastInsertRowid: icon } = database.prepare('INSERT INTO favicons (url) VALUES (?)').run(picture)
        for (const width of [16, 32]) database.prepare('INSERT INTO favicon_bitmaps (icon_id, image_data, width, height) VALUES (?, ?, ?, ?)').run(icon, PICTURE, width, width)
        database.prepare('INSERT INTO icon_mapping (page_url, icon_id) VALUES (?, ?)').run(address, icon)
      }
    })
  }

  /** What stands in its settings, and in the ones that are watched over. */
  choices(settings, guarded = {}) {
    writeFileSync(path.join(this.folder, 'Preferences'), JSON.stringify(settings))
    writeFileSync(path.join(this.folder, 'Secure Preferences'), JSON.stringify(guarded))
  }

  /** Addresses for forms: { name, street, town, code, country, phone, email }. */
  addresses(all) {
    this.#ask('Web Data', WEB_DATA, database => {
      for (const address of all) {
        const guid = newGuid()
        database.prepare('INSERT INTO addresses (guid) VALUES (?)').run(guid)
        for (const [name, value] of Object.entries(address)) database.prepare('INSERT INTO address_type_tokens (guid, type, value) VALUES (?, ?, ?)').run(guid, PIECES[name], value)
      }
    })
  }

  /** What the devices of this person tell each other: { id, name, kind, seen, pages: [{ address, title, when, isClosed }] }. This
   * computer is one of them. `newer` says anew what some of them are and have open, and `hears` is whether this one hears of pages. */
  devices(all, newer = [], { hears = true } = {}) {
    const own = { id: 'this-computer', name: 'DESKTOP', kind: 'computer', pages: [{ address: 'https://here.test/', title: 'Open right here' }] }
    const state = message([[5, own.id], [9, 3]])
    writeLevelDb(path.join(this.folder, 'Sync Data', 'LevelDB'), {
      older: [[named('device_info-GlobalMetadata'), state], [named('sessions-GlobalMetadata'), hears ? state : message([[5, own.id]])], [named('web_apps-dt-one'), Buffer.from('something else')], ...[own, ...all].flatMap(one => aboutDevice(one))],
      newer: newer.flatMap(one => aboutDevice(one)),
    })
  }

  /** Files of an extension, and what the settings say about it. */
  extension(id, version, files) {
    const folder = path.join(this.folder, 'Extensions', id, version)
    for (const [name, contents] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(folder, name)), { recursive: true })
      writeFileSync(path.join(folder, name), typeof contents === 'string' || Buffer.isBuffer(contents) ? contents : JSON.stringify(contents))
    }
    return { from_webstore: true, location: 1, path: `${id}\\${version}`, state: 1 }
  }

  /** The database as it is while the other browser runs: open, locked, and in the middle of a change. */
  busy(name = 'History') {
    const database = new DatabaseSync(path.join(this.folder, name))
    database.exec('PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE; UPDATE urls SET visit_count = visit_count + 1')
    return () => {
      database.exec('ROLLBACK')
      database.close()
    }
  }
}

/** Where each of them keeps its data, inside the folder that the system has for that. */
const PLACES = {
  win32: { Chrome: ['Google', 'Chrome', 'User Data'], Edge: ['Microsoft', 'Edge', 'User Data'], Chromium: ['Chromium', 'User Data'], Firefox: ['Mozilla', 'Firefox'], Zen: ['zen'] },
  darwin: { Chrome: ['Application Support', 'Google', 'Chrome'], Edge: ['Application Support', 'Microsoft Edge'], Chromium: ['Application Support', 'Chromium'], Firefox: ['Application Support', 'Firefox'], Zen: ['Application Support', 'zen'] },
  linux: { Chrome: ['.config', 'google-chrome'], Edge: ['.config', 'microsoft-edge'], Chromium: ['.config', 'chromium'], Firefox: ['.mozilla', 'firefox'], Zen: ['.zen'] },
}[process.platform]
export const placeOf = (where, name) => path.join(where, ...PLACES[name])

/** Makes Chrome's folder inside `where`, or that of another one that is built like it. `people` holds what its list of names says, by the name
 * of their folder. */
export function oldBrowser(where, people, name = 'Chrome') {
  const folder = placeOf(where, name)
  mkdirSync(folder, { recursive: true })
  const names = all => writeFileSync(path.join(folder, 'Local State'), JSON.stringify({ profile: { info_cache: all, last_used: Object.keys(all)[0] } }))
  names(people)
  return { where, folder, names, people: Object.fromEntries(Object.keys(people).map(name => [name, new Person(path.join(folder, name))])) }
}

/** The same favourites as the file that Chrome writes when somebody asks it to. */
export function writtenFile({ bar = [], other = [], phone = [] }) {
  const escape = words => words.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
  const seconds = ms => Math.floor((ms ?? 0) / 1000)
  const list = (all, indent) => all.map(one => line(one, indent)).join('')
  const line = ({ title, address, added, children, picture }, indent) =>
    children
      ? `${indent}<DT><H3 ADD_DATE="${seconds(added)}" LAST_MODIFIED="0">${escape(title)}</H3>\n${indent}<DL><p>\n${list(children, `${indent}    `)}${indent}</DL><p>\n`
      : `${indent}<DT><A HREF="${escape(address)}" ADD_DATE="${seconds(added)}"${picture ? ` ICON="${picture}"` : ''}>${escape(title)}</A>\n`
  return `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<!-- This is an automatically generated file.
     It will be read and overwritten.
     DO NOT EDIT! -->
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
    <DT><H3 ADD_DATE="0" LAST_MODIFIED="0" PERSONAL_TOOLBAR_FOLDER="true">Bookmarks bar</H3>
    <DL><p>
${list(bar, '        ')}    </DL><p>
${list([...other, ...phone], '    ')}</DL><p>
`
}

/** A Firefox with one person in it, made with the tables of its version 153. `tables` is what the engine itself made. */
export function oldFirefox(where, name = 'abcd1234.default-release') {
  const place = placeOf(where, 'Firefox')
  const folder = path.join(place, 'Profiles', name)
  mkdirSync(folder, { recursive: true })
  writeFileSync(path.join(place, 'profiles.ini'), `[Install308046B0AF4A39CB]\r\nDefault=Profiles/${name}\r\nLocked=1\r\n\r\n[Profile1]\r\nName=default\r\nIsRelative=1\r\nPath=Profiles/never.default\r\n\r\n[Profile0]\r\nName=default-release\r\nIsRelative=1\r\nPath=Profiles/${name}\r\n\r\n[General]\r\nStartWithLastProfile=1\r\nVersion=2\r\n`)
  return folder
}
