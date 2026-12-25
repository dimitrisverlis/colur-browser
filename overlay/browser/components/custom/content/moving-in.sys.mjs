/* Puts what somebody had in another browser among the favourites and the history here. It remembers what came from where.
 * So nothing comes twice, what was deleted or changed here stays that way, and all of it can be taken back. Whoever wants that gets
 * what is new there as well, again and again (follow.sys.mjs says when). */

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  CAME: 'resource://custom/kept.sys.mjs',
  deletedThere: 'resource://custom/account.sys.mjs',
  disconnect: 'resource://custom/google-link.sys.mjs',
  everythingKept: 'resource://custom/kept.sys.mjs',
  linkState: 'resource://custom/google-link.sys.mjs',
  lock: 'resource://custom/secret.sys.mjs',
  peopleElsewhere: 'resource://custom/old-browser.sys.mjs',
  PlacesUtils: 'resource://gre/modules/PlacesUtils.sys.mjs',
  readArchive: 'resource://custom/google-archive.sys.mjs',
  readerFor: 'resource://custom/old-browser.sys.mjs',
  endBridge: 'resource://custom/bridge.sys.mjs',
  SINCE: 'resource://custom/kept.sys.mjs',
  setTimeout: 'resource://gre/modules/Timer.sys.mjs',
  Sqlite: 'resource://gre/modules/Sqlite.sys.mjs',
  unlock: 'resource://custom/secret.sys.mjs',
})

const { prefs } = Services

const DAY = 24 * 60 * 60 * 1000
/** For so long it can all be taken back. */
export const TAKE_BACK = 30 * DAY

/** Whoever draws a window about this hears here that something has changed: with `done` that everything is in its place, with
 * `new` that something came by itself, and with `pictures` that only the small pictures of the pages have come. */
export const MOVED = 'custom-moved-in'
const tell = what => Services.obs.notifyObservers(null, MOVED, what)

/* ---- The memory: a small file beside the favourites and the history. It holds no address of a page, only marks. Nobody can
 * read one from them, but whoever has an address in mind could try whether it fits. So how a favourite looked is kept only as
 * long as it is here. */

const FILE = 'moved-in.sqlite'
const VERSION = 5
const TABLES = {
  // Where something came from. `visit` and `visitElsewhere` are the last visits that came, with their times, `phone` is whether
  // the pages of other devices are wanted too, and `missing` says what did not come (see below). `favourites` and `visits` count
  // everything that ever came, and `person` is whose favourites a file holds. `follow` is what of the new things keeps coming (see
  // ALL), and `looked` when somebody looked there last.
  sources: `id TEXT PRIMARY KEY, browser TEXT, name TEXT, mail TEXT, account TEXT, first INTEGER, latest INTEGER,
    visit INTEGER DEFAULT 0, visitTime INTEGER DEFAULT 0, visitElsewhere INTEGER DEFAULT 0, visitElsewhereTime INTEGER DEFAULT 0,
    phone INTEGER DEFAULT 0, missing TEXT DEFAULT '', favourites INTEGER DEFAULT 0, visits INTEGER DEFAULT 0, person TEXT DEFAULT '',
    follow INTEGER DEFAULT 0, looked INTEGER DEFAULT 0`,
  // What each source calls a favourite, the name that is worked out for it, which one it is here, and how it looked there.
  favourites: 'source TEXT, theirs TEXT, name TEXT, ours TEXT, said TEXT, PRIMARY KEY (source, theirs)',
  // Every one of them here, once: whether it was made for this, and how it looked when both sides agreed. A folder that belongs to
  // no source any more, but still holds what another one brought, stays in here until it is empty.
  kept: 'ours TEXT PRIMARY KEY, isMade INTEGER, wrote TEXT',
  // The engine's number for a visit, and its time, because such a number can be given again. `device` is where it was made. That says
  // nothing when it was made on this computer, or when nobody knows.
  visits: "visit INTEGER, source TEXT, date INTEGER, device TEXT DEFAULT '', PRIMARY KEY (visit, source)",
  // The devices: what they are called, and whether each is a `phone`, a `tablet`, another `computer`, or in truth this one (`here`).
  devices: 'id TEXT PRIMARY KEY, name TEXT, kind TEXT',
  // What was cleared here, from one moment to another: all pages without a `page`, or else only one, as a mark.
  cleared: 'page TEXT, first INTEGER, last INTEGER, PRIMARY KEY (page, first)',
  // The key for those marks, which only opens for this person on this computer.
  locks: 'name TEXT PRIMARY KEY, words TEXT',
  // The favourites that somebody has taken back. For an account at Mozilla they are deleted, but they may still come again.
  back: 'ours TEXT PRIMARY KEY',
}
const ORDERS = ['CREATE INDEX favouritesHere ON favourites (ours)', "CREATE INDEX visitsElsewhere ON visits (date) WHERE device <> ''", 'CREATE INDEX visitsOf ON visits (source, date)']

/** What an older memory lacks. It is the only place that knows what was deleted here, so it is never thrown away. */
const LACKS = {
  3: [
    'ALTER TABLE sources ADD COLUMN follow INTEGER DEFAULT 0',
    'ALTER TABLE sources ADD COLUMN looked INTEGER DEFAULT 0',
    "ALTER TABLE visits ADD COLUMN device TEXT DEFAULT ''",
    ...['devices', 'cleared', 'locks', 'back'].map(name => `CREATE TABLE ${name} (${TABLES[name]}) WITHOUT ROWID`),
    ...ORDERS.slice(1),
  ],
  4: [`CREATE TABLE IF NOT EXISTS back (${TABLES.back}) WITHOUT ROWID`],
}

/** Whoever closes this file last has it alone for a few milliseconds, and nobody else can open it just then. */
const SHUT = 20
const PATIENCE = 5000

async function openFile(how) {
  const end = Date.now() + PATIENCE
  for (;;) {
    try {
      return await lazy.Sqlite.openConnection({ path: FILE, ...how })
    } catch (error) {
      if (error.result !== Cr.NS_ERROR_STORAGE_BUSY || Date.now() > end) throw error
      await new Promise(resolve => lazy.setTimeout(resolve, SHUT))
    }
  }
}

