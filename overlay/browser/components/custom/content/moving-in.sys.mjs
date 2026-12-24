/* Puts what somebody had in another browser among the favourites and the history here. It remembers what came from where.
 * So nothing comes twice, what was deleted or changed here stays that way, and all of it can be taken back. */

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  CAME: 'resource://custom/kept.sys.mjs',
  everythingKept: 'resource://custom/kept.sys.mjs',
  peopleElsewhere: 'resource://custom/old-browser.sys.mjs',
  PlacesUtils: 'resource://gre/modules/PlacesUtils.sys.mjs',
  readerFor: 'resource://custom/old-browser.sys.mjs',
  SINCE: 'resource://custom/kept.sys.mjs',
  Sqlite: 'resource://gre/modules/Sqlite.sys.mjs',
})

const { prefs } = Services

const DAY = 24 * 60 * 60 * 1000
/** For so long it can all be taken back. */
export const TAKE_BACK = 30 * DAY

/** Whoever draws a window about this hears here that something has changed: with `done` that everything is in its place, and
 * with `pictures` that only the small pictures of the pages have come. */
export const MOVED = 'custom-moved-in'
const tell = what => Services.obs.notifyObservers(null, MOVED, what)

/* ---- The memory: a small file beside the favourites and the history. It holds no address of a page, only marks. Nobody can
 * read one from them, but whoever has an address in mind could try whether it fits. So how a favourite looked is kept only as
 * long as it is here. */

const FILE = 'moved-in.sqlite'
const VERSION = 3
const TABLES = {
  // Where something came from. `visit` and `visitElsewhere` are the last visits that came, with their times, `phone` is whether
  // the pages of other devices are wanted too, and `missing` says what did not come (see below). `favourites` and `visits` count
  // everything that ever came, and `person` is whose favourites a file holds.
  sources: `id TEXT PRIMARY KEY, browser TEXT, name TEXT, mail TEXT, account TEXT, first INTEGER, latest INTEGER,
    visit INTEGER DEFAULT 0, visitTime INTEGER DEFAULT 0, visitElsewhere INTEGER DEFAULT 0, visitElsewhereTime INTEGER DEFAULT 0,
    phone INTEGER DEFAULT 0, missing TEXT DEFAULT '', favourites INTEGER DEFAULT 0, visits INTEGER DEFAULT 0, person TEXT DEFAULT ''`,
  // What each source calls a favourite, the name that is worked out for it, which one it is here, and how it looked there.
  favourites: 'source TEXT, theirs TEXT, name TEXT, ours TEXT, said TEXT, PRIMARY KEY (source, theirs)',
  // Every one of them here, once: whether it was made for this, and how it looked when both sides agreed. A folder that belongs to
  // no source any more, but still holds what another one brought, stays in here until it is empty.
  kept: 'ours TEXT PRIMARY KEY, isMade INTEGER, wrote TEXT',
  // The engine's number for a visit, and its time, because such a number can be given again.
  visits: 'visit INTEGER, source TEXT, date INTEGER, PRIMARY KEY (visit, source)',
}

async function open() {
  const memory = await lazy.Sqlite.openConnection({ path: FILE })
  try {
    // A part of it may be spoiled without anybody hearing of it before that part is needed.
    const [state] = await memory.execute('PRAGMA quick_check(1)')
    if (state.getResultByIndex(0) !== 'ok') throw new Error(`corrupt: ${state.getResultByIndex(0)}`)
    if ((await memory.getSchemaVersion()) !== VERSION) {
      await memory.executeTransaction(async () => {
        for (const [name, columns] of Object.entries(TABLES)) {
          await memory.execute(`DROP TABLE IF EXISTS ${name}`)
          await memory.execute(`CREATE TABLE ${name} (${columns}) WITHOUT ROWID`)
        }
        await memory.execute('CREATE INDEX favouritesHere ON favourites (ours)')
        await memory.setSchemaVersion(VERSION)
      })
    }
    return memory
  } catch (error) {
    await memory.close()
    throw error
  }
}

const place = () => PathUtils.join(PathUtils.profileDir, FILE)

let turn = Promise.resolve()

/** One piece of work after the other, and the memory is open only as long as one goes on. Whoever only wants to look
 * says what they get `otherwise`, when nothing ever came and there is no memory. */
function remember(work, ...otherwise) {
  const mine = turn.then(async () => {
    if (otherwise.length && !(await IOUtils.exists(place()))) return otherwise[0]
    const memory = await open().catch(async error => {
      if (!/corrupt|malformed|not a database/i.test(`${error.name} ${error.message}`)) throw error
      // Without it everything is still recognised, except for what was deleted here.
      console.error(error)
      await IOUtils.remove(place(), { ignoreAbsent: true })
      return open()
    })
    try {
      return await work(memory)
    } finally {
      marks.clear()
      await memory.close()
    }
  })
  turn = mine.catch(() => {})
  return mine
}

const listOf = (rows, ...names) => rows.map(row => Object.fromEntries(names.map(name => [name, row.getResultByName(name)])))

/** Those that were worked out for the present piece of work. Most are asked for several times. */
const marks = new Map()
function markOf(words) {
  if (!marks.has(words)) marks.set(words, lazy.PlacesUtils.sha256(words).slice(0, 8))
  return marks.get(words)
}

/* ---- Addresses */

const LONGEST_ADDRESS = 65_536
const LONGEST_TITLE = 4096

/** Pages of the other browser itself. Here nothing would open. */
const ONLY_THERE = /^(about|brave|chrome|chrome-extension|chrome-search|chrome-untrusted|devtools|edge|extension|opera|vivaldi|view-source):$/

