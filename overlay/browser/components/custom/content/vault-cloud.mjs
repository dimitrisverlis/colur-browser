/* The same passwords on the phone and on other computers: the locked file lies in somebody's own place at Google, Microsoft or Dropbox too
 * (vault-cloud.sys.mjs), or in a folder that they keep there already. This window leads to that place, says how it stands, and shows what to press on
 * the phone, with the names as they stand there. */

import { firstPlace, inTheMiddle } from './geometry.mjs'
import { icon, iconTile, make, wordButton } from './make.mjs'
import { lastPage, openPermission } from './permission-page.mjs'
import { way } from './phone-passwords.mjs'
import { about, choiceRow, onceRead, pressOnce, sureButton } from './setting-rows.mjs'
import { squareCode } from './share.mjs'
import { canOpenOther, openInOther } from './system.mjs'
import { brand, language, text } from './texts.mjs'
import { say } from './toast.mjs'
import { askOther } from './vault-open.mjs'
import { placeBar } from './vault-place.mjs'
import { words as usual } from './vault-words.mjs'
import { openWindow } from './windows.mjs'

const lazy = {}
ChromeUtils.defineLazyGetter(lazy, 'vault', () => ChromeUtils.importESModule('resource://custom/vault.sys.mjs'))
ChromeUtils.defineLazyGetter(lazy, 'cloud', () => ChromeUtils.importESModule('resource://custom/vault-cloud.sys.mjs'))
ChromeUtils.defineESModuleGetters(lazy, { peopleElsewhere: 'resource://custom/old-browser.sys.mjs' })

/** Where the phone gets the program that opens such a file. Neither of them is ours. */
const STORES = {
  android: 'https://play.google.com/store/apps/details?id=keepass2android.keepass2android',
  iphone: 'https://apps.apple.com/app/keepassium-keepass-passwords/id1435127111',
}
const FILE = 'Passwords.kdbx'
const NAMES = { google: 'Google Drive', microsoft: 'OneDrive', dropbox: 'Dropbox' }
/** What stands beside the lock on their pages. Microsoft has two, for accounts of its own and for those from work. */
const SITES = { google: ['google.com'], microsoft: ['live.com', 'microsoftonline.com'], dropbox: ['dropbox.com'] }

