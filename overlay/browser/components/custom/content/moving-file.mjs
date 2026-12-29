/* What another browser gives only to the person: a file with the favourites or the passwords. This window says what to press
 * there, finds the file as soon as it is written, brings what is in it when the person says so, and offers to delete it when
 * it holds passwords. */

import { whatLeaves } from './account.mjs'
import { whatEnds } from './bridge.mjs'
import { named, quoted } from './browser-names.mjs'
import { inTheMiddle } from './geometry.mjs'
import { copy, icon, iconTile, make, pictureButton, siteOf, wordButton } from './make.mjs'
import { about, pressOnce, sureButton } from './setting-rows.mjs'
import { keysHere } from './shown-keys.mjs'
import { canOpenOther, openOther } from './system.mjs'
import { language, text } from './texts.mjs'
import { say } from './toast.mjs'
import { closeWindow, hearAll, hearLate, openWindow } from './windows.mjs'

const lazy = {}
ChromeUtils.defineLazyGetter(lazy, 'vault', () => ChromeUtils.importESModule('resource://custom/vault.sys.mjs'))
ChromeUtils.defineESModuleGetters(lazy, {
  beginsLikeFavourites: 'resource://custom/favourites-file.sys.mjs',
  bringFile: 'resource://custom/moving-in.sys.mjs',
  changePasswords: 'resource://custom/password-file.sys.mjs',
  Downloads: 'resource://gre/modules/Downloads.sys.mjs',
  DownloadUtils: 'resource://gre/modules/DownloadUtils.sys.mjs',
  favouritesInFile: 'resource://custom/favourites-file.sys.mjs',
  isArchive: 'resource://custom/google-archive.sys.mjs',
  isFromGoogle: 'resource://custom/google-link.sys.mjs',
  isOfChrome: 'resource://custom/google-archive.sys.mjs',
  keepPasswords: 'resource://custom/password-file.sys.mjs',
  passwordsInFile: 'resource://custom/password-file.sys.mjs',
  removePasswords: 'resource://custom/password-file.sys.mjs',
  takeBack: 'resource://custom/moving-in.sys.mjs',
  thingsInTable: 'resource://custom/password-file.sys.mjs',
  whatGoes: 'resource://custom/moving-in.sys.mjs',
})

