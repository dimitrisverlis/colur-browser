/* Settings: every key of the browser, with a way to choose others, and those of the extensions. The engine keeps what was chosen and puts it in
 * place in every window (CustomKeys.sys.mjs). */

import { allAddons } from './addons.mjs'
import { icon, make, pictureButton, wordButton } from './make.mjs'
import { addonWith, keyRows, written } from './setting-keys.mjs'
import { isMac, KEYS_CHANGED, keysOf } from './shown-keys.mjs'
import { language, text } from './texts.mjs'
import { matches } from './words.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  CustomKeys: 'moz-src:///browser/components/customkeys/CustomKeys.sys.mjs',
  ShortcutUtils: 'resource://gre/modules/ShortcutUtils.sys.mjs',
})

/** By the engine's name for the key. Those that Firefox has twice, such as F3 beside Ctrl G, stand here once. */
const WORDS = {
  el: {
    title: 'Πλήκτρα',
    hint: 'Πατήστε πάνω στα πλήκτρα που θέλετε να αλλάξετε, και μετά τα καινούρια.',
    search: 'Τι θέλετε να κάνετε;',
    taken: name => `Αυτά τα πλήκτρα κάνουν ήδη: ${name}. Αφαιρέστε τα πρώτα από εκεί.`,
    back: 'Όπως ήταν στην αρχή',
    allBack: 'Όλα τα πλήκτρα όπως στην αρχή',
    groups: {
      pages: [
        'Σελίδες',
        {
          key_newNavigatorTab: 'Νέα σελίδα',
          key_close: 'Κλείσιμο της σελίδας',
          key_restoreLastClosedTabOrWindowOrSession: 'Άνοιγμα ξανά όσης κλείσατε τελευταία',
          key_openPages: 'Εύρεση μιας ανοιχτής σελίδας',
          key_beside: 'Η σελίδα στο μισό παράθυρο, δίπλα σε άλλη',
          key_toggleMute: 'Ήχος της σελίδας',
        },
      ],
      windows: [
        'Παράθυρα',
        {
          key_newNavigator: 'Νέο παράθυρο',
          key_privatebrowsing: 'Ιδιωτικό παράθυρο',
          key_closeWindow: 'Κλείσιμο του παραθύρου',
          key_enterFullScreen: 'Ολόκληρη η οθόνη',
          key_only: 'Κρύψιμο όσων είναι γύρω από τη σελίδα',
          key_people: 'Άτομα',
          key_quitApplication: 'Έξοδος',
        },
      ],
      ways: ['Μετακίνηση', { goBackKb: 'Πίσω', goForwardKb: 'Εμπρός', goHome: 'Αρχική', key_reload: 'Ανανέωση', key_reload_skip_cache: 'Ανανέωση με όλα από την αρχή' }],
      find: ['Αναζήτηση', { key_search: 'Το κουτί', focusURLBar: 'Διεύθυνση της σελίδας', key_find: 'Εύρεση μέσα στη σελίδα', key_findAgain: 'Το επόμενο', key_findPrevious: 'Το προηγούμενο' }],
      things: [
        'Τα πράγματά σας',
        {
          key_openDownloads: 'Λήψεις',
          key_gotoHistory: 'Ιστορικό',
          key_sanitize: 'Διαγραφή ιστορικού',
          manBookmarkKb: 'Αγαπημένα',
          addBookmarkAsKb: 'Η σελίδα στα αγαπημένα',
          bookmarkAllTabsKb: 'Όλες οι ανοιχτές σελίδες στα αγαπημένα',
          viewBookmarksToolbarKb: 'Γραμμή αγαπημένων',
        },
      ],
      page: [
        'Με αυτή τη σελίδα',
        {
          key_fullZoomEnlarge: 'Μεγαλύτερα',
          key_fullZoomReduce: 'Μικρότερα',
          key_fullZoomReset: 'Κανονικό μέγεθος',
          printKb: 'Εκτύπωση',
          key_printBySystem: 'Εκτύπωση με το παράθυρο του υπολογιστή',
          key_savePage: 'Αποθήκευση',
          key_screenshot: 'Εικόνα της σελίδας',
          key_toggleReaderMode: 'Μόνο το κείμενο',
          key_togglePictureInPicture: 'Το βίντεο σε μικρό παράθυρο',
          key_viewInfo: 'Σύνδεση και άδειες της σελίδας',
          openFileKb: 'Άνοιγμα αρχείου',
        },
      ],
      rest: [
        'Άλλα',
        {
          key_menu: 'Μενού',
          key_help: 'Έκδοση και βοήθεια',
          key_report: 'Κάτι δεν δουλεύει',
          key_viewSource: 'Ο κώδικας της σελίδας',
          key_toggleToolbox: 'Εργαλεία για προγραμματιστές',
          key_inspector: 'Επιλογή ενός μέρους της σελίδας, για προγραμματιστές',
          key_consoleAsInChrome: 'Κονσόλα, για προγραμματιστές',
        },
      ],
    },
  },
  en: {
    title: 'Keys',
    hint: 'Press on the keys that you want to change, and then the new ones.',
    search: 'What do you want to do?',
    taken: name => `These keys already do this: ${name}. Take them away from there first.`,
    back: 'As at first',
    allBack: 'All keys as at first',
    groups: {
      pages: [
        'Pages',
        {
          key_newNavigatorTab: 'New page',
          key_close: 'Close the page',
          key_restoreLastClosedTabOrWindowOrSession: 'Open again what you closed last',
          key_openPages: 'Find an open page',
          key_beside: 'The page in half of the window, beside another',
          key_toggleMute: 'Sound of the page',
        },
      ],
      windows: [
        'Windows',
        {
          key_newNavigator: 'New window',
          key_privatebrowsing: 'Private window',
          key_closeWindow: 'Close the window',
          key_enterFullScreen: 'The whole screen',
          key_only: 'Hide what stands around the page',
          key_people: 'People',
          key_quitApplication: 'Exit',
        },
      ],
      ways: ['Getting around', { goBackKb: 'Back', goForwardKb: 'Forward', goHome: 'Home', key_reload: 'Load again', key_reload_skip_cache: 'Load everything anew' }],
      find: ['Search', { key_search: 'The box', focusURLBar: 'Address of the page', key_find: 'Find in the page', key_findAgain: 'The next one', key_findPrevious: 'The one before' }],
      things: [
        'Your things',
        {
          key_openDownloads: 'Downloads',
          key_gotoHistory: 'History',
          key_sanitize: 'Clear history',
          manBookmarkKb: 'Favourites',
          addBookmarkAsKb: 'The page as a favourite',
          bookmarkAllTabsKb: 'All open pages as favourites',
          viewBookmarksToolbarKb: 'Favourites bar',
        },
      ],
      page: [
        'With this page',
        {
          key_fullZoomEnlarge: 'Bigger',
          key_fullZoomReduce: 'Smaller',
          key_fullZoomReset: 'Usual size',
          printKb: 'Print',
          key_printBySystem: 'Print with the window of the computer',
          key_savePage: 'Save',
          key_screenshot: 'Picture of the page',
          key_toggleReaderMode: 'Only the text',
          key_togglePictureInPicture: 'The video in a small window',
          key_viewInfo: 'Connection of the page, and what it may do',
          openFileKb: 'Open a file',
        },
      ],
      rest: [
        'Other things',
        {
          key_menu: 'Menu',
          key_help: 'Version and help',
          key_report: 'Something does not work',
          key_viewSource: 'The code of the page',
          key_toggleToolbox: 'Tools for developers',
          key_inspector: 'Choose a part of the page, for developers',
          key_consoleAsInChrome: 'Console, for developers',
        },
      ],
    },
  },
}
const words = WORDS[language]
const { keys: said } = text.addon

