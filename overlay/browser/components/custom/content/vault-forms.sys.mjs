/* Cards and addresses for the forms of pages, out of the locked file (vault.sys.mjs). The engine goes on finding the fields, showing its list and asking
 * whether to keep what somebody has typed. It only gets and puts these things here, beside what still lies in its own store: the addresses that an
 * account at Mozilla carries stay there. A page hears nothing of ours but that there is something for its field, until somebody has chosen it
 * (offers.sys.mjs). */

import { FORMS, isOurs, offer, PREFIX, pressed } from './offers.sys.mjs'
import { ask, CHANGED, isOn, isOpen, open, state } from './vault.sys.mjs'
import { BIN, noteUse, usedOf } from './vault-logins.sys.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  AddressRecord: 'resource://gre/modules/shared/AddressRecord.sys.mjs',
  CreditCard: 'resource://gre/modules/CreditCard.sys.mjs',
  CreditCardRecord: 'resource://gre/modules/shared/CreditCardRecord.sys.mjs',
  FormAutofillParent: 'resource://autofill/FormAutofillParent.sys.mjs',
  FormAutofillSection: 'resource://gre/modules/shared/FormAutofillSection.sys.mjs',
  FormAutofillStatus: 'resource://autofill/FormAutofillParent.sys.mjs',
  FormAutofillUtils: 'resource://gre/modules/shared/FormAutofillUtils.sys.mjs',
  formAutofillStorage: 'resource://autofill/FormAutofillStorage.sys.mjs',
  hasAccount: 'resource://custom/account.sys.mjs',
  isWanted: 'resource://custom/account.sys.mjs',
  OSKeyStore: 'resource://gre/modules/OSKeyStore.sys.mjs',
})

const { obs, prefs } = Services

/** The engine's name for each part of an address, and how it is called in the file (keys/src/vault.rs). */
const PLACE = {
  name: 'UserName',
  organization: 'Organization',
  'street-address': 'Street',
  'address-level3': 'District',
  'address-level2': 'City',
  'address-level1': 'State',
  'postal-code': 'PostalCode',
  country: 'Country',
  tel: 'Phone',
  email: 'Email',
}

const idOf = guid => (isOurs(guid) ? guid.slice(PREFIX.length) : null)

const plain = value => ({ value: String(value ?? ''), isSecret: false })
const secret = value => ({ value: String(value ?? ''), isSecret: true })
const two = number => String(number).padStart(2, '0')

/* ---- From the file to the engine */

function timesOf(id, changed) {
  const [times, last] = usedOf(id) ?? [0, 0]
  return { timeCreated: changed * 1000, timeLastModified: changed * 1000, timeLastUsed: last, timesUsed: times }
}

function cardRecord({ id, title, user, expiry, kind, last, length, hasCode, changed }) {
  const { month, year } = lazy.CreditCard.normalizeExpiration({ expirationString: expiry })
  const record = {
    guid: PREFIX + id,
    ...timesOf(id, changed),
    'cc-name': user,
    'cc-number': '*'.repeat(length - 4) + last,
    'cc-type': kind ?? '',
    ...(month && year && { 'cc-exp-month': month, 'cc-exp-year': year }),
    // Only a sign that there are some.
    ...(hasCode && { 'cc-csc': '***' }),
    title,
  }
  lazy.CreditCardRecord.computeFields(record)
  return record
}

function addressRecord({ id, title, fields, changed }, normalize) {
  const record = Object.fromEntries(Object.entries(PLACE).flatMap(([name, ours]) => (fields[ours] ? [[name, fields[ours]]] : [])))
  try {
    // Another program can have written the country as a word, or a telephone number in any way.
    const uniform = normalize(record)
    lazy.AddressRecord.computeFields(uniform)
    return { ...uniform, guid: PREFIX + id, ...timesOf(id, changed), title }
  } catch {
    // There is nothing in it that a form could use.
    return null
  }
}

/** As the engine writes them down itself. An address that names no country gets none from it: only the person knows it. */
function uniform(old, given, ...how) {
  const record = { ...given }
  old._normalizeRecord(record, ...how)
  if (!given.country && !given['country-name']) delete record.country
  return record
}

/* ---- And back */

const KINDS = { amex: 'American Express', cartebancaire: 'Cartes Bancaires', diners: 'Diners Club', discover: 'Discover', jcb: 'JCB', mastercard: 'Mastercard', mir: 'Mir', unionpay: 'UnionPay', visa: 'Visa' }

const expiryOf = ({ 'cc-exp-month': month, 'cc-exp-year': year }) => (month && year ? `${two(month)}/${two(year % 100)}` : '')

