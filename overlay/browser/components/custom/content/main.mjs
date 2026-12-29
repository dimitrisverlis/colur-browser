/* Puts our own window together: the menu at the side, the bar above the page, the box in the middle,
 * and the glass windows that take the place of Firefox's panels and pages. */

import { buildAccount } from './account.mjs'
import { buildBridge } from './bridge.mjs'
import { buildAddonsButton } from './addons-button.mjs'
import { buildDriven } from './driven.mjs'
import { buildFit } from './edge-fit.mjs'
import { buildFloat } from './edge-float.mjs'
import { buildHiding } from './edge-hide.mjs'
import { buildEdges } from './edges.mjs'
import { buildBackList } from './back-list.mjs'
import { buildBox, openBox, restBox } from './box.mjs'
import { commandsFor, everyCommand, reopenFrom } from './commands.mjs'
import { buildCopies } from './copies.mjs'
import { buildFavouritesBar } from './favourites-bar.mjs'
import { fillFavourites } from './favourites.mjs'
import { buildFields } from './fields.mjs'
import { buildFilmButton } from './film-button.mjs'
import { buildFilms } from './films.mjs'
import { buildFind } from './find.mjs'
import { drawOwnBar, followFrame } from './frame.mjs'
import { welcome } from './guide.mjs'
import { here } from './here.mjs'
import { buildForgetPrivate } from './forget-private.mjs'
import { buildLink } from './google-connect.mjs'
import { buildGoogleFile } from './google-file.mjs'
import { buildGroups } from './groups.mjs'
import { buildHints } from './hints.mjs'
import { openBackdrop } from './backdrop.mjs'
import { buildHome } from './home.mjs'
import { buildKeptPages } from './kept-pages.mjs'
import { buildKeptParts, folders } from './kept-part.mjs'
import { buildKnownLines } from './known-lines.mjs'
import { leadToOurs } from './lead.mjs'
import { buildLeftovers } from './leftovers.mjs'
import { buildMenuBar } from './mac-menu.mjs'
import { fillDownloads, fillHistory } from './lists.mjs'
import { toggleMenu } from './menu.mjs'
import { buildMemory } from './memory.mjs'
import { buildMessages } from './messages.mjs'
import { bringWished } from './moving.mjs'
import { buildNotes } from './notes.mjs'
import { layOwnLook } from './own-look-sheet.mjs'
import { buildPageBar } from './page-bar.mjs'
import { buildPages } from './pages.mjs'
import { buildPartList } from './part-list.mjs'
import { buildPeople } from './people.mjs'
import { buildPhone, openPhone } from './phone.mjs'
import { buildPrinted } from './printed.mjs'
import { buildQuestions } from './questions.mjs'
import { buildRail } from './rail.mjs'
import { buildReading } from './reading.mjs'
import { askAfterCrash } from './report.mjs'
import { buildRightClick } from './right-click.mjs'
import { SHAPES } from './setting-shape.mjs'
import { openSettings, settings } from './settings.mjs'
import { buildSidePanel } from './side-panel.mjs'
import { text } from './texts.mjs'
import { say } from './toast.mjs'
import { buildTranslationOffer } from './translate-page.mjs'
import { buildTyping } from './typing.mjs'
import { buildUpdates } from './updates.mjs'
import { buildVault } from './vault.mjs'
import { buildWebstore } from './webstore-page.mjs'
import { buildWholeScreen } from './whole-screen.mjs'
import { buildWhose } from './whose.mjs'
import { openWindow, toggleWindow } from './windows.mjs'

const downloads = { id: 'downloads', title: text.downloads, icon: 'download', fill: fillDownloads }
const history = { id: 'history', title: text.history, icon: 'history', fill: fillHistory }
const bookmarks = { id: 'bookmarks', title: text.bookmarks, icon: 'star', fill: fillFavourites }

/* ---- What the person chose, written on the window itself, where the styles can read it */

const { prefs } = Services
const opaque = matchMedia('(prefers-reduced-transparency), (prefers-contrast)')
const MARKS = {
  easy: () => prefs.getBoolPref('custom.easy', false),
  names: () => prefs.getBoolPref('custom.easy', false) || prefs.getBoolPref('custom.toolbar.names', false),
  favourites: () => prefs.getBoolPref('custom.favourites.bar', false),
  solid: () => opaque.matches || !prefs.getBoolPref('custom.glass', true),
}

const mark = () => {
  for (const [name, isOn] of Object.entries(MARKS)) document.documentElement.toggleAttribute(name, isOn())
  for (const [name, pref] of Object.entries(SHAPES)) document.documentElement.setAttribute(name, prefs.getStringPref(pref, 'usual'))
}
ChromeUtils.importESModule('resource://custom/weak-computer.sys.mjs').spareGlass()
mark()
layOwnLook()
drawOwnBar()
prefs.addObserver('custom.', mark)
opaque.addEventListener('change', mark)
window.addEventListener('unload', () => prefs.removeObserver('custom.', mark))

