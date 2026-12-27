/* A place of somebody's own at Google, at Microsoft or at Dropbox, where this browser can leave a file for their other devices. They sign in on the
 * page of that company, in whichever browser of this computer, and it asks them for the permission. That is only for what we put there
 * ourselves: of everything else that they have there nobody here sees anything. No server of ours stands in between, and whatever goes there has
 * to be locked before.
 *
 * Each of these companies gives such a permission only to programs that it knows (brand.json, docs/clouds.md). As long as one does not know ours,
 * nobody sees its name here. */

import { AppConstants } from 'resource://gre/modules/AppConstants.sys.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  lock: 'resource://custom/secret.sys.mjs',
  setTimeout: 'resource://gre/modules/Timer.sys.mjs',
  unlock: 'resource://custom/secret.sys.mjs',
  waitForAnswer: 'resource://custom/local-answer.sys.mjs',
})

const SECOND = 1000
const MINUTE = 60 * SECOND

/** Whoever shows something of it hears here that it is different now. */
export const CHANGED = 'custom-cloud'
/** Somebody has to hear this, whatever they are doing: that the permission has gone without them. */
export const NEWS = 'custom-cloud-news'

/** Only a test has places of its own on this computer. Never in what people get. */
const forTests = () => (AppConstants.MOZ_REQUIRE_SIGNING ? '' : Services.prefs.getStringPref('custom.cloud.test', ''))
/** By what a company knows our program. That the second one stands in every copy of a program for a computer is meant that way: it is no secret. */
const KNOWN = { google: ['{{googleId}}', '{{googleKey}}'], microsoft: ['{{microsoftId}}', ''], dropbox: ['{{dropboxId}}', ''] }
const knownAs = place => (forTests() ? ['the program', place === 'google' ? 'its key' : ''] : KNOWN[place])

/** Why something could not be done: «away» when nobody answers, «ended» when the permission does not count any more, «full» without any room left
 * there, «other» when somebody else has written the file meanwhile, and «odd» for all the rest. */
export class Trouble extends Error {
  constructor(wrong, why = '') {
    super(`Cloud: ${wrong}${why ? `, ${why}` : ''}`)
    this.wrong = wrong
  }
}

/* ---- What is remembered: a small file. The key that somebody was given is locked away (secret.sys.mjs). */

const file = () => PathUtils.join(PathUtils.profileDir, 'cloud.json')

/** `place` is one of the three, `key` for the time `since` then, and `ended` whether it has gone without anybody having done that here. `ids` are
 * the numbers of files at Google. */
const none = () => ({ place: '', key: null, since: null, ended: false, ids: {} })
let cloud = null
let reading = null

const read = () =>
  (reading ??= IOUtils.readJSON(file())
    .catch(error => {
      if (error.name !== 'NotFoundError') console.error(error)
      return {}
    })
    .then(kept => (cloud = { ...none(), ...kept })))

async function save(changes = {}) {
  Object.assign(await read(), changes)
  await IOUtils.writeJSON(file(), cloud, { tmpPath: `${file()}.tmp` })
  Services.obs.notifyObservers(null, CHANGED)
}

/** { places, place, since, ended }: where somebody can sign in at all, and where they are. */
export async function cloudState() {
  const { place, since, ended } = await read()
  return { places: Object.keys(PLACES).filter(name => knownAs(name)[0]), place, since, ended }
}

/* ---- Talking with them */

/** Whatever goes on ends with the sign-in, and with the browser. */
let going = new AbortController()
Services.obs.addObserver(() => going.abort(), 'quit-application-granted')

/** Nobody waits any more for what is under way there. */
export function stop() {
  going.abort()
  going = new AbortController()
}

/** So long one question may take, with its answer. Whoever has a slow line needs more for a large file. */
const LONGEST = Services.prefs.getIntPref('custom.cloud.patience', 0) || MINUTE
const timeFor = size => LONGEST + size / 10

/** Nothing that somebody has open goes along: no cookies, and not from where it comes. */
const fetchThere = (address, { time = LONGEST, ...how } = {}) => {
  const late = new AbortController()
  lazy.setTimeout(() => late.abort(), time)
  return fetch(address, { credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: AbortSignal.any([going.signal, late.signal]), ...how }).catch(error => {
    throw new Trouble('away', `${error}`)
  })
}

