/* Packages of the Chrome Web Store (CRX3 files): the proof where one comes from, its name here, its new versions, and
 * what the store says about it. The rules are those of Chromium (components/crx_file/crx_verifier.cc).
 *
 * A package stays byte for byte as its maker and the store signed it. The engine reads it as it is, checks the proof
 * again every day, and what it does not understand is translated in memory (webstore-manifest.sys.mjs). */

import { AppConstants } from 'resource://gre/modules/AppConstants.sys.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  AddonManager: 'resource://gre/modules/AddonManager.sys.mjs',
  XPIExports: 'resource://gre/modules/addons/XPIExports.sys.mjs',
})

/** SHA-256 of the key with which the store signs (kPublisherKeyHash). */
const STORE_KEY = '61f7f2a6bfcf74cd0bc1fe2497cc9b04254c658f79f2145392867ea8366367cf'

/** The version of Chrome whose functions we stand in for. The store hands out nothing to one that is older than an
 * extension asks for. */
const CHROME = '160.0.0.0'
const ADDRESS = 'https://clients2.google.com/service/update2/crx'

/** The engine wants an @ in a name. Nobody else can have this ending: the engine takes it only together with the proof. */
const ENDING = '@webstore.invalid'
const NAME = /^[a-p]{32}$/

/** For tests, which sign with a key of their own and have a small store on this computer. Never in what people get. */
const forTests = what => (AppConstants.MOZ_REQUIRE_SIGNING ? '' : Services.prefs.getStringPref(`custom.webstore.test.${what}`, ''))

const isStoreId = id => typeof id === 'string' && id.endsWith(ENDING) && NAME.test(id.slice(0, -ENDING.length))
/** The 32 letters by which the store and Chrome know it. */
const nameOf = id => id.slice(0, 32)
const idOf = name => name + ENDING

/* ---- The proof */

const hex = bytes => Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')
const letters = bytes => hex(bytes).replace(/./g, digit => 'abcdefghijklmnop'[parseInt(digit, 16)])
const wrong = why => new Error(`Package of the store: ${why}`)

const MAGIC = 0x34327243 // "Cr24"
const HEAD_LIMIT = 1 << 20

/** The fields of a message in Google's format. Only numbers and strings of bytes occur here. */
function* fields(bytes) {
  let at = 0
  const number = () => {
    for (let value = 0, unit = 1; ; unit *= 128) {
      if (at >= bytes.length || unit > 2 ** 35) throw wrong('its head is cut off')
      const byte = bytes[at++]
      value += (byte & 127) * unit
      if (byte < 128) return value
    }
  }
  while (at < bytes.length) {
    const tag = number()
    if (tag % 8 === 0) number()
    else if (tag % 8 === 2) {
      const length = number()
      const end = at + length
      if (end > bytes.length) throw wrong('its head is cut off')
      yield [Math.floor(tag / 8), bytes.subarray(at, end)]
      at = end
    } else throw wrong('its head has an unknown form')
  }
}

/** An ECDSA signature comes as two numbers in DER. The engine wants 32 plain bytes of each. */
function plain(der) {
  const out = new Uint8Array(64)
  if (der[0] !== 0x30 || der[1] !== der.length - 2) throw wrong('a signature has an unknown form')
  let at = 2
  for (const end of [32, 64]) {
    const size = der[at + 1]
    let part = der.subarray(at + 2, at + 2 + size)
    if (der[at] !== 2 || !size || part.length !== size) throw wrong('a signature has an unknown form')
    while (part.length > 32 && part[0] === 0) part = part.subarray(1)
    if (part.length > 32) throw wrong('a signature has an unknown form')
    out.set(part, end - part.length)
    at += 2 + size
  }
  if (at !== der.length) throw wrong('a signature has an unknown form')
  return out
}

