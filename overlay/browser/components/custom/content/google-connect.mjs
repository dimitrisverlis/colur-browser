/* What somebody sees of the link to their Google account (google-link.sys.mjs): a row in the window for the phone, the window in which
 * they are told what it is before Google's own page asks them for the permission, and a message when it ends. */

import { firstPlace } from './geometry.mjs'
import { icon, iconTile, make, wordButton } from './make.mjs'
import { about, pressOnce, sureButton } from './setting-rows.mjs'
import { askByItself } from './moving-file.mjs'
import { canOpenOther, openInOther } from './system.mjs'
import { language, text } from './texts.mjs'
import { say } from './toast.mjs'
import { hearLate, openWindow, windowOf } from './windows.mjs'

const lazy = {}
ChromeUtils.defineLazyGetter(lazy, 'link', () => ChromeUtils.importESModule('resource://custom/google-link.sys.mjs'))
ChromeUtils.defineESModuleGetters(lazy, { keepOut: 'resource://custom/driving/closed.sys.mjs', peopleElsewhere: 'resource://custom/old-browser.sys.mjs' })

const WORDS = {
  el: {
    off: ['Και χωρίς το Chrome αυτού του υπολογιστή', 'Μία φορά τη μέρα, από τον λογαριασμό σας στην Google.'],
    connect: 'Σύνδεση',
    on: 'Μία φορά τη μέρα από την Google',
    waiting: 'Η Google ετοιμάζει το πρώτο αρχείο. Μπορεί να πάρει από λίγα λεπτά ως μερικές μέρες.',
    came: when => `Ήρθαν τελευταία φορά ${when}.`,
    today: hour => `σήμερα στις ${hour}`,
    dated: (date, isFirst) => (isFirst ? `την ${date.replace(/^1 /, '1η ')}` : `στις ${date}`),
    lasts: (date, isFirst) => `Η άδεια ισχύει ως ${isFirst ? `την ${date.replace(/^1 /, '1η ')}` : `τις ${date}`}.`,
    onlyFor: list => `Μόνο ${list}.`,
    noHistory: 'Εδώ δεν κρατάτε ιστορικό, οπότε δεν έρχεται.',
    stuck: list => `Κάτι δεν πάει καλά, και δεν έρχονται: ${list}. Δοκιμάζουμε ακόμη.`,
    renew: 'Ανανέωση',
    disconnect: 'Αποσύνδεση',
    sure: 'Ναι, να σταματήσει',
    stays: 'Όσα ήρθαν μένουν εδώ.',
    ended: {
      over: 'Η άδεια για την Google έληξε',
      taken: 'Η άδεια για την Google δεν ισχύει πια',
      shut: 'Το κλειδί για την Google δεν ανοίγει σε αυτόν τον υπολογιστή',
      once: 'Ήρθαν όσα έχει η Google',
      some: 'Δεν ήρθαν όλα από την Google',
      nothing: 'Δεν ήρθε τίποτα από την Google',
    },
    soon: when => `Η άδεια για την Google λήγει ${when}. Μετά δεν έρχονται πια τα καινούρια`,
    again: 'Σύνδεση ξανά',
    locked: 'Στο Chrome έχετε βάλει δική σας φράση κρυπτογράφησης, και η Google δεν μπορεί να διαβάσει τι έχει μέσα.',
    closed: {
      SERVICE_DISABLED: ['Στο έργο σας είναι κλειστό το Data Portability API', 'Ανοίξτε το στη σελίδα της Google. Μετά συνεχίζει μόνο του.'],
      BILLING_DISABLED: ['Η Google ζητά λογαριασμό χρέωσης για το έργο σας', 'Στη σελίδα της γράφει αν και πόσο χρεώνει. Μετά συνεχίζει μόνο του.'],
    },
    toPage: 'Άνοιγμα της σελίδας',
    unheard: 'Εδώ σταμάτησε. Η Google δεν απαντά τώρα, και θα το μάθει μόλις απαντήσει',

    title: 'Σύνδεση με την Google',
    head: ['Μία φορά τη μέρα από την Google', 'Αγαπημένα, λίστα ανάγνωσης και ιστορικό, από όλες τις συσκευές σας.'],
    facts: [
      'Διαβάζουμε μόνο αυτά τα τρία, για να τα βρίσκετε και εδώ. Στην Google δεν αλλάζει και δεν σβήνεται τίποτα.',
      'Μένουν μόνο σε αυτόν τον υπολογιστή. Κανείς άλλος δεν τα βλέπει.',
      'Κωδικοί και κάρτες δεν έρχονται.',
      'Η Google θα ρωτήσει για πόσο καιρό. Διαλέξτε 180 ημέρες. Σταματά όποτε θέλετε, από εδώ ή από τον λογαριασμό σας.',
    ],
    first: 'Η τωρινή άδεια σταματά πρώτα, γιατί η Google δεν δίνει δεύτερη.',
    firstEnded: 'Σταμάτησε και η προηγούμενη σύνδεση. Μπορείτε να δοκιμάσετε ξανά όποτε θέλετε.',
    agree: 'Συμφωνώ, άνοιγμα της σελίδας',
    preparing: 'Μιλάμε με την Google',
    give: 'Δώστε την άδεια στη σελίδα της Google',
    giveHint: 'Επάνω, δίπλα στο λουκέτο, πρέπει να γράφει google.com. Τα κουτάκια είναι άδεια στην αρχή: διαλέξτε και τα τρία, ή «Επιλογή όλων».',
    until: 'Συνεχίζουμε μόλις τελειώσετε εκεί.',
    refused: 'Η Google δεν δέχτηκε τη σύνδεση από εδώ',
    refusedHint: 'Δεν φταίτε εσείς. Γίνεται και από το Chrome αυτού του υπολογιστή.',
    inChrome: 'Άνοιγμα στο Chrome',
    notGiven: {
      client_user_mismatch: ['Αυτό το έργο είναι για άλλον λογαριασμό', 'Συνδεθείτε στην Google με τον λογαριασμό με τον οποίο το φτιάξατε.'],
      admin_policy_enforced: ['Δεν το επιτρέπει ο διαχειριστής του λογαριασμού σας', 'Συμβαίνει με λογαριασμούς από δουλειά ή σχολείο.'],
      invalid_request: ['Ίσως υπάρχει ήδη μια άδεια από πριν', 'Βγάλτε την από τον λογαριασμό σας στην Google, και δοκιμάστε ξανά.'],
      '': ['Η Google δεν έδωσε την άδεια', 'Στη σελίδα της γράφει γιατί.'],
    },
    toAccount: 'Οι άδειες στον λογαριασμό',
    no: 'Δεν δόθηκε άδεια',
    noHint: 'Μπορείτε να δοκιμάσετε ξανά όποτε θέλετε.',
    failed: 'Δεν έγινε. Δοκιμάστε ξανά αργότερα.',
    noKey: ['Το κλειδί του έργου σας δεν ανοίγει σε αυτόν τον υπολογιστή', 'Φτιάξτε άλλο ένα στη σελίδα της Google, και κατεβάστε το με αυτόν τον browser.'],
    retry: 'Δοκιμή ξανά',
    done: 'Η σύνδεση έγινε',
    doneHint: 'Όσα γράψει η Google θα έρθουν μόνα τους. Την πρώτη φορά μπορεί να πάρει από λίγα λεπτά ως μερικές μέρες.',
    parts: { favourites: 'αγαπημένα', history: 'ιστορικό', later: 'λίστα ανάγνωσης' },
    only: list => `Η άδεια είναι μόνο για ${list}. Για τα υπόλοιπα δοκιμάστε ξανά, και διαλέξτε τα όλα. Αυτή η άδεια τότε σταματά, και δίνετε καινούρια.`,
    page: ['Έτοιμο', 'Μπορείτε να κλείσετε αυτή τη σελίδα και να γυρίσετε στον browser σας.'],

    keyArrived: ['Ήρθε το κλειδί του έργου σας από την Google', 'Με αυτό μπορείτε να συνδέσετε τον λογαριασμό σας.'],
    otherKey: ['Ήρθε άλλο κλειδί από την Google', 'Αν το χρησιμοποιήσετε, σταματά η τωρινή σύνδεση.'],
    useKey: 'Χρήση του',
    keyTaken: 'Το κλειδί μπήκε. Στο παράθυρο «Κινητό» μπορείτε να συνδεθείτε με την Google',
    badKey: 'Αυτό το αρχείο δεν είναι κλειδί για πρόγραμμα υπολογιστή',
  },
  en: {
    off: ['Also without Chrome on this computer', 'Once a day, from your account at Google.'],
    connect: 'Connect',
    on: 'Once a day from Google',
    waiting: 'Google is preparing the first file. That can take from a few minutes up to a few days.',
    came: when => `They last came ${when}.`,
    today: hour => `today at ${hour}`,
    dated: date => `on ${date}`,
    lasts: date => `The permission lasts until ${date}.`,
    onlyFor: list => `Only ${list}.`,
    noHistory: 'You keep no history here, so it does not come.',
    stuck: list => `Something is wrong, and these do not come: ${list}. We are still trying.`,
    renew: 'Renew',
    disconnect: 'Disconnect',
    sure: 'Yes, stop it',
    stays: 'What came stays here.',
    ended: {
      over: 'The permission at Google has run out',
      taken: 'The permission at Google is no longer valid',
      shut: 'The key for Google does not open on this computer',
      once: 'What Google has is here',
      some: 'Not everything came from Google',
      nothing: 'Nothing came from Google',
    },
    soon: when => `The permission at Google ends ${when}. After that nothing new comes`,
    again: 'Connect again',
    locked: 'You have an encryption phrase of your own in Chrome, and Google cannot read what is in there.',
    closed: {
      SERVICE_DISABLED: ['The Data Portability API is switched off in your project', "Switch it on, on Google's page. After that it goes on by itself."],
      BILLING_DISABLED: ['Google wants a billing account for your project', 'Its page says whether and how much it charges. After that it goes on by itself.'],
    },
    toPage: 'Open the page',
    unheard: 'It stopped here. Google does not answer now, and hears of it as soon as it does',

    title: 'Connect with Google',
    head: ['Once a day from Google', 'Favourites, reading list and history, from all of your devices.'],
    facts: [
      'We read only these three, so that you find them here too. Nothing is changed or deleted at Google.',
      'They stay on this computer alone. Nobody else sees them.',
      'Passwords and cards do not come.',
      'Google will ask for how long. Choose 180 days. You can stop it any time, here or in your account.',
    ],
    first: 'The present permission ends first, because Google gives no second one.',
    firstEnded: 'The link from before has ended too. You can try again whenever you like.',
    agree: 'I agree, open the page',
    preparing: 'We are talking with Google',
    give: "Give the permission on Google's page",
    giveHint: 'At the top, beside the lock, it has to say google.com. The boxes are empty at first: tick all three, or “Select all”.',
    until: 'We go on as soon as you are done there.',
    refused: 'Google did not accept a sign-in from here',
    refusedHint: 'This is not your fault. It also works from Chrome on this computer.',
    inChrome: 'Open it in Chrome',
    notGiven: {
      client_user_mismatch: ['This project is for another account', 'Sign in to Google with the account with which you made it.'],
      admin_policy_enforced: ['Whoever manages your account does not allow it', 'This happens with accounts from work or school.'],
      invalid_request: ['There may be a permission from before', 'Take it away in your account at Google, and try again.'],
      '': ['Google did not give the permission', 'Its page says why.'],
    },
    toAccount: 'Permissions in the account',
    no: 'No permission was given',
    noHint: 'You can try again whenever you like.',
    failed: 'That did not work. Try again later.',
    noKey: ['The key of your project does not open on this computer', "Make another one on Google's page, and download it with this browser."],
    retry: 'Try again',
    done: 'You are connected',
    doneHint: 'What Google writes down will come by itself. The first time can take from a few minutes up to a few days.',
    parts: { favourites: 'favourites', history: 'history', later: 'reading list' },
    only: list => `The permission is only for ${list}. For the rest try again, and tick all of them. This permission then ends, and you give a new one.`,
    page: ['Done', 'You can close this page and go back to your browser.'],

    keyArrived: ['The key of your project is here from Google', 'With it you can connect your account.'],
    otherKey: ['Another key is here from Google', 'If you use it, the present link ends.'],
    useKey: 'Use it',
    keyTaken: 'The key is in place. In the window “Phone” you can connect with Google',
    badKey: 'This file is no key for a program on a computer',
  },
}
const words = WORDS[language]

