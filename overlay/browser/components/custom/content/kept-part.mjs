/* Some favourites that are always at hand, at any edge of the window: those of one folder, as tiles or as lines with their names. So they are the same
 * ones in every window, in a copy of everything and on a phone that shares the favourites, and nothing gets lost when a page closes.
 *
 * Each opens at its own place (kept-pages.mjs). A press on the one in front leads back to its own address. Two of these places are there for
 * everybody, whoever wants them: their folders are made when the first page comes in. Any other folder can stand in the window too. */

import { DRAGGED, dragKept, dropKept, hintOf, isPulled, keepPulled, mayDrop, nameOf, openKept, openListFor, pictureOf, pulledIn, whereOf, words as kept } from './favourites.mjs'
import { stopFor } from './driven.mjs'
import { ARRANGED, edgeOf, layoutNow } from './edges.mjs'
import { followKeptPages, keptPageOf, letGo, openKeptPage, settleKeptPages, takePage } from './kept-pages.mjs'
import { allParts, isColumn } from './layout.mjs'
import { openList } from './list.mjs'
import { icon, make, pictureButton } from './make.mjs'
import { addMaker } from './parts.mjs'
import { isDelete } from './shown-keys.mjs'
import { language, text } from './texts.mjs'
import { say } from './toast.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  everythingKept: 'resource://custom/kept.sys.mjs',
  followKept: 'resource://custom/kept.sys.mjs',
  followPictures: 'resource://custom/kept.sys.mjs',
  pagesIn: 'resource://custom/kept.sys.mjs',
  takeOut: 'resource://custom/kept.sys.mjs',
  PlacesUtils: 'resource://gre/modules/PlacesUtils.sys.mjs',
})

const WORDS = {
  el: {
    names: { tiles: 'Απαραίτητες', pins: 'Καρφιτσωμένες' },
    add: 'Προσθήκη της σελίδας που βλέπετε',
    drop: 'Αφήστε εδώ μια σελίδα',
    toPart: name => `Στις «${name}»`,
    toFolder: name => `Στον φάκελο «${name}»`,
    close: 'Κλείσιμο της σελίδας',
    home: 'Στη δική της διεύθυνση',
    toList: 'Στη λίστα με τις σελίδες',
    rest: 'Οι υπόλοιπες',
    as: { title: 'Πώς φαίνονται', options: { tiles: 'Πλακάκια', rows: 'Γραμμές με όνομα' } },
    titled: 'Με τίτλο από πάνω',
    stays: 'Κάθε σελίδα ανοίγει στη θέση της',
    staysHint: 'Αλλιώς ανοίγει εκεί όπου είστε, όπως ένας σύνδεσμος.',
  },
  en: {
    names: { tiles: 'Essentials', pins: 'Pinned' },
    add: 'Add the page that you see',
    drop: 'Drop a page here',
    toPart: name => `To “${name}”`,
    toFolder: name => `To the folder “${name}”`,
    close: 'Close the page',
    home: 'Back to its own address',
    toList: 'To the list of pages',
    rest: 'The others',
    as: { title: 'How they look', options: { tiles: 'Tiles', rows: 'Lines with names' } },
    titled: 'With a heading above them',
    stays: 'Each page opens at its own place',
    staysHint: 'Otherwise it opens where you are, like a link.',
  },
}
export const words = WORDS[language]

const { prefs } = Services
const root = document.documentElement

/** The two that are there for everybody, and what each of them is at first. */
export const PLACES = {
  tiles: { icon: 'layout-grid', way: { as: 'tiles', stays: true, titled: false } },
  pins: { icon: 'pin', way: { as: 'rows', stays: true, titled: true } },
}
const USUAL_WAY = { as: 'rows', stays: true, titled: true }

const isPlace = name => Object.hasOwn(PLACES, name)
/** The folder of one of those two, by its name in the engine. All others say it themselves. */
const FOLDER = 'custom.kept.folder.'
const folderOf = name => (isPlace(name) ? prefs.getStringPref(FOLDER + name, '') : name)
/** So many were in it the last time. The window opens before the store of favourites does, and keeps their room free meanwhile. */
const COUNT = 'custom.kept.count.'
/** Folders in a line that somebody has opened. */
const OPENED = 'custom.kept.opened'

