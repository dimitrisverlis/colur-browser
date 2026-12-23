/* The window for printing. The engine's print.js finds the printers, draws the sheets and prints. From us come the title
 * bar around it all, the words, a few choices in the place of each of its lists, and advice when something looks like a
 * mistake. */

import { icon, iconTile, make, pictureButton, wordButton } from './make.mjs'
import { counted, language, words, written } from './print-words.mjs'

const { nsIPrintSettings: SETTINGS } = Ci
const { prefs } = Services

const byId = id => document.getElementById(id)
const all = selector => [...document.querySelectorAll(selector)]

/* ---- What is around this page: the browser window, and the sheets, which lie beside it and not in it */

const frame = window.docShell.chromeEventHandler
const outside = frame.documentGlobal
const box = frame.closest('.dialogBox')
const sheets = box?.querySelector('print-preview')

/** The two parts of print.js: the one that works, and the one that knows the printers. */
const { PrintEventHandler: work, PrintSettingsViewProxy: printers } = window
const PDF = outside.PrintUtils.SAVE_TO_PDF_PRINTER

/** «Μόνο το κείμενο» has an address of its own (about:reader?url=…). On paper stands the one of the page itself. */
const { get: addressOf } = Object.getOwnPropertyDescriptor(work, 'activeURI')
Object.defineProperty(work, 'activeURI', {
  get() {
    const { ReaderMode } = ChromeUtils.importESModule('moz-src:///toolkit/components/reader/ReaderMode.sys.mjs')
    return ReaderMode.getOriginalUrl(addressOf.call(work)) ?? addressOf.call(work)
  },
})

/** More sheets than this are more often a mistake than a wish. */
const MANY = 20

const OPEN = 'print.more-settings.open'
const LAST = 'print_printer'
const PDF_PAPER = 'print.printer_Mozilla_Save_to_PDF.print_paper_id'

/* ---- The paper that people have at home, in points. */
const PAPERS = { A4: { id: 'iso_a4', width: 595, height: 842 }, 'US Letter': { id: 'na_letter', width: 612, height: 792 } }
const LETTER_COUNTRIES = ['US', 'CA', 'MX', 'PH', 'CL', 'CO', 'VE', 'CR', 'GT', 'SV', 'NI', 'PA', 'DO', 'PR']
const [here = language] = Cc['@mozilla.org/intl/ospreferences;1'].getService(Ci.mozIOSPreferences).regionalPrefsLocales
const usualPaper = LETTER_COUNTRIES.includes(new Intl.Locale(here).maximize().region) ? 'US Letter' : 'A4'

const isPaper = ({ width, height }, name) => Math.abs(width - PAPERS[name].width) < 3 && Math.abs(height - PAPERS[name].height) < 3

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
}

/** Gives a field or a list of print.js another value, as somebody would who uses it. */
function change(field, value) {
  field.value = value
  field.dispatchEvent(new Event('input', { bubbles: true }))
}

/* ---- Its lists, each as a few choices next to each other. The list does the work and is not to be seen. */

const lists = new Map()

function showAsChoices(place) {
  const list = byId(place.dataset.list)
  const names = words.choices[list.id]
  const choices = [...list.options]
    .filter(({ value }) => names[value])
    .map(option => {
      const name = make('span', {}, names[option.value])
      const radio = make('input', { type: 'radio', name: `${list.id}-choice`, value: option.value })
      radio.addEventListener('input', event => {
        event.stopPropagation()
        // print.js would take the number of the sheet for the number of the page.
        if (list.id === 'range-picker' && option.value === 'current') byId('page-range-input')._currentPage = seen.join('-')
        change(list, option.value)
      })
      return { option, name, radio, element: make('label', { className: 'set-choice' }, radio, name) }
    })
  const choice = value => choices.find(({ option }) => option.value === value)
  place.append(...choices.map(({ element }) => element))
  lists.set(list.id, {
    name: (value, name) => (choice(value).name.textContent = name),
    press: value => choice(value).radio.click(),
    /** Puts these at the end, in this order. What has the keyboard would lose it, so nothing moves without need. */
    order(values) {
      const wanted = values.map(value => choice(value).element)
      if (wanted.some((element, at) => element !== [...place.children].slice(-wanted.length)[at])) place.append(...wanted)
    },
    show() {
      for (const { option, radio, element } of choices) {
        radio.checked = list.value === option.value
        radio.disabled = list.disabled
        element.hidden = option.hidden
      }
    },
  })
}

