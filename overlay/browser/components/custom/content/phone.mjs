/* What somebody does with Chrome on the phone, here: the pages that are open there, and those they looked at last. The Chrome of
 * this computer hears of them, and there we read it (follow.sys.mjs). This window also says what is needed for that, and how a page
 * and the passwords get to the phone. */

import { accountState, accountWords, canAccount, devicesThere, openAccount, pageOf, sendTo } from './account.mjs'
import { bridgeLine, bridgeWords, canBridge, openBridge } from './bridge.mjs'
import { inside, named } from './browser-names.mjs'
import { has } from './features.mjs'
import { inTheMiddle } from './geometry.mjs'
import { helpLink, linkRow, linkState } from './google-connect.mjs'
import { isHome, noteTold } from './home.mjs'
import { iconTile, make, siteOf, wordButton } from './make.mjs'
import { askBefore, openMoving } from './moving.mjs'
import { waiting } from './moving-file.mjs'
import { openPhonePasswords, way } from './phone-passwords.mjs'
import { about, pressOnce, switchRow } from './setting-rows.mjs'
import { canShare, openShare } from './share.mjs'
import { canOpenOther, openOther } from './system.mjs'
import { language, text } from './texts.mjs'
import { say } from './toast.mjs'
import { hearLate, openWindow, windowOf } from './windows.mjs'

const lazy = {}
ChromeUtils.defineLazyGetter(lazy, 'moving', () => ChromeUtils.importESModule('resource://custom/moving-in.sys.mjs'))
ChromeUtils.defineESModuleGetters(lazy, {
  canFollow: 'resource://custom/old-browser.sys.mjs',
  devicesNow: 'resource://custom/follow.sys.mjs',
  isOpen: 'resource://custom/old-browser.sys.mjs',
  lookNow: 'resource://custom/follow.sys.mjs',
  lookSoon: 'resource://custom/follow.sys.mjs',
  pagesThere: 'resource://custom/account.sys.mjs',
  peopleElsewhere: 'resource://custom/old-browser.sys.mjs',
  PrivateBrowsingUtils: 'resource://gre/modules/PrivateBrowsingUtils.sys.mjs',
  stateOf: 'resource://custom/follow.sys.mjs',
})

const capital = words => words.replace(/^./, letter => letter.toLocaleUpperCase(language))