const opened = () => new Set(prefs.getStringPref(OPENED, '').split(' ').filter(Boolean))
function turn(guid) {
  const all = opened()
  if (!all.delete(guid)) all.add(guid)
  prefs.setStringPref(OPENED, [...all].join(' '))
}

/** Everything that somebody keeps, or nothing before it has been read. */
let all = null

/** What somebody has said about one of these parts (layout.mjs), over what it is at first. */
export const wayOf = name => ({ ...(PLACES[name]?.way ?? USUAL_WAY), ...layoutNow().ways?.[`kept:${name}`] })
export function titleOf(name) {
  const folder = all?.get(folderOf(name))
  return folder ? nameOf(folder) : (words.names[name] ?? text.bookmarks)
}

/** The parts that are in this window: name → { draw, look }. */
const parts = new Map()
/** The names of those that stand somewhere now. */
const standing = () => allParts(layoutNow()).filter(id => id.startsWith('kept:')).map(id => id.slice(5))

/** The favourites that have a page of their own there, in their order. */
const placesOf = name => {
  const folder = all?.get(folderOf(name))
  return folder && wayOf(name).stays ? lazy.pagesIn(folder).filter(({ address }) => !address.startsWith('javascript:')) : []
}

/** Favourites that have been made this very moment, and have not been read yet. */
const fresh = new Set()
const havePlaces = () => new Set(toolbar.visible ? standing().flatMap(placesOf).map(({ guid }) => guid) : [])

/** Pages whose favourite has gone, or whose folder does not stand in the window any more, go to the list. */
function settle() {
  if (!all) return
  const now = havePlaces()
  for (const guid of fresh) if (all.has(guid)) fresh.delete(guid)
  settleKeptPages(guid => now.has(guid) || fresh.has(guid))
}

/** Those who want to know when something among them has changed. */
const hearing = new Set()
async function renew() {
  all = await lazy.everythingKept()
  for (const { draw } of parts.values()) draw()
  settle()
  for (const hear of hearing) hear()
}

/** The same folders for the home page (home.mjs): one of them with everything in it, or nothing when it is not there any more. `follow` gives back what
 * ends it. */
export const folders = {
  async find(name) {
    if (!all) await renew()
    const folder = all.get(folderOf(name))
    return folder && { name: titleOf(name), children: folder.children }
  },
  follow(hear) {
    hearing.add(hear)
    return () => hearing.delete(hear)
  },
}

/** The folder of a part. One of the two that are there for everybody is made now if it is not there yet. */
async function folderFor(name) {
  if (!all) await renew()
  const known = all.get(folderOf(name))
  if (known || !isPlace(name)) return known
  const { bookmarks } = lazy.PlacesUtils
  const { guid } = await bookmarks.insert({ type: bookmarks.TYPE_FOLDER, parentGuid: bookmarks.unfiledGuid, title: words.names[name] })
  prefs.setStringPref(FOLDER + name, guid)
  await renew()
  return all.get(guid)
}

/** Keeps pages of the list there. Where each has a place of its own they leave the list for it. */
export async function addPages(name, tabs, { folder, index } = {}) {
  const into = folder ?? (await folderFor(name))
  if (!into) return
  const place = (tab, one) => {
    fresh.add(one.guid)
    takePage(tab, one)
  }
  await keepPulled(tabs, into, index, wayOf(name).stays ? place : undefined)
}

/** A line for each part in the window, for the list that opens on a page (right-click.mjs). */
export const linesFor = tabs =>
  standing().map(name => ({ icon: PLACES[name]?.icon ?? 'folder', words: isPlace(name) ? words.toPart(titleOf(name)) : words.toFolder(titleOf(name)), press: () => addPages(name, tabs) }))

/** Folders of their own that somebody could put into the window: { name, title }. */
export function foldersToChoose() {
  if (!all) return []
  const { unfiledGuid, menuGuid } = lazy.PlacesUtils.bookmarks
  const taken = Object.keys(PLACES).map(folderOf)
  return [unfiledGuid, menuGuid]
    .flatMap(guid => all.get(guid)?.children ?? [])
    .filter(one => one.isFolder && !taken.includes(one.guid))
    .map(one => ({ name: one.guid, title: nameOf(one) }))
}

