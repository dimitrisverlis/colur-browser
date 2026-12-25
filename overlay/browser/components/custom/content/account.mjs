/* The window for the account at Mozilla (account.sys.mjs): what it is, before Mozilla's own page opens, and afterwards what travels, with
 * which other devices, and how it ends. Also what arrives from another device, wherever somebody is at that moment. */

import { firstPlace, inTheMiddle } from './geometry.mjs'
import { icon, iconTile, make, wordButton } from './make.mjs'
import { about, pressOnce, sureButton, switchRow } from './setting-rows.mjs'
import { canShare } from './share.mjs'
import { language, text } from './texts.mjs'
import { say } from './toast.mjs'
import { hearLate, openWindow } from './windows.mjs'

const lazy = {}
ChromeUtils.defineLazyGetter(lazy, 'account', () => ChromeUtils.importESModule('resource://custom/account.sys.mjs'))
ChromeUtils.defineESModuleGetters(lazy, { PrivateBrowsingUtils: 'resource://gre/modules/PrivateBrowsingUtils.sys.mjs' })

const WORDS = {
  el: {
    title: 'Λογαριασμός Mozilla',
    about: 'Τα ίδια αγαπημένα, ιστορικό και κωδικοί εδώ και στον Firefox του κινητού ή άλλου υπολογιστή.',
    heads: {
      off: ['Τα ίδια σε όλες τις συσκευές σας', 'Για όποιον έχει στο κινητό ή σε άλλον υπολογιστή τον Firefox, ή και εκεί αυτόν τον browser.'],
      signing: ['Σύνδεση στη Mozilla', 'Συνεχίζουμε μόλις τελειώσετε στη σελίδα της.'],
      unfinished: ['Η σύνδεση δεν τελείωσε', 'Ίσως περιμένει να επιβεβαιώσετε το email σας, ή να γράψετε τον κωδικό σας.'],
      again: ['Χρειάζεται να συνδεθείτε ξανά', 'Άλλαξε ο κωδικός σας, ή έκλεισε η σύνδεση από άλλη συσκευή. Ό,τι ήρθε είναι εδώ.'],
      on: ['Μαζί με τις άλλες συσκευές σας', 'Ό,τι αλλάζετε εδώ αλλάζει και εκεί, και ανάποδα.'],
    },
    facts: [
      'Ο λογαριασμός ανήκει στη Mozilla, που φτιάχνει τη μηχανή αυτού του browser. Στη σελίδα και στα email της θα δείτε το όνομα Firefox.',
      'Πηγαίνουν αγαπημένα, ιστορικό, κωδικοί, διευθύνσεις και ανοιχτές σελίδες, κλειδωμένα. Η Mozilla δεν μπορεί να τα διαβάσει.',
      'Χρειάζεται δικός της κωδικός. Μόνο με τον λογαριασμό Google δεν γίνεται, και με το Chrome δεν συνδέεται.',
      'Ό,τι σβήνετε σε μία συσκευή σβήνεται και στις άλλες.',
      'Αν ξεχάσετε τον κωδικό, μπορεί να χαθούν όσα έχει ο λογαριασμός. Όσα είναι σε αυτόν τον υπολογιστή μένουν.',
      'Αυτός ο browser δεν έχει επίσημη σχέση με τη Mozilla ή τα προϊόντα της.',
    ],
    toPage: 'Σύνδεση',
    again: 'Σύνδεση ξανά',
    give: ['Συνδεθείτε στη σελίδα της Mozilla', 'Επάνω, δίπλα στο λουκέτο, πρέπει να γράφει accounts.firefox.com. Εκεί φτιάχνετε και καινούριο λογαριασμό.'],
    failed: 'Δεν έγινε. Δοκιμάστε ξανά αργότερα.',
    came: when => `Τελευταία φορά ${when}.`,
    today: hour => `σήμερα στις ${hour}`,
    onDay: (date, isFirst) => (isFirst ? `την ${date.replace(/^1 /, '1η ')}` : `στις ${date}`),
    first: 'Τώρα γίνεται η πρώτη φορά. Μπορεί να πάρει λίγα λεπτά.',
    working: 'Πηγαίνουν και έρχονται τώρα.',
    now: 'Ανανέωση τώρα',
    notNow: 'Δεν έγινε τώρα. Δοκιμάζουμε ξανά μόνοι μας',
    what: 'Τι πηγαίνει και έρχεται',
    whatHint: 'Αυτά τα διαλέγετε μόνο για αυτόν τον υπολογιστή. Στις άλλες συσκευές, και στον λογαριασμό, δεν αλλάζει τίποτα.',
    kinds: {
      favourites: ['star', 'Αγαπημένα'],
      history: ['history', 'Ιστορικό', 'Των τελευταίων 60 ημερών.'],
      passwords: ['key-round', 'Κωδικοί'],
      addresses: ['map-pin', 'Διευθύνσεις για φόρμες'],
      pages: ['app-window', 'Ανοιχτές σελίδες', 'Για να τις βρίσκετε από τη μία συσκευή στην άλλη.'],
    },
    devices: 'Οι συσκευές σας',
    this: 'Αυτός ο υπολογιστής',
    rename: 'Αλλαγή ονόματος',
    save: 'Αποθήκευση',
    nobody: 'Καμία άλλη συσκευή ακόμη',
    nobodyHint: 'Στο κινητό κατεβάστε τον Firefox, και συνδεθείτε εκεί με τον ίδιο λογαριασμό: τρεις γραμμές ή τρεις τελείες, και μετά «Σύνδεση».',
    seen: when => `Χρησιμοποιήθηκε ${when}`,
    names: { phone: 'κινητό', tablet: 'τάμπλετ', computer: 'υπολογιστής', '': 'συσκευή' },
    send: 'Στείλτε αυτή τη σελίδα',
    sent: name => `Η σελίδα πήγε στη συσκευή «${name}»`,
    notSent: 'Η σελίδα δεν στάλθηκε. Δοκιμάστε ξανά.',
    sendTo: name => `Αποστολή στη συσκευή «${name}»`,
    manage: ['Ο λογαριασμός στη Mozilla', 'Ο κωδικός σας, το κλειδί για όταν τον ξεχάσετε, και πώς κλείνει.'],
    leave: ['Αποσύνδεση', 'Όσα ήρθαν μένουν εδώ, και ο λογαριασμός μένει όπως είναι.'],
    sure: 'Ναι, αποσύνδεση',
    left: 'Η σύνδεση με τον λογαριασμό Mozilla σταμάτησε',

    asks: {
      other: mail => ['Θα ανακατευτούν τα πράγματα δύο λογαριασμών', `Εδώ ήταν πριν άλλος λογαριασμός. Αν συνεχίσετε με τον ${mail}, όσα είναι εδώ θα πάνε και σε εκείνον, και όσα έχει θα έρθουν εδώ.`],
      person: name => [`Αυτός ο λογαριασμός είναι ήδη στο άτομο «${name}»`, 'Αν συνεχίσετε, θα έχετε και οι δύο τα ίδια αγαπημένα, ιστορικό και κωδικούς.'],
    },
    apart: 'Για να μείνουν χωριστά, φτιάξτε άλλο άτομο από το μενού «Άτομα», και συνδεθείτε εκεί.',
    mix: 'Ναι, όλα μαζί',

    arrived: (count, from) => (count === 1 ? `Ήρθε μια σελίδα${from}` : `Ήρθαν ${count} σελίδες${from}`),
    from: name => ` από τη συσκευή «${name}»`,
    see: 'Δείτε τη',
    signAgain: 'Η Mozilla ζητά να συνδεθείτε ξανά στον λογαριασμό σας',
    gone: 'Ο λογαριασμός Mozilla αποσυνδέθηκε από αυτόν τον υπολογιστή. Ό,τι ήρθε είναι εδώ.',
    joined: name => `Στον λογαριασμό σας συνδέθηκε η συσκευή «${name}»`,
    asksIn: 'Κάποιος ζητά να συνδεθεί στον λογαριασμό σας στη Mozilla',
    look: 'Δείτε το',
  },
  en: {
    title: 'Mozilla account',
    about: 'The same favourites, history and passwords here and in Firefox on your phone or another computer.',
    heads: {
      off: ['The same on all of your devices', 'For whoever has Firefox on their phone or on another computer, or this browser there too.'],
      signing: ['Signing in to Mozilla', 'We go on as soon as you are done on its page.'],
      unfinished: ['The sign-in is not finished', 'It may be waiting for you to confirm your email, or to write your password.'],
      again: ['You need to sign in again', 'Your password has changed, or another device ended this sign-in. Everything that came is here.'],
      on: ['Together with your other devices', 'What you change here changes there too, and the other way round.'],
    },
    facts: [
      'The account belongs to Mozilla, who make the engine of this browser. Its page and its emails will say Firefox.',
      'Favourites, history, passwords, addresses and open pages travel, and they are locked. Mozilla cannot read them.',
      'It needs a password of its own. A Google account alone is not enough, and it does not connect with Chrome.',
      'What you delete on one device is deleted on the others too.',
      'If you forget the password, what is in the account can be lost. What is on this computer stays.',
      'This browser is not officially associated with Mozilla or its products.',
    ],
    toPage: 'Sign in',
    again: 'Sign in again',
    give: ["Sign in on Mozilla's page", 'At the top, beside the lock, it has to say accounts.firefox.com. You can also make a new account there.'],
    failed: 'That did not work. Try again later.',
    came: when => `Last time ${when}.`,
    today: hour => `today at ${hour}`,
    onDay: date => `on ${date}`,
    first: 'This is the first time. It can take a few minutes.',
    working: 'They are coming and going now.',
    now: 'Update now',
    notNow: 'That did not work just now. We try again by ourselves',
    what: 'What comes and goes',
    whatHint: 'You choose this for this computer alone. On your other devices, and in the account, nothing changes.',
    kinds: {
      favourites: ['star', 'Favourites'],
      history: ['history', 'History', 'Of the last 60 days.'],
      passwords: ['key-round', 'Passwords'],
      addresses: ['map-pin', 'Addresses for forms'],
      pages: ['app-window', 'Open pages', 'So that you find them on your other devices.'],
    },
    devices: 'Your devices',
    this: 'This computer',
    rename: 'Change the name',
    save: 'Save',
    nobody: 'No other device yet',
    nobodyHint: 'On your phone, get Firefox and sign in there with the same account: three lines or three dots, and then “Sign in”.',
    seen: when => `Last used ${when}`,
    names: { phone: 'phone', tablet: 'tablet', computer: 'computer', '': 'device' },
    send: 'Send this page',
    sent: name => `The page went to “${name}”`,
    notSent: 'The page was not sent. Please try again.',
    sendTo: name => `Send to “${name}”`,
    manage: ['The account at Mozilla', 'Your password, the key for when you forget it, and how the account is closed.'],
    leave: ['Sign out', 'What came stays here, and the account stays as it is.'],
    sure: 'Yes, sign out',
    left: 'You are signed out of your Mozilla account',

    asks: {
      other: mail => ['The things of two accounts would be mixed', `There was another account here before. If you go on with ${mail}, what is here goes to that one too, and what it has comes here.`],
      person: name => [`“${name}” has this account here already`, 'If you go on, both of you will have the same favourites, history and passwords.'],
    },
    apart: 'To keep them apart, make another person in the menu under “People”, and sign in there.',
    mix: 'Yes, all together',

    arrived: (count, from) => (count === 1 ? `A page has arrived${from}` : `${count} pages have arrived${from}`),
    from: name => ` from “${name}”`,
    see: 'See it',
    signAgain: 'Mozilla asks you to sign in to your account again',
    gone: 'Your Mozilla account was signed out on this computer. Everything that came is here.',
    joined: name => `“${name}” has signed in to your account`,
    asksIn: 'Somebody asks to sign in to your account at Mozilla',
    look: 'See what it is',
  },
}
const words = WORDS[language]

