/* Looks for new versions of this browser for as long as it is open, and knows how far one has come. By itself the engine would look once a day, and a
 * browser that is open for somebody else would keep this one from looking at all. Here every browser looks, one after the other, and lets go as soon as
 * there is nothing to fetch. What one of them has fetched counts for all, because they are the same program. The windows draw it (updates.mjs). */

import { AppConstants } from 'resource://gre/modules/AppConstants.sys.mjs'
import { AppUpdater } from 'resource://gre/modules/AppUpdater.sys.mjs'
import { clearTimeout, setInterval, setTimeout } from 'resource://gre/modules/Timer.sys.mjs'

const { dirsvc, obs, prefs } = Services
const { STATUS } = AppUpdater

const lazy = {}
/** Without an updater in it the program has none of these. */
const services = { service: ['service', 'nsIApplicationUpdateService'], manager: ['manager', 'nsIUpdateManager'], lock: ['mutex', 'nsIUpdateMutex'] }
for (const [name, [contract, kind]] of Object.entries(services)) ChromeUtils.defineLazyGetter(lazy, name, () => Cc[`@mozilla.org/updates/update-${contract};1`].getService(Ci[kind]))

/** Whoever shows something of it hears here that it has changed. */
export const CHANGED = 'custom-update'

const MINUTE = 60_000
/** Whoever has just opened the browser has something else to wait for. */
const FIRST = 20_000
/** What has not moved for so long is only in the way. It goes on without being seen, and there is a question when it has arrived. */
const STUCK = 5 * MINUTE

const every = () => Math.max(1, prefs.getIntPref('custom.update.every', 900)) * 1000

/* ---- What there is to say */

/** The engine's word for what it is doing, and for what was known before it began to look once more. */
let status = STATUS.NEVER_CHECKED
let known = status
/** How much of it is here, in per cent. Nothing as long as nobody can say. */
let share = null
let isAside = false
let stuck = null
let quiet = { about: '', until: 0 }

/** While it looks, and when that does not work, everything is as it was. */
const LOOKING = [STATUS.CHECKING, STATUS.CHECKING_FAILED, STATUS.OTHER_INSTANCE_HANDLING_UPDATES]
const COMING = [STATUS.DOWNLOADING, STATUS.STAGING]

/** `isAside`: somebody does not want to see how it comes. `isQuiet`: they have said «later» to what goes by that name. */
export const now = () => ({ status, known, share, isAside, isQuiet: about => about === quiet.about && Date.now() < quiet.until })

export const tell = () => obs.notifyObservers(null, CHANGED)

/** The engine says so with every piece that arrives. */
export function hear(next, done = 0, all = 0) {
  const part = all > 0 ? Math.floor((100 * done) / all) : null
  if (next === status && part === share) return
  status = next
  share = part
  if (!LOOKING.includes(status)) known = status
  // What nobody wanted to see was only the way here. Once it has arrived there is a question.
  clearTimeout(stuck)
  if (COMING.includes(known)) stuck = setTimeout(putAside, STUCK)
  else isAside = false
  if (status === STATUS.DOWNLOAD_AND_INSTALL && isWanted) updater.allowUpdateDownload()
  if (status === STATUS.DOWNLOADING) isWanted = false
  tell()
}

export function putAside() {
  isAside = true
  tell()
}

/** Somebody has said «later», and is asked again after so many hours. */
export function later(about, hours) {
  quiet = { about, until: Date.now() + hours * 60 * MINUTE }
  tell()
}

/* ---- Looking */

const updater = new AppUpdater()
updater.addListener(hear)

const mayLook = () => AppConstants.MOZ_UPDATER && !lazy.service.disabled

/** One lies ready for the next start. Any browser of this program can have brought it, and then the engine of this one knows nothing of it. */
async function isReady() {
  const { path } = dirsvc.get('UpdRootD', Ci.nsIFile)
  return /^(applied|pending)/.test(await IOUtils.readUTF8(PathUtils.join(path, 'updates', '0', 'update.status')).catch(() => ''))
}

let isLooking = false
let hasBegun = false
let failures = 0
let next = 0

/** Only one browser of this program may handle new versions at a time. The engine would keep that right until the browser closes. */
async function lookOnce() {
  // Where new versions come in another way the engine says so right away.
  if (!mayLook()) return updater.check()
  if (await isReady()) return hear(STATUS.READY_FOR_RESTART)
  const { lock, manager, service } = lazy
  const wasOurs = lock.isLocked()
  if (!lock.tryLock()) return hear(STATUS.OTHER_INSTANCE_HANDLING_UPDATES)
  // The one that had it until now may have fetched half of something. The engine reads what is there only when it begins.
  if (hasBegun && !wasOurs) await manager.internal.reload(false)
  await service.init()
  hasBegun = true
  await updater.check()
  if (service.currentState === service.STATE_IDLE) lock.unlock()
}

/** Looks now, and fetches what there is. It ends when a new version is ready, or when there is none. */
export async function look() {
  if (isLooking) return
  isLooking = true
  try {
    await lookOnce()
  } finally {
    isLooking = false
    failures = [STATUS.CHECKING_FAILED, STATUS.INTERNAL_ERROR].includes(status) ? failures + 1 : 0
    const wait = status === STATUS.OTHER_INSTANCE_HANDLING_UPDATES ? MINUTE : failures * 2 * MINUTE || every()
    next = Date.now() + Math.min(wait, every())
  }
}

let isWanted = false

/** Somebody wants the one that is there, although new versions do not come by themselves here, or after it did not arrive. */
export async function take() {
  isWanted = true
  if (status === STATUS.DOWNLOAD_AND_INSTALL) updater.allowUpdateDownload()
  else await look()
}

/** Looks if it is time to, and otherwise only whether another browser has brought something. */
export async function lookAgain() {
  if (!timer) return
  if (quiet.until && Date.now() >= quiet.until) {
    quiet = { about: '', until: 0 }
    tell()
  }
  if (Date.now() >= next) await look()
  else if (!isLooking && status !== STATUS.READY_FOR_RESTART && (await isReady())) hear(STATUS.READY_FOR_RESTART)
}

let timer = null

/** Begins with it. A computer that has slept through several looks makes one right after it wakes up. */
export function watch() {
  if (timer || !mayLook() || lazy.service.manualUpdateOnly) return
  next = Date.now() + Math.min(FIRST, every())
  const again = () => lookAgain().catch(console.error)
  timer = setInterval(again, Math.min(MINUTE, every()))
  setTimeout(again, FIRST + 500)
}
