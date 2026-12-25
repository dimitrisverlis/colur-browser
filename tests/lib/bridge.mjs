// The other side of the bridge (bridge.sys.mjs): favourites as Chrome keeps them, and in it the real extension. Only the functions of
// Chrome that it uses are made here. Its letters go through the real small program of a full build, or in a quick one, which has only
// Mozilla's, through the same in a few lines.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { root } from '../../scripts/moz.mjs'
import { programPath } from './browser.mjs'

export const EXTENSION = path.join(root, 'overlay/browser/components/custom/content/bridge')
export const favourites = await import(pathToFileURL(path.join(EXTENSION, 'favourites.js')))

/** One question to the small program, and its answer. */
export const askProgram = (program, boxes, question, { raw } = {}) =>
  new Promise((resolve, reject) => {
    const child = spawn(program, ['chrome-extension://test/', '--boxes', boxes], { windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] })
    const parts = []
    child.stdout.on('data', part => parts.push(part))
    child.on('error', reject)
    child.on('close', () => {
      const all = Buffer.concat(parts)
      resolve(all.length ? JSON.parse(all.subarray(4, 4 + all.readUInt32LE(0))) : null)
    })
    child.stdin.on('error', () => {})
    const words = raw ?? Buffer.from(JSON.stringify(question))
    const size = Buffer.alloc(4)
    size.writeUInt32LE(words.length)
    child.stdin.end(Buffer.concat([size, words]))
  })

/** The same in a few lines (browser/app/nmhproxy/src/main.rs). */
function letterBox(boxes, { do: what, box, start, letter }) {
  const read = file => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null)
  const write = (file, words) => (writeFileSync(`${file}.new`, JSON.stringify(words)), renameSync(`${file}.new`, file))
  const names = existsSync(boxes) ? readdirSync(boxes).filter(name => existsSync(path.join(boxes, name, 'box.json'))) : []
  if (what === 'look') return { version: 1, boxes: names.map(name => ({ box: name, name: read(path.join(boxes, name, 'box.json')).name, isTaken: existsSync(path.join(boxes, name, 'owner.json')) })) }
  const at = name => path.join(boxes, box, name)
  if (!names.includes(box)) return { version: 1, isGone: true }
  if (what === 'begin') {
    for (const name of ['in.json', 'out.json']) rmSync(at(name), { force: true })
    write(at('owner.json'), { start })
    return { version: 1 }
  }
  if (read(at('owner.json'))?.start !== start) return { version: 1, isGone: true }
  if (what === 'end') {
    for (const name of ['owner.json', 'in.json', 'out.json', 'seen']) rmSync(at(name), { force: true })
    return { version: 1, isGone: true }
  }
  if (letter) write(at('in.json'), letter)
  writeFileSync(at('seen'), '1')
  const { isJoined, wants } = read(at('box.json'))
  return { version: 1, letter: read(at('out.json')), isJoined, wants }
}

const isOurs = (process.env.BUILD ?? 'release') !== 'quick'
export const helperPath = () => path.join(path.dirname(process.env.PROGRAM ?? programPath('release')), 'nmhproxy.exe')
const ask = (boxes, question) => (isOurs ? askProgram(helperPath(), boxes, question) : letterBox(boxes, JSON.parse(JSON.stringify(question))))

const event = () => {
  const all = []
  return { addListener: one => all.push(one), fire: (...what) => Promise.all(all.map(one => one(...what))), all }
}

/** When those were added that are there from the beginning. */
let clock = Date.UTC(2026, 10, 1)
let last = 0
const now = () => (last = Math.max(last + 1, Date.now()))

/** Chrome with these favourites, as { bar, other, phone }: each a list of { title, address } or { title, children }. `isSignedIn` puts them
 * into the account, and `beside` are others that stand only on this computer then. Without `phone` it has no such place, as long as nothing
 * came from a phone. */