export { words as accountWords }

/** In a private window nobody signs in, and nothing of the other devices shows there. */
export const canAccount = () => !lazy.PrivateBrowsingUtils.isWindowPrivate(window) && Services.prefs.getBoolPref('identity.fxaccounts.enabled', false)

export const accountState = () => lazy.account.accountState()

/* ---- Parts */

const hour = new Intl.DateTimeFormat(language, { hour: '2-digit', minute: '2-digit', hour12: false })
const day = new Intl.DateTimeFormat(language, { day: 'numeric', month: 'long' })
const isToday = time => new Date(time).toDateString() === new Date().toDateString()
const whenOf = time => (isToday(time) ? words.today(hour.format(time)) : words.onDay(day.format(time), new Date(time).getDate() === 1))

const row = (...parts) => make('div', { className: 'set-row' }, ...parts)
const panel = (...rows) => make('div', { className: 'set-panel' }, ...rows.filter(Boolean))
const group = (title, ...parts) => make('section', { className: 'set-group' }, make('h4', {}, title), ...parts)
const hint = sentence => make('p', { className: 'set-hint' }, sentence)
const PICTURES = { phone: 'smartphone', tablet: 'smartphone', computer: 'monitor', '': 'monitor' }

/** Opens Mozilla's page, and gives back what closes it. `gone` hears when somebody has closed it before anything came of it. */
function openThere(address, gone) {
  const tab = gBrowser.addTrustedTab('about:blank')
  gBrowser.selectedTab = tab
  tab.addEventListener('TabClose', gone, { once: true })
  tab.linkedBrowser.fixupAndLoadURIString(address, { triggeringPrincipal: Services.scriptSecurityManager.createNullPrincipal({}) })
  tab.linkedBrowser.focus()
  return () => {
    tab.removeEventListener('TabClose', gone)
    if (tab.isConnected) gBrowser.removeTab(tab)
  }
}

