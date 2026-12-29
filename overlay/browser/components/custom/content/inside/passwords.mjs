/* Reads what other password programs write when somebody takes their things out of them: 1Password a zip file of its own (.1pux), and Bitwarden
 * a list or a zip file with that list and the files. Some people have thousands of things and many files beside them, so it works beside the
 * browser. What comes back are things for the locked file, as its program takes them (Coming in keys/src/vault.rs). */

import { must } from './limits.mjs'
import { filesInZip } from './zip.mjs'

const MEGABYTE = 2 ** 20
/** Nobody has more than this. */
const MOST = { words: 256 * MEGABYTE, things: 50_000, fields: 500 }
/** The locked file is written as a whole with each change, and older ones stay beside it. So films and the like stay where they are. */
const LARGEST = { file: 8 * MEGABYTE, all: 32 * MEGABYTE }

const words = new TextDecoder()

async function bytesOf(file, most) {
  must(file.size <= most)
  const parts = []
  let length = 0
  for await (const part of await file.open()) {
    length += part.length
    must(length <= most)
    parts.push(part)
  }
  const all = new Uint8Array(length)
  let at = 0
  for (const part of parts) {
    all.set(part, at)
    at += part.length
  }
  return all
}

const listIn = value => (Array.isArray(value) ? value : [])
const isText = value => typeof value === 'string' && value.trim() !== ''

/* ---- One thing */

/** These names mean something in the file, and a field that somebody has made may not take their place. */
const TAKEN = /^(URL|KP2A_URL.*|KPEX_PASSKEY_.*|otp)$/i

/** One of them as it grows. `put` gives a field a name that nothing else has, and `own` is for those with a meaning. */
function newThing(kind, title) {
  const fields = new Map([['Title', { value: isText(title) ? title.trim() : '', isSecret: false }]])
  const thing = { sites: [], tags: [], files: [], earlier: [], ours: { kind } }
  const own = (name, value, isSecret = false) => {
    if (!isText(value) || fields.get(name)?.value) return !isText(value)
    fields.set(name, { value, isSecret })
    return true
  }
  function put(name, value, isSecret = false) {
    if (!isText(value)) return
    must(fields.size < MOST.fields)
    const wanted = isText(name) ? name.trim() : '?'
    for (let count = TAKEN.test(wanted) ? 2 : 1; ; count++) {
      const free = count === 1 ? wanted : `${wanted} ${count}`
      if (own(free, value, isSecret) || fields.get(free).value === value) return
    }
  }
  return {
    own,
    put,
    /** With a meaning if nothing has it yet, and by its own name otherwise. */
    either: (name, label, value, isSecret) => own(name, value, isSecret) || fields.get(name).value === value || put(label || name, value, isSecret),
    site: address => isText(address) && !thing.sites.includes(address.trim()) && thing.sites.push(address.trim()),
    tag: tag => isText(tag) && !thing.tags.includes(tag.trim()) && thing.tags.push(tag.trim()),
    before: (when, password) => isText(password) && when > 0 && thing.earlier.push([Math.floor(when), password]),
    times: (created, changed) => Object.assign(thing, { created: Math.floor(created) || null, changed: Math.floor(changed) || null }),
    has: name => Boolean(fields.get(name)?.value),
    file: (name, bytes) => thing.files.push([name, bytes.toBase64()]),
    kind: value => (thing.ours.kind = value),
    star: () => (thing.ours.isStar = true),
    end: () => ({ ...thing, fields: Object.fromEntries(fields) }),
  }
}

/** Files that stay behind are named. */
function newFiles() {
  const left = []
  let taken = 0
  return {
    left,
    async bring(thing, name, file) {
      const called = isText(name) ? name : 'file'
      if (!file || file.size > LARGEST.file || taken + file.size > LARGEST.all) return left.push(called)
      taken += file.size
      return thing.file(called, await bytesOf(file, LARGEST.file))
    },
  }
}

const lines = (label, key) => `-----BEGIN ${label}-----\n${key.replace(/(.{64})(?=.)/g, '$1\n')}\n-----END ${label}-----\n`

