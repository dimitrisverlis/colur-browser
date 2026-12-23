/* The words of the reading view, and small helpers for building its parts. */

const WORDS = {
  el: {
    whole: 'Όλη η σελίδα',
    wholeHint: 'Πίσω στην κανονική σελίδα',
    aloud: 'Ανάγνωση φωναχτά',
    silent: 'Διακοπή ανάγνωσης',
    look: 'Γράμματα και χαρτί',
    contents: 'Περιεχόμενα',
    print: 'Εκτύπωση',
    /** The same in one word, for easy mode. */
    short: { aloud: 'Ανάγνωση', look: 'Γράμματα', contents: 'Περιεχόμενα', print: 'Εκτύπωση' },
    about: length => `περίπου ${length}`,
    left: length => `Ακόμη ${length}`,
    preparing: 'Ετοιμάζουμε το κείμενο…',
    toTop: 'Πάλι από την αρχή',
    noText: 'Δεν βρέθηκε κείμενο για διάβασμα',
    noTextHint: 'Αυτό γίνεται σε σελίδες που έχουν κυρίως εικόνες ή μόνο τίτλους. Μπορείτε να τη δείτε ολόκληρη.',
    away: 'Η σελίδα δεν άνοιξε',
    awayHint: 'Ίσως δεν υπάρχει σύνδεση στο διαδίκτυο, ή η σελίδα δεν απαντά αυτή τη στιγμή.',
    again: 'Δοκιμή ξανά',
    media: { video: 'Βίντεο', audio: 'Ήχος' },
    ownFile: 'Αρχείο στον υπολογιστή σας',
    larger: 'Μεγέθυνση',
    close: 'Κλείσιμο',
    onSite: site => `Ανοίγει στο ${site}`,
    onPage: 'Παίζει στην κανονική σελίδα',

    size: 'Μέγεθος',
    smaller: 'Μικρότερα γράμματα',
    bigger: 'Μεγαλύτερα γράμματα',
    letters: 'Γράμματα',
    kinds: { 'sans-serif': 'Απλά', serif: 'Βιβλίου', Verdana: 'Πλατιά', monospace: 'Γραφομηχανής' },
    paper: 'Χαρτί',
    papers: { auto: 'Αυτόματο', light: 'Λευκό', sepia: 'Σέπια', gray: 'Γκρι', dark: 'Σκούρο', black: 'Μαύρο', contrast: 'Αντίθεση', custom: 'Δικό σας' },
    colours: { background: 'Χαρτί', foreground: 'Γράμματα', 'unvisited-links': 'Σύνδεσμοι', 'visited-links': 'Σύνδεσμοι που ανοίξατε', 'selection-highlight': 'Η πρόταση που ακούγεται' },
    width: 'Πλάτος',
    widths: ['Στενό', 'Κανονικό', 'Φαρδύ'],
    lines: 'Γραμμές',
    lineSpaces: ['Κοντά', 'Κανονικά', 'Αραιά'],
    more: 'Περισσότερα',
    weight: 'Πόσο έντονα',
    weights: { light: 'Απαλά', regular: 'Κανονικά', bold: 'Έντονα' },
    letterSpace: 'Κενά στα γράμματα',
    wordSpace: 'Κενά στις λέξεις',
    spaces: ['Κανονικά', 'Αραιά', 'Πιο αραιά'],
    align: 'Στοίχιση',
    aligns: { left: 'Αριστερά', center: 'Στη μέση', right: 'Δεξιά', justify: 'Και στις δύο άκρες' },
    reset: 'Όλα όπως ήταν',
  },
  en: {
    whole: 'The whole page',
    wholeHint: 'Back to the page as it was',
    aloud: 'Read aloud',
    silent: 'Stop reading aloud',
    look: 'Letters and paper',
    contents: 'Contents',
    print: 'Print',
    short: { aloud: 'Read aloud', look: 'Letters', contents: 'Contents', print: 'Print' },
    about: length => `about ${length}`,
    left: length => `${length} left`,
    preparing: 'Preparing the text…',
    toTop: 'Back to the beginning',
    noText: 'There is no text to read here',
    noTextHint: 'This happens on pages that are mostly pictures or only headlines. You can look at the whole page instead.',
    away: 'The page did not open',
    awayHint: 'There may be no internet connection, or the page is not answering right now.',
    again: 'Try again',
    media: { video: 'Video', audio: 'Sound' },
    ownFile: 'File on your computer',
    larger: 'Larger',
    close: 'Close',
    onSite: site => `Opens on ${site}`,
    onPage: 'Plays on the whole page',

    size: 'Size',
    smaller: 'Smaller letters',
    bigger: 'Bigger letters',
    letters: 'Letters',
    kinds: { 'sans-serif': 'Plain', serif: 'Book', Verdana: 'Wide', monospace: 'Typewriter' },
    paper: 'Paper',
    papers: { auto: 'Automatic', light: 'White', sepia: 'Sepia', gray: 'Grey', dark: 'Dark', black: 'Black', contrast: 'Contrast', custom: 'Your own' },
    colours: { background: 'Paper', foreground: 'Letters', 'unvisited-links': 'Links', 'visited-links': 'Links you opened', 'selection-highlight': 'The sentence you hear' },
    width: 'Width',
    widths: ['Narrow', 'Normal', 'Wide'],
    lines: 'Lines',
    lineSpaces: ['Close', 'Normal', 'Apart'],
    more: 'More',
    weight: 'Strength',
    weights: { light: 'Soft', regular: 'Normal', bold: 'Strong' },
    letterSpace: 'Between letters',
    wordSpace: 'Between words',
    spaces: ['Normal', 'Wider', 'Widest'],
    align: 'Edges',
    aligns: { left: 'Left', center: 'In the middle', right: 'Right', justify: 'Both edges' },
    reset: 'Everything as it was',
  },
}

export const language = Services.locale.appLocaleAsBCP47.startsWith('el') ? 'el' : 'en'
export const text = WORDS[language]

/** Builds elements of this document. `on` holds their listeners, everything else becomes an attribute. */
export function maker(document) {
  const make = (tag, { className, on = {}, ...attributes } = {}, ...children) => {
    const element = document.createElement(tag)
    if (className) element.className = className
    for (const [name, value] of Object.entries(attributes)) {
      if (value !== undefined && value !== false) element.setAttribute(name, value === true ? '' : value)
    }
    // Only what a person does counts.
    for (const [name, listener] of Object.entries(on)) element.addEventListener(name, event => event.isTrusted && listener(event))
    element.append(...children.filter(child => child !== null && child !== undefined && child !== false))
    return element
  }
  const icon = name => {
    const element = make('span', { className: 'icon', 'aria-hidden': 'true' })
    element.style.setProperty('--icon', `url("chrome://custom/content/icons/${name}.svg")`)
    return element
  }
  /** A picture with its name as a hint. In easy mode a word stands beside it. */
  const button = (picture, label, click, { word, ...properties } = {}) =>
    make('button', { type: 'button', className: 'control', title: label, 'aria-label': label, on: { click }, ...properties }, icon(picture), word ? make('span', { className: 'word' }, word) : null)
  return { make, icon, button }
}

/** Words without the empty space that stands around and between them in the source of a page, and without the invisible
 * signs that turn them around. */
export const tidy = words =>
  String(words ?? '')
    .replace(/[\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

/** The same words in one form, without accents, capitals and signs, to find out whether two texts say the same. */
export const plain = words =>
  String(words ?? '')
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '')