/** Sends pages, { address, title }, to one of somebody's own devices. */
export async function sendTo({ id, name }, pages) {
  try {
    await lazy.account.send(id, pages)
    say(words.sent(name), { picture: 'circle-check' })
  } catch (error) {
    console.error(error)
    say(words.notSent, { picture: 'triangle-alert' })
  }
}

export const pageOf = ({ linkedBrowser: { currentURI }, label }) => ({ address: currentURI.spec, title: label })

/** Those to which a page can go at this moment. */
let there = []
export const devicesThere = () => there

/** So many of them have a line of their own in a list. */
const LINES = 3

/** The lines that send these pages to one of them, for the lists of the right button. */
export const toDevices = pages => (pages.length ? there.slice(0, LINES) : []).map(one => ({ icon: PICTURES[one.kind], words: words.sendTo(one.name), press: () => sendTo(one, pages) }))

/* ---- The window */

function fill(win) {
  const { signal } = win.closed
  const { account } = lazy
  const head = make('div', {}, make('h3'), make('p'))
  const place = pressOnce(make('div', { className: 'moving' }))
  win.body.classList.add('moving-body')
  win.body.append(make('header', {}, iconTile('user-round'), head), place)

  /** What it was drawn from. As long as it would only say the same again it stays, with the keyboard and with a question that is open. */
  let drawn = ''
  function show(kind, state, ...parts) {
    drawn = JSON.stringify([kind, state])
    for (const [at, line] of words.heads[kind].entries()) head.children[at].textContent = line
    place.replaceChildren(...parts.filter(Boolean))
    if (win.isInFront) win.takeKeyboard()
  }
  const failed = error => {
    console.error(error)
    say(words.failed, { picture: 'triangle-alert' })
  }

  /** While Mozilla's page is open this window lies away. It comes back by itself. */
  let close = null
  async function signIn() {
    try {
      const address = await account.signInAddress()
      close?.()
      close = openThere(address, () => {
        close = null
        win.show()
        draw().catch(console.error)
      })
      show('signing', '', panel(row(about('external-link', ...words.give), make('span', { className: 'set-about' }, icon('hourglass')))))
      win.minimise()
    } catch (error) {
      failed(error)
    }
  }
  const signInButton = label => wordButton(label, signIn, { className: 'glass-button primary moving-go', autofocus: true })

  /** One of the kinds of things that travel. */
  function kindRow(kind, without) {
    const [picture, title, note] = words.kinds[kind]
    const { element, show: turn } = switchRow(about(picture, title, note), value => account.choose(kind, value), { failed: () => failed(new Error(`Choosing ${kind}`)) })
    turn(!without.includes(kind))
    return element
  }

  function thisDevice(name) {
    const line = about('monitor', name, words.this)
    const change = wordButton(words.rename, () => {
      const field = make('input', { type: 'text', value: name, maxlength: 40, spellcheck: 'false', 'aria-label': words.rename })
      const save = () => {
        const now = field.value.trim()
        if (now && now !== name) account.rename(now)
        own.replaceWith(thisDevice(now || name))
      }
      field.addEventListener('keydown', ({ key }) => key === 'Enter' && save())
      const own = row(make('span', { className: 'glass-search' }, field), wordButton(words.save, save))
      own.setAttribute('asking', '')
      element.replaceWith(own)
      field.select()
      field.focus()
    })
    const element = row(line, change)
    return element
  }

  const otherDevice = one =>
    row(
      about(PICTURES[one.kind], one.name, [words.names[one.kind], one.seen && words.seen(whenOf(one.seen))].filter(Boolean).join('  ·  ')),
      one.canReceive && canShare([gBrowser.selectedTab]) ? wordButton(words.send, () => sendTo(one, [pageOf(gBrowser.selectedTab)])) : null,
    )

  function whole({ mail, last, isWorking, name, devices, without }) {
    const now = wordButton(words.now, async () => {
      now.disabled = true
      await account.lookNow().catch(error => {
        console.error(error)
        say(words.notNow, { picture: 'triangle-alert' })
      })
      now.disabled = false
    })
    return [
      panel(row(about('user-round', mail, isWorking ? words.working : last ? words.came(whenOf(last)) : words.first), now)),
      group(words.what, panel(...account.kinds.map(kind => kindRow(kind, without))), hint(words.whatHint)),
      group(words.devices, panel(thisDevice(name), ...devices.map(otherDevice), devices.length ? null : row(about('smartphone', words.nobody, words.nobodyHint)))),
      panel(
        row(about('key-round', ...words.manage), wordButton(text.open, async () => openWebLinkIn(await account.manageAddress(), 'tab'))),
        row(
          about('power', ...words.leave),
          sureButton(words.leave[0], words.sure, async () => {
            await account.signOut()
            say(words.left, { picture: 'info' })
          }),
        ),
      ),
    ]
  }

  async function draw() {
    const state = await account.accountState()
    if (signal.aborted) return
    const { kind } = state
    // Whoever is just signing in is not told that nothing is there yet.
    if (close && kind !== 'on') return
    if (close) {
      close()
      close = null
      win.show()
    }
    if (drawn === JSON.stringify([kind, state]) || (kind === 'on' && place.querySelector('[asking]'))) return
    if (kind === 'on') show(kind, state, ...whole(state))
    else if (kind === 'off') show(kind, state, make('ul', { className: 'moving-facts' }, ...words.facts.map(fact => make('li', {}, fact))), signInButton(words.toPage))
    else show(kind, state, state.mail ? panel(row(about('user-round', state.mail))) : null, signInButton(words.again), panel(row(about('power', ...words.leave), sureButton(words.leave[0], words.sure, () => account.signOut()))))
  }

  const hear = () => draw().catch(console.error)
  Services.obs.addObserver(hear, account.CHANGED)
  place.addEventListener('answered', hear)
  signal.addEventListener('abort', () => {
    Services.obs.removeObserver(hear, account.CHANGED)
    if (signal.reason !== 'unload') close?.()
  })
  hear()
}