/** The address as it is written here, or null when it leads nowhere here. */
function addressOf(written) {
  try {
    const { href, protocol } = new URL(written)
    return ONLY_THERE.test(protocol) || href.length > LONGEST_ADDRESS ? null : href
  } catch {
    return null
  }
}

const isPage = address => /^https?:/.test(address)

/* ---- Favourites. Each gets a name here that is worked out from its address and the second in which it was added, and a
 * folder from what it is called and that second. So it is the same one, whichever way it comes: from their files, from the
 * file that they write, or on another computer. */

const nameOf = (...parts) => lazy.CAME + lazy.PlacesUtils.sha256(parts.join('\n'), { format: 'base64url' }).slice(0, 12 - lazy.CAME.length)

const PLACES = { bar: 'toolbarGuid', other: 'unfiledGuid', phone: 'mobileGuid' }

/** Browsers do not agree about spaces around a title. */
const titleOf = ({ title }) => title.slice(0, LONGEST_TITLE).trim()

/** One that says nothing about its time is no new one. And nothing was added in the future, whatever the clock of a phone
 * says. */
const LONG_AGO = Date.UTC(2000, 0)
const whenAdded = ({ added }) => new Date(Math.min(added || LONG_AGO, Date.now()))

const everyoneIn = list => list.flatMap(one => [one, ...everyoneIn(one.children ?? [])])

/** What can change about one, in the order in which its marks are written down. */
const TRAITS = ['title', 'address', 'parent']
const marksOf = one => TRAITS.map(trait => markOf(one[trait])).join(' ')
/** For one that the person had here before. Nothing looks like this, so it is never changed from there. */
const NEVER = '- - -'

