/* The same favourites here and in another browser on this computer, and through that one on the phone. No program can write into the
 * favourites of Chrome from outside. So there is an extension of ours for it (bridge/), and a small program that belongs to this browser
 * hands letters over between the two (browser/app/nmhproxy). A letter from there holds all of its favourites, a letter from here what has
 * to change there. bridge-compare.sys.mjs works that out.
 *
 * Nothing of it runs before somebody has turned it on, and nothing goes over the internet from here. Before anything changes on either
 * side for the first time the person hears how much that is, and a copy of both is kept. */

import { agree, compare, looksOf, PLACES, settle, thoseThatCount } from 'resource://custom/bridge-compare.sys.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  BookmarkHTMLUtils: 'resource://gre/modules/BookmarkHTMLUtils.sys.mjs',
  clearInterval: 'resource://gre/modules/Timer.sys.mjs',
  clearTimeout: 'resource://gre/modules/Timer.sys.mjs',
  everythingKept: 'resource://custom/kept.sys.mjs',
  followKept: 'resource://custom/kept.sys.mjs',
  me: 'resource://custom/people.sys.mjs',
  nameFrom: 'resource://custom/moving-in.sys.mjs',
  noteBridge: 'resource://custom/moving-in.sys.mjs',
  PlacesBrowserStartup: 'moz-src:///browser/components/places/PlacesBrowserStartup.sys.mjs',
  PlacesUtils: 'resource://gre/modules/PlacesUtils.sys.mjs',
  setInterval: 'resource://gre/modules/Timer.sys.mjs',
  setTimeout: 'resource://gre/modules/Timer.sys.mjs',
  whatIsNamed: 'resource://custom/moving-in.sys.mjs',
})

const { appinfo, dirsvc, obs, prefs } = Services
const isWindows = appinfo.OS === 'WINNT'

/** Whoever shows something of it hears here that it has changed. */
export const CHANGED = 'custom-bridge'
const tell = () => obs.notifyObservers(null, CHANGED)
/** What somebody has to hear, whichever window they are in: `first` that the other browser has answered and waits for a yes, `held` that very
 * many are gone on one side, and `other` that somebody else is signed in there now. */
export const NEWS = 'custom-bridge-news'

const ON = 'custom.bridge.on'
/** The number of the extension, and its page in the store of Chrome, as soon as there is one. */
const ID = 'custom.bridge.id'
const STORE = 'custom.bridge.store'
export const isOn = () => prefs.getBoolPref(ON, false)
export const storePage = () => prefs.getStringPref(STORE, '')

/* ---- The box: a folder for each person here, where both sides put their letters (main.rs of nmhproxy says what lies in it) */

/** Only a test gives another place. Then nothing is written into the settings of Windows either. */
const TEST = 'custom.bridge.test'
const place = () => prefs.getStringPref(TEST, '') || PathUtils.join(dirsvc.get('UAppData', Ci.nsIFile).path, 'Bridge')
const boxOf = folder => PathUtils.join(place(), PathUtils.filename(folder).replace(/[^\w-]/g, '_').slice(0, 64))
const inBox = name => PathUtils.join(boxOf(PathUtils.profileDir), name)
/** The small program, or one that looks for harmful files, can have one of them open for a moment. */
async function patiently(what) {
  for (let left = 10; ; left--) {
    try {
      return await what()
    } catch (error) {
      if (!left) throw error
      await new Promise(resolve => lazy.setTimeout(resolve, 200))
    }
  }
}
const write = (file, what) => patiently(() => IOUtils.writeJSON(file, what, { tmpPath: `${file}.tmp` }))
const remove = file => patiently(() => IOUtils.remove(file, { ignoreAbsent: true, recursive: true }))

/** Takes a box away. First goes what says that somebody wants it. */
async function removeBox(folder) {
  await remove(PathUtils.join(folder, 'box.json'))
  await remove(folder)
}

const helper = () => {
  const file = dirsvc.get('XREExeF', Ci.nsIFile).parent
  file.append(isWindows ? 'nmhproxy.exe' : 'nmhproxy')
  return file
}

/** Whether it can be offered here at all. */
export const canBridge = () => Boolean(prefs.getStringPref(TEST, '') || (isWindows && prefs.getStringPref(ID, '') && helper().exists()))

