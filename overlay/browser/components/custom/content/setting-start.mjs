/* Settings: how the browser begins, and what happens when somebody types into the box. */

import { has } from './features.mjs'
import { HOME_LAYOUT, showOnHome, shownOnHome } from './home-parts.mjs'
import { arrangeByHand, canArrangeHome } from './setting-arrange.mjs'
import { cards, checks, list, onOff, prefs } from './setting-kinds.mjs'
import { canOpenWithWindows, chooseBrowser, opensLinks, opensWithWindows, openWithWindows } from './system.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { SearchService: 'moz-src:///toolkit/components/search/SearchService.sys.mjs' })

const PAGE = 'browser.startup.homepage'
const FIRST = 'browser.startup.page'
const [HOME, LAST] = [1, 3]

const engineNamed = async name => (await lazy.SearchService.getVisibleEngines()).find(one => one.name === name)
const byPerson = () => lazy.SearchService.CHANGE_REASON.USER
const enginesHere = async () => Promise.all((await lazy.SearchService.getVisibleEngines()).map(async engine => ({ value: engine.name, title: engine.name, image: await engine.getIconURL(32) })))

const FAVOURITES = 'custom.home.favourites'

/** Both have to be there, or the engine takes the usual one in private windows too. */
const APART = ['browser.search.separatePrivateDefault', 'browser.search.separatePrivateDefault.ui.enabled']

/** An address as somebody writes it, or null when it is none. Search words are none either. */
export function addressFrom(words) {
  const { FLAG_NONE, FLAG_FIX_SCHEME_TYPOS } = Services.uriFixup
  if (/\s/.test(words)) return null
  try {
    const { fixedURI } = Services.uriFixup.getFixupURIInfo(words, FLAG_NONE | FLAG_FIX_SCHEME_TYPOS)
    return ['http', 'https', 'file'].some(one => fixedURI.schemeIs(one)) && /[.:]/.test(fixedURI.host || 'file.') ? fixedURI.spec : null
  } catch {
    return null
  }
}

export const settings = {
  startWith: cards(['home', 'last'], {
    icon: 'power',
    prefs: [FIRST],
    read: () => (prefs.get(FIRST) === LAST ? 'last' : 'home'),
    write: value => prefs.set(FIRST, value === 'last' ? LAST : HOME),
  }),
  usualBrowser: { icon: 'external-link', kind: 'state', read: opensLinks, press: chooseBrowser },
  searchEngine: {
    icon: 'search',
    kind: 'cards',
    options: enginesHere,
    async read() {
      return (await lazy.SearchService.getDefault()).name
    },
    write: async name => lazy.SearchService.setDefault(await engineNamed(name), byPerson()),
    changed: async () => (await lazy.SearchService.getDefault()) !== lazy.SearchService.appDefaultEngine,
    reset: () => lazy.SearchService.setDefault(lazy.SearchService.appDefaultEngine, byPerson()),
  },
  suggestions: { icon: 'list-filter', ...onOff('browser.search.suggest.enabled') },

  withWindows: {
    icon: 'monitor',
    isRare: true,
    isHere: canOpenWithWindows,
    kind: 'switch',
    read: opensWithWindows,
    write: openWithWindows,
    changed: opensWithWindows,
    reset: () => openWithWindows(false),
  },
  startPage: {
    icon: 'house',
    isRare: true,
    kind: 'field',
    prefs: [PAGE],
    read: () => (prefs.isSet(PAGE) ? prefs.get(PAGE) : ''),
    write: value => (value ? prefs.set(PAGE, value) : prefs.reset(PAGE)),
    understand: addressFrom,
    /** The page in front, if it is one that can be opened again. */
    ready: () => (/^(https?|file):/.test(gBrowser.currentURI.spec) ? gBrowser.currentURI.spec : null),
  },
  homeShows: {
    icon: 'layout-grid',
    isRare: true,
    kind: 'checks',
    prefs: [HOME_LAYOUT, FAVOURITES, 'custom.home.clock', 'custom.home.places', 'custom.home.last', 'custom.home.phone'],
    // Without the phone (features.mjs) there is nothing to say about it.
    options: () => ['favourites', 'clock', 'places', 'last', ...(has('phone') ? ['phone'] : [])].map(value => ({ value })),
    read: () => [...(prefs.get(FAVOURITES) ? ['favourites'] : []), ...shownOnHome()].join(' '),
    write(value) {
      const wanted = value.split(' ')
      prefs.set(FAVOURITES, wanted.includes('favourites'))
      showOnHome(wanted)
    },
  },
  homeArrange: { icon: 'move', isRare: true, isHere: canArrangeHome, kind: 'actions', actions: { open: () => arrangeByHand('home') } },
  boxShows: checks(
    { history: 'browser.urlbar.suggest.history', favourites: 'browser.urlbar.suggest.bookmark', open: 'browser.urlbar.suggest.openpage', sums: 'browser.urlbar.suggest.calculator' },
    { icon: 'list', isRare: true },
  ),
  privateEngine: list(async () => [{ value: '' }, ...(await enginesHere())], {
    icon: 'hat-glasses',
    isRare: true,
    prefs: APART,
    read: async () => (APART.every(name => prefs.get(name)) ? (await lazy.SearchService.getDefaultPrivate()).name : ''),
    async write(name) {
      if (!name) return prefs.reset(APART[1])
      for (const one of APART) prefs.set(one, true)
      return lazy.SearchService.setDefaultPrivate(await engineNamed(name), byPerson())
    },
  }),
  privateSuggestions: { icon: 'list-filter', isRare: true, ...onOff('browser.search.suggest.enabled.private') },
}

