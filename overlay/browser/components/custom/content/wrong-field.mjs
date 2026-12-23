/* What is said at a field that is missing something or has something wrong. A page may have a sentence of its own, and
 * that one stays. For the engine's sentences, which sound like a program, there are friendlier ones here. */

import { language } from './texts.mjs'

/** The sentences of the engine by their names there. What stands in them comes after. */
const SENTENCES = {
  el: {
    ValueMissing: () => 'Συμπληρώστε και αυτό, για να συνεχίσετε.',
    CheckboxMissing: () => 'Πατήστε στο κουτάκι, για να συνεχίσετε.',
    RadioMissing: () => 'Διαλέξτε ένα από αυτά, για να συνεχίσετε.',
    FileMissing: () => 'Διαλέξτε ένα αρχείο, για να συνεχίσετε.',
    SelectMissing: () => 'Διαλέξτε κάτι από τη λίστα, για να συνεχίσετε.',
    InvalidEmail: () => 'Αυτό δεν μοιάζει με email. Γράφεται έτσι: maria@example.gr',
    InvalidURL: () => 'Γράψτε ολόκληρη τη διεύθυνση, για παράδειγμα https://example.gr',
    InvalidDate: () => 'Αυτή η ημερομηνία δεν είναι ολόκληρη ή δεν υπάρχει.',
    InvalidTime: () => 'Αυτή η ώρα δεν είναι ολόκληρη.',
    InvalidDateTime: () => 'Η ημερομηνία ή η ώρα δεν είναι ολόκληρη.',
    PatternMismatch: () => 'Η σελίδα το θέλει γραμμένο με άλλον τρόπο.',
    PatternMismatchWithTitle: how => `Η σελίδα το θέλει έτσι: ${how}`,
    BadInputNumber: () => 'Εδώ χρειάζεται ένας αριθμός.',
    TextTooLong: (most, now) => `Χωράνε έως ${most} γράμματα. Τώρα έχει ${now}.`,
    TextTooShort: (least, now) => `Χρειάζονται τουλάχιστον ${least} γράμματα. Τώρα έχει ${now}.`,
    NumberRangeOverflow: most => `Ο αριθμός μπορεί να είναι έως ${most}.`,
    NumberRangeUnderflow: least => `Ο αριθμός μπορεί να είναι από ${least} και πάνω.`,
    DateTimeRangeOverflow: last => `Μπορείτε να διαλέξετε έως ${last}.`,
    DateTimeRangeUnderflow: first => `Μπορείτε να διαλέξετε από ${first} και μετά.`,
    TimeReversedRangeUnderflowAndOverflow: (from, to) => `Μπορείτε να διαλέξετε από ${from} έως ${to}.`,
    StepMismatch: (one, other) => `Η σελίδα δεν το δέχεται. Τα πιο κοντινά που δέχεται είναι ${one} και ${other}.`,
    StepMismatchOneValue: one => `Η σελίδα δεν το δέχεται. Το πιο κοντινό που δέχεται είναι ${one}.`,
  },
  en: {
    ValueMissing: () => 'Fill this in too, to continue.',
    CheckboxMissing: () => 'Tick this box to continue.',
    RadioMissing: () => 'Choose one of these to continue.',
    FileMissing: () => 'Choose a file to continue.',
    SelectMissing: () => 'Choose something from the list to continue.',
    InvalidEmail: () => 'This does not look like an email address. It is written like this: maria@example.com',
    InvalidURL: () => 'Write the whole address, for example https://example.com',
    InvalidDate: () => 'This date is not complete or does not exist.',
    InvalidTime: () => 'This time is not complete.',
    InvalidDateTime: () => 'The date or the time is not complete.',
    PatternMismatch: () => 'The page wants this written in another way.',
    PatternMismatchWithTitle: how => `The page wants it like this: ${how}`,
    BadInputNumber: () => 'A number is needed here.',
    TextTooLong: (most, now) => `There is room for ${most} letters. It has ${now} now.`,
    TextTooShort: (least, now) => `At least ${least} letters are needed. It has ${now} now.`,
    NumberRangeOverflow: most => `The number can be up to ${most}.`,
    NumberRangeUnderflow: least => `The number can be ${least} or more.`,
    DateTimeRangeOverflow: last => `You can choose ${last} or earlier.`,
    DateTimeRangeUnderflow: first => `You can choose ${first} or later.`,
    TimeReversedRangeUnderflowAndOverflow: (from, to) => `You can choose from ${from} to ${to}.`,
    StepMismatch: (one, other) => `The page does not take this. The nearest it takes are ${one} and ${other}.`,
    StepMismatchOneValue: one => `The page does not take this. The nearest it takes is ${one}.`,
  },
}

/** The engine's own files, in the language of the browser and in English: a page may still speak the other one. */
const FILES = ['chrome://global/locale/dom/dom.properties', 'resource://gre/res/locale/dom/dom.properties']

/** Finds out which sentence it is, whatever stands in the places that differ. */
function patterns() {
  const all = []
  for (const file of FILES) {
    const bundle = Services.strings.createBundle(file)
    for (const [name, sentence] of Object.entries(SENTENCES[language])) {
      const pieces = bundle.GetStringFromName(`FormValidation${name}`).split(/%(?:\d\$)?S/)
      all.push([new RegExp(`^${pieces.map(RegExp.escape).join('(.*?)')}$`, 's'), sentence])
    }
  }
  return all
}

/** The engine gives Greeks a clock with twelve hours. In the field itself and everywhere else they have 24. */
const onWholeClock = value =>
  value.replace(/(\d{1,2}):(\d\d)\s?([πμ])\.μ\./g, (_, hour, minute, half) => `${String((hour % 12) + (half === 'μ' ? 12 : 0)).padStart(2, '0')}:${minute}`)

let known
function inOurWords(message) {
  known ??= patterns()
  for (const [pattern, sentence] of known) {
    const found = pattern.exec(message)
    if (found) return sentence(...found.slice(1).map(onWholeClock))
  }
  return message
}

export function buildWrongField() {
  const dressed = new WeakSet()
  document.addEventListener('popupshowing', ({ target: panel }) => {
    if (panel.id !== 'invalid-form-popup' || dressed.has(panel)) return
    dressed.add(panel)
    const words = panel.firstElementChild
    const say = () => {
      const ours = inOurWords(words.textContent)
      if (ours !== words.textContent) words.textContent = ours
    }
    // It may say something else while it is open, because the person goes on typing.
    new MutationObserver(say).observe(words, { childList: true, characterData: true, subtree: true })
    say()
  })
}