export const shortcutWords = words
const NAMES = Object.assign({}, ...Object.values(words.groups).map(([, names]) => names))

/* ---- One press as the engine writes it down, and whether it can be had */

const ARROWS = { ArrowLeft: 'VK_LEFT', ArrowRight: 'VK_RIGHT', ArrowUp: 'VK_UP', ArrowDown: 'VK_DOWN' }
const NAMED = /^(F\d{1,2}|Home|End|PageUp|PageDown|Insert|Delete)$/

/** The same with Greek letters on the keyboard. Nothing for what is no key of its own, such as a letter alone. */
function pressed({ key, keyCode, altKey, ctrlKey, metaKey, shiftKey }) {
  const isMain = isMac ? metaKey : ctrlKey
  const modifiers = [isMain && 'accel', isMac && ctrlKey && 'control', altKey && 'alt', shiftKey && 'shift'].filter(Boolean).join(',')
  const isHeld = isMain || ctrlKey || altKey
  const letter = String.fromCharCode(keyCode)
  if (/^[A-Z\d]$/.test(letter)) return isHeld ? { modifiers, key: letter } : null
  const keycode = ARROWS[key] ?? (NAMED.test(key) ? lazy.ShortcutUtils.getKeycodeAttribute(key) : null)
  return keycode && (/^F\d/.test(key) || isHeld) ? { modifiers, keycode } : null
}