const WORDS = {
  el: {
    title: 'Κινητό',
    about: 'Όσα ανοίγετε εκεί στο Chrome, και πώς πάει μια σελίδα από εδώ εκεί.',
    heads: {
      pages: ['Από το κινητό σας', 'Όσα έχετε ανοιχτά εκεί, και όσα είδατε τελευταία.'],
      others: ['Από άλλη συσκευή σας', 'Όσα έχετε ανοιχτά εκεί, και όσα είδατε τελευταία.'],
      quiet: ['Από το κινητό σας', 'Δεν υπάρχει τίποτα καινούριο από εκεί.'],
      silent: ['Δεν ήρθε τίποτα από το κινητό ακόμη', 'Πιο κάτω γράφει τι χρειάζεται.'],
      unread: ['Δεν ήρθε τίποτα από το κινητό ακόμη', 'Πιο κάτω γράφει γιατί.'],
      off: ['Μαζί με το κινητό σας', 'Όσα ανοίγετε στο κινητό μπορούν να έρχονται και εδώ.'],
    },
    openOn: name => `Ανοιχτά τώρα: ${name}`,
    kinds: { phone: 'κινητό', tablet: 'τάμπλετ', computer: 'άλλος υπολογιστής', '': 'άλλη συσκευή' },
    lately: 'Όσα είδατε τελευταία',
    all: count => `Δείτε και τα υπόλοιπα (${count})`,
    bring: 'Να έρχονται όσα ανοίγω στο κινητό',
    bringHint: where => `Κάθε λίγα λεπτά, από ${where} αυτού του υπολογιστή, μαζί με όσα ανοίγετε σε άλλους υπολογιστές. Εκεί δεν αλλάζει τίποτα.`,
    closed: name => `Ανοίξτε και ${name}`,
    closedHint: 'Όσα ανοίγετε στο κινητό έρχονται μόνο όσο είναι ανοιχτό.',
    closedLinked: 'Όσο είναι κλειστό, έρχονται μόνο μία φορά τη μέρα, από την Google.',
    unread: name => `Κάτι από ${name} δεν διαβάζεται τώρα`,
    unreadHint: 'Δοκιμάζουμε ξανά κάθε λίγα λεπτά. Τα υπόλοιπα έρχονται κανονικά.',
    paused: 'Το Chrome ζητά να συνδεθείτε ξανά',
    pausedHint: 'Πατήστε εκεί «Επαλήθευση ταυτότητας». Ως τότε δεν έρχεται τίποτα καινούριο.',
    phrase: 'Έχετε βάλει δική σας φράση κρυπτογράφησης',
    managed: 'Ο λογαριασμός σας είναι από δουλειά ή σχολείο',
    onlyOpen: 'Έρχονται μόνο όσα είναι ανοιχτά στο κινητό, και όχι όσα είδατε και κλείσατε.',
    needs: 'Τι χρειάζεται',
    needsHistory: 'Για να έρχονται και όσα είδατε και κλείσατε',
    onComputer: name => `${capital(inside(name))} αυτού του υπολογιστή`,
    onPhone: name => `${capital(inside(name))} του κινητού, με τον ίδιο λογαριασμό`,
    ways: {
      computer: ['τρεις τελείες', 'Ρυθμίσεις', 'Εσείς και η Google', 'το όνομά σας', 'Ιστορικό και καρτέλες'],
      old: ['τρεις τελείες', 'Ρυθμίσεις', 'Εσείς και η Google', 'Συγχρονισμός και υπηρεσίες Google', 'Διαχειριστείτε τι θα συγχρονίζεται', 'Ιστορικό, και Ανοικτές καρτέλες'],
      phone: ['τρεις τελείες', 'Ρυθμίσεις', 'το όνομά σας', 'Ιστορικό και καρτέλες'],
    },
    typed: address => `Ή γράψτε εκεί, στη θέση για τη διεύθυνση: ${address}`,
    offAndOn: 'Αν φαίνεται ήδη ανοιχτό, κλείστε το και ανοίξτε το ξανά.',
    otherWay: 'Ανάψτε στις ρυθμίσεις του τον συγχρονισμό για το ιστορικό και για τις ανοιχτές καρτέλες.',
    isSilent: name => `Στη συσκευή «${name}» είναι τώρα κλειστό.`,
    noPhone: 'Δεν φαίνεται ακόμη κανένα κινητό με αυτόν τον λογαριασμό.',
    tryIt: 'Ανοίξτε μια σελίδα στο κινητό',
    tryItHint: 'Θα φανεί εδώ σε λίγα λεπτά. Έρχονται όσες ανοίγετε από εδώ και πέρα.',
    first: 'Φέρτε πρώτα τα πράγματά σας',
    firstHint: where => `Βρήκαμε τον λογαριασμό σας ${where}.`,
    nobody: 'Χρειάζεται το Chrome και σε αυτόν τον υπολογιστή',
    nobodyHint: 'Συνδεθείτε εκεί με τον λογαριασμό που έχετε στο κινητό, και ανοίξτε ξανά αυτό το παράθυρο.',
    account: {
      off: ['Έχετε τον Firefox στο κινητό;', 'Με λογαριασμό Mozilla έρχονται όσα έχει, και πάνε και εκεί όσα έχετε εδώ.'],
      on: 'Και από τον λογαριασμό σας στη Mozilla',
      again: ['Η Mozilla ζητά να συνδεθείτε ξανά', 'Ως τότε δεν έρχεται τίποτα από εκεί.'],
    },
    toPhone: 'Προς το κινητό',
    sendTo: name => `Αυτή η σελίδα στη συσκευή «${name}»`,
    send: 'Αποστολή',
    page: 'Αυτή η σελίδα στο κινητό',
    showCode: 'Κωδικός QR',
    passwords: 'Οι ίδιοι κωδικοί εδώ και στο κινητό',
    passwordsHint: 'Με ένα δωρεάν πρόγραμμα, το Bitwarden.',
    showHow: 'Δείτε πώς',
    stopped: {
      else: name => `${capital(inside(name))} συνδέθηκε άλλος λογαριασμός. Δεν φέρνουμε πια τίποτα από εκεί.`,
      nobody: name => `${capital(inside(name))} δεν είναι πια συνδεδεμένος κανείς. Μόλις συνδεθείτε ξανά, συνεχίζουμε.`,
      first: name => `${capital(inside(name))} συνδέθηκε ένας λογαριασμός. Αν είναι δικός σας, πείτε μας να συνεχίσουμε.`,
    },
    failed: 'Δεν έγινε. Δοκιμάστε ξανά.',
  },
  en: {
    title: 'Phone',
    about: 'What you open there in Chrome, and how a page gets from here to there.',
    heads: {
      pages: ['From your phone', 'What is open there, and what you looked at last.'],
      others: ['From another device of yours', 'What is open there, and what you looked at last.'],
      quiet: ['From your phone', 'There is nothing new from there.'],
      silent: ['Nothing has come from your phone yet', 'Below it says what is needed.'],
      unread: ['Nothing has come from your phone yet', 'Below it says why.'],
      off: ['Together with your phone', 'What you open on your phone can come here too.'],
    },
    openOn: name => `Open now: ${name}`,
    kinds: { phone: 'phone', tablet: 'tablet', computer: 'another computer', '': 'another device' },
    lately: 'What you looked at last',
    all: count => `See the other ${count}`,
    bring: 'Bring what I open on my phone',
    bringHint: where => `Every few minutes, from ${where} on this computer, together with what you open on other computers. Nothing changes there.`,
    closed: name => `Open ${name} too`,
    closedHint: 'What you open on your phone comes here only while it is open.',
    closedLinked: 'As long as it is closed they come only once a day, from Google.',
    unread: name => `Something in ${name} cannot be read just now`,
    unreadHint: 'We try again every few minutes. The rest keeps coming.',
    paused: 'Chrome asks you to sign in again',
    pausedHint: "Press “Verify it's you” there. Until then nothing new comes.",
    phrase: 'You have an encryption phrase of your own',
    managed: 'Your account is from work or school',
    onlyOpen: 'Only what is open on the phone comes, and not what you looked at and closed.',
    needs: 'What is needed',
    needsHistory: 'So that what you looked at and closed comes too',
    onComputer: name => `In ${name} on this computer`,
    onPhone: name => `In ${name} on the phone, with the same account`,
    ways: {
      computer: ['three dots', 'Settings', 'You and Google', 'your name', 'History and tabs'],
      old: ['three dots', 'Settings', 'You and Google', 'Sync and Google services', 'Manage what you sync', 'History, and Open tabs'],
      phone: ['three dots', 'Settings', 'your name', 'History and tabs'],
    },
    typed: address => `Or write there, in the place for the address: ${address}`,
    offAndOn: 'If it seems to be on already, turn it off and on again.',
    otherWay: 'In its settings, turn on sync for the history and for open tabs.',
    isSilent: name => `On “${name}” it is turned off now.`,
    noPhone: 'No phone with this account can be seen yet.',
    tryIt: 'Open a page on the phone',
    tryItHint: 'It will show up here in a few minutes. Those that you open from now on will come.',
    first: 'Bring your things first',
    firstHint: where => `We found your account ${where}.`,
    nobody: 'This needs Chrome on this computer too',
    nobodyHint: 'Sign in there with the account that you have on your phone, and open this window again.',
    account: {
      off: ['Is Firefox on your phone?', 'With a Mozilla account everything it has comes here, and what you have here goes there too.'],
      on: 'From your account at Mozilla too',
      again: ['Mozilla asks you to sign in again', 'Until then nothing comes from there.'],
    },
    toPhone: 'To your phone',
    sendTo: name => `This page on “${name}”`,
    send: 'Send',
    page: 'This page on your phone',
    showCode: 'QR code',
    passwords: 'The same passwords here and on your phone',
    passwordsHint: 'With a free program, Bitwarden.',
    showHow: 'Show me how',
    stopped: {
      else: name => `Another account is signed in to ${name} now. Nothing comes from there any more.`,
      nobody: name => `Nobody is signed in to ${name} any more. As soon as you sign in again, we go on.`,
      first: name => `An account has signed in to ${name}. If it is yours, tell us to go on.`,
    },
    failed: 'That did not work. Please try again.',
  },
}
const words = WORDS[language]

