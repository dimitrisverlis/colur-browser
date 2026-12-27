/* The locked file at Google, Microsoft or Dropbox, too (cloud.sys.mjs), from where a phone and other computers have it. It lies there as locked as
 * here. What somebody else has written there comes in, and what is new here goes there. The program makes one of both and loses nothing
 * (keys/src/merge.rs). In which order that has to happen is told there in thousands of stories (keys/tests/cloud.rs): whoever changes `turn`
 * changes it there first. */

import { cloudState, fetchState, look, signIn as signInThere, signOut as signOutThere, Trouble, write } from './cloud.sys.mjs'
import { ask, CHANGED, isOn, isOpen, state } from './vault.sys.mjs'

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

/** Everything up to the state `seen` of the file there is here. `same` is the sum of ours at a time when that one lacked nothing of it. `when` both
 * were last alike, and `wrong` is what is in the way: a word of a Trouble, or «password» as long as the state `odd` there has another main password. */
const none = () => ({ seen: null, same: '', when: null, wrong: '', odd: null })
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

/** Lets the program take in what lay there. It is locked, so it may lie here for a moment. */
async function meet(bytes, password) {
  const path = await IOUtils.createUniqueFile(PathUtils.profileDir, 'vault-cloud.tmp')
  try {
    await IOUtils.write(path, bytes)
    return await ask('meet', { file: path, password })
  } finally {
    await IOUtils.remove(path, { ignoreAbsent: true })
  }
}

class OtherPassword extends Error {
  wrong = 'otherPassword'
}

async function putAside(error, mark) {
  if (error.wrong === 'otherPassword') await save({ odd: mark })
  throw error
}

/** So often somebody else may come in between. */
const TRIES = 6

/** `password` is that of the file there, when it has another one than ours. */
async function turn(password) {
  await read()
  for (let left = TRIES; left; left--) {
    const there = await look(NAME, kept.seen)
    // Somebody has to say its password first. Until then it does not have to be fetched again and again.
    if (there && there.mark === kept.odd && !password) throw new OtherPassword()
    if (there?.marks.length) {
      let isMore = false
      for (const mark of there.marks) ({ isMore } = await meet(await fetchState(NAME, mark), password).catch(error => putAside(error, mark)))
      // Only the last state counts here: what lies under it nobody sees any more.
      await save({ seen: there.mark, same: isMore ? '' : await sumOf(await IOUtils.read(state().file)), odd: null })
    }
    const bytes = await IOUtils.read(state().file)
    const sum = await sumOf(bytes)
    if (there && sum === kept.same) return
    const since = there?.mark ?? null
    try {
      const mark = await write(NAME, bytes, since)
      // At the same moment somebody else can have written, and that lies under ours now. It comes in, and then ours is another one than that which
      // was sent. If all of this ends here, the next look finds both.
      const after = await look(NAME, since)
      for (const one of after.marks.filter(one => one !== mark)) await meet(await fetchState(NAME, one), password).catch(error => putAside(error, one))
      await save({ seen: mark, same: sum })
    } catch (error) {
      if (error.wrong !== 'other') throw error
    }
  }
}

let working = null
/** How often in a row nobody has answered. */
let misses = 0
let timer = null
let isOver = false

/** Makes both alike, if that is possible now. Resolves with what is in the way, or with nothing. */
export async function syncNow(password) {
  // One that has begun already does not know it.
  if (password) await working
  if (isOver) return ''
  working ??= work(password).finally(() => {
    working = null
    obs.notifyObservers(null, SYNCED)
    rest()
  })
  return working
}

async function work(password) {
  if (!isOn() || !isOpen() || !(await cloudState()).place || (await cloudState()).ended) return ''
  obs.notifyObservers(null, SYNCED)
  try {
    await turn(password)
    misses = 0
    await save({ when: Date.now(), wrong: '' })
    return ''
  } catch (error) {
    // It was locked meanwhile, and goes on when it is open again.
    if (error.wrong === 'locked') return ''
    console.error(error)
    misses++
    const wrong = { otherPassword: 'password', password: 'password' }[error.wrong] ?? (error instanceof Trouble ? error.wrong : 'odd')
    await save({ wrong })
    return error.wrong === 'password' ? 'wrongPassword' : wrong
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
  await working
  await signOutThere()
  await save(none())
}

/** For a computer that has no such file yet: fetches the one that lies there to `path`. Gives back whether there is one. */
export async function fetchTo(path) {
  await read()
  const there = await look(NAME, null)
  if (!there) return false
  const bytes = await fetchState(NAME, there.mark)
  await IOUtils.write(path, bytes, { mode: 'create' })
  await save({ seen: there.mark, same: await sumOf(bytes) })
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
  if (isOn() && (await cloudState()).place) follow()
}
