/* The window for printing. The engine's print.js finds the printers, draws the sheets and prints. From us come the title
 * bar around it all, the words (print-words.mjs), a few choices in the place of each of its lists (print-choices.mjs), and
 * advice when something looks like a mistake (print-pages.mjs, print-printers.mjs). */

import { icon, iconTile, make, pictureButton } from './make.mjs'
import { buildChoices } from './print-choices.mjs'
import { all, box, byId, outside, page, PDF, printers, sayOnEmptySheet, sheets, work } from './print-engine.mjs'
import { buildPages, showPages } from './print-pages.mjs'
import { describePrinter, followPrinters, isOnPaper, LAST } from './print-printers.mjs'
import { language, words } from './print-words.mjs'

const { prefs } = Services
const stack = box?.closest('.dialogStack')

/* ---- The words and pictures of what stands in the page already */

function fill() {
  document.documentElement.lang = language
  document.title = words.title
  for (const element of all('[data-about]')) {
    const { about, icon: picture } = element.dataset
    const hint = make('span', { className: 'set-hint', id: `${about}-note` }, words[`${about}Hint`] ?? '')
    element.append(iconTile(picture), make('span', { className: 'set-words' }, make('strong', {}, words[about]), hint))
  }
  for (const element of all('[data-word]')) element.textContent = words[element.dataset.word]
  for (const element of all('[data-name]')) element.ariaLabel = words[element.dataset.name]
  for (const element of all('[data-hint]')) element.placeholder = words[element.dataset.hint]
  for (const element of all('.glass-icon[data-icon]')) element.replaceWith(icon(element.dataset.icon))
  for (const button of all('button[data-icon]')) {
    button.title = button.ariaLabel
    button.append(icon(button.dataset.icon))
  }
  // «Open» alone says little to somebody who only hears it.
  for (const button of all('button[data-for]')) button.ariaLabel = `${button.textContent}: ${words[button.dataset.for]}`
}

/* ---- The title bar, and the glass behind the sheets */

function buildFrame() {
  // The engine listens to its own button only after it has found the printers. This one works from the beginning.
  const close = pictureButton('x', words.close, () => work.cancelPrint(), { className: 'glass-control glass-close' })
  box.classList.add('own')
  box.prepend(make('header', { className: 'glass-bar' }, icon('printer'), make('h2', {}, words.title, make('span', {}, page?.contentTitle ?? '')), close))
  document.documentElement.toggleAttribute('solid', outside.document.documentElement.hasAttribute('solid'))
  sayOnEmptySheet(words.preparing)

  // The blue line of a window that has the keyboard. Styles alone cannot see it, because the keyboard is in a page inside.
  const alive = new AbortController()
  window.addEventListener('unload', () => alive.abort())
  const showUse = () => box.toggleAttribute('active', box.contains(outside.document.activeElement))
  for (const [place, type] of [[window, 'focus'], [outside.document, 'focusin'], [outside.document, 'focusout']]) {
    place.addEventListener(type, () => setTimeout(showUse), { capture: true, signal: alive.signal })
  }

  // The engine draws each kind of sheets in a page of its own, and only later.
  const { stack: drawings, paginator } = sheets
  paginator.hidden = true
  const letThrough = () => drawings.querySelectorAll('.printPreviewBrowser:not([transparent])').forEach(browser => browser.setAttribute('transparent', 'true'))
  new MutationObserver(letThrough).observe(drawings, { childList: true })
  letThrough()
}

/** In a small window the sheets are small. This gives them all the room for a while. */
function buildLarger() {
  const larger = make('button', { type: 'button', id: 'larger', className: 'toolbarButton', title: words.larger, 'aria-label': words.larger, 'aria-pressed': 'false' })
  const enlarge = isLarge => {
    box.toggleAttribute('large', isLarge)
    larger.ariaPressed = String(isLarge)
  }
  larger.addEventListener('click', () => enlarge(!box.hasAttribute('large')))
  box.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !box.hasAttribute('large')) return
    event.preventDefault()
    enlarge(false)
  })
  sheets.paginator.shadowRoot.querySelector('.container').append(larger)
}

