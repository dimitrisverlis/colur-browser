/* Settings: passwords, and what fills in forms. Whoever has the locked file (vault.sys.mjs) finds here what belongs to it. */

import { list, onOff } from './setting-kinds.mjs'
import { forProgram, fromProgram, namesOf, pressed } from './vault-hotkey.mjs'
import { WORDS as vaultWords } from './vault-words.mjs'

const lazy = {}
ChromeUtils.defineLazyGetter(lazy, 'vault', () => ChromeUtils.importESModule('resource://custom/vault.sys.mjs'))
ChromeUtils.defineLazyGetter(lazy, 'passkeys', () => ChromeUtils.importESModule('resource://custom/vault-passkeys.sys.mjs'))

const isOn = () => lazy.vault.isOn() && lazy.vault.isThere()
const windows = () => import('./vault-open.mjs')

/** What the program says of itself. It is not kept among the settings of the browser, because it counts for all browsers here. */
const ofVault = rest => ({ isHere: isOn, prefs: [], changed: () => false, ...rest })
const isWindows = Services.appinfo.OS === 'WINNT'
/** What only a program can do that stays when the browser closes. */
const ofStaying = rest => ofVault({ isHere: () => isOn() && lazy.vault.stays, ...rest })
const now = async () => lazy.vault.state() ?? lazy.vault.ask('state')

export const settings = {
  /** It only says so. */
  vaultMissing: { icon: 'triangle-alert', kind: 'actions', isHere: () => lazy.vault.isMissing(), actions: {} },
  vaultBegin: { icon: 'file-lock', kind: 'actions', isHere: () => lazy.vault.isThere() && !lazy.vault.isOn(), actions: { begin: async () => (await windows()).openBegin() } },
  savePasswords: { icon: 'key-round', ...onOff('signon.rememberSignons') },
  fillPasswords: { icon: 'keyboard', isHere: () => !isOn(), ...onOff('signon.autofillForms') },
  vaultLock: list(['5', '15', '60', '240', '0'], ofVault({ icon: 'clock', read: async () => String((await now()).lockAfter), write: value => lazy.vault.ask('lockAfter', { minutes: Number(value) }) })),
  vaultHello: ofVault({
    icon: 'fingerprint',
    kind: 'switch',
    isHere: () => isOn() && Boolean(lazy.vault.state()?.hello.can),
    read: async () => (await now()).hello.on,
    write: async value => (await windows()).askForHello(value),
  }),
  vaultPasskeys: { icon: 'fingerprint', isHere: () => isOn() && lazy.passkeys.canKeep, ...onOff('custom.vault.passkeys') },
  vaultKeys: ofStaying({
    icon: 'keyboard',
    kind: 'switch',
    read: async () => (await now()).keys.on,
    write: async value => {
      await lazy.vault.ask('alone', { keys: value })
      // The program tries them a moment later, and hears then whether nobody else has them.
      if (value) (await windows()).lookWhetherTaken('keys')
    },
  }),
  vaultWhich: ofStaying({
    icon: 'keyboard',
    kind: 'keys',
    usual: 'ctrl+shift+32',
    names: namesOf,
    pressed,
    changed: async () => (await settings.vaultWhich.read()) !== settings.vaultWhich.usual,
    reset: () => settings.vaultWhich.write(settings.vaultWhich.usual),
    read: async () => fromProgram((await now()).keys.which),
    write: async value => {
      await lazy.vault.ask('alone', { which: forProgram(value) })
      ;(await windows()).lookWhetherTaken('keys')
    },
  }),
  vaultBeside: ofStaying({ icon: 'mouse-pointer-click', kind: 'switch', read: async () => (await now()).beside, write: value => lazy.vault.ask('alone', { beside: value }) }),
  vaultBegins: ofStaying({ icon: 'power', kind: 'switch', read: async () => (await now()).begins, write: value => lazy.vault.ask('alone', { begins: value }) }),
  vaultSsh: ofStaying({
    icon: 'file-lock',
    kind: 'switch',
    read: async () => (await now()).ssh.on,
    write: async value => {
      await lazy.vault.ask('alone', { ssh: value })
      if (value) (await windows()).lookWhetherTaken('ssh')
    },
  }),
  vaultGit: ofStaying({ icon: 'git-branch', isRare: true, kind: 'actions', actions: { open: async () => (await import('./vault-ssh.mjs')).openGit() } }),
  vaultCloud: ofVault({ icon: 'smartphone', kind: 'actions', actions: { open: async () => (await import('./vault-cloud.mjs')).openCloud() } }),
  vaultBring: ofVault({ icon: 'download', kind: 'actions', actions: { bring: async () => (await import('./vault-bring.mjs')).openBring() } }),
  vaultPassword: ofVault({ icon: 'key-round', kind: 'actions', actions: { change: async () => (await windows()).openChange() } }),
  savedDetails: {
    icon: 'map-pin',
    kind: 'actions',
    // The windows for them stand at these names of the engine (saved-details.mjs).
    actions: {
      addresses: () => openPreferences('privacy-address-autofill'),
      cards: () => openPreferences('privacy-payment-methods-autofill'),
    },
  },
  makePasswords: { icon: 'wand-sparkles', isRare: true, ...onOff('signon.generation.enabled') },
  vaultCopies: ofVault({ icon: 'history', kind: 'actions', actions: { open: async () => (await import('./vault-past.mjs')).openPast() } }),
  vaultExport: ofVault({ icon: 'file-output', kind: 'actions', actions: { export: async () => (await import('./vault-give.mjs')).openExport() } }),
  vaultSheet: ofVault({ icon: 'printer', kind: 'actions', actions: { print: async () => (await windows()).openSheetAgain() } }),
  vaultFile: ofVault({ icon: 'folder-open', isRare: true, kind: 'actions', actions: { show: async () => (await windows()).showFile() } }),
  vaultEnd: ofVault({ icon: 'undo-2', isRare: true, kind: 'actions', actions: { back: async () => (await windows()).endVault() } }),
}