const hour = new Intl.DateTimeFormat(language, { hour: '2-digit', minute: '2-digit', hour12: false })
const day = new Intl.DateTimeFormat(language, { day: 'numeric', month: 'long', year: 'numeric' })
const isToday = time => new Date(time).toDateString() === new Date().toDateString()
const isFirst = time => new Date(time).getDate() === 1
const onDay = time => words.dated(day.format(time), isFirst(time))
const whenOf = time => (isToday(time) ? words.today(hour.format(time)) : onDay(time))
/** «αγαπημένα, ιστορικό και λίστα ανάγνωσης» */
const listOf = parts => new Intl.ListFormat(language).format(parts.map(part => words.parts[part]))

const row = (...parts) => make('div', { className: 'set-row' }, ...parts)
const panel = (...rows) => make('div', { className: 'set-panel' }, ...rows)
const actions = (...buttons) => make('span', { className: 'set-actions' }, ...buttons.filter(Boolean))
const toPage = (label, address, how) => wordButton(label, () => openWebLinkIn(address, 'tab'), how)

/** Where somebody makes a key for their project, and where all permissions of an account stand. */
const KEYS = 'https://console.cloud.google.com/auth/clients'
const PERMISSIONS = 'https://myaccount.google.com/connections'

/* ---- The row in the window for the phone */

