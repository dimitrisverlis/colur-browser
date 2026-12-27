/* The same passwords here and on the phone. No phone lets a browser on a computer have what Google or Apple keep there, so this
 * needs one program that works in both places. This window says what to press, with the names as they stand on the phone. */

import { add, allAddons, followAddons, SUGGESTIONS } from './addons.mjs'
import { inTheMiddle } from './geometry.mjs'
import { icon, iconTile, make, wordButton } from './make.mjs'
import { SETTINGS } from './setting-list.mjs'
import { about, choiceRow, pressOnce, settingRow } from './setting-rows.mjs'
import { squareCode } from './share.mjs'
import { language, text } from './texts.mjs'
import { isVaultOn } from './vault.mjs'
import { openWindow } from './windows.mjs'

const PROGRAM = SUGGESTIONS.find(({ page }) => page === 'bitwarden-password-manager')

/** Where the phone gets it. */
const STORES = {
  android: 'https://play.google.com/store/apps/details?id=com.x8bit.bitwarden',
  iphone: 'https://apps.apple.com/app/bitwarden-password-manager/id1137397744',
}

/** A way through the settings of a phone stands in a list of its own: each part is a name that can be read there. */
const WORDS = {
  el: {
    title: 'Κωδικοί και στο κινητό',
    head: ['Οι ίδιοι κωδικοί εδώ και στο κινητό', 'Με το Bitwarden, ένα πρόγραμμα για κωδικούς. Είναι δωρεάν, για όσες συσκευές θέλετε. Δεν είναι δικό μας.'],
    which: 'Τι κινητό έχετε;',
    phones: { android: 'Android', iphone: 'iPhone' },
    here: 'Εδώ: προσθέστε το Bitwarden',
    hereHint: 'Μόλις μπει, ανοίξτε το από το κουμπί των προσθέτων και φτιάξτε έναν λογαριασμό. Τον κύριο κωδικό του να τον θυμάστε: κανείς δεν μπορεί να σας τον ξαναδώσει.',
    added: 'Υπάρχει ήδη εδώ',
    get: 'Στο κινητό: βάλτε την εφαρμογή',
    getHint: 'Σημαδέψτε το τετράγωνο με την κάμερα του κινητού. Μετά συνδεθείτε με τον ίδιο λογαριασμό.',
    noCode: 'Βρείτε στο κατάστημα εφαρμογών το Bitwarden. Μετά συνδεθείτε με τον ίδιο λογαριασμό.',
    signIn: 'Την πρώτη φορά στέλνει έναν κωδικό στο email σας. Αν γράφει «Σύνδεση σε», διαλέξτε το ίδιο εδώ και στο κινητό.',
    fill: 'Στο κινητό: να συμπληρώνει τους κωδικούς',
    bring: 'Στο κινητό: φέρτε όσους κωδικούς έχετε στην Google',
    ways: {
      android: {
        fill: [
          ['Bitwarden', 'Ρυθμίσεις', 'Αυτόματη συμπλήρωση', 'Υπηρεσία Αυτόματης Συμπλήρωσης'],
          ['Bitwarden', 'Ρυθμίσεις', 'Αυτόματη συμπλήρωση', 'Χρήση ενσωμάτωσης αυτόματης συμπλήρωσης Chrome', 'Αυτόματη συμπλήρωση με χρήση άλλης υπηρεσίας'],
        ],
        fillHint: 'Με το δεύτερο ανοίγει το Chrome στο σωστό σημείο.',
        warning: ['Πριν το ανάψετε', 'Στο Chrome του κινητού σταματά όλη η συμπλήρωση της Google, και για διευθύνσεις και κάρτες. Δεν σβήνεται τίποτα, και γυρίζει πίσω όποτε θέλετε.'],
        bring: [['Bitwarden', 'Ρυθμίσεις', 'Κρύπτη', 'Εισαγωγή στοιχείων', 'Εισαγωγή από άλλη εφαρμογή']],
        bringHint: 'Χρειάζεται Android 14 ή νεότερο. Διαλέξτε εκεί την Google και τον λογαριασμό σας.',
      },
      iphone: {
        fill: [
          ['Ρυθμίσεις', 'Γενικά', 'Αυτοσυμπλήρωση και συνθηματικά', 'Bitwarden'],
          ['Chrome', 'Ρυθμίσεις', 'Αυτόματη συμπλήρωση και κωδικοί πρόσβασης', 'Διαχείριση κωδικών πρόσβασης', 'Ρυθμίσεις', 'Να προτείνεται αποθήκευση των κωδικών πρόσβασης και των κλειδιών πρόσβασης'],
        ],
        fillHint: 'Το πρώτο ανάψτε το και το δεύτερο κλείστε το, για να μην πηγαίνουν οι καινούριοι κωδικοί στην Google.',
        bring: [['Chrome', 'Ρυθμίσεις', 'Αυτόματη συμπλήρωση και κωδικοί πρόσβασης', 'Διαχείριση κωδικών πρόσβασης', 'Ρυθμίσεις', 'Εξαγωγή δεδομένων']],
        bringHint: 'Χρειάζεται iOS 26 ή νεότερο. Διαλέξτε εκεί το Bitwarden.',
      },
    },
    names: 'Σε κάποια κινητά τα ονόματα είναι λίγο διαφορετικά.',
    once: 'Να μη ρωτούν δύο για τον ίδιο κωδικό',
    help: 'Οδηγίες από το Bitwarden',
  },
  en: {
    title: 'Passwords on your phone too',
    head: ['The same passwords here and on your phone', 'With Bitwarden, a program for passwords. It is free, for as many devices as you like. It is not ours.'],
    which: 'Which phone do you have?',
    phones: { android: 'Android', iphone: 'iPhone' },
    here: 'Here: add Bitwarden',
    hereHint: 'When it is here, open it from the button for extensions and make an account. Remember its main password: nobody can give it back to you.',
    added: 'It is here already',
    get: 'On the phone: get the app',
    getHint: 'Point the camera of your phone at the square. Then sign in with the same account.',
    noCode: 'Look for Bitwarden in the app store. Then sign in with the same account.',
    signIn: 'The first time it sends a code to your e-mail. If it says “Logging in on”, choose the same here and on the phone.',
    fill: 'On the phone: let it fill in passwords',
    bring: 'On the phone: bring the passwords that you have at Google',
    ways: {
      android: {
        fill: [
          ['Bitwarden', 'Settings', 'Autofill', 'Autofill services'],
          ['Bitwarden', 'Settings', 'Autofill', 'Use Chrome autofill integration', 'Autofill using another service'],
        ],
        fillHint: 'The second one opens Chrome at the right place.',
        warning: ['Before you turn it on', 'In Chrome on the phone Google stops filling in anything, addresses and cards too. Nothing is deleted, and you can go back any time.'],
        bring: [['Bitwarden', 'Settings', 'Vault', 'Import items', 'Import from another app']],
        bringHint: 'This needs Android 14 or newer. Choose Google there, and your account.',
      },
      iphone: {
        fill: [
          ['Settings', 'General', 'AutoFill & Passwords', 'Bitwarden'],
          ['Chrome', 'Settings', 'Autofill and passwords', 'Password Manager', 'Settings', 'Offer to save passwords & passkeys'],
        ],
        fillHint: 'Turn the first one on and the second one off, so that new passwords do not go to Google.',
        bring: [['Chrome', 'Settings', 'Autofill and passwords', 'Password Manager', 'Settings', 'Export data']],
        bringHint: 'This needs iOS 26 or newer. Choose Bitwarden there.',
      },
    },
    names: 'On some phones the names are a little different.',
    once: 'So that you are not asked twice about a password',
    help: 'Instructions by Bitwarden',
  },
}
const words = WORDS[language]