/** Those that could stand on the home page: the two above as soon as something is in them, and all others: { name, title, picture }. */
export const foldersForHome = () => [
  ...Object.keys(PLACES).filter(name => all?.has(folderOf(name))).map(name => ({ name, title: titleOf(name), picture: PLACES[name].icon })),
  ...foldersToChoose().map(one => ({ ...one, picture: 'folder' })),
]

/* ---- One part */

/** The same picture, large enough for a tile on this screen. */
const largePicture = address => lazy.PlacesUtils.urlWithSizeRef(window, pictureOf(address), 32)

function makePart(name) {
  const heading = make('h2')
  const add = pictureButton('plus', words.add, () => addPages(name, [gBrowser.selectedTab]))
  const head = make('header', { hidden: true }, heading, add)
  const items = make('div', { className: 'kept-items' })
  const drop = make('span', { className: 'kept-drop' }, icon(PLACES[name]?.icon ?? 'folder'), make('span'))
  const rest = pictureButton('chevrons-right', words.rest, event => openList(event, [], list => list.append(...hiddenOnes().map(lineFor))), { className: 'glass-control kept-rest-button', hidden: true })
  const element = make('div', { className: 'kept-part own', role: 'toolbar' }, head, items, rest, drop)

  const folder = () => all?.get(folderOf(name))
  const oneOf = item => all?.get(item?.closest('[data-guid]')?.dataset.guid)
  const isInColumn = () => isColumn(edgeOf(`kept:${name}`))
  /** Tiles are pictures. In a line of the window there is only one row of them. */
  const isTiles = () => wayOf(name).as === 'tiles'
  const seen = () => [...items.querySelectorAll('.kept-item')].filter(one => !one.hidden)
  const hiddenOnes = () => [...items.children].filter(({ hidden }) => hidden).map(oneOf)

  /* ---- What a press does */

  /** A small script of somebody's own works on the page in front, and is no page itself. */
  const staysHere = ({ address }) => wayOf(name).stays && !address.startsWith('javascript:')

  function goHome(tab, { address }) {
    const { linkedBrowser: browser } = tab
    if (browser.currentURI.spec === address) return
    browser.fixupAndLoadURIString(address, { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() })
  }
  const close = tab => gBrowser.removeTab(tab, { isUserTriggered: true })

  function press(event, one) {
    const isMiddle = event.type === 'auxclick'
    if (isMiddle && event.button !== 1) return
    if (one.isFolder) {
      if (isMiddle) return
      if (isTiles() || !isInColumn()) openList(event, [], list => list.append(...one.children.map(lineFor)))
      else turn(one.guid)
      return
    }
    if (!staysHere(one)) {
      openKept(one, whereOf(event))
      return
    }
    const tab = keptPageOf(one.guid)
    if (isMiddle) {
      if (tab) close(tab)
      else openKeptPage(one, { isBehind: true })
    } else if (whereOf(event) !== 'current') openKept(one, whereOf(event))
    // The second half of a double press only means the first one.
    else if (tab?.selected) event.detail < 2 && goHome(tab, one)
    else openKeptPage(one)
  }

  /** The same one as a line of a list, for those that have no room and for what lies in a folder. */
  function lineFor(one) {
    const line = document.createXULElement(one.isFolder ? 'menu' : 'menuitem')
    line.className = `${one.isFolder ? 'menu-iconic' : 'menuitem-iconic'} click-line`
    line.setAttribute('label', nameOf(one))
    if (one.isFolder) {
      const list = document.createXULElement('menupopup')
      list.append(...one.children.map(lineFor))
      line.append(list)
    } else {
      line.style.setProperty('--menuitem-icon', `url("${CSS.escape(pictureOf(one.address))}")`)
      line.dataset.tone = 'page'
      line.addEventListener('command', event => (staysHere(one) && whereOf(event) === 'current' ? openKeptPage(one) : openKept(one, whereOf(event))))
    }
    return line
  }

  function openLines(event, one) {
    const tab = keptPageOf(one.guid)
    const stops = tab && stopFor(tab)
    const more = one.isFolder || !tab ? [] : [
      ...(stops ? [{ icon: 'square', ...stops }] : []),
      { icon: 'x', words: words.close, press: () => close(tab) },
      { icon: 'undo-2', words: words.home, can: () => tab.linkedBrowser.currentURI.spec !== one.address, press: () => ((gBrowser.selectedTab = tab), goHome(tab, one)) },
    ]
    openListFor(event, one, all, { more })
  }

  /* ---- How they are drawn */

  function item(one, depth = 0) {
    const label = nameOf(one)
    return make(
      'button',
      {
        type: 'button',
        className: 'kept-item',
        draggable: 'true',
        tabindex: '-1',
        title: [label, one.isFolder ? '' : hintOf(one)].filter(Boolean).join('\n'),
        'aria-label': label,
        'aria-haspopup': one.isFolder && (isTiles() || !isInColumn()) ? 'menu' : undefined,
        'aria-expanded': one.isFolder && !isTiles() && isInColumn() ? String(opened().has(one.guid)) : undefined,
        style: depth ? `--depth: ${depth}` : undefined,
        dataset: { guid: one.guid },
        on: { click: event => press(event, one), auxclick: event => press(event, one), dragstart: event => dragKept(event, one), contextmenu: event => openLines(event, one) },
      },
      one.isFolder ? icon('folder') : make('img', { src: isTiles() ? largePicture(one.address) : pictureOf(one.address), alt: '', dataset: { of: one.address } }),
      make('span', { className: 'kept-word' }, label),
      make('span', { className: 'kept-sign' }),
    )
  }

  /** A folder in a column opens in its place. */
  const rowsOf = (ones, depth = 0) => ones.flatMap(one => [item(one, depth), ...(one.isFolder && !isTiles() && isInColumn() && opened().has(one.guid) ? rowsOf(one.children, depth + 1) : [])])

  function draw() {
    const way = wayOf(name)
    const ones = folder()?.children ?? []
    element.dataset.as = way.as
    heading.textContent = titleOf(name)
    element.setAttribute('aria-label', titleOf(name))
    drop.lastElementChild.textContent = isPlace(name) ? titleOf(name) : words.toFolder(titleOf(name))
    head.hidden = !way.titled || !isInColumn()
    const used = items.contains(document.activeElement) ? document.activeElement.dataset.guid : null
    // Until they have been read only their room is there.
    const waiting = all ? 0 : Math.min(prefs.getIntPref(COUNT + name, 0), 40)
    items.replaceChildren(...(all ? rowsOf(ones) : Array.from({ length: waiting }, () => make('span', { className: 'kept-item', 'aria-hidden': 'true' }))))
    element.toggleAttribute('empty', !ones.length && !waiting)
    if (all && prefs.getIntPref(COUNT + name, 0) !== ones.length) prefs.setIntPref(COUNT + name, ones.length)
    look()
    fit()
    if (used) (items.querySelector(`[data-guid="${used}"]`) ?? seen().at(-1))?.focus()
  }

  /** Which of their pages are open, which one is in front, and what they do meanwhile. */
  function look() {
    let isFirst = true
    for (const one of items.querySelectorAll('button.kept-item')) {
      const tab = keptPageOf(one.dataset.guid)
      one.toggleAttribute('open', Boolean(tab) && !tab.hasAttribute('pending'))
      one.toggleAttribute('front', Boolean(tab?.selected))
      one.toggleAttribute('busy', Boolean(tab?.hasAttribute('busy')))
      one.toggleAttribute('news', Boolean(tab) && !tab.selected && (tab.hasAttribute('titlechanged') || tab.hasAttribute('attention')))
      one.dataset.sound = tab?.hasAttribute('muted') ? 'muted' : tab?.hasAttribute('soundplaying') ? 'on' : ''
      // The list does not show this page, so everything that somebody has to know about it stands here (strip.css, driven.css).
      const uses = tab?.getAttribute('sharing') ?? ''
      one.dataset.uses = uses
      one.toggleAttribute('driven', Boolean(tab?.hasAttribute('driven')))
      one.ariaDescription = [text.uses[uses], tab && stopFor(tab)?.words].filter(Boolean).join('. ')
      // Tab goes to the first one, and from there the arrows lead on.
      one.tabIndex = isFirst && !one.hidden ? 0 : -1
      if (!one.hidden) isFirst = false
    }
  }

  /** In a line of the window those that have no room stand behind the last button. */
  function fit() {
    const all = [...items.children]
    for (const one of all) one.hidden = false
    rest.hidden = true
    if (isInColumn() || !element.isConnected || items.scrollWidth <= items.clientWidth + 1) return
    rest.hidden = false
    const { right } = items.getBoundingClientRect()
    for (const one of all) if (one.getBoundingClientRect().right > right + 0.5) one.hidden = true
  }

  /* ---- The keyboard and the mouse */

  element.addEventListener('keydown', event => {
    const stops = [...seen(), ...(rest.hidden ? [] : [rest])]
    const at = stops.indexOf(document.activeElement)
    if (at < 0) return
    const { top } = stops[0].getBoundingClientRect()
    const across = isInColumn() && isTiles() ? stops.filter(one => Math.abs(one.getBoundingClientRect().top - top) < 2).length : 1
    const isUpright = isInColumn() && !isTiles()
    const step = isUpright ? { ArrowDown: 1, ArrowUp: -1 }[event.key] : { ArrowRight: 1, ArrowLeft: -1, ...(isInColumn() && { ArrowDown: across, ArrowUp: -across }) }[event.key]
    if (isDelete(event)) {
      const tab = keptPageOf(document.activeElement.dataset.guid)
      if (tab) close(tab)
      return
    }
    if (!step) return
    event.preventDefault()
    stops[(at + step + stops.length * across) % stops.length].focus()
  })

  /** Onto a folder, or between two. */
  const landing = event => {
    const target = event.target.closest('.kept-item')
    const one = oneOf(target)
    if (!one) return { target: items.lastElementChild, how: 'after' }
    const { left, top, width, height } = target.getBoundingClientRect()
    const part = isInColumn() && !isTiles() ? (event.clientY - top) / height : (event.clientX - left) / width
    if (one.isFolder && part > 0.25 && part < 0.75) return { target, how: 'into', folder: one }
    const into = all.get(one.parent)
    return part < 0.5 ? { target, how: 'before', folder: into, index: one.index } : { target, how: 'after', folder: into, index: one.index + 1 }
  }
  const mark = place => {
    for (const marked of element.querySelectorAll('[drop]')) marked.removeAttribute('drop')
    place?.target?.setAttribute('drop', place.how)
    element.toggleAttribute('over', Boolean(place))
  }
  element.addEventListener('dragover', event => {
    if (!all || !mayDrop(event)) return
    event.preventDefault()
    event.stopPropagation()
    mark(landing(event))
  })
  element.addEventListener('dragleave', event => element.contains(event.relatedTarget) || mark())
  element.addEventListener('dragend', () => mark())
  element.addEventListener('drop', async event => {
    mark()
    if (!all || !mayDrop(event)) return
    event.preventDefault()
    event.stopPropagation()
    const { folder: into, index } = landing(event)
    if (isPulled(event)) {
      const tabs = pulledIn(event)
      await addPages(name, tabs, { folder: into, index })
    } else {
      // What is being dragged is only known until this event is over.
      const { dataTransfer } = event
      const known = { types: [...dataTransfer.types], data: Object.fromEntries([...dataTransfer.types].map(type => [type, dataTransfer.getData(type)])) }
      const target = into ?? (await folderFor(name))
      if (target) await dropKept({ dataTransfer: { types: known.types, getData: type => known.data[type] ?? '' } }, all, target, index)
    }
  })

  new ResizeObserver(() => fit()).observe(element)
  parts.set(name, { element, draw, look })
  draw()
  return element
}