const OF_CARD = {
  UserName: card => plain(card['cc-name']),
  Number: card => secret(card['cc-number']),
  Expiry: card => plain(expiryOf(card)),
}
/** Only what there is something to say about: what another program or somebody has written stays. */
const known = fields => Object.fromEntries(Object.entries(fields).filter(([, { value }]) => value))
const cardFields = card => known(Object.fromEntries(Object.entries(OF_CARD).map(([name, valueOf]) => [name, valueOf(card)])))
const addressFields = address => known(Object.fromEntries(Object.entries(PLACE).map(([name, ours]) => [ours, plain(address[name])])))

const cardTitle = card => `${KINDS[lazy.CreditCard.getType(card['cc-number'])] ?? ''} ${card['cc-number'].slice(-4)}`.trim()
const addressTitle = address => (address['street-address'] ?? '').split('\n')[0] || address['address-level2'] || address.name || address.email || address.tel || ''

/** One in which all of this stands already. */
async function sameAddress(record) {
  const wanted = Object.entries(addressFields(record))
  return (await ask('addresses')).find(({ fields }) => wanted.every(([name, { value }]) => fields[name] === value))?.id ?? null
}

/* ---- What the engine asks */

/** Names of fields for which there is something, also while the file is locked: then a line for opening it comes there, and nowhere else. */
const NAMES = 'custom.vault.forms'
const INNER = ['guid', 'title', 'timeCreated', 'timeLastModified', 'timeLastUsed', 'timesUsed']

const wasThere = kind => {
  try {
    return JSON.parse(prefs.getStringPref(NAMES, '{}'))[kind] ?? []
  } catch {
    return []
  }
}

/** One of the two kinds: what lies in the file, as records of the engine. It is asked for once after each change. */
class Ours {
  #records = null

  constructor({ kind, old, read, like, fieldsOf, titleOf }) {
    Object.assign(this, { kind, old, read, like, fieldsOf, titleOf })
  }

  forget() {
    this.#records = null
  }

  /** While it is locked there are none. */
  async all() {
    if (!isOpen()) return []
    const mine = (this.#records ??= this.read(record => uniform(this.old, record)))
    const records = await mine.catch(error => {
      if (this.#records === mine) this.#records = null
      if (error.wrong === 'locked') return []
      throw error
    })
    // Whoever asks may change them.
    return records.map(record => ({ ...record }))
  }

  /** Which fields of a form somebody could fill in with these. */
  async names() {
    if (!isOpen()) return wasThere(this.kind)
    const names = [...new Set((await this.all()).flatMap(record => Object.keys(record).filter(name => record[name] && !INNER.includes(name))))]
    if (names.join() !== wasThere(this.kind).join()) prefs.setStringPref(NAMES, JSON.stringify({ ...JSON.parse(prefs.getStringPref(NAMES, '{}')), [this.kind]: names }))
    return names
  }

  /** Somebody has said that it shall be kept, and can still leave the file locked. Then the window says that it was not (vault.mjs). */
  async #kept(work) {
    try {
      if (!(await open())) throw new Error('The passwords are locked')
      return await work()
    } catch (error) {
      const again = async () => {
        if (!(await open())) throw error
        return work()
      }
      obs.notifyObservers({ wrappedJSObject: { kind: this.kind, again } }, UNKEPT)
      throw error
    }
  }

  add(given) {
    const record = uniform(this.old, given)
    this.old._validateFields?.(record)
    return this.#kept(async () => {
      // While it was locked nobody could know that this one is there already.
      const same = await this.like(record)
      if (same) return this.#write(same, record)
      const [id] = await ask('add', { all: [{ fields: { Title: plain(this.titleOf(record)), ...this.fieldsOf(record) }, ours: { kind: this.kind } }] })
      return PREFIX + id
    })
  }

  update(guid, given) {
    const record = uniform(this.old, given, true)
    return this.#kept(() => this.#write(idOf(guid), record))
  }

  async #write(id, record) {
    if (!(await ask('change', { all: [[id, { fields: this.fieldsOf(record) }]] }))) throw new Error('No matching record.')
    return PREFIX + id
  }

  async remove(guid) {
    await ask('remove', { ids: [idOf(guid)], bin: BIN() })
  }
}

/** Somebody hears of what was not kept, with a way to try it once more. */
export const UNKEPT = 'custom-vault-unkept'