/** One and the same word for the same keys, however they are written. Only a Mac has a main key beside Ctrl. */
const wordFor = ({ modifiers = '', key, keycode }) => [...(modifiers ?? '').toLowerCase().replace(isMac ? 'meta' : 'control', 'accel').split(/[\s,]+/).filter(Boolean).sort(), (key || keycode || '').toUpperCase()].join(' ')
const wordOf = element => wordFor(Object.fromEntries(['modifiers', 'key', 'keycode'].map(name => [name, element.getAttribute(name)])))

/** Why these keys cannot be had for this, or nothing. */
async function problemWith(id, keys, event) {
  if (!keys) return said.unfit
  if (lazy.ShortcutUtils.getSystemActionForEvent(event)) return said.browser
  const wanted = wordFor(keys)
  const other = [...document.querySelectorAll('key')].find(one => one.id !== id && wordOf(one) === wanted)
  if (other) return NAMES[other.id] ? words.taken(NAMES[other.id]) : said.browser
  const addon = await addonWith(written(event))
  return addon ? said.taken(addon) : null
}

const tell = () => Services.obs.notifyObservers(null, KEYS_CHANGED)

function keyRow(id, name) {
  const note = make('span', { className: 'set-hint', role: 'status' })
  const parts = make('span', { className: 'set-about' }, make('span', { className: 'set-words' }, make('strong', {}, name), note))
  const isChanged = () => Boolean(lazy.CustomKeys.getDefaultKey(id))
  const show = () => {
    field.textContent = keysOf(id) || said.none
    field.removeAttribute('listening')
    field.ariaLabel = `${name}: ${field.textContent}`
    remove.disabled = !keysOf(id)
    back.hidden = !isChanged()
  }
  const done = change => {
    change()
    note.textContent = ''
    show()
    tell()
  }
  const field = make('button', {
    type: 'button',
    className: 'glass-button set-keys',
    on: {
      click() {
        field.toggleAttribute('listening', true)
        field.textContent = said.press
      },
      blur: show,
      async keydown(event) {
        if (!field.hasAttribute('listening') || event.key === 'Tab') return
        event.preventDefault()
        event.stopPropagation()
        if (event.key === 'Escape') return show()
        // Only the first half has been pressed so far.
        if (['Control', 'Alt', 'Shift', 'AltGraph', 'Meta'].includes(event.key)) return undefined
        const keys = pressed(event)
        const problem = await problemWith(id, keys, event)
        if (!problem) return done(() => lazy.CustomKeys.changeKey(id, keys))
        note.textContent = problem
        return undefined
      },
    },
  })
  const remove = pictureButton('x', `${said.remove}: ${name}`, () => done(() => lazy.CustomKeys.clearKey(id)))
  const back = pictureButton('undo-2', `${words.back}: ${name}`, () => done(() => lazy.CustomKeys.resetKey(id)))
  show()
  return { element: make('div', { className: 'set-row set-plain', dataset: { key: id } }, parts, make('span', { className: 'set-actions' }, back, field, remove)), name, show }
}

const group = (title, rows) => make('section', { className: 'set-group' }, make('h4', {}, title), make('div', { className: 'set-panel' }, ...rows))

export function fillShortcuts(signal) {
  const search = make('input', { type: 'text', placeholder: words.search, 'aria-label': words.search })
  const all = Object.values(words.groups).map(([title, names]) => {
    const rows = Object.entries(names).filter(([id]) => document.getElementById(id)).map(([id, name]) => keyRow(id, name))
    return { element: group(title, rows.map(({ element }) => element)), title, rows }
  })
  const find = () => {
    for (const { element, title, rows } of all) {
      for (const row of rows) row.element.hidden = !matches(search.value, `${row.name} ${title} ${keysOf(row.element.dataset.key)}`)
      element.hidden = rows.every(row => row.element.hidden)
    }
  }
  search.addEventListener('input', find)
  const others = make('div')
  const showAll = () => all.forEach(({ rows }) => rows.forEach(row => row.show()))
  const back = wordButton(words.allBack, () => {
    lazy.CustomKeys.resetAll()
    showAll()
    tell()
  })
  allAddons().then(async addons => {
    const groups = await Promise.all(addons.map(async addon => [addon.name, await keyRows(addon)]))
    if (!signal.aborted) others.append(...groups.filter(([, rows]) => rows.length).map(([name, rows]) => group(name, rows)))
  }, console.error)
  return make('div', {}, make('p', { className: 'set-hint set-first' }, words.hint), make('div', { className: 'set-group' }, make('label', { className: 'glass-search' }, icon('search'), search)), ...all.map(({ element }) => element), others, back)
}