/* ---- */

/** Whoever pulls one of these onto the list has it there as an ordinary page, and not here any more. Any other favourite is only a link there, and
 * the engine knows what to do with it. */
function takeOntoList() {
  const { tabContainer } = gBrowser
  const oneIn = ({ dataTransfer }) => {
    const guid = dataTransfer.types.includes(DRAGGED) && dataTransfer.getData(DRAGGED)
    return guid && havePlaces().has(guid) ? all.get(guid) : null
  }
  const line = make('div', { id: 'kept-landing', hidden: true })
  document.body.append(line)
  /** The page before which it would land, or nothing for the end. */
  const nextAt = ({ clientX: x, clientY: y }) => {
    const isUpright = tabContainer.verticalMode
    return gBrowser.visibleTabs.filter(tab => !tab.pinned).find(tab => {
      const { left, top, width, height } = tab.getBoundingClientRect()
      return isUpright ? y < top + height / 2 : x < left + width / 2
    })
  }
  const show = event => {
    const next = nextAt(event)
    const last = gBrowser.visibleTabs.at(-1)
    const at = (next ?? last)?.getBoundingClientRect()
    line.hidden = !at
    if (!at) return
    const isUpright = tabContainer.verticalMode
    const place = isUpright ? (next ? at.top : at.bottom) : next ? at.left : at.right
    line.setAttribute('style', isUpright ? `left: ${at.left + 8}px; width: ${at.width - 16}px; top: ${place - 2}px; height: 3px` : `top: ${at.top + 4}px; height: ${at.height - 8}px; left: ${place - 2}px; width: 3px`)
  }
  const first = { capture: true }
  tabContainer.addEventListener('dragover', event => {
    if (!oneIn(event)) return
    event.preventDefault()
    event.stopImmediatePropagation()
    show(event)
  }, first)
  for (const type of ['dragleave', 'drop']) tabContainer.addEventListener(type, () => (line.hidden = true), first)
  document.addEventListener('dragend', () => (line.hidden = true), first)
  tabContainer.addEventListener('drop', async event => {
    const one = oneIn(event)
    if (!one) return
    event.preventDefault()
    event.stopImmediatePropagation()
    const next = nextAt(event)
    const tab = openKeptPage(one)
    letGo(tab)
    if (next) gBrowser.moveTabBefore(tab, next)
    else gBrowser.moveTabToEnd(tab)
    const back = await lazy.takeOut([one.guid])
    const undo = async () => {
      fresh.add(one.guid)
      await back()
      if (tab.isOpen) takePage(tab, one)
    }
    if (back) say(kept.out(nameOf(one)), { undo, picture: 'folder-input' })
  }, first)
}