/** News pages load themselves anew every few minutes, and that would take this window away. The sheets are a copy of the
 * page, so they stay right. */
function outliveReloads() {
  const cards = page && outside.PrintUtils.getTabDialogBox(page).getTabDialogManager().dialogs
  const card = cards?.find(({ _box }) => _box === box)
  if (card) card._keepOpenSameOriginNav = true
}

/** Some pages open a small window only to be printed. There is no room for this one in it, so it is larger for as long as
 * this takes. */
function makeRoom() {
  const { outerWidth: width, outerHeight: height, screenX: x, screenY: y, screen, windowState, STATE_NORMAL } = outside
  const isSmallWindow = outside.document.documentElement.getAttribute('chromehidden')?.includes('toolbar')
  if (!isSmallWindow || windowState !== STATE_NORMAL) return
  const { availLeft, availTop, availWidth, availHeight } = screen
  const [w, h] = [Math.min(Math.max(width, 960), availWidth), Math.min(Math.max(height, 720), availHeight)]
  if (w === width && h === height) return
  outside.moveTo(Math.max(availLeft, Math.min(x, availLeft + availWidth - w)), Math.max(availTop, Math.min(y, availTop + availHeight - h)))
  outside.resizeTo(w, h)
  window.addEventListener('unload', () => {
    if (outside.closed) return
    outside.resizeTo(width, height)
    outside.moveTo(x, y)
  })
}

/* ---- Printing, and what became of it. The browser window says that, because this one is gone by then (printed.mjs). */

const sayOutside = detail => outside.dispatchEvent(new outside.CustomEvent('printed', { detail }))

/** What a PDF takes over from the settings of the printer. */
const TAKEN = [
  ...['orientation', 'paperWidth', 'paperHeight', 'paperSizeUnit', 'scaling', 'shrinkToFit', 'pageRanges', 'numPagesPerSheet'],
  ...['marginTop', 'marginRight', 'marginBottom', 'marginLeft', 'honorPageRuleMargins', 'printBGColors', 'printBGImages'],
  ...['headerStrLeft', 'headerStrCenter', 'headerStrRight', 'footerStrLeft', 'footerStrCenter', 'footerStrRight'],
  ...['printSelectionOnly', 'title', 'docURL'],
]

/** A PDF of the same sheets, while the printer stays chosen. */
async function savePdf() {
  const { settings } = await printers.resolvePropertiesForPrinter(PDF)
  if (!(await work.print(settings.clone()))) work.printForm.enable()
}

function followPrinting() {
  const last = prefs.getStringPref(LAST, '')
  const { _doPrint: print } = work
  work._doPrint = async (context, settings) => {
    const { printerName } = settings
    const isPdf = printerName === PDF
    byId('print-button').textContent = isPdf ? words.saving : words.sending
    if (isPdf) {
      // Only now, because print.js has just waited for what was typed a moment ago (savePdf).
      if (settings !== work.settings) for (const name of TAKEN) settings[name] = work.settings[name]
      // Whoever keeps one page as a file still wants a printer next time.
      if (last) prefs.setStringPref(LAST, last)
      else prefs.clearUserPref(LAST)
    }
    try {
      await print.call(work, context, settings)
      if (isPdf) sayOutside({ words: words.saved, picture: 'file-down', file: settings.toFileName })
      else sayOutside({ words: (isOnPaper(printerName) ? words.sent : words.sentTo)(printerName), picture: 'printer' })
    } catch (error) {
      // Printers that make files ask for a name in a window of their own. Whoever closes that has changed their mind.
      if (error.result !== Cr.NS_ERROR_ABORT) sayOutside({ words: isPdf ? words.notSaved : words.notPrinted, picture: 'triangle-alert' })
      throw error
    }
  }
}

/** «Μόνο το κείμενο» has an address of its own (about:reader?url=…). On paper stands the one of the page itself. */
function followAddress() {
  const { get: addressOf } = Object.getOwnPropertyDescriptor(work, 'activeURI')
  const { ReaderMode } = ChromeUtils.importESModule('moz-src:///toolkit/components/reader/ReaderMode.sys.mjs')
  Object.defineProperty(work, 'activeURI', { get: () => ReaderMode.getOriginalUrl(addressOf.call(work)) ?? addressOf.call(work) })
}