/** Works out what to add and what to change, without doing any of it. With `again` also what was deleted here comes back. */
async function compare(memory, source, sets, { withPrograms, again }) {
  const { bookmarks } = lazy.PlacesUtils
  const here = await lazy.everythingKept()
  const rows = listOf(await memory.execute('SELECT * FROM favourites'), 'source', 'theirs', 'name', 'ours', 'said')
  const known = new Map(rows.filter(row => row.source === source).map(row => [row.theirs, row]))
  /** Everything that ever came, from wherever: the name that is worked out for it → which one it is here. */
  const came = new Map(rows.map(({ name, ours }) => [name, ours]))
  const kept = new Map(listOf(await memory.execute('SELECT * FROM kept'), 'ours', 'isMade', 'wrote').map(({ ours, ...one }) => [ours, one]))

  /** `fresh` are those that are made now, and `back` those of them that were deleted here before. `changes` says which one gets
   * another { title, address, parent }. `gone` are the pages that stay away because they were deleted here, and `leftOut` those
   * that open nothing here. Both sets can have the same one, and it is told only once. */
  const plan = { rows: new Map(), kept: new Map(), additions: new Map(), fresh: new Set(), back: new Set(), changes: new Map(), leftOut: new Set(), programs: [], gone: new Set() }
  const note = (ours, one) => {
    kept.set(ours, one)
    plan.kept.set(ours, one)
  }
  /** What is new in a folder that is here already. */
  const into = guid => {
    if (!plan.additions.has(guid)) plan.additions.set(guid, [])
    return plan.additions.get(guid)
  }
  /** The same for each of their folders, which may first have to come itself. Both sets can have the same one. */
  const lists = new Map()
  /** What each folder gets this time, and from which set. */
  const coming = new Map()

  const oursOf = name => came.get(name) ?? name
  const secondOf = ({ added }) => Math.floor(added / 1000)

  /** Gives everyone in a set its mark for the memory and its name here. Two that are the same in all of that are still two: there
   * are people whose folders were all made in one second, when Chrome took them over from somewhere. */
  function nameAll(set) {
    const everyone = everyoneIn(Object.keys(PLACES).flatMap(root => set[root]))
    const rowOf = ({ theirs }) => known.get(`${set.id}:${theirs}`)
    const given = new Set(everyone.flatMap(one => rowOf(one)?.name ?? []))
    set.names = new Map()

    /** The folder here in which each of them would stand, once that has a name itself. */
    const placeOf = new Map(Object.entries(PLACES).flatMap(([root, id]) => set[root].map(one => [one, () => bookmarks[id]])))
    for (const one of everyone) for (const child of one.children ?? []) placeOf.set(child, () => set.names.has(one) && oursOf(set.names.get(one).name))

    /** For each address and second: its `names` up to the first that nobody ever had, where those `begin` that may still be free,
     * and which of them are `standing` in which folder here. A file can hold the same one thousands of times, and to look
     * through all of them for each would take minutes. */
    const worked = new Map()

    function workedFor(one) {
      const what = one.children ? `folder ${titleOf(one)}` : (addressOf(one.address) ?? one.address)
      const second = secondOf(one)
      const key = `${second} ${what}`
      if (!worked.has(key)) worked.set(key, { names: [], begin: 0, standing: new Map() })
      const all = worked.get(key)
      const { names, standing } = all
      const isUsed = name => given.has(name) || came.has(name) || here.has(name)
      while (!names.length || isUsed(names.at(-1))) {
        const name = nameOf(what, second, names.length)
        names.push(name)
        const parent = here.get(oursOf(name))?.parent
        if (!standing.has(parent)) standing.set(parent, new Set())
        standing.get(parent).add(name)
      }
      while (given.has(names[all.begin])) all.begin++
      return all
    }

    /** The name of the one that stands in the same place here, or else the first that is free. When there are several to choose
     * from and none of them stands there, it waits until the others have theirs. */
    function nameFor(one, isLast) {
      const { names, begin, standing } = workedFor(one)
      const place = placeOf.get(one)()
      const there = place ? standing.get(place) : null
      for (const name of there ?? []) {
        there.delete(name)
        if (!given.has(name)) return name
      }
      return isLast || begin === names.length - 1 ? names[begin] : null
    }

    // First those that stand in the same place here, and then the others in their order.
    for (const isLast of [false, true]) {
      for (const one of everyone.filter(each => !set.names.has(each))) {
        const name = rowOf(one)?.name ?? nameFor(one, isLast)
        if (!name) continue
        given.add(name)
        set.names.set(one, { name, theirs: `${set.id}:${one.theirs ?? name}` })
      }
    }
    /** What belongs to somebody in this set already. */
    set.taken = new Set([...given].map(oursOf))
  }

  /** One that a person would call the same: it stands in the same folder and leads to the same page. In one set such two are
   * really two. But the person may have kept it here too, and the sets can have noted different times for the same one. A folder
   * that came once and is called something else there by now is known by its second. */
  function likeOf({ isFolder, title, address, added }, folder, set) {
    const isFree = one => one.isFolder === isFolder && !set.taken.has(one.guid)
    const isLike = one => isFree(one) && (isFolder ? one.title === title : one.address === address)
    const children = here.get(folder.guid)?.children ?? []
    const renamed = isFolder && added ? children.filter(one => isFree(one) && kept.get(one.guid)?.isMade && secondOf(one) === secondOf({ added })) : []
    const like = children.find(isLike) ?? coming.get(folder.name)?.find(one => one.set !== set && isLike(one)) ?? (renamed.length === 1 ? renamed[0] : null)
    if (like) set.taken.add(like.guid)
    return like?.guid
  }

  /** What they changed since the last time is changed here too, unless the person has changed it here. When both sets have
   * changed the same thing the first one counts. */
  function follow(guid, before, said, { title, address }, folder) {
    const [was, is, wrote] = [before, said, kept.get(guid).wrote].map(marks => marks.split(' '))
    const now = { title, address, parent: folder.guid }
    const mine = here.get(guid)
    const change = {}
    const isDone = trait => plan.changes.get(guid)?.[trait] !== undefined
    for (const [at, trait] of TRAITS.entries()) {
      // How it looked there was forgotten when it was deleted here. By now it has come back from elsewhere.
      if (!before || was[at] === is[at] || markOf(mine[trait]) !== wrote[at] || now[trait] === null || isDone(trait)) continue
      wrote[at] = markOf(now[trait])
      if (now[trait] !== mine[trait]) change[trait] = now[trait]
    }
    note(guid, { ...kept.get(guid), wrote: wrote.join(' ') })
    // The folder has to be there before something can go into it.
    if (change.parent) folder.open()
    if (!Object.keys(change).length) return
    plan.changes.set(guid, { ...plan.changes.get(guid), ...change })
    // The other set can have it for the first time, and there it is called like this already.
    const { parent, ...looks } = change
    Object.assign(mine, looks)
  }

  /** Goes through one folder of theirs. `folder` is the same one here: its name, what they call it, and what gives the list
   * of what is new in it. It has no `guid` when it was deleted here. */
  function walk(set, list, folder) {
    for (const one of list) {
      const isFolder = Boolean(one.children)
      const title = titleOf(one)
      const address = isFolder ? '' : addressOf(one.address)
      if (address === null) {
        plan.leftOut.add(set.names.get(one).name)
        continue
      }
      if (!isFolder && !withPrograms && !isPage(address)) {
        plan.programs.push(title || address.slice(0, 40))
        continue
      }
      const { name, theirs } = set.names.get(one)
      const said = marksOf({ title, address, parent: folder.theirs })
      const made = { isMade: 1, wrote: marksOf({ title, address, parent: folder.name }) }
      const row = known.get(theirs)
      const isThere = guid => plan.fresh.has(guid) || here.has(guid)
      const guid = row?.ours ?? came.get(name) ?? (isThere(name) ? name : likeOf({ isFolder, title, address, added: one.added }, folder, set)) ?? name
      const isGone = kept.has(guid) && !isThere(guid)
      if (isGone && !isFolder && !again) plan.gone.add(guid)
      if (!kept.has(guid) || (isGone && !isFolder && again)) {
        // It is new, or it stands here from a time that nobody remembers, or it was the person's own.
        note(guid, guid === name || isGone ? made : { isMade: 0, wrote: NEVER })
        if (!isThere(guid)) {
          plan.fresh.add(guid)
          if (isGone) plan.back.add(guid)
          if (!coming.has(folder.name)) coming.set(folder.name, [])
          coming.get(folder.name).push({ guid, isFolder, title, address, set })
          if (!isFolder) folder.open().push({ guid, title, url: address, picture: one.picture, dateAdded: whenAdded(one) })
        }
      } else if (row && here.has(guid)) follow(guid, row.said, said, { title, address }, folder)
      came.set(name, guid)
      plan.rows.set(theirs, { name, ours: guid, said })
      if (!isFolder) continue

      // A folder comes with the first thing that comes in it, also one that was deleted here.
      if (here.has(guid)) lists.set(guid, () => into(guid))
      else if (!lists.has(guid)) {
        const children = []
        let isAdded = false
        lists.set(guid, () => {
          if (!isAdded) {
            folder.open().push({ guid, title, type: bookmarks.TYPE_FOLDER, dateAdded: whenAdded(one), children })
            note(guid, made)
          }
          isAdded = true
          return children
        })
      }
      if (plan.fresh.has(guid) && !one.children.length) lists.get(guid)()
      walk(set, one.children, { guid: isThere(guid) ? guid : null, name: guid, theirs, open: lists.get(guid) })
    }
  }

  // When somebody has just signed in there, their second set comes for the first time. Then the other one says first what has
  // changed in it, so that both are known by the same looks.
  const isKnown = ({ id }) => known.keys().some(theirs => theirs.startsWith(`${id}:`))
  for (const set of sets.toSorted((a, b) => isKnown(b) - isKnown(a))) {
    nameAll(set)
    for (const [root, id] of Object.entries(PLACES)) {
      const guid = bookmarks[id]
      walk(set, set[root], { guid, name: guid, theirs: root, open: () => into(guid) })
    }
  }
  return plan
}

