/* The pages of the last time: when the browser closed suddenly more than once (about:sessionrestore), and after it
 * was reset (about:welcomeback). Everything is chosen. Whatever somebody does not need any more can stay behind. */

import { icon, make } from './make.mjs'
import { badge, button, row, shortName, showPicture, tile, two, words as wordsOf } from './recovery.mjs'
import { matches } from './words.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  _LastSession: 'resource:///modules/sessionstore/SessionStore.sys.mjs',
  keepsHistory: 'resource://custom/crashes.sys.mjs',
  FaviconUtils: 'moz-src:///toolkit/modules/FaviconUtils.sys.mjs',
  PlacesUIUtils: 'moz-src:///browser/components/places/PlacesUIUtils.sys.mjs',
  PlacesUtils: 'resource://gre/modules/PlacesUtils.sys.mjs',
  PrivateBrowsingUtils: 'resource://gre/modules/PrivateBrowsingUtils.sys.mjs',
  SessionStore: 'resource:///modules/sessionstore/SessionStore.sys.mjs',
})

const WORDS = {
  el: {
    closed: {
      name: 'Οι σελίδες σας',
      title: isOne => (isOne ? 'Η σελίδα σας δεν χάθηκε' : 'Οι σελίδες σας δεν χάθηκαν'),
      hint: (isOne, when) => `Ο browser έκλεισε ξαφνικά${when ? ` ${when}` : ''}. ${isOne ? 'Ανοίξτε την ξανά και συνεχίστε από εκεί που είχατε μείνει.' : 'Ανοίξτε τις όλες ξανά, ή αφήστε έξω όσες δεν χρειάζεστε πια.'}`,
    },
    fresh: {
      name: 'Καλώς ήρθατε ξανά',
      title: () => 'Ο browser είναι σαν καινούργιος',
      hint: isOne => `Ανοίξτε και ${isOne ? 'τη σελίδα' : 'τις σελίδες'} που είχατε, και συνεχίστε από εκεί που είχατε μείνει.`,
    },
    kept: { title: 'Έμειναν όπως ήταν', lines: ['Τα αγαπημένα και το ιστορικό σας', 'Οι κωδικοί σας', 'Οι συνδέσεις σας σε σελίδες'] },
    anew: { title: 'Ξεκίνησαν από την αρχή', lines: ['Οι ρυθμίσεις', 'Τα πρόσθετα', 'Όσα είχατε επιτρέψει σε σελίδες'] },
    suspect: {
      title: count => `Έκλεισε ξαφνικά ${count} φορές στη σειρά`,
      hint: name => `Εκείνη τη στιγμή κοιτάζατε τη σελίδα «${name}». Ίσως φταίει αυτή.`,
      out: 'Χωρίς αυτή',
      in: 'Να ανοίξει κι αυτή',
    },
    pages: isOne => (isOne ? 'Η σελίδα που είχατε ανοιχτή' : 'Οι σελίδες που είχατε ανοιχτές'),
    window: number => `Παράθυρο ${number}`,
    count: (chosen, all) => (chosen === all ? (all === 1 ? '1 σελίδα' : `${number(all)} σελίδες`) : `${number(chosen)} από ${number(all)}`),
    found: count => (count === 1 ? 'βρέθηκε 1' : `βρέθηκαν ${number(count)}`),
    all: 'Όλες',
    none: 'Καμία',
    search: 'Βρείτε μια σελίδα',
    nothingFound: 'Δεν βρέθηκε τίποτα. Δοκιμάστε με άλλη λέξη.',
    onlyThis: 'Να ανοίξει τώρα μόνο αυτή',
    opened: 'άνοιξε',
    empty: 'Κενή σελίδα',
    bring: (chosen, all) => (all === 1 ? 'Άνοιγμα ξανά' : chosen === all ? `Άνοιγμα όλων (${number(all)})` : chosen === 1 ? 'Άνοιγμα 1 σελίδας' : `Άνοιγμα ${number(chosen)} σελίδων`),
    without: isOne => `Ξεκίνημα χωρίς ${isOne ? 'αυτή' : 'αυτές'}`,
    later: isOne => (isOne ? 'Αν μείνει έξω, θα τη βρείτε στο ιστορικό σας.' : 'Όσες μείνουν έξω θα τις βρίσκετε στο ιστορικό σας.'),
    slowly: 'Φορτώνουν μία μία, όποτε τις χρειαστείτε.',
    nothing: { title: 'Δεν υπάρχουν σελίδες για άνοιγμα', hint: 'Ό,τι είχατε ανοιχτό την τελευταία φορά έχει ήδη ανοίξει.', home: 'Στην αρχική' },
  },
  en: {
    closed: {
      name: 'Your pages',
      title: isOne => (isOne ? 'Your page is not lost' : 'Your pages are not lost'),
      hint: (isOne, when) => `The browser closed suddenly${when ? ` ${when}` : ''}. ${isOne ? 'Open it again and carry on where you left off.' : 'Open them all again, or leave out the ones you no longer need.'}`,
    },
    fresh: {
      name: 'Welcome back',
      title: () => 'The browser is as good as new',
      hint: isOne => `Open the ${isOne ? 'page' : 'pages'} you had as well, and carry on where you left off.`,
    },
    kept: { title: 'Still as they were', lines: ['Your favourites and your history', 'Your passwords', 'Where you were signed in'] },
    anew: { title: 'Started afresh', lines: ['The settings', 'The extensions', 'What you had allowed pages to do'] },
    suspect: {
      title: count => `It closed suddenly ${count} times in a row`,
      hint: name => `You were looking at “${name}” at that moment. It may be the cause.`,
      out: 'Without it',
      in: 'Open it too',
    },
    pages: isOne => (isOne ? 'The page you had open' : 'The pages you had open'),
    window: number => `Window ${number}`,
    count: (chosen, all) => (chosen === all ? (all === 1 ? '1 page' : `${number(all)} pages`) : `${number(chosen)} of ${number(all)}`),
    found: count => `${number(count)} found`,
    all: 'All',
    none: 'None',
    search: 'Find a page',
    nothingFound: 'Nothing found. Try another word.',
    onlyThis: 'Open only this one now',
    opened: 'opened',
    empty: 'Empty page',
    bring: (chosen, all) => (all === 1 ? 'Open again' : chosen === all ? `Open all (${number(all)})` : chosen === 1 ? 'Open 1 page' : `Open ${number(chosen)} pages`),
    without: isOne => `Start without ${isOne ? 'it' : 'them'}`,
    later: isOne => (isOne ? 'If you leave it out, you will find it in your history.' : 'You will find the ones you leave out in your history.'),
    slowly: 'They load one by one, when you need them.',
    nothing: { title: 'There are no pages to open', hint: 'Whatever you had open last time is open already.', home: 'To the home page' },
  },
}