const WORDS = {
  el: {
    favourites: {
      title: 'Αγαπημένα από αρχείο',
      ask: name => `Τα αγαπημένα σας από ${name}`,
      onlyYou: 'Μόνο εσείς μπορείτε να τα βγάλετε από εκεί. Θα πάρει ένα λεπτό.',
      any: 'Διαλέξτε το αρχείο με τα αγαπημένα',
      anyHint: 'Ο άλλος browser το βγάζει με την «Εξαγωγή σελιδοδεικτών» ή «Εξαγωγή αγαπημένων».',
      kind: 'Αρχείο με αγαπημένα',
      count: ['αγαπημένο', 'αγαπημένα'],
      look: 'Βρείτε εκεί την εξαγωγή των αγαπημένων, συνήθως στο μενού με τις τρεις τελείες. ',
      take: ['Φέρτε το', 'Φέρτε τα'],
      takeBack: ['Πάρτε το πίσω', 'Πάρτε τα πίσω'],
      none: 'Αυτό το αρχείο δεν έχει αγαπημένα.',
      unreadable: 'Αυτό το αρχείο δεν διαβάζεται. Βγάλτε το ξανά από τον άλλο browser.',
      same: 'Τα είχατε ήδη όλα',
      noneCame: 'Δεν ήρθε κανένα αγαπημένο',
      stayed: 'Όσα αλλάξατε εσείς έμειναν.',
    },
    passwords: {
      title: 'Κωδικοί από αρχείο',
      ask: name => `Οι κωδικοί σας από ${name}`,
      onlyYou: 'Μόνο εσείς μπορείτε να τους βγάλετε από εκεί. Θα πάρει ένα λεπτό.',
      any: 'Διαλέξτε το αρχείο με τους κωδικούς',
      anyHint: 'Ο άλλος browser το βγάζει με την «Εξαγωγή κωδικών πρόσβασης». Το όνομά του τελειώνει σε .csv.',
      kind: 'Αρχείο με κωδικούς',
      count: ['κωδικός', 'κωδικοί'],
      look: 'Βρείτε εκεί την εξαγωγή των κωδικών. ',
      take: ['Φέρτε τον', 'Φέρτε τους'],
      takeBack: ['Πάρτε τον πίσω', 'Πάρτε τους πίσω'],
      none: 'Αυτό το αρχείο δεν είναι πίνακας με κωδικούς.',
      unreadable: 'Αυτό το αρχείο δεν διαβάζεται. Ίσως το άλλαξε άλλο πρόγραμμα. Βγάλτε το ξανά από εκεί που είναι οι κωδικοί σας.',
      same: 'Τους είχατε ήδη όλους',
      noneNew: 'Δεν προστέθηκε κανένας',
      noneCame: 'Δεν ήρθε κανένας κωδικός',
      stayed: 'Όσοι άλλαξαν εδώ έμειναν.',
    },
    google: { any: 'Διαλέξτε το αρχείο από την Google', kind: 'Αρχείο από την Google', take: ['Φέρτε τα', 'Φέρτε τα'] },
    vault: { title: 'Από άλλο πρόγραμμα', any: 'Διαλέξτε το αρχείο από το άλλο πρόγραμμα', kind: 'Αρχείο με κωδικούς', take: ['Φέρτε τα', 'Φέρτε τα'] },
    keyFile: { any: 'Διαλέξτε το αρχείο κλειδιού', kind: 'Αρχείο κλειδιού' },
    sshKey: { any: 'Διαλέξτε το κλειδί SSH', kind: 'Κλειδί SSH' },
    open: name => `Ανοίξτε ${name}`,
    openHint: 'Θα αντιγράψουμε και τη διεύθυνση που χρειάζεται.',
    openRight: 'Θα ανοίξει κατευθείαν στους κωδικούς.',
    openButton: 'Άνοιγμα',
    copyFirst: 'Πρώτα αντιγράψτε από εδώ τη διεύθυνση που θα χρειαστεί εκεί.',
    copyAddress: 'Αντιγραφή διεύθυνσης',
    paste: ['Πατήστε επάνω, στη γραμμή της διεύθυνσης, και μετά ', ' και ', '.'],
    pasteHint: 'Η διεύθυνση είναι:',
    then: {
      menu: ['Πατήστε τις τρεις τελείες μέσα στη σελίδα, πάνω δεξιά, και μετά ', '. '],
      place: ['Στο σημείο ', ' πατήστε το κουμπί για τη λήψη. Θα ζητηθεί το PIN ή ο κωδικός του υπολογιστή. '],
    },
    notWindow: 'Όχι τις τελείες του παραθύρου, που είναι πιο ψηλά.',
    save: 'Αποθηκεύστε το αρχείο όπου προτείνει.',
    back: 'Γυρίστε εδώ',
    waiting: 'Μόλις αποθηκευτεί, θα το βρούμε μόνοι μας.',
    choose: 'Διαλέξτε το αρχείο',
    found: name => `Βρέθηκε το ${name}`,
    notThis: 'Όχι αυτό',
    came: (list, count) => `${count === 1 ? 'Ήρθε' : 'Ήρθαν'} ${list}`,
    gone: (list, count) => `${count === 1 ? 'Έφυγε' : 'Έφυγαν'} ${list}`,
    nothingGone: 'Δεν έφυγε τίποτα',
    willGo: (list, count) => (count ? `Θα ${count === 1 ? 'φύγει' : 'φύγουν'} ${list}` : 'Δεν θα φύγει τίποτα'),
    willGoHint: 'Είναι ό,τι έχει έρθει από αυτό το αρχείο, και όχι μόνο την τελευταία φορά.',
    willStay: 'Ό,τι αλλάξατε εσείς θα μείνει.',
    willShare: (shown, count) => (count === 1 ? 'Ένα θα μείνει, γιατί ήρθε και από αλλού.' : `${shown} θα μείνουν, γιατί ήρθαν και από αλλού.`),
    offTheList: 'Ναι, να φύγει από τη λίστα',
    tooLarge: 'Αυτό το αρχείο είναι πολύ μεγάλο για να διαβαστεί εδώ.',
    shared: (shown, count) => (count === 1 ? 'Ένα έμεινε, γιατί ήρθε και από αλλού.' : `${shown} έμειναν, γιατί ήρθαν και από αλλού.`),
    known: (shown, count) => (count === 1 ? 'Έναν τον είχατε ήδη.' : `${shown} τους είχατε ήδη.`),
    twice: (sites, isNewest) => `Στο αρχείο υπάρχει και δεύτερος κωδικός για: ${sites}. Μετράει ο ${isNewest ? 'πιο καινούριος' : 'πρώτος'}.`,
    refused: (shown, count) => (count === 1 ? 'Ένας δεν μπήκε, γιατί κάτι του λείπει.' : `${shown} δεν μπήκαν, γιατί κάτι τους λείπει.`),
    leftOut: (shown, count) => (count === 1 ? 'Ένα δεν ήρθε, γιατί δεν ανοίγει εδώ.' : `${shown} δεν ήρθαν, γιατί δεν ανοίγουν εδώ.`),
    /** What stayed in the file (password-file.sys.mjs). */
    left: {
      apps: (shown, count) => (count === 1 ? 'Ένας είναι για εφαρμογή του κινητού και δεν χρειάζεται εδώ.' : `${shown} είναι για εφαρμογές του κινητού και δεν χρειάζονται εδώ.`),
      strange: (shown, count) => (count === 1 ? 'Ένας δεν ήρθε, γιατί δεν γράφει για ποια ιστοσελίδα είναι.' : `${shown} δεν ήρθαν, γιατί δεν γράφουν για ποια ιστοσελίδα είναι.`),
      without: (shown, count) => (count === 1 ? 'Ένα όνομα δεν έχει κωδικό και δεν ήρθε.' : `${shown} ονόματα δεν έχουν κωδικό και δεν ήρθαν.`),
      notes: (shown, count) => (count === 1 ? 'Μία σημείωση δεν ήρθε, γιατί εδώ δεν κρατάμε σημειώσεις.' : `${shown} σημειώσεις δεν ήρθαν, γιατί εδώ δεν κρατάμε σημειώσεις.`),
      codes: (shown, count) => (count === 1 ? 'Ένα κλειδί για σύνδεση σε δύο βήματα δεν ήρθε, γιατί εδώ δεν κρατάμε τέτοια.' : `${shown} κλειδιά για σύνδεση σε δύο βήματα δεν ήρθαν, γιατί εδώ δεν κρατάμε τέτοια.`),
    },
    columns: (names, count) => (count === 1 ? `Η στήλη ${names} δεν ήρθε.` : `Οι στήλες ${names} δεν ήρθαν.`),
    moreColumns: (shown, count) => ` και ${count === 1 ? 'άλλη μία' : `άλλες ${shown}`}`,
    sure: ['Ναι, να φύγει', 'Ναι, να φύγουν'],
    different: (shown, count) => (count === 1 ? 'Ένας κωδικός είναι άλλος από αυτόν που είχατε εδώ' : `${shown} κωδικοί είναι άλλοι από αυτούς που είχατε εδώ`),
    moreSites: (shown, count) => ` και ${count === 1 ? 'άλλη μία' : `άλλες ${shown}`}`,
    old: ['Κρατήστε τον παλιό', 'Κρατήστε τους παλιούς'],
    new: ['Βάλτε τον καινούριο', 'Βάλτε τους καινούριους'],
    oldStayed: ['Έμεινε ο παλιός', 'Έμειναν οι παλιοί'],
    ofAccount: {
      different: (shown, count) => (count === 1 ? 'Για μία σελίδα ο λογαριασμός Mozilla είχε άλλον κωδικό, και ισχύει αυτός' : `Για ${shown} σελίδες ο λογαριασμός Mozilla είχε άλλους κωδικούς, και ισχύουν αυτοί`),
      old: ['Σωστά', 'Σωστά'],
      oldStayed: ['Έμεινε αυτός του λογαριασμού', 'Έμειναν αυτοί του λογαριασμού'],
      new: ['Βάλτε αυτόν που έφερα', 'Βάλτε αυτούς που έφερα'],
      newIn: ['Μπήκε αυτός που φέρατε, και στις άλλες συσκευές', 'Μπήκαν αυτοί που φέρατε, και στις άλλες συσκευές'],
    },
    newIn: ['Μπήκε ο καινούριος', 'Μπήκαν οι καινούριοι'],
    noneIn: ['Δεν άλλαξε, γιατί τον αλλάξατε εσείς στο μεταξύ', 'Δεν άλλαξε κανένας, γιατί τους αλλάξατε εσείς στο μεταξύ'],
    notAllIn: 'Κάποιοι δεν μπήκαν. Πατήστε «Αναίρεση» και δοκιμάστε ξανά.',
    programs: (shown, count) => (count === 1 ? 'Ένα δεν είναι σελίδα' : `${shown} δεν είναι σελίδες`),
    programsHint: [
      'Είναι μικρό πρόγραμμα ή αρχείο του υπολογιστή. Φέρτε το μόνο αν το είχατε βάλει εσείς:',
      'Είναι μικρά προγράμματα ή αρχεία του υπολογιστή. Φέρτε τα μόνο αν τα είχατε βάλει εσείς:',
    ],
    morePrograms: (shown, count) => ` και ${count === 1 ? 'άλλο ένα' : `άλλα ${shown}`}`,
    deletedHere: (shown, count) => (count === 1 ? 'Ένα το έχετε σβήσει εδώ' : `${shown} τα έχετε σβήσει εδώ`),
    deletedHereHint: ['Δεν ξαναέρχεται, εκτός αν το θέλετε.', 'Δεν ξαναέρχονται, εκτός αν τα θέλετε.'],
    bringToo: ['Φέρτε κι αυτό', 'Φέρτε κι αυτά'],
    clearedHere: (shown, count) => (count === 1 ? 'Μία επίσκεψη είναι από ώρες που σβήσατε εδώ' : `${shown} επισκέψεις είναι από ώρες που σβήσατε εδώ`),
    clearedHereHint: ['Δεν ξαναέρχεται, εκτός αν τη θέλετε.', 'Δεν ξαναέρχονται, εκτός αν τις θέλετε.'],
    bringVisitsToo: ['Φέρτε κι αυτή', 'Φέρτε κι αυτές'],
    delete: 'Να σβηστεί το αρχείο;',
    deleteHint: 'Όποιος το ανοίξει βλέπει όλους τους κωδικούς σας.',
    deleteLost: 'Μαζί του θα σβηστεί και ό,τι δεν ήρθε.',
    cloud: 'Ήταν στο OneDrive. Σβήστε το και από τον κάδο εκεί.',
    changedSince: 'Το αρχείο άλλαξε στο μεταξύ και δεν σβήστηκε',
    changedSinceHint: 'Δείτε πρώτα τι έχει μέσα τώρα.',
    deleteButton: 'Σβήστε το',
    notThere: 'Το αρχείο δεν είναι πια εκεί που ήταν',
    notThereHint: 'Αν το έχετε μετακινήσει, σβήστε το από εκεί που είναι τώρα.',
    deleted: 'Το αρχείο σβήστηκε',
    notDeleted: 'Το αρχείο δεν σβήστηκε. Ίσως είναι ανοιχτό σε άλλο πρόγραμμα.',
    failed: 'Δεν έγινε. Δοκιμάστε ξανά.',
  },
  en: {
    favourites: {
      title: 'Favourites from a file',
      ask: name => `Your favourites from ${name}`,
      onlyYou: 'Only you can get them out there. It takes a minute.',
      any: 'Choose the file with your favourites',
      anyHint: 'The other browser writes it with “Export bookmarks” or “Export favorites”.',
      kind: 'File with favourites',
      count: ['favourite', 'favourites'],
      look: 'Look there for a way to export your favourites, mostly in the menu with the three dots. ',
      take: ['Bring it', 'Bring them'],
      takeBack: ['Take it back', 'Take them back'],
      none: 'There are no favourites in this file.',
      unreadable: 'This file cannot be read. Have the other browser write it once more.',
      same: 'You had all of them already',
      noneCame: 'No favourite came over',
      stayed: 'Those that you changed yourself have stayed.',
    },
    passwords: {
      title: 'Passwords from a file',
      ask: name => `Your passwords from ${name}`,
      onlyYou: 'Only you can get them out there. It takes a minute.',
      any: 'Choose the file with your passwords',
      anyHint: 'The other browser writes it with “Export passwords”. Its name ends in .csv.',
      kind: 'File with passwords',
      count: ['password', 'passwords'],
      look: 'Look there for a way to export your passwords. ',
      take: ['Bring it', 'Bring them'],
      takeBack: ['Take it back', 'Take them back'],
      none: 'This file is no table with passwords.',
      unreadable: 'This file cannot be read. Another program may have changed it. Export it once more from where your passwords are.',
      same: 'You had all of them already',
      noneNew: 'None was added',
      noneCame: 'No password came over',
      stayed: 'Those that have changed here have stayed.',
    },
    google: { any: 'Choose the file from Google', kind: 'File from Google', take: ['Bring them', 'Bring them'] },
    vault: { title: 'From another program', any: 'Choose the file from the other program', kind: 'File with passwords', take: ['Bring them', 'Bring them'] },
    keyFile: { any: 'Choose the key file', kind: 'Key file' },
    sshKey: { any: 'Choose the SSH key', kind: 'SSH key' },
    open: name => `Open ${name}`,
    openHint: 'We also copy the address that you need there.',
    openRight: 'It opens right at the passwords.',
    openButton: 'Open',
    copyFirst: 'First copy from here the address that you need there.',
    copyAddress: 'Copy the address',
    paste: ['Press on the address at the top, then ', ' and ', '.'],
    pasteHint: 'The address is:',
    then: {
      menu: ['Press the three dots inside the page, at its top right, then ', '. '],
      place: ['At ', ' press the button for the download. Your computer will ask for its PIN or password. '],
    },
    notWindow: 'Not the dots of the window, which are higher up.',
    save: 'Save the file where it suggests.',
    back: 'Come back here',
    waiting: 'We will find the file as soon as it is saved.',
    choose: 'Choose the file',
    found: name => `${name} is here`,
    notThis: 'Not this one',
    came: list => `${list} came over`,
    gone: list => `Removed: ${list}`,
    nothingGone: 'Nothing was removed',
    willGo: (list, count) => (count ? `${list} will go` : 'Nothing will go'),
    willGoHint: 'That is everything from this file, and not only what came the last time.',
    willStay: 'What you changed yourself will stay.',
    willShare: (shown, count) => (count === 1 ? 'One will stay, because it also came from elsewhere.' : `${shown} will stay, because they also came from elsewhere.`),
    offTheList: 'Yes, take it off the list',
    tooLarge: 'This file is too large to be read here.',
    shared: (shown, count) => (count === 1 ? 'One has stayed, because it also came from elsewhere.' : `${shown} have stayed, because they also came from elsewhere.`),
    known: (shown, count) => (count === 1 ? 'You had one of them already.' : `You had ${shown} of them already.`),
    twice: (sites, isNewest) => `The file has a second password for: ${sites}. The ${isNewest ? 'newest' : 'first'} one counts.`,
    refused: (shown, count) => (count === 1 ? 'One was not taken in, because something is missing in it.' : `${shown} were not taken in, because something is missing in them.`),
    leftOut: (shown, count) => (count === 1 ? 'One did not come, because it does not open here.' : `${shown} did not come, because they do not open here.`),
    left: {
      apps: (shown, count) => (count === 1 ? 'One is for an app on a phone and is not needed here.' : `${shown} are for apps on a phone and are not needed here.`),
      strange: (shown, count) => (count === 1 ? 'One did not come, because it does not say which website it is for.' : `${shown} did not come, because they do not say which website they are for.`),
      without: (shown, count) => (count === 1 ? 'One name has no password and did not come.' : `${shown} names have no password and did not come.`),
      notes: (shown, count) => (count === 1 ? 'One note did not come, because we keep no notes here.' : `${shown} notes did not come, because we keep no notes here.`),
      codes: (shown, count) => (count === 1 ? 'One key for signing in with two steps did not come, because we keep none of these here.' : `${shown} keys for signing in with two steps did not come, because we keep none of these here.`),
    },
    columns: (names, count) => (count === 1 ? `The column ${names} did not come.` : `The columns ${names} did not come.`),
    moreColumns: shown => ` and ${shown} more`,
    sure: ['Yes, remove it', 'Yes, remove them'],
    different: (shown, count) => (count === 1 ? 'One password is not the one that you had here' : `${shown} passwords are not the ones that you had here`),
    moreSites: shown => ` and ${shown} more`,
    old: ['Keep the old one', 'Keep the old ones'],
    new: ['Use the new one', 'Use the new ones'],
    oldStayed: ['The old one has stayed', 'The old ones have stayed'],
    ofAccount: {
      different: (shown, count) => (count === 1 ? 'For one site your Mozilla account had another password, and that one counts' : `For ${shown} sites your Mozilla account had other passwords, and those count`),
      old: ['That is right', 'That is right'],
      oldStayed: ['The one of the account stayed', 'Those of the account stayed'],
      new: ['Use the one that I brought', 'Use those that I brought'],
      newIn: ['The one that you brought is in use, on your other devices too', 'Those that you brought are in use, on your other devices too'],
    },
    newIn: ['The new one is in use', 'The new ones are in use'],
    noneIn: ['It was not changed, because you changed it yourself meanwhile', 'None was changed, because you changed them yourself meanwhile'],
    notAllIn: 'Some of them are not in use. Press “Undo” and try again.',
    programs: (shown, count) => (count === 1 ? 'One is not a page' : `${shown} are not pages`),
    programsHint: [
      'It is a small program, or a file on a computer. Bring it only if you had put it there yourself:',
      'They are small programs, or files on a computer. Bring them only if you had put them there yourself:',
    ],
    morePrograms: shown => ` and ${shown} more`,
    deletedHere: (shown, count) => (count === 1 ? 'You deleted one of them here' : `You deleted ${shown} of them here`),
    deletedHereHint: ['It does not come again, unless you want it.', 'They do not come again, unless you want them.'],
    bringToo: ['Bring it too', 'Bring them too'],
    clearedHere: (shown, count) => (count === 1 ? 'One visit is from a time that you cleared here' : `${shown} visits are from times that you cleared here`),
    clearedHereHint: ['It does not come again, unless you want it.', 'They do not come again, unless you want them.'],
    bringVisitsToo: ['Bring it too', 'Bring them too'],
    delete: 'Delete the file?',
    deleteHint: 'Whoever opens it sees all of your passwords.',
    deleteLost: 'What did not come will be deleted with it.',
    cloud: 'It was in OneDrive. Delete it from the bin there, too.',
    changedSince: 'The file has changed meanwhile and was not deleted',
    changedSinceHint: 'First look at what is in it now.',
    deleteButton: 'Delete it',
    notThere: 'The file is no longer where it was',
    notThereHint: 'If you have moved it, delete it where it is now.',
    deleted: 'The file has been deleted',
    notDeleted: 'The file could not be deleted. Another program may have it open.',
    failed: 'That did not work. Please try again.',
  },
}
const words = WORDS[language]

