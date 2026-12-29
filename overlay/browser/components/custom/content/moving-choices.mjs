/* What somebody had set differently in the other browser: how large the pages are, where files go, with what they search, and
 * the addresses that fill in forms. All of it stands there line by line, and comes only when they say so. */

import { iconTile, make, wordButton } from './make.mjs'
import { change, SETTINGS } from './setting-list.mjs'
import { about, onceRead, words as settingWords } from './setting-rows.mjs'
import { keysHere } from './shown-keys.mjs'
import { language, text } from './texts.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  formAutofillStorage: 'resource://autofill/FormAutofillStorage.sys.mjs',
  readerFor: 'resource://custom/old-browser.sys.mjs',
  SearchService: 'moz-src:///toolkit/components/search/SearchService.sys.mjs',
})

const WORDS = {
  el: {
    title: 'Ρυθμίσεις',
    hint: count => (count === 1 ? 'Ένα πράγμα το είχατε αλλιώς εκεί.' : `${count} πράγματα τα είχατε αλλιώς εκεί.`),
    look: count => (count === 1 ? 'Δείτε το' : 'Δείτε τα'),
    take: count => (count === 1 ? 'Βάλτε το κι εδώ' : 'Βάλτε τα κι εδώ'),
    sites: count => (count === 1 ? 'Το μέγεθος σε μία σελίδα' : `Το μέγεθος σε ${count} σελίδες`),
    addresses: 'Διεύθυνση για τις φόρμες',
    done: count => (count === 1 ? 'Μπήκε κι εδώ' : 'Μπήκαν κι εδώ'),
    /** Where each kind can be found again. */
    where: {
      settings: 'Οι ρυθμίσεις αλλάζουν όποτε θέλετε.',
      sites: `Το μέγεθος μιας σελίδας αλλάζει μέσα σε αυτήν, με ${keysHere('Ctrl +')} και ${keysHere('Ctrl −')}.`,
      addresses: 'Τις διευθύνσεις τις βρίσκετε στις Ρυθμίσεις, στο «Κωδικοί».',
    },
  },
  en: {
    title: 'Settings',
    hint: count => (count === 1 ? 'One thing was different there.' : `${count} things were different there.`),
    look: count => (count === 1 ? 'Look at it' : 'Look at them'),
    take: count => (count === 1 ? 'Use it here too' : 'Use them here too'),
    sites: count => (count === 1 ? 'The size of one page' : `The size of ${count} pages`),
    addresses: 'Address for forms',
    done: count => (count === 1 ? 'It is here too' : 'They are here too'),
    where: {
      settings: 'You can change the settings any time.',
      sites: `The size of a page changes in the page itself, with ${keysHere('Ctrl +')} and ${keysHere('Ctrl −')}.`,
      addresses: 'You find the addresses in the settings, at “Passwords”.',
    },
  },
}
const words = WORDS[language]

/* ---- The size of single pages. The engine keeps it by the name of the site. */

const sizes = Cc['@mozilla.org/content-pref/service;1'].getService(Ci.nsIContentPrefService2)
const context = () => Cu.createLoadContext()

const hasSize = host =>
  new Promise(resolve => {
    let isThere = false
    sizes.getByDomainAndName(host, FullZoom.name, context(), { handleResult: () => (isThere = true), handleCompletion: () => resolve(isThere), handleError() {} })
  })
const setSize = (host, size) => new Promise((resolve, reject) => sizes.set(host, FullZoom.name, size, context(), { handleCompletion: resolve, handleError: reject }))
const clearSize = host => new Promise(resolve => sizes.removeByDomainAndName(host, FullZoom.name, context(), { handleCompletion: resolve, handleError() {} }))

/* ---- What is different */

const isFolder = async path => (await IOUtils.stat(path).catch(() => null))?.type === 'directory'
const near = (steps, value) => steps.reduce((best, step) => (Math.abs(step - value) < Math.abs(best - value) ? step : best))

