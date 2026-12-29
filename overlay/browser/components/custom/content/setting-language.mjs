/* Settings: the languages of the browser, of pages and of what somebody writes, and the voice that reads aloud. */

import { cards, onOff, pref, prefs } from './setting-kinds.mjs'
import { language } from './texts.mjs'
import { chooseFor, nameOf, setSpeed, SPEEDS, speed, voiceOf, voicesFor } from './voices.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { TranslationsParent: 'resource://gre/actors/TranslationsParent.sys.mjs' })

const REQUESTED = 'intl.locale.requested'
const PAGES = 'intl.accept_languages'
const DICTIONARIES = 'spellchecker.dictionary'
const [ALWAYS, NEVER] = ['browser.translations.alwaysTranslateLanguages', 'browser.translations.neverTranslateLanguages']

/** «Αγγλικά (Ηνωμένο Βασίλειο)», with a large letter in front, as it stands in a list. */
const names = new Intl.DisplayNames(language, { type: 'language', languageDisplay: 'standard' })
function nameOfLanguage(tag) {
  try {
    const name = names.of(tag)
    return name[0].toLocaleUpperCase(language) + name.slice(1)
  } catch {
    return tag
  }
}
const named = tags => tags.map(value => ({ value, title: nameOfLanguage(value) })).sort((a, b) => a.title.localeCompare(b.title, language))

const parts = words => words.split(/[\s,]+/).filter(Boolean)

/** Those in which websites are likely to answer. */
const SPOKEN = parts(`af sq ar hy az eu bn bg ca zh-CN zh-TW hr cs da nl en en-GB en-US et fi fr gl ka de el he hi hu is id ga it ja kk ko lv lt lb mk ms mt nb fa pl pt-BR pt-PT pa ro ru sr sk sl es sw sv
  ta th tl tr uk ur vi cy`)

/* ---- Writing. The engine finds what lies among its dictionaries, and those that somebody has added. */

const speller = () => Cc['@mozilla.org/spellchecker/engine;1'].getService(Ci.mozISpellCheckingEngine)
const dictionaries = () => speller().getDictionaryList()
/** Without a word from the person that of the browser is taken. */
function dictionariesNow() {
  const all = dictionaries()
  const chosen = parts(prefs.get(DICTIONARIES) || '').filter(one => all.includes(one))
  const { appLocaleAsBCP47: here } = Services.locale
  return chosen.length ? chosen : all.filter(one => one === here || one.split('-')[0] === here.split('-')[0]).slice(0, 1)
}

async function translatable() {
  const { sourceLanguages } = await lazy.TranslationsParent.getSupportedLanguages()
  return named([...new Set(sourceLanguages.map(({ langTag }) => langTag))])
}

const several = (name, rest) => ({ kind: 'several', nameOf: nameOfLanguage, ...pref(name), read: () => parts(prefs.get(name) || '').join(' '), write: value => prefs.set(name, parts(value).join(',')), ...rest })

export const settings = {
  language: cards(['el', 'en'], {
    icon: 'languages',
    restart: true,
    prefs: [REQUESTED],
    read: () => (Services.locale.requestedLocale.startsWith('el') ? 'el' : 'en'),
    write(value) {
      Services.locale.requestedLocales = value === 'el' ? ['el', 'en-US'] : ['en-US']
    },
    // Whoever installed it has chosen one. Neither of the two is more usual than the other.
    changed: () => false,
  }),
  offerTranslation: { icon: 'globe', of: 'translation', ...onOff('browser.translations.automaticallyPopup') },
  spelling: { icon: 'spell-check', ...onOff('layout.spellcheckDefault', 1, 0) },
  spellIn: {
    icon: 'pencil',
    kind: 'checks',
    prefs: [DICTIONARIES],
    options: () => named(dictionaries()),
    read: () => dictionariesNow().join(' '),
    // Without any there would be nothing to check with. For that there is the switch above.
    write: value => value && prefs.set(DICTIONARIES, parts(value).join(',')),
  },

  pageLanguages: several(PAGES, {
    icon: 'list',
    isRare: true,
    isOrdered: true,
    options: () => named(SPOKEN),
    read: () => parts(Services.locale.acceptLanguages).join(' '),
    write: value => (value ? prefs.set(PAGES, parts(value).join(',')) : prefs.reset(PAGES)),
  }),
  alwaysTranslate: several(ALWAYS, { icon: 'languages', of: 'translation', isRare: true, options: translatable }),
  neverTranslate: several(NEVER, { icon: 'ban', of: 'translation', isRare: true, options: translatable }),
  voice: {
    icon: 'volume-2',
    isRare: true,
    kind: 'list',
    prefs: ['narrate.voice'],
    options: async () => (await voicesFor(language)).map(voice => ({ value: voice.voiceURI, title: nameOf(voice) })),
    read: async () => voiceOf(language, await voicesFor(language))?.voiceURI ?? '',
    write: value => chooseFor(language, value),
  },
  voiceSpeed: {
    icon: 'gauge',
    isRare: true,
    kind: 'steps',
    steps: SPEEDS,
    show: value => `×${value.toLocaleString(language)}`,
    prefs: ['narrate.rate'],
    read: speed,
    write: setSpeed,
  },
}

