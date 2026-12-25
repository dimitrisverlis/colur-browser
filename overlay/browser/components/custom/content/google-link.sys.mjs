/* The link to somebody's Google account. Once a day Google writes down for them what their Chrome keeps there: the favourites, the
 * pages to be read later, and the history of all of their devices (developers.google.com/data-portability). The person gives the
 * permission on Google's own page, once, for 30 or for 180 days, and can end it at any time. It only reads. What comes is kept on
 * this computer and goes nowhere else.
 *
 * Google gives such a permission only to a program that it knows. As long as it does not know ours, only somebody who has made a
 * project of their own there can have this: Google gives them a file with its key (useClient), and everybody else sees none of it. */

import { AppConstants } from 'resource://gre/modules/AppConstants.sys.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  bringLinked: 'resource://custom/moving-in.sys.mjs',
  clearTimeout: 'resource://gre/modules/Timer.sys.mjs',
  COPIES: 'resource://custom/chrome-files.sys.mjs',
  lock: 'resource://custom/secret.sys.mjs',
  setTimeout: 'resource://gre/modules/Timer.sys.mjs',
  unlock: 'resource://custom/secret.sys.mjs',
  waitForAnswer: 'resource://custom/local-answer.sys.mjs',
})

const SECOND = 1000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** Only a test has a Google of its own on this computer. Never in what people get. */
const forTests = () => (AppConstants.MOZ_REQUIRE_SIGNING ? '' : Services.prefs.getStringPref('custom.google.test', ''))
const PLACES = {
  permission: 'https://accounts.google.com/o/oauth2/v2/auth',
  keys: 'https://oauth2.googleapis.com/token',
  end: 'https://oauth2.googleapis.com/revoke',
  data: 'https://dataportability.googleapis.com/v1',
}
const placeOf = name => (forTests() ? `${forTests()}${name}` : PLACES[name])

/** Where Google asks for the permission, and says when it does not give it. */
export const permissionPlace = () => new URL(placeOf('permission')).origin

/** From where Google hands out what it has written down for the link, and what people download there themselves: a file with their
 * things, and the key of a project. In other places at Google anybody can put a file. */
const HOSTS = {
  link: /(^|\.)(googleapis|googleusercontent|google)\.com$/,
  archive: /^takeout(-download\.usercontent)?\.google\.com$/,
  key: /^console\.(cloud|developers)\.google\.com$/,
}

/** Whether this address leads to such a place. A file that a page has made has one that begins with `blob:`. */
export function isFromGoogle(address, what) {
  try {
    const { origin, protocol, hostname } = new URL(new URL(address).origin)
    return origin === permissionPlace() || (protocol === 'https:' && HOSTS[what].test(hostname))
  } catch {
    return false
  }
}

/** What we ask for. Google has much more to give, and nobody needs that here. */
const PARTS = { favourites: 'chrome.bookmarks', history: 'chrome.history', later: 'chrome.reading_list' }
const WANTED = Object.values(PARTS)
/** Whether a history is kept here. As long as it is not, nobody fetches one from Google. */
const keepsHistory = () => Services.prefs.getBoolPref('places.history.enabled', true)
const partsNow = () => link.granted.filter(part => part !== PARTS.history || keepsHistory())
const PERMISSION = 'https://www.googleapis.com/auth/dataportability.'

/** The first time a year of the history comes, and after that what is new. A phone that was without the internet for days tells Google
 * later what was opened on it. */
const FIRST = 365 * DAY
const LATE = 7 * DAY

/* ---- What is remembered about it: a small file. The key of the program and that of the person are locked away (secret.sys.mjs). */

const file = () => PathUtils.join(PathUtils.profileDir, 'google-link.json')

/** Nothing but the key of the program, if there is one (`client`, with the number of its `project`). `key` is that of the person, given
 * at `since` and good `until` then. `granted` are the parts for which there is a permission, `jobs` what Google is writing down at this
 * moment, `next` when each part can be asked for again, `last` up to when it has come, and `came` when something came. `isLocked` is
 * whether Google itself cannot read it, `closed` what the person still has to do in their project (UNDONE), `stuck` since when
 * something is wrong with a part, until it comes again, and `ended` why it is over (see end). `leaving` is the key of somebody who has ended
 * it here, as long as Google has not heard of that, and `isTold` whether they know that it ends soon. */
