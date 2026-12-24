/* The bar with favourites under the address: what lies in one folder, always at hand. Whoever had such a bar in another
 * browser gets it here too (moving-in.sys.mjs), and everybody else can turn it on. */

import { BAR, dragKept, dropKept, hintOf, mayDrop, nameOf, openKept, openListFor, pictureOf, renewPictures, whereOf, words as kept } from './favourites.mjs'
import { deeper, entry, openList, part, xul } from './list.mjs'
import { icon, make, pictureButton } from './make.mjs'
import { language, text } from './texts.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  everythingKept: 'resource://custom/kept.sys.mjs',
  followKept: 'resource://custom/kept.sys.mjs',
  PlacesUtils: 'resource://gre/modules/PlacesUtils.sys.mjs',
})

const WORDS = {
  el: { rest: 'Τα υπόλοιπα', empty: 'Σύρετε εδώ όσες σελίδες θέλετε πάντα μπροστά σας.', nothing: 'Άδειος φάκελος', all: 'Όλα τα αγαπημένα' },
  en: { rest: 'The others', empty: 'Drag here the pages that you always want at hand.', nothing: 'Empty folder', all: 'All favourites' },
}
const words = WORDS[language]

const { prefs } = Services

export const toggleBar = () => prefs.setBoolPref(BAR, !prefs.getBoolPref(BAR, false))

/** `openAll` opens the window with all of them. */
export function buildFavouritesBar({ openAll }) {
  const items = make('div', { className: 'bar-items' })
  const rest = pictureButton('chevrons-right', words.rest, event => openList(event, [], list => list.append(...linesFor(hiddenOnes()))), { id: 'favourites-rest', hidden: true })
  const bar = make('div', { id: 'favourites-bar', className: 'own', role: 'toolbar', 'aria-label': kept.bar }, items, rest)
  document.getElementById('nav-bar').after(bar)
  let all = new Map()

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

  /** Those for which there is no room stand behind the last button. First all of them are measured, and only then some are
   * hidden, or the whole bar would be laid out anew for each. */
  function fit() {
    const all = [...items.children]
    for (const item of all) item.hidden = false
    const outside = () => {
      const { right } = items.getBoundingClientRect()
      return all.filter(item => item.getBoundingClientRect().right > right + 0.5)
    }
    rest.hidden = !outside().length
    // With that button there is a little less room.
    if (!rest.hidden) for (const item of outside()) item.hidden = true
  }

  function show() {
    const ones = folder()?.children ?? []
    // Whoever has the keyboard on one of them keeps it there: on the same one, or on the next one when that has gone.
    const used = items.contains(document.activeElement) ? document.activeElement : null
    const at = [...items.children].indexOf(used)
    items.replaceChildren(...(ones.length ? ones.map(button) : [make('span', { className: 'bar-empty' }, words.empty)]))
    fit()
    if (!used) return
    const next = items.querySelector(`[data-guid="${used.dataset.guid}"]`) ?? items.children[Math.min(at, ones.length - 1)]
    // It can stand behind the last button now, and then that one has the keyboard. In an empty bar there is none for it.
    const seen = [...bar.querySelectorAll('button:not([hidden])')]
    ;(seen.includes(next) ? next : (seen.at(-1) ?? gBrowser.selectedBrowser)).focus()
  }

  /** A small window that a page has opened has no bars. */
  const isShown = () => prefs.getBoolPref(BAR, false) && toolbar.visible

  async function look() {
    if (!isShown()) return
    all = await lazy.everythingKept()
    show()
  }

  bar.addEventListener('keydown', event => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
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
          { icon: 'panel-top', words: kept.hideBar, press: toggleBar },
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
    const { left, width } = target.getBoundingClientRect()
    const part = (event.clientX - left) / width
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

  // The room for it is there from the beginning (main.mjs). What stands on it needs the store of favourites, which opens
  // only after the window has loaded.
  const gone = new AbortController()
  window.addEventListener(
    'load',
    () => {
      look()
      lazy.followKept(look, gone.signal, window)
      renewPictures(items, gone.signal)
      prefs.addObserver(BAR, look)
      new ResizeObserver(() => isShown() && fit()).observe(bar)
    },
    { once: true },
  )
  window.addEventListener('unload', () => {
    gone.abort()
    prefs.removeObserver(BAR, look)
  })
}