export const linkState = () => lazy.link.linkState()

/** What there is to say about it, or nothing for everybody to whom Google does not give such a permission yet. */
export function linkRow({ canLink, isOn, until, isNearEnd, came, ended, isLocked, closed, page, parts, lacksHistory, stuck, renew }) {
  if (!canLink) return ended === 'shut' ? row(about('triangle-alert', words.ended.shut, words.noKey[1]), toPage(words.toPage, KEYS)) : null
  const connect = ({ currentTarget }) => openGoogleLink(windowOf(currentTarget))
  if (!isOn) {
    const [title, hint] = ended ? [words.ended[ended], came ? words.stays : words.noHint] : words.off
    return row(about(ended && ended !== 'once' ? 'triangle-alert' : 'user-round', title, hint), wordButton(ended ? words.again : words.connect, connect))
  }
  const leave = sureButton(words.disconnect, words.sure, disconnect, { danger: false })
  if (closed) return row(about('triangle-alert', ...words.closed[closed]), actions(toPage(words.toPage, page), leave))
  const facts = [
    stuck.length ? words.stuck(listOf(stuck)) : isLocked ? words.locked : came ? words.came(whenOf(came)) : words.waiting,
    parts.length < Object.keys(words.parts).length ? words.onlyFor(listOf(parts)) : '',
    lacksHistory ? words.noHistory : '',
    until ? words.lasts(day.format(until), isFirst(until)) : '',
  ]
  // Google lets not every project make it last longer.
  const more = isNearEnd ? [renew ? toPage(words.renew, renew) : null, wordButton(words.again, connect)] : []
  return row(about(stuck.length ? 'triangle-alert' : isLocked ? 'lock' : 'user-round', words.on, facts.filter(Boolean).join(' ')), actions(...more, leave))
}

