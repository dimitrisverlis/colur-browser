/* Moving in from another browser: whose things are there, what came, how it is taken back, and what only the person can
 * bring. It is a window of its own and a question of the setup guide. The work itself is done in moving-in.sys.mjs and
 * goes on when nobody looks at it any more. */

import { canAccount, openAccount, whatLeaves } from './account.mjs'
import { whatEnds } from './bridge.mjs'
import { inside, named, quoted } from './browser-names.mjs'
import { openCopies } from './copies.mjs'
import { has } from './features.mjs'
import { inTheMiddle } from './geometry.mjs'
import { openGoogleFile } from './google-file.mjs'
import { openGooglePasswords } from './google-passwords.mjs'
import { icon, iconTile, make, siteOf, wordButton } from './make.mjs'
import { choicesPart } from './moving-choices.mjs'
import { extensionsPart } from './moving-extensions.mjs'
import { clearedHere, deletedHere, heldBack, openFileSteps, programsHere, programsLeft, waiting } from './moving-file.mjs'
import { canPeople, openPeopleFor } from './people.mjs'
import { about, onceRead, pressOnce, sureButton, switchRow } from './setting-rows.mjs'
import { language, text } from './texts.mjs'
import { say } from './toast.mjs'
import { hearLate, openWindow, windowOf } from './windows.mjs'

const lazy = {}
ChromeUtils.defineLazyGetter(lazy, 'moving', () => ChromeUtils.importESModule('resource://custom/moving-in.sys.mjs'))
ChromeUtils.defineESModuleGetters(lazy, {
  canFollow: 'resource://custom/old-browser.sys.mjs',
  peopleElsewhere: 'resource://custom/old-browser.sys.mjs',
  PlacesUtils: 'resource://gre/modules/PlacesUtils.sys.mjs',
  stateOf: 'resource://custom/follow.sys.mjs',
  me: 'resource://custom/people.sys.mjs',
  WISHED: 'resource://custom/people.sys.mjs',
})

const { prefs } = Services

const DAY = 24 * 60 * 60 * 1000

/** What comes from there once a day (google-link.sys.mjs). */
const LINK = 'google/link'

/** The browsers whose passwords lie in the person's Google account. */
const KEEPS_WITH_GOOGLE = ['chrome', 'chrome-beta', 'chrome-canary']