/** As long as this browser needs a whole letter from there: a number, another one for each such wish. The extension sends nothing when nothing
 * has changed there since its last letter, and it cannot know that this one was never read. */
let wish = 0

/** For whom the box is. The extension shows that when there are several. */
const nameBox = () => write(inBox('box.json'), { name: lazy.me()?.name ?? '', isJoined: Boolean(state.isJoined), wants: wish })

/* ---- Where other browsers look for a program with which an extension may speak */

const NAME = 'custom.browser_bridge'
const BROWSERS = ['Google\\Chrome', 'Chromium', 'Microsoft\\Edge', 'BraveSoftware\\Brave-Browser', 'Vivaldi']
const description = () => PathUtils.join(place(), `${NAME}.json`)

/** Calls `work` with the settings of each of those browsers, if it is there. */
function forEachBrowser(work) {
  if (!isWindows || prefs.getStringPref(TEST, '')) return
  for (const browser of BROWSERS) {
    const key = Cc['@mozilla.org/windows-registry-key;1'].createInstance(Ci.nsIWindowsRegKey)
    try {
      key.open(key.ROOT_KEY_CURRENT_USER, `Software\\${browser}`, key.ACCESS_ALL)
      work(key)
    } catch {
      // That one was never here, or nobody may write there.
    } finally {
      key.close()
    }
  }
}

async function register() {
  const allowed = prefs.getStringPref(ID, '').split(',').filter(Boolean)
  await IOUtils.makeDirectory(place(), { createAncestors: true, ignoreExisting: true })
  await write(description(), { name: NAME, description: appinfo.name, path: helper().path, type: 'stdio', allowed_origins: allowed.map(id => `chrome-extension://${id}/`) })
  forEachBrowser(key => {
    const own = key.createChild(`NativeMessagingHosts\\${NAME}`, key.ACCESS_ALL)
    own.writeStringValue('', description())
    own.close()
  })
}

/** As long as anybody here still uses it all of that stays. */
async function unregister() {
  const all = await IOUtils.getChildren(place(), { ignoreAbsent: true })
  for (const one of all) if (await IOUtils.exists(PathUtils.join(one, 'box.json'))) return
  forEachBrowser(key => {
    if (!key.hasChild(`NativeMessagingHosts\\${NAME}`)) return
    const hosts = key.openChild('NativeMessagingHosts', key.ACCESS_ALL)
    hosts.removeChild(NAME)
    const isEmpty = !hosts.childCount && !hosts.valueCount
    hosts.close()
    if (isEmpty) key.removeChild('NativeMessagingHosts')
  })
  await remove(description())
}

/* ---- What is remembered. It holds how all favourites looked on both sides when they were the same. */

const FRESH = () => ({
  // Which extension it is, in which browser, and what of its favourites counts: those of an account, or those on this computer (`set`). Of
  // each place its number there (`roots`), because a new sign-in gives it another one.
  start: '',
  from: '',
  set: '',
  places: PLACES,
  roots: {},
  // So many pages stand there only on this computer, beside the account.
  alone: 0,
  // Everything as it was there the last time, when that was, and those that are the same on both sides.
  there: null,
  looked: 0,
  pairs: [],
  // The last letter from there that was worked out: its number and its seal.
  heard: { number: 0, seal: '' },
  // The last one from here that was carried out there, and the one after that, as long as nobody has done what stands in it, with how those
  // looked here then.
  done: { number: 0, seal: '' },
  letter: null,
  sent: {},
  // Whether somebody has agreed that both are put together, and how much that would be.
  isJoined: false,
  first: null,
  // What waits for an answer: so many are gone on each side, somebody else is there now, or an answer that waits for the other browser.
  held: { here: 0, there: 0 },
  other: null,
  answers: {},
  // What was refused, and the question that somebody has heard of already.
  tries: {},
  told: '',
})
let state = FRESH()
const file = () => PathUtils.join(PathUtils.profileDir, 'bridge.json')
const save = () => write(file(), state)

/** A mark of ours in the file in which the engine keeps the favourites. When that file is spoiled or gone, the engine fills a new one from its
 * last copy, which can be days old, and nobody hears of it. Then the mark is gone too. */
const MARK = 'custom/bridge'
const putMark = () => lazy.PlacesUtils.metadata.set(MARK, state.start)
const hasMark = async () => (await lazy.PlacesUtils.metadata.get(MARK, '')) === state.start

