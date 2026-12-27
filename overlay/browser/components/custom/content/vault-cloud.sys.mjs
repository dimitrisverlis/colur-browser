/* The locked file at Google, Microsoft or Dropbox, too (cloud.sys.mjs), from where a phone and other computers have it. It lies there as locked as
 * here. What somebody else has written there comes in, and what is new here goes there. The program makes one of both and loses nothing
 * (keys/src/merge.rs). In which order that has to happen is told there in thousands of stories (keys/tests/cloud.rs): whoever changes `turn`
 * changes it there first. */

import { cloudState, fetchState, look, signIn as signInThere, signOut as signOutThere, stop, Trouble, write } from './cloud.sys.mjs'
import { ask, CHANGED, isOn, isOpen } from './vault.sys.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { clearTimeout: 'resource://gre/modules/Timer.sys.mjs', setTimeout: 'resource://gre/modules/Timer.sys.mjs' })

const { obs, prefs } = Services
const SECOND = 1000
const MINUTE = 60 * SECOND

/** The same name on every computer, whatever language it speaks. */
export const NAME = 'Passwords.kdbx'

/** Whoever shows something of it hears here that it is different now. */
export const SYNCED = 'custom-vault-cloud'

/* ---- What is remembered */

const file = () => PathUtils.join(PathUtils.profileDir, 'vault-cloud.json')

/** Everything up to the state `seen` of the file there is here, as long as ours is the one from the same `opening`: after another one it can be another
 * file, and then that state is looked at once more. `same` is the sum of ours at a time when that one lacked nothing of it. `when` both were last
 * alike, and `wrong` is what is in the way: a word of a Trouble, «password» when the file there has another main password, or «foreign» when nobody
 * can open it here at all. `odd` is such a state: { mark, wrong }. */
const none = () => ({ seen: null, opening: '', same: '', when: null, wrong: '', odd: null })
let kept = null
let reading = null
const read = () => (reading ??= IOUtils.readJSON(file()).catch(() => ({})).then(known => (kept = { ...none(), ...known })))

async function save(changes) {
  Object.assign(await read(), changes)
  await IOUtils.writeJSON(file(), kept, { tmpPath: `${file()}.tmp` })
  obs.notifyObservers(null, SYNCED)
}

/** { places, place, since, ended, when, wrong, isBusy }: the sign-in, and how far both are. */
export async function syncState() {
  const [there, { when, wrong }] = [await cloudState(), await read()]
  return { ...there, when, wrong, isBusy: Boolean(working) }
}

/* ---- One turn */

const sumOf = async bytes => new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)).toHex()

/** Lets the program take in what lay there. It is locked, so it may lie here for a moment. `how` has the password that somebody has typed for it. */
async function meet(bytes, how) {
  const path = await IOUtils.createUniqueFile(PathUtils.profileDir, 'vault-cloud.tmp')
  try {
    await IOUtils.write(path, bytes)
    return await ask('meet', { file: path, ...how })
  } finally {
    await IOUtils.remove(path, { ignoreAbsent: true })
  }
}

class Odd extends Error {
  constructor(wrong) {
    super(`Passwords there: ${wrong}`)
    this.wrong = wrong
  }
}

/** What only somebody who sits here can do something about. */
const ODD = ['otherPassword', 'stranger', 'tooLarge', 'newer']

/** Brings in one of the states there. Gives back whether that one lacks something of ours, and the sum of ours from then on. */
async function takeIn(mark, how) {
  const bytes = await fetchState(NAME, mark)
  return meet(bytes, how).catch(error => {
    // Somebody was cut off in the middle of writing it. All of it has come here, so nothing is lost when ours takes its place.
    if (error.wrong === 'damaged') return { isMore: true }
    throw error
  })
}
/** So often somebody else may come in between. */
const TRIES = 6

/** With `password` and `whose` somebody has said how the file there opens (`meet` in keeper.rs). With `isOurs` they have said that it is none of
 * theirs, and that ours shall take its place. */