/** While somebody looks at that row, what they switch on at Google shows soon. */
export const helpLink = () => lazy.link.workSoon()

/** Without the internet Google hears nothing of it yet. */
async function disconnect() {
  if (!(await lazy.link.disconnect())) say(words.unheard, { picture: 'triangle-alert' })
}

/* ---- The window */

/** Google's pages on which it ends: it does not know this browser well enough, or this account or this project may not have it. The
 * second one says why in its address, packed up. */
const REJECTED = /^\/(v3\/)?signin\/rejected/
const NOT_GIVEN = /^\/signin\/oauth\/error/

function whyIn(query) {
  const packed = (new URLSearchParams(query).get('authError') ?? '').replaceAll('-', '+').replaceAll('_', '/')
  try {
    const told = atob(packed)
    return Object.keys(words.notGiven).find(one => one && told.includes(one)) ?? ''
  } catch {
    return ''
  }
}

/** What stands on the page to which Google leads in the end. In another browser it stays open. */
const lastPage = () => `<!doctype html><html lang="${language}"><meta charset="utf-8"><meta name="color-scheme" content="light dark"><title>${words.page[0]}</title>
<style>body { margin: 0; min-height: 100vh; display: grid; place-content: center; text-align: center; font: 17px/1.5 "Segoe UI", system-ui, sans-serif } h1 { margin: 0 0 8px; font-size: 28px }</style>
<div><h1>${words.page[0]}</h1><p>${words.page[1]}</p></div></html>`