const none = () => ({ key: null, since: null, until: null, isOnce: false, granted: [], jobs: {}, next: {}, last: {}, came: null, isLocked: false, closed: '', stuck: {}, ended: '', leaving: null, isTold: false })
let link = null
let reading = null

/** Whoever draws a window about this hears here that something has changed. */
export const LINKED = 'custom-google-link'
const tell = () => Services.obs.notifyObservers(null, LINKED)

/** Somebody has to hear this, whichever window they are in: that it has ended, and why, or that it ends `soon`. */
export const NEWS = 'custom-google-news'
const tellAll = what => Services.obs.notifyObservers({ wrappedJSObject: what }, NEWS)

const read = () =>
  (reading ??= IOUtils.readJSON(file())
    .catch(error => {
      if (error.name !== 'NotFoundError') console.error(error)
      return {}
    })
    .then(kept => (link = { ...none(), ...kept })))

async function save(changes = {}) {
  Object.assign(await read(), changes)
  await IOUtils.writeJSON(file(), link, { tmpPath: `${file()}.tmp` })
  tell()
}

/** What somebody with a project of their own may still have to do there: Google's word for it, and its page. */
const UNDONE = { SERVICE_DISABLED: 'apis/api/dataportability.googleapis.com/overview', BILLING_DISABLED: 'billing/enable' }

/** A permission for a week is one for a program that is only tried out. Google makes no such permission last longer. */
const SHORT = 8 * DAY
/** So long before the end somebody can make it last longer. Google allows it much earlier. */
const RENEWS = 21 * DAY
const isNearEnd = () => Boolean(link?.key && link.until && link.until - Date.now() < RENEWS)
/** So long a part may not come before the person hears of it. */
const STUCK = 2 * DAY
/** Whether something is wrong with this part. While Google is just writing it down nobody knows yet. */
const isStuck = part => link.stuck[part] !== undefined && Date.now() - link.stuck[part] > STUCK && (!link.jobs[part] || Boolean(link.jobs[part].readings))

/** { canLink, isOn, until, isNearEnd, came, ended, isLocked, closed, page, parts, lacksHistory, stuck, renew }: whether there can be a
 * link, whether there is one, what was said above, whether it is time to make it last longer, the `page` for what is not done yet, for
 * which `parts` there is a permission, whether the history does not come because none is kept here, which of the parts are `stuck`,
 * and the address where the person can make it last longer, if Google allows that. */
export async function linkState() {
  const { client, key, project, since, until, came, ended, isLocked, closed, granted } = await read()
  const isLong = until - since > SHORT
  return {
    canLink: Boolean(client),
    isOn: Boolean(key),
    until,
    isNearEnd: isNearEnd(),
    came,
    ended,
    isLocked,
    closed,
    page: closed ? `https://console.developers.google.com/${UNDONE[closed]}?project=${project}` : '',
    parts: Object.keys(PARTS).filter(name => granted.includes(PARTS[name])),
    lacksHistory: granted.includes(PARTS.history) && !keepsHistory(),
    stuck: Object.keys(PARTS).filter(name => partsNow().includes(PARTS[name]) && isStuck(PARTS[name])),
    renew: project && isLong ? `https://myaccount.google.com/connections/link?project_number=${project}` : '',
  }
}

/* ---- The key of the program, as a file that Google gives to whoever has made a project of their own */

const CLIENT_FILE = /^client_secret_.*\.apps\.googleusercontent\.com.*\.json$/i
export const isClientFile = name => CLIENT_FILE.test(name)

/** Takes the key out of that file. Throws when it is no such file, or not one for a program on a computer. */
export async function useClient(path) {
  const { size } = await IOUtils.stat(path)
  if (size > 10_000) throw new Error('No key')
  const { installed } = await IOUtils.readJSON(path)
  const { client_id: id, client_secret: secret } = installed
  if (!/^\d+-[\w-]+\.apps\.googleusercontent\.com$/.test(id) || typeof secret !== 'string') throw new Error('No key')
  await disconnect()
  await save({ client: await lazy.lock(JSON.stringify({ id, secret })), project: id.split('-')[0], ended: '', leaving: null })
}

/** What is locked opens only on the computer on which it was locked. Then the person has to begin anew, but Windows may also just not
 * have been ready. */
async function openLocked(name) {
  const locked = (await read())[name]
  return lazy.unlock(locked).catch(error => {
    throw Object.assign(new Error(`${error}`), { isShut: true })
  })
}

