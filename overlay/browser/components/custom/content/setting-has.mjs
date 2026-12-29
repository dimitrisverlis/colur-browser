/* Settings: what this browser can do besides showing pages, with one switch for each (features.mjs). Where something of somebody's is in it already,
 * they first read what becomes of that. Nothing is ever deleted here. */

import { askFirst } from './ask-first.mjs'
import { FEATURES, has, prefOf } from './features.mjs'
import { onOff, prefs, UNCHANGED } from './setting-kinds.mjs'
import { language } from './texts.mjs'

const lazy = {}
ChromeUtils.defineLazyGetter(lazy, 'people', () => ChromeUtils.importESModule('resource://custom/people.sys.mjs'))
ChromeUtils.defineLazyGetter(lazy, 'account', () => ChromeUtils.importESModule('resource://custom/account.sys.mjs'))
ChromeUtils.defineLazyGetter(lazy, 'bridge', () => ChromeUtils.importESModule('resource://custom/bridge.sys.mjs'))
ChromeUtils.defineLazyGetter(lazy, 'vault', () => ChromeUtils.importESModule('resource://custom/vault.sys.mjs'))

/** Not every computer, and not every copy of this browser, can have these at all. */
const CAN = {
  people: () => lazy.people.canShare(),
  account: () => prefs.get('identity.fxaccounts.enabled', false),
  bridge: () => lazy.bridge.canBridge(),
}

/** What the engine would still do by itself. While something is off these are off too, and afterwards they are as somebody had them. */
const BY_ENGINE = {
  passwords: ['signon.rememberSignons', 'signon.autofillForms', 'signon.generation.enabled', 'signon.firefoxRelay.feature'],
  translation: ['browser.translations.automaticallyPopup'],
}
const NOTED = 'custom.has.noted.'

function quieten(name) {
  const names = BY_ENGINE[name] ?? []
  if (!names.length || prefs.isSet(NOTED + name)) return
  prefs.set(NOTED + name, JSON.stringify(names.map(one => [one, prefs.isSet(one) ? prefs.get(one) : null])))
  for (const one of names) if (typeof prefs.get(one) === 'boolean') prefs.set(one, false)
}
function wake(name) {
  if (!prefs.isSet(NOTED + name)) return
  for (const [one, value] of JSON.parse(prefs.get(NOTED + name))) {
    if (value === null) prefs.reset(one)
    else prefs.set(one, value)
  }
  prefs.reset(NOTED + name)
}

/** What somebody has there already, as a sentence about what becomes of it, or nothing. */
const THEIRS = {
  async passwords() {
    if (lazy.vault.isOn()) return own.stays.vault
    const count = await Services.logins.countLoginsAsync('', '', '')
    return count ? own.stays.passwords(count) : null
  },
  people: () => (lazy.people.others().length ? own.stays.people : null),
  account: async () => ((await lazy.account.hasAccount()) ? own.stays.account : null),
  bridge: () => (lazy.bridge.isOn() ? own.stays.bridge : null),
}
async function sentencesFor(names) {
  const found = await Promise.all(names.filter(has).map(async name => ({ picture: FEATURES[name], words: await Promise.resolve(THEIRS[name]?.()).catch(() => null) })))
  return found.filter(({ words }) => words)
}

function setAll(names, value) {
  for (const name of names) {
    if (value) wake(name)
    else quieten(name)
    prefs.set(prefOf(name), value)
  }
}

/** Switches these off, once somebody has read what stays. */
async function without(names, title) {
  const lines = await sentencesFor(names)
  if (lines.length && !(await askFirst({ title, picture: 'info', lines, yes: own.yes }))) return UNCHANGED
  return setAll(names, false)
}

const NAMES = Object.keys(FEATURES)
/** So each of them is called among the settings. */
const idOf = name => `has${name[0].toUpperCase()}${name.slice(1)}`

const WORDS = {
  el: {
    yes: 'Να κρυφτεί',
    stays: {
      passwords: count => (count === 1 ? 'Έχετε έναν κωδικό εδώ. Μένει, αλλά ο browser δεν θα τον συμπληρώνει ώσπου να το ανοίξετε ξανά.' : `Έχετε ${count} κωδικούς εδώ. Μένουν, αλλά ο browser δεν θα τους συμπληρώνει ώσπου να το ανοίξετε ξανά.`),
      vault: 'Το κλειδωμένο αρχείο με τους κωδικούς σας μένει όπως είναι, και για τα άλλα προγράμματα. Εδώ δεν θα συμπληρώνονται.',
      people: 'Τα άλλα άτομα μένουν, με όλα τα δικά τους. Από εδώ δεν θα τα βλέπετε.',
      account: 'Μένετε συνδεδεμένοι στη Mozilla, και ο συγχρονισμός συνεχίζει. Για να σταματήσει, αποσυνδεθείτε πρώτα.',
      bridge: 'Τα αγαπημένα σας συνεχίζουν να είναι τα ίδια με του Chrome.',
    },
  },
  en: {
    yes: 'Hide it',
    stays: {
      passwords: count => (count === 1 ? 'You have one password here. It stays, but the browser will not fill it in until you switch this on again.' : `You have ${count} passwords here. They stay, but the browser will not fill them in until you switch this on again.`),
      vault: 'The locked file with your passwords stays as it is, for other programs too. Here they will not be filled in.',
      people: 'The other people stay, with everything of theirs. You will not see them from here.',
      account: 'You stay signed in at Mozilla, and it goes on syncing. To end that, sign out first.',
      bridge: 'Your favourites go on being the same as in Chrome.',
    },
  },
}
const own = WORDS[language]