/** The engine's own store with ours beside it. Whatever the account at Mozilla asks for concerns only its own. */
function beside(old, ours) {
  return Object.assign(Object.create(old), {
    ours,
    async getAll(options = {}) {
      const theirs = await old.getAll(options)
      return options.rawData || options.includeDeleted ? theirs : [...(await ours.all()), ...theirs]
    },
    get: async (guid, options) => (idOf(guid) ? ((await ours.all()).find(record => record.guid === guid) ?? null) : old.get(guid, options)),
    add: (record, options = {}) => (options.sourceSync ? old.add(record, options) : ours.add(record)),
    update: (guid, record, ...more) => (idOf(guid) ? ours.update(guid, record) : old.update(guid, record, ...more)),
    remove: (guid, options) => (idOf(guid) ? ours.remove(guid) : old.remove(guid, options)),
    notifyUsed: guid => (idOf(guid) ? noteUse(idOf(guid)) : old.notifyUsed(guid)),
    isEmpty: options => old.isEmpty(options) && !wasThere(ours.kind).length,
    getSavedFieldNames: async () => new Set([...(await old.getSavedFieldNames()), ...(await ours.names())]),
    /** Two cards with the same number are one. */
    async *getDuplicateRecords(record) {
      const id = isOpen() && record['cc-number'] ? await ours.like(record) : null
      const same = id && (await ours.all()).find(({ guid }) => guid === PREFIX + id)
      if (same) yield same
      yield* old.getDuplicateRecords(record)
    },
  })
}

let kinds = null

function begin() {
  const { formAutofillStorage: storage } = lazy
  const [creditCards, addresses] = [storage.getCreditCards(), storage.getAddresses()]
  kinds = {
    creditCards: beside(
      creditCards,
      new Ours({ kind: 'card', old: creditCards, read: async () => (await ask('cards')).map(cardRecord), like: async record => (await ask('cardWith', { number: String(record['cc-number']) }))[0], fieldsOf: cardFields, titleOf: cardTitle }),
    ),
    addresses: beside(
      addresses,
      new Ours({ kind: 'address', old: addresses, read: async normalize => (await ask('addresses')).map(one => addressRecord(one, normalize)).filter(Boolean), like: sameAddress, fieldsOf: addressFields, titleOf: addressTitle }),
    ),
  }
  Object.assign(storage, { getCreditCards: () => kinds.creditCards, getAddresses: () => kinds.addresses })
}

/* ---- What happens at a field of a page */

/** The whole number, and whatever stands on its back, for a card that somebody has just chosen. */
async function whole(profile, id) {
  const { Number: number, CVV: code } = await ask('fields', { id })
  return { ...profile, 'cc-number': number.value.replace(/\D/g, ''), ...(code?.value && { 'cc-csc': code.value }) }
}

/** All that the page's side hears of one before that. It makes a line for whatever has something for its field, and takes an expiry apart first. */
const markOf = (guid, name) => ({ guid, [name]: '•', ...(name.startsWith('cc-exp') && { 'cc-exp': '•', 'cc-exp-month': 1, 'cc-exp-year': 2000 }) })

/** What can be used for paying with a card. */
const SECRETS = ['cc-number', 'cc-csc']

/** What the list says about a card. It always says when its number goes to the page, or the digits on its back: the page can have fields for them where nobody
 * sees any, and it is its own process that says for what a field is. What is not said here does not go (`recordFor`). */
const cardLine = (record, all) => ({
  kind: 'card',
  image: record['cc-type'] ? lazy.CreditCard.getCreditCardLogo(record['cc-type']) : null,
  last: record['cc-number'].slice(-4),
  title: record.title,
  expiry: expiryOf(record),
  gives: SECRETS.filter(one => record[one] && all.includes(one)),
})

const inOneLine = value => String(value ?? '').split('\n').join(', ')

/** And about an address: what comes into this field, and by what people know the rest. */
function addressLine(record, name) {
  const title = inOneLine(record[name])
  const rest = [...new Set([record.title, record.name, record['street-address'], record['address-level2']].map(inOneLine))]
  return { kind: 'address', title, note: rest.filter(words => words && !title.includes(words)).join('  ·  ') }
}

/** What an entry of the engine has besides the values for fields. */
const bare = record => Object.fromEntries(Object.entries(record).filter(([name]) => name === 'guid' || !INNER.includes(name)))

/** The parts of a person that a form can ask for without asking where they live. The engine has several names for each. */
const CONTACT = { name: ['name', 'given-name', 'additional-name', 'family-name'], organization: ['organization'], email: ['email'], tel: ['tel', 'tel-country-code', 'tel-national', 'tel-area-code', 'tel-local', 'tel-local-prefix', 'tel-local-suffix'] }