function fill(win) {
  const { signal } = win.closed
  const place = pressOnce(make('div', { className: 'moving', role: 'status' }))
  const [title, hint] = words.head
  win.body.classList.add('moving-body')
  win.body.append(make('header', {}, iconTile('user-round'), make('div', {}, make('h3', {}, title), make('p', {}, hint))), place)

  const show = (...parts) => {
    place.replaceChildren(...parts)
    if (win.isInFront) win.takeKeyboard()
  }
  const main = { className: 'glass-button primary', autofocus: true }
  const told = (picture, [sentence, more], ...buttons) => panel(row(about(picture, sentence, more), buttons.length > 1 ? actions(...buttons) : buttons[0]))
  const again = () => wordButton(words.retry, () => begin(openHere), main)
  const wait = sentence => make('span', { className: 'set-about' }, icon('hourglass'), sentence)

  /** Whether there was a link when somebody came here. It ends before Google gives another one. */
  let hadLink = false
  async function ask() {
    hadLink = (await linkState()).isOn
    if (signal.aborted) return
    show(
      make('ul', { className: 'moving-facts' }, ...[...words.facts, ...(hadLink ? [words.first] : [])].map(fact => make('li', {}, fact))),
      wordButton(words.agree, () => begin(openHere), { className: 'glass-button primary moving-go', autofocus: true }),
    )
  }
  const noHint = () => (hadLink ? words.firstEnded : words.noHint)

  function sayWhy(query) {
    const why = whyIn(query)
    show(told('triangle-alert', words.notGiven[why], why === 'invalid_request' ? toPage(words.toAccount, PERMISSIONS) : null, again()))
  }

  /** Opens Google's page here. What it leads to in the end holds a key, so nothing of that tab goes into the history. Gives back what
   * closes it. */
  function openHere(address, isOver) {
    let tab = gBrowser.addTrustedTab('about:blank')
    const { linkedBrowser: browser } = tab
    const keepQuiet = ({ linkedBrowser }) => {
      linkedBrowser.setAttribute('disableglobalhistory', 'true')
      linkedBrowser.browsingContext.useGlobalHistory = false
    }
    keepQuiet(tab)
    lazy.keepOut(browser)
    gBrowser.selectedTab = tab
    const listener = {
      onLocationChange(one, progress, _request, { prePath, filePath, query }) {
        if (one !== browser || !progress.isTopLevel || prePath !== lazy.link.permissionPlace()) return
        if (REJECTED.test(filePath)) offerOther()
        else if (NOT_GIVEN.test(filePath)) sayWhy(query)
      },
    }
    gBrowser.addTabsProgressListener(listener)
    // Whoever closes it does not want to go on. But it can also go on in another window of the browser, and there it is another page for
    // the engine.
    function closed({ detail }) {
      if (!detail.adoptedBy) return isOver.abort()
      tab = detail.adoptedBy
      tab.addEventListener('TabClose', closed)
      // With a whole window it goes without another word.
      tab.documentGlobal.addEventListener('unload', () => isOver.abort(), { signal: isOver.signal })
      setTimeout(() => tab.isConnected && keepQuiet(tab))
    }
    tab.addEventListener('TabClose', closed)
    browser.fixupAndLoadURIString(address, { triggeringPrincipal: Services.scriptSecurityManager.createNullPrincipal({}) })
    browser.focus()
    return () => {
      gBrowser.removeTabsProgressListener(listener)
      tab.removeEventListener('TabClose', closed)
      // Nor does it lie among the pages that were just closed.
      if (tab.isConnected) tab.documentGlobal.gBrowser.removeTab(tab, { skipSessionStore: true })
    }
  }

  let isAsking = null
  async function offerOther() {
    const person = (await lazy.peopleElsewhere()).find(one => one.browser.id === 'chrome' && canOpenOther(one))
    if (signal.aborted) return
    if (person) show(told('triangle-alert', [words.refused, words.refusedHint], wordButton(words.inChrome, () => begin(address => openInOther(person, address)), main)))
    else show(told('triangle-alert', [words.refused, noHint()], again()))
  }

  async function begin(openPage) {
    isAsking?.abort()
    const isOver = (isAsking = new AbortController())
    let close = null
    // Something from before may still have to be ended at Google.
    show(panel(row(wait(words.preparing))))
    const open = address => {
      show(told('external-link', [words.give, words.giveHint], wait(words.until)))
      close = openPage(address, isOver)
    }
    try {
      const parts = await lazy.link.connect({ openPage: open, page: lastPage(), signal: AbortSignal.any([signal, isOver.signal]) })
      if (signal.aborted || isAsking !== isOver) return
      if (!parts) show(told('info', [words.no, noHint()], again()))
      else if (parts.length < Object.keys(words.parts).length) show(told('circle-check', [words.done, words.only(listOf(parts))], again()))
      else show(told('circle-check', [words.done, words.doneHint], wordButton(text.close, () => win.close(), main)))
    } catch (error) {
      console.error(error)
      if (signal.aborted || isAsking !== isOver) return
      show(error.isShut ? told('triangle-alert', words.noKey, toPage(words.toPage, KEYS, main)) : told('triangle-alert', [words.failed, hadLink ? words.firstEnded : undefined], again()))
    } finally {
      close?.()
    }
  }
  ask().catch(console.error)
}