const number = new Intl.NumberFormat(language)
const amount = (count, [one, many]) => `${number.format(count)} ${count === 1 ? one : many}`
/** Of two words the one for so many. */
const forCount = ([one, many], count) => (count === 1 ? one : many)
const sentence = (say, count) => (count ? say(number.format(count), count) : null)

/** The first few of them in one line, and how many more there are. */
const firstOf = (all, most, more) => all.slice(0, most).join(', ') + (sentence(more, all.length - Math.min(all.length, most)) ?? '')

/* ---- What to press over there. The names are those of Chrome itself, in the language in which it speaks. Of other
 * languages we do not know them, and a wrong one would only be looked for. */

const BUTTONS = {
  el: { favourites: 'Εξαγωγή σελιδοδεικτών', passwords: 'Εξαγωγή κωδικών πρόσβασης' },
  en: { favourites: 'Export bookmarks', passwords: 'Export passwords' },
}
const LIKE_CHROME = ['chrome', 'chrome-beta', 'chrome-canary', 'chromium', 'brave']

/** Where it is in this browser: { address, name, how }. Without a name it has to be looked for. */
function wayTo(kind, { id, isLikeFirefox, language: spoken = language }) {
  const name = BUTTONS[spoken.split(/[-_]/)[0]]?.[kind]
  if (isLikeFirefox) return { address: 'about:logins', name, how: 'menu', isDirect: true }
  if (id.startsWith('edge')) return { address: kind === 'passwords' ? 'edge://settings/passwords' : 'edge://favorites' }
  const address = kind === 'passwords' ? 'chrome://password-manager/settings' : 'chrome://bookmarks'
  return LIKE_CHROME.includes(id) ? { address, name, how: kind === 'passwords' ? 'place' : 'menu' } : { address }
}

