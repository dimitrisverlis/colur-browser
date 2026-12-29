/* Settings: how the browser and the pages look. */

import { AppConstants } from 'resource://gre/modules/AppConstants.sys.mjs'
import { choosePicture, hasPicture } from './home-picture.mjs'
import { cards, list, onOff, pref, prefs, UNCHANGED } from './setting-kinds.mjs'
import { language } from './texts.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { ZoomUI: 'resource:///modules/ZoomUI.sys.mjs' })

const DARK = 'ui.systemUsesDarkTheme'
const STILL = 'ui.prefersReducedMotion'
/** Scroll bars that hide while nobody needs them. Each system has a word of its own for that, and a Mac also a setting. */
const HIDING_BARS = { win: ['widget.windows.overlay-scrollbars.enabled', false, true], linux: ['widget.gtk.overlay-scrollbars.enabled', false, true], macosx: ['ui.useOverlayScrollbars', 0, 1] }

/* ---- Letters. The engine keeps them for each writing apart, and a page that does not say its own has another one again. */

const WRITINGS = 'ar el he ja ko th x-armn x-beng x-cans x-cyrillic x-devanagari x-ethi x-geor x-gujr x-guru x-khmr x-knda x-math x-mlym x-orya x-sinh x-tamil x-telu x-tibt x-unicode x-western zh-CN zh-HK zh-TW'.split(' ')
const LEAST = WRITINGS.map(one => `font.minimum-size.${one}`)
/** A page can use letters with little feet, or without. Both are the same ones here. */
const FACES = WRITINGS.flatMap(one => [`font.name.serif.${one}`, `font.name.sans-serif.${one}`])
/** Whether pages may bring letters of their own. */
const OWN_LETTERS = 'browser.display.use_document_fonts'
const HERE = language === 'el' ? 'el' : 'x-western'

/** Pages that are open already would only take new sizes when they are loaded anew. They look at everything again when this one changes, also
 * when it is back at once. */
function setLeast(change) {
  LEAST.forEach(change)
  const has = prefs.get(OWN_LETTERS)
  prefs.set(OWN_LETTERS, has ? 0 : 1)
  prefs.set(OWN_LETTERS, has)
}

/** Those of the computer that have the letters of this language. */
const facesHere = () => Cc['@mozilla.org/gfx/fontenumerator;1'].createInstance(Ci.nsIFontEnumerator).EnumerateFontsAsync(HERE, '')

const FULL_SIZE = 1
const setSize = value =>
  new Promise((resolve, reject) => {
    Cc['@mozilla.org/content-pref/service;1']
      .getService(Ci.nsIContentPrefService2)
      .setGlobal(FullZoom.name, value, Cu.createLoadContext(), { handleCompletion: resolve, handleError: reject })
  })

const THEME = 'custom.theme'
const OWN_COLOUR = 'custom.theme.own'
const PICTURE = 'custom.home.picture'
const choose = () => choosePicture(words[language].homePicture)

