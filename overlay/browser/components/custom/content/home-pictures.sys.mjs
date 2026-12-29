/* The photographs that can stand behind the home page: `own` are those that somebody has chosen themselves, `net` those that have come from the
 * internet (home-net.mjs). Each kind has a folder with a list in it. Which one shows, and when the next one comes, is the same for all windows. */

import { lookNow } from './home-look.mjs'

const MINUTE = 60_000
/** Whoever shows something of it hears here that it is different now. */
export const CHANGED = 'custom-home-picture'
const LIST = 'list.json'
/** Their own ones go along into a copy of everything (copies.sys.mjs), and to a new person who is like them (people.mjs). */
export const OWN_FOLDER = 'home-pictures'
/** So was the only one called in earlier versions, and so it is in copies that were made with them. */
export const ONLY = 'home-picture.webp'

/** How many of each stay here. */
export const MOST = { own: 60, net: 30 }
/** So many new ones come in a day at most, and so many that nobody has seen yet wait for their turn. */
const A_DAY = 16
const AHEAD = 3

const tell = () => Services.obs.notifyObservers(null, CHANGED)

class Album {
  #kind
  #list
  #saving = Promise.resolve()
  #worker = null
  #quietUntil = 0
  /** Whether new ones are on their way, and whether the last ones did not come. */
  isBusy = false
  hasFailed = false

  constructor(kind) {
    this.#kind = kind
  }

  get folder() {
    return this.#kind === 'own' ? PathUtils.join(PathUtils.profileDir, OWN_FOLDER) : PathUtils.join(PathUtils.localProfileDir, 'home-pictures-net')
  }

  pathOf(id) {
    return PathUtils.join(this.folder, `${id}.webp`)
  }