let turn = Promise.resolve()
/** One piece of work after the other. Whoever closes the browser meanwhile waits a moment for it. */
function work(what) {
  const mine = turn.then(what)
  turn = mine.catch(console.error)
  try {
    lazy.PlacesUtils.history.shutdownClient.jsclient.addBlocker('Bridge: the favourites of another browser', turn)
  } catch {
    // It is closing already.
  }
  return mine
}

/* ---- The favourites here */

const ROOTS = { bar: 'toolbarGuid', other: 'unfiledGuid', phone: 'mobileGuid' }
const guidOf = parent => (Object.hasOwn(ROOTS, parent) ? lazy.PlacesUtils.bookmarks[ROOTS[parent]] : parent)

async function listHere() {
  const { bookmarks } = lazy.PlacesUtils
  const all = await lazy.everythingKept()
  const list = []
  const walk = (guid, parent) => {
    for (const { children, isFolder, address, ...one } of all.get(guid)?.children ?? []) {
      list.push({ guid: one.guid, parent, title: one.title, address: isFolder ? undefined : address, added: one.added, isFolder })
      if (children.length) walk(one.guid, one.guid)
    }
  }
  for (const name of PLACES) walk(bookmarks[ROOTS[name]], name)
  // What came with a whole Firefox can lie in the folder of its menu, which others do not have.
  walk(bookmarks.menuGuid, 'other')
  return list
}

/** Does these steps here. Gives back those that did not work. */
async function doHere(steps) {
  const { bookmarks } = lazy.PlacesUtils
  const how = { source: bookmarks.SOURCES.IMPORT }
  const failed = new Set()

  // Those that are new come as whole trees. One by one a few thousand of them would take minutes.
  const made = new Map()
  const trees = new Map()
  for (const { what, guid, parent, title, address, added, isFolder } of steps) {
    if (what !== 'make') continue
    const one = { guid, title, dateAdded: new Date(Math.min(added || Date.now(), Date.now())), ...(isFolder ? { type: bookmarks.TYPE_FOLDER, children: [] } : { url: address }) }
    if (!made.has(parent) && !trees.has(parent)) trees.set(parent, [])
    ;(made.get(parent)?.children ?? trees.get(parent)).push(one)
    made.set(guid, one)
  }
  for (const [parent, children] of trees) await bookmarks.insertTree({ guid: guidOf(parent), children, ...how }, { fixupOrSkipInvalidEntries: true }).catch(console.error)

  for (const step of steps) {
    const { what, guid, title, address, parent } = step
    if (!['change', 'move'].includes(what)) continue
    const looks = what === 'move' ? { parentGuid: guidOf(parent), index: bookmarks.DEFAULT_INDEX } : { ...(title === undefined ? {} : { title }), ...(address === undefined ? {} : { url: address }) }
    await bookmarks.update({ guid, ...looks, ...how }).catch(error => {
      console.error(error)
      failed.add(step)
    })
  }

  const [folders, pages] = [true, false].map(isFolder => steps.filter(step => step.what === 'remove' && step.isFolder === isFolder))
  if (pages.length) {
    const here = await lazy.everythingKept()
    await bookmarks.remove(pages.filter(({ guid }) => here.has(guid)).map(({ guid }) => ({ guid })), how).catch(console.error)
  }
  for (const { guid } of folders) {
    // Something can lie in it that the other browser knows nothing of.
    const one = (await lazy.everythingKept()).get(guid)
    if (one && !one.children.length) await bookmarks.remove(guid, how).catch(console.error)
  }
  return failed
}

/* ---- The letters */

const VERSION = 1
/** The other browser takes no larger ones. The rest goes with the next. */
const LARGEST = 900_000
const MOST = 200_000
/** What was refused so often is not asked for again, as long as it stays the same here. */
const TRIES = 3

const isWords = (...all) => all.every(one => typeof one === 'string')

/** Everything in a letter from there, or an error when anything is wrong with it. To leave a single one out would look as if somebody had
 * deleted it. */