export const settings = {
  theme: {
    ...pref(THEME, { icon: 'palette', kind: 'themes', lastOwn: () => prefs.get(OWN_COLOUR) }),
    write(value) {
      if (value.startsWith('own ')) prefs.set(OWN_COLOUR, value.slice(4))
      prefs.set(THEME, value)
    },
  },
  homePicture: {
    ...pref(PICTURE, { icon: 'image', kind: 'picture', options: ['theme', 'none', 'own'] }),
    async write(value) {
      if (value === 'own' && !(await hasPicture()) && !(await choose())) return UNCHANGED
      return prefs.set(PICTURE, value)
    },
    /** Another one in the place of the one that is there. The home page notices it by itself (home.mjs). */
    async choose() {
      if (await choose()) Services.obs.notifyObservers(null, 'custom-home-picture')
    },
  },
  colours: cards(['auto', 'light', 'dark'], {
    icon: 'moon',
    pictures: true,
    prefs: [DARK],
    read: () => (prefs.isSet(DARK) ? (prefs.get(DARK) ? 'dark' : 'light') : 'auto'),
    write: value => (value === 'auto' ? prefs.reset(DARK) : prefs.set(DARK, value === 'dark' ? 1 : 0)),
  }),
  pagesPlace: cards(['side', 'top'], {
    icon: 'panel-left',
    pictures: true,
    prefs: ['sidebar.verticalTabs'],
    read: () => (prefs.get('sidebar.verticalTabs') ? 'side' : 'top'),
    write: value => prefs.set('sidebar.verticalTabs', value === 'side'),
  }),
  textSize: {
    icon: 'a-large-small',
    kind: 'steps',
    steps: [0.8, 0.9, 1, 1.1, 1.2, 1.33, 1.5, 1.7, 2],
    show: value => `${Math.round(value * 100)}%`,
    read: () => lazy.ZoomUI.getGlobalValue(),
    write: setSize,
    changed: async () => (await lazy.ZoomUI.getGlobalValue()) !== FULL_SIZE,
    reset: () => setSize(FULL_SIZE),
  },
  easy: { icon: 'user-round', ...onOff('custom.easy') },
  names: { icon: 'scan-text', ...onOff('custom.toolbar.names') },
  favouritesBar: { icon: 'star', ...onOff('custom.favourites.bar') },
  glass: { icon: 'app-window', ...onOff('custom.glass') },
  motion: {
    icon: 'play',
    kind: 'switch',
    prefs: [STILL],
    read: () => !matchMedia('(prefers-reduced-motion)').matches,
    write: value => prefs.set(STILL, value ? 0 : 1),
  },

  narrowList: { icon: 'panel-left', isRare: true, ...onOff('custom.rail.narrow') },
  leastLetters: {
    icon: 'a-large-small',
    isRare: true,
    kind: 'steps',
    steps: [0, 10, 12, 14, 16, 18, 20, 24],
    show: value => (value ? String(value) : '–'),
    prefs: LEAST,
    read: () => prefs.get(`font.minimum-size.${HERE}`),
    write: value => setLeast(name => prefs.set(name, value)),
    reset: () => setLeast(name => prefs.reset(name)),
  },
  letters: list(async () => [{ value: '' }, ...(await facesHere()).map(value => ({ value, title: value }))], {
    icon: 'type',
    isRare: true,
    prefs: [OWN_LETTERS, ...FACES],
    read: () => (prefs.get(OWN_LETTERS) ? '' : prefs.get(`font.name.sans-serif.${HERE}`)),
    write(value) {
      if (!value) return [...FACES, OWN_LETTERS].forEach(name => prefs.reset(name))
      for (const name of FACES) prefs.set(name, value)
      return prefs.set(OWN_LETTERS, 0)
    },
  }),
  onlyLetters: { icon: 'zoom-in', isRare: true, ...onOff('browser.zoom.full', false, true) },
  underline: { icon: 'underline', isRare: true, ...onOff('layout.css.always_underline_links') },
  // 0 leaves it to Windows, which has such colours for those who need them everywhere.
  contrast: { icon: 'contrast', isRare: true, ...onOff('browser.display.document_color_use', 2, 0) },
  scrollBars: { icon: 'gallery-vertical', isRare: true, ...onOff(...HIDING_BARS[AppConstants.platform]) },
}

