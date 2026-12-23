/* The pages in the window for printing: how many there are, which of them are chosen, which one is in view, and what will
 * happen with them. */

import { icon, make, wordButton } from './make.mjs'
import { lists } from './print-choices.mjs'
import { byId, change, PDF, printers, sheets, work } from './print-engine.mjs'
import { isOnPaper, isPaper, PAPERS, usualPaper } from './print-printers.mjs'
import { counted, words, written } from './print-words.mjs'

const { kDuplexNone } = Ci.nsIPrintSettings

/** More sheets than this are more often a mistake than a wish. */
const MANY = 20

/** How many pages there are, and how many sheets come of those that were chosen. Unknown until the first drawing. */
let count = null
/** The pages on the sheet that is in view. */
let seen = [1]

/** The numbers of the chosen pages. print.js writes 2 to 4 and 7 as [2, 4, 7, 7], and all of them as []. */
function chosenPages() {
  const { pageRanges } = work.viewSettings
  const ranges = pageRanges.length ? pageRanges : [1, count.pages]
  const pages = []
  for (let at = 0; at < ranges.length; at += 2) for (let page = ranges[at]; page <= ranges[at + 1]; page++) pages.push(page)
  return pages
}

/** [1, 2, 3, 5] as people write it: 1-3 and 5. */
function partsOf(pages) {
  const all = new Set(pages)
  return pages
    .filter(page => !all.has(page - 1))
    .map(from => {
      let to = from
      while (all.has(to + 1)) to++
      return from === to ? String(from) : `${from}-${to}`
    })
}

/* ---- The sheet in view. It decides what «only this page» means, and which way one can still go. */

const sheetInView = () => Number(sheets.lastPreviewBrowser?.getAttribute('current-page')) || 1

function onlyThese() {
  const parts = partsOf(seen)
  if (seen.length === 1) return words.onlyPage(seen[0])
  return parts.length < 4 ? words.onlyPages(parts.join(', ')) : words.onlySheet
}

function look() {
  if (!count) return
  const sheet = sheetInView()
  const each = work.viewSettings.numPagesPerSheet
  const pages = chosenPages()
  const onSheet = pages.slice((sheet - 1) * each, sheet * each)
  if (onSheet.length) seen = onSheet
  lists['range-picker'].name('current', onlyThese())

  const { homeButton, previousButton, nextButton, endButton } = sheets.paginator.elements
  homeButton.disabled = previousButton.disabled = sheet <= 1
  nextButton.disabled = endButton.disabled = sheet >= count.sheets
  const several = Number(seen.length > 1)
  without.firstChild.textContent = words.without[several]
  without.title = words.withoutPages[several]
  without.disabled = seen.length >= pages.length
}

/** Whoever goes through the sheets can leave out what is not needed, and goes on from there. */
const without = make('button', { type: 'button', id: 'without', className: 'toolbarButton', on: { click: leaveOut } }, make('span'))
let isLeaving = false

function leaveOut() {
  if (isLeaving) return
  isLeaving = true
  const sheet = sheetInView()
  const rest = chosenPages().filter(page => !seen.includes(page))
  change(byId('range-picker'), 'custom')
  change(byId('custom-range'), partsOf(rest).join())
  // print.js puts the keyboard into its field, and shows the first sheet again.
  without.focus()
  const goOn = () => {
    isLeaving = false
    sheets.paginator.navigate(0, sheet)
  }
  document.addEventListener('preview-updated', goOn, { once: true })
}

/* ---- What will happen, and advice if that looks like a mistake */

/** Sheets of paper, with all copies. */
function paperNeeded({ numCopies, duplex }) {
  return Math.ceil(count.sheets / (duplex === kDuplexNone ? 1 : 2)) * numCopies
}

/** One sentence, and one or two ways out of it. */
function advice(view) {
  const paper = paperNeeded(view)
  if (paper > MANY) {
    const text = byId('source-version-simplified-radio')
    const ways = [
      [view.numCopies > 1, words.oneCopy, () => change(byId('copies-count'), 1)],
      [chosenPages().length > seen.length, onlyThese(), () => lists['range-picker'].press('current')],
      [view.supportsDuplex && view.duplex === kDuplexNone && count.sheets > 1, words.onBothSides, () => change(byId('duplex-select'), 'long-edge')],
      [!text.closest('[hidden]') && !text.checked, words.onlyText, () => text.click()],
    ]
    return [words.many(written(paper)), ...ways.filter(([fits]) => fits).slice(0, 2).map(([, ...way]) => way)]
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

function nameButton({ printerName, willSaveToFile, numCopies }) {
  if (printerName === PDF) return words.savePdf
  if (willSaveToFile) return words.toFile
  if (!count) return words.print
  const pages = counted(isOnPaper(printerName) ? words.printPages : words.sendPages, chosenPages().length)
  return numCopies > 1 ? pages + words.times(written(numCopies)) : pages
}

function tell() {
  const { viewSettings: view } = work
  byId('print-button').textContent = nameButton(view)
  byId('save-pdf').hidden = view.printerName === PDF
  if (!count) return

  const isOne = count.pages === 1
  byId('pages').toggleAttribute('fixed', isOne)
  byId('pages-note').textContent = isOne ? words.onePage : ''
  byId('bad-pages').textContent = words.badPages(written(count.pages))
  lists['range-picker'].name('all', words.allPages(written(count.pages)))
  const onPaper = isOnPaper(view.printerName)
  byId('paper-count').textContent = onPaper ? counted(words.sheets, paperNeeded(view)) : view.willSaveToFile ? counted(words.fileOf, chosenPages().length) : ''
  advise(onPaper ? advice(view) : [])
}

/* ---- */

/** Says how things stand, after every change. */
export function showPages() {
  look()
  tell()
}

export function buildPages() {
  sheets.paginator.shadowRoot.querySelector('.container').append(without)
  new MutationObserver(look).observe(sheets.stack, { subtree: true, attributeFilter: ['current-page'] })
  byId('range-picker').addEventListener('input', ({ target }) => {
    // print.js would take the number of the sheet for the number of the page.
    if (target.value === 'current') byId('page-range-input')._currentPage = partsOf(seen).join()
  })
  document.addEventListener('page-count', ({ detail }) => {
    count = { sheets: detail.sheetCount, pages: detail.totalPages }
    const { paginator } = sheets
    paginator.hidden = false
    paginator.toggleAttribute('single', count.sheets < 2)
    paginator.toggleAttribute('many', count.sheets > 4)
    showPages()
  })
}
