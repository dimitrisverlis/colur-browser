/* Two browsers with the same favourites: what has changed on which side since they were the same the last time, and what has to happen on
 * each of them so that they are the same again. bridge.sys.mjs asks this for the favourites here and those of another browser on this
 * computer. Nothing here knows of either, so all of it can be tried without a browser.
 *
 * Both sides are flat lists, the folders before what lies in them. Here each one is { guid, parent, title, address, added, isFolder }, and
 * there { id, parent, title, address, added, isFolder }. The three places that every browser has are called by their names: `bar`, `other`
 * and `phone`. A folder has no address. The order inside a folder does not count.
 *
 * The rules: at the beginning nothing goes, and what one of them has the other one gets. After that each change goes over to the other
 * side. When both have changed the same thing, the one here stays. One that was deleted on one side goes on the other one too, but only if
 * nobody has changed it there since. When many are gone at once somebody has to agree first, and until then none of them goes. */

export const PLACES = ['bar', 'other', 'phone']

const isPage = address => /^https?:/i.test(address)

/** Browsers do not agree about spaces, and one of them makes a space out of a line break. */
const plain = title => title.replace(/\s+/g, ' ').trim().slice(0, 4096)
const isSameTitle = (one, other) => plain(one.title) === plain(other.title)

/** Nor does each of them write an address in the same way. */
function whereTo(address) {
  try {
    return new URL(address).href
  } catch {
    return address
  }
}

/** Those that count, by their name. What opens nothing in another browser stays where it is: small programs, files, and pages of the
 * browser itself. `odd` are the folders that hold nothing else. */
export function thoseThatCount(list, name) {
  const inside = Map.groupBy(list, ({ parent }) => parent)
  const odd = new Set()
  // From the end, so that each folder comes after everything that lies in it.
  for (const one of list.toReversed()) {
    if (one.isFolder && inside.get(one[name])?.every(child => (child.isFolder ? odd.has(child) : !isPage(child.address)))) odd.add(one)
  }
  return { all: new Map(list.filter(one => one.isFolder || isPage(one.address)).map(one => [one[name], one])), odd }
}

const TRAITS = ['title', 'address', 'parent']
/** How one looks on its side, for the memory. `isGone` stands there too when it was deleted on that side the last time. */
export const looksOf = one => Object.fromEntries(TRAITS.map(trait => [trait, one[trait]]))
/** Whether somebody has changed it since, or brought it back. */
const isTouched = (one, before) => Boolean(before.isGone) || TRAITS.some(trait => one[trait] !== before[trait])
/** Whether both look the same in this. */
const isSame = {
  title: isSameTitle,
  address: (one, other) => one.address === other.address || whereTo(one.address) === whereTo(other.address),
  parent: (one, other) => one.parent === other.parent,
}

/** So many may go without a question, and never more than half of all. */
const isMany = (gone, all) => gone > Math.max(10, all / 10) || (gone > 2 && gone > all / 2)

/** What a person would call the same: a page that leads to the same place, or a folder that is called the same. */
const callOf = one => (one.isFolder ? `folder ${plain(one.title)}` : whereTo(one.address))
const lineOf = one => `${callOf(one)}\n${plain(one.title)}`

/** Finds for each of theirs the one here that is the same. `pairs` are those that were known the last time. Gives back `all` of them, one
 * entry for each: { here, there, pair }, of which one side can be missing, and the entry of each name on both sides. */