export { words as phoneWords }

/** What is on somebody's phone does not show in a private window, and nothing begins there that stays. */
export const canPhone = () => !lazy.PrivateBrowsingUtils.isWindowPrivate(window)

/* ---- Pages */

const hour = new Intl.DateTimeFormat(language, { hour: '2-digit', minute: '2-digit', hour12: false })
const shortDay = new Intl.DateTimeFormat(language, { day: 'numeric', month: 'long' })
const dayOf = time => new Date(time).setHours(0, 0, 0, 0)
const whenOf = time => (dayOf(time) === dayOf(Date.now()) ? hour.format(time) : shortDay.format(time))

const facts = (...parts) => parts.filter(Boolean).join('  ·  ')

function pageRow({ address, title, when }, device) {
  const open = event => {
    if (event.type === 'auxclick' && event.button !== 1) return
    const where = BrowserUtils.whereToOpenLink(event)
    // Whatever somebody looks at now stays.
    openWebLinkIn(address, where === 'current' && !isHome(gBrowser.selectedBrowser) ? 'tab' : where)
  }
  return make(
    'li',
    { className: 'glass-row' },
    make(
      'button',
      { type: 'button', className: 'glass-page', title: address, on: { click: open, auxclick: open } },
      make('img', { src: `page-icon:${address}`, alt: '', width: 20, height: 20, loading: 'lazy' }),
      make('span', { className: 'glass-title' }, title || siteOf(address)),
      make('span', { className: 'glass-note' }, facts(siteOf(address), device, when ? whenOf(when) : '')),
    ),
  )
}