const WORDS = {
  el: {
    title: 'Από άλλον browser',
    about: 'Φέρτε εδώ αγαπημένα, ιστορικό και κωδικούς.',
    bringPasswords: 'Φέρτε κωδικούς από άλλον browser',
    heads: {
      ask: ['Να φέρουμε τα πράγματά σας;', 'Από τον browser που είχατε ως τώρα. Εκεί δεν αλλάζει τίποτα.'],
      bringing: ['Έρχονται τα πράγματά σας', 'Μπορείτε να συνεχίσετε ό,τι κάνετε. Θα σας πούμε μόλις έρθουν όλα.'],
      here: ['Τα πράγματά σας ήρθαν', 'Πιο κάτω είναι ό,τι μπορείτε να φέρετε ακόμη.'],
      notAll: ['Δεν ήρθαν όλα', 'Πιο κάτω γράφει τι λείπει και τι μπορείτε να κάνετε.'],
      nothing: ['Δεν ήρθε τίποτα', 'Πιο κάτω γράφει γιατί, και τι μπορείτε να φέρετε ακόμη.'],
      leaving: ['Φεύγουν όσα είχαν έρθει', 'Αν ήταν πολλά, θα πάρει λίγο.'],
    },
    what: 'Θα έρθουν τα αγαπημένα και το ιστορικό.',
    today: 'άνοιξε σήμερα',
    yesterday: 'άνοιξε χθες',
    on: (date, isFirst) => (isFirst ? `άνοιξε την ${date.replace(/^1 /, '1η ')}` : `άνοιξε στις ${date}`),
    phone: 'Και οι σελίδες που ανοίγω στο κινητό',
    phoneHint: 'Και σε άλλους υπολογιστές, με τον ίδιο λογαριασμό.',
    follow: 'Να έρχονται και τα καινούρια',
    followHint: 'Μόνα τους, κάθε λίγα λεπτά.',
    looked: time => `Κοιτάξαμε τελευταία φορά στις ${time}.`,
    bring: 'Φέρτε τα',
    others: 'Από άλλον λογαριασμό ή browser',
    fromMozilla: 'Από λογαριασμό Mozilla',
    fromMozillaHint: 'Όσα έχει ο Firefox σας στο κινητό ή σε άλλον υπολογιστή.',
    fromFile: 'Από αρχείο με αγαπημένα',
    fromFileHint: 'Κάθε browser μπορεί να βγάλει ένα τέτοιο αρχείο.',
    fromCopy: 'Από αντίγραφο ασφαλείας',
    fromCopyHint: 'Το αρχείο που είχατε φτιάξει με αυτόν τον browser, εδώ ή σε άλλον υπολογιστή.',
    fromAccount: 'Από τον λογαριασμό Google',
    fromAccountHint: 'Ό,τι κρατά για το Chrome από όλες τις συσκευές σας, με ένα αρχείο της Google.',
    phrase: 'Ο λογαριασμός σας έχει δική του φράση κρυπτογράφησης, και η Google δεν μπορεί να γράψει τι έχει μέσα',
    apart: 'χωριστά',
    apartHint: 'Δεύτερος λογαριασμός από τον ίδιο browser έρχεται σε δικό του παράθυρο, με δικά του αγαπημένα και κωδικούς, για να μη μπερδευτούν τα πράγματά σας.',
    noOther: 'Δεύτερος λογαριασμός από τον ίδιο browser δεν μπορεί να έρθει εδώ, γιατί θα μπερδεύονταν τα πράγματά σας.',
    nobody: 'Δεν βρέθηκε άλλος browser σε αυτόν τον υπολογιστή',
    favouritesNow: 'Πρώτα τα αγαπημένα…',
    historyNow: (done, all) => `Ιστορικό: ${done} από ${all}`,
    fileNow: 'Διαβάζουμε το αρχείο από την Google…',
    comesNext: 'Το αρχείο από την Google έρχεται αμέσως μετά.',
    tooOld: (list, count) => `${count === 1 ? 'Δεν ήρθε' : 'Δεν ήρθαν'} ${list} πριν από έναν χρόνο ή παλιότερα`,
    linkEnds: 'Σταματά και η σύνδεση με την Google. Δεν έρχεται πια τίποτα από εκεί.',
    notChrome: 'Σε αυτό το αρχείο δεν υπάρχει τίποτα από το Chrome',
    signedOut: name => `${inside(name).replace(/^σ/, 'Σ')} δεν είναι συνδεδεμένος κανείς τώρα. Μόλις συνδεθείτε ξανά, έρχονται και τα καινούρια`,
    stop: 'Διακοπή',
    favourite: ['αγαπημένο', 'αγαπημένα'],
    visit: ['επίσκεψη σε σελίδα', 'επισκέψεις σε σελίδες'],
    and: ' και ',
    came: (list, count) => `${count === 1 ? 'Ήρθε' : 'Ήρθαν'} ${list}`,
    nothingNew: 'Δεν υπήρχε τίποτα καινούριο',
    nothingThere: 'Δεν υπήρχε τίποτα εκεί που να ανοίγει εδώ',
    hadAll: 'Δεν ήρθε τίποτα καινούριο από εκεί',
    staysHere: 'Ό,τι σβήνετε εκεί δεν σβήνεται εδώ',
    byFile: 'Τα αγαπημένα ήρθαν με το αρχείο',
    nothingYet: 'Δεν ήρθε τίποτα ακόμη',
    changed: (list, count) => `${count === 1 ? 'Άλλαξε' : 'Άλλαξαν'} και εδώ ${list}`,
    from: name => `Από ${name}`,
    theFile: name => `το αρχείο ${name}`,
    leftOut: (count, shown) => (count === 1 ? 'Ένα δεν ήρθε, γιατί δεν ανοίγει εδώ' : `${shown} δεν ήρθαν, γιατί δεν ανοίγουν εδώ`),
    /** When nothing of it could be read, and when only a part of it is missing. */
    unread: {
      favourites: ['Τα αγαπημένα δεν διαβάστηκαν', 'Δεν διαβάστηκαν όλα τα αγαπημένα'],
      history: ['Το ιστορικό δεν διαβάστηκε', 'Δεν διαβάστηκε όλο το ιστορικό'],
    },
    rest: 'Δεν ήρθε ακόμη όλο το ιστορικό',
    off: 'Το ιστορικό δεν ήρθε, γιατί έχετε ζητήσει να μην κρατιέται',
    again: 'Δοκιμή ξανά',
    bringRest: 'Φέρτε το υπόλοιπο',
    notDone: 'Δεν έγινε',
    notDoneHint: 'Το λάθος είναι δικό μας. Στον άλλο browser δεν άλλαξε τίποτα.',
    more: 'Φέρτε τα καινούρια',
    /** For one favourite, for one visit, and for several. */
    takeBack: ['Πάρτε το πίσω', 'Πάρτε την πίσω', 'Πάρτε τα πίσω'],
    sure: ['Ναι, να φύγει', 'Ναι, να φύγουν'],
    offTheList: 'Ναι, να φύγει από τη λίστα',
    gone: (list, count) => `${count === 1 ? 'Έφυγε' : 'Έφυγαν'} ${list}`,
    nothingGone: 'Δεν έφυγε τίποτα',
    willGo: (list, count) => (count ? `Θα ${count === 1 ? 'φύγει' : 'φύγουν'} ${list}` : 'Δεν θα φύγει τίποτα'),
    willGoHint: 'Είναι ό,τι έχει έρθει από εκεί, και όχι μόνο την τελευταία φορά.',
    willStay: 'Ό,τι αλλάξατε εσείς θα μείνει.',
    willShare: (count, shown) => (count === 1 ? 'Ένα θα μείνει, γιατί ήρθε και από αλλού.' : `${shown} θα μείνουν, γιατί ήρθαν και από αλλού.`),
    oldVisits: 'Παλιό ιστορικό που δεν υπάρχει πια εκεί δεν θα ξαναέρθει.',
    stayed: 'Ό,τι αλλάξατε εσείς έμεινε.',
    shared: (count, shown) => (count === 1 ? 'Ένα έμεινε, γιατί ήρθε και από αλλού.' : `${shown} έμειναν, γιατί ήρθαν και από αλλού.`),
    locked: 'Τα αγαπημένα είναι κλειδωμένα εκεί',
    lockedHint: 'Τα βγάζετε εσείς από εκεί, με λίγα πατήματα.',
    show: 'Δείξτε μου',
    stranger: (where, who) => `Ο λογαριασμός ${where} δεν είναι πια ο ίδιος. Πριν ήταν: ${who}.`,
    newcomer: (where, who) => `Τώρα υπάρχει λογαριασμός ${where}: ${who}.`,
    strangerHint: 'Να έρθουν εδώ και όσα είναι τώρα εκεί;',
    yes: 'Ναι, να έρθουν',
    passwords: 'Κωδικοί',
    passwordsHint: 'Τους φέρνετε μόνο εσείς, με λίγα πατήματα.',
    fromGoogle: 'Από τη σελίδα της Google',
    fromBrowser: name => `Από ${name}`,
    fromPasswordFile: 'Από αρχείο',
    signIn: 'Συνδεθείτε ξανά εκεί που πηγαίνετε συχνά',
    signInHint: 'Οι συνδέσεις δεν έρχονται μαζί.',
  },
  en: {
    title: 'From another browser',
    about: 'Bring your favourites, history and passwords here.',
    bringPasswords: 'Bring passwords from another browser',
    heads: {
      ask: ['Shall we bring your things over?', 'From the browser that you used until now. Nothing changes there.'],
      bringing: ['Your things are coming over', 'You can go on with something else. We will tell you when everything is here.'],
      here: ['Your things are here', 'Below is what you can still bring.'],
      notAll: ['Not everything came over', 'Below it says what is missing and what you can do.'],
      nothing: ['Nothing came over', 'Below it says why, and what you can still bring.'],
      leaving: ['What came over is leaving', 'When it was much, this takes a moment.'],
    },
    what: 'Your favourites and your history will come.',
    today: 'opened today',
    yesterday: 'opened yesterday',
    on: date => `last opened on ${date}`,
    phone: 'Also the pages that I open on my phone',
    phoneHint: 'And on other computers with the same account.',
    follow: 'Keep bringing what is new',
    followHint: 'By itself, every few minutes.',
    looked: time => `We last looked at ${time}.`,
    bring: 'Bring them',
    others: 'From another account or browser',
    fromMozilla: 'From a Mozilla account',
    fromMozillaHint: 'What your Firefox has on your phone or on another computer.',
    fromFile: 'From a file with favourites',
    fromFileHint: 'Every browser can write such a file.',
    fromCopy: 'From a backup',
    fromCopyHint: 'The file that you had made with this browser, here or on another computer.',
    fromAccount: 'From your Google account',
    fromAccountHint: 'What it keeps for Chrome from all of your devices, in a file from Google.',
    phrase: 'Your account has an encryption phrase of its own, and Google cannot write down what is in it',
    apart: 'on its own',
    apartHint: 'A second account of the same browser comes into a window of its own, with its own favourites and passwords, so that your things do not get mixed up.',
    noOther: 'A second account of the same browser cannot come here, because your things would get mixed up.',
    nobody: 'No other browser was found on this computer',
    favouritesNow: 'Favourites first…',
    historyNow: (done, all) => `History: ${done} of ${all}`,
    fileNow: 'Reading the file from Google…',
    comesNext: 'The file from Google comes right after that.',
    tooOld: list => `${list} more than a year ago did not come`,
    linkEnds: 'The link with Google ends as well. Nothing comes from there any more.',
    notChrome: 'There is nothing of Chrome in this file',
    signedOut: name => `Nobody is signed in to ${name} now. As soon as you sign in again, what is new comes too`,
    stop: 'Stop',
    favourite: ['favourite', 'favourites'],
    visit: ['visit to a page', 'visits to pages'],
    and: ' and ',
    came: list => `${list} came over`,
    nothingNew: 'There was nothing new',
    nothingThere: 'There was nothing there that opens here',
    hadAll: 'Nothing new came from there',
    staysHere: 'What you delete there is not deleted here',
    byFile: 'The favourites came with the file',
    nothingYet: 'Nothing has come yet',
    changed: list => `${list} changed here too`,
    from: name => `From ${name}`,
    theFile: name => `the file ${name}`,
    leftOut: (count, shown) => (count === 1 ? 'One did not come, because it does not open here' : `${shown} did not come, because they do not open here`),
    unread: {
      favourites: ['The favourites could not be read', 'Not all of the favourites could be read'],
      history: ['The history could not be read', 'Not all of the history could be read'],
    },
    rest: 'Not all of your history has come yet',
    off: 'Your history did not come, because you asked not to keep any',
    again: 'Try again',
    bringRest: 'Bring the rest',
    notDone: 'That did not work',
    notDoneHint: 'The fault is ours. Nothing has changed in the other browser.',
    more: 'Bring what is new',
    takeBack: ['Take it back', 'Take it back', 'Take them back'],
    sure: ['Yes, remove it', 'Yes, remove them'],
    offTheList: 'Yes, take it off the list',
    gone: list => `Removed: ${list}`,
    nothingGone: 'Nothing was removed',
    willGo: (list, count) => (count ? `${list} will go` : 'Nothing will go'),
    willGoHint: 'That is everything from there, and not only what came the last time.',
    willStay: 'What you changed yourself will stay.',
    willShare: (count, shown) => (count === 1 ? 'One will stay, because it also came from elsewhere.' : `${shown} will stay, because they also came from elsewhere.`),
    oldVisits: 'Old history that is no longer there will not come again.',
    stayed: 'What you changed yourself has stayed.',
    shared: (count, shown) => (count === 1 ? 'One has stayed, because it also came from elsewhere.' : `${shown} have stayed, because they also came from elsewhere.`),
    locked: 'The favourites are locked there',
    lockedHint: 'You can get them out there yourself, with a few presses.',
    show: 'Show me',
    stranger: (where, who) => `The account ${where} is not the same any more. Before it was ${who}.`,
    newcomer: (where, who) => `There is now an account ${where}: ${who}.`,
    strangerHint: 'Shall what is there now come here too?',
    yes: 'Yes, bring them',
    passwords: 'Passwords',
    passwordsHint: 'Only you can bring them, with a few presses.',
    fromGoogle: "From Google's page",
    fromBrowser: name => `From ${name}`,
    fromPasswordFile: 'From a file',
    signIn: 'Sign in again where you go often',
    signInHint: 'Your sign-ins do not come along.',
  },
}
const words = WORDS[language]