function bringTogether(ours, theirs, pairs, { candidatesOf, placeThere }) {
  const all = []
  const byGuid = new Map()
  const byId = new Map()
  const enter = entry => {
    all.push(entry)
    if (entry.here) byGuid.set(entry.here.guid, entry)
    if (entry.there) byId.set(entry.there.id, entry)
  }
  const giveHere = (entry, here) => byGuid.set(here.guid, Object.assign(entry, { here }))
  const giveThere = (entry, there) => byId.set(there.id, Object.assign(entry, { there }))
  const isFreeHere = here => !byGuid.has(here.guid)
  const isFreeThere = there => !byId.has(there.id)

  // A number there can be given again to something else, but never with the moment in which it was added.
  for (const pair of pairs) {
    const [here, there] = [ours.get(pair.guid), theirs.get(pair.id)]
    const isSame = there?.isFolder === pair.isFolder && there.added === pair.added && isFreeThere(there)
    enter({ pair, here: here?.isFolder === pair.isFolder && isFreeHere(here) ? here : undefined, there: isSame ? there : undefined })
  }
  // All of them can also have got new numbers. Then the moment says which one it is, and where several have the same, how they look.
  const byMoment = Map.groupBy(theirs.values().filter(isFreeThere), ({ added, isFolder }) => `${added} ${isFolder}`)
  for (const entry of all) {
    if (entry.there) continue
    const { pair } = entry
    const some = byMoment.get(`${pair.added} ${pair.isFolder}`) ?? []
    const same = some.find(one => isFreeThere(one) && (one.title === pair.there?.title || (!one.isFolder && one.address === pair.there?.address)))
    if (same) giveThere(entry, same)
    else if (some.length === 1 && isFreeThere(some[0]) && pair.added > 0) giveThere(entry, some[0])
  }

  // Those that came from there another time know that by their name.
  const isSameFolder = (here, there) => (PLACES.includes(there.parent) ? here.parent === there.parent : Boolean(byId.get(there.parent)?.here) && byId.get(there.parent).here.guid === here.parent)
  for (const there of theirs.values()) {
    if (!isFreeThere(there)) continue
    const some = candidatesOf(there)
      .map(guid => ours.get(guid))
      .filter(here => here?.isFolder === there.isFolder && isFreeHere(here))
    const here = some.find(one => isSameFolder(one, there)) ?? some[0]
    if (here) enter({ here, there })
  }

  // And whatever stands in the same folder and looks the same, also when the other half of it is gone. Some browsers make a new one when
  // somebody cuts it out and puts it back, and an account at Mozilla can give those here other names.
  const [insideHere, insideThere] = [ours, theirs].map(list => Map.groupBy(list.values(), ({ parent }) => parent))
  const folders = [...PLACES.map(place => [place, placeThere(place)]), ...all.filter(({ here, there }) => here?.isFolder && there).map(({ here, there }) => [here.guid, there.id])]
  for (const [here, there] of folders) {
    const lacksThere = one => !byGuid.get(one.guid)?.there
    const left = Map.groupBy((insideHere.get(here) ?? []).filter(lacksThere), callOf)
    for (const one of insideThere.get(there) ?? []) {
      const known = byId.get(one.id)
      if (known?.here) continue
      // Two that both lost their other half are two.
      const same = (left.get(callOf(one)) ?? []).filter(each => lacksThere(each) && (!known || isFreeHere(each)))
      const mine = same.find(each => isSameTitle(each, one)) ?? same[0]
      if (!mine) continue
      if (known) giveHere(known, mine)
      else if (byGuid.has(mine.guid)) giveThere(byGuid.get(mine.guid), one)
      else enter({ here: mine, there: one })
      if (one.isFolder) folders.push([mine.guid, one.id])
    }
  }

  // The same for a page that was cut out and put somewhere else.
  for (const [side, list, isFree, give] of [['there', theirs, isFreeThere, giveThere], ['here', ours, isFreeHere, giveHere]]) {
    const free = Map.groupBy(
      list.values().filter(one => !one.isFolder && isFree(one)),
      lineOf,
    )
    for (const entry of all) {
      const { title, address } = entry.pair?.[side] ?? {}
      // A wish that was not told yet, or a folder.
      if (entry[side] || !(entry.here ?? entry.there) || typeof title !== 'string' || typeof address !== 'string') continue
      const same = free.get(lineOf({ title, address }))?.find(isFree)
      if (same) give(entry, same)
    }
  }

  for (const here of ours.values()) if (isFreeHere(here)) enter({ here })
  for (const there of theirs.values()) if (isFreeThere(there)) enter({ there })
  return { all, byGuid, byId }
}

/** `places` are those that the other browser has. `candidatesOf` gives the names that one of theirs can have here already, `newNameFor` the
 * one that it gets now, and `isUntouched` says whether one here still looks as it came from there. `before` says how many were held the
 * last time: as long as nobody has answered, the question stays. `answers` says for each side { what, count }, what becomes of the many
 * that are gone there: `remove` them on the other side too, but only as many as somebody has read, or `bring` them back.
 *
 * Gives back `steps`: what to do `here`, and what to do `there`, each in its order. Then the `pairs` to remember, as if all steps here had
 * been done already (`settle`), but none of those there: `sent` says how things looked here when those were written (`agree`). And how
 * many are `held`: `held.there` are gone there and still here. */