/* ---- The file */

const isLikely = {
  favourites: name => /\.html?$/i.test(name),
  passwords: name => /\.csv$/i.test(name),
  google: name => lazy.isArchive(name),
  // One of KeePass has always been there, and nobody waits for it.
  vault: name => /\.(1pux|csv)$|^bitwarden.*\.(json|zip)$/i.test(name),
}
const PATTERNS = { favourites: '*.html; *.htm', passwords: '*.csv', google: '*.zip', vault: '*.1pux; *.json; *.zip; *.csv; *.kdbx', keyFile: '*.keyx; *.key', sshKey: '*.*' }
const PLACES = ['Docs', 'DfltDwnld', 'Desk']
const EVERY = 1200

/** Larger than this no such file has ever been. One that was only found is read before anybody has agreed to it, and any page
 * can save one. So there it is less. */
const MEGABYTE = 1024 * 1024
const MOST_CHOSEN = { favourites: 64 * MEGABYTE, passwords: 16 * MEGABYTE }
const MOST_FOUND = { favourites: 16 * MEGABYTE, passwords: 2 * MEGABYTE }
/** With more in it than this no found file is offered. All of them would come with one press. */
const MOST_OFFERED = 50_000
/** So many milliseconds may go into files that turn out to be nothing. A page can save one after the other, and each of them would
 * stop the window for a moment. After that only a file that somebody chooses is read. */