/* ---- Fewer and more, smaller and bigger */

function step(button) {
  const field = button.parentElement.querySelector('input')
  const by = Number(button.dataset.step)
  button.addEventListener('click', () => change(field, Math.min(Math.max((field.valueAsNumber || 0) + by, field.min), field.max)))
  return () => {
    const isAtEnd = by < 0 ? field.valueAsNumber <= Number(field.min) : field.valueAsNumber >= Number(field.max)
    // print.js switches everything on again, but not what is marked like this.
    button.toggleAttribute('disallowed', isAtEnd)
    button.disabled = isAtEnd || field.disabled
  }
}

/** Every second page, for printers that people have to turn the paper for. */
function everySecond(button) {
  const first = Number(button.dataset.fill)
  button.addEventListener('click', () => {
    const pages = Array.from({ length: Math.floor((count.pages - first) / 2) + 1 }, (_, at) => first + 2 * at)
    change(byId('custom-range'), pages.join())
  })
}

/** Paper that lies sideways is turned over its other edge to be read like a book. */
function nameSides({ orientation }) {
  const { 'long-edge': book, 'short-edge': calendar } = words.choices['duplex-select']
  const edges = ['long-edge', 'short-edge']
  if (orientation !== SETTINGS.kPortraitOrientation) edges.reverse()
  const sides = lists.get('duplex-select')
  sides.name(edges[0], book)
  sides.name(edges[1], calendar)
  sides.order(edges)
}

/** The drawing of the sheet between the fields for its margins has its shape and its margins. */
function drawMargins(view) {
  const isInches = view.paperSizeUnit !== SETTINGS.kPaperSizeMillimeters
  const isUpright = view.orientation === SETTINGS.kPortraitOrientation
  const sides = [view.paperWidth, view.paperHeight].map(side => (isInches ? side : side / 25.4))
  const [width, height] = isUpright ? sides : sides.reverse()
  const longer = Math.max(width, height)
  const sheet = byId('margin-unit')
  sheet.textContent = isInches ? words.inches : words.millimetres
  // The empty sheet that is shown while the engine draws has this shape too.
  sheets.style.setProperty('--shape', width / height)
  const part = (margin, side) => `${(100 * margin) / side}%`
  sheet.style.cssText = `width: ${(9 * width) / longer}em; height: ${(9 * height) / longer}em; --margins: ${part(view.marginTop, height)} ${part(view.marginRight, width)} ${part(view.marginBottom, height)} ${part(view.marginLeft, width)}`
}

/** In inches: what printers leave free at the edge of the paper, and one line of small letters. */
const ROOM_FOR_EDGES = 0.33
let wasTight = null
let tookEdges = false

/** In narrow margins the title and the address would lie on the first line of the page. They go, and come back with the
 * room. Whoever switches them on again all the same has them. */
function keepEdgesFree({ marginTop, marginBottom, printFootersHeaders: isOn }) {
  const isTight = Math.min(marginTop, marginBottom) < ROOM_FOR_EDGES
  const edges = byId('headers-footers-enabled')
  if (isTight && wasTight === false && isOn) {
    tookEdges = true
    edges.click()
  } else if (!isTight && tookEdges) {
    tookEdges = false
    if (!isOn) edges.click()
  }
  wasTight = isTight
  byId('edges-note').textContent = isTight ? words.noEdges : words.edgesHint
}

/** A PDF stays as it is, up to the edge of the paper, unless somebody gives it margins. The engine takes the row for the
 * background away when it prints one. */
const canHaveEdges = ({ margins }) => Boolean(byId('backgrounds')) || margins !== 'default'

