/* Settings: passwords, and what fills in forms. */

import { onOff } from './setting-kinds.mjs'

export const settings = {
  savePasswords: { icon: 'key-round', ...onOff('signon.rememberSignons') },
  fillPasswords: { icon: 'keyboard', ...onOff('signon.autofillForms') },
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
}

export const words = {
  el: {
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
