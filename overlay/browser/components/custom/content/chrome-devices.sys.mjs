/* The other devices of whoever is signed in to Chrome, or to a browser built like it, and the pages that are open there. As long as
 * that browser runs on this computer, it hears of every change on the phone and writes it into a small database of its own. This
 * only reads there, and only after the person asked for it. */

import { entriesIn, Reader } from './leveldb.sys.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { setTimeout: 'resource://gre/modules/Timer.sys.mjs' })

const wait = ms => new Promise(resolve => lazy.setTimeout(resolve, ms))

const PLACE = ['Sync Data', 'LevelDB']

/* ---- Everything in there is written in one way: numbered fields, each a number or some bytes. What a number means stands in
 * Chrome's public source, in components/sync/protocol. */

const NUMBER = 0
const LONG = 1
const PART = 2
const SHORT = 5

/** number → all that is written under it, in its order. */
function fieldsOf(bytes) {
  const fields = new Map()
  const from = new Reader(bytes)
  while (!from.isAtEnd) {
    const head = from.number()
    const kind = head % 8
    if (![NUMBER, LONG, PART, SHORT].includes(kind)) throw new Error(`Not known here: ${kind}`)
    const value = kind === NUMBER ? from.number() : kind === PART ? from.part() : from.take(kind === LONG ? 8 : 4)
    const field = Math.floor(head / 8)
    if (!fields.has(field)) fields.set(field, [])
    fields.get(field).push(value)
  }
  return fields
}

const decoder = new TextDecoder()

/** The last value counts where there should be only one. A number below zero stands there as a very large one. */
const numberOf = (fields, field) => {
  const number = fields.get(field)?.at(-1) ?? 0
  return number < 2 ** 63 ? number : number - 2 ** 64
}
const wordsOf = (fields, field) => decoder.decode(fields.get(field)?.at(-1) ?? new Uint8Array())
const partsOf = (fields, field) => (fields.get(field) ?? []).map(fieldsOf)

/* ---- Devices */

/** What kind of device it is: their number for its shape, and the older one that also said which system it has. */
const SHAPES = { 1: 'computer', 2: 'phone', 3: 'tablet' }
const OLD_KINDS = { 1: 'computer', 2: 'computer', 3: 'computer', 4: 'computer', 6: 'phone', 7: 'tablet' }

const kindOf = (fields, shape, old) => SHAPES[numberOf(fields, shape)] ?? OLD_KINDS[numberOf(fields, old)] ?? 'computer'

/** What a person would call it. Many phones only tell the number of their model, and then whoever made it says more. */
function nameIn(fields) {
  const [given, model, maker, known] = [2, 11, 12, 22].map(field => wordsOf(fields, field).trim())
  if (known) return known
  if (given && given !== model) return given
  return /^apple/i.test(maker) ? model.replace(/[\d,].*/, '') : maker.replace(/^./, letter => letter.toLocaleUpperCase()) || model
}

/** Chrome's number for what is open on a device. */
const PAGES = 50119
/** Its numbers for two of the systems, and the first version for Android that says what it tells. */
const [WINDOWS, ANDROID] = [1, 5]
const SAYS_SINCE = 156

/** `isSilent` when that device says that its pages are not to be told. Nothing for what is no browser: the Google app of an iPhone tells
 * of itself there too. */
function deviceIn(bytes) {
  const fields = fieldsOf(bytes)
  const version = partsOf(fields, 17).map(about => wordsOf(about, 1))[0] ?? wordsOf(fields, 5)
  if (!version || wordsOf(fields, 4).startsWith('iGSA')) return null
  const [wishes] = partsOf(fields, 14)
  const wanted = wishes?.get(2) ?? []
  const system = numberOf(fields, 19)
  const says = system !== ANDROID || Number.parseInt(version) >= SAYS_SINCE
  return {
    id: wordsOf(fields, 1),
    name: nameIn(fields),
    kind: kindOf(fields, 20, 3),
    seen: Math.min(numberOf(fields, 8), Date.now()),
    isSilent: says && wanted.length > 0 && !wanted.includes(PAGES),
    isWindows: system === WINDOWS,
  }
}

/* ---- What is open on them. Each device has one entry with its windows, and one for each page that is open. */

const isPage = address => /^https?:/.test(address)

/** Until a few versions ago each session was called like its device with a word before it. */
const deviceOf = fields => wordsOf(fields, 1).replace(/^session_sync/, '')

/** A page keeps the way that led to it. The one that shows is somewhere in there. The clock of a phone can be ahead. */
function pageIn(fields) {
  const way = partsOf(fields, 7)
  const shown = way[Math.max(0, Math.min(numberOf(fields, 4), way.length - 1))]
  if (!shown) return null
  return { id: numberOf(fields, 1), address: wordsOf(shown, 2), title: wordsOf(shown, 4), when: Math.min(Math.max(numberOf(fields, 14), numberOf(shown, 9)), Date.now()) }
}

/** An entry of either kind: { device, windows, name, kind } or { device, page }. */
function sessionIn(bytes) {
  const fields = fieldsOf(bytes)
  const device = deviceOf(fields)
  const [head] = partsOf(fields, 2)
  if (head) return { device, name: wordsOf(head, 3), kind: kindOf(head, 5, 4), open: partsOf(head, 2).flatMap(window => window.get(4) ?? []) }
  const [page] = partsOf(fields, 3)
  return { device, page: page ? pageIn(page) : null }
}