/* ---- What is not as the printer has it by itself. The engine keeps such choices for the next time, and the next time
 * nobody remembers them. */

/** Each has its words, and what puts it back. */
function changes(view) {
  const { orientation, paperId, duplex } = work.defaultSettings
  const isUpright = view.orientation === SETTINGS.kPortraitOrientation
  const paper = view.printerName === PDF ? PAPERS[usualPaper].id : paperId
  const edges = byId('headers-footers-enabled')
  const background = byId('backgrounds-enabled')
  const { changes: names } = words
  return [
    [view.orientation !== orientation, isUpright ? names.upright : names.lying, () => byId(isUpright ? 'landscape' : 'portrait').click()],
    [printers.availablePaperSizes[paper] && view.paperId !== paper, names.paper(view.currentPaper?.name), () => change(byId('paper-size-picker'), paper)],
    [view.numPagesPerSheet > 1, names.perSheet(view.numPagesPerSheet), () => lists.get('pages-per-sheet-picker').press('1')],
    [view.supportsDuplex && view.duplex !== duplex, view.duplex === SETTINGS.kDuplexNone ? names.oneSide : names.twoSides, () => change(byId('duplex-select'), DUPLEX[duplex])],
    [!view.shrinkToFit, names.size(Math.round(view.scaling * 100)), () => byId('fit-choice').click()],
    [view.margins !== 'default', names.margins[view.margins], () => lists.get('margins-picker').press('default')],
    [!edges.checked && !wasTight && canHaveEdges(view), names.noEdges, () => edges.click()],
    [background?.checked, names.background, () => background.click()],
  ].filter(([isChanged]) => isChanged)
}

/** The values of the engine's list for them. */
const DUPLEX = { [SETTINGS.kDuplexNone]: 'off', [SETTINGS.kDuplexFlipOnLongEdge]: 'long-edge', [SETTINGS.kDuplexFlipOnShortEdge]: 'short-edge' }

function sayChanges(view) {
  const found = changes(view)
  const note = byId('more-note')
  note.textContent = found.length ? words.changed(found.map(([, name]) => name).join(', ')) : words.moreHint
  note.toggleAttribute('changed', found.length > 0)
  byId('usually').hidden = !found.length
}

/* ---- What the engine has counted, and what will happen */

/** How many pages there are, and how many sheets come of those that were chosen. Unknown until the first drawing. */
let count = null
/** The first and the last page on the sheet that is in view, or only one if they are the same. */
let seen = [1]

/** The numbers of the chosen pages. print.js writes 2 to 4 and 7 as [2, 4, 7, 7], and all of them as []. */
function chosenPages() {
  const { pageRanges } = work.viewSettings
  const ranges = pageRanges.length ? pageRanges : [1, count.pages]
  const pages = []
  for (let at = 0; at < ranges.length; at += 2) for (let page = ranges[at]; page <= ranges[at + 1]; page++) pages.push(page)
  return pages
}

/** The sheet in view decides what «only this page» means, and which way one can still go. */
function look() {
  if (!count) return
  const sheet = Number(sheets.lastPreviewBrowser.getAttribute('current-page')) || 1
  const each = work.viewSettings.numPagesPerSheet
  const pages = chosenPages().slice((sheet - 1) * each, sheet * each)
  if (pages.length) seen = [...new Set([pages[0], pages.at(-1)])]
  lists.get('range-picker').name('current', words.onlyPage(seen[0], seen.at(-1)))

  const { homeButton, previousButton, nextButton, endButton } = sheets.paginator.elements
  homeButton.disabled = previousButton.disabled = sheet <= 1
  nextButton.disabled = endButton.disabled = sheet >= count.sheets
}

const isOnPaper = name => name !== PDF && !printers.knownSaveToFilePrinters.has(name) && !/\b(pdf|xps|fax|onenote)\b/i.test(name)

/** Sheets of paper, with all copies. */
function paperNeeded({ numCopies, duplex }) {
  const isTwoSided = duplex !== SETTINGS.kDuplexNone
  return Math.ceil(count.sheets / (isTwoSided ? 2 : 1)) * numCopies
}