export const words = {
  el: {
    language: {
      title: 'Γλώσσα του browser',
      options: { el: 'Ελληνικά', en: 'English' },
      words: 'ελληνικά αγγλικά greek english',
    },
    offerTranslation: {
      title: 'Πρόταση μετάφρασης',
      hint: 'Όταν μια σελίδα είναι σε άλλη γλώσσα, σας προτείνουμε να τη μεταφράσετε.',
      words: 'αγγλικά translate',
    },
    spelling: {
      title: 'Ορθογραφικός έλεγχος',
      hint: 'Τα λάθη υπογραμμίζονται όσο γράφετε.',
      words: 'ορθογραφία λάθη',
    },
    spellIn: {
      title: 'Σε ποιες γλώσσες γράφετε',
      hint: 'Ελέγχονται όλες μαζί.',
      words: 'ορθογραφία λεξικό λεξικά dictionary ελληνικά αγγλικά',
    },
    pageLanguages: {
      title: 'Γλώσσες των σελίδων',
      hint: 'Όσες σελίδες υπάρχουν σε πολλές γλώσσες ανοίγουν στην πρώτη από αυτές που έχουν.',
      add: 'Άλλη γλώσσα',
      words: 'προτίμηση σειρά accept language',
    },
    alwaysTranslate: {
      title: 'Μεταφράζονται αμέσως',
      hint: 'Οι σελίδες σε αυτές τις γλώσσες, χωρίς ερώτηση.',
      add: 'Γλώσσα',
      words: 'μετάφραση πάντα αυτόματα translate always',
    },
    neverTranslate: {
      title: 'Δεν μεταφράζονται ποτέ',
      hint: 'Γλώσσες που ξέρετε. Για αυτές δεν σας ρωτάμε.',
      add: 'Γλώσσα',
      words: 'μετάφραση ποτέ translate never',
    },
    voice: { title: 'Φωνή ανάγνωσης', hint: 'Διαβάζει δυνατά όποια σελίδα της ζητήσετε.', none: 'Δεν υπάρχει φωνή σε αυτή τη γλώσσα', words: 'ακούω ήχος εκφώνηση narrate' },
    voiceSpeed: { title: 'Ταχύτητα ανάγνωσης', words: 'φωνή γρήγορα αργά narrate rate' },
  },
  en: {
    language: {
      title: 'Language of the browser',
      options: { el: 'Ελληνικά', en: 'English' },
      words: 'greek english',
    },
    offerTranslation: {
      title: 'Offer to translate',
      hint: 'When a page is in another language, we offer to translate it.',
      words: 'foreign',
    },
    spelling: { title: 'Check spelling', hint: 'Mistakes are underlined while you type.', words: 'typos' },
    spellIn: { title: 'The languages you write in', hint: 'All of them are checked together.', words: 'spelling dictionary dictionaries greek english' },
    pageLanguages: {
      title: 'Languages of pages',
      hint: 'Pages that exist in several languages open in the first of these that they have.',
      add: 'Another language',
      words: 'preferred order accept',
    },
    alwaysTranslate: { title: 'Translated at once', hint: 'Pages in these languages, without a question.', add: 'Language', words: 'translate always automatically' },
    neverTranslate: { title: 'Never translated', hint: 'Languages that you know. For these we do not ask.', add: 'Language', words: 'translate never' },
    voice: { title: 'Reading voice', hint: 'It reads any page aloud that you ask it to.', none: 'There is no voice for this language', words: 'listen sound narrate' },
    voiceSpeed: { title: 'Reading speed', words: 'voice fast slow narrate rate' },
  },
}
