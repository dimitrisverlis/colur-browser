/* Keeps the favourites of this browser the same as those of the other one on this computer. It speaks with a small program that belongs to
 * the other browser (nmhproxy, the letter box), and with nobody on the internet. Whatever is in the account of this browser goes on to the
 * phone from here, as always.
 *
 * A letter always holds all favourites, so none is ever missed. The answer holds what has changed on the other side. */

import { carryOut, listOf, placesOf } from './favourites.js'

const HOST = 'custom.browser_bridge'
const VERSION = 1
/** So long after a change, because several often come together. */
const SOON = 1500
/** This browser writes its favourites down only some seconds after they have changed. */
const WRITTEN = 4000
/** After so long without a letter this browser was closed, or the computer asleep. */
const AWAY = 5 * 60_000
/** Then it takes a moment until everything is here that is new in its account. */
const ARRIVING = 90_000
/** So many of its last letters each one names. */
const SEALS = 500
/** So often it is written down how far a letter is. The first one can have thousands of favourites in it. */
const NOTED = 1000

const { alarms, permissions, runtime, storage } = chrome
const ask = question => runtime.sendNativeMessage(HOST, question)

/** What is remembered here: the `box` of the other browser and for whom it is (`name`), who we are for it (`start`), the last letter from
 * there that was carried out (`done`) with what it `made` and what was `left`, and how far we are with the one after it (`doing`). `told` is
 * how many letters went away, `seals` those of the last ones, the newest first, `sent` a mark of the last one, and `given` the last wish of
 * the other browser for a whole one. `last` is when that browser was asked the last time, and `returned` when this one was there again
 * after a while.
 *
 * Each letter has a number and a seal of its own, on both ways. When somebody puts back an older copy of one of the two browsers, two
 * different letters can have the same number. */
const FRESH = { box: '', name: '', start: '', done: { number: 0, seal: '' }, made: {}, left: [], doing: null, told: 0, seals: [], sent: '', given: 0, last: 0, returned: 0, isJoined: false, trouble: '' }
const known = () => storage.local.get(FRESH)

async function markOf(words) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(words)))
  return Array.from(bytes.subarray(0, 12), byte => byte.toString(16).padStart(2, '0')).join('')
}

/** What this browser calls itself. */
function nameOfBrowser() {
  const names = navigator.userAgentData?.brands.map(({ brand }) => brand) ?? []
  return names.find(name => !/^chromium$/i.test(name) && !/not.*brand/i.test(name)) ?? 'Chromium'
}

const mayRead = () => permissions.contains({ permissions: ['bookmarks'] })
/** What each of the places is called here. */
const rootsOf = places => Object.fromEntries(Object.entries(places).map(([name, { id }]) => [name, id]))

/** Whether a letter is for whoever is signed in now. The places have other numbers after a new sign-in, but not always. So it also tells when
 * some of their favourites were added (`signs`). */
function isForThem({ set, roots = {}, signs = [] }, now) {
  const here = rootsOf(now.places)
  const moments = new Set(listOf(now.places).map(({ added }) => added))
  return set === now.set && Object.entries(roots).every(([name, id]) => !here[name] || here[name] === id) && signs.filter(one => moments.has(one)).length * 2 >= signs.length
}

let going = null
let isAskedAgain = false