export function otherChrome(boxes, { bar = [], other = [], phone, isSignedIn = true, beside } = {}) {
  let count = 4
  const all = new Map()
  const kinds = { bar: 'bookmarks-bar', other: 'other', phone: 'mobile' }
  let set = isSignedIn
  const sets = new Map()

  const events = Object.fromEntries(['onCreated', 'onRemoved', 'onChanged', 'onMoved', 'onImportEnded'].map(name => [name, event()]))
  function put({ title, address, children, added }, parentId) {
    const id = String(count++)
    all.set(id, { id, parentId, title, dateAdded: added ?? (clock += 60_000), ...(address === undefined ? { children: [] } : { url: address }) })
    all.get(parentId).children.push(id)
    for (const child of children ?? []) put(child, id)
    return id
  }
  function begin(isAccount, lists) {
    const places = {}
    for (const name of Object.keys(lists).filter(one => lists[one])) {
      const id = String(count++)
      all.set(id, { id, parentId: '0', title: kinds[name], folderType: kinds[name], syncing: isAccount, children: [], dateAdded: 0 })
      places[name] = id
    }
    // The places come first. So every account can have the same numbers for them.
    for (const [name, id] of Object.entries(places)) for (const one of lists[name]) put(one, id)
    sets.set(isAccount, places)
  }
  begin(isSignedIn, { bar, other, phone })
  if (beside) begin(false, beside)

  const give = (id, isWhole) => {
    const { children, ...one } = all.get(id)
    return { ...one, ...(children && isWhole ? { children: children.map(child => give(child, true)) } : {}) }
  }
  const has = id => {
    if (!all.has(id)) throw new Error(`Can't find bookmark for id ${id}.`)
    return all.get(id)
  }
  const leave = id => {
    const { children } = all.get(all.get(id).parentId)
    children.splice(children.indexOf(id), 1)
  }
  const isIn = (id, folder) => id === folder || (all.has(id) && isIn(all.get(id).parentId, folder))
  const bookmarks = {
    ...events,
    getTree: async () => [{ id: '0', title: '', children: [...sets.values()].flatMap(places => Object.values(places)).map(id => give(id, true)) }],
    get: async id => (has(id), [give(id)]),
    getChildren: async id => has(id).children.map(child => give(child)),
    async create({ parentId, title = '', url }) {
      if (!has(parentId).children) throw new Error('Parent is not a folder')
      if (url !== undefined) new URL(url)
      const id = put({ title: title.replace(/\s/g, ' '), address: url === undefined ? undefined : new URL(url).href, added: now() }, parentId)
      events.onCreated.fire(id)
      return give(id)
    },
    async update(id, { title, url }) {
      Object.assign(has(id), title === undefined ? {} : { title: title.replace(/\s/g, ' ') }, url === undefined ? {} : { url: new URL(url).href })
      events.onChanged.fire(id)
      return give(id)
    },
    async move(id, { parentId }) {
      has(id)
      if (!has(parentId).children || isIn(parentId, id)) throw new Error('This cannot go there')
      leave(id)
      all.get(id).parentId = parentId
      all.get(parentId).children.push(id)
      events.onMoved.fire(id)
      return give(id)
    },
    async remove(id) {
      if (has(id).children?.length) throw new Error("Can't remove non-empty folder (use recursive to force).")
      leave(id)
      all.delete(id)
      events.onRemoved.fire(id)
    },
    async removeTree(id) {
      for (const child of [...(has(id).children ?? [])]) await bookmarks.removeTree(child)
      await bookmarks.remove(id)
    },
  }

  /** The names in all folders, as lines, for a comparison with the other side. */
  function lines(isAccount = set) {
    const walk = (id, way) => all.get(id).children.flatMap(child => {
      const { title, url, children } = all.get(child)
      return children ? [`${way}${title}/`, ...walk(child, `${way}${title}/`)] : [`${way}${title} <${url}>`]
    })
    return Object.entries(sets.get(isAccount) ?? {}).flatMap(([name, id]) => walk(id, `${name}/`)).sort()
  }
  /** By its title or its address. */
  const find = words => [...all.values()].find(({ title, url }) => title === words || url === words)?.id
  /** The same as they stand in its file (old-browser.mjs). */
  function inFile() {
    const walk = id => all.get(id).children.map(child => {
      const { title, url, dateAdded: added, children } = all.get(child)
      return { title, added, guid: `guid ${child}`, ...(children ? { children: walk(child) } : { address: url }) }
    })
    return Object.fromEntries(Object.entries(sets.get(set) ?? {}).map(([name, id]) => [name, walk(id)]))
  }

  /** Whether it is ended now, before its file is written. That happens some seconds after each change. */
  let isEnding = false

  /** The extension, as if somebody had just added it to this Chrome. */
  function extension() {
    const memory = new Map()
    const copy = one => JSON.parse(JSON.stringify(one))
    const onChanged = event()
    let chrome
    let later = 0
    const inApi = () => ({
      alarms: { create() {}, onAlarm: event() },
      permissions: { contains: async () => true, remove: async () => true, onAdded: event() },
      runtime: { sendNativeMessage: async (host, question) => ask(boxes, question), openOptionsPage() {}, onStartup: event(), onInstalled: event(), onMessage: event() },
      storage: {
        onChanged,
        local: {
          get: async names => Object.fromEntries(Object.entries(names).map(([name, usual]) => [name, memory.has(name) ? copy(memory.get(name)) : usual])),
          set: async values => Object.entries(values).forEach(([name, value]) => memory.set(name, copy(value))),
        },
      },
      action: { onClicked: event() },
      bookmarks: { ...bookmarks, ...Object.fromEntries(Object.keys(events).map(name => [name, (events[name] = event())])) },
    })
    const source = readFileSync(path.join(EXTENSION, 'worker.js'), 'utf8').replace(/^import .*$/m, 'const { carryOut, listOf, placesOf } = favourites')
    /** Nobody waits here for a file that is not there. */
    const sooner = (work, ms) => (ms < 3000 ? setTimeout(work, ms) : isEnding ? 0 : setTimeout(work, 10))
    function open() {
      chrome = inApi()
      const brands = [{ brand: 'Not;A=Brand' }, { brand: 'Chromium' }, { brand: 'Google Chrome' }]
      new Function('chrome', 'favourites', 'navigator', 'setTimeout', 'Date', source)(chrome, favourites, { userAgentData: { brands } }, sooner, { now: () => Date.now() + later })
    }
    open()
    const press = question => new Promise(resolve => chrome.runtime.onMessage.all[0](question, null, resolve))
    return {
      /** What somebody presses on its page. */
      press,
      async begin(name) {
        const { boxes: there } = await press({ do: 'look' })
        const one = there.find(each => !name || each.name === name)
        if (!one) throw new Error('No browser is there')
        return press({ do: 'begin', box: one.box, name: one.name })
      },
      /** A minute goes by. */
      look: () => ((later += 60_000), chrome.alarms.onAlarm.fire()),
      known: name => memory.get(name),
      memory,
      /** This Chrome is closed, and opened again after a while. */
      reopen: () => ((later += 600_000), open()),
      /** It is ended while `work` goes on, as soon as that `isDone`: what it did last is not in its file, and it gives the same numbers again. */
      async end(work, isDone) {
        const [before, highest] = [[...all].map(([id, one]) => [id, copy(one)]), count]
        isEnding = true
        work()
        while (!isDone()) await new Promise(resolve => setTimeout(resolve, 20))
        all.clear()
        for (const [id, one] of before) all.set(id, one)
        count = highest
        isEnding = false
        later += 600_000
        open()
      },
    }
  }

  return {
    bookmarks,
    lines,
    find,
    inFile,
    extension,
    /** Somebody signs out, and what was in the account is not on this computer any more. Or they sign in again: with `lists` into another
     * account. */
    signOut() {
      const places = sets.get(true)
      sets.delete(true)
      set = false
      if (!sets.has(false)) begin(false, { bar: [], other: [] })
      return () => {
        sets.set(true, places)
        set = true
      }
    },
    signIn(lists, { isAsBefore, stays = false } = {}) {
      sets.delete(true)
      // What stood there only on this computer can stay beside the account.
      if (!stays) sets.delete(false)
      // Each time when it is opened Chrome counts on from the largest number that it still has. So another account can get the same ones,
      // beginning with this one.
      if (isAsBefore) {
        all.clear()
        count = Number(isAsBefore)
      }
      begin(true, lists)
      set = true
    },
    /** How everything stands in it now, with what an `extension` remembers. Gives back what makes it so again. */
    copy(extension) {
      const [before, places, highest, memory] = [[...all].map(([id, one]) => [id, structuredClone(one)]), [...sets].map(([name, one]) => [name, { ...one }]), count, [...extension.memory]]
      return () => {
        for (const [target, source] of [[all, before], [sets, places], [extension.memory, memory]]) {
          target.clear()
          for (const [name, one] of source) target.set(name, one)
        }
        count = highest
        extension.reopen()
      }
    },
    /** Its file was written anew, and everything has another number. */
    renumber() {
      const names = new Map([...all.keys()].map(id => [id, String(5000 + count++)]))
      const old = [...all.values()]
      all.clear()
      for (const { id, parentId, children, ...one } of old) all.set(names.get(id), { ...one, id: names.get(id), parentId: names.get(parentId) ?? parentId, ...(children ? { children: children.map(child => names.get(child)) } : {}) })
      for (const places of sets.values()) for (const [name, id] of Object.entries(places)) places[name] = names.get(id)
    },
  }
}