const pagesOf = items => items.flatMap(item => (item.children ? pagesOf(item.children) : [item]))

/** `withPrograms` also takes what is no page of the internet: small programs and files. `again` also takes what was deleted
 * here. */
async function bringFavourites(memory, source, sets, { withPrograms, again = false }) {
  const { bookmarks } = lazy.PlacesUtils
  const plan = await compare(memory, source, sets, { withPrograms, again })
  const made = new Set()
  const added = []
  for (const [guid, children] of plan.additions) {
    if (!children.length) continue
    const pages = new Map(pagesOf(children).map(page => [page.guid, page]))
    for (const { guid: one } of await bookmarks.insertTree({ guid, children, source: bookmarks.SOURCES.IMPORT }, { fixupOrSkipInvalidEntries: true })) {
      made.add(one)
      if (pages.has(one)) added.push(pages.get(one))
    }
  }
  let changed = 0
  for (const [guid, { title, address, parent }] of plan.changes) {
    try {
      await bookmarks.update({
        guid,
        source: bookmarks.SOURCES.IMPORT,
        ...(title === undefined ? {} : { title }),
        ...(address ? { url: address } : {}),
        ...(parent ? { parentGuid: parent, index: bookmarks.DEFAULT_INDEX } : {}),
      })
      changed++
    } catch (error) {
      // The person may have put the one folder into the other here.
      console.error(error)
    }
  }

  const isThere = guid => !plan.fresh.has(guid) || made.has(guid)
  const rows = [...plan.rows].filter(([, { ours }]) => isThere(ours)).map(([theirs, row]) => ({ source, theirs, ...row }))
  const kept = [...plan.kept].filter(([ours]) => isThere(ours)).map(([ours, one]) => ({ ours, ...one }))
  await memory.executeTransaction(async () => {
    if (rows.length) await memory.executeCached('INSERT OR REPLACE INTO favourites VALUES (:source, :theirs, :name, :ours, :said)', rows)
    if (kept.length) await memory.executeCached('INSERT OR REPLACE INTO kept VALUES (:ours, :isMade, :wrote)', kept)
    // Those that come back were counted the first time, if they came from there.
    const back = added.filter(({ guid }) => plan.back.has(guid)).length
    await memory.execute('UPDATE sources SET favourites = MAX(favourites, :back) + :count WHERE id = :source', { source, back, count: added.length - back })
  })
  await forgetLooks(memory)
  return { added, changed, leftOut: plan.leftOut.size, programs: plan.programs, gone: plan.gone.size }
}

/** How those looked that were deleted here is nobody's business any more. They are recognised without it. */
async function forgetLooks(memory) {
  const here = await lazy.everythingKept()
  const rows = await memory.execute("SELECT DISTINCT ours FROM favourites JOIN kept USING (ours) WHERE said <> '' OR wrote <> ''")
  const gone = listOf(rows, 'ours').filter(({ ours }) => !here.has(ours))
  if (!gone.length) return
  await memory.executeTransaction(async () => {
    await memory.executeCached("UPDATE favourites SET said = '' WHERE ours = :ours", gone)
    await memory.executeCached("UPDATE kept SET wrote = '' WHERE ours = :ours", gone)
  })
}

/* ---- History */

const AT_ONCE = 1000

const keyOf = ({ time, address }) => `${time} ${address}`

/** Asks the connection on which visits are written. While somebody clears the history, new ones can end up in the middle of that
 * work, and all other connections see them only once it is done. */
const askWriter = (...what) => lazy.PlacesUtils.withConnectionWrapper('Moving in: which visits are here', database => database.execute(...what))

/** Which of these visits are here: what they are → their number. */
async function visitsHere(visits) {
  if (!visits.length) return new Map()
  const rows = await askWriter(
    `SELECT v.id AS id, v.visit_date / 1000 AS time, h.url AS address FROM moz_historyvisits v JOIN moz_places h ON h.id = v.place_id
     WHERE v.visit_date IN (${visits.map(() => '?').join()})`,
    visits.map(({ time }) => time * 1000),
  )
  const wanted = new Set(visits.map(keyOf))
  return new Map(listOf(rows, 'id', 'time', 'address').map(visit => [keyOf(visit), visit]).filter(([key]) => wanted.has(key)))
}

async function writeVisits(visits) {
  const { history } = lazy.PlacesUtils
  const pages = [...Map.groupBy(visits, ({ address }) => address)].map(([url, all]) => ({
    url,
    title: all.at(-1).title.slice(0, LONGEST_TITLE) || undefined,
    visits: all.map(({ time, way }) => ({ date: new Date(time), transition: history.TRANSITIONS[way] })),
  }))
  try {
    await history.insertMany(pages)
  } catch (error) {
    // The engine says so when it wanted none of them.
    if (!/No items were added/.test(error.message)) throw error
  }
}