/* ---- Whoever closes a page by mistake gets it back with one press, and several of them just the same. */

function followClosing() {
  const { tabContainer } = gBrowser
  let closed = []
  let since = 0
  const tell = () => {
    const tabs = closed
    closed = []
    const [{ label, address }] = tabs
    const time = since
    const undo = () => (tabs.length === 1 && address ? openWebLinkIn(address, 'tab') : reopenFrom(time, tabs.length))
    say(`${text.closed}: ${tabs.length > 1 ? `${tabs.length} ${text.click.pages}` : label}`, { undo, picture: 'x' })
  }
  // Before the store hears of it, so that its own time is never the earlier one.
  window.addEventListener('TabClose', () => (since = Date.now()), true)
  tabContainer.addEventListener('TabClose', ({ target: tab, detail }) => {
    if (!detail.isUserTriggered || detail.adoptedBy || detail.skipSessionStore || tab.isEmpty) return
    // Of several pages Firefox closes the one in use last, a moment after the others.
    if (!closed.length) setTimeout(tell, 60)
    // The store keeps nothing of a page that had not arrived yet. Its address is enough to open it again.
    const { currentURI, userTypedValue } = tab.linkedBrowser
    closed.push({ label: tab.label, address: currentURI.spec === 'about:blank' ? userTypedValue : null })
  })

  // Firefox does not count the middle button as a wish of the person.
  tabContainer.addEventListener(
    'click',
    event => {
      const tab = event.button === 1 && event.target.closest('.tabbrowser-tab')
      if (!tab) return
      event.preventDefault()
      event.stopPropagation()
      if (tab.multiselected) gBrowser.removeMultiSelectedTabs({ isUserTriggered: true })
      else gBrowser.removeTab(tab, { animate: true, triggeringEvent: event, isUserTriggered: true })
    },
    true,
  )
}

const TOLD = 'custom.cookies.told'

/* ---- The window itself. Firefox has made its list of pages by then, and nothing is painted yet. */

function build() {
  followFrame()
  // The box follows by itself (box.mjs).
  const newPage = () => BrowserCommands.openTab()
  const tools = [downloads, history, bookmarks, settings]
  const open = { windows: tools, openWindow, openSettings }
  const commands = () => commandsFor(open)

  buildHome({ ask: words => openBox({ words }), moved: restBox, openPhone, openLook: openBackdrop, folders })
  buildPhone()
  buildPeople().catch(console.error)
  buildCopies()
  buildVault()
  bringWished().catch(console.error)
  buildGoogleFile().catch(console.error)
  buildLink()
  buildAccount()
  buildBridge()
  buildBox({ commands })
  buildPages()
  buildPageBar({ openAddress: () => openBox(), openHere: () => toggleWindow(here) })
  buildFavouritesBar({ openAll: () => openWindow(bookmarks) })
  buildReading()
  buildRail({
    openMenu: event => toggleMenu(event.currentTarget, { newPage, settings: openSettings }),
    search: () => openBox(),
    newPage,
    openSettings,
    tools: tools.map(options => ({ ...options, press: () => toggleWindow(options) })),
  })
  buildQuestions()
  buildMessages()
  buildTyping()
  buildPrinted()
  buildNotes()
  buildTranslationOffer()
  buildUpdates()
  buildFields()
  buildFind()
  buildHints()
  buildGroups()
  buildMemory()
  buildWholeScreen()
  buildFilmButton()
  buildFilms()
  buildRightClick({ openHere: () => openWindow(here) })
  buildKnownLines()
  buildBackList()
  buildAddonsButton({ openSettings })
  buildDriven()
  buildWebstore({ openSettings })
  buildForgetPrivate()
  buildSidePanel()
  buildLeftovers()
  // Only a Mac shows it, but its test wants to see it everywhere.
  if (AppConstants.platform === 'macosx' || Services.prefs.getBoolPref('custom.menubar.test', false)) buildMenuBar()
  buildPartList({ all: everyCommand(open), newPage })
  buildKeptParts(buildKeptPages())
  // Every part is made by now, and each goes to its place.
  buildEdges()
  buildFit()
  buildFloat()
  buildHiding()
  buildWhose()
  leadToOurs({ downloads, history, bookmarks, here })

  followClosing()

  // The first time the browser answers a question about cookies, people hear why it went away by itself.
  window.addEventListener('cookiebannerhandled', () => {
    if (prefs.getBoolPref(TOLD, false)) return
    prefs.setBoolPref(TOLD, true)
    say(text.saidNo, { picture: 'cookie', button: [text.settings, () => openSettings('safety')] })
  })

  // Pictures and letters begin to load once somebody asks where things stand. The window appears when all of
  // them are there, so this is asked now and not when it is painted for the first time.
  document.body.getBoundingClientRect()
  welcome()
  askAfterCrash()
}

window.addEventListener('DOMContentLoaded', build, { once: true })