export { words as movingWords }

/* ---- Numbers and days */

const number = new Intl.NumberFormat(language)
const shortDay = new Intl.DateTimeFormat(language, { day: 'numeric', month: 'long' })
const wholeDay = new Intl.DateTimeFormat(language, { day: 'numeric', month: 'long', year: 'numeric' })
const hour = new Intl.DateTimeFormat(language, { hour: '2-digit', minute: '2-digit', hour12: false })

const amount = (count, [one, many]) => `${number.format(count)} ${count === 1 ? one : many}`
const dayOf = time => new Date(time).setHours(0, 0, 0, 0)
const nameOfDay = date => (new Date(date).getFullYear() === new Date().getFullYear() ? shortDay : wholeDay).format(date)

function lastTime(used) {
  if (!used) return ''
  const days = Math.round((dayOf(Date.now()) - dayOf(used)) / DAY)
  return days < 1 ? words.today : days < 2 ? words.yesterday : words.on(nameOfDay(used), new Date(used).getDate() === 1)
}

/** «2.140 αγαπημένα και 18.300 επισκέψεις σε σελίδες» */
const listOf = (favourites, visits) => [favourites && amount(favourites, words.favourite), visits && amount(visits, words.visit)].filter(Boolean).join(words.and)

/** Whether something is missing that the person did not turn off themselves. */
const isLacking = missing => missing.some(part => part !== 'off')