/** So many show at first. Some people have hundreds of pages open on their phone. */
const FIRST = 6

/** `opened` holds the lists of which somebody wanted to see all, by their `id`. */
function listOf(id, title, rows, opened) {
  const count = opened.has(id) ? rows.length : FIRST
  const list = make('ul', { className: 'glass-list' }, ...rows.slice(0, count))
  const rest = rows.slice(count)
  const more = wordButton(words.all(rest.length), () => {
    opened.add(id)
    more.remove()
    list.append(...rest)
    rest[0].querySelector('button').focus()
  })
  return make('section', { className: 'set-group phone-pages' }, make('h4', {}, title), list, rest.length ? more : null)
}

const nameOf = ({ name, kind }) => name || words.kinds[kind]
const isPhone = ({ kind }) => kind === 'phone' || kind === 'tablet'

/* ---- What there is to know */

const isChrome = ({ browser }) => browser.id.startsWith('chrome')

/** Whose phone it is: first whoever is followed for that already, also when they have signed out for the moment, then somebody whose
 * things have come, or else somebody who is signed in and whose things could come. A phone has Chrome sooner than another browser. */
function whoseIn(people, sources) {
  const sourceOf = ({ id }) => sources.find(source => source.id === id)
  const able = people.filter(person => lazy.canFollow(person)).sort((a, b) => isChrome(b) - isChrome(a))
  const signedIn = able.filter(({ mail }) => mail)
  const person = able.find(one => sourceOf(one)?.phone && sourceOf(one).goesOn) ?? signedIn.find(sourceOf) ?? signedIn[0]
  return { person, source: person && sourceOf(person) }
}