const MOST_SPENT = 2000

/** Its size, and a word from which one sees later whether it is still the same file. */
export async function measure(path) {
  const { size, lastModified } = await IOUtils.stat(path)
  return { size, state: `${size} ${lastModified}` }
}

/** The words in it. Some programs write two bytes for each letter, and say so at the beginning. Whatever is no writing at all
 * throws, except in favourites: there a wrong letter in a title does no harm. */
async function wordsIn(path, kind) {
  const bytes = await IOUtils.read(path)
  const [first, second] = bytes
  const way = first === 0xff && second === 0xfe ? 'utf-16le' : first === 0xfe && second === 0xff ? 'utf-16be' : 'utf-8'
  return new TextDecoder(way, { fatal: kind === 'passwords' }).decode(bytes)
}

const readers = {
  favourites: contents => lazy.favouritesInFile(contents),
  passwords: contents => lazy.passwordsInFile(contents),
}

const countIn = {
  favourites({ sets }) {
    const pages = list => list.reduce((sum, { children }) => sum + (children ? pages(children) : 1), 0)
    return sets.reduce((sum, { bar, other, phone }) => sum + pages([...bar, ...other, ...phone]), 0)
  },
  passwords: ({ logins }) => logins.length,
}

/** The pages from which such a file really comes. */
const FROM = {
  google: address => lazy.isFromGoogle(address, 'archive'),
  vault: address => /^(blob:)?https:\/\/vault\.bitwarden\.(com|eu)\//.test(address),
}

/** Whether this browser itself has downloaded the file, and from another page. */
async function isStranger(path, kind) {
  const list = await lazy.Downloads.getList(lazy.Downloads.ALL)
  const found = (await list.getAll()).findLast(({ target }) => target.path === path)
  return Boolean(found) && !FROM[kind](found.source.url)
}

/** What is in a file that was only found, or null. One with nothing in it for us is as good as some other one. It throws only
 * when another program does not let it be opened yet. */
async function lookInto(path, kind, size) {
  // Of these only the names, or not even those, are looked at before somebody says yes. One from Google can hold the history of many years.
  if (kind === 'google') return !(await isStranger(path, kind)) && (await lazy.isOfChrome(path)) ? { size } : null
  if (kind === 'vault') return (await isStranger(path, kind)) ? null : { size }
  if (size > MOST_FOUND[kind]) return null
  if (kind === 'favourites') {
    const beginning = new TextDecoder().decode(await IOUtils.read(path, { maxBytes: 200 }))
    if (!lazy.beginsLikeFavourites(beginning)) return null
  }
  const contents = await wordsIn(path, kind).then(readers[kind]).catch(error => {
    if (DOMException.isInstance(error)) throw error
    return null
  })
  const count = contents ? countIn[kind](contents) : 0
  return count && count <= MOST_OFFERED ? contents : null
}

/** As long as the signal lasts, new files of this kind are looked for where browsers usually put them. As soon as there is one,
 * `ask` gets a panel that says so, and `take` gets its path once the person has said yes. Any page can save a file, so nothing is
 * taken without that. After a no, `back` is called and the waiting goes on. While `isBusy` says yes nothing is asked. The window
 * with this `body` is marked meanwhile, so that the downloads do not open over it (lead.mjs). */
export function waitForFile(kind, body, { ask, take, back, isBusy }, signal) {
  body.classList.add('moving-waits')
  signal.addEventListener('abort', () => body.classList.remove('moving-waits'))
  const since = Date.now()
  /** How large each one was at the last look. One that still grows is not finished. */
  const sizes = new Map()
  /** Those that were read already, whatever came of it. */
  const known = new Set()
  let spent = 0

  function offer({ path, contents }) {
    const no = () => {
      back()
      setTimeout(again, EVERY)
    }
    const count = countIn[kind]?.(contents)
    const size = count === undefined ? lazy.DownloadUtils.convertByteUnits(contents.size).join(' ') : amount(count, words[kind].count)
    ask(
      panel(
        row(
          about('file', words.found(quoted(PathUtils.filename(path), { isFile: true })), `${size}  ·  ${PathUtils.filename(PathUtils.parent(path))}`),
          actions(wordButton(words.notThis, no), wordButton(forCount(words[kind].take, count), () => take(path), { className: 'glass-button primary' })),
        ),
      ),
    )
  }

  async function look() {
    const folders = PLACES.flatMap(name => {
      try {
        return [Services.dirsvc.get(name, Ci.nsIFile).path]
      } catch {
        return []
      }
    })
    for (const folder of new Set([...folders, await lazy.Downloads.getPreferredDownloadsDirectory()])) {
      const files = await IOUtils.getChildren(folder, { ignoreAbsent: true }).catch(() => [])
      for (const path of files.filter(one => isLikely[kind](PathUtils.filename(one)))) {
        try {
          const { lastModified, size } = await IOUtils.stat(path)
          const state = `${path} ${lastModified} ${size}`
          if (lastModified < since || !size || known.has(state)) continue
          if (sizes.get(path) !== size) {
            sizes.set(path, size)
            continue
          }
          if (spent > MOST_SPENT) return null
          const begin = performance.now()
          const contents = await lookInto(path, kind, size)
          known.add(state)
          if (contents) return { path, contents }
          spent += performance.now() - begin
        } catch {
          // It went away, or another program still holds it.
        }
      }
    }
    return null
  }

  async function again() {
    const found = isBusy() ? null : await look()
    if (signal.aborted) return
    if (found) offer(found)
    else setTimeout(again, EVERY)
  }
  setTimeout(again, EVERY)
}

/** Shows something that nobody has pressed for. A page can bring that about and lure somebody to press just where a button of
 * ours appears. So for a moment nothing can be pressed there, and no button has the keyboard. Whoever writes in a page keeps it
 * there. */
export function askByItself(win, place, ...parts) {
  place.replaceChildren(...parts)
  if (win.isInFront) win.frame.focus()
  win.pause()
}

