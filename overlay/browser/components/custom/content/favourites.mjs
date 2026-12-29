/* The window with the favourites: folders that open in place, a search through all of them, and what can be done with each
 * one. One of these folders stands beside the address all the time (favourites-bar.mjs). */

import { deeper, entry, head, openList, part, xul } from './list.mjs'
import { icon, make, pictureButton, siteOf, wordButton } from './make.mjs'
import { movingWords, openMoving } from './moving.mjs'
import { canBeKept, isOnItsWay } from './page-bar.mjs'
import { takeIn } from './places.mjs'
import { pressOnce } from './setting-rows.mjs'
import { isDelete, isMac } from './shown-keys.mjs'
import { language, text } from './texts.mjs'
import { say } from './toast.mjs'
import { uriOf } from './uri.mjs'
import { matches } from './words.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  changeKept: 'resource://custom/kept.sys.mjs',
  everythingKept: 'resource://custom/kept.sys.mjs',
  followKept: 'resource://custom/kept.sys.mjs',
  followPictures: 'resource://custom/kept.sys.mjs',
  pagesIn: 'resource://custom/kept.sys.mjs',
  PlacesUtils: 'resource://gre/modules/PlacesUtils.sys.mjs',
  takeOut: 'resource://custom/kept.sys.mjs',
})

const WORDS = {
  el: {
    bar: 'Γραμμή αγαπημένων',
    phone: 'Από το κινητό',
    where: 'Σε ποιον φάκελο είστε',
    newFolder: 'Νέος φάκελος',
    more: 'Τι θέλετε να κάνετε',
    pages: ['σελίδα', 'σελίδες'],
    none: 'χωρίς σελίδες',
    emptyFolder: 'Ο φάκελος είναι άδειος',
    emptyFolderHint: 'Σύρετε εδώ μια σελίδα, ή πατήστε «Μετακίνηση σε» στις τρεις τελείες της.',
    openAll: count => `Άνοιγμα όλων (${count})`,
    openNew: 'Σε νέα σελίδα',
    rename: 'Αλλαγή ονόματος',
    move: 'Μετακίνηση σε',
    top: 'Έξω από φακέλους',
    remove: 'Διαγραφή',
    removed: name => `Διαγράφηκε: ${name}`,
    moved: (name, folder) => `Μετακινήθηκε στον φάκελο «${folder}»: ${name}`,
    toBar: name => `Μετακινήθηκε στη γραμμή αγαπημένων: ${name}`,
    out: name => `Βγήκε από τον φάκελο: ${name}`,
    placed: name => `Άλλαξε θέση: ${name}`,
    named: name => `Νέο όνομα: ${name}`,
    made: name => `Νέος φάκελος: ${name}`,
    thereIsMore: 'Υπάρχουν κι άλλα. Γράψτε λίγα γράμματα ακόμη.',
    showBar: 'Να φαίνεται σε κάθε σελίδα',
    hideBar: 'Να μη φαίνεται σε κάθε σελίδα',
    newName: 'Νέο όνομα',
  },
  en: {
    bar: 'Favourites bar',
    phone: 'From the phone',
    where: 'Which folder you are in',
    newFolder: 'New folder',
    more: 'What to do with it',
    pages: ['page', 'pages'],
    none: 'no pages',
    emptyFolder: 'This folder is empty',
    emptyFolderHint: 'Drag a page here, or press “Move to” behind its three dots.',
    openAll: count => `Open all (${count})`,
    openNew: 'In a new page',
    rename: 'Change the name',
    move: 'Move to',
    top: 'Outside of folders',
    remove: 'Delete',
    removed: name => `Deleted: ${name}`,
    moved: (name, folder) => `Moved to “${folder}”: ${name}`,
    toBar: name => `Moved to the favourites bar: ${name}`,
    out: name => `Taken out of its folder: ${name}`,
    placed: name => `Moved: ${name}`,
    named: name => `New name: ${name}`,
    made: name => `New folder: ${name}`,
    thereIsMore: 'There are more. Write a few more letters.',
    showBar: 'Show it on every page',
    hideBar: 'Do not show it on every page',
    newName: 'New name',
  },
}
export const words = WORDS[language]

const { prefs } = Services
export const BAR = 'custom.favourites.bar'
/** What a favourite is called while it is being dragged, and what the engine calls a page that is pulled out of its list. */
export const DRAGGED = 'application/x-custom-favourite'
const PULLED = 'application/x-moz-tabbrowser-tab'
/** Opening more than so many pages at once would only be a mistake. */
const MOST_AT_ONCE = 20
/** So many are shown while somebody is still writing what they look for. */
const MOST_FOUND = 300