const clientNow = async () => JSON.parse(await openLocked('client'))

/* ---- Talking with Google */

/** Whatever goes on ends with the link, and with the browser. */
let going = new AbortController()
function stop() {
  going.abort()
  going = new AbortController()
}

/** Nothing that somebody has open goes along: no cookies, and not from where it comes. */
const ask = (address, how) => fetch(address, { credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: going.signal, ...how })

/** Asks for keys. An answer without any says why, in one word. */
async function askForKeys(what) {
  const { id, secret } = await clientNow()
  const answer = await ask(placeOf('keys'), { method: 'POST', body: new URLSearchParams({ client_id: id, client_secret: secret, ...what }) })
  const words = await answer.json().catch(() => ({}))
  if (!answer.ok) throw Object.assign(new Error(`Google: ${answer.status} ${words.error}`), { reason: words.error ?? '', status: answer.status })
  return words
}

const endOf = seconds => (seconds > 0 ? Date.now() + seconds * SECOND : null)

/** Google's words for a permission that has ended, or for a program that it does not know any more. */
const ENDED = ['invalid_grant', 'admin_policy_enforced', 'invalid_client', 'unauthorized_client', 'deleted_client']

/** A key for the next hour, out of the one that somebody has given us. */
const keyFrom = async name => askForKeys({ grant_type: 'refresh_token', refresh_token: await openLocked(name) })

let now = { words: '', until: 0 }
async function keyNow() {
  if (now.until > Date.now() + MINUTE) return now.words
  try {
    const { access_token: words, expires_in: seconds, refresh_token_expires_in: left } = await keyFrom('key')
    now = { words, until: endOf(seconds) }
    // The person may have made it last longer meanwhile.
    if (left && endOf(left) > (link.until ?? 0) + DAY) Object.assign(link, { until: endOf(left), isTold: false })
    return words
  } catch (error) {
    if (ENDED.includes(error.reason)) await end(link.until && link.until < Date.now() + DAY ? 'over' : 'taken')
    throw error
  }
}

/** Asks about what Google writes down. Its errors say why in a word of their own. */
async function askGoogle(way, { method = 'GET', body, key } = {}) {
  const headers = { Authorization: `Bearer ${key ?? (await keyNow())}`, 'Content-Type': 'application/json' }
  const answer = await ask(`${placeOf('data')}/${way}`, { method, headers, body: body && JSON.stringify(body) })
  const words = await answer.json().catch(() => ({}))
  if (answer.ok) return words
  // The person may just have ended it at Google. The next question for a key tells.
  if (answer.status === 401) now.until = 0
  const { status: kind = '', details = [] } = words.error ?? {}
  const { reason = '', metadata = {} } = details.find(one => one.reason) ?? {}
  throw Object.assign(new Error(`Google: ${answer.status} ${reason || kind}`), { status: answer.status, kind, reason, metadata })
}

/* ---- Once a day */

/** How long to wait before asking again whether it is ready. Mostly it takes minutes, and sometimes days. Google wants nobody to
 * ask more often than every five minutes. Only the first time comes a little earlier, for whoever sits there and waits. */
const FIRST_LOOK = MINUTE
const patience = asked => (forTests() ? 0 : Math.min(Math.max((Date.now() - asked) / 2, 5 * MINUTE), HOUR))
/** After so long nothing comes any more. */
const TOO_LONG = 8 * DAY
const TRIES = 3

const jobOf = (id, more) => ({ id, asked: Date.now(), look: Date.now() + (forTests() ? 0 : FIRST_LOOK), ...more })

/** When Google gives something again. The clock of this computer can be wrong, and nobody should ask there again and again. */
const againAt = time => Math.min(Math.max(Date.parse(time) || Infinity, Date.now() + HOUR), Date.now() + DAY) + MINUTE