const language = Services.locale.appLocaleAsBCP47.startsWith('el') ? 'el' : 'en'
const words = WORDS[language]
const { format: number } = new Intl.NumberFormat(language)
const $ = selector => document.querySelector(selector)
const isFresh = document.documentURI.startsWith('about:welcomeback')
const { name, title, hint } = isFresh ? words.fresh : words.closed
const browserWindow = () => window.browsingContext.topChromeWindow
const ownTab = () => browserWindow().gBrowser.getTabForBrowser(window.docShell.chromeEventHandler)

/** From so many pages on, one can also look for them, and from so many on they use all the space there is. */
const MANY = 12
const VERY_MANY = 40
const DAY = 86_400_000
const PICTURE = 48

document.documentElement.lang = language
document.documentElement.toggleAttribute('private', lazy.PrivateBrowsingUtils.isContentWindowPrivate(window))
document.title = name

/* ---- What was open */

const siteOf = address => {
  const uri = URL.parse(address)
  return uri && /^https?:$/.test(uri.protocol) ? Services.io.newURI(address).displayHost.replace(/^www\./, '') : ''
}

function pageOf(tab) {
  const { title: called, url = 'about:blank' } = tab.entries[(tab.index || tab.entries.length) - 1] ?? {}
  const site = siteOf(url)
  // The engine calls a page that has no name by its address.
  const name = (called !== url && called?.trim()) || site || (url === 'about:blank' ? words.empty : url)
  return { tab, address: url, name, site: name === site ? '' : site, isIn: true }
}

