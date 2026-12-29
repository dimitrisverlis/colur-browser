/* The favourites that are always at hand: what lies in one folder. Usually they stand beside the address in the same line, so the page loses nothing
 * for them, and in a column they stand under each other. Whoever had such a bar in another browser gets it here too (moving-in.sys.mjs), and
 * everybody else can turn it on. On the home page, and so on each new page, they have a line of their own at its top, also for whoever does not
 * want them anywhere else. */

import { BAR, dragKept, dropKept, hintOf, mayDrop, nameOf, openKept, openListFor, pictureOf, renewPictures, whereOf, words as kept } from './favourites.mjs'
import { ARRANGED, edgeOf, layoutNow, refill } from './edges.mjs'
import { isHome } from './home.mjs'
import { isColumn, put, roomFor, whereIs } from './layout.mjs'
import { deeper, entry, openList, part, xul } from './list.mjs'
import { icon, make, pictureButton } from './make.mjs'
import { addPart } from './parts.mjs'
import { keepOwn } from './setting-arrange.mjs'
import { language, text } from './texts.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  everythingKept: 'resource://custom/kept.sys.mjs',
  followKept: 'resource://custom/kept.sys.mjs',
  PlacesUtils: 'resource://gre/modules/PlacesUtils.sys.mjs',
})

const WORDS = {
  el: { rest: 'Τα υπόλοιπα', empty: 'Σύρετε εδώ σελίδες', nothing: 'Άδειος φάκελος', all: 'Όλα τα αγαπημένα' },
  en: { rest: 'The others', empty: 'Drag pages here', nothing: 'Empty folder', all: 'All favourites' },
}
const words = WORDS[language]

const { prefs } = Services

/** Somebody can have taken them out of the window (arrange.mjs), or chosen an arrangement without them. Whoever asks for them wants them back. */
const areNowhere = () => !whereIs(layoutNow(), 'favourites')
const giveThemAPlace = () => keepOwn(put(layoutNow(), 'favourites', roomFor(layoutNow(), 'favourites')))
export function toggleBar() {
  const isOn = prefs.getBoolPref(BAR, false)
  if (isOn && areNowhere()) giveThemAPlace()
  else prefs.setBoolPref(BAR, !isOn)
}

/** Whether the home page shows them (setting-start.mjs). */
const AT_HOME = 'custom.home.favourites'
/** Whether there were any the last time. The first window knows it before the store of favourites has opened. */
const SOME = 'custom.favourites.some'

const root = document.documentElement
/** A name with less room than this says nothing to anybody. In Easy mode the letters are larger. */
const leastName = () => (root.hasAttribute('easy') ? 120 : 92)