const roots = () => {
  const { toolbarGuid: bar, mobileGuid: phone, unfiledGuid: other, menuGuid: menu } = lazy.PlacesUtils.bookmarks
  return { bar, phone, other, menu }
}

/** What a folder is called. Two of them are always there and have no name of their own. */
export function nameOf(one) {
  const { bar, phone, other, menu } = roots()
  return { [bar]: words.bar, [phone]: words.phone, [other]: words.top, [menu]: words.top }[one.guid] ?? (one.title || siteOf(one.address) || one.address)
}

/** One of the folders that are always there. It keeps its name and its place. */
const isRoot = ({ guid }) => Object.values(roots()).includes(guid)

const number = new Intl.NumberFormat(language)
const howMany = folder => {
  const count = lazy.pagesIn(folder).length
  return count ? `${number.format(count)} ${words.pages[count === 1 ? 0 : 1]}` : words.none
}

export const pictureOf = address => `page-icon:${address}`

/** What stands beside the mouse: the address, but not the thousands of letters of a small program, nor a name and a password
 * that somebody has written into it. */
export function hintOf({ address }) {
  if (address.startsWith('javascript:')) return ''
  try {
    const { displaySpec } = Services.io.createExposableURI(Services.io.newURI(address))
    return displaySpec.length > 120 ? `${displaySpec.slice(0, 120)}…` : displaySpec
  } catch {
    return ''
  }
}

/** Where somebody wants it who pressed it like this: in place of this page, or behind it with Ctrl or the middle button, as
 * with a link in a page. */
export function whereOf(event) {
  const where = BrowserUtils.whereToOpenLink(event)
  return { tab: 'tabshifted', tabshifted: 'tab' }[where] ?? where
}

/** Opens a favourite. A small program that somebody keeps as one works on the page in front. */
export function openKept({ address }, where) {
  const isProgram = address.startsWith('javascript:')
  openTrustedLinkIn(address, isProgram ? 'current' : where, isProgram ? { allowPopups: true, allowInheritPrincipal: true } : {})
}

/** The pages in a folder that can be opened together. A small program would only work on the page in front. */
const openable = folder => lazy.pagesIn(folder).filter(({ address }) => !address.startsWith('javascript:'))
function openAll(folder) {
  for (const { address } of openable(folder)) openTrustedLinkIn(address, 'tabshifted')
}

/* ---- Changes, each with one press to take it back */

async function removeKept(one) {
  const undo = await lazy.takeOut([one.guid])
  // A second press can come before the first one has done its work.
  if (undo) say(words.removed(nameOf(one)), { undo, picture: 'trash-2' })
}

/** Where it is now, in words. */
function placeOf(one, folder) {
  const { bar, other, menu } = roots()
  if (folder.guid === one.parent) return words.placed(nameOf(one))
  if (folder.guid === bar) return words.toBar(nameOf(one))
  return folder.guid === other || folder.guid === menu ? words.out(nameOf(one)) : words.moved(nameOf(one), nameOf(folder))
}

async function moveKept(one, folder, index) {
  if (folder.guid === one.parent && index === one.index) return
  const undo = await lazy.changeKept(one.guid, { parent: folder.guid, index })
  say(placeOf(one, folder), { undo, picture: 'folder-input' })
}

/** All folders as lines of a list, each a little further in than the one it lies in. */
function foldersFor(all, one) {
  const { bar, phone, other } = roots()
  const list = xul('menupopup')
  const add = (folder, depth) => {
    // Nothing can go into itself, and it is already where it is.
    if (folder.guid === one.guid) return
    const line = entry('click-line', { icon: 'folder', words: nameOf(folder), disabled: folder.guid === one.parent, press: () => moveKept(one, folder) })
    line.style.setProperty('--depth', depth)
    list.append(line)
    for (const child of folder.children) if (child.isFolder) add(child, folder.guid === other ? depth : depth + 1)
  }
  for (const guid of [other, bar, phone]) if (guid !== phone || all.get(phone).children.length) add(all.get(guid), 0)
  return list
}

