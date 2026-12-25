/* Keeps bringing what is new from another browser on this computer, for whoever wants that: every few minutes, and when they come
 * back to our window. Mostly nothing has changed there, and to see that costs next to nothing. The work itself is done in
 * moving-in.sys.mjs. What is open on somebody's other devices is only known here, and written down nowhere. */

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  bringNew: 'resource://custom/moving-in.sys.mjs',
  clearTimeout: 'resource://gre/modules/Timer.sys.mjs',
  FOLLOWS: 'resource://custom/moving-in.sys.mjs',
  isOpen: 'resource://custom/old-browser.sys.mjs',
  MOVED: 'resource://custom/moving-in.sys.mjs',
  now: 'resource://custom/moving-in.sys.mjs',
  peopleElsewhere: 'resource://custom/old-browser.sys.mjs',
  readerFor: 'resource://custom/old-browser.sys.mjs',
  setTimeout: 'resource://gre/modules/Timer.sys.mjs',
  whatIsFollowed: 'resource://custom/moving-in.sys.mjs',
})

const { obs, prefs } = Services

const EVERY = 3 * 60 * 1000
/** After so long without a key or the mouse nobody is there who would want to see something new. */
const AWAY = 20 * 60 * 1000
const rest = Cc['@mozilla.org/widget/useridleservice;1'].getService(Ci.nsIUserIdleService)
/** Whoever comes back to our window wants to see now what is new, but people also go back and forth. */
const NOT_AGAIN = 15 * 1000

/** Everybody whom we follow: where they are in the other browser → { person, phone, follow, words, devices, own, hears, isUnread,
 * isClosed, lacks, obstacles, looked, isGone, isOther, why }. `phone` is whether they want the pages of their other devices too, and
 * `follow` how much of the rest (moving-in.sys.mjs). The `words` say how their files were at the last look, `isUnread` that those pages could
 * not be read, `isClosed` that their browser does not run, and `lacks` what else could not be read. `isGone` is that nobody is there any
 * more, and `isOther` that it is somebody else, or nobody who is signed in (`why`, see look). For the others see devicesIn and obstaclesIn in
 * chrome-files.sys.mjs. */
const people = new Map()

/** The other devices of everybody whom we follow, with what is open on them (chrome-devices.sys.mjs), and the name of the browser
 * that knows of it. */
export const devicesNow = () => [...people.values()].flatMap(({ devices = [], person }) => devices.map(device => ({ ...device, browser: person.browser.name })))

/** What is known about this place, or nothing before the first look. */
export const stateOf = id => people.get(id)

/** Whether somebody wants the pages of their other devices, and we know how things stand with them. */
export const waitsForPhone = () => [...people.values()].some(({ phone, isGone, isOther }) => phone && !isGone && !isOther)

/** What has to be tried again although it has not changed there, in the words for what is missing (moving-in.sys.mjs). */
const AGAIN = { favourites: ['favourites'], history: ['history', 'rest', 'off'] }

/** One file there that cannot be read does not keep the others from coming. */
async function attempt(work, otherwise) {
  try {
    return await work()
  } catch (error) {
    console.error(error)
    return otherwise
  }
}

/** What a window can show of it (phone.mjs). */
const looksOf = ({ devices = [], hears, isUnread, isClosed, lacks = [], obstacles, isGone, why }) =>
  JSON.stringify([devices.map(({ seen, ...device }) => device), hears, isUnread, isClosed, lacks, obstacles, isGone, why])

/** Remembers how things stand with one of them, and tells the windows when they show it. */
function know(id, now) {
  const before = people.get(id) ?? {}
  people.set(id, now)
  if (looksOf(now) !== looksOf(before)) obs.notifyObservers(null, lazy.MOVED, 'devices')
}