/** Under the name that programs for such keys expect. */
const nameOfKey = kind => `id_${/^(ed25519|rsa|ecdsa)/.exec(String(kind).toLowerCase().replace(/^ssh-/, ''))?.[1] ?? 'key'}`
const fileOf = text => new TextEncoder().encode(text.endsWith('\n') ? text : `${text}\n`)

/* ---- 1Password. What the numbers of its categories and the fields inside of them mean is not written down anywhere by its makers, except that
 * each field holds one value with the name of its kind. */

const KINDS = { '001': 'login', '002': 'card', '003': 'note', '004': 'address', '005': 'login', 114: 'ssh' }
/** Its own names for the fields of a card. */
const OF_CARD = { cardholder: 'UserName', ccnum: 'Number', expiry: 'Expiry', cvv: 'CVV', pin: 'PIN' }
/** And those of a person. The name comes in parts. */
const OF_PERSON = { company: 'Organization', defphone: 'Phone', cellphone: 'Phone', homephone: 'Phone', busphone: 'Phone', email: 'Email' }
const NAMES = ['firstname', 'initial', 'lastname']
/** Servers, databases and the like also have these. */
const OF_OTHERS = { username: 'UserName', password: 'Password', credential: 'Password' }
const SECRET = ['concealed', 'totp', 'creditCardNumber']
/** What somebody had written into the page beside the name and the password, by the letter for its kind: no buttons and nothing to tick. */
const TYPED = ['T', 'P', 'E', 'N', 'U', 'TEL', 'A']

const two = number => String(number).padStart(2, '0')
const READ = {
  date: seconds => new Date(seconds * 1000).toISOString().slice(0, 10),
  monthYear: number => `${two(number % 100)}/${two(Math.floor(number / 100) % 100)}`,
  address: ({ street, city, state, zip, country }) => [street, city, state, zip, country].filter(isText).join(', '),
  email: one => one.email_address ?? one,
}

function valueOf(kind, content) {
  const read = READ[kind]
  const value = read && content ? read(content) : content
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return typeof value === 'object' && value ? JSON.stringify(value) : value
}

/** The first address of a person gets fields that a form can use, and any other one stays a line of words. */
function putPlace(thing, label, content) {
  const { street, city, state, zip, country } = content
  if (['Street', 'City', 'PostalCode'].some(thing.has)) return thing.put(label, READ.address(content))
  thing.own('Street', street)
  thing.own('City', city)
  thing.own('State', state)
  thing.own('PostalCode', zip)
  return thing.own('Country', isText(country) ? country.toUpperCase() : country)
}

async function fromOnePassword(item, { vault, files, stored, left }) {
  const [details, overview] = [item.details ?? {}, item.overview ?? {}]
  const kind = KINDS[item.categoryUuid]
  const thing = newThing(kind ?? 'note', overview.title)
  for (const { designation, fieldType, name, value } of listIn(details.loginFields)) {
    if (designation === 'username') thing.either('UserName', name, value)
    else if (designation === 'password') thing.either('Password', name, value, true)
    else if (TYPED.includes(fieldType)) thing.put(name, value, fieldType === 'P')
  }
  thing.own('Password', details.password, true)
  const documents = [details.documentAttributes].filter(Boolean)
  const name = []
  for (const { title: section, fields } of listIn(details.sections)) {
    for (const { id, title, value } of listIn(fields)) {
      const [[type, content] = []] = Object.entries(value ?? {})
      if (content === null || content === undefined || content === '') continue
      const label = title || section || id
      const isSecret = SECRET.includes(type)
      const meaning = ({ card: OF_CARD, address: OF_PERSON }[kind] ?? (kind ? {} : OF_OTHERS))[id]
      if (type === 'file') documents.push(content)
      else if (kind === 'address' && NAMES.includes(id)) name[NAMES.indexOf(id)] = valueOf(type, content)
      else if (kind === 'address' && type === 'address') putPlace(thing, label, content)
      else if (type === 'reference') left.links++
      else if (type === 'totp') thing.either('otp', label, valueOf(type, content), true)
      else if (type === 'sshKey') {
        const { privateKey, metadata = {} } = content
        if (isText(privateKey)) thing.file(nameOfKey(metadata.keyType), fileOf(privateKey))
        thing.put('Public key', metadata.publicKey)
        thing.put('Fingerprint', metadata.fingerprint)
      } else if (type === 'url' && !kind) thing.site(content)
      else if (meaning) thing.either(meaning, label, valueOf(type, content), isSecret || ['Password', 'CVV', 'PIN'].includes(meaning))
      else thing.put(label, valueOf(type, content), isSecret)
    }
  }
  thing.own('UserName', name.filter(isText).join(' '))
  // Whatever one signs in to is found among the pages and programs, whichever category it had there.
  if (!kind && thing.has('Password')) thing.kind('login')
  thing.own('Notes', details.notesPlain)
  for (const { url } of [...listIn(overview.urls), { url: overview.url }]) thing.site(url)
  for (const tag of listIn(overview.tags)) thing.tag(tag)
  if (item.favIndex > 0) thing.star()
  if (vault) thing.tag(vault)
  for (const { time, value } of listIn(details.passwordHistory)) thing.before(time, value)
  thing.times(item.createdAt, item.updatedAt)
  for (const { documentId, fileName } of documents) await files.bring(thing, fileName, stored.get(documentId))
  return thing.end()
}