/** Without sheets nothing can be printed, and print.js would close the window without a word. */
function followDrawing() {
  const { _updatePrintPreview: draw } = work
  work._updatePrintPreview = async () => {
    try {
      await draw.call(work)
    } catch (error) {
      sayOnEmptySheet(words.noSheets)
      for (const id of ['print-button', 'save-pdf']) {
        byId(id).toggleAttribute('disallowed', true)
        byId(id).disabled = true
      }
      throw error
    }
  }
}

/** Whoever closes the printer's own window without printing comes back to this one. print.js would close both, so it never
 * hears of it. */
function followItsWindow() {
  const { _showPrintDialog: ask } = work
  work._showPrintDialog = async (...how) => {
    if (await ask.apply(work, how)) return true
    stack.classList.remove('temporarilyHidden')
    page?.setAttribute('tabDialogShowing', true)
    byId('open-its-window').focus()
    return new Promise(() => {})
  }
  byId('open-its-window').addEventListener('click', event => event.target.dispatchEvent(new Event('open-system-dialog', { bubbles: true })))
}

/* ---- The keyboard */

function followKeyboard() {
  // print.js begins at the printers, and the engine at the first thing in here. The main button is a better place: Enter
  // prints, and Shift Tab goes up to the choices.
  const main = byId('print-button')
  byId('printer-picker').addEventListener('focus', () => main.focus(), { once: true })
  document.subDialogSetDefaultFocus = () => {
    const at = document.activeElement
    ;(at === document.body ? main : at).focus()
    // Before the printers are known there is nothing in here that could have it.
    if (!document.hasFocus()) window.focus()
  }

  // Whoever comes with the keyboard sees the whole row, and not half a button at the edge.
  const rows = document.querySelector('.print-choices')
  rows.addEventListener('focusin', ({ target }) => {
    const row = target.closest('.set-row')
    if (!row || !target.matches(':focus-visible')) return
    const whole = row.offsetHeight < rows.clientHeight ? row : target
    whole.scrollIntoView({ block: 'nearest' })
  })

  // What is wrong stands under its field, which can be the last that is in view.
  const show = changes => changes.forEach(({ target }) => target.hidden || target.nextElementSibling.scrollIntoView({ block: 'nearest' }))
  for (const mistake of all('[id^="error-"]')) new MutationObserver(show).observe(mistake, { attributeFilter: ['hidden'] })
}

/* ---- */

const OPEN = 'print.more-settings.open'

function begin() {
  byId('not-used').sheet.disabled = true
  fill()
  makeRoom()
  buildFrame()
  outliveReloads()
  followAddress()
  followPrinters()
  followDrawing()
  followPrinting()
  followItsWindow()
  followKeyboard()
  const showChoices = buildChoices()
  buildPages()
  buildLarger()
  byId('save-pdf').addEventListener('click', savePdf)

  const more = byId('more-settings')
  more.open = prefs.getBoolPref(OPEN, false)
  more.addEventListener('toggle', () => prefs.setBoolPref(OPEN, more.open))

  document.addEventListener('print-settings', ({ detail: view }) => {
    // print.js takes the choices along to every printer, also to one that cannot turn the paper over.
    if (!view.supportsDuplex) work.settings.duplex = Ci.nsIPrintSettings.kDuplexNone
    describePrinter(view)
    showChoices(view)
    showPages()
  })
}

/** Ctrl P pressed several times opens several of these, because the engine looks for the first one before it is ready. */
function giveWay() {
  // With this event print.js would begin.
  window.addEventListener('DOMContentLoaded', event => event.stopImmediatePropagation(), { capture: true, once: true })
  window.addEventListener('load', () => window.close(), { once: true })
}

// Without a window around it there is nothing to print.
if (box) stack.querySelector('print-preview') === sheets ? begin() : giveWay()