async function turn({ isOurs = false, ...how } = {}) {
  await read()
  const { opening, file: path, trouble } = await ask('state')
  // Something else lies in the place of our own file, and that goes nowhere.
  if (trouble) throw new Odd('place')
  let isSure = kept.opening === opening
  for (let left = TRIES; left; left--) {
    const there = await look(NAME, kept.seen)
    // Somebody else can have written since, and that is another one than they have meant.
    if (isOurs && there && there.mark === kept.odd?.mark) {
      await save({ seen: there.mark, opening, same: '', odd: null })
      there.marks = []
    }
    // Until somebody has said something about it, it does not have to be fetched again and again.
    else if (there && there.mark === kept.odd?.mark && !how.password) throw new Odd(kept.odd.wrong)
    else {
      const marks = !there ? [] : isSure || !there.isKnown ? there.marks : [kept.seen, ...there.marks]
      let last = { isMore: true }
      for (const mark of marks) {
        last = await takeIn(mark, how).catch(async error => {
          if (!ODD.includes(error.wrong)) throw error
          // What lies under another one was written over by somebody who can still open the one above.
          if (mark !== marks.at(-1)) return console.error(error)
          await save({ odd: { mark, wrong: error.wrong } })
          throw error
        })
      }
      // Only the last state counts here: what lies under it nobody sees any more.
      if (marks.length || !isSure) await save({ seen: there?.mark ?? null, opening, same: last.isMore ? '' : last.sum, odd: null })
    }
    isSure = true
    isOurs = false
    // For a moment it can also be away: a program for a folder of a cloud puts another one there.
    const bytes = await IOUtils.read(path).catch(error => (error.name === 'NotFoundError' ? new Uint8Array() : Promise.reject(error)))
    const sum = await sumOf(bytes)
    if (there && sum === kept.same) return
    // Somebody has just written it, or it was damaged. Only what the program knows goes there, and it sees to that in a moment.
    if (sum !== (await ask('sum'))) throw new Odd('unsettled')
    const since = there?.mark ?? null
    try {
      const mark = await write(NAME, bytes, since)
      // At the same moment somebody else can have written, and that lies under ours now. It comes in, and then ours is another one than that which
      // was sent. If all of this ends here, the next look finds both.
      const after = await look(NAME, since)
      const between = after.marks.filter(one => one !== mark)
      for (const one of between) {
        await takeIn(one, how).catch(async error => {
          if (!ODD.includes(error.wrong)) throw error
          console.error(error)
          // Under ours nobody would ever see it again, and it can be from another computer where somebody has just chosen a new main password. So it
          // comes to the top again, and the next look asks about it.
          if (one === between.at(-1) && error.wrong !== 'tooLarge') await write(NAME, await fetchState(NAME, one), mark)
        })
      }
      await save({ seen: mark, same: sum })
    } catch (error) {
      if (error.wrong !== 'other') throw error
    }
  }
  throw new Trouble('odd', 'somebody else writes there again and again, or something else has this name')
}

let working = null
/** How often in a row nobody has answered. */
let misses = 0
let timer = null
let isOver = false

/** Makes both alike, if that is possible now. Resolves with what is in the way, or with nothing. `how` is for `turn`. */
export async function syncNow(how) {
  // One that has begun already does not know it.
  if (how) await working
  if (isOver) return ''
  working ??= work(how).finally(() => {
    working = null
    obs.notifyObservers(null, SYNCED)
    rest()
  })
  return working
}

async function work(how) {
  if (!isOn() || !isOpen() || !(await cloudState()).place || (await cloudState()).ended) return ''
  obs.notifyObservers(null, SYNCED)
  try {
    await turn(how)
    misses = 0
    await save({ when: Date.now(), wrong: '' })
    return ''
  } catch (error) {
    // It was locked meanwhile, and goes on when it is open again. Or it goes on when the program has looked at the file, or when somebody has seen to it.
    if (['locked', 'unsettled', 'place'].includes(error.wrong)) return ''
    console.error(error)
    misses++
    const wrong = { password: 'password', otherPassword: 'password', stranger: 'password', tooLarge: 'foreign', newer: 'foreign' }[error.wrong] ?? (error instanceof Trouble && error.wrong !== 'other' ? error.wrong : 'odd')
    await save({ wrong })
    // What somebody has typed does not open it, or it does and nobody can tell whose it is.
    return { password: 'wrongPassword', stranger: 'stranger' }[error.wrong] ?? wrong
  }
}

/** A phone can have written meanwhile. Whoever sees that it does not work now does not have to be asked every few minutes. */
const LONGEST = 30 * MINUTE
function rest() {
  lazy.clearTimeout(timer)
  if (isOver || !isOpen()) return
  timer = lazy.setTimeout(() => syncNow(), prefs.getIntPref('custom.cloud.rest', 0) || Math.min(5 * MINUTE * 2 ** Math.min(misses, 3), LONGEST))
}

/** Several changes come one after the other, and one way is enough for them. */
const SOON = 3 * SECOND
function syncSoon() {
  if (isOver || working || !isOpen()) return
  lazy.clearTimeout(timer)
  timer = lazy.setTimeout(() => syncNow(), SOON)
}

/* ---- Beginning and ending */

export async function signIn(place, how) {
  const isThere = await signInThere(place, how)
  if (isThere) {
    await save(none())
    follow()
  }
  return isThere
}

/** The file there and the one here stay as they are, and nobody carries anything any more. */
export async function signOut() {
  stop()
  await working
  await signOutThere()
  await save(none())
}

/** For a computer that has no such file yet: fetches the one that lies there to `path`. Gives back whether there is one. */
export async function fetchTo(path) {
  await read()
  const there = await look(NAME, null)
  if (!there) return false
  await IOUtils.write(path, await fetchState(NAME, there.mark), { mode: 'create' })
  return true
}

let isFollowing = false
/** Looks after both from now on. */
export function follow() {
  syncSoon()
  if (isFollowing) return
  isFollowing = true
  obs.addObserver(syncSoon, CHANGED)
  obs.addObserver(syncSoon, 'network:link-status-changed')
  obs.addObserver(syncSoon, 'wake_notification')
  obs.addObserver(() => {
    isOver = true
    lazy.clearTimeout(timer)
  }, 'quit-application-granted')
}

/** Goes on with it when the browser starts, for whoever has signed in. */
export async function startSync() {
  // The browser can have ended while one of these lay here (`meet`).
  for (const path of await IOUtils.getChildren(PathUtils.profileDir)) if (/^vault-cloud(-\d+)?\.tmp$/.test(PathUtils.filename(path))) await IOUtils.remove(path, { ignoreAbsent: true })
  if (isOn() && (await cloudState()).place) follow()
}