const WORDS = {
  el: {
    title: 'Κωδικοί και στο κινητό',
    head: ['Οι ίδιοι κωδικοί σε όλες τις συσκευές σας', 'Το κλειδωμένο αρχείο μένει και στον δικό σας χώρο. Χωρίς τον κύριο κωδικό δεν το ανοίγει κανείς εκεί, ούτε εμείς.'],
    accounts: { google: 'Με τον λογαριασμό σας στην Google.', microsoft: 'Με τον λογαριασμό σας στη Microsoft.', dropbox: 'Με τον λογαριασμό σας στο Dropbox.' },
    connect: 'Σύνδεση',
    folder: ['Σε φάκελο αυτού του υπολογιστή', 'Για παράδειγμα σε έναν που συγχρονίζουν ήδη το Google Drive, το OneDrive ή το Dropbox.'],
    choose: 'Επιλογή…',
    moved: 'Το αρχείο μετακόμισε',
    exists: 'Εκεί υπάρχει ήδη ένα τέτοιο αρχείο. Διαλέξτε άλλον φάκελο',
    notMoved: 'Δεν έγινε. Το αρχείο έμεινε εκεί που ήταν',

    signIn: place => `Σύνδεση: ${place}`,
    give: ['Δώστε την άδεια στη σελίδα που άνοιξε', site => `Επάνω, δίπλα στο λουκέτο, πρέπει να γράφει ${site}. Η άδεια είναι μόνο για όσα βάζουμε εμείς εκεί: τα άλλα αρχεία σας δεν τα βλέπουμε.`],
    until: 'Συνεχίζουμε μόλις τελειώσετε εκεί.',
    no: ['Δεν δόθηκε άδεια', 'Μπορείτε να δοκιμάσετε ξανά όποτε θέλετε.'],
    failed: ['Δεν έγινε', 'Δοκιμάστε ξανά αργότερα.'],
    refused: ['Η Google δεν δέχτηκε τη σύνδεση από εδώ', 'Δεν φταίτε εσείς. Γίνεται και από το Chrome αυτού του υπολογιστή.'],
    inChrome: 'Άνοιγμα στο Chrome',
    retry: 'Δοκιμή ξανά',

    on: place => `Και στο ${place} σας, στον φάκελο ${brand}`,
    same: when => `Ίδιοι εκεί και εδώ ${when}.`,
    today: hour => `σήμερα στις ${hour}`,
    dated: date => `στις ${date}`,
    first: 'Πηγαίνουν τώρα για πρώτη φορά.',
    busy: 'Τώρα ενημερώνονται…',
    locked: 'Συνεχίζουν μόλις ξεκλειδώσετε τους κωδικούς σας.',
    waits: 'Συνεχίζουν μόλις το αρχείο σας είναι πάλι στη θέση του.',
    now: 'Τώρα',
    leave: 'Αποσύνδεση',
    sure: 'Ναι, να σταματήσει',
    left: 'Σταμάτησε. Το αρχείο έμεινε και εκεί και εδώ',
    wrong: {
      away: 'Δεν απαντά τώρα. Θα δοκιμάσουμε ξανά μόνοι μας.',
      full: 'Ο χώρος σας εκεί γέμισε. Μόλις αδειάσει λίγο, συνεχίζουν.',
      password: 'Εκεί υπάρχει αρχείο με άλλον κύριο κωδικό. Αν είναι δικό σας, γράψτε τον μία φορά για να γίνουν ένα.',
      foreign: 'Εκεί υπάρχει αρχείο με το ίδιο όνομα, που δεν ανοίγει εδώ.',
      odd: 'Κάτι δεν πάει καλά. Θα δοκιμάσουμε ξανά μόνοι μας.',
    },
    type: 'Γράψτε τον',
    notMine: 'Δεν είναι δικό μου',
    putMine: 'Να μπει το δικό μου',
    aboutMine: ['Το δικό σας αρχείο θα μπει στη θέση του', 'Αν το άλλο είναι κάποιου που χρησιμοποιεί τον ίδιο λογαριασμό, συνδεθείτε καλύτερα με δικό σας. Αν δεν ξέρετε ποιος το έβαλε, αλλάξτε τον κωδικό αυτού του λογαριασμού.'],
    whose: {
      title: 'Άλλος κύριος κωδικός',
      head: ['Το αρχείο άνοιξε', 'Δεν φαίνεται όμως αν ο κωδικός του είναι νεότερος από αυτόν που έχετε εδώ.'],
      which: 'Ποιος θα ισχύει παντού από εδώ και πέρα;',
      ours: ['Αυτός που έχω εδώ', 'Ό,τι έχει το άλλο αρχείο έρχεται μέσα στο δικό σας.'],
      theirs: ['Αυτός που έγραψα τώρα', 'Μόνο αν τον διαλέξατε εσείς, στο κινητό ή σε άλλον υπολογιστή. Όποιος τον ξέρει θα ανοίγει όλους τους κωδικούς σας.'],
      go: 'Συνέχεια',
      failed: 'Δεν έγινε. Δοκιμάστε ξανά',
    },
    heavy: ['Το αρχείο σας είναι πολύ βαρύ για κινητό', 'Άλλο πρόγραμμα το κλείδωσε έτσι ώστε να θέλει πολλή μνήμη για να ανοίξει. Τα περισσότερα κινητά δεν τη δίνουν.'],
    lighten: 'Ελαφρύτερο',
    lightened: 'Τώρα θα ανοίγει και στο κινητό',
    ended: ['Η άδεια δεν ισχύει πια', 'Οι κωδικοί σας είναι εδώ. Για να πηγαίνουν και εκεί, συνδεθείτε ξανά.'],
    again: 'Σύνδεση ξανά',
    over: place => `Οι κωδικοί σας δεν πηγαίνουν πια στο ${place}`,

    phone: 'Στο κινητό',
    which: 'Τι κινητό έχετε;',
    phones: { android: 'Android', iphone: 'iPhone' },
    noCode: 'Βρείτε τη στο κατάστημα εφαρμογών.',
    ways: {
      android: {
        get: ['Βάλτε την εφαρμογή Keepass2Android', 'Σημαδέψτε το τετράγωνο με την κάμερα του κινητού. Είναι δωρεάν, και δεν είναι δική μας. Όχι εκείνη που λέει Offline.'],
        open: 'Ανοίξτε το αρχείο',
        steps: {
          google: [['Άνοιγμα αρχείου', 'Google Drive', brand, FILE], 'Αν βγει ένα μήνυμα για την Google, πατήστε OK. Όχι το «Google Drive (αρχεία KP2A)»: αυτό δεν βλέπει το αρχείο σας.'],
          microsoft: [['Άνοιγμα αρχείου', 'OneDrive', 'OneDrive (Τα αρχεία μου)', 'Εφαρμογές', brand, FILE], 'Ο φάκελος Εφαρμογές μπορεί να λέγεται και Apps.'],
          dropbox: [['Άνοιγμα αρχείου', 'Dropbox', 'Apps', brand, FILE], 'Όχι το «Dropbox (φάκελος KP2A)»: αυτό δεν βλέπει το αρχείο σας.'],
          folder: [['Άνοιγμα αρχείου'], 'Μετά διαλέξτε το ίδιο μέρος όπου έχετε το αρχείο εδώ.'],
        },
        password: ['Γράψτε τον κύριο κωδικό σας', 'Εκεί το πεδίο λέγεται «Συνθηματικό». Μετά ρωτά για βιομετρικό ξεκλείδωμα: πείτε Ναι, και από εκεί και πέρα ανοίγει με το δάχτυλο.'],
        fill: ['Να συμπληρώνει τους κωδικούς', 'Μόλις ανοίξει, πατήστε «Ενεργοποίηση αυτόματης συμπλήρωσης» και διαλέξτε το Keepass2Android. Για το Chrome χρειάζεται και αυτό:'],
        fillWay: ['Chrome', 'Ρυθμίσεις', 'Αυτόματη συμπλήρωση και κωδικοί πρόσβασης', 'Ρυθμίσεις αυτόματης συμπλήρωσης', 'Αυτόματη συμπλήρωση με χρήση άλλης υπηρεσίας'],
        both: ['Αν αλλάξετε κάτι και εδώ και εκεί', 'Στην ερώτηση «Συγχώνευση αλλαγών;» πείτε «Ναι, συγχώνευση». Δεν χάνεται τίποτα.'],
      },
      iphone: {
        get: ['Βάλτε την εφαρμογή KeePassium', 'Σημαδέψτε το τετράγωνο με την κάμερα του κινητού. Είναι δωρεάν για ένα αρχείο, και δεν είναι δική μας. Τα κουμπιά της είναι στα αγγλικά. Χρειάζεται iOS 18.6 ή νεότερο.'],
        open: 'Ανοίξτε το αρχείο',
        steps: {
          google: [['Open Database', 'Google Drive', 'Allow Network Access', 'My Drive', brand, FILE], 'Στην αρχή πατήστε Continue ή Skip, και όχι Create New Database. Μετά διαλέξτε το Google Drive χωρίς αστερίσκο.'],
          microsoft: [['Open Database', 'OneDrive', 'Allow Network Access', 'Files', 'Apps', brand, FILE], 'Στην αρχή πατήστε Continue ή Skip, και όχι Create New Database. Μετά διαλέξτε το OneDrive χωρίς αστερίσκο.'],
          dropbox: [['Open Database', 'Dropbox', 'Allow Network Access', 'Apps', brand, FILE], 'Στην αρχή πατήστε Continue ή Skip, και όχι Create New Database. Μετά διαλέξτε το Dropbox χωρίς αστερίσκο.'],
          folder: [['Open Database'], 'Μετά διαλέξτε το ίδιο μέρος όπου έχετε το αρχείο εδώ.'],
        },
        password: ['Γράψτε τον κύριο κωδικό σας', 'Στο πεδίο Password, και μετά Unlock. Για να ανοίγει με το πρόσωπο:'],
        passwordWay: ['Settings', 'App Protection', 'Use Face ID'],
        fill: ['Να συμπληρώνει τους κωδικούς', 'Στις ρυθμίσεις του iPhone:'],
        fillWay: ['Ρυθμίσεις', 'Γενικά', 'Αυτοσυμπλήρωση και συνθηματικά', 'KeePassium'],
        both: ['Αν γράψει Sync Conflict', 'Πατήστε Cancel, ανοίξτε ξανά το αρχείο, και κάντε την αλλαγή άλλη μία φορά.'],
      },
    },
    names: 'Σε κάποια κινητά τα ονόματα είναι λίγο διαφορετικά.',
    computer: ['Σε άλλον υπολογιστή', `Βάλτε το ${brand}, ανάψτε εκεί τους «Κωδικούς για όλο τον υπολογιστή» και διαλέξτε «Έχω ήδη ένα τέτοιο αρχείο».`],
  },
  en: {
    title: 'Passwords on your phone too',
    head: ['The same passwords on all of your devices', 'The locked file lies in your own place, too. Without the main password nobody can open it there, and neither can we.'],
    accounts: { google: 'With your account at Google.', microsoft: 'With your account at Microsoft.', dropbox: 'With your account at Dropbox.' },
    connect: 'Connect',
    folder: ['In a folder on this computer', 'For example in one that Google Drive, OneDrive or Dropbox keeps up to date already.'],
    choose: 'Choose…',
    moved: 'The file has moved',
    exists: 'There is such a file already. Choose another folder',
    notMoved: 'That did not work. The file has stayed where it was',

    signIn: place => `Connect: ${place}`,
    give: ['Give the permission on the page that has opened', site => `At the top, beside the lock, it has to say ${site}. The permission is only for what we put there ourselves: we do not see your other files.`],
    until: 'We go on as soon as you are done there.',
    no: ['No permission was given', 'You can try again whenever you like.'],
    failed: ['That did not work', 'Try again later.'],
    refused: ['Google did not accept a sign-in from here', 'This is not your fault. It also works from Chrome on this computer.'],
    inChrome: 'Open it in Chrome',
    retry: 'Try again',

    on: place => `In your ${place} too, in the folder ${brand}`,
    same: when => `The same there and here ${when}.`,
    today: hour => `today at ${hour}`,
    dated: date => `on ${date}`,
    first: 'They are on their way for the first time.',
    busy: 'They are being brought up to date…',
    locked: 'They go on as soon as you unlock your passwords.',
    waits: 'They go on as soon as your file is in its place again.',
    now: 'Now',
    leave: 'Disconnect',
    sure: 'Yes, stop it',
    left: 'It has stopped. The file has stayed both there and here',
    wrong: {
      away: 'It does not answer now. We will try again by ourselves.',
      full: 'Your place there is full. They go on as soon as there is some room.',
      password: 'There is a file with another main password. If it is yours, type that one once, so that both become one.',
      foreign: 'There is a file with the same name that does not open here.',
      odd: 'Something is wrong. We will try again by ourselves.',
    },
    type: 'Type it',
    notMine: 'It is not mine',
    putMine: 'Put mine there',
    aboutMine: ['Your file will take its place', 'If the other one belongs to somebody who uses the same account, sign in with one of your own instead. If you do not know who has put it there, change the password of this account.'],
    whose: {
      title: 'Another main password',
      head: ['The file has opened', 'But nobody can tell whether its password is newer than the one that you have here.'],
      which: 'Which one shall count everywhere from now on?',
      ours: ['The one that I have here', 'Whatever is in the other file comes into yours.'],
      theirs: ['The one that I have just typed', 'Only if you have chosen it yourself, on your phone or on another computer. Whoever knows it will be able to open all of your passwords.'],
      go: 'Go on',
      failed: 'That did not work. Try again',
    },
    heavy: ['Your file is too heavy for a phone', 'Another program has locked it so that it takes a lot of memory to open. Most phones do not give that much.'],
    lighten: 'Make it lighter',
    lightened: 'Now it opens on a phone, too',
    ended: ['The permission is no longer valid', 'Your passwords are here. Connect again so that they go there, too.'],
    again: 'Connect again',
    over: place => `Your passwords do not go to ${place} any more`,

    phone: 'On the phone',
    which: 'Which phone do you have?',
    phones: { android: 'Android', iphone: 'iPhone' },
    noCode: 'Look for it in the app store.',
    ways: {
      android: {
        get: ['Get the app Keepass2Android', 'Point the camera of your phone at the square. It is free, and it is not ours. Not the one that says Offline.'],
        open: 'Open the file',
        steps: {
          google: [['Open file', 'Google Drive', brand, FILE], 'If a message about Google comes, press OK. Not “Google Drive (KP2A files)”: that one does not see your file.'],
          microsoft: [['Open file', 'OneDrive', 'OneDrive (My files)', 'Apps', brand, FILE], ''],
          dropbox: [['Open file', 'Dropbox', 'Apps', brand, FILE], 'Not “Dropbox (KP2A folder)”: that one does not see your file.'],
          folder: [['Open file'], 'Then choose the same place where you have the file here.'],
        },
        password: ['Type your main password', 'Then it asks about biometric unlock: say Yes, and from then on it opens with your finger.'],
        fill: ['Let it fill in passwords', 'Once it is open, press “Enable Autofill” and choose Keepass2Android. For Chrome this is needed too:'],
        fillWay: ['Chrome', 'Settings', 'Autofill and passwords', 'Autofill settings', 'Autofill using another service'],
        both: ['If you change something both here and there', 'When it asks “Merge changes?” say “Yes, merge”. Nothing gets lost.'],
      },
      iphone: {
        get: ['Get the app KeePassium', 'Point the camera of your phone at the square. It is free for one file, and it is not ours. It needs iOS 18.6 or newer.'],
        open: 'Open the file',
        steps: {
          google: [['Open Database', 'Google Drive', 'Allow Network Access', 'My Drive', brand, FILE], 'At first press Continue or Skip, and not Create New Database. Then choose the Google Drive without a star.'],
          microsoft: [['Open Database', 'OneDrive', 'Allow Network Access', 'Files', 'Apps', brand, FILE], 'At first press Continue or Skip, and not Create New Database. Then choose the OneDrive without a star.'],
          dropbox: [['Open Database', 'Dropbox', 'Allow Network Access', 'Apps', brand, FILE], 'At first press Continue or Skip, and not Create New Database. Then choose the Dropbox without a star.'],
          folder: [['Open Database'], 'Then choose the same place where you have the file here.'],
        },
        password: ['Type your main password', 'Into the field Password, and then Unlock. To open it with your face:'],
        passwordWay: ['Settings', 'App Protection', 'Use Face ID'],
        fill: ['Let it fill in passwords', 'In the settings of the iPhone:'],
        fillWay: ['Settings', 'General', 'AutoFill & Passwords', 'KeePassium'],
        both: ['If it says Sync Conflict', 'Press Cancel, open the file again, and make the change once more.'],
      },
    },
    names: 'On some phones the names are a little different.',
    computer: ['On another computer', `Install ${brand}, turn on “Passwords for the whole computer” there, and choose “I have such a file already”.`],
  },
}
const words = WORDS[language]

