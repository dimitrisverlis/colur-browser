/* The favourites of this browser as a letter for the other one, and what the other one writes back. Nothing here knows how a letter travels
 * (worker.js), so all of it can be tried without a browser. */

/** The three places that every browser has, by what this one calls them. */
const PLACES = { 'bookmarks-bar': 'bar', other: 'other', mobile: 'phone' }

/** Somebody who has signed in can have every place twice: once in their account, from where it goes to the phone, and once only on this
 * computer. The ones in the account count, if there are any. Gives back { set, places, beside }: which of them it is, each place as this
 * browser gave it, and those that stand only on this computer beside an account. */
export function placesOf([root]) {
  const sets = Map.groupBy(
    (root?.children ?? []).filter(({ folderType }) => folderType in PLACES),
    ({ syncing }) => (syncing ? 'account' : 'here'),
  )
  const placesIn = set => Object.fromEntries((sets.get(set) ?? []).map(place => [PLACES[place.folderType], place]))
  const set = sets.has('account') ? 'account' : 'here'
  return { set, places: placesIn(set), beside: set === 'account' ? placesIn('here') : {} }
}

/** Everything in these places as a flat list, the folders before what lies in them: { id, parent, title, address, added }. A folder has no
 * address. The places themselves are called by their names. */
export function listOf(places) {
  const all = []
  const walk = (list, parent) => {
    for (const { id, title, url, dateAdded, children } of list) {
      all.push({ id, parent, title, ...(url === undefined ? {} : { address: url }), added: dateAdded ?? 0 })
      if (children) walk(children, id)
    }
  }
  for (const [name, { children = [] }] of Object.entries(places)) walk(children, name)
  return all
}

/** The other browser does not agree with this one about spaces, nor about how an address is written. */
const plain = title => title.replace(/\s+/g, ' ').trim()
function whereTo(address) {
  try {
    return new URL(address).href
  } catch {
    return address
  }
}
/** What stands in the same folder and looks the same. A folder has no address. */
const lineOf = (folder, title, address) => `${folder}\n${address === undefined ? '' : whereTo(address)}\n${plain(title)}`
/** Whether it looks as it was, or already as it shall. */
const isOneOf = (some, one, how) => some.some(each => how(each) === how(one))

/** Does what the other browser has written, in its order. Each step says how things looked when it was written (`was`). If somebody has
 * changed that here since, or it does not work, the step is `left`: it waits for the next letter. `made` holds those that were made for this
 * letter already, also when this browser was closed in the middle of it: their `key` → { id, added }. `note` hears of each new one. Gives
 * back { made, left }. */
export async function carryOut(steps, { places, beside = {}, bookmarks, made: before = {}, note = async () => {} }) {
  const left = []
  const list = listOf(places)
  const all = new Map(list.map(one => [one.id, one]))
  // This browser can have been closed before its own file was written. Then it is not here any more, or its number belongs to something else.
  const made = Object.fromEntries(Object.entries(before).filter(([, { id, added }]) => all.get(id)?.added === added))
  const isTaken = new Set(Object.values(made).map(({ id }) => id))
  const idOf = parent => places[parent]?.id ?? made[parent]?.id ?? parent
  const now = async id => (await bookmarks.get(id).catch(() => []))[0]

  // What was here before this letter, and what stands only on this computer.
  const nameOf = (some, parent) => some[parent]?.id ?? parent
  const [known, alone] = [places, beside].map(some => Map.groupBy(listOf(some), ({ parent, title, address }) => lineOf(nameOf(some, parent), title, address)))
  /** Each folder of the account → the one that is called the same only on this computer. */
  const twins = new Map()
  const meet = ({ id, children = [] }, twin) => {
    twins.set(id, twin)
    for (const child of children) {
      const same = child.url === undefined && twinIn(twin, child.title)
      if (same) meet(child, same)
    }
  }
  const twinIn = (twin, title) => twin?.children?.find(one => one.url === undefined && plain(one.title) === plain(title))
  for (const [name, place] of Object.entries(places)) if (beside[name]) meet(place, beside[name])

  /** Takes out what is empty now, because everything in it went into the account. */
  async function tidy(id) {
    const one = await now(id)
    if (!one || Object.values(beside).some(place => place.id === id) || (await bookmarks.getChildren(id)).length) return
    await bookmarks.remove(id)
    await tidy(one.parentId)
  }
  /** The same page can stand here already, only on this computer. Then that one goes into the account, so nobody sees it twice. */
  async function bringIn(folder, title, address) {
    const one = address !== undefined && alone.get(lineOf(twins.get(folder)?.id, title, address))?.find(({ id }) => !isTaken.has(id))
    if (!one) return null
    await bookmarks.move(one.id, { parentId: folder })
    await tidy(nameOf(beside, one.parent)).catch(console.error)
    return one
  }

  const work = {
    async make({ key, parent, title, address, like = 0 }) {
      if (made[key]) return true
      const folder = idOf(parent)
      // Somebody can have kept the same here since, or this browser was closed just after it had made it.
      const same = (known.get(lineOf(folder, title, address)) ?? []).filter(({ id }) => !isTaken.has(id))
      let one = same.length > like ? same.at(-1) : await bringIn(folder, title, address).catch(console.error)
      if (!one) {
        const { id, dateAdded = 0 } = await bookmarks.create({ parentId: folder, title, ...(address === undefined ? {} : { url: address }) })
        one = { id, added: dateAdded }
        const twin = address === undefined && twinIn(twins.get(folder), title)
        if (twin) twins.set(id, twin)
      }
      made[key] = { id: one.id, added: one.added }
      isTaken.add(one.id)
      await note(made)
      return true
    },
    async change({ id, title, address, was }) {
      const one = await now(id)
      if (!one || (title !== undefined && !isOneOf([was.title, title], one.title, plain)) || (address !== undefined && !isOneOf([was.address, address], one.url, whereTo))) return false
      await bookmarks.update(id, { ...(title === undefined ? {} : { title }), ...(address === undefined ? {} : { url: address }) })
      return true
    },
    async move({ id, parent, was }) {
      const one = await now(id)
      if (one?.parentId === idOf(parent)) return true
      if (!one || one.parentId !== idOf(was.parent)) return false
      await bookmarks.move(id, { parentId: idOf(parent) })
      return true
    },
    async remove({ id, was }) {
      const one = await now(id)
      if (!one) return true
      // A folder goes only when nothing is left in it.
      const isAsItWas = one.title === was.title && one.url === was.address && one.parentId === idOf(was.parent)
      if (!isAsItWas || (one.url === undefined && (await bookmarks.getChildren(id)).length)) return false
      await bookmarks.remove(id)
      return true
    },
  }
  for (const step of steps) {
    const isDone = await work[step.what]?.(step).catch(error => console.error(step.what, error))
    if (!isDone) left.push(step.key)
  }
  return { made, left }
}