export function compare(here, there, pairs, { places = PLACES, candidatesOf = () => [], newNameFor, isUntouched = () => false, before = {}, answers = {} }) {
  const [{ all: ours, odd: oddHere }, { all: theirs, odd: oddThere }] = [thoseThatCount(here, 'guid'), thoseThatCount(there, 'id')]
  /** Some browsers have no place for what comes from a phone as long as there is nothing in it. */
  const placeThere = place => (places.includes(place) ? place : 'other')
  const { all, byGuid, byId } = bringTogether(ours, theirs, pairs, { candidatesOf, placeThere })
  // After a new sign-in there every folder has another number, and nothing was moved for all that. So the memory gets the new ones, also of
  // those that wait for an answer.
  const numbers = new Map(all.flatMap(({ pair, there }) => (pair && there ? [[pair.id, there.id]] : [])))
  for (const entry of all) {
    const { pair, there } = entry
    if (pair) entry.pair = { ...pair, id: there?.id ?? pair.id, there: { ...pair.there, parent: numbers.get(pair.there.parent) ?? pair.there.parent } }
  }
  const roots = new Map(PLACES.map(place => [place, { place }]))
  const folderHere = parent => roots.get(parent) ?? byGuid.get(parent)
  const folderThere = parent => roots.get(parent) ?? byId.get(parent)

  /** What the other browser calls one of the folders, or nothing when it has yet to be made there. */
  const nameThere = folder => (folder.place ? placeThere(folder.place) : folder.there?.id)

  /* What becomes of each of them: it `stays`, it `goes`, or it `waits` for an answer. A folder of which the other side can use nothing is
   * left `alone`, unless something else lies in it. */

  const gone = { here: [], there: [] }
  for (const entry of all) {
    const { here: mine, there: other, pair } = entry
    entry.isFolder = (mine ?? other ?? pair).isFolder
    entry.fate = mine || other ? 'stays' : 'gone'
    if (Boolean(mine) === Boolean(other)) continue
    if (oddHere.has(mine) || oddThere.has(other)) entry.fate = 'alone'
    if (!pair || entry.fate === 'alone' || isTouched(mine ?? other, mine ? pair.here : pair.there)) continue
    entry.fate = 'goes'
    // Somebody has agreed already to those that are only still to be done.
    const side = mine ? 'there' : 'here'
    if (!entry.isFolder && !pair[side].isGone) gone[side].push(entry)
  }
  const total = all.filter(({ pair, isFolder, fate }) => pair && !isFolder && fate !== 'gone').length
  const held = { here: 0, there: 0 }
  for (const [side, list] of Object.entries(gone)) {
    const { what, count } = answers[side] ?? {}
    if (what === 'bring') for (const entry of list) entry.fate = 'stays'
    else if (list.length && !(what === 'remove' && list.length <= count) && (before[side] || isMany(list.length, total))) {
      held[side] = list.length
      for (const entry of list) entry.fate = 'waits'
    }
  }

  /* How each of them shall look, and whose wish that is. */

  for (const entry of all) {
    const { here: mine, there: other, pair } = entry
    entry.wish = {}
    if (!mine && !other) continue
    entry.folder = mine ? folderHere(mine.parent) : folderThere(other.parent)
    Object.assign(entry, { title: (mine ?? other).title, address: (mine ?? other).address })
    if (!mine || !other) continue
    /** Nobody's, when they look a little different and both sides have agreed to that. */
    const whose = trait => {
      if (pair ? mine[trait] !== pair.here[trait] : !isUntouched(mine, trait)) return 'here'
      return other[trait] !== pair?.there[trait] ? 'there' : ''
    }
    if (!isSameTitle(mine, other)) entry.wish.title = whose('title')
    if (!entry.isFolder && !isSame.address(mine, other)) entry.wish.address = whose('address')
    // One of the places can be missing there. Otherwise nobody has agreed to two different folders. One of them was made anew meanwhile, or
    // what is new here went into another one there that is called the same.
    if (folderThere(other.parent) !== entry.folder && other.parent !== nameThere(entry.folder)) entry.wish.parent = whose('parent') || 'here'
    if (entry.wish.title === 'there') entry.title = other.title
    if (entry.wish.address === 'there') entry.address = other.address
    if (entry.wish.parent === 'there') entry.folder = folderThere(other.parent)
  }

  // Somebody can have put the one folder into the other here, and the other one into the first there. Then the one here counts.
  for (const entry of all) {
    if (!entry.isFolder || entry.wish.parent !== 'there') continue
    const above = new Set()
    let one = entry
    while (!one.place && !above.has(one)) {
      above.add(one)
      one = one.folder
    }
    if (one.place) continue
    for (const each of above) {
      if (each.wish.parent !== 'there') continue
      each.wish.parent = 'here'
      each.folder = folderHere(each.here.parent)
    }
  }

  // A folder stays as long as anything lies in it.
  const keep = (folder, fate) => {
    for (let one = folder; !one.place && one.fate !== 'stays' && one.fate !== fate; one = one.folder) one.fate = fate
  }
  for (const fate of ['waits', 'stays']) for (const entry of all) if (entry.fate === fate) keep(entry.folder, fate)

  /* What has to be done for that. */

  const depths = new Map()
  function depthOf(entry) {
    if (!entry || entry.place) return 0
    if (!depths.has(entry)) depths.set(entry, 1 + depthOf(entry.folder))
    return depths.get(entry)
  }
  const isTaken = new Set(here.map(({ guid }) => guid))
  /** The name of one here, also when it has yet to be made. One that was here before comes back under its old name, so that nobody has it
   * twice who brings it back too. */
  function nameHere(entry) {
    const { place, here: mine, there: other, pair } = entry
    if (place ?? mine) return place ?? mine.guid
    if (!entry.guid) {
      entry.guid = pair && !isTaken.has(pair.guid) ? pair.guid : newNameFor(other, name => isTaken.has(name))
      isTaken.add(entry.guid)
    }
    return entry.guid
  }

  /** So many that look like this were in that folder there. The other browser counts them again before it makes one (favourites.js). */
  const alike = Map.groupBy(theirs.values(), one => `${one.parent}\n${lineOf(one)}`)
  const likeIn = (parent, one) => alike.get(`${parent}\n${lineOf(one)}`)?.length

  const steps = { here: [], there: [] }
  const last = { here: [], there: [] }
  const sent = {}
  for (const entry of all.toSorted((a, b) => depthOf(a) - depthOf(b))) {
    const { here: mine, there: other, pair, folder, title, address, isFolder, fate, wish } = entry
    if (fate === 'goes') {
      if (mine) last.here.unshift({ what: 'remove', guid: mine.guid, isFolder })
      else last.there.unshift({ what: 'remove', key: pair.guid, id: other.id, was: looksOf(other) })
    }
    if (fate !== 'stays') continue
    if (mine) sent[mine.guid] = looksOf(mine)
    const looks = { title, ...(isFolder ? {} : { address }) }
    if (!mine) steps.here.push({ what: 'make', guid: nameHere(entry), parent: nameHere(folder), ...looks, added: other.added, isFolder })
    else if (!other) {
      const like = likeIn(nameThere(folder), entry)
      steps.there.push({ what: 'make', key: mine.guid, parent: nameThere(folder) ?? nameHere(folder), ...looks, ...(like ? { like } : {}) })
    } else {
      // Only what has to change stands in a step, or it would look afterwards as if both had agreed about the rest too.
      const wished = side => Object.fromEntries(['title', 'address'].filter(trait => wish[trait] === side).map(trait => [trait, entry[trait]]))
      if (Object.keys(wished('there')).length) steps.here.push({ what: 'change', guid: mine.guid, ...wished('there') })
      if (Object.keys(wished('here')).length) steps.there.push({ what: 'change', key: mine.guid, id: other.id, ...wished('here'), was: looksOf(other) })
      if (wish.parent === 'there') steps.here.push({ what: 'move', guid: mine.guid, parent: nameHere(folder) })
      if (wish.parent === 'here') steps.there.push({ what: 'move', key: mine.guid, id: other.id, parent: nameThere(folder) ?? nameHere(folder), was: looksOf(other) })
    }
  }
  // First everything has its new place, and then the rest goes: what lies in a folder before the folder.
  for (const side of ['here', 'there']) steps[side].push(...last[side])
  const isWritten = new Set(steps.there.map(({ key }) => key))
  for (const guid of Object.keys(sent)) if (!isWritten.has(guid)) delete sent[guid]

  /* What to remember. A wish from here has yet to reach the other side. Until then nothing (`null`) stands in its place, so it is noticed
   * again. */

  const next = []
  for (const entry of all) {
    const { here: mine, there: other, pair, fate, wish, folder, isFolder } = entry
    if (other && (mine || fate === 'stays')) {
      const now = { title: entry.title, address: entry.address, parent: nameHere(folder) }
      const looks = TRAITS.map(trait => [trait, wish[trait] === 'here' ? null : wish[trait] === 'there' || !mine ? now[trait] : mine[trait]])
      next.push({ guid: nameHere(entry), id: other.id, added: other.added, isFolder, here: Object.fromEntries(looks), there: looksOf(other) })
    } else if (pair && fate === 'waits') next.push(pair)
    else if (pair && fate === 'goes') {
      // Until it is gone there too, somebody can have brought it back.
      const side = mine ? 'there' : 'here'
      next.push({ ...pair, [side]: { ...pair[side], isGone: true } })
    }
  }
  return { steps, sent, pairs: next, held }
}