const hour = new Intl.DateTimeFormat(language, { hour: '2-digit', minute: '2-digit', hour12: false })
const day = new Intl.DateTimeFormat(language, { day: 'numeric', month: 'long' })
const whenOf = time => (new Date(time).toDateString() === new Date().toDateString() ? words.today(hour.format(time)) : words.dated(day.format(time)))

const hint = sentence => (sentence ? make('p', { className: 'set-hint' }, sentence) : null)
const row = (...parts) => make('div', { className: 'set-row' }, ...parts)
const panel = (...rows) => make('div', { className: 'set-panel' }, ...rows.filter(Boolean))
const actions = (...buttons) => make('span', { className: 'set-actions' }, ...buttons.filter(Boolean))
const group = (title, ...parts) => make('section', { className: 'set-group' }, make('h4', {}, title), ...parts)
const headOf = (picture, [title, more]) => make('header', {}, iconTile(picture), make('div', {}, make('h3', {}, title), make('p', {}, more)))

/* ---- The sign-in: a small window beside the page of that company */

/** Google sends a browser that it does not know well enough to this page. */
const REJECTED = /^\/(v3\/)?signin\/rejected/

function fillSignIn(win, place, done) {
  const { signal } = win.closed
  const body = pressOnce(make('div', { className: 'moving', role: 'status' }), signal)
  win.body.classList.add('moving-body')
  win.body.append(body)
  const main = { className: 'glass-button primary', autofocus: true }
  const show = (picture, [title, more], ...buttons) => {
    body.replaceChildren(panel(row(about(picture, title, more), actions(...buttons))))
    if (win.isInFront) win.takeKeyboard()
  }
  const again = () => wordButton(words.retry, () => begin(openHere), main)
  const site = new Intl.ListFormat(language, { type: 'disjunction' }).format(SITES[place])

  const openHere = (address, isOver) => openPermission(address, isOver, ({ filePath }) => place === 'google' && REJECTED.test(filePath) && offerOther())
  async function offerOther() {
    const person = (await lazy.peopleElsewhere()).find(one => one.browser.id === 'chrome' && canOpenOther(one))
    if (signal.aborted) return
    show('triangle-alert', words.refused, person ? wordButton(words.inChrome, () => begin(address => openInOther(person, address)), main) : again())
  }

  let going = null
  async function begin(openPage) {
    going?.abort()
    const isOver = (going = new AbortController())
    let close = null
    const open = address => {
      const [title, more] = words.give
      show('external-link', [title, more(site)], make('span', { className: 'set-about' }, icon('hourglass'), words.until))
      close = openPage(address, isOver)
    }
    try {
      const isThere = await lazy.cloud.signIn(place, { openPage: open, page: lastPage(), signal: AbortSignal.any([signal, isOver.signal]) })
      if (signal.aborted || going !== isOver) return
      if (!isThere) return show('info', words.no, again())
      done()
      win.close()
    } catch (error) {
      console.error(error)
      if (!signal.aborted && going === isOver) show('triangle-alert', words.failed, again())
    } finally {
      close?.()
    }
  }
  begin(openHere)
}