/** The picture of a page, from what was kept and never from the internet. A drawing that a site made is opened in a
 * process of its own. */
async function pictureOf({ tab, address }) {
  const { image } = tab
  if (!image) return (await lazy.PlacesUtils.favicons.getFaviconForPage(Services.io.newURI(address), PICTURE).catch(() => null))?.dataURI.spec
  if (!image.startsWith('data:image/svg')) return lazy.PlacesUIUtils.getImageURL(image)
  const colorScheme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  return lazy.FaviconUtils.getMozRemoteImageURL(image, { size: PICTURE, colorScheme })
}

/** «χθες στις 18:40» */
function ago(when) {
  if (!when) return ''
  const time = new Intl.DateTimeFormat(language, { hour: '2-digit', minute: '2-digit', hour12: false }).format(when)
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(when).setHours(0, 0, 0, 0)) / DAY)
  const at = language === 'el' ? `στις ${time}` : `at ${time}`
  if (days < 7) return days ? `${new Intl.RelativeTimeFormat(language, { numeric: 'auto' }).format(-days, 'day')} ${at}` : at
  const date = new Intl.DateTimeFormat(language, { day: 'numeric', month: 'long' }).format(when)
  return language === 'el' ? `στις ${date}` : `on ${date}`
}

/* ---- Bringing them back */

/** Only what was chosen. The page that was in front stays in front, if it comes along. */
function chosenOf(state, windows) {
  const kept = windows.map(({ win, pages }) => {
    const front = win.tabs[(win.selected || 1) - 1]
    const tabs = pages.filter(({ isIn }) => isIn).map(({ tab }) => tab)
    return { ...win, tabs, selected: Math.max(1, tabs.indexOf(front) + 1) }
  })
  const front = kept[(state.selectedWindow || 1) - 1]
  const full = kept.filter(({ tabs }) => tabs.length)
  return { ...state, windows: full, selectedWindow: Math.max(1, full.indexOf(front) + 1) }
}

function bringBack(state) {
  Services.obs.notifyObservers(null, 'sessionstore-initiating-manual-restore')
  const json = JSON.stringify(state)
  const top = browserWindow()
  const { gBrowser } = top
  if (gBrowser.tabs.length === 1) {
    lazy.SessionStore.setWindowState(top, json, true)
    return
  }
  // Something else is open here already, so they get a window of their own, and this page has done its work.
  const next = top.openDialog(top.location, '_blank', 'chrome,dialog=no,all')
  const ready = win => {
    if (win !== next) return
    Services.obs.removeObserver(ready, 'browser-delayed-startup-finished')
    lazy.SessionStore.setWindowState(next, json, true)
    gBrowser.removeTab(ownTab())
  }
  Services.obs.addObserver(ready, 'browser-delayed-startup-finished')
}

/** One page alone, at once, while the others wait. */
function openNow({ tab }, isBehind) {
  const { gBrowser } = browserWindow()
  // Without this the empty page that every new one begins with can arrive later, and take its place.
  const own = gBrowser.addWebTab(null, { skipLoad: true })
  lazy.SessionStore.setTabState(own, JSON.stringify({ ...tab, hidden: false }))
  if (!isBehind) gBrowser.selectedTab = own
}

/** To the home page. It offers what was left behind here as «everything you had open». */
function goHome(state) {
  if (state) lazy._LastSession.setState(state)
  browserWindow().BrowserCommands.home()
}

/* ---- What can be seen */