export const words = {
  el: {
    theme: {
      title: 'Θέμα',
      hint: 'Τα χρώματα όλου του browser, και μια ζωγραφιά στην αρχική σελίδα.',
      options: { blue: 'Μπλε', sea: 'Θάλασσα', forest: 'Δάσος', olive: 'Ελιά', sun: 'Μέλι', sunset: 'Ηλιοβασίλεμα', cherry: 'Κεράσι', rose: 'Τριαντάφυλλο', lavender: 'Λεβάντα', night: 'Μεσάνυχτα', coffee: 'Καφές', stone: 'Πέτρα', own: 'Δικό σας' },
      rules: { hue: 'Χρώμα', much: 'Ένταση' },
      words: 'θέματα χρώματα χρώμα εμφάνιση ντύσιμο theme themes skin colours',
    },
    homePicture: {
      title: 'Εικόνα στην αρχική',
      hint: 'Η ζωγραφιά του θέματος, ή μια δική σας φωτογραφία.',
      options: { theme: 'Του θέματος', none: 'Καμία', own: 'Δική σας' },
      another: 'Άλλη εικόνα',
      failed: 'Αυτή η εικόνα δεν ανοίγει. Δοκιμάστε μια άλλη.',
      words: 'φόντο φωτογραφία ταπετσαρία νέα σελίδα background wallpaper photo',
    },
    colours: {
      title: 'Φωτεινό ή σκούρο',
      hint: 'Αλλάζουν μαζί και οι σελίδες που το υποστηρίζουν.',
      options: { auto: 'Όπως ο υπολογιστής', light: 'Φωτεινό', dark: 'Σκούρο' },
      words: 'χρώματα σκοτεινό νύχτα μαύρο άσπρο λευκό θέμα dark light mode theme',
    },
    pagesPlace: {
      title: 'Πού είναι οι ανοιχτές σελίδες',
      hint: 'Στο πλάι χωράνε ολόκληρα τα ονόματά τους.',
      options: { side: 'Στο πλάι', top: 'Επάνω' },
      words: 'καρτέλες tabs μενού πλαϊνό',
    },
    textSize: {
      title: 'Μέγεθος στις σελίδες',
      hint: 'Γράμματα και εικόνες, σε όλες τις σελίδες.',
      words: 'μεγάλα γράμματα ζουμ μεγέθυνση zoom font',
    },
    easy: {
      title: 'Εύκολη λειτουργία',
      hint: 'Μεγαλύτερα κουμπιά και γράμματα, με λέξεις παντού.',
      words: 'ηλικιωμένοι παππούς γιαγιά απλό μεγάλα κουμπιά',
    },
    names: {
      title: 'Λέξεις στα κουμπιά',
      hint: 'Κάθε κουμπί δείχνει και το όνομά του.',
      words: 'ονόματα κείμενο εικονίδια πίσω εμπρός',
    },
    favouritesBar: {
      title: 'Γραμμή αγαπημένων',
      hint: 'Δίπλα στη διεύθυνση, σε κάθε σελίδα. Στην αρχική και σε κάθε νέα σελίδα φαίνεται έτσι κι αλλιώς.',
      words: 'μπάρα σελιδοδείκτες bookmarks bar toolbar favorites',
    },
    glass: {
      title: 'Διαφάνεια',
      hint: 'Η σελίδα φαίνεται πίσω από τα παράθυρα. Κλείστε τη διαφάνεια αν ο υπολογιστής σας είναι αργός.',
      words: 'γυαλί εφέ αργός',
    },
    motion: {
      title: 'Κίνηση',
      hint: 'Τα παράθυρα ανοίγουν και κλείνουν με μια μικρή κίνηση.',
      words: 'animation εφέ',
    },
    narrowList: {
      title: 'Στενή λίστα σελίδων',
      hint: 'Στο πλάι φαίνονται μόνο οι εικόνες τους.',
      words: 'μαζεύω μικρή πλάι καρτέλες sidebar tabs collapse',
    },
    leastLetters: {
      title: 'Τα πιο μικρά γράμματα',
      hint: 'Καμία σελίδα δεν δείχνει μικρότερα από αυτό.',
      words: 'ελάχιστο μέγεθος ψιλά minimum font size',
    },
    letters: {
      title: 'Γράμματα των σελίδων',
      hint: 'Όλες οι σελίδες με τα γράμματα που σας βολεύουν.',
      none: 'Όπως τα θέλει κάθε σελίδα',
      words: 'γραμματοσειρά τύπος font typeface',
    },
    onlyLetters: {
      title: 'Το ζουμ μεγαλώνει μόνο τα γράμματα',
      hint: 'Οι εικόνες μένουν όπως είναι.',
      words: 'μεγέθυνση κείμενο text zoom',
    },
    underline: {
      title: 'Γραμμή κάτω από τους συνδέσμους',
      hint: 'Φαίνεται πάντα τι μπορείτε να πατήσετε.',
      words: 'υπογράμμιση links underline',
    },
    contrast: {
      title: 'Δυνατή αντίθεση',
      hint: 'Οι σελίδες δείχνουν μόνο με λίγα, δυνατά χρώματα.',
      words: 'χρώματα όραση contrast high προσβασιμότητα',
    },
    scrollBars: {
      title: 'Η μπάρα κύλισης φαίνεται πάντα',
      hint: 'Στην άκρη κάθε σελίδας, και όταν δεν κουνάτε το ποντίκι.',
      words: 'scrollbar ράβδος κύλιση',
    },
  },
  en: {
    theme: {
      title: 'Theme',
      hint: 'The colours of the whole browser, and a drawing on the home page.',
      options: { blue: 'Blue', sea: 'Sea', forest: 'Forest', olive: 'Olive', sun: 'Honey', sunset: 'Sunset', cherry: 'Cherry', rose: 'Rose', lavender: 'Lavender', night: 'Midnight', coffee: 'Coffee', stone: 'Stone', own: 'Your own' },
      rules: { hue: 'Colour', much: 'Strength' },
      words: 'themes colours colors look skin',
    },
    homePicture: {
      title: 'Picture on the home page',
      hint: 'The drawing of the theme, or a photograph of your own.',
      options: { theme: 'Of the theme', none: 'None', own: 'Your own' },
      another: 'Another picture',
      failed: 'This picture does not open. Try another one.',
      words: 'background wallpaper photo new tab',
    },
    colours: {
      title: 'Light or dark',
      hint: 'Pages that support it change too.',
      options: { auto: 'Like the computer', light: 'Light', dark: 'Dark' },
      words: 'colours dark light mode theme night black white',
    },
    pagesPlace: {
      title: 'Where your open pages are',
      hint: 'At the side there is room for their whole names.',
      options: { side: 'At the side', top: 'At the top' },
      words: 'tabs menu sidebar vertical',
    },
    textSize: { title: 'Size on pages', hint: 'Text and pictures, on every page.', words: 'zoom font big letters' },
    easy: {
      title: 'Easy mode',
      hint: 'Bigger buttons and letters, with words everywhere.',
      words: 'elderly simple big buttons',
    },
    names: {
      title: 'Words on the buttons',
      hint: 'Every button also shows its name.',
      words: 'labels text icons back forward',
    },
    favouritesBar: {
      title: 'Favourites bar',
      hint: 'Beside the address, on every page. The home page and each new page show it anyway.',
      words: 'bookmarks bar toolbar favorites links',
    },
    glass: {
      title: 'Transparency',
      hint: 'You can see the page behind the windows. Turn it off if your computer is slow.',
      words: 'glass effect slow',
    },
    motion: { title: 'Motion', hint: 'Windows open and close with a small movement.', words: 'animation effect' },
    narrowList: { title: 'Narrow list of pages', hint: 'Only their pictures show at the side.', words: 'small collapse sidebar tabs' },
    leastLetters: { title: 'The smallest letters', hint: 'No page shows any that are smaller than this.', words: 'minimum font size tiny' },
    letters: {
      title: 'Letters on pages',
      hint: 'Every page in the letters that suit you.',
      none: 'As each page wants them',
      words: 'font typeface',
    },
    onlyLetters: { title: 'Zoom makes only the letters bigger', hint: 'Pictures stay as they are.', words: 'text zoom' },
    underline: { title: 'A line under links', hint: 'You always see what you can press.', words: 'underline' },
    contrast: { title: 'Strong contrast', hint: 'Pages show in a few strong colours only.', words: 'high colours eyesight accessibility' },
    scrollBars: { title: 'Always show the scroll bar', hint: 'At the edge of every page, also while the mouse rests.', words: 'scrollbar' },
  },
}