/** What a page gets that asks for these `fields`: where somebody lives only when it asks for some of that. */
function askedOf(record, fields) {
  const isWhole = fields.some(field => !Object.values(CONTACT).flat().includes(field))
  const names = Object.values(CONTACT).filter(group => group.some(name => fields.includes(name))).flat()
  return isWhole ? record : Object.fromEntries(Object.entries(record).filter(([name]) => name === 'guid' || names.includes(name)))
}

/** Everything that goes to the page for a line that somebody has chosen (`cardLine`, `addressLine`), where a form has these `fields`. */
async function recordFor({ guid, gives }, fields) {
  for (const { ours } of Object.values(kinds ?? {})) {
    const found = (await ours.all()).find(one => one.guid === guid)
    if (!found) continue
    if (ours.kind !== 'card') return askedOf(bare(found), fields)
    const all = await whole(bare(found), idOf(guid))
    return Object.fromEntries(Object.entries(all).filter(([one]) => !SECRETS.includes(one) || gives.includes(one)))
  }
  return null
}

function prepareForms() {
  const { prototype: parent } = lazy.FormAutofillParent
  const { searchAutoCompleteEntries: search, autofillFields: fill, previewFields: preview } = parent

  parent.searchAutoCompleteEntries = async function (words, options) {
    const found = await search.call(this, words, options)
    if (!found || !isOn()) return found
    const theirs = found.records.filter(({ guid }) => !isOurs(guid))
    // Which of ours begin with some letters would tell the page's side, letter by letter, what stands in them. So all of them come, and only while the field is empty.
    if (words) return { ...found, records: theirs }
    const { elementId, fieldName: name } = options
    const kind = lazy.FormAutofillUtils.getCollectionNameFromFieldName(name) === 'creditCards' ? 'card' : 'address'
    const all = this.fieldsToFill(elementId)
    const mine = found.records.filter(({ guid }) => isOurs(guid)).map(record => ({ what: FORMS, guid: record.guid, ...(kind === 'card' ? cardLine(record, all) : addressLine(record, name)) }))
    if (!isOpen() && wasThere(kind).includes(name)) mine.push({ what: FORMS, kind: 'unlock', of: kind, isHarmless: true })
    const marks = offer(this.manager, mine).map(word => markOf(word, name))
    return { ...found, records: [...marks, ...theirs] }
  }

  /** The names of the fields that get something with one press. A part of the page that belongs to somebody else does not always, and one can have gone. */
  parent.fieldsToFill = function (elementId) {
    const fields = this.getSectionByElementId(elementId).getAutofillFields()
    return fields.flatMap(field => {
      const context = BrowsingContext.get(field.browsingContextId)
      return context && this.shouldAutofill(context, field) ? [field.fieldName] : []
    })
  }

  // The engine shows an address in all fields while the mouse is on its line. Then the page would have it before anybody has pressed.
  parent.previewFields = function (elementId, profile) {
    return preview.call(this, elementId, isOurs(profile?.guid) ? null : profile)
  }

  parent.autofillFields = async function (elementId, profile) {
    const word = profile?.guid
    if (!isOurs(word)) return fill.call(this, elementId, profile)
    const line = pressed(this, FORMS, word)
    if (!line) return undefined
    if (line.kind === 'unlock') {
      if (!(await open())) return undefined
      await lazy.FormAutofillStatus.updateSavedFieldNames()
      // The list opens again, now with everything in it.
      this.browsingContext.top.embedderElement.focus()
      return this.manager.getActor('LoginManager').sendAsyncMessage('PasswordManager:repopulateAutocompletePopup')
    }
    const record = await recordFor(line, this.fieldsToFill(elementId))
    if (!record) return undefined
    noteUse(idOf(line.guid))
    return fill.call(this, elementId, { ...record, guid: word })
  }

  const { prototype: section } = lazy.FormAutofillSection
  const { shouldAutofillField: isFilled } = section
  section.shouldAutofillField = function (field) {
    if (field.fieldName !== 'cc-csc' || !isOn()) return isFilled.call(this, field)
    return field.isVisible
  }
}

/** After each change, and when it is opened or locked. */
function follow() {
  if (!kinds) return
  for (const { ours } of Object.values(kinds)) ours.forget()
  // Once after each opening. Each step of that is a change itself.
  const opening = isOpen() ? state().opening : ''
  if (opening && opening !== carriedAt) {
    carriedAt = opening
    carry().catch(console.error)
  }
  // The engine tells the pages then for which fields there is something.
  for (const collectionName of Object.keys(kinds)) obs.notifyObservers({ wrappedJSObject: { collectionName, sourceSync: false } }, 'formautofill-storage-changed', 'custom')
}