/** A word for the state of that database, which is another one after every change in it. Its files only grow, come and go. */
export async function wordForDevices(folder) {
  const files = await IOUtils.getChildren(PathUtils.join(folder, ...PLACE), { ignoreAbsent: true })
  const sizes = files.map(async path => `${PathUtils.filename(path)} ${(await IOUtils.stat(path).catch(() => null))?.size}`)
  return (await Promise.all(sizes)).filter(name => /^\d+\./.test(name)).sort().join()
}

/* ---- All of it */

const DEVICES = 'device_info-dt-'
const SESSIONS = 'sessions-dt-'
/** What it says about itself. The second one is only there while it hears of the pages of other devices. In this field of both stands
 * which device this computer is. */
const ITSELF = 'device_info-GlobalMetadata'
const HEARS = 'sessions-GlobalMetadata'
const OWN_ID = 5
/** How far it has come with hearing of them. Zero is not even begun. */
const PROGRESS = 9

/** In its settings stand the names that this computer had until a few days ago, and the devices that somebody does not want to see. */
const FORMER = 'sync.local_device_guids_with_timestamp'
const HIDDEN = 'sync.device_tab_visibility_hidden_sessions'

const DAY = 24 * 60 * 60 * 1000
/** After so long the pages of a device are forgotten there too, as soon as that browser runs again. */
const FORGOTTEN = 28 * DAY

/** Whoever puts Chrome on their phone anew has a new device there, and the old one stays for weeks. Two that are called the same are the
 * same one when only one of them has been heard of lately. */
const LONG_SILENT = 3 * DAY
const isReplaced = (one, all) => all.some(({ name, kind, seen }) => name === one.name && kind === one.kind && seen - one.seen > LONG_SILENT)

/** One entry that is written in a new way must not take all the others with it. */
function read(one, bytes) {
  try {
    return one(bytes)
  } catch (error) {
    console.error(error)
    return null
  }
}

/** { devices, own, hears }. The devices are all but this one: { id, name, kind, seen, isSilent, pages }. `kind` is 'phone', 'tablet' or
 * 'computer', `seen` when it was last heard of, `isSilent` whether it does not tell its pages, and `pages` what is open there, as
 * { address, title, when }, the one that was used last first. `own` are all ids that this computer has or had, and `hears` is whether
 * that browser hears of such pages at all. `setting` gives what stands in its settings under a name. */
export async function readDevices(folder, setting) {
  const place = PathUtils.join(folder, ...PLACE)
  if (!(await IOUtils.exists(PathUtils.join(place, 'CURRENT')))) return { devices: [], own: [], hears: false }
  const all = await entriesIn(place, [DEVICES, SESSIONS, ITSELF, HEARS], wait)
  const entries = name => [...all].filter(([key]) => key.startsWith(name)).map(([, bytes]) => bytes)

  const isHidden = Object.keys(setting(HIDDEN) ?? {})
  const own = new Set([
    ...[ITSELF, HEARS].flatMap(entries).map(bytes => read(fields => wordsOf(fieldsOf(fields), OWN_ID), bytes)),
    ...[setting(FORMER) ?? []].flat().map(({ cache_guid: id }) => id),
  ])
  const devices = new Map(entries(DEVICES).map(bytes => read(deviceIn, bytes)).filter(Boolean).map(device => [device.id, { ...device, pages: [] }]))
  const sessions = entries(SESSIONS).map(bytes => read(sessionIn, bytes)).filter(Boolean)

  for (const { device: id, name, kind, open } of sessions.filter(({ open }) => open)) {
    const pages = new Map()
    for (const { device, page } of sessions) {
      // One that is in no window was closed there.
      if (device === id && page && open.includes(page.id) && isPage(page.address) && !(pages.get(page.address)?.when >= page.when)) pages.set(page.address, page)
    }
    const known = devices.get(id)
    const list = [...pages.values()].map(({ address, title, when }) => ({ address, title, when })).sort((a, b) => b.when - a.when)
    const isOld = isHidden.includes(id) || !(list[0]?.when > Date.now() - FORGOTTEN)
    devices.set(id, { ...known, id, name: known?.name || name, kind: known?.kind ?? kind, seen: Math.max(known?.seen ?? 0, list[0]?.when ?? 0), isSilent: Boolean(known?.isSilent), pages: isOld ? [] : list })
  }
  // This computer can have had other ids before, which its settings have forgotten. Windows gives each computer a name of its own.
  const here = new Set([...devices.values()].filter(({ id, isWindows }) => own.has(id) && isWindows).map(({ name }) => name))
  for (const { id, name, kind } of devices.values()) if (kind === 'computer' && here.has(name)) own.add(id)
  const others = [...devices.values()].filter(({ id }) => id && !own.has(id))
  return {
    devices: others.filter(one => !isReplaced(one, others)).map(({ isWindows, ...device }) => device).sort((a, b) => b.seen - a.seen),
    own: [...own].filter(Boolean),
    hears: entries(HEARS).some(bytes => read(state => numberOf(fieldsOf(state), PROGRESS), bytes)),
  }
}
