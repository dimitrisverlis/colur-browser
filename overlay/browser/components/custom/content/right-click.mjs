/* What opens with the right button of the mouse on a page and on an entry of the list of pages. What
 * people need stands on top, and everything else that Firefox and extensions know behind one last line.
 *
 * Firefox's own list stays, because it knows what can be done where. Most of our entries name the line of
 * Firefox that does the work. They are there only when that line is, press it, and take its place. */

import { nameOf } from './hints.mjs'
import { deeper, entry, head, lineOf, part, xul } from './list.mjs'
import { copy, make, siteOf } from './make.mjs'
import { keep, keepPage, whose } from './page-bar.mjs'
import { PAGE_WORK } from './page-work.mjs'
import { setShape, shapeOf } from './pages.mjs'
import { readAloud } from './player.mjs'
import { SHAPES } from './shapes.mjs'
import { text } from './texts.mjs'
import { say } from './toast.mjs'
import { translateWords } from './translation.mjs'
import { uriOf } from './uri.mjs'

const GLOBE = import.meta.resolve('./icons/globe.svg')
const MOST_WORDS = 90
const MOST_ADDON_LINES = 3

/* ---- What a web page offers under the mouse */

const short = words => {
  const line = words.replace(/\s+/g, ' ').trim()
  return line.length > MOST_WORDS ? `${line.slice(0, MOST_WORDS).trimEnd()}…` : line
}

/** Lets a line of Firefox open its page, which keeps everything that Firefox knows about the link, and gives it a
 * shape. A drawing has to be turned into a picture first, so its page comes a moment later. */
const openAs = shape => line => {
  gBrowser.tabContainer.addEventListener('TabOpen', ({ target }) => setTimeout(setShape, 0, target, shape), { once: true, signal: AbortSignal.timeout(2000) })
  line.doCommand()
}

const words = text.click
const work = id => {
  const { icon, can, press } = PAGE_WORK.find(one => one.id === id)
  return { icon, words: text.work[id], can, press }
}
const pressAndSay = message => line => {
  line.doCommand()
  say(message)
}

/** A small picture of what was pressed, cut out of the page as it is on the screen. */
function pictureUnder({ actor, targetIdentifier }) {
  const canvas = make('canvas', { className: 'click-picture', width: 88, height: 88 })
  const frame = actor.manager
  const draw = async () => {
    const found = await frame.getActor('CustomPage').sendQuery('where', targetIdentifier)
    if (!found) return
    const { left, top, width, height, size } = found
    // As much of the middle as fills the square.
    const side = Math.min(width, height)
    const cut = new DOMRect(left + (width - side) / 2, top + (height - side) / 2, side, side)
    const bitmap = await frame.drawSnapshot(cut, canvas.width / side, 'white')
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    const note = canvas.parentNode?.querySelector('small')
    if (note && size) note.textContent = size.join(' × ')
  }
  draw().catch(() => canvas.remove())
  return canvas
}

function spellingPart({ spellSuggestions }) {
  if (!lineOf('spell-add-to-dictionary')) return null
  const found = [...document.querySelectorAll('#contentAreaContextMenu .spell-suggestion')].slice(0, 4)
  for (const line of found) line.setAttribute('taken', '')
  return part({
    id: 'spelling',
    head: head({ title: spellSuggestions?.length ? text.didYouMean : words.noSuggestions }),
    tiles: found.map(line => ({ icon: 'spell-check', words: line.label, press: () => line.doCommand() })),
    lines: [{ from: 'spell-add-to-dictionary', icon: 'check', words: words.addWord }],
  })
}

