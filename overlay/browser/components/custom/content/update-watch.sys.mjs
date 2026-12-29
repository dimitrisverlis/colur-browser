/* Looks for new versions of this browser for as long as it is open, and knows how far one has come. By itself the engine would look once a day, and a
 * browser that is open for somebody else would keep this one from looking at all. Here every browser looks, one after the other, and lets go as soon as
 * there is nothing to fetch. What one of them has fetched counts for all, because they are the same program. The windows draw it (updates.mjs).
 *
 * This is the only way by which people get what keeps them safe. So nothing that goes wrong once may keep the next version away for good. */

import { AppConstants } from 'resource://gre/modules/AppConstants.sys.mjs'
import { AppUpdater } from 'resource://gre/modules/AppUpdater.sys.mjs'
import { clearTimeout, setInterval, setTimeout } from 'resource://gre/modules/Timer.sys.mjs'

const { dirsvc, obs, prefs } = Services
const { STATUS } = AppUpdater

/** Parts of the engine. A program without an updater in it has none of them. */
const PARTS = {
  checker: ['checker', 'nsIUpdateChecker'],
  lock: ['mutex', 'nsIUpdateMutex'],
  manager: ['manager', 'nsIUpdateManager'],
  others: ['sync-manager', 'nsIUpdateSyncManager'],
  service: ['service', 'nsIApplicationUpdateService'],
}
const lazy = {}
for (const [name, [contract, kind]] of Object.entries(PARTS)) ChromeUtils.defineLazyGetter(lazy, name, () => Cc[`@mozilla.org/updates/update-${contract};1`].getService(Ci[kind]))

/** Whoever shows something of it hears here that it has changed. */
export const CHANGED = 'custom-update'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
/** Whoever has just opened the browser has something else to wait for. */
const FIRST = 20_000
/** What has not moved for so long is only in the way. It goes on without being seen, and there is a question when it has arrived. */
const STUCK = 5 * MINUTE
/** After so long without a word nothing will come any more. */
const LOST = 30 * MINUTE

const every = () => Math.max(1, prefs.getIntPref('custom.update.every', 900)) * 1000

/* ---- What there is to say */

/** The engine's word for what it is doing, and for what was known before it began to look once more. */
let status = STATUS.NEVER_CHECKED
let known = status
/** How much of it is here, in per cent. Nothing as long as nobody can say. */
let share = null
let isAside = false
let isWanted = false
let stuck = null
let lost = null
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
  // Nobody has to watch it coming once more after it did not come in, unless they have asked for that.
  if (next === STATUS.DOWNLOADING && known !== next && failed().count && !isWanted) isAside = true
  status = next
  share = part
  if (!LOOKING.includes(status)) known = status
  clearTimeout(stuck)
  clearTimeout(lost)
  if (COMING.includes(known)) {
    stuck = setTimeout(putAside, STUCK)
    waitForWord()
  } else isAside = false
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
  quiet = { about, until: Date.now() + hours * HOUR }
  tell()
}

/** The question is there again. */
export function askNow() {
  quiet = { about: '', until: 0 }
  tell()
}

/* ---- What does not come in */

/** How often in a row that was, and until when nobody fetches one by itself after it. It is as large as a film, and what is wrong is mostly wrong for long. */
const FAILED = 'custom.update.failed'
/** How many starts in a row have left something lying that they should have brought in. */
const MISSED = 'custom.update.missed'

function failed() {
  const [count = 0, until = 0] = prefs.getStringPref(FAILED, '').split(' ').map(Number)
  // The clock of this computer can have been wrong.
  return { count, until: until - Date.now() > DAY ? 0 : until }
}

/** An hour the first time, then two, four, and a day at most. */
function fail() {
  const count = failed().count + 1
  prefs.setStringPref(FAILED, `${count} ${Date.now() + Math.min(DAY, 2 ** (count - 1) * HOUR)}`)
}

/** Another version has come in, so all of that is over. */
export const cameIn = () => [FAILED, MISSED].forEach(name => prefs.clearUserPref(name))

const placeOf = (...parts) => PathUtils.join(dirsvc.get('UpdRootD', Ci.nsIFile).path, ...parts)
const readStatus = async () => IOUtils.readUTF8(placeOf('updates', '0', 'update.status')).catch(() => '')

/** One lies ready for the next start. Any browser of this program can have brought it, and then the engine of this one knows nothing of it. */
export const isReady = async () => /^(applied|pending)/.test(await readStatus())

/** Somebody has installed the program anew after a version was prepared. What was prepared went with the old folder, and every start would wait for
 * it without a word (ApplyUpdate in nsUpdateDriver.cpp). */