const traitsIn = step => (step.what === 'make' ? TRAITS : step.what === 'move' ? ['parent'] : TRAITS.filter(trait => step.what === 'change' && trait in step))

/** The `steps` here were done, except for those that `failed`, and `now` is how everything looks here. The engine can have written a title or
 * an address in its own way. What did not work is noticed again the next time: `before` are the pairs as they were. */
export function settle(pairs, { steps, failed, now, before }) {
  const [mine, byGuid, old] = [now, pairs, before].map(list => new Map(list.map(one => [one.guid, one])))
  for (const step of steps) {
    const { guid, what } = step
    const pair = byGuid.get(guid)
    if (!pair || what === 'remove') continue
    const one = mine.get(guid)
    if (what === 'make' && !one) byGuid.delete(guid)
    else if (!failed.has(step)) for (const trait of traitsIn(step)) pair.here[trait] = one?.[trait]
    else for (const trait of traitsIn(step)) pair.there[trait] = old.get(guid)?.there?.[trait]
  }
  return [...byGuid.values()]
}

/** The other browser has done what stood in the last letter (`steps`), except for what it has `left`, and `made` says for those that it had
 * to make what they are called there and when that was: { id, added }. So from now on both sides agree about how these looked here when
 * the letter was written. `there` is how everything looks there now. Gives back the pairs. */
