/* Reads the favourites and the history of a Firefox on this computer. It has the same engine, so they lie in the same tables
 * as here. The functions are those of chrome-files.sys.mjs, and like there everything is only read. */

import { ask, inParts, listOf, quietCopy } from './chrome-files.sys.mjs'

/** Its folders that are always there, and where they are here. What lies in its menu shows here beside the other ones. But it has to stay in
 * the menu, or an account at Mozilla that has it there too would have everything twice. */
const PLACES = { toolbar_____: 'bar', menu________: 'menu', unfiled_____: 'other', mobile______: 'phone' }

export const favouritesIn = async folder => {
  const set = await ask(folder, 'places.sqlite', async database => {
    const rows = listOf(
      await database.execute(
        `SELECT b.guid AS guid, p.guid AS parent, b.type AS type, IFNULL(b.title, '') AS title, h.url AS address, b.dateAdded / 1000 AS added
         FROM moz_bookmarks b JOIN moz_bookmarks p ON p.id = b.parent LEFT JOIN moz_places h ON h.id = b.fk
         WHERE b.type = 2 OR (b.type = 1 AND h.url NOT GLOB 'place:*') ORDER BY b.parent, b.position`,
      ),
    )
    const all = new Map(
      rows.map(get => {
        const one = { theirs: get('guid'), title: get('title'), added: get('added') }
        return [one.theirs, get('type') === 2 ? { ...one, children: [] } : { ...one, address: get('address') }]
      }),
    )
    const found = { id: 'firefox', bar: [], menu: [], other: [], phone: [] }
    for (const get of rows) {
      const place = PLACES[get('parent')]
      if (place) found[place].push(all.get(get('guid')))
      else all.get(get('parent'))?.children?.push(all.get(get('guid')))
    }
    return found
  })
  return { sets: set ? [set] : [], isLocked: false }
}

const AT_ONCE = 1000

/** What it shows as history: nothing hidden, no parts of pages, nothing loaded anew, no files. */
const SHOWN = `h.hidden = 0 AND v.visit_type IN (1, 2, 3, 5, 6) AND (h.url GLOB 'http://*' OR h.url GLOB 'https://*' OR h.url GLOB 'file://*')`
/** One from a clock that was wrong would stand before all that come until then. */
const NOT_LATER = `v.visit_date <= (strftime('%s', 'now') + 1) * 1000000`
const FROM = `FROM moz_historyvisits v JOIN moz_places h ON h.id = v.place_id WHERE v.visit_date > :after AND ${NOT_LATER} AND ${SHOWN}`
const WAYS = { 2: 'TYPED', 3: 'BOOKMARK' }

/** The numbers of visits can be given again there, so what is new goes by the time. It does not say on which device a page
 * was opened. */
export async function visitsIn(folder, which, each) {
  const here = which.find(({ elsewhere }) => !elsewhere)
  if (!here) return
  await ask(folder, 'places.sqlite', database =>
    inParts(
      here.after,
      {
        count: async at => listOf(await database.execute(`SELECT COUNT(*) AS number ${FROM}`, { after: at }))[0]('number'),
        async next(at) {
          const rows = await database.execute(`SELECT v.visit_date AS date, v.visit_type AS way, h.url AS address, h.title AS title ${FROM} ORDER BY v.visit_date LIMIT ${AT_ONCE}`, { after: at })
          const visits = listOf(rows).map(get => ({ number: get('date'), time: Math.floor(get('date') / 1000), way: WAYS[get('way')] ?? 'LINK', address: get('address'), title: get('title') ?? '' }))
          // Several can have the same time. Those at the end wait for the next part, so that none of them is lost.
          const last = visits.at(-1)?.number
          const whole = visits.filter(({ number }) => number !== last)
          return visits.length === AT_ONCE && whole.length ? whole : visits
        },
      },
      (visits, state) => each(visits, state, here),
    ),
  )
}

export const picturesIn = (folder, addresses, each) =>
  ask(folder, 'favicons.sqlite', async database => {
    for (let at = 0; at < addresses.length; at += AT_ONCE) {
      const some = addresses.slice(at, at + AT_ONCE)
      const rows = await database.execute(
        `SELECT p.page_url AS address, i.icon_url AS picture, i.data AS data
         FROM moz_pages_w_icons p JOIN moz_icons_to_pages l ON l.page_id = p.id JOIN moz_icons i ON i.id = l.icon_id
         WHERE p.page_url IN (${some.map(() => '?').join()}) AND i.width <= 64 ORDER BY i.width`,
        some,
      )
      await each([...new Map(listOf(rows).map(get => [get('address'), { address: get('address'), picture: get('picture'), data: new Uint8Array(get('data')).toBase64() }])).values()])
    }
  })

export async function choicesIn(folder) {
  const written = await IOUtils.readUTF8(PathUtils.join(folder, 'prefs.js')).catch(() => '')
  return { hasBar: /"browser\.toolbars\.bookmarks\.visibility", "always"/.test(written) }
}

export const addressesIn = async () => []

/** Its other devices are known only to the account at Mozilla. */
export const devicesIn = async () => ({ devices: [], hears: false })

/* ---- For a browser that is just being made (people.mjs) everything can come as it lies there, with the passwords and the sign-ins,
 * because the engine is the same. It has to be in its place before that browser opens for the first time. */

/** Favourites and history, their pictures, the sign-ins, what was typed into fields, what sites may do, and the keys. */
const WHOLE = ['places.sqlite', 'favicons.sqlite', 'cookies.sqlite', 'formhistory.sqlite', 'permissions.sqlite', 'cert9.db', 'key4.db']
/** Every such file begins with these letters, unless it is locked as a whole. Then our engine could not start with it. */
const BEGINNING = 'SQLite format 3'
const PASSWORDS = 'logins.json'
/** The account at Mozilla stands among the passwords. Two browsers with one sign-in would throw each other out. */
const ACCOUNT = 'chrome://FirefoxAccounts'

/** Newer ones keep the passwords in another file (`logins.db`), which our engine cannot read. What still lies in the old one is from the day
 * on which that began. */
const KEPT_ELSEWHERE = /"signon\.storage\.rust\.active", true/

async function isPlain(path) {
  const beginning = await IOUtils.read(path, { maxBytes: BEGINNING.length }).catch(() => new Uint8Array())
  return new TextDecoder().decode(beginning) === BEGINNING
}

/** Puts everything of a Firefox into the folder of a new browser. Gives back { lacksPasswords } when those had to stay there. */
export async function copyInto(folder, target) {
  for (const name of WHOLE) {
    const from = PathUtils.join(folder, name)
    if (await isPlain(from)) await quietCopy(from, PathUtils.join(target, name))
  }
  // They open only with the key that lies beside them.
  if (!(await IOUtils.exists(PathUtils.join(target, 'key4.db')))) return {}
  if (KEPT_ELSEWHERE.test(await IOUtils.readUTF8(PathUtils.join(folder, 'prefs.js')).catch(() => ''))) return { lacksPasswords: true }
  const all = await IOUtils.readJSON(PathUtils.join(folder, PASSWORDS)).catch(() => null)
  if (all) await IOUtils.writeJSON(PathUtils.join(target, PASSWORDS), { ...all, logins: (all.logins ?? []).filter(({ hostname }) => hostname !== ACCOUNT) })
  return {}
}