/** What looks like a mistake, and one or two ways out of it. */
function advice(view) {
  const paper = paperNeeded(view)
  if (paper > MANY) {
    const text = byId('source-version-simplified-radio')
    const canBeText = !text.closest('[hidden]') && !text.checked
    return [
      words.many(written(paper)),
      [words.onlyPage(seen[0], seen.at(-1)), () => lists.get('range-picker').press('current')],
      ...(canBeText ? [[words.onlyText, () => text.click()]] : []),
    ]
  }
  const { paper: chosen } = view.currentPaper ?? {}
  const now = chosen && Object.keys(PAPERS).find(name => name !== usualPaper && isPaper(chosen, name))
  const usual = Object.values(printers.availablePaperSizes).find(({ paper: one }) => isPaper(one, usualPaper))
  if (now && usual) return [words.otherPaper(now, usualPaper), [words.changePaper(usualPaper), () => change(byId('paper-size-picker'), usual.id)]]
  return []
}

function advise([sentence, ...ways]) {
  const place = byId('advice')
  // The same advice stays as it is, so that nobody hears it twice.
  if (place.textContent === [sentence, ...ways.map(([name]) => name)].join('')) return
  place.replaceChildren(...(sentence ? [icon('triangle-alert'), make('p', {}, sentence), make('div', {}, ...ways.map(([name, press]) => wordButton(name, press)))] : []))
}

function tell() {
  const { viewSettings: view } = work
  const { printerName, numCopies } = view
  const onPaper = isOnPaper(printerName)
  document.body.dataset.to = printerName === PDF ? 'pdf' : onPaper ? 'paper' : 'elsewhere'

  const button = byId('print-button')
  if (printerName === PDF) button.textContent = words.savePdf
  else if (view.willSaveToFile) button.textContent = words.toFile
  else if (!count) button.textContent = words.print
  else button.textContent = counted(words.printPages, chosenPages().length) + (numCopies > 1 ? words.times(written(numCopies)) : '')

  if (!count) return
  const isOne = count.pages === 1
  byId('pages').toggleAttribute('fixed', isOne)
  byId('pages-note').textContent = isOne ? words.onePage : ''
  byId('bad-pages').textContent = words.badPages(written(count.pages))
  lists.get('range-picker').name('all', words.allPages(written(count.pages)))
  byId('paper-count').textContent = onPaper ? counted(words.sheets, paperNeeded(view)) : counted(words.fileOf, chosenPages().length)
  advise(onPaper ? advice(view) : [])
}

/* ---- Printers: those with paper first, and what is worth knowing about the one that is chosen */

/** The printer of last time, if it is not there any more, and the one that was chosen in its place. */
let gone = null
let instead = null
let hasPaper = true

function knowPrinters() {
  const { getPrintDestinations: find } = work
  work.getPrintDestinations = async () => {
    const found = await find.call(work)
    const names = found.destinations.map(({ value }) => value)
    const last = prefs.getStringPref(LAST, '')
    if (last && !names.includes(last)) gone = last
    hasPaper = names.some(isOnPaper)
    // Windows always has a few that only make files. They are no help to somebody who has no printer.
    if (!hasPaper) found.selectedPrinter = found.destinations.find(({ value }) => value === PDF)
    instead = found.selectedPrinter.value
    return found
  }

  const { resolvePropertiesForPrinter: ask } = printers
  printers.resolvePropertiesForPrinter = async name => {
    const isNew = !printers.availablePrinters[name]._resolved
    const printer = await ask.call(printers, name)
    // A PDF would be as large as American paper everywhere, until somebody chooses another size.
    if (isNew && name === PDF && !prefs.prefHasUserValue(PDF_PAPER)) printer.settings.paperId = PAPERS[usualPaper].id
    return printer
  }
}

function groupPrinters() {
  const picker = byId('printer-picker')
  const options = [...picker.options]
  const pdf = options.find(({ value }) => value === PDF)
  delete pdf.dataset.l10nId
  pdf.textContent = words.pdf
  const groups = [
    [words.printers, options.filter(({ value }) => isOnPaper(value))],
    [words.withoutPaper, options.filter(({ value }) => !isOnPaper(value))],
  ]
  picker.replaceChildren(...groups.filter(([, list]) => list.length).map(([label, list]) => make('optgroup', { label }, ...list)))
}