/** Whether a history is kept here at all. The person can turn that off at any moment. */
const isOn = () => prefs.getBoolPref('places.history.enabled', true)

/** Gives back which pages came, how many visits, and whether that is all there was. */
async function bringVisits(memory, person, { elsewhere, progress, signal }) {
  const { id: source, folder } = person
  const column = elsewhere ? 'visitElsewhere' : 'visit'
  const [{ after, time: last }] = listOf(await memory.execute(`SELECT ${column} AS after, ${column}Time AS time FROM sources WHERE id = :source`, { source }), 'after', 'time')
  const result = { pages: new Set(), visits: 0, isWhole: true }
  await lazy.readerFor(person).visitsIn(folder, { after, time: last, elsewhere }, async (all, { done, all: total }) => {
    result.isWhole = !signal.aborted && isOn()
    if (!result.isWhole) return false
    const now = Date.now()
    const visits = all.map(visit => ({ ...visit, address: addressOf(visit.address), time: Math.min(visit.time, now) })).filter(({ address, time }) => address && time > 0)
    const before = await visitsHere(visits)
    const fresh = visits.filter(visit => !before.has(keyOf(visit)))
    if (fresh.length) await writeVisits(fresh)
    const there = await visitsHere(visits)
    const came = [...there].filter(([key]) => !before.has(key))
    for (const [, { address }] of came) result.pages.add(address)
    result.visits += came.length
    const rows = [...there.values()].map(({ id, time }) => ({ source, visit: id, date: time }))
    await memory.executeTransaction(async () => {
      if (rows.length) await memory.executeCached('INSERT OR REPLACE INTO visits (visit, source, date) VALUES (:visit, :source, :date)', rows)
      const { number, time } = all.at(-1)
      await memory.execute(`UPDATE sources SET ${column} = :number, ${column}Time = :time, visits = visits + :count WHERE id = :source`, { source, number, time, count: came.length })
    })
    progress({ part: 'history', done, all: total })
    return true
  })
  return result
}

/** The engine works out only little by little, in its own time, which pages are the usual ones. For the first few hundred it
 * does that now, so that the home page and the box know them right away. */
const FIRST_FEW = 500
const knowUsual = () => Cc['@mozilla.org/places/frecency-recalculator;1'].getService(Ci.nsIObserver).wrappedJSObject.recalculateSomeFrecencies({ chunkSize: FIRST_FEW })

/* ---- The small pictures of pages. They come last, and nobody waits for them. */

/** Of the pages in the history only so many get theirs. The others get it when somebody goes there. */
const MOST_PICTURES = 3000
const PICTURES_AT_ONCE = 100

async function keepPictures(pictures) {
  const { favicons } = lazy.PlacesUtils
  for (let at = 0; at < pictures.length; at += PICTURES_AT_ONCE) {
    await Promise.allSettled(
      pictures.slice(at, at + PICTURES_AT_ONCE).map(async ({ address, picture, data }) => {
        // One picture serves many pages of a site, so it keeps its own address where it has one.
        const from = /^https?:/.test(picture) && picture.length < 2000 ? picture : `fake-favicon-uri:${address}`
        await favicons.setFaviconForPage(...[address, from, data].map(one => Services.io.newURI(one)))
      }),
    )
  }
}

const picturesFrom = (person, addresses) =>
  lazy.readerFor(person).picturesIn(person.folder, addresses, found => keepPictures(found.map(({ data, ...one }) => ({ ...one, data: `data:image/png;base64,${new Uint8Array(data).toBase64()}` }))))

/* ---- Bringing it */

/** What did not come from somewhere, as words in the memory: `favourites` or `history` that could not be read, favourites that
 * are `locked` there, the `rest` of a history that was stopped on its way, and `off` when no history is kept here. */
const wordsOf = missing => missing.split(' ').filter(Boolean)
const setMissing = (memory, id, missing) => memory.execute('UPDATE sources SET missing = :missing WHERE id = :id', { id, missing: [...missing].join(' ') })

/** Writes down whose things these are. Gives back whether they want those of their phone too (`withPhone`), and whether the last
 * time ended before everything was here (`wasStopped`). */
async function note(memory, { id, browser, name, mail = '', account = '' }, { phone, missing = '', person = '' } = {}) {
  const [known] = listOf(await memory.execute('SELECT account, phone, missing FROM sources WHERE id = :id', { id }), 'account', 'phone', 'missing')
  // What somebody wanted who used this place before is not what this one wants.
  const wish = phone ?? (known?.account === account && Boolean(known.phone))
  const about = { id, browser: browser.name, name, mail, account, phone: Number(wish), missing, person, now: Date.now() }
  await memory.execute(
    `INSERT INTO sources (id, browser, name, mail, account, phone, missing, person, first, latest)
     VALUES (:id, :browser, :name, :mail, :account, :phone, :missing, :person, :now, :now)
     ON CONFLICT (id) DO UPDATE SET browser = excluded.browser, name = excluded.name, mail = excluded.mail, account = excluded.account,
       phone = excluded.phone, missing = excluded.missing, person = IIF(excluded.person = '', person, excluded.person), latest = excluded.latest`,
    about,
  )
  return { withPhone: wish, wasStopped: wordsOf(known?.missing ?? '').includes('rest') }
}

/** This place in the other browser is not used with the same account as when something came from there: which one it was, or ''
 * when there was none. Null means that it is still the same. Somebody can also have signed out, and somebody else goes on. */