export const words = {
  el: {
    vaultMissing: { ...vaultWords.el.missing, actions: {}, words: 'antivirus ιός χάθηκαν κωδικοί' },
    vaultBegin: {
      title: vaultWords.el.begin.title,
      hint: `Σε ένα κλειδωμένο αρχείο, μαζί με κάρτες και σημειώσεις. Ανοίγει με έναν κύριο κωδικό${isWindows ? ' ή με το δάχτυλό σας' : ''}.`,
      actions: { begin: 'Ξεκινήστε' },
      words: 'password manager διαχειριστής κλειδωμένο 1password bitwarden keepass κύριος',
    },
    vaultLock: { title: 'Κλείδωμα των κωδικών', hint: isWindows ? 'Όταν δεν αγγίζετε τον υπολογιστή. Κλειδώνουν και μαζί με τα Windows.' : 'Όταν δεν αγγίζετε τον υπολογιστή. Κλειδώνουν και όταν κοιμάται, και μόλις κλείσει ο browser.', options: { 5: 'Μετά από 5 λεπτά', 15: 'Μετά από 15 λεπτά', 60: 'Μετά από 1 ώρα', 240: 'Μετά από 4 ώρες', 0: isWindows ? 'Μόνο μαζί με τα Windows' : 'Μόνο όταν κοιμάται ο υπολογιστής ή κλείνει ο browser' }, words: 'password κύριος ώρα' },
    vaultHello: { title: 'Άνοιγμα με δάχτυλο, πρόσωπο ή PIN', hint: 'Αντί για τον κύριο κωδικό, όπως ανοίγετε τα Windows.', words: 'windows hello δακτυλικό αποτύπωμα βιομετρικά' },
    vaultPasskeys: { title: 'Passkeys', hint: 'Με αυτά μπαίνετε σε σελίδες χωρίς κωδικό. Μένουν κι αυτά στο κλειδωμένο αρχείο, αν το θέλετε κάθε φορά.', words: 'webauthn fido κλειδί χωρίς κωδικό' },
    vaultKeys: { title: 'Κωδικοί και σε άλλα προγράμματα', hint: 'Με τα πλήκτρα από κάτω ανοίγει από παντού ένα μικρό παράθυρο. Γράφει έναν κωδικό εκεί που είστε, για παράδειγμα στο Steam. Διαλέγετε εσείς ποιον.', words: 'ctrl shift space πλήκτρα προγράμματα autotype shortcut hotkey' },
    vaultWhich: { title: 'Τα πλήκτρα του', hint: 'Πατήστε πάνω τους, και μετά τα καινούρια.', press: 'Πατήστε τα νέα πλήκτρα…', back: 'Όπως ήταν στην αρχή', wrong: 'Αυτά τα χρειάζονται άλλα προγράμματα, ή γράφουν σημάδια όπως το €. Δοκιμάστε Ctrl και Shift μαζί με άλλο ένα.', words: 'ctrl shift space συντόμευση hotkey shortcut αλλαγή' },
    vaultBeside: { title: 'Και δίπλα στο πεδίο', hint: 'Όπου έχετε ήδη γράψει κωδικό με αυτά τα πλήκτρα, την επόμενη φορά η πρόταση βγαίνει μόνη της.', words: 'πρόταση συμπλήρωση προγράμματα autofill' },
    vaultSsh: { title: 'Κλειδιά SSH', hint: 'Τα δίνει στο ssh, στο Git και στο PuTTY, αφού σας ρωτήσει κάθε φορά ποιο πρόγραμμα το ζητά.', words: 'ssh git putty winscp github κλειδί agent' },
    vaultGit: { title: 'Ρύθμιση του Git', hint: 'Για να παίρνει τα κλειδιά από εδώ και να υπογράφει τις αλλαγές σας.', actions: { open: 'Δείτε την' }, words: 'commit github gpg υπογραφή' },
    vaultBegins: { title: 'Μαζί με τα Windows', hint: 'Για να έχετε τους κωδικούς σας και με κλειστό browser.', words: 'εκκίνηση startup άνοιγμα' },
    vaultCloud: { title: 'Και στο κινητό', hint: 'Το κλειδωμένο αρχείο και στο Google Drive, στο OneDrive ή στο Dropbox σας.', actions: { open: 'Δείτε πώς' }, words: 'phone κινητό τηλέφωνο cloud drive onedrive dropbox συγχρονισμός sync android iphone' },
    vaultBring: { title: 'Από άλλο πρόγραμμα', hint: 'Φέρτε εδώ ό,τι έχετε στο 1Password, στο Bitwarden, στο KeePass ή σε άλλο.', actions: { bring: 'Φέρτε τα' }, words: 'εισαγωγή import lastpass dashlane csv 1pux kdbx' },
    vaultPassword: { title: 'Κύριος κωδικός', hint: 'Αυτός που ανοίγει το κλειδωμένο αρχείο.', actions: { change: 'Αλλαγή' }, words: 'password master' },
    vaultCopies: { title: 'Παλιότερα αντίγραφα', hint: 'Ό,τι σβήστηκε ή άλλαξε, όπως ήταν πριν από λίγη ώρα ή πριν από έναν μήνα.', actions: { open: 'Δείτε τα' }, words: 'backup ιστορικό επαναφορά χάθηκε λάθος πίσω undo restore' },
    vaultExport: { title: 'Εξαγωγή', hint: 'Οι κωδικοί σας σε αρχείο, για άλλο πρόγραμμα ή ως αντίγραφο.', actions: { export: 'Διαλέξτε πώς' }, words: 'export csv json πίνακας excel bitwarden 1password chrome μεταφορά αντίγραφο' },
    vaultSheet: { title: 'Φύλλο για το συρτάρι', hint: 'Σε χαρτί: ο κύριος κωδικός, πού είναι το αρχείο και πώς ανοίγει.', actions: { print: 'Εκτύπωση' }, words: 'χαρτί εκτύπωση emergency kit ξέχασα' },
    vaultFile: { title: 'Το αρχείο με τους κωδικούς', hint: 'Κλειδωμένο. Το ανοίγουν και προγράμματα σαν το KeePass, με τον κύριο κωδικό.', actions: { show: 'Δείτε το' }, words: 'kdbx keepass φάκελος' },
    vaultEnd: { title: 'Πίσω στον browser', hint: 'Κωδικοί για σελίδες, κάρτες και διευθύνσεις γυρίζουν στον browser. Το αρχείο μένει εκεί που είναι, με ό,τι άλλο έχει.', actions: { back: 'Επιστροφή' }, words: 'κλείσιμο διακοπή' },
    savePasswords: {
      title: 'Αποθήκευση κωδικών',
      hint: 'Σας ρωτάμε όταν μπαίνετε σε μια σελίδα για πρώτη φορά.',
      words: 'password συνθηματικό',
    },
    fillPasswords: {
      title: 'Συμπλήρωση κωδικών',
      hint: 'Όσοι κωδικοί έχουν αποθηκευτεί γράφονται μόνοι τους.',
      words: 'password αυτόματα',
    },
    savedDetails: {
      title: 'Διευθύνσεις και κάρτες',
      hint: 'Όσες θυμάται ο browser για να συμπληρώνει τις φόρμες.',
      actions: { addresses: 'Διευθύνσεις', cards: 'Κάρτες' },
      words: 'διεύθυνση τηλέφωνο πιστωτική φόρμα αυτόματη συμπλήρωση',
    },
    makePasswords: {
      title: 'Πρόταση δυνατού κωδικού',
      hint: 'Όταν φτιάχνετε λογαριασμό, σας προτείνουμε έναν κωδικό που δεν μαντεύεται.',
      words: 'password δημιουργία τυχαίος strong',
    },
  },
  en: {
    vaultMissing: { ...vaultWords.en.missing, actions: {}, words: 'antivirus virus lost' },
    vaultBegin: {
      title: vaultWords.en.begin.title,
      hint: `In one locked file, with cards and notes. It opens with one main password${isWindows ? ', or with your finger' : ''}.`,
      actions: { begin: 'Begin' },
      words: 'manager locked 1password bitwarden keepass main master',
    },
    vaultLock: { title: 'Lock the passwords', hint: isWindows ? 'When you do not touch the computer. They lock together with Windows, too.' : 'When you do not touch the computer. They lock when it sleeps, too, and as soon as the browser closes.', options: { 5: 'After 5 minutes', 15: 'After 15 minutes', 60: 'After 1 hour', 240: 'After 4 hours', 0: isWindows ? 'Only together with Windows' : 'Only when the computer sleeps or the browser closes' }, words: 'main time' },
    vaultHello: { title: 'Open with a finger, a face or a PIN', hint: 'Instead of the main password, as you open Windows.', words: 'windows hello fingerprint biometric' },
    vaultPasskeys: { title: 'Passkeys', hint: 'With these you sign in to pages without a password. They stay in the locked file too, if you say so each time.', words: 'webauthn fido key without password' },
    vaultKeys: { title: 'Passwords in other programs, too', hint: 'With the keys below a small window opens from anywhere. It types a password where you are, for example in Steam. You choose which one.', words: 'ctrl shift space keys programs autotype shortcut hotkey' },
    vaultWhich: { title: 'Its keys', hint: 'Press on them, and then the new ones.', press: 'Press the new keys…', back: 'As they were at first', wrong: 'Other programs need these, or they write signs such as €. Try Ctrl and Shift together with one more.', words: 'ctrl shift space shortcut hotkey change' },
    vaultBeside: { title: 'Beside the field, too', hint: 'Where you have typed a password with these keys before, the suggestion comes by itself the next time.', words: 'suggestion fill programs autofill' },
    vaultSsh: { title: 'SSH keys', hint: 'Gives them to ssh, Git and PuTTY, after asking you each time which program wants one.', words: 'git putty winscp github agent' },
    vaultGit: { title: 'Set up Git', hint: 'So that it takes the keys from here and signs your changes.', actions: { open: 'Look at it' }, words: 'commit github gpg sign' },
    vaultBegins: { title: 'Together with Windows', hint: 'So that you have your passwords while the browser is closed, too.', words: 'start startup open' },
    vaultCloud: { title: 'On your phone too', hint: 'The locked file in your Google Drive, OneDrive or Dropbox, too.', actions: { open: 'Show how' }, words: 'phone cloud drive onedrive dropbox sync android iphone' },
    vaultBring: { title: 'From another program', hint: 'Bring here what you have in 1Password, Bitwarden, KeePass or another one.', actions: { bring: 'Bring them' }, words: 'import lastpass dashlane csv 1pux kdbx' },
    vaultPassword: { title: 'Main password', hint: 'The one that opens the locked file.', actions: { change: 'Change' }, words: 'master' },
    vaultCopies: { title: 'Older copies', hint: 'Whatever was deleted or changed, as it was a short while ago or a month ago.', actions: { open: 'Show them' }, words: 'backup history restore lost mistake back undo' },
    vaultExport: { title: 'Export', hint: 'Your passwords in a file, for another program or as a copy.', actions: { export: 'Choose how' }, words: 'csv json table excel bitwarden 1password chrome move copy' },
    vaultSheet: { title: 'A sheet for the drawer', hint: 'On paper: the main password, where the file lies and how it opens.', actions: { print: 'Print' }, words: 'paper emergency kit forgot' },
    vaultFile: { title: 'The file with the passwords', hint: 'It is locked. Programs such as KeePass open it too, with the main password.', actions: { show: 'Show it' }, words: 'kdbx keepass folder' },
    vaultEnd: { title: 'Back to the browser', hint: 'Passwords for pages, cards and addresses go back to the browser. The file stays where it is, with everything else in it.', actions: { back: 'Go back' }, words: 'stop end' },
    savePasswords: {
      title: 'Save passwords',
      hint: 'We ask when you sign in to a page for the first time.',
      words: 'login',
    },
    fillPasswords: { title: 'Fill in passwords', hint: 'Saved passwords are typed for you.', words: 'autofill login' },
    savedDetails: {
      title: 'Addresses and cards',
      hint: 'Those that the browser remembers to fill in forms.',
      actions: { addresses: 'Addresses', cards: 'Cards' },
      words: 'address telephone credit card form autofill',
    },
    makePasswords: { title: 'Suggest strong passwords', hint: 'When you make an account, we suggest a password that nobody can guess.', words: 'generate random' },
  },
}
