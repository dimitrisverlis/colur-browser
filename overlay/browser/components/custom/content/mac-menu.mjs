/* The menu at the top of the screen on a Mac. The system draws it out of the one that Firefox has in every window, and takes from there only names, keys, marks
 * and what is hidden. Firefox's own leads to many things twice and calls them otherwise than we do, so most of its lines go and ours come. The first menu,
 * with the name of the browser, the system has made out of single lines in here (nsMenuBarX.mm), so nothing is deleted. The one for windows belongs to the
 * system too: whoever touches it loses the list of windows in it. */

import { has } from './features.mjs'
import { chromeKeys } from './keys.mjs'
import { canReport } from './report.mjs'
import { language } from './texts.mjs'

const WORDS = {
  el: {
    file: 'Αρχείο',
    page: 'Νέα σελίδα',
    window: 'Νέο παράθυρο',
    private: 'Νέο ιδιωτικό παράθυρο',
    address: 'Διεύθυνση ή αναζήτηση',
    open: 'Άνοιγμα αρχείου…',
    closePage: 'Κλείσιμο σελίδας',
    closeWindow: 'Κλείσιμο παραθύρου',
    save: 'Αποθήκευση σελίδας…',
    print: 'Εκτύπωση…',
    view: 'Προβολή',
    larger: 'Μεγαλύτερα',
    smaller: 'Μικρότερα',
    usual: 'Κανονικό μέγεθος',
    text: 'Μόνο το κείμενο',
    bar: 'Γραμμή αγαπημένων',
    arrange: 'Στήσιμο του browser…',
    only: 'Μόνο η σελίδα',
    history: 'Ιστορικό',
    back: 'Πίσω',
    forward: 'Εμπρός',
    home: 'Αρχική',
    allHistory: 'Όλο το ιστορικό',
    clear: 'Καθαρισμός ιστορικού…',
    before: 'Όσα ήταν ανοιχτά την προηγούμενη φορά',
    closedPages: 'Σελίδες που έκλεισαν',
    closedWindows: 'Παράθυρα που έκλεισαν',
    favourites: 'Αγαπημένα',
    keep: 'Αυτή η σελίδα στα αγαπημένα…',
    keepAll: 'Όλες οι ανοιχτές σελίδες στα αγαπημένα…',
    allFavourites: 'Όλα τα αγαπημένα',
    others: 'Άλλα αγαπημένα',
    phone: 'Από το κινητό',
    tools: 'Εργαλεία',
    downloads: 'Λήψεις',
    passwords: 'Κωδικοί',
    addons: 'Επεκτάσεις',
    people: 'Άτομα',
    tasks: 'Τι κουράζει τον υπολογιστή',
    help: 'Βοήθεια',
    helpHere: 'Έκδοση και βοήθεια',
    keys: 'Πλήκτρα',
    report: 'Αναφορά προβλήματος…',
  },
  en: {
    file: 'File',
    page: 'New page',
    window: 'New window',
    private: 'New private window',
    address: 'Address or search',
    open: 'Open file…',
    closePage: 'Close page',
    closeWindow: 'Close window',
    save: 'Save page…',
    print: 'Print…',
    view: 'View',
    larger: 'Larger',
    smaller: 'Smaller',
    usual: 'Usual size',
    text: 'Only the text',
    bar: 'Favourites bar',
    arrange: 'Arrange the browser…',
    only: 'Only the page',
    history: 'History',
    back: 'Back',
    forward: 'Forward',
    home: 'Home',
    allHistory: 'All of the history',
    clear: 'Clear the history…',
    before: 'What was open the last time',
    closedPages: 'Pages that were closed',
    closedWindows: 'Windows that were closed',
    favourites: 'Favourites',
    keep: 'Keep this page…',
    keepAll: 'Keep all open pages…',
    allFavourites: 'All favourites',
    others: 'Other favourites',
    phone: 'From the phone',
    tools: 'Tools',
    downloads: 'Downloads',
    passwords: 'Passwords',
    addons: 'Extensions',
    people: 'People',
    tasks: 'What keeps the computer busy',
    help: 'Help',
    helpHere: 'Version and help',
    keys: 'Keys',
    report: 'Report a problem…',
  },
}
const words = WORDS[language]

const BAR = 'custom.favourites.bar'
const ONLY = 'custom.layout.only'
/** What somebody can do without (features.mjs) is not here then either. */
const OF = { passwords: 'passwords', people: 'people', text: 'reading' }
/** Most of what they lead to is only needed once somebody wants it. */
const settings = section => async () => (await import('./settings.mjs')).openSettings(section)

/** Each menu of Firefox: how it is called with us, which of its lines stay and under which name, and what of ours comes before them. A line of ours is
 * [name, command of the window or what it does, key], and null is the thin line between two groups. */