/** `orderKeys` hears from here which of them come first for the keys (kept-pages.mjs). */
export function buildKeptParts(orderKeys) {
  addMaker('kept', makePart)
  if (!toolbar.visible) return
  orderKeys(() => standing().filter(name => wayOf(name).as === 'tiles').flatMap(placesOf))

  let isWaiting = false
  /** Several things change at once, and the engine writes down some of them a moment after it has told of the others. */
  const lookAll = () => {
    if (isWaiting) return
    isWaiting = true
    setTimeout(() => {
      isWaiting = false
      for (const { look } of parts.values()) look()
    })
  }
  followKeptPages(lookAll)
  for (const type of ['TabSelect', 'TabAttrModified', 'TabBrowserDiscarded']) gBrowser.tabContainer.addEventListener(type, lookAll)
  // A page out of the last session can belong to a favourite that has gone meanwhile.
  gBrowser.tabContainer.addEventListener('SSTabRestored', () => (settle(), lookAll()))
  window.addEventListener('SSWindowRestored', () => queueMicrotask(() => (settle(), lookAll())))

  // While somebody pulls a page out of the list an empty part shows where it is.
  gBrowser.tabContainer.addEventListener('dragstart', ({ target }) => target.closest?.('.tabbrowser-tab') && root.toggleAttribute('pulls', true))
  for (const type of ['dragend', 'drop']) window.addEventListener(type, () => root.removeAttribute('pulls'), true)
  takeOntoList()

  const gone = new AbortController()
  const arranged = where => {
    if (where !== window) return
    for (const { draw } of parts.values()) draw()
    settle()
  }
  const drawAll = () => {
    for (const { draw } of parts.values()) draw()
  }
  // The store of favourites opens only after the window has loaded.
  window.addEventListener('load', () => {
    renew().catch(console.error)
    lazy.followKept(() => renew().catch(console.error), gone.signal, window)
    lazy.followPictures(address => {
      for (const { element } of parts.values()) for (const image of element.querySelectorAll(`img[data-of="${CSS.escape(address)}"]`)) image.src = image.src
    }, gone.signal)
    Services.obs.addObserver(arranged, ARRANGED)
    prefs.addObserver(OPENED, drawAll)
    prefs.addObserver(FOLDER, drawAll)
    window.addEventListener('unload', () => {
      Services.obs.removeObserver(arranged, ARRANGED)
      prefs.removeObserver(OPENED, drawAll)
      prefs.removeObserver(FOLDER, drawAll)
    })
  }, { once: true })
  window.addEventListener('unload', () => gone.abort())
}