function pageElement(page, toggle) {
  const picture = badge()
  pictureOf(page).then(source => showPicture(picture, source))
  const note = make('span', { className: 'note' }, page.site)
  const about = wordsOf(page.name)
  about.append(note)
  const box = make(
    'button',
    { type: 'button', role: 'checkbox', className: 'page', title: `${page.name}\n${page.address}` },
    picture,
    make('span', { className: 'mark' }, icon('check')),
    about,
    page.tab.pinned ? icon('pin') : null,
  )
  const alone = make('button', { type: 'button', className: 'alone', title: words.onlyThis, 'aria-label': `${words.onlyThis}: ${page.name}` }, icon('external-link'))
  const open = isBehind => {
    openNow(page, isBehind)
    // It is here already, so it does not come a second time.
    page.isIn = false
    note.textContent = [page.site, words.opened].filter(Boolean).join('  ·  ')
    toggle()
  }
  // With Ctrl or the middle button it opens behind this page, as a link does.
  box.addEventListener('click', event => {
    if (event.ctrlKey || event.metaKey) return open(true)
    page.isIn = !page.isIn
    return toggle()
  })
  box.addEventListener('auxclick', ({ button: which }) => which === 1 && open(true))
  alone.addEventListener('click', ({ ctrlKey, metaKey }) => open(ctrlKey || metaKey))
  Object.assign(page, { box, alone, element: make('li', {}, box, alone) })
  return page.element
}

const shown = pages => pages.filter(({ element }) => !element.hidden)

/** The arrows go through all the pages. Tab stops once in every window, at the page where somebody was last. */
function useArrows(list, windows) {
  const inLine = (one, other) => Math.abs(one.box.getBoundingClientRect().left - other.box.getBoundingClientRect().left) < 2
  const STEPS = {
    ArrowRight: (pages, at) => pages[at + 1],
    ArrowLeft: (pages, at) => pages[at - 1],
    ArrowDown: (pages, at) => pages.find((page, n) => n > at && inLine(page, pages[at])),
    ArrowUp: (pages, at) => pages.findLast((page, n) => n < at && inLine(page, pages[at])),
    Home: pages => pages[0],
    End: pages => pages.at(-1),
  }
  const stopAt = (pages, stop) => {
    for (const { box, alone } of pages) box.tabIndex = alone.tabIndex = box === stop?.box ? 0 : -1
  }
  list.addEventListener('keydown', event => {
    const pages = windows.flatMap(one => shown(one.pages))
    const at = pages.findIndex(({ element }) => element.contains(event.target))
    if (at < 0) return
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) pages[at].alone.click()
    else if (Object.hasOwn(STEPS, event.key)) STEPS[event.key](pages, at)?.box.focus()
    else return
    event.preventDefault()
  })
  list.addEventListener('focusin', ({ target }) => {
    for (const { pages } of windows) {
      const page = pages.find(({ box }) => box === target)
      if (page) stopAt(pages, page)
    }
  })
  /** Tab begins at the first page of each window again. */
  return () => windows.forEach(({ pages }) => stopAt(pages, shown(pages)[0]))
}

/** When the browser closes again and again, the page that was in front is the first to suspect. Not one of our own. */
function suspectOf(state, windows) {
  const times = (state.session?.recentCrashes ?? 0) + 1
  const front = windows[(state.selectedWindow || 1) - 1] ?? windows[0]
  const page = front.pages[(front.win.selected || 1) - 1]
  return !isFresh && times > 1 && page && siteOf(page.address) ? { times, page } : null
}