const toBase64 = bytes => new Uint8Array(bytes).toBase64({ alphabet: 'base64url', omitPadding: true })
const chance = () => toBase64(crypto.getRandomValues(new Uint8Array(32)))
const addressOf = (place, name) => (forTests() ? `${forTests()}${place}/${name}` : PLACES[place].addresses[name])

/** Asks for keys. When there are none, the word of the company says why. */
async function askForKeys(place, what) {
  const [id, key] = knownAs(place)
  // Whatever goes along here is as good as a key, and it may go nowhere else.
  const answer = await fetchThere(addressOf(place, 'keys'), { method: 'POST', redirect: 'error', body: new URLSearchParams({ client_id: id, ...(key && { client_secret: key }), ...what }) })
  const words = await answer.json().catch(() => ({}))
  if (answer.ok) return words
  throw new Trouble(answer.status >= 500 || answer.status === 429 ? 'away' : ENDED.includes(words.error) ? 'ended' : 'odd', `${place} ${answer.status} ${words.error}`)
}

/** Their words for a permission that has gone, or for a program that they do not know any more. */
const ENDED = ['invalid_grant', 'invalid_client', 'unauthorized_client', 'deleted_client', 'admin_policy_enforced', 'interaction_required', 'consent_required']

/** A key for the next hour. Several who need one at once get the same. */
let now = { words: '', until: 0 }
let turning = null
const keyNow = () => (now.until > Date.now() + MINUTE ? Promise.resolve(now.words) : (turning ??= turn().finally(() => (turning = null))))

async function turn() {
  const { place, key } = await read()
  if (!key) throw new Trouble('ended')
  // On another computer nobody can open it.
  const refresh = await lazy.unlock(key).catch(error => leave().then(() => Promise.reject(new Trouble('ended', `${error}`))))
  try {
    const keys = await askForKeys(place, { grant_type: 'refresh_token', refresh_token: refresh })
    now = { words: keys.access_token, until: Date.now() + keys.expires_in * SECOND }
    // Microsoft gives another one each time, and forgets the older ones.
    if (keys.refresh_token && keys.refresh_token !== refresh) await save({ key: await lazy.lock(keys.refresh_token) })
    return now.words
  } catch (error) {
    if (error.wrong === 'ended') await leave()
    throw error
  }
}

/** It has gone without anybody having done that here. */
async function leave() {
  now = { words: '', until: 0 }
  await save({ key: null, ended: true })
  Services.obs.notifyObservers({ wrappedJSObject: {} }, NEWS)
}

/** Asks for something with the key. `known` are answers that say something, all others are trouble. */
async function ask(address, { known = [], headers = {}, ...how } = {}, isAgain = false) {
  const answer = await fetchThere(address, { ...how, headers: { ...headers, Authorization: `Bearer ${await keyNow()}` } })
  if (answer.ok || known.includes(answer.status)) return answer
  if (answer.status === 401 && !isAgain) {
    now.until = 0
    return ask(address, { known, headers, ...how }, true)
  }
  const words = (await answer.text().catch(() => '')).slice(0, 400)
  const isFull = answer.status === 507 || /insufficient_space|storageQuotaExceeded|quotaLimitReached/.test(words)
  throw new Trouble(answer.status >= 500 || answer.status === 429 ? 'away' : isFull ? 'full' : 'odd', `${answer.status} ${words}`)
}

const JSON_ = { 'Content-Type': 'application/json' }
const askJson = async (address, how) => (await ask(address, how)).json()

/* ---- The three of them. Each can look for a file, read one state of it, and write a new one.
 *
 * `look` gives back nothing when there is no such file, or { mark, marks, isKnown }: by what the state is known that lies there now, all that came
 * after the mark `since`, the last one at the end, and whether that one is still known there. A phone that has not looked first writes over what
 * somebody else has written, and what lies under it can still be read. */

const FOLDER = '{{name}}'

/** How large each state is, as they say. One that arrives with another size has not arrived. */
const sizes = new Map()

/** All of these states, each { mark, size }, seen from `since`. */
function after(states, since) {
  for (const { mark, size } of states) sizes.set(mark, Number(size))
  const all = states.map(({ mark }) => mark)
  const isKnown = all.includes(since)
  return { mark: all.at(-1), marks: isKnown ? all.slice(all.indexOf(since) + 1) : all.slice(-1), isKnown }
}