function listFrom({ all, places }) {
  if (!Array.isArray(all) || all.length > MOST || !Array.isArray(places) || !places.every(name => PLACES.includes(name))) throw new Error('This is no letter')
  const folders = new Set(places)
  const known = new Set(PLACES)
  return all.map(({ id, parent, title, address, added }) => {
    const isFolder = address === undefined
    if (!isWords(id, parent, title, address ?? '') || known.has(id) || !folders.has(parent) || !Number.isFinite(added)) throw new Error('Something in this letter is wrong')
    known.add(id)
    if (isFolder) folders.add(id)
    return { id, parent, title, address, added, isFolder }
  })
}

const bytesOf = words => new TextEncoder().encode(words).length

/** Says for whom a letter is: the moments in which some of the favourites were added that are known there. Somebody else can be signed in by
 * the time it is read, and has other ones. */
const ENOUGH = 20
function signsIn(there) {
  const moments = new Set(there.map(({ added }) => added))
  const known = state.pairs.map(({ added }) => added).filter(added => moments.has(added))
  const step = Math.max(1, known.length / ENOUGH)
  return Array.from({ length: Math.min(ENOUGH, known.length) }, (_, at) => known[Math.floor(at * step)])
}

/** Puts these steps into the box, as many as fit. */
async function send(steps, sent) {
  const some = []
  let size = 0
  for (const step of steps) {
    size += bytesOf(JSON.stringify(step)) + 1
    if (size > LARGEST) break
    some.push(step)
  }
  const keys = new Set(some.map(({ key }) => key))
  const { start, set, roots, done } = state
  state.letter = { version: VERSION, start, set, roots, signs: signsIn(state.there), number: done.number + 1, seal: Services.uuid.generateUUID().toString(), steps: some }
  state.sent = Object.fromEntries(Object.entries(sent).filter(([key]) => keys.has(key)))
  await save()
  await write(inBox('out.json'), state.letter)
}

/** A step without how things looked there before. */
const askedFor = ({ was, like, ...step }) => JSON.stringify(step)

/** Takes the last letter back, as long as nobody there has done it. */
async function takeBackLetter() {
  Object.assign(state, { letter: null, sent: {} })
  await remove(inBox('out.json'))
}

/** What has changed on both sides since they were the same. */
async function difference() {
  const [here, named] = await Promise.all([listHere(), lazy.whatIsNamed()])
  return {
    here,
    ...compare(here, state.there, state.pairs, {
      places: state.places,
      before: state.held,
      answers: state.answers,
      candidatesOf: one => [0, 1, 2, 3].map(count => lazy.nameFrom(one, count)).map(name => named.came.get(name) ?? name),
      newNameFor(one, isTaken) {
        for (let count = 0; ; count++) {
          const name = lazy.nameFrom(one, count)
          if (!isTaken(name)) return name
        }
      },
      isUntouched: ({ guid, ...mine }, trait) => named.isAsItCame(guid, trait, trait === 'parent' ? guidOf(mine.parent) : mine[trait]),
    }),
  }
}

/** Does what has to be done here, and writes down the rest. */
async function bringSame() {
  const { here, steps, sent, pairs, held } = await difference()
  const before = state.pairs
  const failed = await doHere(steps.here)
  const now = steps.here.length ? await listHere() : here
  state.pairs = settle(pairs, { steps: steps.here, failed, now, before })
  Object.assign(state, { held, answers: {} })
  if (!held.here && !held.there && state.told === 'held') state.told = ''
  // The other parts of this browser that bring something from there have to know all of these too.
  const [isMade, isTouched, isKnown] = [steps.here.filter(({ what }) => what === 'make'), steps.here, before].map(list => new Set(list.map(({ guid }) => guid)))
  const theirs = new Map(state.there.map(one => [one.id, one]))
  const asHere = one => ({ ...one, parent: guidOf(one.parent) })
  const [then, touched] = [here, now].map(list => list.filter(({ guid }) => isTouched.has(guid)).map(asHere))
  const looksThen = new Map(then.map(one => [one.guid, one]))
  // One that was here before has its old name again.
  const [came, same] = [true, false].map(isNew => touched.filter(({ guid }) => (isMade.has(guid) && !isKnown.has(guid)) === isNew))
  await lazy.noteBridge({
    came,
    same: same.map(one => ({ ...one, then: looksThen.get(one.guid) })),
    known: state.pairs.filter(({ guid }) => !isMade.has(guid) && !isKnown.has(guid)).map(({ guid, id }) => ({ ...theirs.get(id), ours: guid })),
  })
  const wanted = steps.there.filter(step => !(state.tries[step.key]?.count >= TRIES && state.tries[step.key].what === askedFor(step)))
  if (wanted.length) await send(wanted, sent)
  else await save()
}