function noteOn({ printerName, defaultSystemPrinter, willSaveToFile }) {
  if (!hasPaper) return words.noPrinter
  if (gone) return words.gone(gone)
  if (willSaveToFile) return words.makesFile
  if (!isOnPaper(printerName)) return words.noPaper
  return printerName === defaultSystemPrinter ? words.usual : ''
}

function describePrinter(view) {
  const { printerName, supportsColor } = view
  if (printerName !== instead) gone = null
  byId('printer-note').textContent = noteOn(view)
  byId('destination').dataset.good = String(hasPaper && !gone)

  const isFixed = byId('color-mode-picker').disabled
  const colour = byId('color-mode')
  colour.hidden = isFixed && printerName === PDF
  colour.toggleAttribute('fixed', isFixed)
  byId('colour-note').textContent = isFixed ? (supportsColor ? words.onlyColour : words.onlyBlack) : ''
}

/* ---- Printing, and what became of it. The browser window says that, because this one is gone by then (printed.mjs). */

const sayOutside = detail => outside.dispatchEvent(new outside.CustomEvent('printed', { detail }))

function followPrinting() {
  const { _doPrint: print } = work
  const last = prefs.getStringPref(LAST, '')
  work._doPrint = async (context, settings) => {
    const { printerName, toFileName: file } = settings
    const isPdf = printerName === PDF
    byId('print-button').textContent = isPdf ? words.saving : words.sending
    // Whoever keeps one page as a file still wants their printer next time.
    if (isPdf && hasPaper) {
      if (last) prefs.setStringPref(LAST, last)
      else prefs.clearUserPref(LAST)
    }
    try {
      await print.call(work, context, settings)
      sayOutside(isPdf ? { words: words.saved, picture: 'file-down', file } : { words: words.sent(printerName), picture: 'printer' })
    } catch (error) {
      sayOutside({ words: isPdf ? words.notSaved : words.notPrinted, picture: 'triangle-alert' })
      throw error
    }
  }
}

const TAKEN = [
  ...['orientation', 'paperWidth', 'paperHeight', 'paperSizeUnit', 'scaling', 'shrinkToFit', 'pageRanges', 'numPagesPerSheet'],
  ...['marginTop', 'marginRight', 'marginBottom', 'marginLeft', 'honorPageRuleMargins', 'printBGColors', 'printBGImages'],
  ...['headerStrLeft', 'headerStrCenter', 'headerStrRight', 'footerStrLeft', 'footerStrCenter', 'footerStrRight'],
  ...['printSelectionOnly', 'title', 'docURL'],
]

/** A PDF of the same sheets, while the printer stays chosen. */
async function savePdf() {
  const { printerName } = work.viewSettings
  const { settings } = await printers.resolvePropertiesForPrinter(PDF)
  // print.js looks for paper sizes at the printer that was asked last.
  await printers.resolvePropertiesForPrinter(printerName)
  const file = settings.clone()
  for (const name of TAKEN) file[name] = work.settings[name]
  if (!(await work.print(file))) work.printForm.enable()
}

/* ---- The title bar, and the sheets */