export async function chooseFile(kind) {
  const picker = Cc['@mozilla.org/filepicker;1'].createInstance(Ci.nsIFilePicker)
  picker.init(window.browsingContext, words[kind].any, Ci.nsIFilePicker.modeOpen)
  picker.appendFilter(words[kind].kind, PATTERNS[kind])
  picker.appendFilters(Ci.nsIFilePicker.filterAll)
  try {
    picker.displayDirectory = Services.dirsvc.get(['passwords', 'keyFile'].includes(kind) ? 'Docs' : 'DfltDwnld', Ci.nsIFile)
  } catch {
    // Then it opens where it was open last.
  }
  return (await new Promise(resolve => picker.open(resolve))) === Ci.nsIFilePicker.returnOK ? picker.file.path : null
}

/* ---- What came of it */

const row = (...parts) => make('div', { className: 'set-row' }, ...parts)
const panel = (...rows) => make('div', { className: 'set-panel' }, ...rows)
const actions = (...buttons) => make('span', { className: 'set-actions' }, ...buttons)

/** While it goes on. A few hundred passwords take some seconds. */
export const waiting = () => panel(row(make('span', { className: 'set-about' }, icon('hourglass'), text.wait)))

function telling(picture, title, notes) {
  const line = about(picture, title)
  line.querySelector('.set-words').append(...notes.filter(Boolean).map(note => make('span', { className: 'set-hint' }, note)))
  return line
}

/** What came, with a button that takes it back. `undo` gives back how much of it went, and what is to be said about the rest.
 * When more can go than what came this time, `goes` gives how much that will be, and what else has to be said before (`notes`). */
function result({ kind, count, title, isGood = true, notes, goes, undo }) {
  const { count: names, takeBack, stayed } = words[kind]
  const line = telling(isGood ? 'circle-check' : 'info', count ? words.came(amount(count, names), count) : title, notes)
  const back = sureButton(
    forCount(takeBack, count),
    forCount(words.sure, count),
    async () => {
      const { gone, more = [] } = await undo()
      element.replaceChildren(telling('undo-2', gone ? words.gone(amount(gone, names), gone) : words.nothingGone, [gone < count && !more.length ? stayed : null, ...more]))
    },
    {
      danger: false,
      line,
      tell: goes
        ? async () => {
            const { count: all, changed, shared, notes: first } = await goes()
            const more = [...first, all > count ? words.willGoHint : null, changed ? words.willStay : null, sentence(words.willShare, shared)]
            return [telling('circle-help', words.willGo(amount(all, names), all), more), all ? forCount(words.sure, all) : words.offTheList]
          }
        : null,
    },
  )
  const element = row(line, count ? back : null)
  return element
}

/** A question about some of them. `take` brings them too, and draws all of it anew. `leave` hears that nobody wants them. */
export function whetherToo(title, hint, count, take, leave, bringThem = words.bringToo) {
  const line = row(
    about('circle-help', title, hint),
    actions(
      wordButton(text.no, () => {
        line.remove()
        leave?.()
      }),
      wordButton(forCount(bringThem, count), ({ target }) => {
        target.disabled = true
        take()
      }),
    ),
  )
  return line
}

/** For those that were deleted here once. */
export const deletedHere = (count, take, leave) => whetherToo(words.deletedHere(number.format(count), count), forCount(words.deletedHereHint, count), count, take, leave)

/** For visits from a time of which the history was cleared here. */
export const clearedHere = (count, take, leave) => whetherToo(words.clearedHere(number.format(count), count), forCount(words.clearedHereHint, count), count, take, leave, words.bringVisitsToo)

/** The same as one sentence, for a file from which nothing else came, with the word for bringing them after all. */
export const heldBack = count => [words.clearedHere(number.format(count), count), forCount(words.bringVisitsToo, count)]
export const programsLeft = count => [words.programs(number.format(count), count), forCount(words.bringToo, count)]

/** For what is no page in a file that any page can have saved. */
export function programsHere(programs, take, leave) {
  const names = firstOf(programs.map(one => quoted(one)), 4, words.morePrograms)
  return whetherToo(words.programs(number.format(programs.length), programs.length), `${forCount(words.programsHint, programs.length)} ${names}`, programs.length, take, leave)
}

async function bringFavourites(name, found, person) {
  const { same, noneCame, stayed } = words.favourites
  const all = panel()
  /** How many have come from this file until now. What is no page, and what was deleted here, comes only with a yes of its own. */
  let sum = 0
  async function bring(how) {
    const { id, favourites } = await lazy.bringFile(name, found, { person: person?.id, ...how })
    const { added, leftOut, programs, gone } = favourites
    sum += added
    const others = [
      programs.length ? programsHere(programs, () => bring({ ...how, withPrograms: true })) : null,
      gone ? deletedHere(gone, () => bring({ ...how, again: true })) : null,
    ].filter(Boolean)
    const line = result({
      kind: 'favourites',
      count: sum,
      title: leftOut || others.length ? noneCame : same,
      isGood: sum > 0 || !(leftOut || others.length),
      notes: [sentence(words.leftOut, leftOut)],
      async goes() {
        const { favourites, changed, shared, isTouched } = await lazy.whatGoes(id)
        return { count: favourites, changed, shared, notes: [isTouched && (await whatEnds()), await whatLeaves({ favourites })] }
      },
      async undo() {
        const back = await lazy.takeBack(id)
        all.replaceChildren(line)
        return { gone: back.favourites, more: [back.changed ? stayed : null, sentence(words.shared, back.shared)].filter(Boolean) }
      },
    })
    all.replaceChildren(line, ...others)
  }
  await bring({})
  return all
}

/** For some another password stands here already. `hear` gets to know whether all those from the file are in use now. `said` are the words
 * for it, in which the old one is the one that counts at this moment. */
function whichOne(different, hear, said = words) {
  const count = different.length
  const sites = [...new Set(different.map(({ login }) => siteOf(login.origin)))]
  const line = row()
  const ask = () =>
    line.replaceChildren(
      about('circle-help', said.different(number.format(count), count), firstOf(sites, 8, words.moreSites)),
      actions(
        wordButton(forCount(said.old, count), () => line.replaceChildren(about('circle-check', forCount(said.oldStayed, count)))),
        wordButton(forCount(said.new, count), async () => {
          line.replaceChildren(...waiting().firstChild.childNodes)
          const { count: some, failed, undo } = await lazy.changePasswords(different)
          hear(some === count)
          const notes = [failed ? words.notAllIn : null, some + failed < count ? words.passwords.stayed : null]
          line.replaceChildren(
            some ? telling(failed ? 'triangle-alert' : 'circle-check', forCount(said.newIn, some), notes) : about('info', failed ? words.failed : forCount(words.noneIn, count)),
            some
              ? wordButton(text.undo, async ({ target }) => {
                  target.disabled = true
                  await undo()
                  hear(false)
                  ask()
                })
              : '',
          )
        }),
      ),
    )
  ask()
  return line
}