/** As { id, value } of our own settings. */
async function settingsFrom({ size = 1, downloads, asksWhere, search, restores }) {
  const wanted = []
  if (Math.abs(size - 1) > 0.01) wanted.push({ id: 'textSize', value: near(SETTINGS.textSize.steps, size) })
  if (downloads && (await isFolder(downloads))) wanted.push({ id: 'downloadFolder', value: downloads })
  if (asksWhere) wanted.push({ id: 'askWhere', value: true })
  if (restores) wanted.push({ id: 'startWith', value: 'last' })
  if (search) {
    const engines = await lazy.SearchService.getVisibleEngines()
    const same = engines.find(({ name }) => name.toLowerCase() === search.toLowerCase())
    if (same) wanted.push({ id: 'searchEngine', value: same.name })
  }
  const here = await Promise.all(wanted.map(({ id }) => SETTINGS[id].read()))
  return wanted.filter(({ value }, at) => String(here[at]).toLowerCase() !== String(value).toLowerCase())
}

const shown = {
  textSize: value => SETTINGS.textSize.show(value),
  downloadFolder: value => value,
  askWhere: () => '',
  startWith: value => settingWords.startWith.options[value],
  searchEngine: value => value,
}

const sameAddress = (a, b) => ['name', 'street-address', 'postal-code'].every(name => (a[name] ?? '') === (b[name] ?? ''))

async function addressesFrom(all) {
  if (!all.length) return []
  await lazy.formAutofillStorage.initialize()
  const here = await lazy.formAutofillStorage.addresses.getAll()
  return all.filter(address => address['street-address'] && !here.some(one => sameAddress(one, address)))
}

/** A panel about it, or nothing when nothing was different. Only for somebody whose things have come. `from` is the name of their
 * browser, when there is more than one. */
export async function choicesPart(person, from) {
  const { choicesIn, addressesIn } = lazy.readerFor(person)
  const choices = await choicesIn(person.folder)
  const [settings, addresses] = await Promise.all([settingsFrom(choices), addressesIn(person.folder).then(addressesFrom)])
  const pages = []
  for (const one of choices.sizes ?? []) if (!(await hasSize(one.host))) pages.push(one)

  const lines = [
    ...settings.map(({ id, value }) => [SETTINGS[id].icon, settingWords[id].title, shown[id](value)]),
    ...(pages.length ? [['a-large-small', words.sites(pages.length), pages.map(({ host, size }) => `${host.replace(/^www\./, '')} ${Math.round(size * 100)}%`).join(', ')]] : []),
    ...addresses.map(address => ['map-pin', words.addresses, [address.name, address['street-address'].replaceAll('\n', ', '), address['address-level2']].filter(Boolean).join(', ')]),
  ]
  if (!lines.length) return null

  // What a press does here is read out too.
  const panel = make('div', { className: 'set-panel', role: 'status' })
  const row = (...parts) => make('div', { className: 'set-row' }, ...parts)

  async function take({ target }) {
    target.disabled = true
    const made = []
    // As it was right before this, and not as it was once in the beginning (setting-list.mjs).
    const before = await Promise.all(settings.map(({ id }) => SETTINGS[id].read()))
    for (const { id, value } of settings) await change(SETTINGS[id], value)
    for (const { host, size } of pages) await setSize(host, size)
    const storage = lazy.formAutofillStorage.addresses
    for (const address of addresses) {
      const guid = await storage.add(address)
      made.push({ guid, time: (await storage.get(guid)).timeLastModified })
    }
    const undo = async () => {
      for (const [at, { id }] of settings.entries()) await change(SETTINGS[id], before[at])
      for (const { host } of pages) await clearSize(host)
      // One that the person has corrected since is theirs.
      for (const { guid, time } of made) if ((await storage.get(guid))?.timeLastModified === time) storage.remove(guid)
      ask(false)
    }
    const { settings: one, sites: two, addresses: three } = words.where
    const where = [settings.length && one, pages.length && two, addresses.length && three].filter(Boolean).join(' ')
    panel.replaceChildren(row(about('circle-check', words.done(lines.length), where), wordButton(text.undo, undo)))
  }

  function ask(isOpen) {
    panel.replaceChildren(
      row(
        about('sliders-horizontal', [words.title, from].filter(Boolean).join('  ·  '), words.hint(lines.length)),
        isOpen ? wordButton(words.take(lines.length), onceRead(take), { className: 'glass-button primary' }) : wordButton(words.look(lines.length), () => ask(true)),
      ),
      ...(isOpen
        ? [make('ul', { className: 'moving-lines' }, ...lines.map(([picture, title, value]) => make('li', {}, iconTile(picture), make('span', {}, make('span', {}, title), value ? make('strong', {}, value) : null))))]
        : []),
    )
    if (isOpen) panel.querySelector('button').focus()
  }
  ask(false)
  return panel
}