function linkPart({ onLink, onPlainTextLink, onMailtoLink, onTelLink, linkURL, linkTextStr }) {
  if (!onLink && !onPlainTextLink) return null
  if (onMailtoLink || onTelLink) {
    const address = decodeURIComponent(linkURL.replace(/^\w+:/, '').split('?')[0])
    return part({
      id: 'link',
      head: head({ title: address }),
      tiles: [
        { icon: onTelLink ? 'phone' : 'mail', words: onTelLink ? words.call : words.write, press: () => gContextMenu.openLinkInCurrent() },
        { from: ['context-copyemail', 'context-copyphone'], icon: 'copy', words: words.copy, press: pressAndSay(words.copied) },
      ],
    })
  }
  const site = siteOf(linkURL)
  const NEW = ['context-openlinkintab', 'context-openlinkincontainertab']
  return part({
    id: 'link',
    // Where a link leads is what people should see before they press it.
    head: head({ image: `page-icon:${linkURL}`, title: short(linkTextStr) || site || linkURL, note: site ? `${words.leadsTo} ${nameOf(Services.io.newURI(linkURL)).owned}` : short(linkURL) }),
    tiles: [
      { from: NEW, icon: 'plus', words: words.openNew },
      { from: NEW, icon: 'picture-in-picture-2', words: words.openWindow, press: openAs('window') },
      { from: NEW, icon: 'columns-2', words: words.openBeside, press: openAs('right') },
    ],
    lines: [
      { from: 'context-openlinkprivate', icon: 'eye-off', words: words.openPrivate },
      { from: 'context-bookmarklink', icon: 'star', words: text.keepPage, press: () => keep({ url: linkURL, title: linkTextStr.trim() || site }, { only: true }) },
      { from: 'context-copylink', icon: 'link', words: text.work.address, press: pressAndSay(text.addressCopied) },
      { from: 'context-savelink', icon: 'download', words: words.saveLink },
    ],
  })
}

function picturePart(clicked) {
  if (!clicked.onImage && !clicked.onCanvas) return null
  return part({
    id: 'picture',
    head: head({ picture: pictureUnder(clicked), title: short(clicked.imageInfo?.imageText ?? '') || words.picture, note: ' ' }),
    tiles: [
      { from: 'context-saveimage', icon: 'download', words: words.save },
      { from: 'context-copyimage-contents', icon: 'copy', words: words.copy, press: pressAndSay(words.pictureCopied) },
      { from: 'context-viewimage', icon: 'maximize-2', words: words.larger, press: openAs('window') },
    ],
    lines: [
      { from: 'context-imagetext', icon: 'scan-text', words: words.wordsInPicture },
      { from: 'context-viewimagedesc', icon: 'info', words: words.describePicture },
    ],
  })
}

function mediaPart(clicked) {
  if (!clicked.onVideo && !clicked.onAudio) return null
  return part({
    id: 'media',
    head: head({ picture: clicked.onVideo ? pictureUnder(clicked) : null, title: clicked.onVideo ? words.video : words.sound }),
    tiles: [
      { from: 'context-media-play', icon: 'play', words: words.play },
      { from: 'context-media-pause', icon: 'pause', words: words.pause },
      { from: 'context-media-mute', icon: 'volume-x', words: words.mute },
      { from: 'context-media-unmute', icon: 'volume-2', words: words.unmute },
      { from: 'context-video-pictureinpicture', icon: 'picture-in-picture-2', words: words.openWindow },
      { from: 'context-video-fullscreen', icon: 'maximize', words: words.whole },
      { from: 'context-leave-dom-fullscreen', icon: 'minimize', words: words.notWhole },
    ],
    lines: [
      { from: 'context-media-loop', icon: 'repeat', words: words.again },
      { from: 'context-video-saveimage', icon: 'camera', words: words.snapshot },
      { from: ['context-savevideo', 'context-saveaudio'], icon: 'download', words: text.click.saveMedia },
    ],
  })
}

function wordsPart({ onTextInput, isTextSelected, selectionInfo }) {
  if (onTextInput || !isTextSelected) return null
  const { fullText } = selectionInfo
  return part({
    id: 'words',
    head: head({ title: `«${short(fullText)}»`, quote: true }),
    tiles: [
      { from: 'context-copy', icon: 'copy', words: words.copy, press: pressAndSay(words.copied) },
      { from: 'context-searchselect', icon: 'search', words: words.search },
      { icon: 'volume-2', words: words.aloud, press: () => readAloud({ words: fullText }) },
      { from: 'context-translate-selection', icon: 'languages', words: words.translate, press: () => translateWords(fullText) },
    ],
    lines: [
      { from: 'context-pdfjs-highlight-selection', icon: 'highlighter', words: words.highlight },
      { from: 'context-pdfjs-comment-selection', icon: 'message-square-text', words: words.note },
      { from: 'context-print-selection', icon: 'printer', words: words.printWords },
    ],
  })
}

