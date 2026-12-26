/* What somebody brings into the locked file out of another password program: the files that 1Password and Bitwarden write (inside/passwords.mjs),
 * a table from any other one (password-file.sys.mjs), and a file of KeePass, which its own program reads (keys/src/desk.rs). */

import { ask, items, open } from './vault.sys.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { thingsInTable: 'resource://custom/password-file.sys.mjs' })

const isGreek = () => Services.locale.appLocaleAsBCP47.startsWith('el')

/** The parts of a person and of a card have no names in the list of Bitwarden that somebody would like to read. */
const LABELS = {
  el: { brand: 'Είδος κάρτας', title: 'Προσφώνηση', firstName: 'Όνομα', middleName: 'Μεσαίο όνομα', lastName: 'Επώνυμο', address1: 'Διεύθυνση', address2: 'Διεύθυνση 2', address3: 'Διεύθυνση 3', city: 'Πόλη', state: 'Νομός', postalCode: 'Ταχυδρομικός κώδικας', country: 'Χώρα', company: 'Εταιρεία', email: 'Email', phone: 'Τηλέφωνο', ssn: 'ΑΜΚΑ', username: 'Όνομα χρήστη', passportNumber: 'Αριθμός διαβατηρίου', licenseNumber: 'Αριθμός διπλώματος' },
  en: { brand: 'Kind of card', title: 'Form of address', firstName: 'First name', middleName: 'Middle name', lastName: 'Last name', address1: 'Address', address2: 'Address 2', address3: 'Address 3', city: 'City', state: 'State', postalCode: 'Postal code', country: 'Country', company: 'Company', email: 'Email', phone: 'Telephone', ssn: 'Social security number', username: 'User name', passportNumber: 'Passport number', licenseNumber: 'Licence number' },
}

const MEGABYTE = 2 ** 20
/** No program writes a table that is larger. */
const LARGEST_TABLE = 64 * MEGABYTE

/** The two numbers with which each file of KeePass begins. */
const KEEPASS = [0x9aa2d903, 0xb54bfb67]

function readBeside(path) {
  const worker = new ChromeWorker('chrome://custom/content/inside/passwords.mjs', { type: 'module' })
  const { promise, resolve, reject } = Promise.withResolvers()
  worker.onmessage = ({ data: { found, failed } }) => (failed ? reject(new Error(failed)) : resolve(found))
  worker.onerror = event => {
    event.preventDefault()
    reject(new Error(event.message))
  }
  worker.postMessage({ path, labels: LABELS[isGreek() ? 'el' : 'en'] })
  return promise.finally(() => worker.terminate())
}

/** What is in the file at `path`: { from, things, aside, left }. `aside` are those that somebody had put away there, and `left` says what cannot
 * come: the names of `files` that are too large, how many `links` from one thing to another, `passkeys` that cannot be read, and rows `without`
 * anything in them. One from `keepass` needs its password first, and one that is `locked` can be read by nobody but its own program: then there
 * is only `from`. Gives back null when it is something else, and throws when it cannot be read. */
export async function thingsInFile(path) {
  const { size } = await IOUtils.stat(path)
  const first = await IOUtils.read(path, { maxBytes: 200 })
  const view = new DataView(first.buffer, first.byteOffset, first.byteLength)
  if (size >= 8 && KEEPASS.every((number, at) => view.getUint32(at * 4, true) === number)) return { from: 'keepass' }
  if (/^(PK\x03\x04|(\xef\xbb\xbf)?\s*\{)/.test(String.fromCharCode(...first))) return readBeside(path)
  if (size > LARGEST_TABLE) return null
  const bytes = await IOUtils.read(path)
  const way = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8'
  return lazy.thingsInTable(new TextDecoder(way, { fatal: true }).decode(bytes))
}

/** How many of each kind these are. */
async function countKinds(ids) {
  const which = new Set(ids)
  const counts = {}
  for (const { id, kind } of await items()) if (which.has(id)) counts[kind] = (counts[kind] ?? 0) + 1
  return counts
}

const resultOf = async ({ added, more, same }) => ({ added, more, same, kinds: await countKinds(added) })

/** So many letters go to the program at once. All of it in one piece could be more than it takes. */
const AT_ONCE = 24 * MEGABYTE

function* partsOf(things) {
  let part = []
  let length = 0
  for (const thing of things) {
    const more = JSON.stringify(thing).length
    if (part.length && length + more > AT_ONCE) {
      yield part
      part = []
      length = 0
    }
    part.push(thing)
    length += more
  }
  yield part
}

/** Puts them into the locked file, which has to be open. Gives back { added, more, same, kinds }: the numbers of those that are new, how many that
 * were here have got something more, how many were here as they are, and how many of each kind are new. */
export async function takeIn(things) {
  const all = { added: [], more: 0, same: 0 }
  for (const part of partsOf(things)) {
    const { added, more, same } = await ask('takeIn', { all: part })
    all.added.push(...added)
    all.more += more
    all.same += same
  }
  return resultOf(all)
}

/** The same with a file of KeePass. Its folders and older passwords come along. */
export const bringKeepass = async (file, password, keyFile) => resultOf(await ask('bring', { file, password, keyFile }))

/** Whatever was new goes again. Gives back how many went: somebody can have deleted some since. */
export const putBack = added => ask('erase', { ids: added })

export { open }