const RSA = 2
const ECDSA = 3
const KINDS = {
  [RSA]: { key: { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, use: { name: 'RSASSA-PKCS1-v1_5' }, form: signature => signature },
  [ECDSA]: { key: { name: 'ECDSA', namedCurve: 'P-256' }, use: { name: 'ECDSA', hash: 'SHA-256' }, form: plain },
}

/** The id of a package that its maker and the store have signed. Anything else throws. As in Chromium: no signature may
 * be wrong, one must be by the key that gives the extension its name, and one by the store. The head itself is not signed,
 * but the engine never looks for files in there (nsZipHandle::findDataStart). */
async function prove(path) {
  const file = await IOUtils.read(path)
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength)
  if (file.length < 16 || view.getUint32(0, true) !== MAGIC || view.getUint32(4, true) !== 3) throw wrong('it is not one')
  const size = view.getUint32(8, true)
  if (size > HEAD_LIMIT || 12 + size >= file.length) throw wrong('its head has no end')

  const head = [...fields(file.slice(12, 12 + size))]
  const signed = head.findLast(([field]) => field === 10000)?.[1]
  const name = signed && [...fields(signed)].findLast(([field]) => field === 1)?.[1]
  if (name?.length !== 16) throw wrong('it has no name')

  // What is signed are a few words, the name, and all files after them. The words go to where the head was, so that nothing
  // of this size has to be copied.
  const start = new TextEncoder().encode('CRX3 SignedData\0')
  const at = 12 + size - signed.length - 4 - start.length
  if (at < 0) throw wrong('it is not signed')
  const message = file.subarray(at)
  message.set(start)
  view.setUint32(at + start.length, signed.length, true)
  message.set(signed, start.length + 4)

  const storeKeys = [STORE_KEY, forTests('key')].filter(Boolean)
  let byMaker = false
  let byStore = false
  for (const [field, proof] of head) {
    if (!(field in KINDS)) continue
    const { 1: key, 2: signature } = Object.fromEntries(fields(proof))
    if (!key || !signature) throw wrong('a signature is empty')
    const { key: kind, use, form } = KINDS[field]
    const known = await crypto.subtle.importKey('spki', key, kind, false, ['verify'])
    if (!(await crypto.subtle.verify(use, known, form(signature), message))) throw wrong('a signature does not fit')
    const hash = hex(await crypto.subtle.digest('SHA-256', key))
    byMaker ||= hash.startsWith(hex(name))
    byStore ||= field === ECDSA && storeKeys.includes(hash)
  }
  if (!byMaker) throw wrong('its maker did not sign it')
  if (!byStore) throw wrong('the store did not sign it')
  return idOf(letters(name))
}

/** Whether a file is such a package at all. Its proof is another question. */
function isPackage(file) {
  const stream = Cc['@mozilla.org/network/file-input-stream;1'].createInstance(Ci.nsIFileInputStream)
  stream.init(file, -1, -1, 0)
  try {
    const reader = Cc['@mozilla.org/binaryinputstream;1'].createInstance(Ci.nsIBinaryInputStream)
    reader.setInputStream(stream)
    return file.fileSize > 4 && reader.readBytes(4) === 'Cr24'
  } finally {
    stream.close()
  }
}

/** The engine calls this for every package that has a name of the store, before it takes one in. A signature never grows old,
 * so a website could offer a version that the store has taken back long ago. That is why a package comes in only when
 * somebody has asked for it there (webstore.sys.mjs), or in the place of one that is here and not newer. The engine may read
 * its own files again, but not those that a program has put beside them. Anything else throws. */
function admit({ id, version }, { file, isWanted, prove }, folder, before) {
  if (!prove) throw wrong(`${id} is not from there`)
  const { sideLoadedAddons } = lazy.XPIExports.XPIInternal.XPIStates
  const isNext = () => before.id === id && Services.vc.compare(before.version, version) <= 0
  const isOwn = () => folder.dir?.contains(file) && folder.has(id) && !sideLoadedAddons.has(id)
  if (before ? isNext() : (isWanted ?? isOwn())) return
  throw Object.assign(wrong(`nobody has asked for ${id}`), { why: lazy.AddonManager.ERROR_SIGNEDSTATE_REQUIRED })
}