/** Whose phone it is, what came from it, and what stands in the way. */
async function look() {
  const { moving } = lazy
  const [people, sources, seen, google, wasCleared, mozilla, firefoxes] = await Promise.all([
    lazy.peopleElsewhere(),
    moving.whatCame(),
    moving.pagesElsewhere(20),
    linkState(),
    moving.wasClearedElsewhere(),
    has('account') && canAccount() ? accountState() : null,
    lazy.pagesThere().catch(() => []),
  ])
  const { person, source } = whoseIn(people, sources)
  const { hears = false, obstacles = {}, isOther = false, why, isUnread = false, lacks = [] } = (person && lazy.stateOf(person.id)) ?? {}
  const isOn = Boolean(source?.phone && source.goesOn && !isOther)
  // What somebody has cleared here does not stand here either.
  const there = [...lazy.devicesNow(), ...firefoxes]
  const all = await Promise.all(there.map(async device => ({ ...device, pages: await moving.notCleared(device.pages) })))
  // Those that are phones come first.
  const devices = all.filter(({ pages }) => pages.length).sort((a, b) => isPhone(b) - isPhone(a))
  const isShown = new Set(devices.flatMap(({ pages }) => pages.map(({ address }) => address)))
  const lately = seen.filter(({ address }) => !isShown.has(address))
  // What is written in the settings of other browsers like it means something else.
  const { isOldKind = false, hasHistory, hasPhrase, isManaged, isPaused } = person && isChrome(person) ? obstacles : { hasPhrase: obstacles.hasPhrase }
  return {
    person,
    source,
    google,
    mozilla: mozilla && { kind: mozilla.kind, mail: mozilla.mail },
    isOn,
    stopped: isOther ? why : '',
    devices,
    lately,
    hasPhone: [...devices, ...lately].some(isPhone),
    // Only here nothing of it is to be seen any more. What was cleared can also have come from another computer, so there has to be a phone.
    wasCleared: there.some(one => isPhone(one) && (wasCleared || one.pages.length)),
    phones: all.filter(isPhone),
    isClosed: isOn && !(await lazy.isOpen(person)),
    // What is open there, or what was looked at.
    lacksDevices: isUnread,
    isUnread: isOn && (isUnread || lacks.includes('history')),
    isOldKind,
    hears,
    // Whatever stands in the way of the history altogether comes before a switch that is off.
    lacksHistory: isOn && hears && hasHistory === false && !hasPhrase && !isManaged,
    isPaused: Boolean(isOn && isPaused),
    onlyOpen: !isOn ? '' : hasPhrase ? 'phrase' : isManaged ? 'managed' : '',
  }
}

/** Whether what somebody opens on the phone should come here. For that its older pages come first, and nothing else. `follow` is
 * whether everything that is new keeps coming already. */
async function turn({ id }, { follow }, isWanted) {
  const { moving } = lazy
  if (!isWanted) return moving.wantPhone(id, false)
  // Somebody else can have signed in there since this window was drawn. Before anything of theirs is looked at the other window asks.
  const person = (await lazy.peopleElsewhere()).find(one => one.id === id)
  if (!person?.isKnown) throw new Error('Nobody can say now who is signed in there')
  const how = { phone: true, isOnlyPhone: true }
  if ((await moving.wasSomebodyElse(person)) !== null) return askBefore(id, { ...how, goesOn: { all: follow, phone: true } })
  await moving.bringFrom(person, how)
  await moving.follow(id, { phone: true })
}

/* ---- The window */