export const wasSomebodyElse = ({ id, account }) =>
  remember(async memory => {
    const [known] = listOf(await memory.execute('SELECT name, mail, account FROM sources WHERE id = :id', { id }), 'name', 'mail', 'account')
    if (!known || known.account === account) return null
    return known.account ? known.mail || known.name : ''
  }, null)

/** Whether the pages of other devices should come too, the next time. */
export const wantPhone = (id, phone) => remember(memory => memory.execute('UPDATE sources SET phone = :phone WHERE id = :id', { id, phone: Number(phone) }), null)

/** Favourites that were kept long ago in another browser are not the newest ones here (kept.sys.mjs). */
function noteTime() {
  if (!prefs.prefHasUserValue(lazy.SINCE)) prefs.setStringPref(lazy.SINCE, String(Date.now()))
}

/** What goes on at this moment, for every window that shows it: { person, part, done, all, stop }, or { part: 'back' } while
 * something is taken back, or nothing. It goes on when that window is closed. */
export const now = { work: null }

/** Whoever had the bar with favourites there gets it here too, unless they have already chosen here (favourites-bar.mjs). It
 * goes away again together with what lay on it. */
const BAR = 'custom.favourites.bar'
const BAR_CAME = 'custom.favourites.bar.came'

function showBar() {
  if (prefs.prefHasUserValue(BAR)) return
  prefs.setBoolPref(BAR, true)
  prefs.setBoolPref(BAR_CAME, true)
}

async function hideEmptyBar() {
  if (!prefs.getBoolPref(BAR_CAME, false) || (await lazy.everythingKept()).get(lazy.PlacesUtils.bookmarks.toolbarGuid).children.length) return
  prefs.clearUserPref(BAR)
  prefs.clearUserPref(BAR_CAME)
}

/** Brings the favourites and the history of one person (old-browser.sys.mjs). With `phone` also what they opened on other
 * devices; when nothing is said about that, it is as they wanted it the last time. With `again` also the favourites that were
 * deleted here. What fails is told, and the rest comes all the same. Whoever asked for it may have closed their whole window
 * meanwhile (`from`). Then all others are told what came of it, under the name `late`. */
export function bringFrom(person, { phone, again = false, from, late } = {}) {
  const stopping = new AbortController()
  const work = { person, part: 'favourites', done: 0, all: 0, stop: () => stopping.abort() }
  const progress = state => {
    Object.assign(work, state)
    tell()
  }
  now.work = work
  // Whoever closes the browser meanwhile does not have to wait for it. What is still missing comes the next time.
  Services.obs.addObserver(work.stop, 'quit-application-granted')
  const ended = bringAll(person, { phone, again }, { progress, signal: stopping.signal }).finally(() => {
    Services.obs.removeObserver(work.stop, 'quit-application-granted')
    if (now.work === work) now.work = null
    tell('done')
  })
  tell()
  const tellOthers = result => from?.closed && Services.obs.notifyObservers({ wrappedJSObject: { result } }, late)
  ended.then(tellOthers, () => tellOthers(null))
  return ended
}

async function bringAll(person, { phone, again }, { progress, signal }) {
  const { choicesIn, favouritesIn } = lazy.readerFor(person)
  const missing = new Set()
  const favourites = { added: [], changed: 0, leftOut: 0, gone: 0 }
  const history = { pages: new Set(), visits: 0 }
  const pictures = []
  const showPictures = addresses => pictures.push(picturesFrom(person, addresses).catch(console.error).finally(() => tell('pictures')))
  const attempt = async (part, work) => {
    try {
      await work()
    } catch (error) {
      console.error(error)
      // Whoever closes the browser meanwhile takes the files away from this work. Nothing is wrong with them.
      missing.add(signal.aborted ? 'rest' : part)
    }
  }

  await remember(async memory => {
    // If the browser breaks down on the way, it says so afterwards.
    const { withPhone, wasStopped } = await note(memory, person, { phone, missing: 'rest' })
    await attempt('favourites', async () => {
      const { sets, isLocked, isBroken } = await favouritesIn(person.folder)
      if (isLocked) missing.add('locked')
      if (isBroken) missing.add('favourites')
      Object.assign(favourites, await bringFavourites(memory, person.id, sets, { withPrograms: true, again }))
    })
    // The bar and its small pictures do not wait for the history. If the browser ended on the way the last time, they may be missing
    // for all that came then.
    const theirs = wasStopped ? await pagesFrom(memory, person.id) : favourites.added.map(({ url }) => url)
    if (theirs.length) {
      if ((await choicesIn(person.folder).catch(console.error))?.hasBar) showBar()
      showPictures(theirs)
    }
    noteTime()
    await attempt('history', async () => {
      for (const elsewhere of withPhone ? [false, true] : [false]) {
        const { pages, visits, isWhole } = isOn() ? await bringVisits(memory, person, { elsewhere, progress, signal }) : { pages: new Set(), visits: 0 }
        history.pages = history.pages.union(pages)
        history.visits += visits
        if (isWhole) continue
        missing.add(isOn() ? 'rest' : 'off')
        return
      }
    })
    await setMissing(memory, person.id, missing)
  })

  await knowUsual().catch(console.error)
  if (history.pages.size) showPictures([...history.pages].slice(-MOST_PICTURES))
  return {
    favourites: { ...favourites, added: favourites.added.length },
    history: { pages: history.pages.size, visits: history.visits },
    missing: [...missing],
    pictures: Promise.all(pictures),
  }
}