const options = { id: 'account', title: words.title, icon: 'user-round', size: { width: 620, height: 640 }, place: inTheMiddle, fill }

export const openAccount = () => (canAccount() ? openWindow(options) : null)

/* ---- For the whole window */

/** Two accounts, or two people here, would have the same things from now on. Whoever closes this without an answer does not want that. */
function askAboutMixing({ mail, person, answer }) {
  const [title, note] = person ? words.asks.person(person) : words.asks.other(mail)
  openWindow(
    {
      id: 'account-asks',
      title: words.title,
      icon: 'users',
      size: { width: 520, height: 320 },
      place: firstPlace,
      isSimple: true,
      fill(win) {
        win.closed.signal.addEventListener('abort', () => answer(false))
        const mix = () => {
          answer(true)
          win.close()
        }
        const buttons = make('div', { className: 'people-foot' }, wordButton(words.mix, mix), wordButton(text.no, () => win.close(), { className: 'glass-button primary', autofocus: true }))
        win.body.classList.add('moving-body')
        win.body.append(pressOnce(make('div', { className: 'moving' }, panel(row(about('users', title, note))), hint(words.apart), buttons)))
      },
    },
    { anew: true },
  )
}

/** Pages that somebody has sent here lie in the background, as they do with Firefox. */
function openArrived(pages, from) {
  const tabs = pages.map(({ address }) => gBrowser.addWebTab(address))
  for (const tab of tabs) tab.attention = true
  const see = () => {
    const tab = tabs.find(one => one.isConnected)
    if (tab) gBrowser.selectedTab = tab
  }
  say(words.arrived(pages.length, from ? words.from(from) : ''), { picture: 'smartphone', button: [words.see, see], stays: true, isUnasked: true })
}