const row = (...parts) => make('div', { className: 'set-row' }, ...parts)
const panel = (...rows) => make('div', { className: 'set-panel' }, ...rows.filter(Boolean))
const LINKED = 'custom-google-link'
const ACCOUNT = 'custom-account'
const BRIDGE = 'custom-bridge'
/** Where Chrome has the switch for it, for the new and for the old kind of sign-in. No other program can open that page. */
const SWITCHES = { computer: 'chrome://settings/account', old: 'chrome://settings/syncSetup/advanced' }
/** While something is still missing, whoever has just switched it on there wants to see that here. */
const SOON_AGAIN = 20_000

/** What has to be turned on, in which places, when nothing comes from a phone, or no history. What can be seen from here to be right is
 * marked. */
function needs({ person, silent, hasPhones, lacks, isOldKind, hears, lacksHistory }) {
  const { name } = person.browser
  const hint = sentence => make('p', { className: 'set-hint' }, sentence)
  const step = (title, ...parts) => make('li', {}, make('div', {}, make('strong', {}, title), ...parts.filter(Boolean)))
  const list = (title, ...steps) => make('section', { className: 'set-group' }, make('h4', {}, title), make('ol', { className: 'moving-steps' }, ...steps))
  const kind = isOldKind ? 'old' : 'computer'
  // The one switch there stands for several things, and shows as on when any one of them is.
  const here = isChrome(person) ? [way(words.ways[kind]), lacksHistory && !isOldKind ? hint(words.offAndOn) : null, hint(words.typed(SWITCHES[kind]))] : [hint(words.otherWay)]
  const first = step(words.onComputer(name), ...here)
  first.toggleAttribute('done', hears && !lacksHistory)
  if (!lacks) return list(words.needsHistory, first)
  const there = isChrome(person) ? way(words.ways.phone) : hint(words.otherWay)
  return list(words.needs, first, step(words.onPhone(name), there, silent ? hint(words.isSilent(silent)) : hasPhones ? null : hint(words.noPhone)), step(words.tryIt, hint(words.tryItHint)))
}

const PARTS = ['lists', 'source', 'needs', 'toPhone']