async function begin(part) {
  const { last } = link
  const since = last[part] ? Date.parse(last[part]) - LATE : Date.now() - FIRST
  try {
    const { archiveJobId: id, accessType } = await askGoogle('portabilityArchive:initiate', {
      method: 'POST',
      // Of all parts only the history can be had from a certain time on.
      body: { resources: [part], ...(part === PARTS.history ? { startTime: new Date(since).toISOString() } : {}) },
    })
    link.jobs[part] = jobOf(id)
    link.isOnce = accessType === 'ACCESS_TYPE_ONE_TIME'
    link.next[part] = againAt()
  } catch (error) {
    const { reason = '', metadata = {}, status, kind } = error
    link.isOnce ||= reason.endsWith('ONE_TIME')
    if (reason.startsWith('ALREADY_EXISTS') && metadata.job_id) {
      link.jobs[part] = jobOf(metadata.job_id)
      link.next[part] = againAt()
    } else if (reason.startsWith('RESOURCE_EXHAUSTED') || kind === 'FAILED_PRECONDITION') {
      // It was asked for already, and may still come. If it never does the person has to hear of it.
      link.next[part] = againAt(metadata.timestamp_after_24hrs)
      link.stuck[part] ??= Date.now()
    }
    // There is no permission for this one. Every other refusal has a word of its own.
    else if (status === 403 && !reason) link.granted = link.granted.filter(one => one !== part)
    else throw error
  }
}

const LARGE = 1024 * 1024

/** Fetches a file into our folder for copies, where nothing stays when the browser starts anew. */
async function fetchFile(address, signal) {
  if (!isFromGoogle(address, 'link')) throw new Error('This file is not from Google')
  const answer = await ask(address, { signal })
  if (!answer.ok) throw Object.assign(new Error(`Google: ${answer.status}`), { status: answer.status })
  await IOUtils.makeDirectory(lazy.COPIES, { ignoreExisting: true })
  const path = await IOUtils.createUniqueFile(lazy.COPIES, 'google.zip')
  let parts = []
  let size = 0
  const write = async () => {
    await IOUtils.write(path, new Uint8Array(await new Blob(parts).arrayBuffer()), { mode: 'append' })
    parts = []
    size = 0
  }
  try {
    for await (const bytes of answer.body) {
      parts.push(bytes)
      size += bytes.length
      if (size > LARGE) await write()
    }
    await write()
    return path
  } catch (error) {
    await IOUtils.remove(path, { ignoreAbsent: true })
    throw error
  }
}

/** Google does not know this job, or not any more. All else may only be wrong for now. */
const isLost = ({ status }) => [400, 404, 409, 410, 412].includes(status)

async function lookAfter(part, { signal }) {
  const job = link.jobs[part]
  const { state, urls = [], exportTime } = await askGoogle(`archiveJobs/${job.id}/portabilityArchiveState`)
  if (state === 'IN_PROGRESS' && Date.now() - job.asked < TOO_LONG) {
    job.look = Date.now() + patience(job.asked)
    return
  }
  if (state === 'FAILED' && (job.tries ?? 0) < TRIES) {
    // What was in its way is mostly still there a minute later.
    if (!job.hasRested) {
      Object.assign(job, { hasRested: true, look: Date.now() + (forTests() ? 0 : HOUR) })
      return
    }
    const { archiveJobId: id } = await askGoogle(`archiveJobs/${job.id}:retry`, { method: 'POST', body: {} })
    link.jobs[part] = jobOf(id, { tries: (job.tries ?? 0) + 1 })
    return
  }
  if (state === 'COMPLETE') {
    let [isLocked, isWhole] = [false, true]
    // One of them only says what is in the others.
    for (const [at, address] of urls.entries()) {
      if (signal.aborted) return
      const path = await fetchFile(address, signal)
      try {
        const came = await lazy.bringLinked(path, { signal, begins: part === PARTS.history && at === 0 })
        isLocked ||= came.isLocked
        isWhole &&= came.isWhole
      } finally {
        await IOUtils.remove(path, { ignoreAbsent: true })
      }
    }
    if (signal.aborted) return
    // Something went wrong here. The files lie there for two weeks.
    if (!isWhole) {
      job.readings = (job.readings ?? 0) + 1
      if (job.readings < TRIES) {
        job.look = Date.now() + (forTests() ? 0 : HOUR)
        return
      }
      delete link.jobs[part]
      throw Object.assign(new Error('What Google wrote down cannot be read'), { isUnread: true })
    }
    if (part === PARTS.history) link.isLocked = isLocked
    link.last[part] = exportTime ?? new Date(job.asked).toISOString()
    link.came = Date.now()
    delete link.stuck[part]
    // Google could not do it, has given it up, or takes longer than it says itself. Tomorrow it can try again.
  } else link.stuck[part] ??= Date.now()
  delete link.jobs[part]
}