/* ---- What the store is asked. Only the name of the extension, never which version is here or who asks. */

/** The engine would tell with every file that it fetches which browser this is, and the languages of the person. */
function keepQuiet(id, channel) {
  if (!isStoreId(id)) return
  channel.QueryInterface(Ci.nsIHttpChannel)
  channel.setRequestHeader('User-Agent', 'Mozilla/5.0', false)
  channel.setRequestHeader('Accept-Language', 'en', false)
}

const ask = (name, response) => `${forTests('address') || ADDRESS}?response=${response}&acceptformat=crx3&prodversion=${CHROME}&x=${encodeURIComponent(`id=${name}&uc`)}`

/** The newest package itself. */
const packageAddress = name => ask(name, 'redirect')
/** What the newest version is, and the marks of the store. */
const updateAddress = id => ask(nameOf(id), 'updatecheck')

/** Bad extensions get marks in the same answer. Chrome turns extensions off by these as well. */
function markIn(check) {
  const has = name => check.getAttribute(name) === 'true'
  if (has('_malware')) return 'harmful'
  return has('_policy_violation') || has('_potentially_uws') ? 'doubtful' : null
}

/** The answer about one extension, in the words in which the engine describes new versions. No new version is what the
 * store also says about one that it no longer offers, so nothing can be read into that. */
function readUpdates(id, text) {
  const answer = new DOMParser().parseFromString(text, 'text/xml')
  const app = [...answer.getElementsByTagName('app')].find(one => one.getAttribute('appid') === nameOf(id))
  const check = app?.getElementsByTagName('updatecheck')[0]
  if (!check || app.getAttribute('status') !== 'ok') throw wrong(`the store does not know ${id}`)
  const mark = markIn(check)
  setMark(id, mark)
  const [version, address, hash] = ['version', 'codebase', 'hash_sha256'].map(name => check.getAttribute(name))
  // Nobody needs a newer version of something harmful.
  if (mark === 'harmful' || check.getAttribute('status') !== 'ok' || !version || !address || !hash) return []
  return [
    {
      id,
      version,
      updateURL: address,
      updateHash: `sha256:${hash}`,
      strictCompatibility: false,
      targetApplications: [{ id: 'toolkit@mozilla.org', minVersion: '0', maxVersion: '*' }],
    },
  ]
}

/* ---- What the store thinks of those that are here, until it says something else. The engine's own list is Mozilla's and
 * does not know them. */

const MARKS = 'custom.webstore.marks'
const marks = () => {
  try {
    return JSON.parse(Services.prefs.getStringPref(MARKS, '{}'))
  } catch {
    return {}
  }
}

/** For one that is not here any more, and for one with nothing against it. */
function forget(id) {
  const { [id]: gone, ...others } = marks()
  if (gone) Services.prefs.setStringPref(MARKS, JSON.stringify(others))
}

/** Writes it down and lets the engine look again, which turns the extension off or sets it free. */
async function setMark(id, mark) {
  if (mark) Services.prefs.setStringPref(MARKS, JSON.stringify({ ...marks(), [id]: mark }))
  else forget(id)
  await (await lazy.AddonManager.getAddonByID(id))?.updateBlocklistState()
}

/** In the shape of the engine's list. What is harmful is turned off and stays off. What is doubtful is turned off once. */
function blockedBy(id) {
  const mark = marks()[id]
  const { STATE_BLOCKED, STATE_SOFTBLOCKED } = Ci.nsIBlocklistService
  return mark ? { state: mark === 'harmful' ? STATE_BLOCKED : STATE_SOFTBLOCKED, url: null } : null
}

export const WebstorePackage = { NAME, admit, blockedBy, forTests, forget, idOf, isPackage, isStoreId, keepQuiet, nameOf, packageAddress, prove, readUpdates, updateAddress }