const HELP = { android: 'https://bitwarden.com/help/auto-fill-android/', iphone: 'https://bitwarden.com/help/auto-fill-ios/' }

const hint = words => make('p', { className: 'set-hint' }, words)
const step = (title, ...parts) => make('li', {}, make('div', {}, make('strong', {}, title), ...parts.filter(Boolean)))

/** One name after the other, as they are pressed. */
export const way = names => make('p', { className: 'phone-way' }, ...names.flatMap((name, at) => [at ? icon('chevron-right') : null, make('b', {}, name)]).filter(Boolean))

/** The first step: it can be brought in right here. */
function here(signal) {
  const place = make('div')
  const button = wordButton(
    text.addon.add,
    async () => {
      button.disabled = true
      button.textContent = text.addon.coming
      await add(PROGRAM)
      button.disabled = false
      button.textContent = text.addon.add
    },
    { className: 'glass-button primary', autofocus: true },
  )
  const element = step(words.here, hint(words.hereHint), place)
  const show = addons => {
    const isHere = addons.some(({ id }) => id === PROGRAM.id)
    element.toggleAttribute('done', isHere)
    place.replaceChildren(isHere ? hint(words.added) : button)
  }
  followAddons(show, signal)
  allAddons().then(show)
  return element
}

function stepsFor(phone, signal) {
  const { fill, fillHint, warning, bring, bringHint } = words.ways[phone]
  const code = make('div', { className: 'phone-code' })
  squareCode(STORES[phone]).then(square => code.replaceChildren(...(square ? [square, hint(words.getHint)] : [hint(words.noCode)])))
  return make(
    'ol',
    { className: 'moving-steps' },
    here(signal),
    step(words.get, code, hint(words.signIn)),
    step(words.fill, warning ? make('p', { className: 'phone-warning' }, make('b', {}, warning[0]), ' ', warning[1]) : null, ...fill.map(way), fillHint ? hint(fillHint) : null),
    step(words.bring, ...bring.map(way), hint(`${bringHint} ${words.names}`)),
  )
}

function fill(win) {
  const { signal } = win.closed
  const [title, about1] = words.head
  const place = make('div', { className: 'moving' })
  const choice = choiceRow(
    about('smartphone', words.which),
    ['android', 'iphone'].map(value => ({ value, title: words.phones[value] })),
    show,
    { label: words.which },
  )
  let shown = new AbortController()
  const below = make('div', { className: 'moving' })
  place.append(make('div', { className: 'set-panel' }, choice.element), below)

  /** The choice itself stays, and so does the keyboard on it. */
  function show(phone) {
    choice.show(phone)
    shown.abort()
    shown = new AbortController()
    below.replaceChildren(
      stepsFor(phone, AbortSignal.any([signal, shown.signal])),
      make('section', { className: 'set-group' }, make('h4', {}, words.once), make('div', { className: 'set-panel' }, settingRow(SETTINGS.savePasswords, signal))),
      wordButton(words.help, () => openWebLinkIn(HELP[phone], 'tab')),
    )
  }
  win.body.classList.add('moving-body')
  win.body.append(make('header', {}, iconTile('key-round'), make('div', {}, make('h3', {}, title), make('p', {}, about1))), pressOnce(place))
  show('android')
}

const openBitwarden = () => openWindow({ id: 'phone-passwords', title: words.title, icon: 'key-round', size: { width: 640, height: 660 }, place: inTheMiddle, isSimple: true, fill })

/** Whoever has the locked file (vault.sys.mjs) has the same one on the phone, and needs no other program for passwords here. */
export const openPhonePasswords = async () => (isVaultOn() ? (await import('./vault-cloud.mjs')).openCloud() : openBitwarden())