function fieldPart({ onTextInput, onPassword, passwordRevealed }) {
  if (!onTextInput) return null
  return part({
    id: 'field',
    tiles: [
      { from: 'context-paste', icon: 'clipboard-paste', words: words.paste },
      { from: 'context-copy', icon: 'copy', words: words.copy },
      { from: 'context-cut', icon: 'scissors', words: words.cut },
      { from: 'context-selectall', icon: 'text-select', words: words.selectAll },
    ],
    lines: [
      onPassword && { from: 'context-reveal-password', icon: passwordRevealed ? 'eye-off' : 'eye', words: passwordRevealed ? text.hidePassword : text.showPassword, checked: false },
      { from: 'fill-login-generated-password', icon: 'key-round', words: words.strongPassword },
      { from: 'context-undo', icon: 'undo-2', words: text.undo },
    ],
  })
}

function pagePart({ inTabBrowser, browser }, { openHere }) {
  if (!inTabBrowser || !lineOf('context-back')) return null
  const tab = gBrowser.getTabForBrowser(browser)
  return part({
    id: 'page',
    head: head({ image: tab.getAttribute('image') || GLOBE, title: tab.label, note: whose(browser) }),
    tiles: [
      { from: 'context-back', icon: 'arrow-left', words: words.back },
      { from: 'context-forward', icon: 'arrow-right', words: words.forward },
      { from: 'context-reload', icon: 'rotate-cw', words: text.reload },
      { from: 'context-stop', icon: 'x', words: words.stop },
      { from: 'context-bookmarkpage', icon: 'star', words: words.keep, press: () => keepPage(tab), checked: document.getElementById('page-star').ariaPressed === 'true' },
    ],
    lines: [
      ...['aloud', 'reading', 'whole', 'translate', 'find', 'print', 'picture'].map(work),
      { icon: 'sliders-horizontal', words: `${text.here}…`, press: openHere },
    ],
  })
}

/** Firefox looks for saved passwords while the list is open already. Each of them becomes a line of ours. */
function followPasswords(field, signal) {
  const found = document.getElementById('fill-login-popup')
  const show = () => {
    const lines = [...found.querySelectorAll('.context-login-item:not([taken])')]
    if (!lines.length || !field) return
    document.getElementById('fill-login').setAttribute('taken', '')
    const entries = lines.map(line => {
      line.setAttribute('taken', '')
      return entry('click-line', { icon: 'key-round', words: `${words.signInAs} ${line.label}`, press: () => line.doCommand() })
    })
    field.querySelector('.click-tiles').before(...entries)
  }
  const watcher = new MutationObserver(show)
  watcher.observe(found, { childList: true })
  signal.addEventListener('abort', () => watcher.disconnect())
  show()
}

/* ---- The list of a page at the side */

const pageLine = (id, icon, name, more = {}) => ({ from: id, icon, words: name, ...more })

function tabParts() {
  const { contextTab: tab, contextTabs: tabs } = TabContextMenu
  const isOne = tabs.length === 1
  const browser = tab.linkedBrowser
  const makesSound = tab.soundPlaying || tab.muted
  const address = uriOf(browser).displaySpec
  return [
    part({
      id: 'page',
      head: head({ image: tab.getAttribute('image') || GLOBE, title: isOne ? tab.label : `${tabs.length} ${words.pages}`, note: isOne ? whose(browser) : null }),
      tiles: isOne
        ? SHAPES.filter(({ id }) => id !== shapeOf(tab)).map(({ id, icon }) => ({ icon, words: words.shapes[id], press: () => setShape(tab, id) }))
        : [],
      lines: [
        pageLine(['context_reloadTab', 'context_reloadSelectedTabs'], 'rotate-cw', text.reload),
        makesSound && pageLine(['context_toggleMuteTab', 'context_toggleMuteSelectedTabs'], tab.muted ? 'volume-2' : 'volume-x', tab.muted ? words.unmute : words.mute),
        pageLine(['context_pinTab', 'context_pinSelectedTabs'], 'pin', words.pin),
        pageLine(['context_unpinTab', 'context_unpinSelectedTabs'], 'pin-off', words.unpin),
        pageLine(['context_duplicateTab', 'context_duplicateTabs'], 'copy-plus', words.twice),
        isOne && pageLine('context_bookmarkTab', 'star', text.keepPage, { press: () => keepPage(tab, { only: true }) }),
        isOne && /^https?:/.test(address) && {
          icon: 'link',
          words: text.work.address,
          press() {
            copy(address)
            say(text.addressCopied)
          },
        },
      ],
    }),
    part({
      id: 'close',
      lines: [
        pageLine('context_closeTab', 'x', isOne ? text.close : words.closeThese, { keys: isOne && tab.selected ? 'Ctrl W' : null }),
        gBrowser.visibleTabs.length > tabs.length && { icon: 'list-x', words: words.closeOthers, press: () => gBrowser.removeAllTabsBut(tab, { isUserTriggered: true }) },
        SessionStore.getLastClosedTabCount(window) > 0 && pageLine('context_undoCloseTab', 'undo-2', text.reopen, { keys: 'Ctrl Shift T' }),
      ],
    }),
  ]
}