  #load() {
    this.#list ??= this.#read()
    return this.#list
  }

  async #read() {
    if (this.#kind === 'own') await this.#takeOver()
    const said = Object(await IOUtils.readJSON(PathUtils.join(this.folder, LIST)).catch(() => null))
    const known = Array.isArray(said.items) ? said.items.filter(one => /^\w+$/.test(one?.id)) : []
    const areThere = await Promise.all(known.map(({ id }) => IOUtils.exists(this.pathOf(id))))
    return { now: null, since: 0, trail: [], waiting: [], refused: [], day: '', count: 0, ...said, items: known.filter((_, at) => areThere[at]) }
  }

  /** Earlier versions had only one picture. It becomes the first of several. */
  async #takeOver() {
    const [before, now] = [PathUtils.join(PathUtils.profileDir, ONLY), this.pathOf('first')]
    if (!(await IOUtils.exists(before))) return
    try {
      await IOUtils.makeDirectory(this.folder)
      const said = Object(await IOUtils.readJSON(PathUtils.join(this.folder, LIST)).catch(() => null))
      await IOUtils.move(before, now)
      await IOUtils.writeJSON(PathUtils.join(this.folder, LIST), { ...said, items: [{ id: 'first' }, ...(said.items ?? []).filter(({ id }) => id !== 'first')], now: 'first', since: Date.now() })
    } catch (error) {
      console.error(error)
    }
  }

  #save(list) {
    const place = PathUtils.join(this.folder, LIST)
    this.#saving = this.#saving.then(() => IOUtils.writeJSON(place, list, { tmpPath: `${place}.tmp` })).catch(console.error)
    return this.#saving
  }

  async all() {
    return (await this.#load()).items
  }

  /** The one that shows now. `isNew` says that a new page asks, and `shown` which one this page has already. */
  async current({ isNew = false, shown = null } = {}) {
    const list = await this.#load()
    if (!list.items.length) return null
    const find = id => list.items.find(one => one.id === id)
    const { every } = lookNow().photos
    // When the next one only comes with a new page, every page keeps its own.
    if (every === 'page' && !isNew && find(shown)) return find(shown)
    const isDue = every === 'page' ? isNew : every > 0 && Date.now() - list.since >= every * MINUTE
    if (!find(list.now) || (isDue && list.items.length > 1)) this.#go(list, 1)
    return find(list.now)
  }

  /** In how many milliseconds the next one comes, or nothing when it does not come by itself. */
  async left() {
    const { items, since } = await this.#load()
    const { every } = lookNow().photos
    return every > 0 && items.length > 1 ? Math.max(0, since + every * MINUTE - Date.now()) : null
  }

  #go(list, by) {
    const at = list.items.findIndex(({ id }) => id === list.now)
    // What nobody has seen yet comes first.
    let next = by > 0 ? list.items.find(one => !one.seen && one.id !== list.now) : undefined
    while (by < 0 && list.trail.length && !next) {
      const before = list.trail.pop()
      next = list.items.find(({ id }) => id === before)
    }
    next ??= list.items.at((at + by) % list.items.length)
    if (by > 0 && at >= 0) list.trail = [...list.trail, list.now].slice(-MOST[this.#kind])
    list.now = next.id
    list.since = next.seen = Date.now()
    this.#save(list)
  }

  /** To the next one, or back to the one before. */
  async step(by) {
    const list = await this.#load()
    if (list.items.length < 2) return
    this.#go(list, by)
    tell()
  }

  /** To the one that somebody has pressed. */
  async show(id) {
    const list = await this.#load()
    if (!list.items.some(one => one.id === id)) return
    list.now = id
    list.since = Date.now()
    await this.#save(list)
    tell()
  }

  /** Whether there is still room for one of their own. */
  async hasRoom() {
    return (await this.#load()).items.length < MOST[this.#kind]
  }

  async add(one, bytes) {
    const list = await this.#load()
    // They can have chosen other topics while it was on its way.
    if (this.#kind === 'net' && !lookNow().photos.topics.includes(one.topic)) return
    await IOUtils.makeDirectory(this.folder)
    await IOUtils.write(this.pathOf(one.id), bytes, { tmpPath: `${this.pathOf(one.id)}.tmp` })
    list.items = [...list.items.filter(({ id }) => id !== one.id), one]
    if (this.#kind === 'net') {
      list.count += 1
      // The one that shows can be about something that they do not want any more.
      const now = list.items.find(({ id }) => id === list.now)
      if (now && !lookNow().photos.topics.includes(now.topic)) {
        this.#go(list, 1)
        this.#drop(list, now.id)
      }
      while (list.items.length > MOST.net) this.#drop(list, (list.items.find(({ id, seen }) => seen && id !== list.now) ?? list.items[0]).id)
    }
    await this.#save(list)
    tell()
  }

  #drop(list, id) {
    list.items = list.items.filter(one => one.id !== id)
    list.trail = list.trail.filter(one => one !== id)
    IOUtils.remove(this.pathOf(id), { ignoreAbsent: true }).catch(console.error)
  }

  async remove(id) {
    const list = await this.#load()
    if (list.now === id && list.items.length > 1) this.#go(list, 1)
    this.#drop(list, id)
    if (this.#kind === 'net') list.refused = [...list.refused, id].slice(-500)
    await this.#save(list)
    tell()
  }

  /* ---- Only for those from the internet: what is still to come, and whose turn it is to fetch it */

  /** How many should come now. */
  async lacks() {
    const list = await this.#load()
    const today = new Date().toDateString()
    if (list.day !== today) Object.assign(list, { day: today, count: 0 })
    return Math.max(0, Math.min(AHEAD - list.items.filter(({ seen }) => !seen).length, A_DAY - list.count))
  }

  /** The next one to fetch, out of those that were found last. */
  async nextFound() {
    const list = await this.#load()
    const { topics } = lookNow().photos
    let one
    do one = list.waiting.shift()
    while (one && (!topics.includes(one.topic) || list.refused.includes(one.id) || list.items.some(({ id }) => id === one.id)))
    return one
  }

  async found(all) {
    const list = await this.#load()
    list.waiting = all
    await this.#save(list)
  }

  /** They want something else to be on them. What is there about the rest goes, and today new ones may come once more. */
  async newTopics() {
    const list = await this.#load()
    const { topics } = lookNow().photos
    for (const { id, topic } of [...list.items]) if (!topics.includes(topic) && id !== list.now) this.#drop(list, id)
    Object.assign(list, { waiting: [], count: 0 })
    await this.#save(list)
    this.#quietUntil = 0
    tell()
  }

  /** One window fetches for all. Gives back whether it is this one. */
  begin(window) {
    if ((this.#worker && !this.#worker.closed) || Date.now() < this.#quietUntil) return false
    this.#worker = window
    this.isBusy = true
    tell()
    return true
  }

  /** `quiet` says for how many milliseconds nobody asks again, when something went wrong. */
  end(quiet = 0) {
    this.#worker = null
    this.isBusy = false
    this.hasFailed = quiet > 0
    this.#quietUntil = Date.now() + quiet
    tell()
  }

  /** Somebody has pressed the button for it. */
  tryAgain() {
    this.#quietUntil = 0
  }
}

export const albums = { own: new Album('own'), net: new Album('net') }

/** For somebody new who begins with everything that this person has. */
export async function copyPictures(folder) {
  // Asking for them also takes the one of an earlier version in.
  if ((await albums.own.all()).length) await IOUtils.copy(albums.own.folder, PathUtils.join(folder, OWN_FOLDER), { recursive: true })
}