const MENUS = {
  'file-menu': {
    name: 'file',
    ours: [
      ['page', 'cmd_newNavigatorTab', 'key_newNavigatorTab'],
      ['window', 'cmd_newNavigator', 'key_newNavigator'],
      ['private', 'Tools:PrivateBrowsing', 'key_privatebrowsing'],
      null,
      ['address', 'Browser:OpenLocation', 'focusURLBar'],
      ['open', 'Browser:OpenFile', 'openFileKb'],
      null,
      ['closePage', 'cmd_close', 'key_close'],
      ['closeWindow', 'cmd_closeWindow', 'key_closeWindow'],
      null,
      ['save', 'Browser:SavePage', 'key_savePage'],
      ['print', 'cmd_print', 'printKb'],
    ],
  },
  'view-menu': {
    name: 'view',
    // The system knows these two, and shows the one that fits.
    stays: { enterFullScreenItem: null, exitFullScreenItem: null },
    ours: [
      ['larger', 'cmd_fullZoomEnlarge', 'key_fullZoomEnlarge'],
      ['smaller', 'cmd_fullZoomReduce', 'key_fullZoomReduce'],
      ['usual', 'cmd_fullZoomReset', 'key_fullZoomReset'],
      null,
      ['text', 'View:ReaderView', 'key_toggleReaderMode'],
      ['bar', () => Services.prefs.setBoolPref(BAR, !Services.prefs.getBoolPref(BAR, false)), 'viewBookmarksToolbarKb', () => Services.prefs.getBoolPref(BAR, false)],
      null,
      // To arranging leads lead.mjs.
      ['arrange', 'cmd_CustomizeToolbars'],
      ['only', () => chromeKeys.key_only(), 'key_only', () => Services.prefs.getBoolPref(ONLY, false)],
      null,
    ],
  },
  'history-menu': {
    name: 'history',
    // The pages themselves come behind them each time somebody opens it.
    stays: { sanitizeItem: 'clear', historyRestoreLastSession: 'before', historyUndoMenu: 'closedPages', historyUndoWindowMenu: 'closedWindows', hiddenUndoCloseWindow: null, startHistorySeparator: null },
    ours: [
      ['back', 'Browser:Back', 'goBackKb'],
      ['forward', 'Browser:Forward', 'goForwardKb'],
      ['home', () => window.BrowserCommands.home(), 'goHome'],
      null,
      ['allHistory', 'Browser:ShowAllHistory', 'key_gotoHistory'],
    ],
  },
  bookmarksMenu: {
    name: 'favourites',
    stays: { bookmarksToolbarSeparator: null, bookmarksToolbarFolderMenu: 'bar', menu_unsortedBookmarks: 'others', menu_mobileBookmarks: 'phone', bookmarksMenuItemsSeparator: null },
    ours: [
      ['keep', 'Browser:AddBookmarkAs', 'addBookmarkAsKb'],
      ['keepAll', 'Browser:BookmarkAllTabs', 'bookmarkAllTabsKb'],
      ['allFavourites', 'Browser:ShowAllBookmarks', 'manBookmarkKb'],
    ],
  },
  'tools-menu': {
    name: 'tools',
    ours: [
      ['downloads', 'Tools:Downloads', 'key_openDownloads'],
      ['passwords', settings('passwords')],
      ['addons', settings('addons')],
      ['people', async () => (await import('./people.mjs')).openPeople(), 'key_people'],
      null,
      ['tasks', 'View:AboutProcesses'],
    ],
  },
  helpMenu: {
    name: 'help',
    ours: [
      ['helpHere', settings('help'), 'key_help'],
      ['keys', settings('keys')],
      ...(canReport() ? [['report', async () => (await import('./report.mjs')).openReport(), 'key_report']] : []),
    ],
  },
}
/** While no window is open only a few things can be done, and only these are there. */
const ALONE = { 'file-menu': ['page', 'window', 'private', 'open'], 'history-menu': [], bookmarksMenu: [] }

/** From now on this has a name of ours, also when the engine learns the words of another language. */
function call(element, name) {
  element.removeAttribute('data-l10n-id')
  element.setAttribute('label', words[name])
}

function line(document, entry) {
  if (!entry) return document.createXULElement('menuseparator')
  const [name, what, key, isOn] = entry
  const item = document.createXULElement('menuitem')
  item.setAttribute('label', words[name])
  if (key && document.getElementById(key)) item.setAttribute('key', key)
  if (typeof what === 'string') item.setAttribute('command', what)
  else item.addEventListener('command', () => Promise.resolve(what()).catch(console.error))
  if (isOn) {
    item.setAttribute('type', 'checkbox')
    item.setAttribute('autocheck', 'false')
  }
  item.look = () => {
    if (isOn) item.toggleAttribute('checked', isOn())
    item.toggleAttribute('hidden', !has(OF[name]))
  }
  item.look()
  return item
}

/** Puts it in the place of Firefox's. `isAlone` is the one that the system shows while no window of ours is open. */
export function ownMenuBar(document, isAlone = false) {
  for (const [id, { name, stays = {}, ours }] of Object.entries(MENUS)) {
    const menu = document.getElementById(id)
    const popup = menu?.querySelector(':scope > menupopup')
    if (!popup) continue
    call(menu, name)
    const wanted = isAlone ? ALONE[id] : null
    if (isAlone && !wanted) {
      menu.setAttribute('hidden', 'true')
      continue
    }
    for (const old of popup.children) {
      if (!(old.id in stays)) old.setAttribute('hidden', 'true')
      else if (stays[old.id]) call(old, stays[old.id])
    }
    const lines = ours.filter(entry => !wanted || wanted.includes(entry?.[0])).map(entry => line(document, entry))
    popup.prepend(...lines)
    popup.addEventListener('popupshowing', ({ target }) => target === popup && lines.forEach(one => one.look?.()))
  }
  // It only shows itself to people who have several of Mozilla's own people here. Ours stand among the tools.
  document.getElementById('profiles-menu')?.setAttribute('hidden', 'true')
}

export function buildMenuBar() {
  ownMenuBar(document)
  const { appShell } = Services
  const { document: alone } = appShell.hasHiddenWindow ? appShell.hiddenDOMWindow : {}
  if (!alone || alone.documentElement.hasAttribute('ours')) return
  alone.documentElement.setAttribute('ours', 'true')
  if (alone.readyState === 'complete') ownMenuBar(alone, true)
  else alone.defaultView.addEventListener('load', () => ownMenuBar(alone, true), { once: true })
}