let timer = null
let isWorking = null
/** How often in a row Google could not be reached, or did not know what to say. */
let misses = 0

/** Does whatever is due. */
async function work() {
  await read()
  const { signal } = going
  if (link.leaving) misses = (await leave()) ? 0 : misses + 1
  if (!link.key) return
  await tellSoon().catch(console.error)
  if (hasRenewed && link.key) await askUntil().catch(console.error)
  if (!link.key) return
  let [isAway, isChanged] = [false, false]
  for (const part of partsNow()) {
    const job = link.jobs[part]
    if ((job ? job.look : (link.next[part] ?? 0)) > Date.now()) continue
    isChanged = true
    try {
      await (job ? lookAfter(part, { signal }) : begin(part))
      // Now it is switched on there. What did not come until then did not come because of that.
      if (link.closed) Object.assign(link, { closed: '', stuck: {} })
    } catch (error) {
      if (signal.aborted || !link.key) return
      const { status, reason, isShut, isUnread } = error
      // Without the internet there is nothing to complain about.
      if (status || isShut || isUnread) {
        console.error(error)
        link.stuck[part] ??= Date.now()
      }
      if (isShut && misses >= TRIES) return end('shut')
      if (Object.hasOwn(UNDONE, reason)) link.closed = reason
      if (job && (isLost(error) || Date.now() - job.asked > TOO_LONG)) delete link.jobs[part]
      else isAway = !isUnread
    }
    if (signal.aborted) return
    // Whoever closes the browser now does not have it asked for twice.
    await save()
  }
  if (!isChanged) return
  misses = isAway ? misses + 1 : 0
  const { granted, jobs, next, last, isOnce, came } = link
  // With a permission for one time nothing else comes.
  if (isOnce && !Object.keys(jobs).length && granted.every(part => next[part])) await end(!came ? 'nothing' : granted.every(part => last[part]) ? 'once' : 'some')
  else if (!granted.length) await end('taken')
  else await save()
}

/** So long before the end somebody hears of it. */
const SOON = 5 * DAY

async function tellSoon() {
  const isSoon = () => !link.isTold && link.until && link.until - link.since > SHORT && link.until - Date.now() < SOON
  if (!isSoon()) return
  await askUntil()
  if (!link.key || !isSoon()) return
  await save({ isTold: true })
  tellAll({ why: 'soon', until: link.until })
}

/** The person can make it last longer at Google. Only the next key says so. */
let hasRenewed = false
async function askUntil() {
  const { until } = link
  hasRenewed = false
  now.until = 0
  await keyNow()
  if (link.until !== until) await save()
}

/** A computer that slept has lost count of the time. */
const LONGEST_REST = 6 * HOUR
const restNow = () => {
  if (forTests()) return 50
  if (misses) return link.granted.length && link.granted.every(isStuck) ? LONGEST_REST : Math.min(5 * MINUTE * 2 ** (misses - 1), HOUR)
  const due = partsNow().map(part => link.jobs[part]?.look ?? link.next[part] ?? 0)
  return Math.min(Math.max(Math.min(...due) - Date.now(), 2 * SECOND), LONGEST_REST)
}

let isOver = false

/** Does whatever is due now, and goes on with the rest in its time. */
export function workNow() {
  if (isOver) return null
  isWorking ??= work()
    .catch(console.error)
    .finally(() => {
      isWorking = null
      lazy.clearTimeout(timer)
      if ((link.key || link.leaving) && !isOver) timer = lazy.setTimeout(workNow, restNow())
    })
  return isWorking
}

/** Whoever has just switched it on in their project, or may have made it last longer, does not have to wait until the next time. */
let asked = 0
export function workSoon() {
  if ((!link?.closed && !isNearEnd()) || Date.now() - asked < MINUTE) return
  asked = Date.now()
  hasRenewed = isNearEnd()
  workNow()
}

/* ---- Beginning and ending */

const toBase64 = bytes => new Uint8Array(bytes).toBase64({ alphabet: 'base64url', omitPadding: true })
const chance = () => toBase64(crypto.getRandomValues(new Uint8Array(32)))

/** Asks the person for the permission. `openPage` shows them Google's page, whose address it gets, wherever they are signed in. Google
 * sends its answer to this computer (local-answer.sys.mjs), and `page` is what stands there then. Gives back for which parts there is a
 * permission now, by their names, or null when there is none, and throws when it did not work. */