function buildFrame() {
  const page = box.closest('.browserSidebarContainer')?.querySelector('.browserStack > browser')
  const close = pictureButton('x', words.close, () => document.dispatchEvent(new Event('cancel-print')), { className: 'glass-control glass-close' })
  box.classList.add('own')
  box.prepend(make('header', { className: 'glass-bar' }, icon('printer'), make('h2', {}, words.title, make('span', {}, page?.contentTitle ?? '')), close))
  document.documentElement.toggleAttribute('solid', outside.document.documentElement.hasAttribute('solid'))

  // The blue line of a window that has the keyboard. Styles alone cannot see it, because the keyboard is in a page inside.
  const alive = new AbortController()
  window.addEventListener('unload', () => alive.abort())
  const showUse = () => box.toggleAttribute('active', box.contains(outside.document.activeElement))
  for (const [place, type] of [[window, 'focus'], [outside.document, 'focusin'], [outside.document, 'focusout']]) {
    place.addEventListener(type, () => setTimeout(showUse), { capture: true, signal: alive.signal })
  }

  const wait = sheets.querySelector('.print-pending-label')
  wait.removeAttribute('data-l10n-id')
  wait.textContent = words.preparing

  // The sheets lie on the glass of our window. The engine draws each kind of them in a page of its own.
  const { stack, paginator } = sheets
  paginator.hidden = true
  const letThrough = () => stack.querySelectorAll('.printPreviewBrowser:not([transparent])').forEach(browser => browser.setAttribute('transparent', 'true'))
  new MutationObserver(letThrough).observe(stack, { childList: true })
  letThrough()
  new MutationObserver(look).observe(stack, { subtree: true, attributeFilter: ['current-page'] })

  // In a narrow window the sheets are small. This gives them all the room for a while.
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
  paginator.shadowRoot.querySelector('.container').append(larger)
}

/* ---- */

function begin() {
  byId('not-used').sheet.disabled = true
  fill()
  buildFrame()
  knowPrinters()
  followPrinting()
  all('[data-list]').forEach(showAsChoices)
  all('[data-fill]').forEach(everySecond)
  const steps = all('[data-step]').map(step)

  const more = byId('more-settings')
  more.open = prefs.getBoolPref(OPEN, false)
  more.addEventListener('toggle', () => prefs.setBoolPref(OPEN, more.open))

  // What is wrong stands under its field, which can be the last that is in view.
  const show = changes => changes.forEach(({ target }) => target.hidden || target.nextElementSibling.scrollIntoView({ block: 'nearest' }))
  for (const mistake of all('[id^="error-"]')) new MutationObserver(show).observe(mistake, { attributeFilter: ['hidden'] })

  // Whoever comes with the keyboard sees the whole row, and not half a button at the edge.
  const rows = document.querySelector('.print-choices')
  rows.addEventListener('focusin', ({ target }) => {
    const row = target.closest('.set-row')
    if (!row || !target.matches(':focus-visible')) return
    const whole = row.offsetHeight < rows.clientHeight ? row : target
    whole.scrollIntoView({ block: 'nearest' })
  })

  byId('save-pdf').addEventListener('click', savePdf)
  byId('reset').addEventListener('click', () => {
    for (const [, , putBack] of changes(work.viewSettings)) putBack()
    more.querySelector('summary').focus()
  })
  byId('open-its-window').addEventListener('click', event => event.target.dispatchEvent(new Event('open-system-dialog', { bubbles: true })))
  const picker = byId('printer-picker')
  picker.addEventListener('input', () => (byId('printer-note').textContent = words.asking))
  // print.js begins at the printers. The main button is a better place: Enter prints, and Shift Tab goes up to the choices.
  picker.addEventListener('focus', () => byId('print-button').focus(), { once: true })

  document.addEventListener('available-destinations', groupPrinters)
  document.addEventListener('print-settings', ({ detail: view }) => {
    // print.js takes the choices along to every printer, also to one that cannot turn the paper over.
    if (!view.supportsDuplex) work.settings.duplex = SETTINGS.kDuplexNone
    nameSides(view)
    describePrinter(view)
    drawMargins(view)
    keepEdgesFree(view)
    byId('headers-footers').hidden = !canHaveEdges(view)
    for (const { show } of lists.values()) show()
    for (const show of steps) show()
    sayChanges(view)
    look()
    tell()
  })
  document.addEventListener('page-count', ({ detail }) => {
    count = { sheets: detail.sheetCount, pages: detail.totalPages }
    sheets.paginator.hidden = false
    sheets.paginator.toggleAttribute('single', count.sheets < 2)
    sheets.paginator.toggleAttribute('many', count.sheets > 4)
    look()
    tell()
  })
}

// Without a window around it there is nothing to print.
if (box) begin()