/** What went wrong, in sentences. A part of it may have come all the same: `some` says how much. */
const wentWrong = (missing, some = {}) =>
  Object.keys(words.unread)
    .filter(part => missing.includes(part))
    .map(part => words.unread[part][some[part] ? 1 : 0])

/** What came this time, in one sentence. */
function resultOf({ favourites: { added, changed }, history: { visits } }) {
  if (added + visits) return words.came(listOf(added, visits), added + visits)
  return changed ? words.changed(amount(changed, words.favourite), changed) : words.nothingNew
}

/** The same for whoever is somewhere else by then. When nothing came it says why. */
function inShort({ missing, ...result }) {
  const { favourites, history } = result
  if (favourites.added + favourites.changed + history.visits) return facts(resultOf(result), isLacking(missing) && words.heads.notAll[0])
  const why = ['phrase', 'locked', 'rest', 'off'].filter(part => missing.includes(part)).map(part => words[part])
  return facts(...wentWrong(missing), ...why) || words.nothingNew
}

/** Whoever has closed the whole browser window on the way hears in another one that everything has come. */
const LATE = 'custom-moved-late'
hearLate(LATE, ({ result }) => say(result ? inShort(result) : words.notDone, { button: [text.open, () => openMoving()], picture: result ? 'circle-check' : 'triangle-alert' }))

/* ---- People */

const facts = (...parts) => parts.filter(Boolean).join('  ·  ')

/** Somebody as a round picture with the first letter of the name, in the colour that the other browser gave them. */
function face({ name, browser, colour }) {
  const [letter] = name || browser.name
  const circle = make('span', { className: 'moving-face', 'aria-hidden': 'true' }, letter.toLocaleUpperCase(language), browser.image ? make('img', { src: browser.image, alt: '' }) : null)
  if (colour) circle.style.setProperty('--face', colour)
  return circle
}

export const whoIs = person =>
  make(
    'span',
    { className: 'set-about' },
    face(person),
    make('span', { className: 'set-words' }, make('strong', {}, person.name || person.browser.name), make('span', { className: 'set-hint' }, facts(person.mail, person.browser.name, lastTime(person.used)))),
  )

/* ---- Where this person goes often, for signing in again */

const SITES = 6

async function oftenVisited() {
  const connection = await lazy.PlacesUtils.promiseDBConnection()
  const rows = await connection.executeCached(
    `SELECT o.prefix || o.host AS address, COUNT(DISTINCT v.visit_date / :day) AS days
     FROM moz_historyvisits v JOIN moz_places h ON h.id = v.place_id JOIN moz_origins o ON o.id = h.origin_id
     WHERE o.prefix = 'https://' AND v.visit_date > :since GROUP BY o.id HAVING days > 1 ORDER BY days DESC, COUNT(*) DESC LIMIT :count`,
    { day: DAY * 1000, since: (Date.now() - 90 * DAY) * 1000, count: SITES },
  )
  return rows.map(row => `${row.getResultByName('address')}/`)
}

/* ---- What it all looks like */

const row = (...parts) => make('div', { className: 'set-row' }, ...parts)
const panel = (...rows) => make('div', { className: 'set-panel' }, ...rows.filter(Boolean))
const actions = (...buttons) => make('span', { className: 'set-actions' }, ...buttons)

/** The way to Google's page needs the whole space behind it. Meanwhile this window is put away, and comes back afterwards. */
function toGoogle(person, element, signal) {
  const own = windowOf(element)
  own?.putAway()
  openGooglePasswords(person, () => signal.aborted || own?.show())
}

/** How far it is, for as long as it goes on. What is taken back does not say how far. */
function progressOf(work) {
  if (work.part === 'back') return { work, element: waiting(), show() {} }
  const now = make('strong', {})
  const bar = make('progress', { max: 100, 'aria-label': words.heads.bringing[0] })
  const stop = wordButton(words.stop, () => {
    stop.disabled = true
    work.stop()
  })
  return {
    work,
    element: panel(row(make('span', { className: 'set-about' }, face(work.person), make('span', { className: 'set-words' }, now, bar)), actions(stop))),
    show() {
      const { part, done, all, isShare } = work
      // Of a file only its length is known before.
      now.textContent = part !== 'history' || !all ? words.favouritesNow : isShare ? words.fileNow : words.historyNow(number.format(done), number.format(all))
      if (all) bar.value = (done / all) * 100
    },
  }
}

/** The parts from the top. */
const PARTS = ['work', 'stranger', 'failed', 'came', 'asking', 'nobody', 'passwords', 'more', 'signIn', 'others']

/** Whose things somebody wanted for this browser when they made it (people.mjs). */
const wished = () => prefs.getStringPref(lazy.WISHED, '')

/** Everything about moving in, for as long as the signal lasts. `header` is what stands above it, with the question. The
 * guide says with `next(label, isMain)` what its button for going on is called, and whether it is the main one. It asks for
 * one thing after the other, so there the passwords come only once the rest is here. */