export async function connect({ openPage, page, signal }) {
  const [state, proof] = [chance(), chance()]
  const { address, answer, stop: stopWaiting } = lazy.waitForAnswer({ state, page })
  signal.addEventListener('abort', stopWaiting)
  try {
    const { id } = await clientNow().catch(async error => {
      // Nobody can open it any more, as on a new computer. Google gives another one.
      if (error.isShut) await save({ client: null, project: '' })
      throw error
    })
    // As long as Google has a permission from before, it gives no other one.
    if (!(await disconnect())) throw new Error('Google does not answer')
    if (signal.aborted) return null
    const way = new URL(placeOf('permission'))
    for (const [name, value] of Object.entries({
      client_id: id,
      redirect_uri: address,
      response_type: 'code',
      scope: WANTED.map(part => PERMISSION + part).join(' '),
      state,
      code_challenge: toBase64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(proof))),
      code_challenge_method: 'S256',
      access_type: 'offline',
      // Many people have several accounts there, and we cannot see which one they take.
      prompt: 'select_account consent',
    })) way.searchParams.set(name, value)
    openPage(way.href)
    const said = await answer
    if (!said?.get('code')) return null
    const keys = await askForKeys({ grant_type: 'authorization_code', code: said.get('code'), redirect_uri: address, code_verifier: proof })
    const granted = WANTED.filter(part => keys.scope?.split(' ').includes(PERMISSION + part))
    if (!keys.refresh_token || !granted.length) return null
    const key = await lazy.lock(keys.refresh_token)
    now = { words: keys.access_token, until: endOf(keys.expires_in) }
    misses = 0
    const until = endOf(keys.refresh_token_expires_in)
    // Google says how long it lasts, except when it is for one time.
    await save({ ...none(), key, since: Date.now(), until, isOnce: !until, granted })
    workNow()
    return Object.keys(PARTS).filter(name => granted.includes(PARTS[name]))
  } finally {
    signal.removeEventListener('abort', stopWaiting)
    stopWaiting()
  }
}

/** It is over: `over` when its time has run out, `taken` when the person has ended it at Google, `shut` when nobody can open the key any
 * more, `once` when the permission was for one time and everything is here, `some` when only some of it is, `nothing` when Google never
 * gave anything for it, and '' when they have ended it here. Gives back whether Google knows of it. */
async function end(why) {
  const isKnown = ['over', 'taken', 'shut'].includes(why)
  now = { words: '', until: 0 }
  // The key of the program lies behind the same lock.
  const client = why === 'shut' && !(await clientNow().catch(() => null)) ? { client: null, project: '' } : {}
  await save({ ...none(), ...client, came: link.came, ended: why, leaving: isKnown ? null : link.key })
  // Nothing more comes, although they have not ended it themselves.
  if (why && why !== 'once') tellAll({ why })
  return isKnown || leave()
}

/** Tells Google that it is over, if it does not know yet. It throws away what it has written down for us, and gives another permission
 * when somebody asks for one. Gives back whether it has heard that. Whoever asks while it is being told waits for the same answer. */
let isLeaving = null
const leave = () => (isLeaving ??= tellGoogle().finally(() => (isLeaving = null)))

async function tellGoogle() {
  try {
    const { access_token: key } = await keyFrom('leaving')
    const hasHeard = await askGoogle('authorization:reset', { method: 'POST', body: {}, key }).then(() => true, error => console.error(error))
    const { ok } = await ask(placeOf('end'), { method: 'POST', body: new URLSearchParams({ token: key }) })
    if (!hasHeard && !ok) return false
  } catch (error) {
    // It has ended there as well, or nobody can open that key any more. Without the internet we say it later.
    if (!ENDED.includes(error.reason) && !error.isShut) return false
  }
  await save({ leaving: null })
  return true
}

/** Ends it here and at Google. Gives back whether Google knows of it. If not, it hears of it as soon as it answers. */
export async function disconnect() {
  const { key, leaving } = await read()
  if (!key && !leaving) return true
  if (key) stop()
  await isWorking
  const isKnown = link.key ? await end('') : !link.leaving || (await leave())
  if (!isKnown) workNow()
  return isKnown
}

/** Goes on with it when the browser starts. */
export async function startLink() {
  Services.obs.addObserver(() => {
    isOver = true
    going.abort()
  }, 'quit-application-granted')
  if (await IOUtils.exists(file())) await workNow()
}