/** The page needs the space behind it, so the window from which this one comes goes away meanwhile. Resolves with whether somebody has signed in. */
export const askToSignIn = (place, own) =>
  new Promise(resolve => {
    own?.putAway()
    let isDone = false
    const fill = win => {
      const { signal } = win.closed
      signal.addEventListener('abort', () => {
        if (signal.reason !== 'unload' && own && !own.closed.signal.aborted) own.show()
        resolve(isDone)
      })
      fillSignIn(win, place, () => (isDone = true))
    }
    openWindow({ id: 'cloud-link', title: words.signIn(NAMES[place]), icon: 'cloud', size: { width: 420, height: 290 }, place: firstPlace, isSimple: true, fill }, { anew: true })
  })

/** One row for each company that knows our program. `press` gets its name. */
export const placeRows = (places, press) => places.map(place => row(about('cloud', NAMES[place], words.accounts[place]), wordButton(words.connect, () => press(place))))

/** The password has opened the file there, and nobody can tell who has chosen it. The one that is here stays unless somebody says something else. */
const askWhose = password => {
  const { title, head, which, go: label, failed, ...ways } = words.whose
  const fill = win => {
    let whose = 'ours'
    const choice = choiceRow(
      about('key-round', which),
      ['ours', 'theirs'].map(value => ({ value, title: ways[value][0], note: ways[value][1] })),
      value => choice.show((whose = value)),
      { look: 'cards', label: which },
    )
    choice.show(whose)
    const go = wordButton(
      label,
      onceRead(async () => {
        go.disabled = true
        const wrong = await lazy.cloud.syncNow({ password, whose })
        go.disabled = false
        if (wrong) return say(failed, { picture: 'triangle-alert' })
        return win.close()
      }),
      { className: 'glass-button primary moving-go' },
    )
    win.body.classList.add('moving-body')
    win.body.append(headOf('key-round', head), make('div', { className: 'moving' }, panel(choice.element), make('div', { className: 'people-foot' }, go)))
  }
  openWindow({ id: 'vault-whose', title, icon: 'key-round', size: { width: 560, height: 470 }, place: inTheMiddle, isSimple: true, fill }, { anew: true })
}