/** The list that opens for a favourite or a folder, in the window and wherever they stand. `more` are lines that make sense only there. */
export function openListFor(event, one, all, { rename, more = [] } = {}) {
  const { bar } = roots()
  const count = one.isFolder ? openable(one).length : 0
  const isShown = prefs.getBoolPref(BAR, false)
  const own = !isRoot(one)
  openList(
    event,
    [
      part({
        id: 'kept',
        head: head(one.isFolder ? { picture: icon('folder'), title: nameOf(one), note: howMany(one) } : { image: pictureOf(one.address), title: nameOf(one), note: siteOf(one.address) }),
        lines: [
          one.isFolder
            ? { icon: 'copy-plus', words: words.openAll(number.format(count)), can: () => count > 0 && count <= MOST_AT_ONCE, press: () => openAll(one) }
            : { icon: 'plus', words: words.openNew, press: () => openKept(one, 'tab') },
          ...more,
          one.guid === bar && { icon: 'panel-top', words: isShown ? words.hideBar : words.showBar, press: () => prefs.setBoolPref(BAR, !isShown) },
          own && rename && { icon: 'pencil', words: words.rename, press: rename },
          own && { icon: 'trash-2', words: words.remove, press: () => removeKept(one) },
        ],
      }),
    ],
    list => {
      if (!own) return
      const lines = list.querySelectorAll('.click-line')
      lines[lines.length - 1].before(deeper('click-line', { icon: 'folder-input', words: words.move }, foldersFor(all, one)))
    },
  )
}

/* ---- Dragging. The bar can take them too. */

export function dragKept(event, one) {
  const { dataTransfer } = event
  dataTransfer.effectAllowed = 'copyMove'
  dataTransfer.setData(DRAGGED, one.guid)
  if (one.isFolder) return
  dataTransfer.setData('text/x-moz-url', `${one.address}\n${nameOf(one)}`)
  dataTransfer.setData('text/plain', one.address)
}

/** Whether `one` may go into this folder: not into itself, and not into what lies in it. */
function mayGo(all, one, folder) {
  for (let at = folder; at; at = all.get(at.parent)) if (at.guid === one.guid) return false
  return true
}

/** The address of an open page, also of one that has not arrived yet, or nothing when it cannot be kept. */
function addressOf(browser) {
  if (canBeKept(browser)) return uriOf(browser).spec
  return /^https?:/.test(browser.userTypedValue ?? '') ? browser.userTypedValue : null
}

/** The pages that somebody pulls out of the list now, in the order in which they stand there. The one under the mouse comes first from the engine. */
export const pulledIn = ({ dataTransfer }) =>
  Array.from({ length: dataTransfer.mozItemCount }, (_, at) => dataTransfer.mozGetDataAt(PULLED, at))
    .filter(tab => tab?.matches?.('.tabbrowser-tab'))
    .sort((a, b) => a._tPos - b._tPos)

/** Keeps pages of the list in a folder. They stay open. `place(tab, one)` hears which favourite each of them is now. */
export async function keepPulled(tabs, folder, index, place = () => {}) {
  const { bookmarks } = lazy.PlacesUtils
  const kept = []
  let late = 0
  for (const tab of tabs) {
    const { linkedBrowser: browser, label: title } = tab
    const url = addressOf(browser)
    if (!url) {
      if (isOnItsWay(tab)) late++
      continue
    }
    kept.push(await bookmarks.insert({ parentGuid: folder.guid, url, title, index: index === undefined ? bookmarks.DEFAULT_INDEX : index + kept.length }))
    place(tab, { guid: kept.at(-1).guid, address: url })
    // Somebody may have taken it off the home page once.
    takeIn(url)
  }
  const refused = tabs.length - kept.length - late
  const sentences = [kept.length && (kept.length > 1 ? text.pagesKept : text.pageKept), refused && text.pagesRefused(refused, tabs.length), late && text.pagesNotYet(late, tabs.length)]
  say(sentences.filter(Boolean).join('  ·  '), kept.length ? { undo: () => bookmarks.remove(kept.map(({ guid }) => ({ guid }))) } : { picture: 'info' })
}

/** Puts what was dragged into a folder, before the place `index` or at the end. */
export async function dropKept(event, all, folder, index) {
  const { dataTransfer } = event
  if (isPulled(event)) {
    await keepPulled(pulledIn(event), folder, index)
    return
  }
  const one = all.get(dataTransfer.getData(DRAGGED))
  if (one) {
    if (isRoot(one) || !mayGo(all, one, folder)) return
    // Behind its old place everything moves up by one when it leaves.
    const isLater = one.parent === folder.guid && index > one.index
    await moveKept(one, folder, isLater ? index - 1 : index)
    return
  }
  // A link from a page. It may lead only where every page may lead.
  const [address, title] = dataTransfer.getData('text/x-moz-url').split('\n')
  if (!/^https?:/.test(address)) {
    say(text.pagesRefused(1, 1), { picture: 'info' })
    return
  }
  const { bookmarks } = lazy.PlacesUtils
  const { guid } = await bookmarks.insert({ parentGuid: folder.guid, url: address, title: title || siteOf(address), index: index ?? bookmarks.DEFAULT_INDEX })
  say(text.pageKept, { undo: () => bookmarks.remove(guid) })
}