export function movingParts(signal, { header, next, first }) {
  const { moving } = lazy
  const places = Object.fromEntries(PARTS.map(name => [name, make('div', { className: 'moving-part', 'aria-live': 'off' })]))
  /** Only what came is read out by itself. */
  const heard = make('p', { className: 'moving-heard', role: 'status' })
  const element = pressOnce(make('div', { className: 'moving' }, heard, ...Object.values(places)))

  /** What came while this was open: id → { favourites, history }. */
  const results = new Map()
  let people = []
  let came = []
  let sites = []
  /** What else this person had there, as panels of their own: the extensions and the settings. */
  let more = []
  /** Whose these are. */
  let moreOf = ''
  let chosen = null
  let isOpen = Boolean(lazy.me()) && !(first ?? wished())
  /** The other browser has somebody else now: { person, before, how }. */
  let stranger = null
  /** Whose things could not come at all. */
  let failed = null
  let isStarting = false
  let progress = null

  /** Somebody of whom nothing came does not stand in anybody's way. */
  const cameFrom = person => came.some(({ id, wasThere, byFile, missing }) => id === person.id && (wasThere || byFile || isLacking(missing)))
  /** Of each browser only one person can come. Two of them would get mixed up here. */
  const isTaken = person => !cameFrom(person) && people.some(one => one.browser.id === person.browser.id && cameFrom(one))
  /** Everybody whose things have come. When nothing came from anybody, those who were asked, of each browser the last one: their
   * passwords, settings and extensions can still be there. */
  function owners() {
    const theirs = people.filter(cameFrom)
    if (theirs.length) return theirs
    const asked = came.map(({ id }) => people.find(one => one.id === id)).filter(Boolean)
    return asked.filter(({ browser }, at) => asked.findIndex(one => one.browser.id === browser.id) === at)
  }

  async function bring({ id }, how = {}) {
    if (isStarting || moving.now.work) return
    isStarting = true
    try {
      // Somebody else may have signed in there since this window was opened.
      people = await lazy.peopleElsewhere()
      const person = people.find(one => one.id === id)
      // Somebody else of that browser can have come in another window.
      if (!person || isTaken(person)) return
      const before = how.isSure ? null : await moving.wasSomebodyElse(person)
      stranger = before === null ? null : { person, before, how }
      if (stranger) {
        show()
        // It stands above the button that was pressed. Whoever does not see it hears it, and the keyboard is there.
        heard.textContent = `${strangerOf(stranger)} ${words.strangerHint}`
        places.stranger.querySelector('button')?.focus()
        return
      }
      failed = null
      chosen = null
      isOpen = false
      results.delete(id)
      if (id === wished()) prefs.clearUserPref(lazy.WISHED)
      // Whoever has gone on to something else hears of it there.
      const isAway = () => signal.aborted && !window.closed
      moving.bringFrom(person, { ...how, from: window, late: LATE }).then(
        async ({ favourites, history, missing }) => {
          results.set(id, { favourites, history })
          heard.textContent = inShort({ favourites, history, missing })
          if (isAway()) say(heard.textContent, { button: [text.open, openMoving] })
          // Whoever was asked about another account had wanted more than this once.
          if (how.goesOn) await moving.follow(id, how.goesOn)
        },
        error => {
          console.error(error)
          failed = person
          if (isAway()) say(words.notDone, { button: [text.open, openMoving], picture: 'triangle-alert' })
        },
      )
    } catch (error) {
      console.error(error)
      failed = people.find(one => one.id === id) ?? null
    } finally {
      isStarting = false
      show()
    }
  }

  /** What there is to say about a file from which nothing came, and what can be pressed: nobody has to guess why. */
  function tellEmpty(path, { favourites, history, missing, isOther }) {
    const { programs } = favourites
    const { cleared, old } = history
    if (isOther) return say(words.notChrome, { picture: 'info', stays: true })
    if (cleared || programs.length) {
      const [sentence, label] = cleared ? heldBack(cleared) : programsLeft(programs.length)
      return say(sentence, { picture: 'circle-help', stays: true, button: [label, () => bringArchive(path, cleared ? { withCleared: true } : { withPrograms: true })] })
    }
    return say(old ? words.tooOld(amount(old, words.visit), old) : inShort({ favourites, history, missing }), { picture: 'info', stays: true })
  }

  /** The same for a file that Google has written (google-file.mjs). When something else goes on it comes after that. */
  async function bringArchive(path, how = {}) {
    if (moving.now.work) heard.textContent = words.comesNext
    try {
      const result = await moving.bringDownloaded(path, how)
      const { id, favourites, history, missing, isEmpty } = result
      results.set(id, { favourites, history, path })
      heard.textContent = inShort({ favourites, history, missing })
      // Of a file from which nothing came no line stands here. After any other one nobody has to be asked whose things to bring.
      if (isEmpty) tellEmpty(path, result)
      else {
        chosen = null
        if (signal.aborted && !window.closed) say(heard.textContent, { button: [text.open, openMoving] })
      }
      show()
    } catch (error) {
      console.error(error)
      say(words.notDone, { picture: 'triangle-alert' })
    }
  }

  async function back({ id }) {
    const { favourites, visits, changed, shared } = await moving.takeBack(id)
    results.delete(id)
    const sentence = favourites + visits ? words.gone(listOf(favourites, visits), favourites + visits) : words.nothingGone
    say(facts(sentence, changed && words.stayed, shared && words.shared(shared, number.format(shared))), { picture: 'undo-2' })
  }

  /** What is said before something is taken back. All that ever came from there goes, and the row may tell only of the last time. */
  async function willGo({ id, first }) {
    const { favourites, visits, changed, shared, isTouched } = await moving.whatGoes(id)
    const result = results.get(id)
    const isMore = result && favourites + visits > result.favourites.added + result.history.visits
    // Other browsers keep a history only for a while.
    const isOld = visits > 0 && dayOf(first) < dayOf(Date.now())
    const notes = [id === LINK && words.linkEnds, isTouched && (await whatEnds()), await whatLeaves({ favourites, visits }), isMore && words.willGoHint, changed > 0 && words.willStay, shared > 0 && words.willShare(shared, number.format(shared)), isOld && words.oldVisits].filter(Boolean)
    const all = favourites + visits
    const line = about('circle-help', words.willGo(listOf(favourites, visits), all))
    line.querySelector('.set-words').append(...notes.map(note => make('span', { className: 'set-hint' }, note)))
    return [line, all ? words.sure[all === 1 ? 0 : 1] : words.offTheList]
  }

  /** What the button is called that takes it back. */
  function takeBackOf({ favourites, shared, visits }) {
    const [oneFavourite, oneVisit, several] = words.takeBack
    return favourites + shared + visits > 1 ? several : visits ? oneVisit : oneFavourite
  }

  /** The switch may be drawn anew before the window looks into the memory again. When nothing else is wanted from there it all ends. */
  function noPhone(source) {
    source.phone = false
    return moving.wantPhone(source.id, false)
  }

  /* ---- What stands in each part */

  /** `set` hears what the person wants. Without an account the other browser knows nothing of a phone. */
  function phoneOf(person, isWanted, set) {
    if (!person.mail) return null
    const { element: line, show: turn } = switchRow(about('smartphone', words.phone, words.phoneHint), set)
    turn(isWanted)
    return line
  }

  /** Whether what is new there keeps coming, and when somebody looked last. */
  function followOf(person, { id, follow }) {
    const looked = follow && lazy.stateOf(id)?.looked
    const { element: line, show: turn } = switchRow(about('refresh-cw', words.follow, looked ? `${words.followHint} ${words.looked(hour.format(looked))}` : words.followHint), value => moving.follow(id, { all: value }))
    turn(follow)
    line.dataset.follow = id
    return line
  }

  /** The hour goes on in a line that stays. */
  function showLooked() {
    for (const line of places.came.querySelectorAll('[data-follow]')) {
      const looked = line.ariaChecked === 'true' && lazy.stateOf(line.dataset.follow)?.looked
      if (looked) line.querySelector('.set-hint').textContent = `${words.followHint} ${words.looked(hour.format(looked))}`
    }
  }

  /** The question, with one person ready. */
  function asking(person) {
    let phone = false
    const who = whoIs(person)
    const what = make('span', { className: 'set-about moving-what' }, words.what)
    const button = wordButton(
      words.bring,
      onceRead(() => bring(person, { phone })),
      { className: 'glass-button primary moving-go', autofocus: true },
    )
    button.ariaDescribedByElements = [who, what]
    return panel(row(who), phoneOf(person, phone, value => (phone = value)), row(what, button))
  }

  /** What there is to tell about one place, this time or altogether since the first time: a picture, one sentence as the title,
   * and the others below it. */
  function newsOf({ browser, first: since, latest, missing, byFile, wasThere, follow, came: { favourites, visits } }, result) {
    const isEmpty = !(favourites + visits)
    const isStopped = missing.includes('rest')
    const wrong = [missing.includes('phrase') && words.phrase, ...wentWrong(missing, { favourites, history: visits }), isStopped && !isEmpty && words.rest].filter(Boolean)
    const notes = []
    let title
    // It was all here before, or the favourites came from a file, which is a place of its own.
    if (isEmpty) title = byFile ? words.byFile : missing.length ? words.nothingYet : wasThere ? words.hadAll : words.nothingThere
    else if (result) {
      const { added, changed } = result.favourites
      title = resultOf(result)
      if (changed && added + result.history.visits) notes.push(words.changed(amount(changed, words.favourite), changed))
    } else title = words.came(listOf(favourites, visits), favourites + visits)
    if (missing.includes('off')) notes.push(words.off)
    if (result?.history.old) notes.push(words.tooOld(amount(result.history.old, words.visit), result.history.old))
    if (result?.favourites.leftOut) notes.push(words.leftOut(result.favourites.leftOut, number.format(result.favourites.leftOut)))
    if (result && browser && since < latest) notes.push(words.staysHere)
    // When there is nothing else to tell, what went wrong is the news.
    const isNews = wrong.length > 0 && (isEmpty || title === words.nothingNew)
    const [first, ...rest] = isNews ? wrong : [title, ...wrong]
    const again = missing.some(part => part in words.unread) ? words.again : isStopped ? (isEmpty ? words.bring : words.bringRest) : result || follow ? null : words.more
    return { picture: wrong.length || isStopped ? 'triangle-alert' : isEmpty ? 'info' : 'circle-check', title: first, notes: [...rest, ...notes], again }
  }

  function whatCame(source) {
    const { id, missing } = source
    const result = results.get(id)
    const person = people.find(one => one.id === id)
    const { picture, title, notes, again } = newsOf(source, result)
    if (source.goesOn && person && lazy.stateOf(id)?.why === 'nobody') notes.push(words.signedOut(person.browser.name))
    const where = words.from(source.browser ? named(source.browser) : words.theFile(quoted(source.name, { isFile: true })))
    const line = about(picture, title, facts(where, source.mail, nameOfDay(source.latest)))
    line.querySelector('.set-words').append(...notes.map(note => make('span', { className: 'set-hint' }, `${note}.`)))
    const gone = result?.favourites.gone
    const cleared = result?.history.cleared
    const programs = result?.favourites.programs ?? []
    // There is only one main button in a place, and in the guide that is the one for going on.
    const main = next || stranger ? 'glass-button' : 'glass-button primary'
    const isFree = person && !isTaken(person)
    // A file can be read once more as long as this window knows where it lies.
    const path = person ? null : result?.path
    const more = how => (person ? bring(person, how) : bringArchive(path, how))
    return [
      row(
        line,
        actions(
          (isFree || path) && again ? wordButton(again, () => more()) : null,
          source.canGo && source.favourites + source.shared + source.visits ? sureButton(takeBackOf(source), '', () => back(source), { danger: false, line, tell: () => willGo(source) }) : null,
        ),
      ),
      // Whoever does not want them is not asked again as soon as something else here changes.
      gone && (person || path) ? deletedHere(gone, () => more({ again: true }), () => (result.favourites.gone = 0)) : null,
      programs.length && path ? programsHere(programs, () => more({ withPrograms: true }), () => (result.favourites.programs = [])) : null,
      cleared && (person || path) ? clearedHere(cleared, () => more({ withCleared: person ? result.history.from : true }), () => (result.history.cleared = 0)) : null,
      missing.includes('locked')
        ? row(about('lock', words.locked, person ? words.lockedHint : ''), person ? wordButton(words.show, () => openFileSteps('favourites', person), { className: main }) : null)
        : null,
      isFree ? phoneOf(person, source.phone, value => (value ? bring(person, { phone: true }) : noPhone(source))) : null,
      isFree && lazy.canFollow(person) ? followOf(person, source) : null,
    ]
  }

  const notDone = person => panel(row(about('triangle-alert', words.notDone, words.notDoneHint), wordButton(words.again, () => bring(person), { className: 'glass-button primary' })))

  const strangerOf = ({ person, before }) => (before ? words.stranger(inside(person.browser.name), before) : words.newcomer(inside(person.browser.name), person.mail || person.name))

  const whoElse = asked =>
    panel(
      row(
        about('users', strangerOf(asked), words.strangerHint),
        actions(
          wordButton(text.no, () => {
            stranger = null
            // Otherwise it would be asked each time.
            if (asked.isFollowed) moving.follow(asked.person.id, { all: false, phone: false })
            // A switch that brought up this question goes back too.
            drawn.came = null
            show()
          }),
          wordButton(words.yes, () => bring(asked.person, { ...asked.how, isSure: true }), { className: 'glass-button primary' }),
        ),
      ),
    )

  /** For everybody whose things have come, a way to their passwords. */
  function passwords(owners) {
    const google = owners.find(({ mail, browser }) => mail && KEEPS_WITH_GOOGLE.includes(browser.id))
    return panel(
      row(
        about('key-round', words.passwords, words.passwordsHint),
        actions(
          google || !owners.length ? wordButton(words.fromGoogle, () => toGoogle(google, element, signal)) : null,
          ...owners.map(person => wordButton(words.fromBrowser(named(person.browser.name)), () => openFileSteps('passwords', person))),
          owners.length ? null : wordButton(words.fromPasswordFile, () => openFileSteps('passwords', null)),
        ),
      ),
    )
  }

  const signIn = () =>
    make(
      'section',
      { className: 'set-group' },
      make('h4', {}, words.signIn),
      make(
        'div',
        { className: 'moving-sites' },
        ...sites.map(address =>
          make(
            'button',
            { type: 'button', className: 'glass-button', title: address, on: { click: () => openWebLinkIn(address, 'tab') } },
            make('img', { src: `page-icon:${address}`, alt: '', width: 16, height: 16 }),
            siteOf(address),
          ),
        ),
      ),
      make('p', { className: 'set-hint' }, words.signInHint),
    )

  /** Everybody else, behind one line. */
  function others(rest) {
    const way = (picture, title, hint, press) => make('button', { type: 'button', className: 'set-row', on: { click: press } }, about(picture, title, hint), icon('chevron-right'))
    const hasPeople = has('people') && canPeople()
    const files = [
      way('download', words.fromAccount, words.fromAccountHint, () => openGoogleFile()),
      has('account') && canAccount() ? way('user-round', words.fromMozilla, words.fromMozillaHint, () => openAccount(windowOf(element))) : null,
      way('file', words.fromFile, words.fromFileHint, () => openFileSteps('favourites', null)),
      canPeople() ? way('archive', words.fromCopy, words.fromCopyHint, () => openCopies()) : null,
    ].filter(Boolean)
    if (!rest.length) return panel(...files)
    const line = person =>
      make(
        'button',
        {
          type: 'button',
          className: 'set-row',
          disabled: isTaken(person) && !hasPeople,
          on: {
            click() {
              if (isTaken(person)) return openPeopleFor(person)
              chosen = person
              isOpen = false
              show()
            },
          },
        },
        whoIs(person),
        isTaken(person) ? make('span', { className: 'set-hint' }, words.apart) : null,
        isTaken(person) && !hasPeople ? null : icon('chevron-right'),
      )
    const opener = make(
      'button',
      {
        type: 'button',
        className: 'set-row moving-more',
        'aria-expanded': String(isOpen),
        on: {
          click() {
            isOpen = !isOpen
            show()
            const line = element.querySelector('.moving-more')
            line.focus()
            // In a small window the list would open below its edge.
            if (isOpen) line.scrollIntoView({ block: 'start' })
          },
        },
      },
      about('users', words.others),
      icon(isOpen ? 'chevron-up' : 'chevron-down'),
    )
    if (!isOpen) return panel(opener)
    return panel(opener, ...rest.map(line), rest.some(isTaken) ? make('p', { className: 'set-hint moving-why' }, hasPeople ? words.apartHint : words.noOther) : null, ...files)
  }

  /** What each part was drawn from. */
  const drawn = {}

  /** Draws a part from what `state` says, and leaves it empty without one. As long as it would only say the same again it stays
   * as it is, with a question that is open in it and with the keyboard. */
  function put(name, state, draw) {
    const key = state ? JSON.stringify(state) : ''
    if (drawn[name] === key || (state && places[name].querySelector('[asking]'))) return
    drawn[name] = key
    places[name].replaceChildren(...(state ? [draw()].flat().filter(Boolean) : []))
  }

  function show() {
    if (signal.aborted) return
    const { work } = moving.now
    if (progress?.work !== work) {
      progress = work ? progressOf(work) : null
      places.work.replaceChildren(...(progress ? [progress.element] : []))
    }
    progress?.show()

    const isBack = work?.part === 'back'
    const isNew = !came.length && !work
    // They, or somebody else of the same browser, may have come in another window.
    if (chosen && (cameFrom(chosen) || isTaken(chosen))) chosen = null
    // When several people are here, nobody can say which of the others is this one.
    if (isNew && !failed) chosen ??= people.find(({ id }) => id === (first ?? wished())) ?? (lazy.me() ? null : people[0]) ?? null
    const rest = people.filter(person => person.id !== chosen?.id && !cameFrom(person))
    const whose = chosen ? [chosen] : came.length ? owners() : [work?.person].filter(one => one?.id)

    put('stranger', stranger && !work && [stranger.person.id, stranger.before], () => whoElse(stranger))
    put('failed', failed && !work && failed.id, () => notDone(failed))
    // When somebody looked there last is no reason to draw it anew.
    put('came', came.length && !work && [Boolean(stranger), came.map(({ looked, ...source }) => [source, results.get(source.id), lazy.stateOf(source.id)?.why, people.some(({ id }) => id === source.id)])], () => panel(...came.flatMap(whatCame)))
    showLooked()
    put('asking', chosen && !work && !stranger && chosen.id, () => asking(chosen))
    put('nobody', !people.length && isNew, () => panel(row(about('circle-help', words.nobody))))
    put('passwords', !isBack && (came.length || work || !people.length || !next) && whose.map(({ id, mail }) => [id, mail]), () => passwords(whose))
    put('more', came.length && !work && more.length && moreOf, () => more)
    put('signIn', came.length && !work && sites.length && sites, signIn)
    put('others', !work && [isOpen, rest.map(person => [person.id, isTaken(person)])], () => others(rest))

    const isLess = came.some(({ missing }) => isLacking(missing))
    const isAny = came.some(({ wasThere, came: { favourites, visits } }) => wasThere || favourites + visits > 0)
    const [title, hint] = words.heads[isBack ? 'leaving' : work ? 'bringing' : !came.length || chosen ? 'ask' : isLess ? 'notAll' : isAny ? 'here' : 'nothing']
    for (const [part, sentence] of [['h3', title], ['p', hint]]) {
      const line = header().querySelector(part)
      // Writing the same once more would have it read out again.
      if (line.textContent !== sentence) line.textContent = sentence
    }
    next?.(isNew && people.length ? 'notNow' : 'next', !((chosen || stranger) && !work))
  }

  /** Their extensions and settings are looked at once their favourites have come, and not before. If somebody else is there
   * now, these are not theirs any more. */
  async function lookForMore() {
    const theirs = []
    for (const person of owners()) if ((await moving.wasSomebodyElse(person)) === null) theirs.push(person)
    const ids = theirs.map(({ id }) => id).join()
    if (ids === moreOf || signal.aborted) return
    moreOf = ids
    // Until theirs are ready nobody else's stand there.
    more = []
    const from = ({ browser }) => (theirs.length > 1 ? browser.name : '')
    const parts = await Promise.all(theirs.flatMap(person => [extensionsPart, choicesPart].map(part => part(person, from(person)).catch(console.error))))
    if (moreOf !== ids) return
    more = parts.filter(Boolean)
    show()
  }

  /** Looks anew at what has come. */
  async function look() {
    const asked = moving.whatCame().catch(error => {
      console.error(error)
      return came
    })
    ;[came, sites] = await Promise.all([asked, oftenVisited().catch(() => [])])
    // Somebody else has signed in there, and nothing comes any more by itself. Whoever has only signed out will be back.
    const other = came.find(({ id, goesOn }) => goesOn && ['else', 'first'].includes(lazy.stateOf(id)?.why))
    if (other) people = await lazy.peopleElsewhere()
    const person = other && people.find(({ id }) => id === other.id)
    const before = person ? await moving.wasSomebodyElse(person) : null
    if (before !== null) stranger ??= { person, before, how: { phone: other.phone, goesOn: { all: other.follow, phone: other.followsPhone }, isOnlyPhone: !other.follow }, isFollowed: true }
    else if (stranger?.isFollowed) stranger = null
    show()
    await lookForMore()
  }

  async function begin() {
    people = await lazy.peopleElsewhere()
    // While something comes there is only that to see. What is here is looked at afterwards.
    if (moving.now.work) show()
    else await look()
  }

  function hear(_subject, _topic, what) {
    if (what === 'pictures') for (const image of element.querySelectorAll('.moving-sites img')) image.src = image.src
    else if (what === 'looked') showLooked()
    else if (moving.now.work) show()
    else look().catch(console.error)
  }
  Services.obs.addObserver(hear, moving.MOVED)
  signal.addEventListener('abort', () => Services.obs.removeObserver(hear, moving.MOVED))
  // While a question stood there nothing was drawn.
  element.addEventListener('answered', () => show())
  return { element, ready: begin(), bring, bringArchive }
}