/** One letter there, and one back. */
async function exchange() {
  const { last } = await known()
  // It can even have come back from an older copy. The other browser notices that when it hears how everything stands here.
  if (last && Math.abs(Date.now() - last) > AWAY) await storage.local.set({ returned: Date.now(), sent: '' })
  const { box, start, done, made, left, doing, told, seals, sent, given, returned } = await known()
  if (!box || !(await mayRead())) return
  const { set, places, beside } = placesOf(await chrome.bookmarks.getTree())
  const all = listOf(places)
  const isThere = new Set(all.map(({ address }) => address))
  const alone = listOf(beside).filter(({ address }) => /^https?:/i.test(address) && !isThere.has(address)).length
  const letter = { version: VERSION, start, from: nameOfBrowser(), set, places: Object.keys(places), roots: rootsOf(places), alone, done, made, left, all }
  const mark = await markOf(JSON.stringify(letter))
  if (mark !== sent) {
    const more = { told: told + 1, seals: [crypto.randomUUID().slice(0, 8), ...seals].slice(0, SEALS) }
    Object.assign(letter, more)
    await storage.local.set(more)
  }
  const { letter: back, isGone, isJoined, wants, error } = await ask({ do: 'exchange', box, start, letter: mark === sent ? null : letter })
  if (error) throw new Error(error)
  // Somebody has ended it on the other side, or another account of this browser has taken its place.
  if (isGone) {
    await storage.local.set(FRESH)
    // Nothing of this browser has to stay open for it any more.
    return void (await permissions.remove({ permissions: ['background', 'bookmarks'] }).catch(() => {}))
  }
  // The other browser has begun anew, and does not know what stood in the last letter.
  const isWanted = Boolean(wants) && wants !== given && mark === sent
  await storage.local.set({ sent: isWanted ? '' : mark, given: wants || given, last: Date.now(), isJoined, trouble: '' })
  if (isWanted) return void (isAskedAgain = true)
  if (back?.version !== VERSION || back.start !== start) return
  if (back.number !== done.number + 1) {
    // Either that one was done already, or one of the two has come back from an older copy. Then the other one has to hear how it is here.
    if (back.seal !== done.seal) await storage.local.set({ sent: '' })
    return
  }
  // Something can have changed since the letter was written, and somebody else can even have signed in.
  const now = placesOf(await chrome.bookmarks.getTree())
  if (!isForThem(back, now)) return
  // What came from the phone meanwhile can still be on its way, and the other browser has it already. Whoever makes it now has it twice.
  if (Math.abs(Date.now() - returned) < ARRIVING && back.steps.some(({ what }) => what === 'make')) return
  // This browser can have been closed in the middle of it. What was made last and not noted yet is recognised by how it looks.
  const { number, seal, steps } = back
  const before = doing?.seal === seal ? doing.made : {}
  let noted = 0
  const note = async made => {
    if (Date.now() - noted < NOTED) return
    noted = Date.now()
    await storage.local.set({ doing: { seal, made } })
  }
  const result = await carryOut(steps, { ...now, bookmarks: chrome.bookmarks, made: before, note })
  // Whoever closes this browser before it has written that down finds the letter again, and it is done once more.
  if (steps.length) await new Promise(resolve => setTimeout(resolve, WRITTEN))
  await storage.local.set({ done: { number, seal }, ...result, doing: null })
  // The other side waits to hear what became of it.
  isAskedAgain = true
}

/** Only one at a time. Whoever asks meanwhile gets another one afterwards. */
function go() {
  isAskedAgain = Boolean(going)
  going ??= (async () => {
    do {
      isAskedAgain = false
      await exchange()
    } while (isAskedAgain)
  })()
    .catch(error => storage.local.set({ trouble: String(error.message ?? error) }))
    .finally(() => (going = null))
  return going
}

let timer
const soon = () => {
  clearTimeout(timer)
  timer = setTimeout(go, SOON)
}

/** The favourites may only be watched once somebody has agreed to that. */
function watch() {
  for (const what of ['onCreated', 'onRemoved', 'onChanged', 'onMoved', 'onImportEnded']) chrome.bookmarks[what].addListener(soon)
}
if (chrome.bookmarks) watch()
permissions.onAdded.addListener(({ permissions: more = [] }) => {
  if (!more.includes('bookmarks')) return
  watch()
  go()
})

// It sleeps most of the time, and nobody can wake it from outside. So it also looks by itself.
alarms.create('look', { periodInMinutes: 1 })
alarms.onAlarm.addListener(go)
runtime.onStartup.addListener(go)
runtime.onInstalled.addListener(({ reason }) => reason === 'install' && runtime.openOptionsPage())
chrome.action.onClicked.addListener(() => runtime.openOptionsPage())

/** What the page asks for (page.js). */
const WORK = {
  look: () => ask({ do: 'look' }),
  async again() {
    await go()
    return known()
  },
  async begin({ box, name }) {
    const start = crypto.randomUUID()
    const { error, isGone } = await ask({ do: 'begin', box, start })
    if (error || isGone) throw new Error(error ?? 'gone')
    await storage.local.set({ ...FRESH, box, name, start })
    await go()
    return known()
  },
  async stop() {
    const { box, start } = await known()
    await storage.local.set(FRESH)
    if (box) await ask({ do: 'end', box, start }).catch(console.error)
    return known()
  },
}
runtime.onMessage.addListener((question, _from, answer) => {
  if (!Object.hasOwn(WORK, question.do)) return false
  WORK[question.do](question).then(answer, error => answer({ error: String(error.message ?? error) }))
  return true
})