/** Whether this is a page out of the list. When nobody takes one, the engine makes a window of it, so it has to be taken
 * wherever it is let go here. */
export const isPulled = ({ dataTransfer }) => dataTransfer.types.includes(PULLED)

/** For whatever lies over this place: whether it can be kept here. A page stays in its list as well. */
export function mayDrop(event) {
  const { dataTransfer } = event
  if (isPulled(event)) dataTransfer.dropEffect = 'copy'
  return [PULLED, DRAGGED, 'text/x-moz-url'].some(type => dataTransfer.types.includes(type))
}

/** The engine draws a small picture only once. When a page gets another one, the images in `place` ask for it anew. */
export const renewPictures = (place, signal) =>
  lazy.followPictures(address => {
    for (const image of place.querySelectorAll(`img[src="${CSS.escape(pictureOf(address))}"]`)) image.src = pictureOf(address)
  }, signal)

/* ---- The window */

export function fillFavourites(win) {
  const { body, closed } = win
  const { signal } = closed
  let all = new Map()
  /** The folder that is open, or nothing at the top. */
  let open = null
  /** The one whose name is being written. Until that is done the list stays as it is. */
  let renaming = null
  /** While the mouse is down the list stays as it is too. A press that began on one line has to end on the same one. */
  let isHeld = false
  let isLate = false

  const search = make('input', { type: 'text', placeholder: text.searchBookmarks, 'aria-label': text.searchBookmarks, autofocus: true })
  const way = make('nav', { className: 'kept-way', 'aria-label': words.where })
  const list = make('ul', { className: 'glass-list' })
  body.append(make('label', { className: 'glass-search' }, icon('search'), search), way, list)

  /** At the top stand the two folders that are always there, the person's own, and then the pages, the newest first. */
  function atTop() {
    const { bar, phone, other, menu } = roots()
    const own = [other, menu].flatMap(guid => all.get(guid)?.children ?? [])
    const always = [bar, phone].map(guid => all.get(guid)).filter(folder => folder?.children.length)
    return [...always, ...own.filter(({ isFolder }) => isFolder), ...own.filter(({ isFolder }) => !isFolder).sort((a, b) => b.added - a.added)]
  }

  /** The folder that is open, and all those in which it lies. What lies in no folder is at the top. */
  function wayTo(one) {
    const { other, menu } = roots()
    return one && one.guid !== other && one.guid !== menu ? [...wayTo(all.get(one.parent)), one] : []
  }

  const lineOf = guid => list.querySelector(`[data-guid="${guid}"] .kept-main`)

  /** Whoever comes back out of a folder sees that one again. With `focus` the keyboard goes along: to that folder, or to the first
   * line. */
  function goTo(folder, focus = false) {
    const before = open
    open = folder?.guid ?? null
    search.value = ''
    show()
    list.scrollTop = 0
    const line = lineOf(before)
    line?.closest('li').scrollIntoView({ block: 'center' })
    if (focus) (line ?? list.querySelector('.kept-main') ?? search).focus()
  }

  let shownWay
  function showWay() {
    const { other } = roots()
    const folders = wayTo(all.get(open))
    way.hidden = Boolean(search.value.trim())
    // As long as it leads to the same place it stays as it is, with the keyboard.
    const key = JSON.stringify(folders.map(one => [one.guid, nameOf(one)]))
    if (shownWay === key) return
    shownWay = key
    const step = (label, folder, isLast) =>
      make(
        'button',
        {
          type: 'button',
          className: 'kept-step',
          'aria-current': isLast ? 'true' : undefined,
          dataset: { guid: folder?.guid ?? other },
          on: { click: ({ detail }) => goTo(folder, detail === 0) },
        },
        folder ? null : icon('star'),
        make('span', {}, label),
      )
    way.replaceChildren(
      make(
        'div',
        {},
        step(text.bookmarks, null, !folders.length),
        ...folders.flatMap((folder, at) => [icon('chevron-right'), step(nameOf(folder), folder, at === folders.length - 1)]),
      ),
      // The field for its name takes the keyboard, and the second half of a double press may not take it away again. But a single
      // press ends whatever name is being written.
      pictureButton('folder-plus', words.newFolder, addFolder, { on: { mousedown: event => event.detail > 1 && event.preventDefault() } }),
    )
  }

  async function addFolder() {
    const { bookmarks } = lazy.PlacesUtils
    const { guid } = await bookmarks.insert({ type: bookmarks.TYPE_FOLDER, parentGuid: open ?? bookmarks.unfiledGuid, title: words.newFolder, index: 0 })
    await look()
    rename(all.get(guid), { isNew: true })
  }

  /** The name turns into a field. Enter keeps it, and so does whoever goes on with something else. Escape leaves it as it was. */
  function rename(one, { isNew = false } = {}) {
    const row = list.querySelector(`[data-guid="${one.guid}"]`)
    if (!row) return
    const field = make('input', { type: 'text', className: 'kept-name', 'aria-label': words.newName })
    field.value = one.title
    renaming = one.guid
    // In something that can be dragged the mouse marks no letters.
    row.setAttribute('draggable', 'false')
    const main = row.querySelector('.kept-main')
    main.hidden = true
    main.after(field)
    field.select()
    field.focus()
    const written = new AbortController()
    async function finish(isKept, isDone) {
      if (written.signal.aborted) return
      written.abort()
      renaming = null
      const title = field.value.trim()
      const isChanged = isKept && title && title !== one.title
      if (isChanged) main.querySelector('.glass-title').textContent = title
      main.hidden = false
      row.setAttribute('draggable', 'true')
      field.remove()
      if (isDone) main.focus()
      const undo = isChanged && (await lazy.changeKept(one.guid, { title }))
      if (isNew) say(words.made(isChanged ? title : one.title), { undo: () => lazy.PlacesUtils.bookmarks.remove(one.guid), picture: 'folder-plus' })
      else if (undo) say(words.named(title), { undo, picture: 'pencil' })
      await look()
    }
    field.addEventListener('keydown', event => {
      if (event.key !== 'Enter' && event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      if (!event.repeat) finish(event.key === 'Enter', true)
    })
    // Whoever goes elsewhere keeps the keyboard there. When the whole window goes the field hears nothing of that.
    field.addEventListener('blur', () => finish(true, false))
    signal.addEventListener('abort', () => finish(true, false), { signal: written.signal })
  }

  function row(one, isFound) {
    const press = event => {
      if (event.type === 'auxclick' && event.button !== 1) return
      if (one.isFolder) {
        goTo(one, event.detail === 0)
        return
      }
      const where = whereOf(event)
      openKept(one, where)
      if (where === 'current') win.close()
    }
    const { other, menu: loose } = roots()
    const inFolder = isFound && one.parent !== other && one.parent !== loose ? nameOf(all.get(one.parent)) : ''
    const note = one.isFolder ? howMany(one) : [siteOf(one.address), inFolder].filter(Boolean).join('  ·  ')
    // In the field for a name the right button has the engine's list for words.
    const menu = event => event.target.localName === 'input' || openListFor(event, one, all, { rename: () => rename(one) })
    return make(
      'li',
      { className: 'glass-row', draggable: 'true', dataset: { guid: one.guid }, on: { contextmenu: menu, dragstart: event => dragKept(event, one) } },
      make(
        'button',
        { type: 'button', className: 'glass-page kept-main', title: one.isFolder ? undefined : hintOf(one), on: { click: press, auxclick: press } },
        one.isFolder ? icon('folder') : make('img', { src: pictureOf(one.address), alt: '', width: 20, height: 20, loading: 'lazy' }),
        make('span', { className: 'glass-title' }, nameOf(one)),
        make('span', { className: 'glass-note' }, note),
      ),
      pictureButton('ellipsis', words.more, menu),
    )
  }

  const nothing = (picture, title, hint, ...more) => make('li', { className: 'glass-empty' }, icon(picture), make('strong', {}, title), make('p', {}, hint), ...more)

  function show() {
    if (renaming || signal.aborted) return
    isLate = isHeld
    if (isLate) return
    if (open && !all.has(open)) open = null
    const wanted = search.value.trim()
    const everyone = wanted ? [...all.values()].filter(one => !isRoot(one) && matches(wanted, `${one.title} ${one.address}`)) : open ? all.get(open).children : atTop()
    // Each letter makes these lines anew.
    const found = wanted ? everyone.slice(0, MOST_FOUND) : everyone
    // Whoever has the keyboard in the list keeps it there: on the same one, or on the next one when that has gone.
    const line = list.contains(document.activeElement) ? document.activeElement.closest('[data-guid]') : null
    const at = line && [...list.children].indexOf(line)
    const { scrollTop } = list
    list.replaceChildren(...found.map(one => row(one, Boolean(wanted))), ...(found.length < everyone.length ? [make('li', { className: 'kept-rest' }, words.thereIsMore)] : []))
    list.scrollTop = scrollTop
    if (line) (lineOf(line.dataset.guid) ?? list.children[Math.min(at, found.length - 1)]?.querySelector('.kept-main') ?? search).focus({ preventScroll: true })
    showWay()
    if (found.length) return
    list.append(
      wanted
        ? nothing('search', text.nothingFound, text.nothingFoundHint)
        : open
          ? nothing('folder-open', words.emptyFolder, words.emptyFolderHint)
          : nothing('star', text.noBookmarks, text.noBookmarksHint, wordButton(movingWords.title, openMoving)),
    )
  }

  async function look() {
    all = await lazy.everythingKept()
    show()
  }

  /* ---- The keyboard */

  search.addEventListener('input', show)
  body.addEventListener('keydown', event => {
    const { key, target } = event
    if (target.className === 'kept-name') return
    const rows = [...list.querySelectorAll('.kept-main')]
    if (key === 'Enter' && target === search && search.value.trim()) {
      event.preventDefault()
      if (!event.repeat) rows[0]?.click()
      return
    }
    const at = rows.indexOf(target)
    // Up to the folder around this one, as in the windows for files of each system.
    const isUp = isMac ? key === 'ArrowUp' && event.metaKey : key === 'Backspace'
    const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: rows.length - 1 }[key]
    if (!isUp && next !== undefined && (at >= 0 || (target === search && key === 'ArrowDown'))) {
      event.preventDefault()
      ;(rows[next] ?? (next < 0 ? search : null))?.focus()
      return
    }
    const one = at >= 0 && all.get(rows[at].parentNode.dataset.guid)
    if (isUp && one && open) goTo(wayTo(all.get(open)).at(-2), true)
    if (key === 'F2' && one && !isRoot(one)) rename(one)
    // The next line gets the keyboard, and a key that is held down would take one after the other.
    if (isDelete(event) && !event.repeat && one && !isRoot(one)) removeKept(one)
  })
  // A folder opens in the place where it was pressed, and many people press twice.
  pressOnce(body, signal)

  /* ---- The mouse */

  const letGo = () => {
    isHeld = false
    if (isLate) show()
  }
  body.addEventListener('pointerdown', () => (isHeld = true), { capture: true, signal })
  // The press itself comes right after this.
  body.addEventListener('click', () => (isHeld = false), { capture: true, signal })
  for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, () => setTimeout(letGo), { capture: true, signal })

  /* ---- Dragging: onto a folder, or between two in a folder that is open. At the top the order is not the person's. */

  const landing = event => {
    const target = event.target.closest('li[data-guid], .kept-step')
    const one = target && all.get(target.dataset.guid)
    if (!one) return open ? { folder: all.get(open) } : { folder: all.get(roots().other) }
    if (target.localName !== 'li') return { target, how: 'into', folder: one }
    const { top, height } = target.getBoundingClientRect()
    const part = (event.clientY - top) / height
    if (one.isFolder && (!open || (part > 0.25 && part < 0.75))) return { target, how: 'into', folder: one }
    if (!open || search.value.trim()) return isPulled(event) ? { folder: all.get(open ?? roots().other) } : null
    return part < 0.5 ? { target, how: 'before', folder: all.get(open), index: one.index } : { target, how: 'after', folder: all.get(open), index: one.index + 1 }
  }
  const mark = place => {
    for (const marked of body.querySelectorAll('[drop]')) marked.removeAttribute('drop')
    place?.target?.setAttribute('drop', place.how)
  }
  body.addEventListener('dragover', event => {
    if (!mayDrop(event)) return
    const place = landing(event)
    mark(place)
    if (place) event.preventDefault()
  })
  body.addEventListener('dragleave', event => body.contains(event.relatedTarget) || mark())
  body.addEventListener('dragend', () => mark())
  body.addEventListener('drop', event => {
    const place = mayDrop(event) && landing(event)
    mark()
    if (!place) return
    event.preventDefault()
    dropKept(event, all, place.folder, place.index)
  })

  lazy.followKept(look, signal, window)
  renewPictures(list, signal)
  look()
}