/** Whether there is anybody whose things could come, so that the guide asks for them. */
export const hasOthers = async () => (await lazy.peopleElsewhere()).length > 0

export const forgetWish = () => prefs.clearUserPref(lazy.WISHED)

/* ---- The window */

/** With `archives`, the paths of files from Google, it begins with those, and with `id` with somebody of another browser (`how` as in
 * bringFrom). */
function fill(win, { archives = [], id, how } = {}) {
  const header = make('header', {}, iconTile('folder-open'), make('div', {}, make('h3'), make('p')))
  const { element, ready, bring, bringArchive } = movingParts(win.closed.signal, { header: () => header, first: id })
  win.body.classList.add('moving-body')
  win.body.append(header, element)
  ready.then(() => {
    if (win.isInFront) win.takeKeyboard()
    for (const path of archives) bringArchive(path)
    if (id) bring({ id }, how)
  })
}

const moving = { id: 'moving', title: words.title, icon: 'folder-open', size: { width: 680, height: 620 }, place: inTheMiddle, isSimple: true, fill: win => fill(win) }

export const openMoving = () => openWindow(moving)

/** Opens it and brings what is in these files from Google. */
export const bringGoogleFiles = archives => openWindow({ ...moving, fill: win => fill(win, { archives }) }, { anew: true })

/** Brings what was wanted from somebody whose account in the other browser is another one now. It asks about that first. After a yes it
 * goes on with what is new there too, as `how.goesOn` says (see follow in moving-in.sys.mjs). */
export const askBefore = (id, how) => openWindow({ ...moving, fill: win => fill(win, { id, how }) }, { anew: true })

/** A browser that somebody has just made for themselves begins with the things that they chose for it. Whoever has the guide in front of
 * them is asked there. */
export async function bringWished() {
  const id = wished()
  if (!id || !prefs.getBoolPref('custom.guide.done', false)) return
  // Once, and not in every window.
  forgetWish()
  await delayedStartupPromise
  openWindow({ ...moving, fill: win => fill(win, { id }) }, { anew: true })
}