/** How much would come and go if both were put together now, how many stand on both sides, and how many would get another name or place
 * (`changesHere`, `changesThere`). */
async function countFirst() {
  const { steps } = await difference()
  const comes = steps.here.filter(({ what, isFolder }) => what === 'make' && !isFolder).length
  const goes = steps.there.filter(({ what, address }) => what === 'make' && address).length
  const there = thoseThatCount(state.there, 'id').all.values().filter(({ isFolder }) => !isFolder)
  const changes = list => new Set(list.filter(({ what }) => what === 'change' || what === 'move').map(({ guid, key }) => guid ?? key)).size
  return { comes, goes, same: there.toArray().length - comes, changesHere: changes(steps.here), changesThere: changes(steps.there) }
}

/** Of those that were known those that are still on both sides. At a beginning nothing counts as deleted. */
async function onlyBoth(pairs, there) {
  const [mine, theirs] = [new Set((await listHere()).map(({ guid }) => guid)), new Map(there.map(one => [one.id, one]))]
  return pairs.filter(({ guid, id, added }) => mine.has(guid) && theirs.get(id)?.added === added)
}

/** One of the two has come back from an older copy of itself. So nothing that is missing now was deleted, and what looks different becomes as
 * the `newer` side has it: `here` or `there`. */
async function afterACopy(there, newer) {
  const pairs = await onlyBoth(state.pairs, there)
  Object.assign(state, { pairs: pairs.map(pair => ({ ...pair, [newer]: {} })), held: FRESH().held, answers: {} })
}

/** Whoever signs in there gets new numbers for the places, also when it is the same account. */
const isNewSignIn = ({ roots }) => PLACES.some(name => state.roots[name] && roots[name] && state.roots[name] !== roots[name])

/** Whether these belong to somebody else than those before. The numbers alone do not say that: the other browser begins to count anew each time
 * when it is opened, and can give the same ones again. After a new sign-in, or when nobody was signed in, at least half of what was known has
 * to be among it. Otherwise it is somebody else when nothing of that is left, and there are others that are not new. */
function isSomebodyElse(letter, there) {
  // As long as nobody has agreed to anything, whoever is there now is the one whom the question is about.
  if (!state.isJoined) return false
  if (letter.set !== state.set) return true
  const moments = new Set(there.map(({ added }) => added))
  const known = state.pairs.filter(({ added }) => moments.has(added)).length
  if (state.other || isNewSignIn(letter)) return known * 2 < Math.max(state.pairs.length, 1)
  return state.pairs.length > 2 && !known && thoseThatCount(there, 'id').all.values().some(({ isFolder, added }) => !isFolder && added < state.looked)
}

const isSame = (one, other) => one.number === other.number && one.seal === other.seal

/** Whether a letter comes from an older copy of that browser: it has not told as much as we have heard, or it does not know that letter. After
 * very many others nobody can say that any more. */
function isFromOlder({ told, seals }) {
  const { number, seal } = state.heard
  return Boolean(seal) && (told < number || (told - number < seals.length && !seals.includes(seal)))
}