const FILE = /^files\/([a-z0-9]+)__/i

async function readOnePassword(all) {
  const data = JSON.parse(words.decode(await bytesOf(all.find(({ name }) => name === 'export.data'), MOST.words)))
  const stored = new Map(all.flatMap(file => (FILE.test(file.name) ? [[FILE.exec(file.name)[1], file]] : [])))
  const vaults = listIn(data.accounts).flatMap(({ vaults: some }) => listIn(some))
  const files = newFiles()
  const left = { links: 0 }
  const [things, aside] = [[], []]
  for (const { attrs, items } of vaults) {
    for (const item of listIn(items)) {
      must(things.length + aside.length < MOST.things)
      const thing = await fromOnePassword(item, { vault: vaults.length > 1 ? attrs?.name : null, files, stored, left })
      // Whatever somebody has put away there would be offered among the others here.
      const place = ['active', undefined].includes(item.state) ? things : aside
      place.push(thing)
    }
  }
  return { from: 'onepassword', things, aside, left: { ...left, files: files.left } }
}

/* ---- Bitwarden, and whatever else writes the same list */

const [LOGIN, NOTE, CARD, PERSON, KEY] = [1, 2, 3, 4, 5]
const OF_BITWARDEN = { [LOGIN]: 'login', [NOTE]: 'note', [CARD]: 'card', [PERSON]: 'address', [KEY]: 'ssh' }
/** Those of its parts of a person that forms know. All others show under a name that somebody can read. */
const OF_IDENTITY = { company: 'Organization', city: 'City', state: 'State', postalCode: 'PostalCode', country: 'Country', phone: 'Phone', email: 'Email' }
/** Of a field that somebody has made: one that is hidden, and one that only leads to another one. */
const [HIDDEN, LINKED] = [1, 3]

const secondsOf = date => Date.parse(date ?? '') / 1000
const fromLetters = text => Uint8Array.fromBase64(text, { alphabet: 'base64url' })
const toLetters = bytes => bytes.toBase64({ alphabet: 'base64url', omitPadding: true })

/** A key with which somebody signs in without a password, as KeePassXC writes it. */
function putPasskey(thing, { credentialId, keyValue, rpId, userHandle, userName }) {
  const id = /^b64\./.test(credentialId) ? fromLetters(credentialId.slice(4)) : Uint8Array.fromHex(credentialId.replaceAll('-', ''))
  thing.own('KPEX_PASSKEY_CREDENTIAL_ID', toLetters(id), true)
  thing.own('KPEX_PASSKEY_PRIVATE_KEY_PEM', lines('PRIVATE KEY', fromLetters(keyValue).toBase64()), true)
  thing.own('KPEX_PASSKEY_RELYING_PARTY', rpId)
  thing.own('KPEX_PASSKEY_USERNAME', userName)
  thing.own('KPEX_PASSKEY_USER_HANDLE', userHandle, true)
}