async function lookAt(person, { phone, follow }, signal) {
  const { id, folder } = person
  const before = people.get(id) ?? {}
  const reader = lazy.readerFor(person)
  // Without a word for its state something is tried every time, and whoever reads it says what is wrong.
  const wordFor = (part, isWanted = true) => (isWanted ? attempt(() => reader[`wordFor${part}`](folder), null) : '')
  const words = {
    favourites: await wordFor('Favourites'),
    history: await wordFor('History'),
    devices: await wordFor('Devices', phone),
    settings: await wordFor('Settings', phone),
  }
  // Whoever wants more than before wants what is there already too.
  const isNew = part => words[part] === null || follow !== before.follow || words[part] !== before.words?.[part]

  let { devices = [], own = [], hears, isUnread = false, obstacles = {} } = before
  if (isNew('devices')) {
    const found = phone ? await attempt(() => reader.devicesIn(folder), null) : {}
    isUnread = !found
    if (found) ({ devices = [], own = [], hears } = found)
    else words.devices = null
  }
  if (isNew('settings')) obstacles = phone ? await attempt(() => reader.obstaclesIn(folder), {}) : {}

  const changed = Object.keys(AGAIN).filter(isNew)
  if (signal.aborted) return
  let { lacks = [] } = before
  if (changed.length) {
    const came = await lazy.bringNew(person, changed, { devices, own, signal })
    const isLacking = part => !came || came.missing.some(word => AGAIN[part].includes(word))
    lacks = Object.keys(AGAIN).filter(part => (changed.includes(part) ? isLacking(part) : lacks.includes(part)))
    for (const part of changed) if (isLacking(part)) words[part] = null
  }
  const isClosed = Boolean(phone) && !(await attempt(() => lazy.isOpen(person), true))
  know(id, { person, phone, follow, words, devices, own, hears, isUnread, isClosed, lacks, obstacles, looked: Date.now() })
}

/** What was told last about each place: who was signed in there then, or `nobody`. */
const TOLD = 'custom.follow.told.'

/** Says that nothing comes from there any more, and why. */
function tellOnce({ id, account, browser }, why) {
  const what = account || 'nobody'
  if (prefs.getStringPref(TOLD + id, '') === what) return
  prefs.setStringPref(TOLD + id, what)
  obs.notifyObservers({ wrappedJSObject: { browser: browser.name, why } }, 'custom-follow-stopped')
}

async function look(signal) {
  const wanted = await lazy.whatIsFollowed()
  if (!wanted.length) prefs.clearUserPref(lazy.FOLLOWS)
  const left = [...people.keys()].filter(id => !wanted.some(one => one.id === id))
  for (const id of left) people.delete(id)
  if (left.length) obs.notifyObservers(null, lazy.MOVED, 'devices')
  const everybody = wanted.length ? await lazy.peopleElsewhere() : []
  for (const one of wanted) {
    const person = everybody.find(({ id }) => id === one.id)
    if (signal.aborted) return
    // Its list of names cannot be read just now. That says nothing about who is signed in there.
    if (person && !person.isKnown && one.account) continue
    // Nothing of somebody else is even looked at.
    if (person?.account === one.account) {
      prefs.clearUserPref(TOLD + one.id)
      await lookAt(person, one, signal).catch(console.error)
    } else {
      const { looked } = people.get(one.id) ?? {}
      // Somebody `else` is there now, or `nobody`, or somebody for the `first` time.
      const why = person && (!person.account ? 'nobody' : one.account ? 'else' : 'first')
      know(one.id, { looked, isGone: !person, isOther: Boolean(person), why })
      if (person) tellOnce(person, why)
    }
  }
  if (wanted.length) obs.notifyObservers(null, lazy.MOVED, 'looked')
}

const ending = new AbortController()
let timer = null
let isLooking = null
let last = 0

/** Looks now, and then every few minutes. While something larger comes or goes it waits for the next time. */
export function lookNow() {
  if (ending.signal.aborted) return null
  isLooking ??= (lazy.now.work ? Promise.resolve() : look(ending.signal))
    .catch(console.error)
    .finally(() => {
      isLooking = null
      last = Date.now()
      lazy.clearTimeout(timer)
      if (prefs.getBoolPref(lazy.FOLLOWS, false)) waitAgain()
    })
  return isLooking
}

function waitAgain() {
  timer = lazy.setTimeout(() => (rest.idleTime < AWAY ? lookNow() : waitAgain()), EVERY)
}

/** Somebody has come back to our window. */
export const lookSoon = () => (prefs.getBoolPref(lazy.FOLLOWS, false) && Date.now() - last > NOT_AGAIN ? lookNow() : null)

/** Begins with it, and hears when somebody wants it or has had enough. */
export function startFollowing() {
  // A look that goes on already began before that.
  obs.addObserver((_subject, _topic, what) => what === 'follow' && (isLooking ? isLooking.then(lookNow) : lookNow()), 'custom-moved-in')
  obs.addObserver(() => ending.abort(), 'quit-application-granted')
  lookSoon()
}