/** Reads a letter from there. */
async function take(letter) {
  const { version, start, set, from, places, roots, alone = 0, told, seals, done, made = {}, left = [] } = letter ?? {}
  if (version !== VERSION || !Array.isArray(seals) || !isWords(start, set, from, done?.seal, ...seals) || !roots || !isWords(...Object.values(roots)) || ![alone, told, done.number].every(Number.isInteger)) throw new Error('This letter cannot be read')
  const there = listFrom(letter)
  if (start !== state.start) {
    // The extension is new there, or belongs to another account. So it is a beginning.
    state = { ...FRESH(), start, set, roots, done, pairs: await onlyBoth(state.pairs, there) }
    await remove(inBox('out.json'))
    await putMark()
  }
  state.from = from.slice(0, 40)
  if (isSomebodyElse(letter, there)) {
    // Whoever has signed out there has other favourites, or none. That says nothing about those of the account. And two people never get
    // mixed up without a question.
    state.other = { set, there, places, roots, alone, done }
    await remove(inBox('out.json'))
    return
  }
  state.other = null
  const isDone = Boolean(state.letter) && isSame(done, state.letter)
  const isOlder = isFromOlder(letter)
  if (isOlder || (!isDone && !isSame(done, state.done))) {
    // One of the two is an older copy, and the one that has counted further is the newer one.
    const newer = !isOlder && done.number > state.done.number ? 'there' : 'here'
    await takeBackLetter()
    await afterACopy(there, newer)
  } else if (isNewSignIn(letter)) {
    // The numbers in our letter mean nothing there any more, and what it has made has another one too. Whatever is still to be done is
    // noticed again.
    await takeBackLetter()
  } else if (isDone) await hearBack(made, left, there)
  else if (state.letter) {
    // It was written before ours was read.
    state.letter.signs = signsIn(there)
    await write(inBox('out.json'), state.letter)
    return
  }
  Object.assign(state, { set, there, places, roots, alone, done, heard: { number: told, seal: seals[0] ?? '' }, looked: Date.now() })
  if (state.isJoined) return bringSame()
  // The question can stand there for days. What is deleted meanwhile on one side comes back from the other one.
  state.pairs = await onlyBoth(state.pairs, there)
  state.first = await countFirst()
}

/** The other browser has done what stood in our last letter. */
async function hearBack(made, left, there) {
  const { steps } = state.letter
  state.pairs = agree(state.pairs, { steps, sent: state.sent }, { made, left }, there)
  const isLeft = new Set(left)
  for (const step of steps) {
    const { key } = step
    const what = askedFor(step)
    if (isLeft.has(key)) state.tries[key] = { what, count: state.tries[key]?.what === what ? state.tries[key].count + 1 : 1 }
    else delete state.tries[key]
  }
  const theirs = new Map(there.map(one => [one.id, one]))
  const nowThere = key => (theirs.get(made[key]?.id)?.added === made[key]?.added ? theirs.get(made[key]?.id) : null)
  await lazy.noteBridge({ went: steps.flatMap(({ what, key }) => (what === 'make' && nowThere(key) ? [{ ...nowThere(key), ours: key }] : [])) })
  Object.assign(state, { letter: null, sent: {} })
  await remove(inBox('out.json'))
}

/* ---- Looking */

const EVERY = 5000
/** Somebody who tidies up changes many things one after the other. */
const SOON = 2000

let watching = null

/** When the extension was there last. */
const lastSeen = async () => (await IOUtils.stat(inBox('seen')).catch(() => null))?.lastModified ?? 0

/** What somebody has to hear, once each time. */
function news() {
  const what = state.other ? 'other' : state.start && !state.isJoined ? 'first' : state.held.here || state.held.there ? 'held' : ''
  if (what === state.told) return
  state.told = what
  if (what) obs.notifyObservers({ wrappedJSObject: { what } }, NEWS)
}

/** Looks whether a letter has come. */
export async function look() {
  if (!(await IOUtils.exists(inBox('in.json')))) return
  await work(async () => {
    if (!watching) return
    // The next one can come at any time. So this one goes out of its way first.
    const letter = inBox('reading.json')
    if (!(await IOUtils.move(inBox('in.json'), letter).then(() => true, () => false))) return
    try {
      await take(await IOUtils.readJSON(letter))
      news()
      await save()
      wish = 0
    } catch (error) {
      // Each of them holds everything, so another one makes up for it.
      wish = Date.now()
      throw error
    } finally {
      await remove(letter)
      await nameBox()
      tell()
    }
  })
}

/** Whether the last piece of work broke off. Then it is tried again with the next look. */
let isUnfinished = false

/** Something has changed here. */
const changed = () =>
  work(async () => {
    if (!watching || !state.isJoined || state.other || !state.there) return
    isUnfinished = true
    if (!state.letter) await bringSame()
    // The other browser has to do first what stands in the last letter. So that has to lie there.
    else if (!(await IOUtils.exists(inBox('out.json')))) await write(inBox('out.json'), state.letter)
    isUnfinished = false
    news()
    tell()
  })

/** Whatever the other browser has written comes first. The same can have come here by another way a moment before. */
const notice = () => look().catch(console.error).then(changed).catch(console.error)