/** The addresses of all pages among the favourites that came from there. */
async function pagesFrom(memory, source) {
  const here = await lazy.everythingKept()
  const rows = listOf(await memory.execute('SELECT DISTINCT ours FROM favourites WHERE source = :source', { source }), 'ours')
  return rows.flatMap(({ ours }) => here.get(ours)?.address || [])
}

/** Brings the favourites from a file that a browser has written (favourites-file.sys.mjs). Any page can save such a file, and
 * a small program in it would work with the rights of whichever page is in front. So at first only their names are given back
 * as `programs`, and they come `withPrograms`. With `again` also those come that were deleted here. `person` is whose favourites
 * these are, when that is known: they are not missing there any more, as long as this file is not taken back. */
export async function bringFile(name, { sets }, { person, withPrograms = false, again = false } = {}) {
  // Firefox gives all of its files the same name, and another file is another place from which something came.
  const inside = everyoneIn(sets.flatMap(set => Object.keys(PLACES).flatMap(root => set[root]))).map(({ title, address = '' }) => `${title} ${address}`)
  const source = { id: `file/${lazy.PlacesUtils.sha256([name, ...inside].join('\n')).slice(0, 12)}`, browser: { name: '' }, name }
  const { added, ...favourites } = await remember(async memory => {
    await note(memory, source, { person })
    return bringFavourites(memory, source.id, sets, { withPrograms, again })
  })
  noteTime()
  // From a browser that locks its favourites they come this way, and whoever had the bar there wants it here all the same.
  const whose = person && added.length ? (await lazy.peopleElsewhere().catch(() => [])).find(({ id }) => id === person) : null
  if (whose && (await lazy.readerFor(whose).choicesIn(whose.folder).catch(console.error))?.hasBar) showBar()
  tell('done')
  const pictures = keepPictures(added.filter(({ picture }) => picture?.startsWith('data:image/')).map(({ url, picture }) => ({ address: url, picture: '', data: picture })))
    .catch(console.error)
    .finally(() => tell('pictures'))
  return { id: source.id, favourites: { ...favourites, added: added.length }, pictures }
}

/* ---- Taking it back */

/** Which of the favourites that came from there can go. What the person has changed stays, and so does what another source
 * brought as well (`shared`). A folder goes only when nothing stays in it, also one that is left over from a source that was
 * taken back before. `hold` are the folders that stay only for what is shared. */
async function whatCanGo(memory, source, here) {
  const rows = await memory.execute(
    `SELECT ours, wrote, EXISTS (SELECT 1 FROM favourites WHERE ours = kept.ours AND source <> :source) AS isShared
     FROM kept WHERE isMade = 1 AND (ours IN (SELECT ours FROM favourites WHERE source = :source) OR ours NOT IN (SELECT ours FROM favourites))`,
    { source },
  )
  const all = listOf(rows, 'ours', 'wrote', 'isShared').filter(({ ours }) => here.has(ours))
  const looks = new Map(all.filter(({ isShared }) => !isShared).map(({ ours, wrote }) => [ours, wrote]))
  const isShared = new Set(all.filter(one => one.isShared).map(({ ours }) => ours))
  const isSame = one => looks.get(one.guid) === marksOf(one)
  const holdsShared = one => one.children.some(child => isShared.has(child.guid) || holdsShared(child))
  const [go, hold] = [new Set(), new Set()]
  const look = one => {
    const stays = one.children.filter(child => !look(child))
    if (isSame(one)) {
      if (!stays.length) go.add(one.guid)
      else if (holdsShared(one)) hold.add(one.guid)
    }
    return go.has(one.guid)
  }
  for (const guid of looks.keys()) look(here.get(guid))
  const pages = all.filter(({ ours }) => !here.get(ours).isFolder)
  const shared = pages.filter(({ ours }) => isShared.has(ours)).length
  const favourites = pages.filter(({ ours }) => go.has(ours)).length
  return { go, hold, favourites, shared, changed: pages.length - shared - favourites }
}

/** The visits that came only from there and are still here, moment by moment: { date, visits, mine }. All that somebody made in
 * the same moment are among `visits`. */
async function visitsFrom(memory, source) {
  // Those that another source brought as well stay for that one.
  const rows = await memory.execute(
    `SELECT visit, date FROM visits AS mine WHERE source = :source
     AND NOT EXISTS (SELECT 1 FROM visits WHERE visit = mine.visit AND date = mine.date AND source <> :source)`,
    { source },
  )
  const ours = new Map(listOf(rows, 'visit', 'date').map(({ visit, date }) => [visit, date * 1000]))
  if (!ours.size) return []
  const dates = [...ours.values()]
  const database = await lazy.PlacesUtils.promiseDBConnection()
  const all = await database.execute(
    `SELECT v.id AS id, v.visit_date AS date, h.url AS address FROM moz_historyvisits v JOIN moz_places h ON h.id = v.place_id
     WHERE v.visit_date BETWEEN :first AND :last ORDER BY v.visit_date`,
    { first: dates.reduce((a, b) => Math.min(a, b)), last: dates.reduce((a, b) => Math.max(a, b)) },
  )
  const isOurs = ({ id, date }) => ours.get(id) === date
  return [...Map.groupBy(listOf(all, 'id', 'date', 'address'), ({ date }) => date)].map(([date, visits]) => ({ date, visits, mine: visits.filter(isOurs) }))
}