function fill(state) {
  const windows = state.windows.map(win => ({ win, pages: win.tabs.map(pageOf) }))
  const all = windows.flatMap(({ pages }) => pages)
  const isOne = all.length === 1
  const chosen = pages => pages.filter(({ isIn }) => isIn).length
  const suspect = suspectOf(state, windows)
  let search = ''

  const choose = (pages, isIn) => {
    for (const page of pages) page.isIn = isIn
    show()
  }
  const bring = button('', () => {
    bring.disabled = true
    bringBack(chosenOf(state, windows))
  }, { className: 'primary', id: 'errorTryAgain' })
  const without = button(words.without(isOne), () => goHome(state), { id: 'errorCancel' })
  const spare = isOne ? null : button('', () => choose([suspect.page], !suspect.page.isIn))

  function show() {
    for (const { box, isIn } of all) box.ariaChecked = String(isIn)
    for (const { pages, count } of windows) count.textContent = isOne ? '' : search ? words.found(shown(pages).length) : words.count(chosen(pages), pages.length)
    bring.textContent = words.bring(chosen(all), all.length)
    bring.disabled = !chosen(all)
    if (suspect && spare) spare.textContent = suspect.page.isIn ? words.suspect.out : words.suspect.in
  }

  // «All» and «none» mean those that can be seen, so whoever looks for something can leave all of it out at once.
  const allOrNone = (pages, where) => {
    const choice = (label, isIn) => button(label, () => choose(shown(pages), isIn), { className: 'quiet', 'aria-label': `${label}: ${where}` })
    return make('span', { className: 'choices' }, choice(words.all, true), choice(words.none, false))
  }
  const windowElement = (one, at) => {
    const heading = windows.length === 1 ? words.pages(isOne) : words.window(at + 1)
    one.count = make('span', { className: 'note' })
    one.element = make(
      'section',
      { className: 'window' },
      make('header', {}, make('div', {}, make('h2', {}, heading), one.count), one.pages.length > 1 ? allOrNone(one.pages, heading) : null),
      make('ul', { className: 'pages', 'aria-label': heading }, ...one.pages.map(page => pageElement(page, show))),
    )
    return one.element
  }

  const nothing = make('p', { className: 'nothing', role: 'status', hidden: true }, words.nothingFound)
  const field = make('input', { type: 'search', placeholder: words.search, 'aria-label': words.search })
  field.addEventListener('input', () => {
    search = field.value.trim()
    for (const { name: called, site, element } of all) element.hidden = Boolean(search) && !matches(search, `${called} ${site}`)
    for (const { element, pages } of windows) element.hidden = !shown(pages).length
    nothing.hidden = Boolean(shown(all).length)
    beginAnew()
    show()
  })

  const below = $('#below')
  below.append(
    ...[
      isFresh && make('div', { className: 'panel' }, two([tile('circle-check'), words.kept], [tile('rotate-ccw'), words.anew])),
      suspect && make('div', { className: 'panel suspect' }, row(tile('triangle-alert'), words.suspect.title(suspect.times), words.suspect.hint(shortName(suspect.page.name)), spare)),
      all.length > MANY && make('div', { className: 'look' }, make('label', { className: 'search' }, icon('search'), field), windows.length > 1 ? allOrNone(all, words.pages(false)) : null),
      ...windows.map(windowElement),
      nothing,
      make('footer', { className: 'actions' }, make('p', { className: 'note' }, all.length > MANY ? words.slowly : lazy.keepsHistory() ? words.later(isOne) : ''), make('span', { className: 'buttons' }, without, bring)),
    ].filter(Boolean),
  )
  $('main').toggleAttribute('wide', all.length > VERY_MANY)
  const beginAnew = useArrows(below, windows)
  beginAnew()
  show()
  bring.focus({ focusVisible: false })
}

function sayNothingIsThere() {
  $('h1').textContent = words.nothing.title
  $('header p').textContent = words.nothing.hint
  const home = button(words.nothing.home, () => goHome(), { className: 'primary' })
  $('#below').append(home)
  home.focus({ focusVisible: false })
}

/** The engine fills the field while the page loads. It does not after a full reload, nor when the browser ended while
 * the page after a reset was open. But then it still has all of it, together with the place of this page. */
function lastSession(field) {
  if (field.value) return JSON.parse(field.value)
  const state = JSON.parse(lazy.SessionStore.getTabState(ownTab())).formdata?.id?.sessionData
  if (state) field.value = JSON.stringify(state)
  return state
}

window.addEventListener('load', () => {
  const field = $('#sessionData')
  const state = lastSession(field)
  if (!state?.windows?.some(({ tabs }) => tabs.length)) return sayNothingIsThere()
  // From now on the engine keeps it with this page, should the browser close once more.
  field.dispatchEvent(new Event('input', { bubbles: true }))
  const isOne = state.windows.flatMap(({ tabs }) => tabs).length === 1
  $('h1').textContent = title(isOne)
  $('header p').textContent = hint(isOne, ago(state.session?.lastUpdate))
  return fill(state)
})