const google = {
  addresses: {
    permission: 'https://accounts.google.com/o/oauth2/v2/auth',
    // Its own way to end a permission would end it on all computers of this person. So the key is only forgotten here.
    keys: 'https://oauth2.googleapis.com/token',
    files: 'https://www.googleapis.com/drive/v3/files',
    upload: 'https://www.googleapis.com/upload/drive/v3/files',
  },
  wants: { scope: 'https://www.googleapis.com/auth/drive.file', access_type: 'offline', prompt: 'select_account consent' },

  /** By its number, as long as that one leads somewhere: it stays the same when somebody puts the file into another folder. */
  async find(name) {
    const at = addressOf('google', 'files')
    const id = cloud.ids[name]
    if (id) {
      const answer = await ask(`${at}/${id}?fields=id,trashed`, { known: [404] })
      if (answer.ok && !(await answer.json()).trashed) return id
    }
    const { files } = await askJson(`${at}?${new URLSearchParams({ q: `name = '${name}' and trashed = false`, orderBy: 'createdTime', fields: 'files(id)' })}`)
    if (files[0]) await save({ ids: { ...cloud.ids, [name]: files[0].id } })
    return files[0]?.id ?? null
  },
  async look(name, since) {
    const id = await this.find(name)
    if (!id) return null
    const { revisions } = await askJson(`${addressOf('google', 'files')}/${id}/revisions?fields=revisions(id,size)&pageSize=1000`)
    return after(revisions.map(({ id: mark, size }) => ({ mark, size })), since)
  },
  async read(name, mark, time) {
    return ask(`${addressOf('google', 'files')}/${await this.find(name)}/revisions/${encodeURIComponent(mark)}?alt=media`, { time })
  },
  /** It takes any new state, whoever has written since. So we look right before, and whoever calls this looks once more after it. */
  async write(name, body, mark) {
    const there = await this.look(name, mark)
    if ((there?.mark ?? null) !== mark) throw new Trouble('other')
    if (there) return (await this.send('PATCH', `/${cloud.ids[name]}`, {}, body)).headRevisionId ?? this.isOther()
    const files = addressOf('google', 'files')
    const all = async q => (await askJson(`${files}?${new URLSearchParams({ q: `${q} and trashed = false`, orderBy: 'createdTime', fields: 'files(id)' })}`)).files.map(one => one.id)
    const isFolder = { mimeType: 'application/vnd.google-apps.folder' }
    const [folder = (await askJson(`${files}?fields=id`, { method: 'POST', headers: JSON_, body: JSON.stringify({ name: FOLDER, ...isFolder }) })).id] = await all(`name = '${FOLDER}' and mimeType = '${isFolder.mimeType}'`)
    const { id, headRevisionId } = await this.send('POST', '', { name, parents: [folder], mimeType: KIND }, body)
    // Two computers can begin at the same moment. Then the first file stays, and the other one goes into the bin there.
    const [first = id] = await all(`name = '${name}'`)
    await save({ ids: { ...cloud.ids, [name]: first } })
    if (first !== id) await ask(`${files}/${id}`, { method: 'PATCH', headers: JSON_, body: JSON.stringify({ trashed: true }) })
    return (first === id && headRevisionId) || this.isOther()
  },
  /** First what it is, and then all of it at once. If it breaks off nothing has happened there. */
  async send(method, which, what, body) {
    const where = `${addressOf('google', 'upload')}${which}`
    const answer = await ask(`${where}?uploadType=resumable&fields=id,headRevisionId`, { method, headers: { ...JSON_, 'X-Upload-Content-Type': KIND }, body: JSON.stringify(what) })
    const next = answer.headers.get('Location')
    // The key goes along once more, and only to them.
    if (URL.parse(next)?.origin !== new URL(where).origin) throw new Trouble('odd', 'an upload leads elsewhere')
    return askJson(next, { method: 'PUT', body, time: timeFor(body.length) })
  },
  /** Nobody can say which of the states there is ours. The next look finds it, and brings nothing new. */
  isOther() {
    throw new Trouble('other')
  },
}