/** Visits lie one after the other. Stretches in which all of them came from there go in one piece. */
async function removeVisits(memory, source) {
  const { history } = lazy.PlacesUtils
  let count = 0
  let stretch = null
  let long = 0
  const finish = async () => {
    long = 0
    if (stretch) await history.removeVisitsByFilter({ beginDate: new Date(stretch.first / 1000), endDate: new Date(stretch.last / 1000) })
    stretch = null
  }
  for (const { date, visits, mine } of await visitsFrom(memory, source)) {
    count += mine.length
    if (mine.length === visits.length) {
      stretch ??= { first: date }
      stretch.last = date
      long += mine.length
      // Everybody who shows the history hears of each piece, and in between the window can answer.
      if (long > AT_ONCE) await finish()
      continue
    }
    await finish()
    // Two pages in the same moment, and only one of them came from there.
    for (const { address } of mine) await history.removeVisitsByFilter({ url: address, beginDate: new Date(date / 1000), endDate: new Date(date / 1000) })
  }
  await finish()
  return count
}

/** Everything that came: who from, when, what is `missing`, and how much ever `came`. `favourites` of it can be taken back; those
 * that were `changed` here and those that came from elsewhere too (`shared`) are counted apart. `visits` were noted, but not all
 * of them have to be here still (whatGoes).
 * `wasThere` says that there was something, although it may all have been here before, and `byFile` that the favourites which
 * were locked there have come in a file instead. */
export const whatCame = () =>
  remember(async memory => {
    const here = await lazy.everythingKept()
    const names = ['id', 'browser', 'name', 'mail', 'first', 'latest', 'phone', 'missing', 'person', 'favourites', 'visits', 'visit', 'visitElsewhere']
    const sources = listOf(await memory.execute('SELECT * FROM sources ORDER BY latest DESC'), ...names)
    const count = async (table, id) => (await memory.execute(`SELECT COUNT(*) AS count FROM ${table} WHERE source = :id`, { id }))[0].getResultByName('count')
    const all = []
    for (const { id, browser, name, mail, first, latest, phone, missing, visit, visitElsewhere, favourites: broughtFavourites, visits: broughtVisits } of sources) {
      const { favourites, changed, shared } = await whatCanGo(memory, id, here)
      const byFile = sources.some(one => one.person === id && one.latest >= latest)
      all.push({
        id,
        browser,
        name,
        mail,
        first,
        latest,
        phone: Boolean(phone),
        missing: wordsOf(missing).filter(part => !byFile || !['locked', 'favourites'].includes(part)),
        byFile,
        came: { favourites: broughtFavourites, visits: broughtVisits },
        wasThere: visit + visitElsewhere > 0 || (await count('favourites', id)) > 0,
        favourites,
        changed,
        shared,
        visits: await count('visits', id),
        canGo: latest > Date.now() - TAKE_BACK,
      })
    }
    return all
  }, [])

/** How much would go if everything from there was taken back now, and how much would stay: { favourites, changed, shared, visits }. */
export const whatGoes = source =>
  remember(async memory => {
    const { favourites, changed, shared } = await whatCanGo(memory, source, await lazy.everythingKept())
    const visits = await visitsFrom(memory, source)
    return { favourites, changed, shared, visits: visits.reduce((sum, { mine }) => sum + mine.length, 0) }
  })

/** Takes back what came from there, except for what the person has changed since. After that it can all come again. */
export async function takeBack(source) {
  const work = { part: 'back' }
  now.work ??= work
  tell()
  const ended = remember(async memory => {
    const { bookmarks } = lazy.PlacesUtils
    const here = await lazy.everythingKept()
    const { go, hold, favourites, changed, shared } = await whatCanGo(memory, source, here)
    const top = [...go].filter(guid => !go.has(here.get(guid).parent))
    if (top.length) {
      await bookmarks.remove(top.map(guid => ({ guid })), { source: bookmarks.SOURCES.IMPORT })
      await hideEmptyBar()
    }
    const visits = await removeVisits(memory, source)
    await memory.executeTransaction(async () => {
      for (const table of ['favourites', 'visits']) await memory.execute(`DELETE FROM ${table} WHERE source = :source`, { source })
      await memory.execute('DELETE FROM sources WHERE id = :source', { source })
      const left = listOf(await memory.execute('SELECT ours FROM kept WHERE ours NOT IN (SELECT ours FROM favourites)'), 'ours').filter(({ ours }) => !hold.has(ours))
      if (left.length) await memory.executeCached('DELETE FROM kept WHERE ours = :ours', left)
    })
    return { favourites, changed, shared, visits }
  }).finally(() => {
    if (now.work === work) now.work = null
    tell('done')
  })
  // Whoever closes the browser meanwhile waits a moment for it. Half of it would look as if the person had deleted it.
  lazy.PlacesUtils.history.shutdownClient.jsclient.addBlocker(
    'Taking back what came from another browser',
    ended.catch(() => {}),
  )
  return ended
}

/** Whoever clears the history does not want its times kept here either, nor how favourites looked that are gone. And what is
 * still on its way does not come right behind that. */
export function forgetTraces() {
  now.work?.stop?.()
  return remember(async memory => {
    // Some may have come after the history was cleared. Those are here, and can still be taken back.
    const here = new Map(listOf(await askWriter('SELECT id, visit_date / 1000 AS date FROM moz_historyvisits'), 'id', 'date').map(({ id, date }) => [id, date]))
    const rows = here.size ? listOf(await memory.execute('SELECT visit, source, date FROM visits'), 'visit', 'source', 'date').filter(({ visit, date }) => here.get(visit) === date) : []
    await memory.executeTransaction(async () => {
      await memory.execute('DELETE FROM visits')
      if (rows.length) await memory.executeCached('INSERT INTO visits (visit, source, date) VALUES (:visit, :source, :date)', rows)
    })
    await forgetLooks(memory)
  }, null)
}