/* ---- */

const isLeft = line => !line.hidden && !line.hasAttribute('taken') && line.localName !== 'menuseparator'

/** What our entries stand for does not appear again, and no line separates nothing from something. */
function tidy(list) {
  let last = null
  let isOpen = false
  for (const line of list.children) {
    if (line.localName === 'menugroup') line.toggleAttribute('taken', ![...line.children].some(isLeft))
    if (line.localName === 'menuseparator') {
      line.toggleAttribute('taken', !isOpen)
      if (isOpen) last = line
      isOpen = false
    } else if (isLeft(line)) isOpen = true
  }
  if (!isOpen) last?.setAttribute('taken', '')
  return isOpen || Boolean(last)
}

/** Takes one of Firefox's lists over. `parts` says what stands in it each time that it opens. */
function takeOver(popup, parts) {
  const list = xul('menupopup')
  const more = deeper('click-more', { icon: 'ellipsis', words: words.more }, list)
  // An extension that brings a list of its own puts it after this one.
  const [first] = popup.querySelectorAll(':scope > #context-sep-navigation')
  list.append(...[...popup.children].filter(line => line !== first))
  popup.append(more)
  popup.classList.add('click-list')

  let shown = null
  const clear = () => {
    shown?.abort()
    shown = null
    for (const line of popup.querySelectorAll('[taken]')) line.removeAttribute('taken')
    for (const own of popup.querySelectorAll('.click-part, .click-addons')) own.remove()
  }

  // After Firefox and the extensions are done with it: they listen on the list itself.
  document.addEventListener('popupshowing', event => {
    if (event.target !== popup || event.defaultPrevented) return
    clear()
    shown = new AbortController()
    more.hidden = false
    const added = [...popup.children].filter(line => line !== more && line !== first)
    const own = parts(shown.signal).filter(Boolean)
    more.before(...own)

    const lines = added.filter(line => line.localName !== 'menuseparator')
    if (lines.length > MOST_ADDON_LINES) {
      const all = deeper('click-addons', { icon: 'puzzle', words: words.fromAddons })
      all.menupopup.append(...lines)
      more.before(all)
    } else more.before(...lines)
    for (const line of added) if (line.localName === 'menuseparator') line.setAttribute('taken', '')

    const isEasy = document.documentElement.hasAttribute('easy')
    more.toggleAttribute('taken', !tidy(list) || (isEasy && own.length > 0))
  })
  popup.addEventListener('popuphidden', event => {
    if (event.target === popup) clear()
  })
}

export function buildRightClick(open) {
  takeOver(document.getElementById('contentAreaContextMenu'), signal => {
    const clicked = gContextMenu
    const field = fieldPart(clicked)
    followPasswords(field, signal)
    const pressed = [spellingPart(clicked), field, wordsPart(clicked), linkPart(clicked), picturePart(clicked), mediaPart(clicked)]
    return pressed.some(Boolean) ? pressed : [pagePart(clicked, open)]
  })
  takeOver(document.getElementById('tabContextMenu'), tabParts)
}