async function isHollow() {
  if (!/^applied/.test(await readStatus())) return false
  const isMac = AppConstants.platform === 'macosx'
  return !(await IOUtils.exists(isMac ? placeOf('updates', '0', 'Updated.app') : PathUtils.join(dirsvc.get('XREExeF', Ci.nsIFile).parent.path, 'updated')))
}

/** A start brings in what lies ready, unless the program is open for somebody else too. Once something can have been in the way. After the second time
 * in a row it never will come in. */
async function countStart() {
  if (lazy.others.isOtherInstanceRunning()) return
  if (await isReady()) prefs.setIntPref(MISSED, prefs.getIntPref(MISSED, 0) + 1)
  else prefs.clearUserPref(MISSED)
}

/** Whatever lies there goes, and the engine begins with nothing. As long as something lies there it would fetch nothing newer. */
async function throwAway() {
  await lazy.manager.cleanupActiveUpdates()
  await lazy.service.internal.init(true)
}

/** It can end without a word: a virus scanner takes the file away, or what should prepare it never begins. Without a network it only has to wait. */
function waitForWord() {
  lost = setTimeout(() => (Services.io.offline ? waitForWord() : throwAway().catch(console.error)), LOST)
}

/* ---- Looking */

const updater = new AppUpdater()
updater.addListener(hear)

const mayLook = () => AppConstants.MOZ_UPDATER && !lazy.service.disabled
const isIdle = () => lazy.service.currentState === lazy.service.STATE_IDLE

/** Only one browser of this program may handle new versions at a time. The engine would keep that right until the browser closes. */
const letGo = () => isIdle() && lazy.lock.unlock()

/** Where this program may not write, as with a package of Linux, it can only say that there is one. */
async function lookOnly() {
  hear(STATUS.CHECKING)
  const { succeeded, updates } = await lazy.checker.checkForUpdates(Ci.nsIUpdateChecker.FOREGROUND_CHECK).result
  if (!succeeded) return hear(STATUS.CHECKING_FAILED)
  return hear((await lazy.service.selectUpdate(updates)) ? STATUS.MANUAL_UPDATE : STATUS.NO_UPDATES_FOUND)
}

async function lookOnce() {
  // Where new versions come in another way the engine says so right away.
  if (!mayLook()) return updater.check()
  const { lock, manager, service } = lazy
  if (!service.canUsuallyApplyUpdates) return lookOnly()
  if (!lock.tryLock()) return hear((await isReady()) ? STATUS.READY_FOR_RESTART : STATUS.OTHER_INSTANCE_HANDLING_UPDATES)
  await service.init()
  // Another browser can have fetched one meanwhile, or half of one. The engine reads what is there only when it begins.
  if (isIdle() && (await IOUtils.exists(placeOf('active-update.xml')))) {
    await manager.internal.reload(false)
    await service.internal.init(true)
  }
  if (await isHollow()) await throwAway()
  else if (service.currentState === service.STATE_PENDING && prefs.getIntPref(MISSED, 0) > 1) {
    await throwAway()
    prefs.clearUserPref(MISSED)
    fail()
    letGo()
    return hear(STATUS.MANUAL_UPDATE)
  }
  await updater.check()
  if (status === STATUS.DOWNLOAD_FAILED) fail()
  return letGo()
}

let isLooking = false
let failures = 0
let next = 0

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
    next = Math.max(Date.now() + Math.min(wait, every()), failed().until)
  }
}

/** Somebody wants the one that is there, although new versions do not come by themselves here, or after it did not come in. */
export async function take() {
  isWanted = true
  if (status === STATUS.DOWNLOAD_AND_INSTALL) updater.allowUpdateDownload()
  else await look()
}

let timer = null

/** Looks if it is time to, or if another browser has brought something of which the engine here knows nothing. */
export async function lookAgain() {
  if (!timer || isLooking) return
  if (quiet.until && Date.now() >= quiet.until) askNow()
  const isUnread = lazy.service.currentState !== lazy.service.STATE_PENDING && (await isReady())
  if (Date.now() >= next || isUnread) await look()
  // The engine itself looks once a day, and would keep the right to.
  else if (!isLooking) letGo()
}

/** Begins with it. A computer that has slept through several looks makes one right after it wakes up. */
export function watch() {
  if (timer || !mayLook() || lazy.service.manualUpdateOnly) return
  next = Math.max(Date.now() + Math.min(FIRST, every()), failed().until)
  const again = () => lookAgain().catch(console.error)
  timer = setInterval(again, Math.min(MINUTE, every()))
  setTimeout(again, FIRST + 500)
  countStart().catch(console.error)
}