const microsoft = {
  addresses: {
    permission: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    keys: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    files: 'https://graph.microsoft.com/v1.0/me/drive/special/approot:',
  },
  wants: { scope: 'Files.ReadWrite.AppFolder offline_access', prompt: 'select_account' },
  /** Microsoft knows our program only under this name of this computer. */
  host: 'localhost',

  async about(name) {
    const answer = await ask(`${addressOf('microsoft', 'files')}/${encodeURIComponent(name)}`, { known: [404] })
    return answer.ok ? answer.json() : null
  },
  /** The mark of what is in a file. The other one that they have changes also when only something about it does. */
  markOf: ({ cTag, eTag }) => cTag ?? eTag,
  async look(name, since) {
    const there = await this.about(name)
    return there && after([{ mark: this.markOf(there), size: there.size }], since)
  },
  /** What lies there now. When that is newer than the mark, it comes once more with the next look and brings nothing new. */
  async read(name, mark, time) {
    const { '@microsoft.graph.downloadUrl': address, size } = (await this.about(name)) ?? {}
    if (!address) throw new Trouble('away', 'it has just gone')
    sizes.set(mark, size)
    // It leads elsewhere, and that place gets no key of ours.
    const answer = await fetchThere(address, { time })
    if (!answer.ok) throw new Trouble('away', `${answer.status}`)
    return answer
  },
  /** Only in this way do they say what happens when somebody else has written it meanwhile. */
  async write(name, body, mark) {
    const begun = await ask(`${addressOf('microsoft', 'files')}/${encodeURIComponent(name)}:/createUploadSession`, {
      method: 'POST',
      known: [409, 412],
      headers: { ...JSON_, ...(mark && { 'If-Match': mark }) },
      body: JSON.stringify({ item: { '@microsoft.graph.conflictBehavior': mark ? 'replace' : 'fail' } }),
    })
    if (!begun.ok) throw new Trouble('other')
    const { uploadUrl } = await begun.json()
    for (let from = 0; ; from += PIECE) {
      const piece = body.subarray(from, from + PIECE)
      // They look at the mark only when it begins, and on a slow line it can take minutes. So we look once more before the last piece.
      if (mark && from + piece.length === body.length && this.markOf((await this.about(name)) ?? {}) !== mark) {
        await fetchThere(uploadUrl, { method: 'DELETE' }).catch(() => {})
        throw new Trouble('other')
      }
      // No key goes there either.
      const answer = await fetchThere(uploadUrl, { method: 'PUT', headers: { 'Content-Range': `bytes ${from}-${from + piece.length - 1}/${body.length}` }, body: piece, time: timeFor(piece.length) })
      if (answer.status === 409 || answer.status === 412) throw new Trouble('other')
      if (!answer.ok) throw new Trouble(answer.status === 507 ? 'full' : 'away', `${answer.status}`)
      if (answer.status !== 202) return this.markOf(await answer.json()) ?? google.isOther()
    }
  },
}
/** They take less than 60 MB at once, in pieces that are a number of times as large as 320 KB. */
const PIECE = 32 * 320 * 1024

/** Its words for a file stand in the head of a question, where only plain letters may be. */
const plainJson = what => JSON.stringify(what).replace(/[\u007f-\uffff]/g, letter => `\\u${letter.charCodeAt(0).toString(16).padStart(4, '0')}`)

const dropbox = {
  addresses: {
    permission: 'https://www.dropbox.com/oauth2/authorize',
    keys: 'https://api.dropboxapi.com/oauth2/token',
    end: 'https://api.dropboxapi.com/2/auth/token/revoke',
    about: 'https://api.dropboxapi.com/2/files/list_revisions',
    download: 'https://content.dropboxapi.com/2/files/download',
    upload: 'https://content.dropboxapi.com/2/files/upload',
  },
  wants: { token_access_type: 'offline' },
  host: 'localhost',
  /** Dropbox leads only to addresses that it has been told, with their number. Windows keeps whole rows of numbers for itself, so these lie far
   * apart, and below those that it gives away. */
  ports: [17392, 28461, 39573],

  async look(name, since) {
    const answer = await ask(addressOf('dropbox', 'about'), { method: 'POST', known: [409], headers: JSON_, body: JSON.stringify({ path: `/${name}`, mode: 'path', limit: 100 }) })
    if (!answer.ok) return null
    const { entries, is_deleted: isDeleted } = await answer.json()
    if (isDeleted || !entries.length) return null
    return after(entries.map(({ rev: mark, size }) => ({ mark, size })).reverse(), since)
  },
  read: (_name, mark, time) => ask(addressOf('dropbox', 'download'), { method: 'POST', time, headers: { 'Dropbox-API-Arg': plainJson({ path: `rev:${mark}` }) } }),
  async write(name, body, mark) {
    const how = { path: `/${name}`, mode: mark ? { '.tag': 'update', update: mark } : 'add', autorename: false, mute: true, strict_conflict: true }
    const answer = await ask(addressOf('dropbox', 'upload'), { method: 'POST', known: [409], headers: { 'Content-Type': 'application/octet-stream', 'Dropbox-API-Arg': plainJson(how) }, body, time: timeFor(body.length) })
    if (answer.ok) return (await answer.json()).rev
    const words = await answer.text()
    throw new Trouble(words.includes('insufficient_space') ? 'full' : words.includes('conflict') ? 'other' : 'odd', words.slice(0, 200))
  },
}