/* ---- What to press on the phone */

const step = (title, ...parts) => make('li', {}, make('div', {}, make('strong', {}, title), ...parts.filter(Boolean)))

function stepsFor(phone, place) {
  const { get, open, steps, password, passwordWay, fill, fillWay, both } = words.ways[phone]
  const code = make('div', { className: 'phone-code' })
  squareCode(STORES[phone]).then(square => code.replaceChildren(...(square ? [square, hint(get[1])] : [hint(`${words.noCode} ${get[1]}`)])))
  const [names, note] = steps[place] ?? steps.folder
  return make(
    'ol',
    { className: 'moving-steps' },
    step(get[0], code),
    step(open, way(names), hint(note)),
    step(password[0], hint(password[1]), passwordWay ? way(passwordWay) : null),
    step(fill[0], hint(fill[1]), way(fillWay), hint(words.names)),
    step(both[0], hint(both[1])),
  )
}

/** Some files from other programs. Nobody makes the lock of theirs weaker without having been asked. */
function heavyRow() {
  const { ask } = lazy.vault
  const lighten = async () => {
    try {
      await ask('lighten')
      say(words.lightened, { picture: 'circle-check' })
      line.remove()
    } catch (error) {
      console.error(error)
      say(words.whose.failed, { picture: 'triangle-alert' })
    }
  }
  const line = panel(row(about('hourglass', ...words.heavy), wordButton(words.lighten, lighten)))
  return line
}