function watch() {
  if (watching) return
  const { signal } = (watching = new AbortController())
  let timer
  const hear = () => {
    lazy.clearTimeout(timer)
    timer = lazy.setTimeout(notice, SOON)
  }
  lazy.followKept(hear, signal, { setTimeout: lazy.setTimeout })
  const every = lazy.setInterval(() => (isUnfinished ? notice() : look().catch(console.error)), EVERY)
  signal.addEventListener('abort', () => {
    lazy.clearTimeout(timer)
    lazy.clearInterval(every)
  })
}

/** Waits until the engine has put back what was in its last copy. It says so only once, but it can be asked. */
function favouritesReady() {
  const topic = 'places-browser-init-complete'
  const { promise, resolve } = Promise.withResolvers()
  obs.addObserver(function hear() {
    obs.removeObserver(hear, topic)
    resolve()
  }, topic)
  lazy.PlacesBrowserStartup.notifyIfInitializationComplete()
  return promise
}

/** Goes on with it, for whoever has turned it on. */
export async function startBridge() {
  if (!isOn() || !canBridge()) return
  await work(async () => {
    state = { ...FRESH(), ...(await IOUtils.readJSON(file()).catch(() => ({}))) }
    // One of the two can have come back from an older copy meanwhile. The next letter shows that.
    wish = Date.now()
    // This program can lie somewhere else by now.
    await register().catch(console.error)
    await nameBox().catch(console.error)
    // This browser can have ended in the middle of a letter.
    await IOUtils.move(inBox('reading.json'), inBox('in.json'), { noOverwrite: true }).catch(() => {})
    // Whoever has added the extension by hand gets the new one with a new version of this browser.
    if (await IOUtils.exists(extension())) await putExtension().catch(console.error)
  })
  const isLost = Boolean(state.start) && !(await hasMark())
  // Whoever closes the browser meanwhile does not have to wait for this.
  if (isLost) await favouritesReady()
  await work(async () => {
    if (!isOn()) return
    if (isLost) {
      await takeBackLetter()
      if (state.there) await afterACopy(state.there, 'there')
      // What stands here now is older than what is remembered of it.
      const mine = new Map((await listHere()).map(one => [one.guid, one]))
      for (const pair of state.pairs) pair.here = looksOf(mine.get(pair.guid))
      await save()
      await putMark()
    }
    watch()
  })
  // Whatever has changed while this browser was closed.
  await notice()
}

/* ---- What somebody can do */

export const turnOn = () =>
  work(async () => {
    state = FRESH()
    await IOUtils.makeDirectory(boxOf(PathUtils.profileDir), { createAncestors: true, ignoreExisting: true })
    await register()
    await save()
    await nameBox()
    prefs.setBoolPref(ON, true)
    watch()
    tell()
  })

/** Ends it. Both sides keep what they have, and the extension hears of it when it asks the next time. */
export const turnOff = () =>
  work(async () => {
    watching?.abort()
    watching = null
    prefs.clearUserPref(ON)
    await removeBox(boxOf(PathUtils.profileDir))
    await remove(file())
    state = FRESH()
    await unregister()
    tell()
  })

/** For whoever takes out of the favourites here what came from another browser. All of that would go there too. */
export const endBridge = () => (isOn() ? turnOff() : null)

/** Somebody else's browser here was deleted, and their box with it (people.sys.mjs). */
export async function forgetBox(folder) {
  await removeBox(boxOf(folder))
  await unregister()
}

/** Somebody has agreed that both are put together. */
export const join = () =>
  work(async () => {
    if (state.other) {
      Object.assign(state, state.other, { other: null, letter: null, sent: {}, held: FRESH().held, answers: {} })
      await remove(inBox('out.json'))
    }
    if (!state.there) return
    // It can have waited for this yes for days. Nothing that was deleted meanwhile goes on the other side too.
    state.pairs = await onlyBoth(state.pairs, state.there)
    await keepCopies()
    state.isJoined = true
    await bringSame()
    await nameBox()
    news()
    tell()
  })

/** Very many are gone on one side: `here` or `there`. They go on the other one too (`remove`), or come back (`bring`). Only as many as
 * somebody was told of (`count`). When the other browser has yet to do something, the answer waits for that. */
export const answer = (side, what, count) =>
  work(async () => {
    state.answers = { ...state.answers, [side]: { what, count } }
    if (state.letter || state.other) await save()
    else await bringSame()
    news()
    tell()
  })