/** Puts these passwords among the others, and gives a panel that says what came of it. When they come from a file that can be deleted:
 * `file` is its path, its state when it was read, and `anew` for one that has changed since. */
const bringPasswords = async ({ logins, left }, file) =>
  aboutPasswords(await lazy.keepPasswords(logins, { from: window, late: LATE, left, path: file?.path, state: file?.state }), left, file)

/** Whoever has the locked file gets everything there, also what has no place in the browser (vault-bring.mjs). */
const hasVault = () => lazy.vault.isOn() && lazy.vault.isThere()

/** For a table that comes without a file, from Google's page (google-passwords.mjs). Gives back what brings it, as `work` for workIn, or null
 * when it is none. */
export function readTable(table) {
  if (!hasVault()) {
    const found = lazy.passwordsInFile(table)
    return found && (async () => ({ all: await bringPasswords(found) }))
  }
  const found = lazy.thingsInTable(table)
  return found && (async () => (await import('./vault-bring.mjs')).bringThings(found))
}

/** For every question about a file: what to do when passwords go out again. Then the file may be the only place where they are,
 * whichever result they belonged to, and in whichever window that stands. */
const files = new Set()
hearAll('custom-passwords-out', ({ which, out }) => files.forEach(hear => hear(which, out)))

function aboutPasswords({ added, same, twice, different, refused }, left, file) {
  const { more, ...counts } = left
  const isLeft = refused + twice.length + more.length + Object.values(counts).reduce((sum, count) => sum + count, 0) > 0
  const { same: hadAll, noneNew, noneCame } = words.passwords
  const sites = [...new Set(twice.map(({ origin }) => siteOf(origin)))]
  const names = more.map(name => quoted(name))
  const line = file ? deleting(file) : null
  /** Whether those for which another password stood here are only in the file, and which ones have gone out again since. */
  let isOpen = different.length > 0
  const gone = new Set()
  const look = () => line?.warn(isLeft || isOpen || gone.size > 0)
  look()
  if (line) {
    files.add((which, out) => {
      if (out) gone.add(which)
      else gone.delete(which)
      look()
    })
  }
  return panel(
    ...[
      result({
        kind: 'passwords',
        count: added.length,
        title: same || different.length ? (different.length || isLeft ? noneNew : hadAll) : noneCame,
        isGood: added.length + same + different.length > 0,
        notes: [
          added.length || different.length || isLeft ? sentence(words.known, same) : null,
          twice.length ? words.twice(firstOf(sites, 4, words.moreSites), twice.some(({ timePasswordChanged }) => timePasswordChanged)) : null,
          sentence(words.refused, refused),
          ...Object.entries(words.left).map(([kind, say]) => sentence(say, counts[kind])),
          more.length ? words.columns(firstOf(names, 4, words.moreColumns), more.length) : null,
        ],
        undo: async () => ({ gone: await lazy.removePasswords(added) }),
      }),
      different.length
        ? whichOne(different, isIn => {
            isOpen = !isIn
            look()
          })
        : null,
      line?.element,
    ].filter(Boolean),
  )
}

/** A file full of passwords lies open to everybody. It is deleted for good, and not put into the bin. When something is in it
 * that is nowhere else (`warn`), that is said first, and the button is not the main one. */
export function deleting({ path, state, anew }) {
  const isInCloud = /onedrive/i.test(path)
  /** It asks for the same file once more. What came before keeps its way back, but no question about a file any more. */
  const again = async ({ target }) => {
    target.disabled = true
    if (await anew()) element.remove()
    else target.disabled = false
  }
  const button = wordButton(words.deleteButton, async () => {
    button.disabled = true
    try {
      if (!(await IOUtils.exists(path))) {
        // It can have been put into another place, and lie there as open as before.
        element.replaceChildren(about('info', words.notThere, words.notThereHint))
        return
      }
      if ((await measure(path)).state !== state) {
        element.replaceChildren(about('file', words.changedSince, words.changedSinceHint), wordButton(forCount(words.passwords.take, 2), again))
        return
      }
      await IOUtils.remove(path)
      element.replaceChildren(about('circle-check', words.deleted, isInCloud ? words.cloud : ''))
    } catch (error) {
      console.error(error)
      button.disabled = false
      note.textContent = words.notDeleted
    }
  })
  const element = row(about('trash-2', words.delete, words.deleteHint), button)
  const note = element.querySelector('.set-hint')
  function warn(isLost) {
    button.classList.toggle('primary', !isLost)
    note.textContent = isLost ? `${words.deleteHint} ${words.deleteLost}` : words.deleteHint
  }
  return { element, warn }
}

/** Brings what is in the file at `path`. Gives back a panel that says what came of it, or in `why` why nothing did. The file is
 * read now, also when somebody has looked into it before: it may be another one since. `anew` does the same once more, and gives
 * back whether something came. */
export async function bringPath(kind, path, { person, anew }) {
  if (kind === 'passwords' && hasVault()) return (await import('./vault-bring.mjs')).bringVaultPath(path, { anew })
  const { none, unreadable } = words[kind]
  const { size, state } = await measure(path)
  if (size > MOST_CHOSEN[kind]) return { why: words.tooLarge }
  let found = null
  try {
    found = readers[kind](await wordsIn(path, kind))
  } catch (error) {
    return { why: error.isTooLarge ? words.tooLarge : unreadable }
  }
  if (!found) return { why: none }
  return { all: await (kind === 'passwords' ? bringPasswords(found, { path, state, anew }) : bringFavourites(PathUtils.filename(path), found, person)) }
}

/** All panels that say what came, in whichever window they stand. */
const panels = new WeakSet()

/** For a window into which something comes: one piece of work after the other, also when somebody presses faster than that. What
 * came stays in sight with its way back, the newest first. Each `work` gives `all`, a panel, or in `why` why there is none.
 * `show` puts these panels into `place`, and `failed` is said when it broke. */