function phonePart(place) {
  const below = make('div', { className: 'moving' })
  const choice = choiceRow(
    about('smartphone', words.which),
    Object.entries(words.phones).map(([value, title]) => ({ value, title })),
    show,
    { label: words.which },
  )
  function show(phone) {
    choice.show(phone)
    below.replaceChildren(stepsFor(phone, place))
  }
  show('android')
  return group(words.phone, make('div', { className: 'moving' }, lazy.vault.state()?.isHeavy ? heavyRow() : null, panel(choice.element), below, panel(row(about('monitor', ...words.computer)))))
}

/* ---- The window */

function fill(win) {
  const { ask, CHANGED, isOpen, open } = lazy.vault
  const { SYNCED, signOut, syncNow, syncState } = lazy.cloud
  const { signal } = win.closed
  const body = pressOnce(make('div', { className: 'moving' }), signal)
  win.body.classList.add('moving-body')
  win.body.append(headOf('smartphone', words.head), body)
  const above = make('div', { className: 'moving' })
  body.append(placeBar(signal), above)

  async function connect(place) {
    // It goes there right away, and for that it has to be open.
    if (!(await open()) || !(await askToSignIn(place, win))) return
    syncNow()
  }

  async function moveFile() {
    if (!(await open())) return
    const picker = Cc['@mozilla.org/filepicker;1'].createInstance(Ci.nsIFilePicker)
    picker.init(window.browsingContext, words.folder[0], Ci.nsIFilePicker.modeGetFolder)
    if ((await new Promise(resolve => picker.open(resolve))) !== Ci.nsIFilePicker.returnOK) return
    try {
      await ask('move', { file: PathUtils.join(picker.file.path, PathUtils.filename((await ask('state')).file)) })
      say(words.moved, { picture: 'circle-check' })
    } catch (error) {
      console.error(error)
      say(error.wrong === 'exists' ? words.exists : words.notMoved, { picture: 'triangle-alert' })
    }
  }

  /** The one there has another main password than ours. */
  const askPassword = () =>
    askOther(words.wrong.password, async password => {
      const said = await syncNow({ password })
      if (said === 'wrongPassword') throw Object.assign(new Error('Another password'), { wrong: 'password' })
      if (said === 'stranger') askWhose(password)
    })
  /** Somebody else can have put it there, or it is one of their own of which they have forgotten the password. */
  const notMine = line =>
    sureButton(words.notMine, words.putMine, () => syncNow({ isOurs: true }), { line, tell: () => [about('triangle-alert', ...words.aboutMine)] })

  /** How it stands: a picture, what there is to say, and the button for what somebody can do about it. */
  function statusOf({ place, ended, when, wrong, isBusy }, line) {
    const primary = { className: 'glass-button primary' }
    if (ended) return ['triangle-alert', ...words.ended, () => wordButton(words.again, () => connect(place), primary)]
    const on = words.on(NAMES[place])
    if (!isOpen()) return ['lock', on, words.locked, () => wordButton(usual.unlock.go, () => open())]
    // What it is and what to do about it stands above.
    if (lazy.vault.state()?.trouble) return ['hourglass', on, words.waits, () => '']
    if (wrong === 'password') return ['triangle-alert', on, words.wrong.password, () => actions(notMine(line), wordButton(words.type, askPassword, primary))]
    if (wrong === 'foreign') return ['triangle-alert', on, words.wrong.foreign, () => notMine(line)]
    // Once in a while they are brought up to date, and nobody has to see that each time.
    if (isBusy && !when) return ['refresh-cw', on, words.busy, () => '']
    const said = wrong ? (words.wrong[wrong] ?? words.wrong.odd) : when ? words.same(whenOf(when)) : words.first
    return [wrong ? 'triangle-alert' : 'cloud', on, said, () => wordButton(words.now, () => syncNow())]
  }

  /** It changes while somebody looks at it, but the button that asks whether they are sure stays. */
  function statusRow() {
    const [said, button] = [make('span', { className: 'set-about' }), make('span')]
    let last = ''
    return {
      element: row(said, actions(sureButton(words.leave, words.sure, () => signOut().then(() => say(words.left, { picture: 'circle-check' })), { danger: false }), button)),
      show(now) {
        const [picture, title, more, makeButton] = statusOf(now, said)
        if (last === title + more) return
        last = title + more
        said.replaceChildren(...about(picture, title, more).childNodes)
        button.replaceChildren(makeButton())
      },
    }
  }

  let drawn = null
  let status = null
  async function draw() {
    const now = await syncState()
    if (signal.aborted) return
    const { places, place } = now
    if (drawn !== place) {
      drawn = place
      status = place ? statusRow() : null
      const folder = row(about('folder-open', ...words.folder), wordButton(words.choose, moveFile))
      above.replaceChildren(panel(...(status ? [status.element] : [...placeRows(places, connect), folder])))
      // What to press on the phone is different for each place.
      body.querySelector('.set-group')?.remove()
      body.append(phonePart(place))
    }
    status?.show(now)
  }
  const hear = () => draw().catch(console.error)
  for (const topic of [SYNCED, CHANGED]) {
    Services.obs.addObserver(hear, topic)
    signal.addEventListener('abort', () => Services.obs.removeObserver(hear, topic))
  }
  hear()
}

/** Without this nobody would notice for a long time that the phone does not hear anything new. */
export async function sayEnded() {
  const { place, ended } = await lazy.cloud.syncState()
  if (ended) say(words.over(NAMES[place]), { picture: 'triangle-alert', stays: true, button: [words.again, openCloud] })
}

export const openCloud = () => openWindow({ id: 'vault-cloud', title: words.title, icon: 'smartphone', size: { width: 660, height: 680 }, place: inTheMiddle, isSimple: true, fill })