/** `openAll` opens the window with all of them. */
export function buildFavouritesBar({ openAll }) {
  const items = make('div', { className: 'bar-items' })
  const rest = pictureButton('chevrons-right', words.rest, event => openList(event, [], list => list.append(...linesFor(hiddenOnes()))), { id: 'favourites-rest', hidden: true })
  const bar = addPart('favourites', make('div', { id: 'favourites-bar', className: 'own', role: 'toolbar', 'aria-label': kept.bar }, items, rest))
  const space = document.getElementById('tabbrowser-tabbox')
  /** The line in which they stand now, unless they are at the top of the home page. */
  const line = () => bar.closest('.line')
  /** Whether somebody has them in a column, and whether they stand there now. */
  const isInColumn = () => isColumn(edgeOf('favourites'))
  const isUpright = () => isInColumn() && !bar.hasAttribute('row')
  let all = new Map()
  /** Something has changed since they were read. */
  let isOld = true

  const folder = () => all.get(lazy.PlacesUtils.bookmarks.toolbarGuid)
  const oneOf = element => all.get(element?.closest('[data-guid]')?.dataset.guid)
  const hiddenOnes = () => [...items.children].filter(({ hidden }) => hidden).map(oneOf)

  /* ---- What is in a folder, as lines of a list. A folder inside it is filled only when it opens. */

  function linesFor(ones) {
    if (!ones.length) return [entry('click-line', { icon: 'folder', words: words.nothing, disabled: true, press() {} })]
    return ones.map(one => {
      const line = one.isFolder ? folderLine(one) : pageLine(one)
      line.addEventListener('contextmenu', event => openListFor(event, one, all))
      return line
    })
  }

  function folderLine(one) {
    const list = xul('menupopup')
    list.addEventListener('popupshowing', event => event.target === list && !list.children.length && list.append(...linesFor(one.children)))
    return deeper('click-line', { icon: 'folder', words: nameOf(one) }, list)
  }

  /** The engine takes the middle button for a press too, and says so. */
  function pageLine(one) {
    const line = entry('click-line', { image: pictureOf(one.address), words: nameOf(one), press() {} })
    line.tooltipText = hintOf(one)
    line.addEventListener('command', event => openKept(one, whereOf(event)))
    return line
  }

  /** Tab goes to the first one, and from there the arrows lead along the bar. */
  function button(one, at) {
    const press = event => {
      if (event.type === 'auxclick' && event.button !== 1) return
      if (one.isFolder) {
        if (event.type === 'click') openList(event, [], list => list.append(...linesFor(one.children)))
      } else openKept(one, whereOf(event))
    }
    return make(
      'button',
      {
        type: 'button',
        className: 'bar-item',
        draggable: 'true',
        tabindex: at ? '-1' : '0',
        title: [nameOf(one), one.isFolder ? '' : hintOf(one)].filter(Boolean).join('\n'),
        'aria-haspopup': one.isFolder ? 'menu' : undefined,
        dataset: { guid: one.guid },
        on: { click: press, auxclick: press, dragstart: event => dragKept(event, one), contextmenu: event => openListFor(event, one, all) },
      },
      one.isFolder ? icon('folder') : make('img', { src: pictureOf(one.address), alt: '', width: 16, height: 16 }),
      make('span', {}, nameOf(one)),
    )
  }

  /** Beside the address there is little room. So long names get shorter first, then a page is only its picture, and at last the others stand
   * behind the last button. In a line of their own all names are whole, and only the last step is left. First all of them are measured, and only
   * then something changes, or the whole bar would be laid out anew for each. */
  function fit() {
    const all = [...items.children]
    const wide = one => one.getBoundingClientRect().width
    if (isUpright()) {
      for (const item of all) item.hidden = false
      rest.hidden = true
      bar.removeAttribute('pictures')
      return
    }
    giveRoom()
    const gap = parseFloat(getComputedStyle(items).columnGap) || 0
    const sum = (sizes, most) => sizes.reduce((sum, size) => sum + gap + Math.min(size, most), -gap)
    for (const item of all) item.hidden = false
    rest.hidden = true
    bar.removeAttribute('pictures')
    items.style.removeProperty('--most')

    const [room, sizes] = [wide(items) + 0.5, all.map(wide)]
    if (sum(sizes, Infinity) <= room) return
    if (!bar.hasAttribute('row')) {
      let most = Math.floor(Math.max(...sizes))
      while (most >= leastName() && sum(sizes, most) > room) most--
      items.style.setProperty('--most', `${Math.max(most, leastName())}px`)
      if (most >= leastName()) return
      bar.setAttribute('pictures', '')
      if (sum(all.map(wide), Infinity) <= room) return
    }
    rest.hidden = false
    const { right } = items.getBoundingClientRect()
    const outside = all.filter(item => item.getBoundingClientRect().right > right + 0.5)
    for (const item of outside) item.hidden = true
    // In a narrow window it stands there alone, and has to say what is behind it.
    const isAlone = outside.length === all.length
    rest.toggleAttribute('alone', isAlone)
    rest.title = rest.ariaLabel = isAlone ? text.bookmarks : words.rest
  }

  /** How much of the line they share with the address and with what can be done with the page (favourites.css). Everything else in it has its place
   * already. It depends on the window and never on the page, or they would move from page to page. */
  function giveRoom() {
    const at = line()
    if (!at) return
    const shared = one => one === bar || one.id === 'page-bar' || one.classList.contains('page-button')
    const others = [...at.children].filter(one => !shared(one) && one.checkVisibility())
    const outer = one => {
      const { marginInlineStart: start, marginInlineEnd: end } = getComputedStyle(one)
      return one.getBoundingClientRect().width + parseFloat(start) + parseFloat(end)
    }
    const address = at.querySelector(':scope > #page-bar')
    const before = address ? parseFloat(getComputedStyle(address).marginInlineStart) : 0
    bar.style.setProperty('--line-room', `${at.getBoundingClientRect().width - before - others.reduce((sum, one) => sum + outer(one), 0)}px`)
    bar.toggleAttribute('alone', !address)
  }

  function show() {
    const ones = folder()?.children ?? []
    // Whoever has the keyboard on one of them keeps it there: on the same one, or on the next one when that has gone.
    const used = items.contains(document.activeElement) ? document.activeElement : null
    const at = [...items.children].indexOf(used)
    items.replaceChildren(...(ones.length ? ones.map(button) : [make('span', { className: 'bar-empty', title: words.empty }, icon('bookmark'), make('span', {}, words.empty))]))
    fit()
    if (!used) return
    const next = items.querySelector(`[data-guid="${used.dataset.guid}"]`) ?? items.children[Math.min(at, ones.length - 1)]
    // It can stand behind the last button now, and then that one has the keyboard. In an empty bar there is none for it.
    const seen = [...bar.querySelectorAll('button:not([hidden])')]
    ;(seen.includes(next) ? next : (seen.at(-1) ?? gBrowser.selectedBrowser)).focus()
  }

  const isOn = () => prefs.getBoolPref(BAR, false)
  const isShown = () => !bar.hidden
  /** Whoever has them in a column sees them there all the time. A page that is a window itself, or fills one side, has no room for them. And while
   * somebody arranges the window they stand where they belong. */
  const isAtHome = () => isHome(gBrowser.selectedBrowser) && !gBrowser.selectedTab.hasAttribute('floats') && prefs.getBoolPref(AT_HOME, true) && !(isOn() && isInColumn()) && !root.hasAttribute('arranging')

  /** Where they stand now. A small window that a page has opened has no bars. */
  function place() {
    const wasHidden = bar.hidden
    const isRow = toolbar.visible && isAtHome() && (isOn() || prefs.getBoolPref(SOME, false))
    bar.hidden = !isRow && !(isOn() && toolbar.visible)
    if (isRow !== bar.hasAttribute('row')) {
      const hadKeyboard = bar.contains(document.activeElement)
      // Until it comes back, nobody puts it anywhere else (edges.mjs).
      for (const name of ['row', 'elsewhere']) bar.toggleAttribute(name, isRow)
      if (isRow) space.prepend(bar)
      else refill()
      if (hadKeyboard) gBrowser.selectedBrowser.focus()
    } else if (!wasHidden) return
    if (isShown()) fit()
  }

  /** Reads them when somebody can see them, now or on the next new page. */
  async function look() {
    if (!toolbar.visible || (!isOn() && !prefs.getBoolPref(AT_HOME, true))) return place()
    if (isOld) {
      isOld = false
      all = await lazy.everythingKept()
      prefs.setBoolPref(SOME, folder().children.length > 0)
      show()
    }
    return place()
  }

  /** Only the press that turns them on finds them a place. An arrangement without them stays as somebody has made it. */
  function turned() {
    if (isOn() && toolbar.visible && areNowhere()) giveThemAPlace()
    return look()
  }

  bar.addEventListener('keydown', event => {
    const step = (isUpright() ? { ArrowDown: 1, ArrowUp: -1 } : { ArrowRight: 1, ArrowLeft: -1 })[event.key]
    if (!step) return
    event.preventDefault()
    const stops = [...bar.querySelectorAll('button:not([hidden])')]
    stops.at((stops.indexOf(document.activeElement) + step) % stops.length).focus()
  })

  bar.addEventListener('contextmenu', event => {
    if (event.target.closest('.bar-item')) return
    openList(event, [
      part({
        id: 'kept',
        lines: [
          { icon: 'star', words: words.all, press: openAll },
          { icon: 'panel-top', words: isOn() ? kept.hideBar : kept.showBar, press: toggleBar },
        ],
      }),
    ])
  })

  /* ---- Dragging: onto a folder, or between two */

  const landing = event => {
    const target = event.target.closest('.bar-item')
    const one = oneOf(target)
    if (!one) {
      // Behind the last one that is in sight, except on the button for the others.
      const last = event.target.closest('#favourites-rest') ? null : [...items.children].findLast(item => item.dataset.guid && !item.hidden)
      return last ? { target: last, how: 'after', folder: folder(), index: oneOf(last).index + 1 } : { target: items.lastElementChild, how: 'after', folder: folder() }
    }
    const { left, top, width, height } = target.getBoundingClientRect()
    const part = isUpright() ? (event.clientY - top) / height : (event.clientX - left) / width
    if (one.isFolder && part > 0.25 && part < 0.75) return { target, how: 'into', folder: one }
    return part < 0.5 ? { target, how: 'before', folder: folder(), index: one.index } : { target, how: 'after', folder: folder(), index: one.index + 1 }
  }
  const mark = place => {
    for (const marked of bar.querySelectorAll('[drop]')) marked.removeAttribute('drop')
    place?.target?.setAttribute('drop', place.how)
  }
  bar.addEventListener('dragover', event => {
    if (!mayDrop(event)) return
    event.preventDefault()
    mark(landing(event))
  })
  bar.addEventListener('dragleave', event => bar.contains(event.relatedTarget) || mark())
  bar.addEventListener('dragend', () => mark())
  bar.addEventListener('drop', event => {
    mark()
    if (!mayDrop(event)) return
    event.preventDefault()
    const { folder: into, index } = landing(event)
    dropKept(event, all, into, index)
  })

  place()
  gBrowser.tabContainer.addEventListener('TabSelect', place)
  gBrowser.tabContainer.addEventListener('TabAttrModified', ({ target }) => target.selected && place())
  gBrowser.addProgressListener({
    QueryInterface: ChromeUtils.generateQI(['nsIWebProgressListener', 'nsISupportsWeakReference']),
    onLocationChange: place,
  })

  // What stands on it needs the store of favourites, which opens only after the window has loaded.
  const gone = new AbortController()
  const renew = () => {
    isOld = true
    return look()
  }
  window.addEventListener(
    'load',
    () => {
      look()
      lazy.followKept(renew, gone.signal, window)
      renewPictures(items, gone.signal)
      prefs.addObserver(BAR, turned)
      prefs.addObserver(AT_HOME, look)
      // Its own size says nothing, because it is as wide as what stands in it. Easy mode, words everywhere, and an extension that uses the page
      // change what fits.
      const again = () => isShown() && fit()
      const sizes = new ResizeObserver(again)
      for (const room of [document.getElementById('nav-bar-customization-target'), space]) sizes.observe(room)
      new MutationObserver(again).observe(root, { attributeFilter: ['easy', 'names', 'driven'] })
    },
    { once: true },
  )
  // They can stand somewhere else now, and then there may be other room for them.
  const arranged = where => {
    if (where !== window) return
    place()
    if (isShown()) fit()
  }
  Services.obs.addObserver(arranged, ARRANGED)
  window.addEventListener('unload', () => Services.obs.removeObserver(arranged, ARRANGED))
  window.addEventListener('unload', () => {
    gone.abort()
    prefs.removeObserver(BAR, turned)
    prefs.removeObserver(AT_HOME, look)
  })
}