async function open() {
  const memory = await openFile()
  try {
    // A part of it may be spoiled without anybody hearing of it before that part is needed.
    const [state] = await memory.execute('PRAGMA quick_check(1)')
    if (state.getResultByIndex(0) !== 'ok') throw new Error(`corrupt: ${state.getResultByIndex(0)}`)
    // So others can look into it while something is written.
    await memory.execute('PRAGMA journal_mode = WAL')
    const version = await memory.getSchemaVersion()
    if (version < VERSION) {
      const all = Object.entries(TABLES).flatMap(([name, columns]) => [`DROP TABLE IF EXISTS ${name}`, `CREATE TABLE ${name} (${columns}) WITHOUT ROWID`])
      await memory.executeTransaction(async () => {
        for (const sentence of LACKS[version] ?? [...all, ...ORDERS]) await memory.execute(sentence)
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

/** One piece of work after the other, and the memory is open only as long as one goes on. `otherwise` is what comes back when nothing ever
 * came and there is no memory. Without that it is made. */
function remember(work, ...otherwise) {
  const mine = turn.then(async () => {
    if (otherwise.length && !(await IOUtils.exists(place()))) return otherwise[0]
    const memory = await open().catch(async error => {
      if (!/corrupt|malformed|not a database/i.test(`${error.name} ${error.message}`)) throw error
      // Without it everything is still recognised, except for what was deleted here.
      console.error(error)
      await Promise.allSettled(looking)
      for (const part of ['', '-wal', '-shm']) await IOUtils.remove(place() + part, { ignoreAbsent: true })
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

/** Everybody who only looks at this moment. */
const looking = new Set()

/** Gives back { found }, or null when this memory is spoiled, or from an earlier version. */
async function glance(look) {
  let memory
  try {
    memory = await openFile({ sharedMemoryCache: false })
    return (await memory.getSchemaVersion()) === VERSION ? { found: await look(memory) } : null
  } catch {
    return null
  } finally {
    marks.clear()
    await memory?.close()
  }
}

/** For whoever only wants to look, and never waits: a long piece of work writes one part after the other, and those that are there can be
 * seen. When that does not work, it is a piece of work like the others, and says what is wrong. */
async function recall(look, otherwise) {
  if (!(await IOUtils.exists(place()))) return otherwise
  const mine = glance(look)
  looking.add(mine)
  const seen = await mine.finally(() => looking.delete(mine))
  return seen ? seen.found : remember(look, otherwise)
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

/** Only a Firefox has something in the last one. */
const PLACES = { bar: 'toolbarGuid', other: 'unfiledGuid', phone: 'mobileGuid', menu: 'menuGuid' }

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
  /** Those that stand there only because the bridge has made them there. They come from here, whoever finds them there. */
  const went = new Set(rows.filter(one => one.source === WENT).map(({ name }) => name))
  const kept = new Map(listOf(await memory.execute('SELECT * FROM kept'), 'ours', 'isMade', 'wrote').map(({ ours, ...one }) => [ours, one]))
  const deleted = await lazy.deletedThere().catch(error => (console.error(error), new Set()))
  for (const { ours } of listOf(await memory.execute('SELECT ours FROM back'), 'ours')) deleted.delete(ours)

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
    const everyone = everyoneIn(Object.keys(PLACES).flatMap(root => set[root] ?? []))
    const rowOf = ({ theirs }) => known.get(`${set.id}:${theirs}`)
    const given = new Set(everyone.flatMap(one => rowOf(one)?.name ?? []))
    set.names = new Map()

    /** The folder here in which each of them would stand, once that has a name itself. */
    const placeOf = new Map(Object.entries(PLACES).flatMap(([root, id]) => (set[root] ?? []).map(one => [one, () => bookmarks[id]])))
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
    // Whatever came with a whole Firefox (people.mjs) can lie in the folder of its menu, which others do not have.
    const beside = folder.guid === bookmarks.unfiledGuid ? here.get(bookmarks.menuGuid)?.children : null
    const children = [...(here.get(folder.guid)?.children ?? []), ...(beside ?? [])]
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
      // An account at Mozilla that has the same one gives it the name that it has there. So one that is not here under its name can
      // still be here.
      const before = row?.ours ?? came.get(name)
      const guid = [before, name].find(one => one && isThere(one)) ?? likeOf({ isFolder, title, address, added: one.added }, folder, set) ?? before ?? name
      // What was deleted on another device of that account counts as deleted here.
      if (!kept.has(guid) && !isThere(guid) && deleted.has(guid)) note(guid, { isMade: 1, wrote: '' })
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
      if (row || !went.has(name) || plan.fresh.has(guid)) plan.rows.set(theirs, { name, ours: guid, said })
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
      walk(set, set[root] ?? [], { guid, name: guid, theirs: root, open: () => into(guid) })
    }
  }
  return plan
}

const pagesOf = items => items.flatMap(item => (item.children ? pagesOf(item.children) : [item]))

/** `withPrograms` also takes what is no page of the internet: small programs and files. `again` also takes what was deleted
 * here. */
const bringFavourites = (memory, source, sets, how) => holdOn('favourites', putFavourites(memory, source, sets, how))

async function putFavourites(memory, source, sets, { withPrograms, again = false }) {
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

/* ---- For the bridge, which keeps the favourites here the same as those of another browser (bridge.sys.mjs). It gives them the same names,
 * and what it brings about is known here, so that nothing comes a second time when it also comes by another way. */

/** The name that is worked out for one of theirs: { isFolder, title, address, added }. For several that are the same in all of that `count`
 * says which of them it is. */
export const nameFrom = ({ isFolder, title, address, added }, count = 0) => nameOf(isFolder ? `folder ${titleOf({ title })}` : (addressOf(address) ?? address), Math.floor(added / 1000), count)

/** What ever came: `came` says which one here a name stands for, and `isAsItCame` whether a trait of one here is still what it was then. */
export const whatIsNamed = () =>
  recall(
    async memory => {
      const came = new Map(listOf(await memory.execute('SELECT name, ours FROM favourites'), 'name', 'ours').map(({ name, ours }) => [name, ours]))
      const kept = new Map(listOf(await memory.execute('SELECT ours, wrote FROM kept WHERE isMade'), 'ours', 'wrote').map(({ ours, wrote }) => [ours, wrote.split(' ')]))
      return { came, isAsItCame: (guid, trait, value) => kept.get(guid)?.[TRAITS.indexOf(trait)] === markOf(value ?? '') }
    },
    { came: new Map(), isAsItCame: () => false },
  )

/** Three sources that stand in no list: what came here over the bridge, what went over it to the other browser, and what stood on both sides
 * already. The last two say only what one is called there. They are no reason for it to stay when its own source is taken back. */
const BRIDGE = 'bridge'
const WENT = 'went'
const BESIDE = 'beside'
const ONLY_NAMES = `'${WENT}', '${BESIDE}'`

/** What the bridge has done. `came` are those that it has made here, and `same` those that it has changed here, both as they look now, and
 * `same` also with how they looked before that (`then`). `went` are ours that it has made in the other browser, and `known` those that were
 * on both sides, both as they look there, with their name here (`ours`). */
export async function noteBridge({ came = [], same = [], went = [], known = [] }) {
  if (![came, same, went, known].some(({ length }) => length)) return
  await remember(memory =>
    memory.executeTransaction(async () => {
      const looksOf = ({ title, address = '', parent }) => marksOf({ title, address, parent })
      const there = [...went.map(one => [WENT, one]), ...known.map(one => [BESIDE, one])]
      const rows = [
        ...came.map(({ guid }) => ({ source: BRIDGE, theirs: guid, name: guid, ours: guid, said: '' })),
        ...there.map(([source, { ours, ...one }]) => ({ source, theirs: ours, name: nameFrom(one), ours, said: '' })),
      ]
      if (rows.length) await memory.executeCached('INSERT OR REPLACE INTO favourites VALUES (:source, :theirs, :name, :ours, :said)', rows)
      if (came.length) await memory.executeCached('INSERT OR REPLACE INTO kept VALUES (:ours, 1, :wrote)', came.map(one => ({ ours: one.guid, wrote: looksOf(one) })))
      if (there.length) await memory.executeCached('INSERT OR IGNORE INTO kept VALUES (:ours, 0, :wrote)', there.map(([, { ours }]) => ({ ours, wrote: NEVER })))
      if (!same.length) return
      // What the person has changed here before stays theirs, also when something else about it was changed there.
      const kept = new Map(listOf(await memory.execute('SELECT ours, wrote FROM kept WHERE isMade'), 'ours', 'wrote').map(({ ours, wrote }) => [ours, wrote.split(' ')]))
      const marks = same.flatMap(({ guid, then, ...one }) => {
        const wrote = kept.get(guid)
        if (!wrote) return []
        if (!then) return [{ ours: guid, wrote: looksOf(one) }]
        const [before, now] = [then, one].map(looks => looksOf(looks).split(' '))
        return [{ ours: guid, wrote: wrote.map((mark, at) => (mark === before[at] ? now[at] : mark)).join(' ') }]
      })
      if (marks.length) await memory.executeCached('UPDATE kept SET wrote = :wrote WHERE ours = :ours', marks)
    }),
  )
}

/* ---- What was cleared here. Nobody wants that back from elsewhere, whichever way it would come. */

/** Whoever gets hold of this file could try for every address whether it was deleted here. So the marks of single pages are made
 * with a key that is locked away (secret.sys.mjs). Gives back null when there is none, or when it does not open any more. */
async function knownKey(memory) {
  const [known] = listOf(await memory.execute("SELECT words FROM locks WHERE name = 'cleared'"), 'words')
  if (!known) return null
  return lazy.unlock(known.words).catch(error => {
    console.error(error)
    return null
  })
}

async function keyFor(memory) {
  const known = await knownKey(memory)
  if (known) return known
  const key = Services.uuid.generateUUID().toString()
  const words = await lazy.lock(key)
  await memory.executeTransaction(async () => {
    // Nobody can say any more which pages the old marks are for. So they are for all pages now, and nothing that was deleted comes again.
    await memory.execute("INSERT OR REPLACE INTO cleared SELECT '', 0, MAX(last) FROM cleared WHERE first = 0 HAVING COUNT(*)")
    await memory.execute("DELETE FROM cleared WHERE page <> ''")
    await memory.execute("INSERT OR REPLACE INTO locks VALUES ('cleared', :words)", { words })
  })
  return key
}

const markWith = (key, address) => lazy.PlacesUtils.sha256(`${key} ${address}`).slice(0, 20)

/** What somebody clears at this moment: from when to when, and which `pages` if not all of them. As long as something is being brought the
 * memory is busy, and whatever is still on its way hears of it here. */
const clearing = new Set()

/** Gives back what says of a visit whether it was cleared here: with all of its `time`, or `now`, while this goes on, or as a `page`
 * alone, or not at all (''). */
async function whatIsCleared(memory) {
  const rows = listOf(await memory.execute('SELECT page, first, last FROM cleared'), 'page', 'first', 'last')
  const pages = Map.groupBy(rows, ({ page }) => page)
  const single = rows.filter(({ page }) => page)
  const key = single.length ? await knownKey(memory) : null
  // Without that key they count for all pages, as in keyFor.
  const lost = key === null ? single.reduce((newest, { last }) => Math.max(newest, last), 0) : 0
  const isIn = (page, time) => Boolean(pages.get(page)?.some(({ first, last }) => time >= first && time <= last))
  return ({ address, time }) => {
    const now = [...clearing].filter(({ first, last }) => time >= first && time <= last)
    if (now.some(({ pages: only }) => only?.has(address)) || (key !== null && isIn(markWith(key, address), time))) return 'page'
    if (now.some(({ pages: only }) => !only)) return 'now'
    return time <= lost || isIn('', time) ? 'time' : ''
  }
}

/** Whoever brings visits from elsewhere asks this about each of them: { address, time }. */
export const whichAreCleared = () => recall(whatIsCleared, () => '')

/** Those of these pages, { address, when }, that were not cleared here since somebody used them. */
export const notCleared = async pages =>
  pages.length
    ? recall(async memory => {
        const isCleared = await whatIsCleared(memory)
        return pages.filter(({ address, when }) => !isCleared({ address, time: when }))
      }, pages)
    : []

/** Whether the last that came from other devices was cleared here since. Then nothing of it is to be seen, although all of it works. */
export const wasClearedElsewhere = () =>
  recall(async memory => {
    const isCleared = await whatIsCleared(memory)
    const rows = await memory.execute('SELECT visitElsewhereTime AS time FROM sources WHERE visitElsewhereTime > :since', { since: Date.now() - LATELY })
    return listOf(rows, 'time').some(({ time }) => isCleared({ address: '', time }))
  }, false)

/** Takes the marks of all visits between two moments out that are not in the history any more. */
async function forgetVisits(memory, { first, last }) {
  const between = { first, last }
  // Some may have come after they were cleared. Those are here, and can still be taken back.
  const rows = await askWriter('SELECT id, visit_date / 1000 AS date FROM moz_historyvisits WHERE visit_date BETWEEN :first * 1000 AND :last * 1000 + 999', between)
  const here = new Map(listOf(rows, 'id', 'date').map(({ id, date }) => [id, date]))
  const stay = here.size ? listOf(await memory.execute('SELECT * FROM visits WHERE date BETWEEN :first AND :last', between), 'visit', 'source', 'date', 'device').filter(({ visit, date }) => here.get(visit) === date) : []
  await memory.execute('DELETE FROM visits WHERE date BETWEEN :first AND :last', between)
  if (stay.length) await memory.executeCached('INSERT INTO visits VALUES (:visit, :source, :date, :device)', stay)
}

async function noteCleared(memory, { first, last }) {
  // The marks of single pages stay: nobody gets those back together with the rest.
  await memory.execute("DELETE FROM cleared WHERE page = '' AND first >= :first AND last <= :last", { first, last })
  await memory.execute("INSERT OR REPLACE INTO cleared VALUES ('', :first, :last)", { first, last })
}

/** The addresses of the pages that something of ours takes out of the history at this moment. The engine tells of them as if the person had
 * deleted them, and just then the person can also delete another one. */
const takenOut = new Set()

async function byOurselves(addresses, work) {
  const pages = new Set(addresses)
  takenOut.add(pages)
  try {
    return await work()
  } finally {
    takenOut.delete(pages)
  }
}

/** All pages that somebody looked at between two moments, in thousandths of a millisecond. */
const pagesBetween = async (first, last) =>
  listOf(await askWriter('SELECT url FROM moz_places WHERE id IN (SELECT place_id FROM moz_historyvisits WHERE visit_date BETWEEN :first AND :last)', { first, last }), 'url').map(({ url }) => url)

/** Whoever closes the browser meanwhile waits a moment for this `work`: what is in the history is also written down here, or nobody could
 * take it back. Gives it back. */
function holdOn(name, work) {
  lazy.PlacesUtils.history.shutdownClient.jsclient.addBlocker(`Moving in: ${name}`, work.catch(() => {}))
  return work
}

/** With an account at Mozilla (account.sys.mjs) all of it could come back from the other devices. */
const hasAccount = () => prefs.getStringPref('services.sync.username', '') !== ''

/** Writes down what was cleared, as soon as the memory is free. Until then it counts all the same, and no window shows it any more. Where
 * nothing ever came from elsewhere nobody has to know it. */
function clear(what, work) {
  clearing.add(what)
  IOUtils.exists(place()).then(isThere => (isThere || hasAccount()) && tell('done'), console.error)
  const noted = (hasAccount() ? remember(work) : remember(work, null)).finally(() => clearing.delete(what))
  holdOn('what was cleared', noted)
  return noted
}

/** The person clears the history since this time, which `work` does. */
export async function clearSince(first, work) {
  const what = { first, last: Date.now() }
  clearing.add(what)
  try {
    await byOurselves(await pagesBetween(first * 1000, what.last * 1000), work)
  } catch (error) {
    clearing.delete(what)
    throw error
  }
  what.last = Date.now()
  // Something larger may go on for a while, and nobody has to wait for that.
  clear(what, memory =>
    memory.executeTransaction(async () => {
      await noteCleared(memory, what)
      await forgetVisits(memory, what)
    }),
  ).catch(console.error)
}

/** The person has deleted all visits to these pages. */
export async function forgetPages(deleted) {
  const addresses = deleted.filter(address => !takenOut.values().some(pages => pages.has(address)))
  if (!addresses.length) return
  const what = { first: 0, last: Date.now(), pages: new Set(addresses) }
  await clear(what, async memory => {
    const key = await keyFor(memory)
    await memory.executeTransaction(() => memory.executeCached('INSERT OR REPLACE INTO cleared VALUES (:page, 0, :last)', addresses.map(address => ({ page: markWith(key, address), last: what.last }))))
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
     WHERE v.visit_date IN (${visits.map(() => '?, ?').join()})`,
    // Firefox calls each visit by its time, more exactly than others tell it. A whole one can have come from there (people.mjs).
    visits.flatMap(({ time, number = 0 }) => [time * 1000, number]),
  )
  const wanted = new Set(visits.map(keyOf))
  return new Map(listOf(rows, 'id', 'time', 'address').map(visit => [keyOf(visit), visit]).filter(([key]) => wanted.has(key)))
}

/** What comes from Google can have lost the last digits of its time. */
const NEARLY = 1000

/** The same for visits that may have come by another way already. */
async function visitsNearly(visits) {
  if (!visits.length) return new Map()
  const addresses = [...new Set(visits.map(({ address }) => address))]
  const rows = await askWriter(
    `SELECT v.id AS id, v.visit_date / 1000 AS time, h.url AS address FROM moz_historyvisits v JOIN moz_places h ON h.id = v.place_id
     WHERE h.url_hash IN (${addresses.map(() => 'hash(?)').join()}) AND v.visit_date BETWEEN ${Math.min(...visits.map(({ time }) => time)) - NEARLY} * 1000 AND ${Math.max(...visits.map(({ time }) => time)) + NEARLY} * 1000`,
    addresses,
  )
  const here = Map.groupBy(listOf(rows, 'id', 'time', 'address'), ({ address }) => address)
  return new Map(
    visits.flatMap(visit => {
      // Two of them can lie so near to each other that both would fit.
      const near = here.get(visit.address)?.reduce((a, b) => (Math.abs(b.time - visit.time) < Math.abs(a.time - visit.time) ? b : a))
      return near && Math.abs(near.time - visit.time) <= NEARLY ? [[keyOf(visit), near]] : []
    }),
  )
}

/** Which of these pages have a title here already: the address → when somebody last looked at it. */
async function titledHere(addresses) {
  const rows = await askWriter(`SELECT url AS address, IFNULL(last_visit_date, 0) / 1000 AS last FROM moz_places WHERE url_hash IN (${addresses.map(() => 'hash(?)').join()}) AND title <> ''`, addresses)
  return new Map(listOf(rows, 'address', 'last').map(({ address, last }) => [address, last]))
}

async function writeVisits(visits) {
  const { history } = lazy.PlacesUtils
  const all = Map.groupBy(visits, ({ address }) => address)
  const titled = await titledHere([...all.keys()])
  const pages = [...all].map(([url, some]) => {
    const { time: last, title } = some.reduce((a, b) => (b.time > a.time ? b : a))
    return {
      url,
      // What a page was called long ago says nothing about what it is called now.
      title: titled.get(url) > last ? undefined : title.slice(0, LONGEST_TITLE) || undefined,
      visits: some.map(({ time, way }) => ({ date: new Date(time), transition: history.TRANSITIONS[way] })),
    }
  })
  try {
    await history.insertMany(pages)
  } catch (error) {
    // The engine says so when it wanted none of them.
    if (!/No items were added/.test(error.message)) throw error
  }
}

/** Whether a history is kept here at all. The person can turn that off at any moment. */
const isOn = () => prefs.getBoolPref('places.history.enabled', true)

/** Puts visits among those that are here, and gives back which of them `came`. Others stay away because their time was `cleared`
 * here: so many of them would come `withCleared`. A page that was deleted alone never comes this way. `whichAreHere` tells which of them
 * came before. */
const takeVisits = (...what) => holdOn('a part of the history', putVisits(...what))

async function putVisits(memory, source, all, { whatWasCleared, withCleared, whichAreHere = visitsHere }) {
  const { history } = lazy.PlacesUtils
  const isCleared = visit => (withCleared ? ['now', 'page'] : ['now', 'time', 'page']).includes(whatWasCleared(visit))
  const now = Date.now()
  const visits = all.map(visit => ({ ...visit, address: addressOf(visit.address), time: Math.min(visit.time, now) })).filter(({ address, time }) => address && time > LONG_AGO)
  const before = await whichAreHere(visits)
  const lacking = visits.filter(visit => !before.has(keyOf(visit)))
  const fresh = lacking.filter(visit => !isCleared(visit))
  if (fresh.length) await writeVisits(fresh)
  // Somebody may have cleared them while they were being written.
  for (const { address, time } of fresh.filter(isCleared)) {
    const date = new Date(time)
    await byOurselves([address], () => history.removeVisitsByFilter({ url: address, beginDate: date, endDate: date }))
  }
  const there = await whichAreHere(visits)
  const came = [...there].filter(([key]) => !before.has(key)).map(([, visit]) => visit)
  const devices = new Map(visits.map(visit => [keyOf(visit), visit.device ?? '']))
  const rows = [...there].map(([key, { id, time }]) => ({ source, visit: id, date: time, device: devices.get(key) }))
  if (rows.length) await memory.executeTransaction(() => memory.executeCached('INSERT OR REPLACE INTO visits VALUES (:visit, :source, :date, :device)', rows))
  await memory.execute('UPDATE sources SET visits = visits + :count WHERE id = :source', { source, count: came.length })
  const stay = withCleared ? ['now'] : ['now', 'time']
  return { came, cleared: lacking.filter(visit => stay.includes(whatWasCleared(visit))).length }
}

const noHistory = () => ({ pages: new Set(), visits: 0, cleared: 0, from: {} })

/** Where the last visit stands that came from there, for those that were made on that computer and for those from other devices. */
const HERE = 'visit'
const THERE = 'visitElsewhere'

/** Gives back which pages came, how many visits, how many of them stay away because their time was `cleared` here, and from which numbers on
 * they were asked for (`from`). What did not come is noted in `missing`. With `isQuick` only a few are expected. `withCleared` also takes
 * what was cleared here: it is what an earlier time gave back as `from`, or true for everything that is there. */
async function bringVisits(memory, person, { withPhone, isOnlyPhone = false, isQuick, withCleared, missing, progress = () => {}, signal }) {
  const { id: source, folder } = person
  const history = noHistory()
  const [known] = listOf(await memory.execute('SELECT * FROM sources WHERE id = :source', { source }), HERE, `${HERE}Time`, THERE, `${THERE}Time`)
  const which = [...(isOnlyPhone ? [] : [HERE]), ...(withPhone ? [THERE] : [])].map(column => {
    const after = withCleared === true ? 0 : (withCleared?.[column] ?? known[column])
    history.from[column] = after
    return { column, elsewhere: column === THERE, after, time: after === known[column] ? known[`${column}Time`] : 0 }
  })
  const whatWasCleared = await whatIsCleared(memory)
  const take = async (all, { done, all: total }, { column }) => {
    if (signal.aborted || !isOn()) {
      missing.add(signal.aborted ? 'rest' : 'off')
      return false
    }
    const { came, cleared } = await takeVisits(memory, source, all, { whatWasCleared, withCleared })
    for (const { address } of came) history.pages.add(address)
    history.visits += came.length
    history.cleared += cleared
    const { number, time } = all.at(-1)
    await memory.execute(`UPDATE sources SET ${column} = :number, ${column}Time = :time WHERE id = :source`, { source, number, time })
    progress({ part: 'history', done, all: total })
    return true
  }
  await attempt('history', { missing, signal }, () => (isOn() ? lazy.readerFor(person).visitsIn(folder, which, take, { isQuick }) : missing.add('off')))
  return history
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

const picturesFrom = (person, addresses, how) =>
  lazy.readerFor(person).picturesIn(person.folder, addresses, found => keepPictures(found.map(({ data, ...one }) => ({ ...one, data: `data:image/png;base64,${data}` }))), how)

/* ---- The other devices of somebody, from which some of the visits come */

async function devicesOf(person) {
  try {
    return await lazy.readerFor(person).devicesIn(person.folder)
  } catch (error) {
    console.error(error)
    return {}
  }
}

/** What each of them is called is still known when the other browser has forgotten it. This computer has a new id there after somebody has
 * signed out and in again, and Google sends back what was opened here before that as if it came from another device. So its `own` ids are
 * noted too. */
async function noteDevices(memory, { devices = [], own = [] }) {
  const rows = [...devices.map(({ id, name, kind }) => ({ id, name, kind })), ...own.map(id => ({ id, name: '', kind: 'here' }))]
  if (rows.length) await memory.executeTransaction(() => memory.executeCached('INSERT OR REPLACE INTO devices VALUES (:id, :name, :kind)', rows))
}

/** So many days back a page from another device is still news. */
const LATELY = 14 * DAY

/** The visits that were made on other devices since some time. Chrome itself knows best which ones were made on this computer. Google
 * writes a device beside those too. */
const ELSEWHERE = `FROM visits AS one LEFT JOIN devices ON id = device
  WHERE device <> '' AND date > :since AND IFNULL(kind, '') <> 'here'
    AND NOT EXISTS (SELECT 1 FROM visits WHERE visit = one.visit AND date = one.date AND device = '' AND source NOT GLOB 'google/*')`

/** When each of them was made. */
export const timesElsewhere = since => recall(async memory => new Set(listOf(await memory.execute(`SELECT date ${ELSEWHERE}`, { since }), 'date').map(({ date }) => date)), new Set())

/** The pages that were opened last on other devices, each of them once and the newest first: { address, title, when, device, name,
 * kind }, with what that device is called and what it is (chrome-devices.sys.mjs). */
export const pagesElsewhere = count =>
  recall(async memory => {
    const rows = await memory.execute(`SELECT visit, date, device, IFNULL(name, '') AS name, IFNULL(kind, '') AS kind ${ELSEWHERE} ORDER BY date DESC LIMIT :most`, { since: Date.now() - LATELY, most: count * 6 })
    const all = listOf(rows, 'visit', 'date', 'device', 'name', 'kind')
    if (!all.length) return []
    const database = await lazy.PlacesUtils.promiseDBConnection()
    const here = await database.execute(
      `SELECT v.id AS id, v.visit_date / 1000 AS time, h.url AS address, IFNULL(h.title, '') AS title FROM moz_historyvisits v JOIN moz_places h ON h.id = v.place_id
       WHERE v.id IN (${all.map(() => '?').join()})`,
      all.map(({ visit }) => visit),
    )
    const pages = new Map(listOf(here, 'id', 'time', 'address', 'title').map(({ id, ...page }) => [id, page]))
    const seen = new Set()
    return all
      .flatMap(({ visit, date, ...device }) => {
        const page = pages.get(visit)
        // The person may have deleted it here, and its number belongs to another one since.
        if (page?.time !== date || !isPage(page.address) || seen.has(page.address)) return []
        seen.add(page.address)
        return [{ address: page.address, title: page.title, when: date, ...device }]
      })
      .slice(0, count)
  }, [])

/* ---- Bringing it */

/** What did not come from somewhere, as words in the memory: `favourites` or `history` that could not be read, favourites that
 * are `locked` there, the `rest` of a history that was stopped on its way, `off` when no history is kept here, and `phrase` when
 * Google itself cannot read what somebody keeps there. */
const wordsOf = missing => missing.split(' ').filter(Boolean)
const setMissing = (memory, id, missing) => memory.execute('UPDATE sources SET missing = :missing WHERE id = :id', { id, missing: [...missing].join(' ') })

/** Writes down whose things these are, and what is `missing` when that is known already. Gives back whether they want those of their phone too (`withPhone`), what was missing `before`,
 * and whether the last time ended before everything was here (`wasStopped`). */
async function note(memory, { id, browser, name, mail = '', account = '' }, { phone, missing, person = '' } = {}) {
  const [known] = listOf(await memory.execute('SELECT account, phone, follow, missing FROM sources WHERE id = :id', { id }), 'account', 'phone', 'follow', 'missing')
  // What somebody wanted who used this place before is not what this one wants. Where there was no account, whoever has signed in since
  // was asked whether it goes on (moving.mjs).
  const isSame = Boolean(known) && (known.account === account || !known.account)
  const wish = phone ?? (isSame && Boolean(known.phone))
  const follow = isSame ? known.follow : 0
  const about = { id, browser: browser.name, name, mail, account, phone: Number(wish), follow, missing: missing ?? known?.missing ?? '', person, now: Date.now() }
  await memory.execute(
    `INSERT INTO sources (id, browser, name, mail, account, phone, follow, missing, person, first, latest, looked)
     VALUES (:id, :browser, :name, :mail, :account, :phone, :follow, :missing, :person, :now, :now, :now)
     ON CONFLICT (id) DO UPDATE SET browser = excluded.browser, name = excluded.name, mail = excluded.mail, account = excluded.account,
       phone = excluded.phone, follow = excluded.follow, missing = excluded.missing, person = IIF(excluded.person = '', person, excluded.person),
       latest = excluded.latest, looked = excluded.looked`,
    about,
  )
  const before = wordsOf(known?.missing ?? '')
  return { withPhone: wish, before, wasStopped: before.includes('rest') }
}

/** This place in the other browser is not used with the same account as when something came from there: which one it was, or ''
 * when there was none. Null means that it is still the same. Somebody can also have signed out, and somebody else goes on. */
export const wasSomebodyElse = ({ id, account }) =>
  recall(async memory => {
    const [known] = listOf(await memory.execute('SELECT name, mail, account FROM sources WHERE id = :id', { id }), 'name', 'mail', 'account')
    if (!known || known.account === account) return null
    return known.account ? known.mail || known.name : ''
  }, null)

/** Whether the pages of other devices should come too, from now on. Whoever does not want them any more has not asked for them alone
 * either. */
export async function wantPhone(id, phone) {
  await remember(memory => memory.execute('UPDATE sources SET phone = :phone, follow = IIF(:phone, follow, follow & ~:only) WHERE id = :id', { id, phone: Number(phone), only: ONLY_PHONE }), null)
  tell('follow')
}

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
 * deleted here, and with `withCleared` also the visits from times that were cleared here. With `isOnlyPhone` nothing but the visits
 * from other devices. What fails is told, and the rest comes all the same. Whoever asked for it may have closed their whole window
 * meanwhile (`from`). Then all others are told what came of it, under the name `late`. */
export function bringFrom(person, { phone, again = false, withCleared = false, isOnlyPhone = false, from, late } = {}) {
  const ended = inSight(person, how => bringAll(person, { phone, again, withCleared, isOnlyPhone }, how))
  const tellOthers = result => from?.closed && Services.obs.notifyObservers({ wrappedJSObject: { result } }, late)
  ended.then(tellOthers, () => tellOthers(null))
  return ended
}

let last = Promise.resolve()

/** Every window shows how far this `work` is, and can stop it. When something else goes on it comes after that. */
function inSight(person, work) {
  const ended = now.work ? last.then(() => showing(person, work)) : showing(person, work)
  last = ended.catch(() => {})
  return ended
}

function showing(person, work) {
  const stopping = new AbortController()
  const mine = { person, part: 'favourites', done: 0, all: 0, stop: () => stopping.abort() }
  const progress = state => {
    Object.assign(mine, state)
    tell()
  }
  now.work = mine
  // Whoever closes the browser meanwhile does not have to wait for it. What is still missing comes the next time.
  Services.obs.addObserver(mine.stop, 'quit-application-granted')
  const ended = work({ progress, signal: stopping.signal }).finally(() => {
    Services.obs.removeObserver(mine.stop, 'quit-application-granted')
    if (now.work === mine) now.work = null
    tell('done')
  })
  tell()
  return ended
}

/** What fails of somebody's things is noted in `missing`, and the rest comes all the same. */
async function attempt(part, { missing, signal }, work) {
  try {
    await work()
  } catch (error) {
    console.error(error)
    // Whoever closes the browser meanwhile takes the files away from this work. Nothing is wrong with them.
    missing.add(signal.aborted ? 'rest' : part)
  }
}

const noFavourites = () => ({ added: [], changed: 0, leftOut: 0, programs: [], gone: 0 })

/** Gives back what bringFavourites does, also when nothing could be read. */
async function favouritesFrom(memory, person, { again = false, ...how }) {
  const favourites = noFavourites()
  await attempt('favourites', how, async () => {
    const { sets, isLocked, isBroken } = await lazy.readerFor(person).favouritesIn(person.folder)
    if (isLocked) how.missing.add('locked')
    if (isBroken) how.missing.add('favourites')
    Object.assign(favourites, await bringFavourites(memory, person.id, sets, { withPrograms: true, again }))
  })
  return favourites
}

async function bringAll(person, { phone, again, withCleared, isOnlyPhone }, { progress, signal }) {
  const { choicesIn } = lazy.readerFor(person)
  const missing = new Set()
  const pictures = []
  const showPictures = addresses => pictures.push(picturesFrom(person, addresses).catch(console.error).finally(() => tell('pictures')))
  const how = { missing, signal, progress }

  const { favourites, history } = await remember(async memory => {
    // Something else may have gone on for so long that nobody wants this any more.
    if (signal.aborted) {
      missing.add('rest')
      return { favourites: noFavourites(), history: noHistory() }
    }
    // If the browser breaks down on the way, it says so afterwards.
    const { withPhone, before, wasStopped } = await note(memory, person, { phone, missing: 'rest' })
    // What nobody looks at now is as it was.
    if (isOnlyPhone) for (const word of before) missing.add(word)
    const favourites = isOnlyPhone ? noFavourites() : await favouritesFrom(memory, person, { ...how, again })
    // The bar and its small pictures do not wait for the history. If the browser ended on the way the last time, they may be missing
    // for all that came then.
    const theirs = wasStopped && !isOnlyPhone ? await pagesFrom(memory, person.id) : favourites.added.map(({ url }) => url)
    if (theirs.length) {
      if ((await choicesIn(person.folder).catch(console.error))?.hasBar) showBar()
      showPictures(theirs)
    }
    noteTime()
    const history = await bringVisits(memory, person, { ...how, withPhone, withCleared, isOnlyPhone })
    if (withPhone) await noteDevices(memory, await devicesOf(person))
    await setMissing(memory, person.id, missing)
    return { favourites, history }
  })

  await knowUsual().catch(console.error)
  if (history.pages.size) showPictures([...history.pages].slice(-MOST_PICTURES))
  return {
    favourites: { ...favourites, added: favourites.added.length },
    history: { ...history, pages: history.pages.size },
    missing: [...missing],
    pictures: Promise.all(pictures),
  }
}

/* ---- Going on with it: what is new there comes by itself, for whoever wants that. */

/** Whether anything is followed at all. For everybody else this memory stays closed. */
export const FOLLOWS = 'custom.follow'

/** What of the new things there keeps coming: everything, or what was opened on other devices. Each of them has a switch of its own, in
 * two windows, and both can be on. So whoever turns off the first one still gets what they have asked for with the second one. */
const ALL = 1
const ONLY_PHONE = 2
const wishOf = (all, phone) => (all ? ALL : 0) | (phone ? ONLY_PHONE : 0)

/** What of the new things there should keep coming, `all` and the `phone` alone. What is not named stays as it was. */
export async function follow(id, { all, phone }) {
  const stays = wishOf(all === undefined, phone === undefined)
  await remember(memory => memory.execute('UPDATE sources SET follow = (follow & :stays) | :wish WHERE id = :id', { id, stays, wish: wishOf(all, phone) }), null)
  if (all || phone) prefs.setBoolPref(FOLLOWS, true)
  tell('follow')
}

/** The places in other browsers from which what is new keeps coming: { id, account, phone, follow }, with the mark of whoever was signed in
 * there, whether the pages of other devices are wanted too, and what of the rest. */
export const whatIsFollowed = () => recall(async memory => listOf(await memory.execute('SELECT id, account, phone, follow FROM sources WHERE follow > 0'), 'id', 'account', 'phone', 'follow'), [])

/** What each of their files can have been the reason for, in the words for what is `missing`. */
const REASONS = { favourites: ['favourites', 'locked'], history: ['history', 'rest', 'off'] }

/** Brings what is new from there, and says nothing about it. `changed` names what is worth a look, `favourites` or `history`, and
 * `devices` are all the other devices of this person, and `own` the ids of this computer, when that is known. Gives back how much came
 * (`count`) and what of this is `missing`, or null when nobody wants it any more. */
export async function bringNew(person, changed, { devices, own, signal }) {
  const { id, account } = person
  const came = await remember(async memory => {
    const [known] = listOf(await memory.execute('SELECT account, phone, follow, missing FROM sources WHERE id = :id', { id }), 'account', 'phone', 'follow', 'missing')
    if (!known?.follow || known.account !== account) return null
    const missing = new Set()
    const how = { missing, signal, isQuick: true }
    await noteDevices(memory, { devices, own })
    const isOnlyPhone = !(known.follow & ALL)
    const { added, changed: count } = changed.includes('favourites') && !isOnlyPhone ? await favouritesFrom(memory, person, how) : noFavourites()
    const { pages, visits } = changed.includes('history') ? await bringVisits(memory, person, { ...how, withPhone: Boolean(known.phone), isOnlyPhone }) : noHistory()
    const all = added.length + count + visits
    // What this did not look at stays as it was. With only the phone that is everything of this computer.
    const stays = wordsOf(known.missing).filter(word => isOnlyPhone || !changed.some(part => REASONS[part].includes(word)))
    await setMissing(memory, id, new Set([...stays, ...(isOnlyPhone ? [] : missing)]))
    await memory.execute('UPDATE sources SET looked = :now, latest = IIF(:all > 0, :now, latest) WHERE id = :id', { id, all, now: Date.now() })
    return { count: all, missing: [...missing], addresses: [...added.map(({ url }) => url), ...pages] }
  }, null)
  if (came?.count) tell('new')
  if (came?.addresses.length) {
    await picturesFrom(person, came.addresses, { isQuick: true }).catch(console.error)
    tell('pictures')
  }
  return came
}

/* ---- What Google itself has written about somebody's Chrome (google-archive.sys.mjs) */

/** Chrome keeps a history for ninety days, and Google for much longer. What is older than a year is nobody's news any more. */
const LONG = 365 * DAY

/** Google does not know which of the devices is this computer. Chrome calls each of them as Windows does, in up to 15 letters. */
const isHere = ({ kind, name }) => kind === 'computer' && name.toUpperCase() === Services.dns.myHostName.slice(0, 15).toUpperCase()

/** Brings what is in such a file, which is a source of its own: { id, browser, name }. Google can say of a visit a little less
 * exactly when it was, so what came by another way already is recognised all the same. With `again` also the favourites that were
 * deleted here, and `withPrograms` what is no page. `stays` gives which words stand beside the source afterwards, out of those for what is
 * missing now and what was missing before. */
async function bringArchive(source, path, { again = false, withCleared = false, withPrograms = false, stays = missing => missing, progress = () => {}, signal }) {
  const missing = new Set()
  const how = { missing, signal }
  const favourites = noFavourites()
  const history = { ...noHistory(), old: 0 }
  let devices = []
  let isLocked = false
  let isEmpty = false
  let hasAny = false
  await remember(async memory => {
    if (signal.aborted) return missing.add('rest')
    // Of what comes by itself nobody hears anything before it is here.
    const { before } = await note(memory, source, source.id === LINK ? {} : { missing: 'rest' })
    const whatWasCleared = await whatIsCleared(memory)
    const hear = {
      async favourites(found) {
        if (!found) return
        hasAny = true
        // There can be a second file with pages to be read later.
        const { added, changed, leftOut, programs, gone } = await bringFavourites(memory, source.id, found.sets, { withPrograms, again })
        favourites.added.push(...added)
        favourites.programs.push(...programs)
        favourites.changed += changed
        favourites.leftOut += leftOut
        favourites.gone += gone
      },
      async visits(all, state) {
        hasAny = true
        if (!isOn()) return missing.add('off')
        const { came, cleared } = await takeVisits(memory, source.id, all, { whatWasCleared, withCleared, whichAreHere: visitsNearly })
        for (const { address } of came) history.pages.add(address)
        history.visits += came.length
        history.cleared += cleared
        return progress({ part: 'history', isShare: true, ...state })
      },
      devices(found) {
        hasAny = true
        devices = found
      },
    }
    await attempt('history', how, async () => {
      ;({ isLocked, old: history.old } = await lazy.readArchive(path, { since: Date.now() - LONG, hear, signal }))
    })
    if (signal.aborted) missing.add('rest')
    if (isLocked) missing.add('phrase')
    await noteDevices(memory, { devices: devices.filter(one => !isHere(one)), own: devices.filter(isHere).map(({ id }) => id) })
    await setMissing(memory, source.id, stays([...missing], before))
    // A wrong file, or one that broke off, is told once. Nobody wants to read of it for ever.
    const [counted] = await memory.execute('SELECT (SELECT COUNT(*) FROM favourites WHERE source = :id) + (SELECT COUNT(*) FROM visits WHERE source = :id) AS count', { id: source.id })
    isEmpty = !counted.getResultByName('count')
    if (isEmpty) await memory.execute('DELETE FROM sources WHERE id = :id', { id: source.id })
    return null
  })
  noteTime()
  await knowUsual().catch(console.error)
  return {
    id: source.id,
    favourites: { ...favourites, added: favourites.added.length },
    history: { ...history, pages: history.pages.size },
    isLocked,
    isEmpty,
    isOther: !hasAny && !history.old && !isLocked && !missing.size,
    missing: [...missing],
    pictures: Promise.resolve(),
  }
}

/** Brings what is in the file at `path`, which the person has downloaded from Google. Any page can save a file with such a name. So
 * small programs in it are only named, as in every other file (bringFile), and come `withPrograms`. */
export async function bringDownloaded(path, how = {}) {
  const name = PathUtils.filename(path)
  const { size } = await IOUtils.stat(path)
  const source = { id: `google/${lazy.PlacesUtils.sha256(`${name} ${size}`).slice(0, 12)}`, browser: { name: '' }, name }
  return inSight({ name: 'Google', mail: '', browser: { name: 'Google' } }, state => bringArchive(source, path, { ...how, ...state }))
}

/** The link to somebody's Google account (google-link.sys.mjs) as a place from which something comes. */
const LINK = 'google/link'

/** Brings what Google has written down for that link, and says nothing about it. Whether Google itself could not read it (`isLocked`)
 * stays written beside the link until a new history `begins` with this file. Gives that back too, and whether all of it is in its place
 * (`isWhole`). If not, it comes once more later. */
export async function bringLinked(path, { signal, begins }) {
  const stays = (missing, before) => [...new Set([...(begins ? [] : before), ...missing])].filter(word => word === 'phrase')
  const { favourites, history, isLocked, missing } = await bringArchive({ id: LINK, browser: { name: 'Google' }, name: '' }, path, { withPrograms: true, stays, signal })
  if (favourites.added + favourites.changed + history.visits) tell('new')
  return { isLocked, isWhole: !missing.some(word => REASONS.history.includes(word)) }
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
  const inside = everyoneIn(sets.flatMap(set => Object.keys(PLACES).flatMap(root => set[root] ?? []))).map(({ title, address = '' }) => `${title} ${address}`)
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
    `SELECT ours, wrote, EXISTS (SELECT 1 FROM favourites WHERE ours = kept.ours AND source NOT IN (:source, ${ONLY_NAMES})) AS isShared
     FROM kept WHERE isMade = 1 AND (ours IN (SELECT ours FROM favourites WHERE source = :source) OR ours NOT IN (SELECT ours FROM favourites WHERE source NOT IN (${ONLY_NAMES})))`,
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

/** Somebody can have hundreds of thousands of visits. So many of them are looked at together. */
const PIECE = 10_000

/** The visits that came from there and are still here, piece by piece: { first, last, moments }, from when to when they were made. Each of
 * the `moments` holds all `visits` that somebody made at the same `date`, and which of them are `mine`: those that came only from there. */
async function* visitsFrom(memory, source) {
  const database = await lazy.PlacesUtils.promiseDBConnection()
  for (let after = -1; ; ) {
    // Those that another source brought as well stay for that one.
    const rows = await memory.execute(
      `SELECT visit, date, EXISTS (SELECT 1 FROM visits WHERE visit = mine.visit AND date = mine.date AND source <> :source) AS isShared
       FROM visits AS mine WHERE source = :source AND date > :after ORDER BY date LIMIT ${PIECE}`,
      { source, after },
    )
    const all = listOf(rows, 'visit', 'date', 'isShared')
    if (!all.length) return
    // Several can have the same time. Those at the end wait for the next piece.
    const end = all.at(-1).date
    const whole = all.length === PIECE ? all.filter(({ date }) => date !== end) : all
    const [first, last] = [all[0].date, whole.at(-1)?.date ?? end]
    const ours = new Map(all.filter(({ isShared }) => !isShared).map(({ visit, date }) => [visit, date * 1000]))
    const here = await database.execute('SELECT id, visit_date AS date, place_id AS page FROM moz_historyvisits WHERE visit_date BETWEEN :first AND :last ORDER BY visit_date', { first: first * 1000, last: last * 1000 })
    const moments = [...Map.groupBy(listOf(here, 'id', 'date', 'page'), ({ date }) => date)]
    yield { first, last, moments: moments.map(([date, visits]) => ({ date, visits, mine: visits.filter(({ id }) => ours.get(id) === date) })) }
    after = last
  }
}

/** Takes these visits out of the history. They lie one after the other, and stretches in which all of them came from there go together. */
async function removeMoments(moments) {
  const { history } = lazy.PlacesUtils
  let stretch = null
  let long = 0
  const finish = async () => {
    long = 0
    if (stretch) {
      const { first, last } = stretch
      await byOurselves(await pagesBetween(first, last), () => history.removeVisitsByFilter({ beginDate: new Date(first / 1000), endDate: new Date(last / 1000) }))
    }
    stretch = null
  }
  for (const { date, visits, mine } of moments) {
    if (mine.length === visits.length) {
      stretch ??= { first: date }
      stretch.last = date
      long += mine.length
      // Everybody who shows the history hears of each part, and in between the window can answer.
      if (long > AT_ONCE) await finish()
      continue
    }
    await finish()
    if (!mine.length) continue
    // Two pages in the same moment, and only one of them came from there.
    const database = await lazy.PlacesUtils.promiseDBConnection()
    const pages = await database.execute(`SELECT url FROM moz_places WHERE id IN (${mine.map(({ page }) => page).join()})`)
    for (const { url } of listOf(pages, 'url')) await byOurselves([url], () => history.removeVisitsByFilter({ url, beginDate: new Date(date / 1000), endDate: new Date(date / 1000) }))
  }
  await finish()
}

/** Gives back how many visits it took out of the history. What is out is forgotten here too, piece by piece. */
async function removeVisits(memory, source, signal) {
  let count = 0
  for await (const { first, last, moments } of visitsFrom(memory, source)) {
    await removeMoments(moments)
    await memory.execute('DELETE FROM visits WHERE source = :source AND date BETWEEN :first AND :last', { source, first, last })
    count += moments.reduce((sum, { mine }) => sum + mine.length, 0)
    if (signal.aborted) break
  }
  return count
}

/** Everything that came: who from, when, whether all that is new keeps coming (`follow`), or what was opened on other devices alone
 * (`followsPhone`), or any of it (`goesOn`), what is `missing`, and how much ever `came`. `favourites` of it can be taken back; those that were `changed` here and those that came from elsewhere too (`shared`) are counted apart. `visits` were noted, but not all
 * of them have to be here still (whatGoes).
 * `wasThere` says that there was something, although it may all have been here before, and `byFile` that the favourites which
 * were locked there have come in a file instead. */
export const whatCame = () =>
  recall(async memory => {
    const here = await lazy.everythingKept()
    const names = ['id', 'browser', 'name', 'mail', 'first', 'latest', 'phone', 'follow', 'looked', 'missing', 'person', 'favourites', 'visits', 'visit', 'visitElsewhere']
    const sources = listOf(await memory.execute('SELECT * FROM sources ORDER BY latest DESC'), ...names)
    const count = async (table, id) => (await memory.execute(`SELECT COUNT(*) AS count FROM ${table} WHERE source = :id`, { id }))[0].getResultByName('count')
    const all = []
    for (const { id, browser, name, mail, first, latest, phone, follow: isFollowed, looked, missing, visit, visitElsewhere, favourites: broughtFavourites, visits: broughtVisits } of sources) {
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
        follow: Boolean(isFollowed & ALL),
        followsPhone: Boolean(isFollowed & ONLY_PHONE),
        goesOn: isFollowed > 0,
        looked,
        missing: wordsOf(missing).filter(part => !byFile || !['locked', 'favourites'].includes(part)),
        byFile,
        came: { favourites: broughtFavourites, visits: broughtVisits },
        wasThere: visit + visitElsewhere > 0 || (await count('favourites', id)) > 0,
        favourites,
        changed,
        shared,
        visits: await count('visits', id),
        canGo: Boolean(isFollowed) || latest > Date.now() - TAKE_BACK,
      })
    }
    return all
  }, [])

/** How much would go if everything from there was taken back now, and how much would stay: { favourites, changed, shared, visits }, and
 * whether the favourites change for that at all (`isTouched`): an empty folder can go too. */
export const whatGoes = source =>
  recall(
    async memory => {
      const { go, favourites, changed, shared } = await whatCanGo(memory, source, await lazy.everythingKept())
      let visits = 0
      for await (const { moments } of visitsFrom(memory, source)) visits += moments.reduce((sum, { mine }) => sum + mine.length, 0)
      return { favourites, changed, shared, visits, isTouched: go.size > 0 }
    },
    { favourites: 0, changed: 0, shared: 0, visits: 0, isTouched: false },
  )

/** Takes back what came from there, except for what the person has changed since. After that it can all come again. Whoever closes the
 * browser meanwhile waits a moment for it. If there is a lot, the rest of it still stands in the list the next time. */
export function takeBack(source) {
  const work = { part: 'back' }
  const ending = new AbortController()
  const stop = () => ending.abort()
  now.work ??= work
  tell()
  Services.obs.addObserver(stop, 'quit-application-granted')
  const ended = takeAllBack(source, ending.signal).finally(() => {
    Services.obs.removeObserver(stop, 'quit-application-granted')
    if (now.work === work) now.work = null
    tell('done')
    // The pages of the other devices go as well.
    tell('follow')
  })
  holdOn('taking back', ended)
  return ended
}

async function takeAllBack(source, signal) {
  // Otherwise it would all be here again tomorrow.
  if (source === LINK) await lazy.disconnect()
  // Whatever goes here would go in the other browser too. The bridge waits for this memory itself, so that comes before.
  if (await recall(async memory => (await whatCanGo(memory, source, await lazy.everythingKept())).go.size > 0, false)) await lazy.endBridge()
  return remember(async memory => {
    const { bookmarks } = lazy.PlacesUtils
    const here = await lazy.everythingKept()
    const { go, hold, favourites, changed, shared } = await whatCanGo(memory, source, here)
    const top = [...go].filter(guid => !go.has(here.get(guid).parent))
    if (top.length) {
      await bookmarks.remove(top.map(guid => ({ guid })), { source: bookmarks.SOURCES.IMPORT })
      await hideEmptyBar()
    }
    // Nothing that is gone now may look as if the person had deleted it, even if this ends on the way. Only what went to another browser over
    // the bridge does, as long as what is new there still comes here: it would be back at once.
    const [{ followed }] = listOf(await memory.execute(`SELECT COUNT(*) AS followed FROM sources WHERE follow & ${ALL} AND id <> :source`, { source }), 'followed')
    const isRead = followed > 0 || (await lazy.linkState()).isOn
    await memory.executeTransaction(async () => {
      await memory.execute('DELETE FROM favourites WHERE source = :source', { source })
      if (go.size) {
        const all = [...go].map(ours => ({ ours }))
        await memory.executeCached(`DELETE FROM favourites WHERE ours = :ours${isRead ? ` AND source NOT IN (${ONLY_NAMES})` : ''}`, all)
        if (hasAccount()) await memory.executeCached('INSERT OR IGNORE INTO back VALUES (:ours)', all)
      }
      const left = listOf(await memory.execute('SELECT ours FROM kept WHERE ours NOT IN (SELECT ours FROM favourites)'), 'ours').filter(({ ours }) => !hold.has(ours))
      if (left.length) await memory.executeCached('DELETE FROM kept WHERE ours = :ours', left)
      // What stayed although nothing brings it any more is the person's own from now on, also when it stands in another browser too.
      const own = listOf(await memory.execute(`SELECT ours FROM kept WHERE isMade AND ours NOT IN (SELECT ours FROM favourites WHERE source NOT IN (${ONLY_NAMES}))`), 'ours').filter(({ ours }) => !hold.has(ours))
      if (own.length) await memory.executeCached('UPDATE kept SET isMade = 0, wrote = :never WHERE ours = :ours', own.map(({ ours }) => ({ ours, never: NEVER })))
      await memory.execute("UPDATE sources SET follow = 0, visit = 0, visitTime = 0, visitElsewhere = 0, visitElsewhereTime = 0, favourites = 0, missing = '' WHERE id = :source", { source })
    })
    const visits = await removeVisits(memory, source, signal)
    await memory.executeTransaction(async () => {
      // When the browser was closed on the way, so many are left.
      await memory.execute('UPDATE sources SET visits = (SELECT COUNT(*) FROM visits WHERE source = :source) WHERE id = :source', { source })
      await memory.execute('DELETE FROM sources WHERE id = :source AND id NOT IN (SELECT source FROM visits)', { source })
      await memory.execute('DELETE FROM devices WHERE id NOT IN (SELECT device FROM visits)')
    })
    return { favourites, changed, shared, visits }
  })
}

/** Whoever clears the history does not want its times kept here either, nor how favourites looked that are gone. And what is
 * still on its way does not come right behind that. */
export function forgetTraces() {
  now.work?.stop?.()
  const what = { first: 0, last: Date.now() }
  return clear(what, async memory => {
    await memory.executeTransaction(async () => {
      await forgetVisits(memory, what)
      await noteCleared(memory, what)
    })
    await forgetLooks(memory)
  })
}