async function fromBitwarden(item, { folders, files, stored, labels, left }) {
  const thing = newThing(OF_BITWARDEN[item.type] ?? 'note', item.name)
  const { login, card, identity, sshKey } = item
  if (login) {
    thing.own('UserName', login.username)
    thing.own('Password', login.password, true)
    thing.own('otp', login.totp, true)
    for (const { uri } of listIn(login.uris)) thing.site(uri)
    for (const passkey of listIn(login.fido2Credentials)) {
      try {
        putPasskey(thing, passkey)
      } catch {
        left.passkeys++
      }
    }
  }
  if (card) {
    const { cardholderName, brand, number, expMonth, expYear, code } = card
    thing.own('UserName', cardholderName)
    thing.own('Number', number, true)
    if (expMonth && expYear) thing.own('Expiry', `${two(expMonth)}/${two(expYear % 100)}`)
    thing.own('CVV', code, true)
    thing.put(labels.brand, brand)
  }
  if (identity) {
    const { firstName, middleName, lastName, address1, address2, address3, ...rest } = identity
    thing.own('UserName', [firstName, middleName, lastName].filter(isText).join(' '))
    thing.own('Street', [address1, address2, address3].filter(isText).join('\n'))
    for (const [name, value] of Object.entries(rest)) {
      if (name in OF_IDENTITY) thing.own(OF_IDENTITY[name], value)
      else thing.put(labels[name] ?? name, value, ['ssn', 'passportNumber', 'licenseNumber'].includes(name))
    }
  }
  if (sshKey) {
    if (isText(sshKey.privateKey)) thing.file(nameOfKey(sshKey.publicKey), fileOf(sshKey.privateKey))
    thing.put('Public key', sshKey.publicKey)
    thing.put('Fingerprint', sshKey.keyFingerprint)
  }
  for (const { name, value, type } of listIn(item.fields)) if (type !== LINKED) thing.put(name, typeof value === 'boolean' ? String(value) : value, type === HIDDEN)
  thing.own('Notes', item.notes)
  if (item.favorite) thing.star()
  for (const id of [item.folderId, ...listIn(item.collectionIds)]) thing.tag(folders.get(id))
  for (const { lastUsedDate, password } of listIn(item.passwordHistory)) thing.before(secondsOf(lastUsedDate), password)
  thing.times(secondsOf(item.creationDate), secondsOf(item.revisionDate))
  for (const file of stored.get(item.id) ?? []) await files.bring(thing, file.name.split('/').at(-1), file)
  return thing.end()
}

async function readBitwarden(data, all, labels) {
  if (data.encrypted) return { from: 'locked' }
  const folders = new Map([...listIn(data.folders), ...listIn(data.collections)].map(({ id, name }) => [id, name]))
  // Beside the list lies a folder for each thing that has files.
  const stored = Map.groupBy(all.filter(({ name }) => /^attachments\/[^/]+\/[^/]+$/.test(name)), ({ name }) => name.split('/')[1])
  const files = newFiles()
  const left = { passkeys: 0 }
  const [things, aside] = [[], []]
  must(data.items.length <= MOST.things)
  for (const item of data.items) {
    const thing = await fromBitwarden(item, { folders, files, stored, labels, left })
    const place = item.deletedDate || item.archivedDate ? aside : things
    place.push(thing)
  }
  return { from: 'bitwarden', things, aside, left: { ...left, files: files.left } }
}

/* ---- Which one it is */

const isList = data => Array.isArray(data?.items) || data?.encrypted === true

async function read(path, labels) {
  const { size } = await IOUtils.stat(path)
  const source = { size, read: (offset, maxBytes) => IOUtils.read(path, { offset, maxBytes }) }
  const [first, second] = await source.read(0, 2)
  if (first !== 0x50 || second !== 0x4b) {
    must(size <= MOST.words)
    const data = JSON.parse(words.decode(await source.read(0, size)))
    return isList(data) ? readBitwarden(data, [], labels) : null
  }
  const all = await filesInZip(source)
  if (all.some(({ name }) => name === 'export.data')) return readOnePassword(all)
  const list = all.find(({ name }) => /^[^/]+\.json$/i.test(name))
  const data = list && JSON.parse(words.decode(await bytesOf(list, MOST.words)))
  return isList(data) ? readBitwarden(data, all, labels) : null
}

onmessage = ({ data: { path, labels } }) => read(path, labels).then(found => postMessage({ found }), error => postMessage({ failed: String(error) }))