/** How things stand: { kind, from, isSignedIn, alone, first, other, held, answers, waits, refused, seen }. `other` is { isNobody, count, alone }:
 * nobody is signed in there any more, or so many favourites of somebody else are there. `kind` is `off`, `waiting` for the
 * extension, `ended` when somebody has stopped it there, `first` or `other` when it waits for a yes, or `on`. `isSignedIn` says whether the
 * favourites there belong to an account, `alone` how many stand there beside it, only on this computer, `waits` how many changes have yet
 * to reach the other browser, and `refused` how many it does not take. */
export async function bridgeState() {
  if (!isOn()) return { kind: 'off' }
  const { start, from, set, alone, isJoined, first, other, held, answers, letter, tries } = state
  const isOwned = await IOUtils.exists(inBox('owner.json'))
  const kind = !start ? 'waiting' : !isOwned ? 'ended' : other ? 'other' : isJoined ? 'on' : 'first'
  const refused = Object.values(tries).filter(({ count }) => count >= TRIES).length
  const counted = other && { isNobody: set === 'account' && other.set !== set, count: other.there.filter(({ isFolder }) => !isFolder).length, alone: other.alone }
  return { kind, from, isSignedIn: set === 'account', first, other: counted, alone, held, answers, waits: letter?.steps.length ?? 0, refused, seen: await lastSeen() }
}

/* ---- A copy of both, from before they were put together. Every browser can read such a file. */

const SIGNS = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }
const plain = words => words.replace(/[&<>"]/g, sign => SIGNS[sign])

/** The favourites of the other browser as a file of the kind that all of them write and read. */
export function fileFrom(list) {
  const inside = Map.groupBy(list, ({ parent }) => parent)
  const lines = (parent, space) =>
    (inside.get(parent) ?? []).flatMap(({ id, title, address, added, isFolder }) => {
      const when = `ADD_DATE="${Math.floor(added / 1000)}"`
      return isFolder ? [`${space}<DT><H3 ${when}>${plain(title)}</H3>`, `${space}<DL><p>`, ...lines(id, `${space}  `), `${space}</DL><p>`] : [`${space}<DT><A HREF="${plain(address)}" ${when}>${plain(title)}</A>`]
    })
  const bar = lines('bar', '    ')
  return [
    '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    '<TITLE>Bookmarks</TITLE>',
    '<H1>Bookmarks</H1>',
    '<DL><p>',
    ...(bar.length ? ['  <DT><H3 PERSONAL_TOOLBAR_FOLDER="true">Bookmarks bar</H3>', '  <DL><p>', ...bar, '  </DL><p>'] : []),
    ...lines('other', '  '),
    ...lines('phone', '  '),
    '</DL><p>',
    '',
  ].join('\n')
}

const copies = () => PathUtils.join(PathUtils.profileDir, 'favourites-before')

async function keepCopies() {
  // An older copy can be the better one, so none takes the place of another.
  const folder = PathUtils.join(copies(), new Date().toISOString().slice(0, 19).replaceAll(':', '-'))
  await IOUtils.makeDirectory(folder, { createAncestors: true, ignoreExisting: true })
  await lazy.BookmarkHTMLUtils.exportToFile(PathUtils.join(folder, `${appinfo.name}.html`))
  await IOUtils.writeUTF8(PathUtils.join(folder, `${state.from.replace(/[^\w -]/g, '') || 'Chrome'}.html`), fileFrom(state.there))
}

export const hasCopies = () => IOUtils.exists(copies())
export const showCopies = async () => (await IOUtils.getDirectory(copies())).launch()

/* ---- The extension as a folder, for whoever puts it into the other browser by hand */

const PARTS = ['manifest.json', 'worker.js', 'favourites.js', 'page.html', 'page.css', 'page.js', 'icon16.png', 'icon48.png', 'icon128.png', '_locales/el/messages.json', '_locales/en/messages.json']

const extension = () => PathUtils.join(place(), 'Extension')

/** Writes it down, and gives back the folder. */
export async function putExtension() {
  const folder = extension()
  for (const part of PARTS) {
    const target = PathUtils.join(folder, ...part.split('/'))
    await IOUtils.makeDirectory(PathUtils.parent(target), { createAncestors: true, ignoreExisting: true })
    const data = await (await fetch(`resource://custom/bridge/${part}`)).arrayBuffer()
    await IOUtils.write(target, new Uint8Array(data))
  }
  return folder
}