let carriedAt = ''
let isPrepared = false

/** From now on the engine asks here too, or only in its own store again. */
export async function useForms(isWanted) {
  await lazy.formAutofillStorage.initialize()
  if (isWanted && !kinds) {
    if (!isPrepared) prepareForms()
    isPrepared = true
    begin()
    obs.addObserver(follow, CHANGED)
    follow()
  } else if (!isWanted && kinds) {
    obs.removeObserver(follow, CHANGED)
    kinds = null
    const { formAutofillStorage: storage } = lazy
    delete storage.getCreditCards
    delete storage.getAddresses
    prefs.clearUserPref(NAMES)
    await lazy.FormAutofillStatus.updateSavedFieldNames()
  }
}

/* ---- Moving in and out */

const engineOwn = () => {
  const { formAutofillStorage: storage } = lazy
  const { prototype } = storage.constructor
  return { creditCards: prototype.getCreditCards.call(storage), addresses: prototype.getAddresses.call(storage) }
}

/** Whether some of them still lie in the engine's own store, for example because an account at Mozilla carries them. */
export async function areInEngine(kind) {
  await lazy.formAutofillStorage.initialize()
  return !engineOwn()[kind].isEmpty()
}

/** The number of a card in the engine's own store, or nothing when Windows does not open it any more. */
const ownNumber = record => lazy.OSKeyStore.decrypt(record['cc-number-encrypted'], 'formautofill_cc', false).catch(() => null)

const secondsOf = time => Math.floor(time / 1000) || null
const thingOf = (kind, record, title, fields) => ({ fields: { Title: plain(title), ...fields }, ours: { kind }, created: secondsOf(record.timeCreated), changed: secondsOf(record.timeLastModified) })

/** Somebody hears once that they lie there now (vault.mjs). */
export const CARRIED = 'custom-vault-carried'

let carrying = null

/** Whatever the engine itself has kept until now comes into the file, and goes from there once it was read here. Its cards lie there with a lock that is
 * open for every program of the same person. Addresses that an account at Mozilla carries stay with it, or they would go on all other devices. */
export function carry() {
  carrying ??= carryAll().finally(() => (carrying = null))
  return carrying
}

async function carryAll() {
  const { creditCards, addresses } = engineOwn()
  const cards = []
  for (const record of await creditCards.getAll()) {
    // One that nobody can read any more stays where it is.
    const number = await ownNumber(record)
    if (number) cards.push({ record: { ...record, 'cc-number': number }, guid: record.guid })
  }
  const homes = (await lazy.hasAccount()) && lazy.isWanted('addresses') ? [] : (await addresses.getAll()).map(record => ({ record, guid: record.guid }))
  if (!cards.length && !homes.length) return
  await ask('takeIn', { all: [...cards.map(({ record }) => thingOf('card', record, cardTitle(record), cardFields(record))), ...homes.map(({ record }) => thingOf('address', record, addressTitle(record), addressFields(record)))] })
  let count = 0
  for (const { record, guid } of cards) {
    if (!(await ask('cardWith', { number: record['cc-number'] })).length) continue
    creditCards.remove(guid)
    count++
  }
  for (const { record, guid } of homes) {
    if (!(await sameAddress(record))) continue
    addresses.remove(guid)
    count++
  }
  if (count) obs.notifyObservers({ wrappedJSObject: { count } }, CARRIED)
}

/** The engine gets them all again, for whoever goes back. They stay in the file, too. */
export async function giveBack() {
  const { creditCards, addresses } = engineOwn()
  // The engine looks for them itself, but gives up at the first that it cannot read.
  const there = await Promise.all((await creditCards.getAll()).map(ownNumber))
  for (const card of await ask('cards')) {
    const record = await whole(cardRecord(card), card.id)
    if (there.includes(record['cc-number'])) continue
    const own = Object.fromEntries(['cc-name', 'cc-number', 'cc-exp-month', 'cc-exp-year'].filter(name => record[name]).map(name => [name, record[name]]))
    await creditCards.add(own).catch(console.error)
  }
  const here = (await addresses.getAll()).map(record => JSON.stringify(addressFields(record)))
  for (const { fields } of await ask('addresses')) {
    const record = Object.fromEntries(Object.entries(PLACE).flatMap(([name, ours]) => (fields[ours] ? [[name, fields[ours]]] : [])))
    try {
      addresses._normalizeRecord(record)
      if (!here.includes(JSON.stringify(addressFields(record)))) await addresses.add(record)
    } catch (error) {
      console.error(error)
    }
  }
}
