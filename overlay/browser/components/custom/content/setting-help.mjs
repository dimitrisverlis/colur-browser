/* Settings: a copy of everything, what goes to whoever makes this browser, of what it is made, and beginning anew. */

import { onOff, prefs } from './setting-kinds.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { CrashSubmit: 'resource://gre/modules/CrashSubmit.sys.mjs' })

const REPORTS = 'browser.crashReports.unsubmittedCheck.autoSubmit2'

export const settings = {
  copies: { icon: 'archive', kind: 'actions', actions: { open: async () => (await import('./copies.mjs')).openCopies() } },
  crashReports: {
    icon: 'bug',
    ...onOff(REPORTS),
    async write(isWanted) {
      // What happened while somebody did not want this is not told afterwards either.
      if (isWanted && !prefs.get(REPORTS) && prefs.get('custom.crashes.asked')) for (const id of await lazy.CrashSubmit.pendingIDs(new Date(0))) await lazy.CrashSubmit.ignore(id)
      prefs.set(REPORTS, isWanted)
    },
    // An answer that somebody has given, and no matter of taste.
    changed: () => false,
  },
  source: {
    icon: 'file-code',
    kind: 'actions',
    actions: { code: () => openTrustedLinkIn('{{website}}', 'tab'), licences: () => openTrustedLinkIn('about:license', 'tab') },
  },
  startOver: {
    icon: 'rotate-ccw',
    isRare: true,
    kind: 'actions',
    sure: true,
    actions: { reset: async () => (await import('./setting-list.mjs')).resetAll() },
  },
}

export const words = {
  el: {
    copies: {
      title: 'Αντίγραφο ασφαλείας',
      hint: 'Ένα αρχείο με όλα όσα έχετε εδώ, και επαναφορά από αυτό.',
      actions: { open: 'Άνοιγμα' },
      words: 'backup επαναφορά restore εξαγωγή καινούριος υπολογιστής μεταφορά προφίλ',
    },
    crashReports: {
      title: 'Αποστολή αναφορών σφαλμάτων',
      hint: 'Όταν ο browser κλείνει ξαφνικά, στέλνει τεχνικές πληροφορίες για να διορθωθεί. Ποτέ διευθύνσεις, κείμενα ή κωδικούς.',
      words: 'crash κλείνει μόνος του πρόβλημα',
    },
    source: {
      title: 'Ανοιχτός κώδικας',
      hint: 'Καθένας μπορεί να δει πώς είναι φτιαγμένος ο browser, να τον αλλάξει και να τον δώσει παρακάτω, με την άδεια MPL 2.0.',
      actions: { code: 'Ο κώδικας', licences: 'Οι άδειες' },
      words: 'open source άδεια χρήσης mozilla github δωρεάν',
    },
    startOver: {
      title: 'Όλες οι ρυθμίσεις όπως στην αρχή',
      hint: 'Αγαπημένα, ιστορικό, κωδικοί και πρόσθετα μένουν όπως είναι.',
      actions: { reset: 'Επαναφορά' },
      sure: 'Ναι, όλες όπως στην αρχή',
      words: 'επαναφορά εργοστασιακές reset',
    },
  },
  en: {
    copies: {
      title: 'Backup',
      hint: 'One file with everything that you have here, and the way back from it.',
      actions: { open: 'Open' },
      words: 'copy save restore export new computer move profile',
    },
    crashReports: {
      title: 'Send crash reports',
      hint: 'When the browser closes suddenly, it sends technical details so that it can be fixed. Never addresses, text or passwords.',
      words: 'crash closes by itself problem',
    },
    source: {
      title: 'Open source',
      hint: 'Everybody can see how the browser is made, change it and pass it on, under the licence MPL 2.0.',
      actions: { code: 'The code', licences: 'The licences' },
      words: 'license rights mozilla github free',
    },
    startOver: {
      title: 'All settings as they were at first',
      hint: 'Favourites, history, passwords and extensions stay as they are.',
      actions: { reset: 'Put them back' },
      sure: 'Yes, all as at first',
      words: 'reset factory default restore',
    },
  },
}