const TELL = {
  show: openAccount,
  arrived: ({ pages, from }) => openArrived(pages, from),
  again: () => say(words.signAgain, { picture: 'user-round', button: [text.open, openAccount], isUnasked: true }),
  gone: () => say(words.gone, { picture: 'info', button: [text.open, openAccount], isUnasked: true }),
  joined: ({ name }) => say(words.joined(name), { picture: 'smartphone', button: [text.open, openAccount], isUnasked: true }),
  asks: ({ address }) => say(words.asksIn, { picture: 'triangle-alert', button: [words.look, () => openWebLinkIn(address, 'tab')], stays: true, isUnasked: true }),
}

export function buildAccount() {
  // Firefox puts the account into its own menus. Those parts stay hidden, as when nobody can have one.
  gSync.init = () => gSync.onFxaDisabled()
  if (!canAccount()) return
  hearLate('custom-account-news', what => TELL[what.what](what))
  hearLate('custom-account-asks', askAboutMixing)
  const refresh = async () => (there = ((await accountState()).devices ?? []).filter(({ canReceive }) => canReceive))
  const hear = () => refresh().catch(console.error)
  Services.obs.addObserver(hear, lazy.account.CHANGED)
  window.addEventListener('unload', () => Services.obs.removeObserver(hear, lazy.account.CHANGED))
  hear()
}