/** Google's page needs the whole space behind it. So the window from which this one comes is put away meanwhile (`own`), and comes back
 * afterwards. */
export function openGoogleLink(own) {
  const ended = own?.closed.signal
  own?.putAway()
  openWindow(
    {
      id: 'google-link',
      title: words.title,
      icon: 'user-round',
      size: { width: 400, height: 560 },
      place: firstPlace,
      isSimple: true,
      fill(win) {
        const { signal } = win.closed
        signal.addEventListener('abort', () => signal.reason === 'unload' || !ended || ended.aborted || own.show())
        fill(win)
      },
    },
    { anew: true },
  )
}

/* ---- The key of a project of their own, for whoever has made one at Google and has just downloaded it */

export const isKeyFile = name => lazy.link.isClientFile(name)
/** `what` is an `archive` or a `key`. */
export const isFromGoogle = (address, what) => lazy.link.isFromGoogle(address, what)

/** Google gives such a key only once. So this waits in a window until there is an answer. */
export async function offerKey(path) {
  const { isOn } = await linkState()
  const fillKey = win => {
    const place = pressOnce(make('div', { className: 'moving', role: 'status' }))
    win.body.classList.add('moving-body')
    win.body.append(place)
    const use = async () => {
      win.close()
      try {
        await lazy.link.useClient(path)
        say(words.keyTaken, { button: [words.connect, () => openGoogleLink()] })
      } catch (error) {
        console.error(error)
        say(words.badKey, { picture: 'triangle-alert' })
      }
    }
    const buttons = actions(wordButton(text.no, () => win.close()), wordButton(words.useKey, use, { className: 'glass-button primary' }))
    askByItself(win, place, panel(row(about('key-round', ...(isOn ? words.otherKey : words.keyArrived)), buttons)))
  }
  openWindow({ id: 'google-key', title: words.title, icon: 'key-round', size: { width: 520, height: 220 }, place: firstPlace, isSimple: true, fill: fillKey }, { anew: true, focus: false })
}

/* ---- For the whole window */

/** Whoever relies on it hears when it ends, also when they are doing something else. */
export function buildLink() {
  hearLate('custom-google-news', ({ why, until }) => {
    const sentence = why === 'soon' ? words.soon(onDay(until)) : words.ended[why]
    say(sentence, { picture: 'triangle-alert', button: why === 'shut' ? undefined : [why === 'soon' ? words.renew : words.again, () => (why === 'soon' ? renew() : openGoogleLink())], stays: why !== 'soon' })
  })
}

async function renew() {
  openWebLinkIn((await linkState()).renew, 'tab')
}