const PLACES = { google, microsoft, dropbox }
/** What the file is, for whoever looks at it there. */
const KIND = 'application/octet-stream'

const here = async () => {
  const { place, key } = await read()
  if (!key) throw new Trouble('ended')
  return PLACES[place]
}

export const look = async (name, since) => (await here()).look(name, since)
export const write = async (name, bytes, mark) => (await here()).write(name, bytes, mark)

/** No file with passwords is as large as this. */
const LARGEST = 128 * 1024 * 1024
const tooLarge = () => new Trouble('tooLarge')

/** One state of the file, whole. Whoever can write there can also put a file there that never ends. */
export async function fetchState(name, mark) {
  if (sizes.get(mark) > LARGEST) throw tooLarge()
  const answer = await (await here()).read(name, mark, timeFor(sizes.get(mark) || 0))
  const reader = answer.body.getReader()
  const parts = []
  let size = 0
  try {
    for (let part; !(part = await reader.read()).done; ) {
      parts.push(part.value)
      size += part.value.length
      if (size > LARGEST) throw tooLarge()
    }
  } catch (error) {
    reader.cancel().catch(() => {})
    throw error instanceof Trouble ? error : new Trouble('away', `${error}`)
  }
  if (sizes.has(mark) && !Number.isNaN(sizes.get(mark)) && sizes.get(mark) !== size) throw new Trouble('away', `only ${size} of ${sizes.get(mark)} have arrived`)
  const bytes = new Uint8Array(size)
  parts.reduce((at, part) => (bytes.set(part, at), at + part.length), 0)
  return bytes
}

/* ---- Beginning and ending */

/** Asks somebody for the permission. `openPage` shows them the page of that company, wherever they are signed in. Its answer comes to this
 * computer (local-answer.sys.mjs), and `page` is what stands there then. Gives back whether there is a permission now. */
export async function signIn(place, { openPage, page, signal }) {
  const { wants, host, ports } = PLACES[place]
  const [state, proof] = [chance(), chance()]
  const { address, answer, stop } = lazy.waitForAnswer({ state, page, name: host, ports })
  signal.addEventListener('abort', stop)
  try {
    const way = new URL(addressOf(place, 'permission'))
    const challenge = toBase64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(proof)))
    const words = { client_id: knownAs(place)[0], redirect_uri: address, response_type: 'code', state, code_challenge: challenge, code_challenge_method: 'S256', ...wants }
    for (const [name, value] of Object.entries(words)) way.searchParams.set(name, value)
    openPage(way.href)
    const said = await answer
    if (!said?.get('code')) return false
    const keys = await askForKeys(place, { grant_type: 'authorization_code', code: said.get('code'), redirect_uri: address, code_verifier: proof })
    // Whoever has closed our window meanwhile does not want it any more.
    if (signal.aborted) return false
    // At Google somebody can take the only tick out of its box.
    if (!keys.refresh_token || (place === 'google' && !keys.scope?.includes('drive.file'))) return false
    // Whoever ends a permission from before at the same company ends this one too: for them it is one and the same.
    if ((await read()).place !== place) await signOut()
    now = { words: keys.access_token, until: Date.now() + keys.expires_in * SECOND }
    await save({ ...none(), place, key: await lazy.lock(keys.refresh_token), since: Date.now() })
    return true
  } finally {
    signal.removeEventListener('abort', stop)
    stop()
  }
}

/** Ends it here, and tells the company if it has a way for one computer alone. The file stays where it is. */
export async function signOut() {
  const { place, key } = await read()
  if (!place) return
  const end = PLACES[place].addresses.end && addressOf(place, 'end')
  if (key && end) {
    // Without the internet they hear nothing of it, and in their account it still stands among the permissions.
    await lazy
      .unlock(key)
      .then(() => ask(end, { method: 'POST' }))
      .catch(console.error)
  }
  stop()
  now = { words: '', until: 0 }
  await save(none())
}