export function workIn(win, kind, { place, problem, show, failed = words.failed }) {
  const { signal } = win.closed
  const results = []
  let turn = Promise.resolve()
  let isBusy = false

  async function run(work) {
    isBusy = true
    problem.hidden = true
    const before = [...place.childNodes]
    place.replaceChildren(waiting(), ...results)
    const { all, why } = await work().catch(error => {
      console.error(error)
      return { why: failed }
    })
    isBusy = false
    if (all) panels.add(all)
    // Whoever has closed the window meanwhile still sees what came of it.
    if (signal.aborted) {
      if (all) showLater(kind, all)
      else say(why, { picture: 'info' })
    } else if (all) {
      results.unshift(all)
      show(results)
    } else {
      place.replaceChildren(...before)
      problem.textContent = why
      problem.hidden = false
    }
    return Boolean(all)
  }

  return {
    isBusy: () => isBusy,
    /** Whether something goes on or has come. */
    isInUse: () => isBusy || results.length > 0,
    /** Gives back whether something came. */
    next: work => (turn = turn.then(() => run(work))),
  }
}

/* ---- The window */

const step = (title, ...parts) => make('li', {}, make('div', {}, make('strong', {}, title), ...parts))
const hint = (...parts) => make('p', { className: 'set-hint' }, ...parts)
const key = name => make('kbd', {}, name)

function steps(kind, person, choose) {
  const { browser } = person
  const { address, name, how, isDirect } = wayTo(kind, browser)
  const [before, between, end] = words.paste
  const canOpen = canOpenOther(person)
  const isThere = canOpen && isDirect
  const main = { className: 'glass-button primary', autofocus: true }
  // The next step needs the address in the clipboard. Whatever lies there now could be a password.
  const first = canOpen
    ? [
        hint(isThere ? words.openRight : words.openHint),
        wordButton(
          words.openButton,
          () => {
            if (!isThere) copy(address)
            openOther(person, address)
          },
          main,
        ),
      ]
    : [
        hint(words.copyFirst),
        wordButton(
          words.copyAddress,
          ({ currentTarget: button }) => {
            copy(address)
            button.textContent = text.click.copied
          },
          main,
        ),
      ]
  const [find, press] = words.then[how] ?? []
  return make(
    'ol',
    { className: 'moving-steps' },
    step(words.open(named(browser.name)), ...first),
    isThere
      ? null
      : step(
          [],
          make('p', {}, before, key(keysHere('Ctrl V')), between, key('Enter'), end),
          hint(
            words.pasteHint,
            ' ',
            make('code', {}, address),
            pictureButton('copy', words.copyAddress, () => copy(address)),
          ),
        ),
    step([], make('p', {}, ...(name && how ? [find, make('b', {}, name), press] : [words[kind].look]), words.save), name && how === 'menu' ? hint(words.notWindow) : null),
    step(words.back, hint(words.waiting), wordButton(words.choose, choose)),
  )
}

const pictureOf = kind => (kind === 'favourites' ? 'star' : 'key-round')

function fill(win, kind, person) {
  const { signal } = win.closed
  const { body } = win
  const problem = make('p', { className: 'moving-problem', role: 'alert', hidden: true })
  const place = pressOnce(make('div', { className: 'moving', role: 'status' }))
  /** Once something has come no other file is looked for. */
  const done = new AbortController()
  const work = workIn(win, kind, { place, problem, show })
  /** The file that came last. */
  let latest = ''

  const { ask, onlyYou, any, anyHint } = words[kind]
  const head = [make('h3', {}, person ? ask(named(person.browser.name)) : any), make('p', {}, person ? onlyYou : anyHint)]
  body.classList.add('moving-body')
  body.append(make('header', {}, iconTile(pictureOf(kind)), make('div', {}, ...head)), problem, place)

  const draw = () =>
    place.replaceChildren(
      person ? steps(kind, person, choose) : panel(row(make('span', { className: 'set-about' }, icon('file'), words.waiting), wordButton(words.choose, choose, { className: 'glass-button primary', autofocus: true }))),
    )

  function bring(path) {
    latest = path
    return work.next(() => bringPath(kind, path, { person, anew: () => bring(path) }))
  }

  function show(results) {
    done.abort()
    if (!person) for (const [at, line] of [words[kind].title, quoted(PathUtils.filename(latest), { isFile: true })].entries()) head[at].textContent = line
    place.replaceChildren(...results)
    if (win.isInFront) win.takeKeyboard()
  }

  async function choose() {
    const path = await chooseFile(kind)
    if (path && !signal.aborted) bring(path)
  }

  draw()
  waitForFile(kind, body, { ask: found => askByItself(win, place, found), take: bring, back: draw, isBusy: work.isBusy }, AbortSignal.any([signal, done.signal]))
}

const open = (kind, height, fillIn, how) =>
  openWindow({ id: `moving-${kind}`, title: words[kind].title, icon: pictureOf(kind), size: { width: 600, height }, place: inTheMiddle, isSimple: true, fill: fillIn }, { anew: true, ...how })

/** Opens it for favourites or for passwords. Without a person it only takes a file, and needs less room. */
export function openFileSteps(kind, person) {
  closeWindow(`moving-${kind}`)
  return open(kind, person ? 640 : 300, win => fill(win, kind, person))
}

/** Whoever has closed the window meanwhile still sees what came of it: the file with all passwords lies there. What stands in that
 * window already keeps its way back. */
export function showLater(kind, all) {
  const others = [...document.querySelectorAll(`#moving-${kind} .set-panel`)].filter(one => one !== all && panels.has(one))
  panels.add(all)
  const win = open(
    kind,
    300,
    ({ body }) => {
      body.classList.add('moving-body')
      body.append(pressOnce(make('div', { className: 'moving', role: 'status' }, all, ...others)))
    },
    { focus: false },
  )
  win.pause()
}

/* ---- Whoever closes even the whole browser window while passwords are coming hears of it in another one, if there is any: the
 * file with all of them still lies there. */

const LATE = 'custom-passwords-late'

const bringLater = path => async () => {
  const { all, why } = await bringPath('passwords', path, { anew: bringLater(path) }).catch(error => {
    console.error(error)
    return { why: words.failed }
  })
  if (all) showLater('passwords', all)
  else say(why, { picture: 'info' })
  return Boolean(all)
}

/** An account at Mozilla had other passwords for some sites than a table that somebody had brought here before (password-file.sys.mjs). Those
 * of the account count, as long as nobody says something else. */
export const askAboutAccount = different => showLater('passwords', panel(whichOne(different, () => {}, words.ofAccount)))

hearLate(LATE, ({ result: report, left, path, state }) => showLater('passwords', aboutPasswords(report, left, path ? { path, state, anew: bringLater(path) } : null)))