export function agree(pairs, { steps, sent }, { made = {}, left = [] }, there) {
  const theirs = new Map(there.map(one => [one.id, one]))
  const isLeft = new Set(left)
  const byGuid = new Map(pairs.map(pair => [pair.guid, pair]))
  const nameOf = ({ id, added }) => `${id} ${added}`
  const isKnown = new Set(pairs.map(nameOf))
  for (const step of steps) {
    const { what, key } = step
    if (isLeft.has(key) || !sent[key]) continue
    const pair = what === 'make' ? made[key] && { guid: key, id: made[key].id, added: made[key].added, isFolder: step.address === undefined } : byGuid.get(key)
    // One that was there already can belong to another one here. Then this one is still to be made.
    if (!pair || (what === 'make' && isKnown.has(nameOf(pair)))) continue
    const other = theirs.get(pair.id)
    // What does not look there as this browser has asked was changed there since, or it is gone. The next comparison has to notice that.
    const asked = { ...step, parent: made[step.parent]?.id ?? step.parent }
    const now = trait => (other?.added === pair.added && isSame[trait](other, asked) ? other[trait] : asked[trait])
    const looks = nowOf => Object.fromEntries(traitsIn(step).map(trait => [trait, nowOf(trait)]))
    byGuid.set(key, { ...pair, here: { ...pair.here, ...looks(trait => sent[key][trait]) }, there: { ...pair.there, ...looks(now) } })
  }
  return [...byGuid.values()]
}