export const words = {
  el: {
    startWith: {
      title: 'Όταν ανοίγετε τον browser',
      options: { home: 'Η αρχική σελίδα', last: 'Οι σελίδες που είχατε ανοιχτές' },
      words: 'εκκίνηση αρχική startup επαναφορά',
    },
    usualBrowser: {
      title: 'Σύνδεσμοι από άλλα προγράμματα',
      hint: 'Για παράδειγμα από ένα email.',
      states: { yes: 'Ανοίγουν εδώ', no: 'Ανοίγουν σε άλλον browser' },
      press: 'Να ανοίγουν εδώ',
      words: 'προεπιλεγμένος default browser',
    },
    searchEngine: {
      title: 'Μηχανή αναζήτησης',
      hint: 'Με αυτήν ψάχνετε όταν γράφετε λέξεις στο κουτί.',
      words: 'google bing duckduckgo ψάχνω',
    },
    suggestions: {
      title: 'Προτάσεις ενώ γράφετε',
      hint: 'Ό,τι γράφετε στέλνεται στη μηχανή αναζήτησης, για να σας προτείνει τη συνέχεια.',
      words: 'αυτόματη συμπλήρωση',
    },
    withWindows: {
      title: 'Άνοιγμα μαζί με τα Windows',
      hint: 'Ο browser είναι έτοιμος μόλις ανοίξει ο υπολογιστής.',
      failed: 'Το έχετε κλείσει στις ρυθμίσεις των Windows, στις «Εφαρμογές εκκίνησης»',
      words: 'εκκίνηση υπολογιστής αυτόματα startup',
    },
    startPage: {
      title: 'Δική σας αρχική σελίδα',
      hint: 'Ανοίγει με το Alt Home, και στην αρχή όταν εκεί έχετε «Η αρχική σελίδα». Άδειο: αυτή του browser.',
      example: 'π.χ. www.ert.gr',
      ready: 'Αυτή που βλέπω',
      wrong: 'Αυτό δεν είναι διεύθυνση σελίδας',
      words: 'homepage εκκίνηση διεύθυνση',
    },
    homeArrange: {
      title: 'Στήσιμο της αρχικής σελίδας',
      hint: 'Σύρετε κάθε κομμάτι της όπου θέλετε. Εκεί μπαίνουν και φάκελοι με αγαπημένα.',
      actions: { open: 'Άνοιγμα' },
      words: 'νέα σελίδα new tab διάταξη θέση ρολόι',
    },
    homeShows: {
      title: 'Τι δείχνει η αρχική',
      options: { favourites: 'Γραμμή αγαπημένων', clock: 'Χαιρετισμός και ώρα', places: 'Τα μέρη σας', last: 'Εκεί που σταματήσατε', phone: 'Από το κινητό σας' },
      words: 'νέα σελίδα καρτέλα new tab ρολόι σελιδοδείκτες bookmarks',
    },
    boxShows: {
      title: 'Τι προτείνει το κουτί',
      hint: 'Όσο γράφετε, από όσα έχετε εδώ.',
      options: { history: 'Σελίδες που είδατε', favourites: 'Αγαπημένα', open: 'Ανοιχτές σελίδες', sums: 'Αποτέλεσμα πράξεων' },
      words: 'αναζήτηση προτάσεις ιστορικό διεύθυνση',
    },
    privateEngine: { title: 'Μηχανή στα ιδιωτικά παράθυρα', none: 'Η ίδια', words: 'αναζήτηση ανώνυμη google duckduckgo incognito' },
    privateSuggestions: {
      title: 'Προτάσεις και στα ιδιωτικά παράθυρα',
      hint: 'Τότε και ό,τι γράφετε εκεί στέλνεται στη μηχανή αναζήτησης.',
      words: 'ανώνυμη incognito',
    },
  },
  en: {
    startWith: {
      title: 'When you open the browser',
      options: { home: 'The home page', last: 'The pages you had open' },
      words: 'startup restore homepage',
    },
    usualBrowser: {
      title: 'Links from other programs',
      hint: 'For example out of an email.',
      states: { yes: 'They open here', no: 'They open in another browser' },
      press: 'Open them here',
      words: 'default browser',
    },
    searchEngine: {
      title: 'Search engine',
      hint: 'Used when you type words into the box.',
      words: 'google bing duckduckgo',
    },
    suggestions: {
      title: 'Suggestions while you type',
      hint: 'What you type is sent to the search engine, so that it can suggest the rest.',
      words: 'autocomplete',
    },
    withWindows: {
      title: 'Open together with Windows',
      hint: 'The browser is ready as soon as the computer is.',
      failed: 'You have turned that off in the settings of Windows, under “Startup apps”',
      words: 'startup login automatically',
    },
    startPage: {
      title: 'A start page of your own',
      hint: 'It opens with Alt Home, and at the beginning when that says “The home page”. Empty: the browser’s own.',
      example: 'e.g. www.bbc.com',
      ready: 'The one I see',
      wrong: 'That is not the address of a page',
      words: 'homepage address',
    },
    homeArrange: {
      title: 'Arrange the home page',
      hint: 'Drag each part of it to where you want it. Folders of favourites can stand there too.',
      actions: { open: 'Open' },
      words: 'new tab layout place clock homepage',
    },
    homeShows: {
      title: 'What the home page shows',
      options: { favourites: 'Favourites bar', clock: 'Greeting and time', places: 'Your places', last: 'Where you stopped', phone: 'From your phone' },
      words: 'new tab clock bookmarks',
    },
    boxShows: {
      title: 'What the box suggests',
      hint: 'While you type, out of what you have here.',
      options: { history: 'Pages that you saw', favourites: 'Favourites', open: 'Open pages', sums: 'Results of sums' },
      words: 'address search history calculator',
    },
    privateEngine: { title: 'Engine in private windows', none: 'The same one', words: 'search google duckduckgo incognito' },
    privateSuggestions: {
      title: 'Suggestions in private windows too',
      hint: 'Then what you type there is sent to the search engine as well.',
      words: 'incognito',
    },
  },
}
