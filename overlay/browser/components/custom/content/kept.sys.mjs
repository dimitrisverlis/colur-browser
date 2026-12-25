/* Everything that somebody keeps among the favourites, as one tree, and changes to it that can be taken back. */

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { PlacesUtils: 'resource://gre/modules/PlacesUtils.sys.mjs' })

/** Every favourite and every folder: its name in the engine → { guid, parent, index, isFolder, title, address, added,
 * children }. The children stand in their order. */
export async function everythingKept() {
  const { TYPE_BOOKMARK: page, TYPE_FOLDER: folder } = lazy.PlacesUtils.bookmarks
  const database = await lazy.PlacesUtils.promiseDBConnection()
  const rows = await database.execute(
    `SELECT b.guid AS guid, p.guid AS parent, b.position AS "index", b.type AS type, IFNULL(b.title, '') AS title, IFNULL(h.url, '') AS address, b.dateAdded / 1000 AS added
     FROM moz_bookmarks b JOIN moz_bookmarks p ON p.id = b.parent LEFT JOIN moz_places h ON h.id = b.fk
     WHERE b.type IN (:page, :folder) ORDER BY b.parent, b.position`,
    { page, folder },
  )
  const all = new Map(
    rows.map(row => {
      const [guid, parent, index, type, title, address, added] = ['guid', 'parent', 'index', 'type', 'title', 'address', 'added'].map(name => row.getResultByName(name))
      return [guid, { guid, parent, index, isFolder: type === folder, title, address, added, children: [] }]
    }),
  )
  for (const one of all.values()) all.get(one.parent)?.children.push(one)
  // The engine keeps other words for pages in folders too. Nobody made those.
  const forget = one => {
    one?.children.forEach(forget)
    all.delete(one?.guid)
  }
  forget(all.get(lazy.PlacesUtils.bookmarks.tagsGuid))
  return all
}

/* ---- The newest ones */

/** How the names of those begin that came from another browser (moving-in.sys.mjs). */
export const CAME = 'mv-'
/** When the first of them came. */
export const SINCE = 'custom.favourites.since'

/** The pages that were kept last, the newest first: { address, title }. One that came from another browser counts only when it
 * was kept there after the first ones had come. Before that it is no news to anybody. */
export async function newestKept(count) {
  const { bookmarks, promiseDBConnection } = lazy.PlacesUtils
  const database = await promiseDBConnection()
  const rows = await database.executeCached(
    `SELECT h.url AS address, IFNULL(b.title, '') AS title
     FROM moz_bookmarks b JOIN moz_bookmarks p ON p.id = b.parent JOIN moz_places h ON h.id = b.fk
     WHERE b.type = :page AND p.parent <> (SELECT id FROM moz_bookmarks WHERE guid = :tags) AND h.url NOT GLOB 'place:*'
       AND (b.guid NOT GLOB '${CAME}*' OR b.dateAdded > :since)
     ORDER BY b.dateAdded DESC, b.id DESC LIMIT :count`,
    { page: bookmarks.TYPE_BOOKMARK, tags: bookmarks.tagsGuid, since: Number(Services.prefs.getStringPref(SINCE, '0')) * 1000, count },
  )
  return rows.map(row => ({ address: row.getResultByName('address'), title: row.getResultByName('title') }))
}

/** The pages in a folder, and in all folders inside it. */
export const pagesIn = ({ children }) => children.flatMap(one => (one.isFolder ? pagesIn(one) : [one]))

const asItWas = ({ guid, title, address, added, isFolder, children }, here) => ({
  guid,
  title,
  dateAdded: new Date(added || Date.now()),
  ...(isFolder ? { type: lazy.PlacesUtils.bookmarks.TYPE_FOLDER, children: children.filter(one => !here.has(one.guid)).map(one => asItWas(one, here)) } : { url: address }),
})

/** Puts these where they were. Those that are `here` again stay as they are: an account, or the bridge to another browser (bridge.sys.mjs),
 * can have brought them back meanwhile. */
async function putBack(gone, here) {
  const { bookmarks } = lazy.PlacesUtils
  // The first ones first, so that each place is there when its turn comes.
  for (const one of gone.toSorted((a, b) => a.index - b.index)) {
    if (here.has(one.guid)) {
      await putBack(one.children, here)
      continue
    }
    // The folder may have gone meanwhile.
    const parent = here.has(one.parent) ? one.parent : bookmarks.unfiledGuid
    await bookmarks.insertTree({ guid: parent, children: [asItWas(one, here)] })
    if (parent === one.parent) await bookmarks.update({ guid: one.guid, parentGuid: parent, index: one.index })
    // A folder that lay in it can be here again too, but without what was in it.
    const again = ({ children }) => children.flatMap(child => (here.has(child.guid) ? [child] : again(child)))
    for (const { children } of again(one)) await putBack(children, here)
  }
}

/** Takes these out. Gives back what brings back the very same ones, to where they were, or null when none of them was there any
 * more. */
export async function takeOut(guids) {
  const { bookmarks } = lazy.PlacesUtils
  const all = await everythingKept()
  const gone = guids.flatMap(guid => all.get(guid) ?? [])
  if (!gone.length) return null
  await bookmarks.remove(gone.map(({ guid }) => ({ guid })))
  return async () => putBack(gone, await everythingKept())
}

/** Gives one another name or another place. Gives back what makes it as it was. */
export async function changeKept(guid, { title, parent, index = lazy.PlacesUtils.bookmarks.DEFAULT_INDEX }) {
  const { bookmarks } = lazy.PlacesUtils
  const before = await bookmarks.fetch(guid)
  if (title !== undefined) {
    await bookmarks.update({ guid, title })
    return () => bookmarks.update({ guid, title: before.title })
  }
  await bookmarks.update({ guid, parentGuid: parent, index })
  return () => bookmarks.update({ guid, parentGuid: before.parentGuid, index: before.index })
}

/* ---- What happens to them */

const NEWS = ['bookmark-added', 'bookmark-removed', 'bookmark-moved', 'bookmark-title-changed', 'bookmark-url-changed']

/** Calls `hear` a moment after something among them has changed, once for many changes, until the signal ends it. */
export function followKept(hear, signal, { setTimeout }) {
  let isWaiting = false
  const listener = () => {
    if (isWaiting) return
    isWaiting = true
    setTimeout(() => {
      isWaiting = false
      if (!signal.aborted) hear()
    }, 60)
  }
  lazy.PlacesUtils.observers.addListener(NEWS, listener)
  signal.addEventListener('abort', () => lazy.PlacesUtils.observers.removeListener(NEWS, listener))
}

/** Calls `hear` with the address of every page that has got another small picture, until the signal ends it. */
export function followPictures(hear, signal) {
  const listener = events => events.forEach(({ url }) => hear(url))
  lazy.PlacesUtils.observers.addListener(['favicon-changed'], listener)
  signal.addEventListener('abort', () => lazy.PlacesUtils.observers.removeListener(['favicon-changed'], listener))
}