function fill(win) {
  const { signal } = win.closed
  const head = make('div', {}, make('h3'), make('p'))
  const places = Object.fromEntries(PARTS.map(name => [name, make('div', { className: 'moving-part' })]))
  win.body.classList.add('moving-body')
  win.body.append(make('header', {}, iconTile('smartphone'), head), pressOnce(make('div', { className: 'moving' }, ...Object.values(places))))

  /** What each part was drawn from. One that would only say the same again stays as it is: somebody may have opened a list in it, be
   * about to press something, or have the keyboard there. */
  const drawn = {}
  function put(name, state, draw) {
    const key = state ? JSON.stringify(state) : ''
    if (drawn[name] === key || (state && places[name].querySelector('[asking]'))) return
    drawn[name] = key
    places[name].replaceChildren(...(state ? [draw()].flat().filter(Boolean) : []))
  }

  function setHead(name) {
    for (const [at, line] of words.heads[name].entries()) if (head.children[at].textContent !== line) head.children[at].textContent = line
  }

  const opened = new Set()
  function putLists(devices, lately) {
    const { scrollTop } = win.body
    const at = places.lists.contains(document.activeElement) ? document.activeElement.title : ''
    const several = new Set([...devices, ...lately].map(({ name }) => name)).size > 1
    put('lists', [devices, lately], () => [
      ...devices.map(device => listOf(device.id, words.openOn(nameOf(device)), device.pages.map(page => pageRow(page)), opened)),
      lately.length ? listOf('', words.lately, lately.map(page => pageRow(page, several ? nameOf(page) : '')), opened) : null,
    ])
    if (at && !places.lists.contains(document.activeElement)) [...places.lists.querySelectorAll('.glass-page')].find(({ title }) => title === at)?.focus()
    win.body.scrollTop = scrollTop
  }

  /** From where it comes, and what is missing for that. */
  function source({ person, source: from, google, mozilla, isOn, stopped, isClosed, isUnread, isPaused, onlyOpen }) {
    const link = [linkRow(google), accountRow(mozilla, isOn)]
    // Whoever has their phone's pages from Mozilla does not need Chrome for them.
    if (!person) return panel(mozilla?.kind === 'on' ? null : row(about('circle-help', words.nobody, words.nobodyHint)), ...link)
    const { name } = person.browser
    if (!from) return panel(row(about('folder-open', words.first, words.firstHint(inside(name))), wordButton(text.open, openMoving, { className: 'glass-button primary' })), ...link)
    const open = canOpenOther(person) ? wordButton(text.open, () => openOther(person)) : null
    if (stopped === 'nobody') return panel(row(about('users', words.stopped.nobody(name)), open), ...link)
    // The question about somebody else stands in the window for moving in.
    if (stopped) return panel(row(about('users', words.stopped[stopped](name)), wordButton(text.open, openMoving)), ...link)
    const { element, show } = switchRow(
      about('smartphone', words.bring, words.bringHint(named(name))),
      value => {
        const work = turn(person, from, value)
        if (value) {
          drawn.source = ''
          places.source.replaceChildren(waiting())
        }
        return work.finally(draw)
      },
      { failed: () => say(words.failed, { picture: 'triangle-alert' }) },
    )
    show(isOn)
    return panel(
      element,
      isPaused ? row(about('triangle-alert', words.paused, words.pausedHint), open) : isClosed ? row(about('info', words.closed(named(name)), google.isOn ? words.closedLinked : words.closedHint), open) : null,
      isUnread ? row(about('triangle-alert', words.unread(named(name)), words.unreadHint)) : null,
      onlyOpen ? row(about('lock', words[onlyOpen], words.onlyOpen)) : null,
      ...link,
    )
  }

  /** The way to the account at Mozilla, for whoever has Firefox on their phone. With Chrome on it nobody is asked about that. */
  function accountRow(mozilla, isOn) {
    const { kind, mail } = mozilla ?? {}
    if (!mozilla || (kind === 'off' && isOn)) return null
    const [title, note] = kind === 'on' ? [words.account.on, mail] : (words.account[kind] ?? words.account.off)
    return row(about(kind === 'again' ? 'triangle-alert' : 'user-round', title, note), wordButton(text.open, ({ currentTarget }) => openAccount(windowOf(currentTarget))))
  }

  /** The page that is in front now. Some change their title all the time, and only that is written anew then. */
  async function putToPhone() {
    const { selectedTab: tab } = gBrowser
    const hasPage = canShare([tab])
    const devices = hasPage && has('account') ? devicesThere() : []
    const favourites = has('bridge') && canBridge() ? await bridgeLine() : ''
    if (signal.aborted || tab !== gBrowser.selectedTab) return
    put('toPhone', { hasPage, devices, favourites }, () =>
      make(
        'section',
        { className: 'set-group' },
        make('h4', {}, words.toPhone),
        panel(
          hasPage ? row(about('share-2', words.page, tab.label), wordButton(words.showCode, () => openShare([gBrowser.selectedTab]))) : null,
          ...devices.map(one => row(about('smartphone', words.sendTo(one.name), accountWords.names[one.kind]), wordButton(words.send, () => sendTo(one, [pageOf(gBrowser.selectedTab)])))),
          favourites ? row(about('star', bridgeWords.title, favourites), wordButton(text.open, openBridge)) : null,
          has('passwords') ? row(about('key-round', words.passwords, words.passwordsHint), wordButton(words.showHow, openPhonePasswords)) : null,
        ),
      ),
    )
    if (hasPage) places.toPhone.querySelector('.set-hint').textContent = tab.label
  }

  let turnOf = 0
  let isLacking = false
  async function draw() {
    const mine = ++turnOf
    const { devices, lately, hasPhone, wasCleared, phones, isOn, isOldKind, hears, lacksHistory, lacksDevices, isPaused, ...rest } = await look()
    if (signal.aborted || mine !== turnOf) return
    const lacks = isOn && !hasPhone && !wasCleared && !lacksDevices
    const { person, source: from, google, mozilla, stopped, isClosed } = rest
    isLacking = lacks || lacksHistory || isPaused || isClosed
    // From here on the home page does not have to say it.
    if (lacks) noteTold()
    setHead(hasPhone ? 'pages' : devices.length + lately.length ? 'others' : !isOn ? 'off' : lacks ? 'silent' : lacksDevices ? 'unread' : 'quiet')
    putLists(devices, lately)
    // Only what shows there counts, and not when that browser was used last, or how much has come from it.
    const shown = { id: person?.id, browser: person?.browser.name, hasSource: Boolean(from), follow: from?.follow, google, mozilla, isOn, stopped, isClosed, isUnread: rest.isUnread, isPaused, onlyOpen: rest.onlyOpen }
    put('source', shown, () => source({ ...rest, isOn, isPaused }))
    const silent = phones.find(one => one.isSilent)
    const needed = { silent: silent && nameOf(silent), hasPhones: phones.length > 0, lacks, isOldKind, hears, lacksHistory }
    put('needs', (lacks || lacksHistory) && { id: person.id, ...needed }, () => needs({ person, ...needed }))
    if (win.isInFront && !win.frame.contains(document.activeElement)) win.takeKeyboard()
  }
  const drawAnew = () => draw().catch(console.error)

  const hear = (_subject, _topic, what) => {
    if (what === 'pictures') for (const image of places.lists.querySelectorAll('.glass-page img')) image.src = image.src
    else if (what && what !== 'looked' && !lazy.moving.now.work) drawAnew()
  }
  Services.obs.addObserver(hear, lazy.moving.MOVED)
  const hearAccount = () => {
    drawAnew()
    putToPhone()
  }
  Services.obs.addObserver(drawAnew, LINKED)
  Services.obs.addObserver(hearAccount, ACCOUNT)
  Services.obs.addObserver(putToPhone, BRIDGE)
  for (const type of ['TabSelect', 'TabAttrModified']) gBrowser.tabContainer.addEventListener(type, putToPhone, { signal })
  // Chrome can have been opened meanwhile, and while a question stood there nothing was drawn.
  window.addEventListener('activate', drawAnew, { signal })
  win.body.addEventListener('answered', drawAnew)
  const again = setInterval(() => {
    if (isLacking) lazy.lookNow()
    helpLink()
  }, SOON_AGAIN)
  signal.addEventListener('abort', () => {
    Services.obs.removeObserver(hear, lazy.moving.MOVED)
    Services.obs.removeObserver(drawAnew, LINKED)
    Services.obs.removeObserver(hearAccount, ACCOUNT)
    Services.obs.removeObserver(putToPhone, BRIDGE)
    clearInterval(again)
  })

  // Until we know how things stand there is only this to see.
  setHead('off')
  places.source.replaceChildren(waiting())
  putToPhone()
  drawAnew()
  lazy.lookNow()
}

const phone = { id: 'phone', title: words.title, icon: 'smartphone', size: { width: 620, height: 640 }, place: inTheMiddle, fill }

export const openPhone = () => (canPhone() ? openWindow(phone) : null)

/* ---- For the whole window */

const STOPPED = 'custom-follow-stopped'

/** Whoever comes back to this window finds what is new, and hears when it ended. */
export function buildPhone() {
  window.addEventListener('activate', () => lazy.lookSoon())
  hearLate(STOPPED, ({ browser, why }) => say(words.stopped[why](browser), { picture: 'triangle-alert', button: why === 'nobody' ? undefined : [text.open, openMoving] }))
}