export const settings = {
  basics: {
    icon: 'layout-grid',
    kind: 'actions',
    actions: {
      only: () => without(NAMES, words[language].basics.title),
      all: () => setAll(NAMES, true),
    },
  },
  ...Object.fromEntries(
    NAMES.map(name => [
      idOf(name),
      {
        icon: FEATURES[name],
        isHere: CAN[name],
        ...onOff(prefOf(name)),
        write: value => (value ? setAll([name], true) : without([name], words[language][idOf(name)].title)),
        reset: () => setAll([name], true),
      },
    ]),
  ),
}

export const words = {
  el: {
    basics: {
      title: 'Μόνο τα βασικά',
      hint: 'Σελίδες, αγαπημένα, ιστορικό, λήψεις και πρόσθετα. Τίποτα δικό σας δεν σβήνεται.',
      actions: { only: 'Μόνο τα βασικά', all: 'Όλα ανοιχτά' },
      words: 'απλό λιτό σαβούρα χωρίς απενεργοποίηση minimal bloat remove',
    },
    hasPasswords: { title: 'Κωδικοί και στοιχεία για φόρμες', hint: 'Τους θυμάται, τους συμπληρώνει και τους ελέγχει.', words: 'password manager κωδικός' },
    hasPhone: { title: 'Κινητό', hint: 'Σελίδες από το κινητό και προς αυτό.', words: 'τηλέφωνο συσκευή android iphone' },
    hasPeople: { title: 'Άτομα', hint: 'Ένας ξεχωριστός browser για τον καθένα.', words: 'προφίλ profile χρήστες' },
    hasAccount: { title: 'Λογαριασμός Mozilla', hint: 'Τα ίδια πράγματα σε όλες τις συσκευές σας.', words: 'συγχρονισμός sync firefox' },
    hasBridge: { title: 'Ίδια αγαπημένα με τον Chrome', words: 'σελιδοδείκτες συγχρονισμός' },
    hasTranslation: { title: 'Μετάφραση', hint: 'Σελίδων και κειμένου, πάνω σε αυτόν τον υπολογιστή.', words: 'γλώσσα translate' },
    hasReading: { title: 'Ανάγνωση και φωνή', hint: 'Μόνο το κείμενο μιας σελίδας, και να σας το διαβάζει.', words: 'reader άκουσμα φωναχτά' },
    hasWindows: { title: 'Σελίδες σε παράθυρο', hint: 'Μια σελίδα πάνω από μια άλλη, ή δίπλα της.', words: 'split view διπλή οθόνη' },
    hasProposals: { title: 'Προτάσεις για πρόσθετα', hint: 'Λίγα δωρεάν που αξίζουν, όσο δεν έχετε δικά σας.', words: 'διαφήμιση extensions' },
    hasMemory: { title: 'Πόση μνήμη πιάνει κάθε σελίδα', hint: 'Στην κάρτα που ανοίγει πάνω από τη λίστα.', words: 'ram κάρτα' },
  },
  en: {
    basics: {
      title: 'Only the basics',
      hint: 'Pages, favourites, history, downloads and extensions. Nothing of yours is deleted.',
      actions: { only: 'Only the basics', all: 'Everything on' },
      words: 'simple minimal bloat remove without disable',
    },
    hasPasswords: { title: 'Passwords, and what fills in forms', hint: 'It remembers them, fills them in and checks them.', words: 'password manager logins' },
    hasPhone: { title: 'Phone', hint: 'Pages from the phone and to it.', words: 'mobile device android iphone' },
    hasPeople: { title: 'People', hint: 'A browser of their own for everybody.', words: 'profile users' },
    hasAccount: { title: 'Mozilla account', hint: 'The same things on all your devices.', words: 'sync firefox' },
    hasBridge: { title: 'The same favourites as in Chrome', words: 'bookmarks sync' },
    hasTranslation: { title: 'Translation', hint: 'Of pages and of text, on this computer itself.', words: 'language translate' },
    hasReading: { title: 'Reading and the voice', hint: 'Only the text of a page, and to have it read to you.', words: 'reader listen aloud' },
    hasWindows: { title: 'Pages as windows', hint: 'One page over another, or beside it.', words: 'split view two pages' },
    hasProposals: { title: 'Proposals for extensions', hint: 'A few free ones that are worth it, as long as you have none.', words: 'advert addons' },
    hasMemory: { title: 'How much memory each page takes', hint: 'On the card that opens over the list.', words: 'ram card' },
  },
}
