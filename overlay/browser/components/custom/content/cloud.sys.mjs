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

/** Nothing that somebody has open goes along: no cookies, and not from where it comes. */
const fetchThere = (address, how) =>
  fetch(address, { credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: going.signal, ...how }).catch(error => {
    throw new Trouble('away', `${error}`)
  })

const toBase64 = bytes => new Uint8Array(bytes).toBase64({ alphabet: 'base64url', omitPadding: true })
const chance = () => toBase64(crypto.getRandomValues(new Uint8Array(32)))
const addressOf = (place, name) => (forTests() ? `${forTests()}${place}/${name}` : PLACES[place].addresses[name])

/** Asks for keys. When there are none, the word of the company says why. */
async function askForKeys(place, what) {
  const [id, key] = knownAs(place)
  const answer = await fetchThere(addressOf(place, 'keys'), { method: 'POST', body: new URLSearchParams({ client_id: id, ...(key && { client_secret: key }), ...what }) })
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
 * `look` gives back nothing when there is no such file, or { mark, marks }: by what the state is known that lies there now, and all that came after
 * the mark `since`, the last one at the end. A phone that has not looked first writes over what somebody else has written, and what lies under it
 * can still be read. */

const FOLDER = '{{name}}'

const google = {
  addresses: {
    permission: 'https://accounts.google.com/o/oauth2/v2/auth',
    keys: 'https://oauth2.googleapis.com/token',
    end: 'https://oauth2.googleapis.com/revoke',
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
    const { revisions } = await askJson(`${addressOf('google', 'files')}/${id}/revisions?fields=revisions(id)&pageSize=1000`)
    const all = revisions.map(one => one.id)
    return { mark: all.at(-1), marks: all.includes(since) ? all.slice(all.indexOf(since) + 1) : all.slice(-1) }
  },
  async read(name, mark) {
    return ask(`${addressOf('google', 'files')}/${await this.find(name)}/revisions/${encodeURIComponent(mark)}?alt=media`)
  },
  /** It takes any new state, whoever has written since. So we look right before, and whoever calls this looks once more after it. */
  async write(name, body, mark) {
    const there = await this.look(name, mark)
    if ((there?.mark ?? null) !== mark) throw new Trouble('other')
    const [files, upload] = ['files', 'upload'].map(one => addressOf('google', one))
    let id = cloud.ids[name]
    if (!there) {
      const isFolder = { mimeType: 'application/vnd.google-apps.folder' }
      const found = await askJson(`${files}?${new URLSearchParams({ q: `name = '${FOLDER}' and mimeType = '${isFolder.mimeType}' and trashed = false`, orderBy: 'createdTime', fields: 'files(id)' })}`)
      const folder = found.files[0] ?? (await askJson(`${files}?fields=id`, { method: 'POST', headers: JSON_, body: JSON.stringify({ name: FOLDER, ...isFolder }) }))
      ;({ id } = await askJson(`${files}?fields=id`, { method: 'POST', headers: JSON_, body: JSON.stringify({ name, parents: [folder.id], mimeType: KIND }) }))
      await save({ ids: { ...cloud.ids, [name]: id } })
    }
    const { headRevisionId } = await askJson(`${upload}/${id}?uploadType=media&fields=headRevisionId`, { method: 'PATCH', headers: { 'Content-Type': KIND }, body })
    return headRevisionId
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
  async look(name, since) {
    const there = await this.about(name)
    return there && { mark: there.eTag, marks: there.eTag === since ? [] : [there.eTag] }
  },
  /** What lies there now. When that is newer than the mark, it comes once more with the next look and brings nothing new. */
  async read(name) {
    const { '@microsoft.graph.downloadUrl': address } = await this.about(name)
    // It leads elsewhere, and that place gets no key of ours.
    const answer = await fetchThere(address)
    if (!answer.ok) throw new Trouble('away', `${answer.status}`)
    return answer
  },
  async write(name, body, mark) {
    const where = `${addressOf('microsoft', 'files')}/${encodeURIComponent(name)}:/content`
    const answer = await ask(mark ? where : `${where}?@microsoft.graph.conflictBehavior=fail`, { method: 'PUT', known: [409, 412], headers: { 'Content-Type': KIND, ...(mark && { 'If-Match': mark }) }, body })
    if (!answer.ok) throw new Trouble('other')
    return (await answer.json()).eTag
  },
}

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
  /** Dropbox leads only to addresses that it has been told, with their number. */
  ports: [53682, 53683, 53684],

  async look(name, since) {
    const answer = await ask(addressOf('dropbox', 'about'), { method: 'POST', known: [409], headers: JSON_, body: JSON.stringify({ path: `/${name}`, mode: 'path', limit: 100 }) })
    if (!answer.ok) return null
    const { entries, is_deleted: isDeleted } = await answer.json()
    if (isDeleted || !entries.length) return null
    const all = entries.map(one => one.rev).reverse()
    return { mark: all.at(-1), marks: all.includes(since) ? all.slice(all.indexOf(since) + 1) : all.slice(-1) }
  },
  read: (_name, mark) => ask(addressOf('dropbox', 'download'), { method: 'POST', headers: { 'Dropbox-API-Arg': plainJson({ path: `rev:${mark}` }) } }),
  async write(name, body, mark) {
    const how = { path: `/${name}`, mode: mark ? { '.tag': 'update', update: mark } : 'add', autorename: false, mute: true, strict_conflict: true }
    const answer = await ask(addressOf('dropbox', 'upload'), { method: 'POST', known: [409], headers: { 'Content-Type': 'application/octet-stream', 'Dropbox-API-Arg': plainJson(how) }, body })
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
export async function fetchState(name, mark) {
  const answer = await (await here()).read(name, mark)
  if (Number(answer.headers.get('content-length')) > LARGEST) throw new Trouble('odd', 'too large')
  const bytes = new Uint8Array(
    await answer.arrayBuffer().catch(error => {
      throw new Trouble('away', `${error}`)
    }),
  )
  if (bytes.length > LARGEST) throw new Trouble('odd', 'too large')
  return bytes
}

/* ---- Beginning and ending */

/** Where a company asks for the permission. */
export const permissionPlace = place => new URL(addressOf(place, 'permission')).origin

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

/** Ends it here, and tells the company. The file stays where it is. */
export async function signOut() {
  const { place, key } = await read()
  if (!place) return
  const end = PLACES[place].addresses.end && addressOf(place, 'end')
  if (key && end) {
    // Without the internet they hear nothing of it, and in their account it still stands among the permissions.
    await lazy
      .unlock(key)
      .then(async words => (place === 'google' ? fetchThere(end, { method: 'POST', body: new URLSearchParams({ token: words }) }) : ask(end, { method: 'POST' })))
      .catch(console.error)
  }
  going.abort()
  going = new AbortController()
  now = { words: '', until: 0 }
  await save(none())
}
