/* The printers in the window for printing: those with paper first, and what is worth knowing about the one that is chosen,
 * above all when it is not the one that somebody wanted. */

import { make } from './make.mjs'
import { byId, change, PDF, printers, sayOnEmptySheet, work } from './print-engine.mjs'
import { language, words } from './print-words.mjs'

const { prefs } = Services

/** The printer of last time. */
export const LAST = 'print_printer'
const PDF_PAPER = 'print.printer_Mozilla_Save_to_PDF.print_paper_id'
/** A printer somewhere in the network that is switched off can keep Windows waiting for a minute. */
const PATIENCE = 10_000

/* ---- The paper that people have at home, in points */

export const PAPERS = { A4: { id: 'iso_a4', width: 595, height: 842 }, 'US Letter': { id: 'na_letter', width: 612, height: 792 } }
const LETTER_COUNTRIES = ['US', 'CA', 'MX', 'PH', 'CL', 'CO', 'VE', 'CR', 'GT', 'SV', 'NI', 'PA', 'DO', 'PR']
const [here = language] = Cc['@mozilla.org/intl/ospreferences;1'].getService(Ci.mozIOSPreferences).regionalPrefsLocales
export const usualPaper = LETTER_COUNTRIES.includes(new Intl.Locale(here).maximize().region) ? 'US Letter' : 'A4'

export const isPaper = ({ width, height }, name) => Math.abs(width - PAPERS[name].width) < 3 && Math.abs(height - PAPERS[name].height) < 3

/* ---- */

/** The others ask for a name or send it somewhere, and nothing comes out of them. A fax with a number in its name can be a
 * machine that prints as well. */
export const isOnPaper = name => name !== PDF && !printers.knownSaveToFilePrinters.has(name) && !/pdf|xps|onenote|\bfax\b(?!.?\d)/i.test(name)

let hasPaper = true
/** Why the printer that was wanted is not the one that is chosen. */
let missing = null

export function followPrinters() {
  const { getPrintDestinations: find } = work
  work.getPrintDestinations = async () => {
    const found = await find.call(work)
    const names = found.destinations.map(({ value }) => value)
    const last = prefs.getStringPref(LAST, '')
    if (last && !names.includes(last)) missing = words.gone(last)
    hasPaper = names.some(isOnPaper)
    // Windows always has a few that only make files. They are no help to somebody who has no printer.
    if (!hasPaper) found.selectedPrinter = found.destinations.find(({ value }) => value === PDF)
    // If the chosen one does not answer, print.js tries the others in this order. After the usual one comes the PDF.
    const usual = found.defaultSystemPrinter?.value
    if (usual) found.printersByName = { [usual]: found.printersByName[usual], ...found.printersByName }
    return found
  }

  const { resolvePropertiesForPrinter: ask } = printers
  printers.resolvePropertiesForPrinter = async name => {
    const isNew = !printers.availablePrinters[name]._resolved
    let isSlow = false
    const slow = setTimeout(() => {
      isSlow = true
      sayOnEmptySheet(words.waitingFor(name))
    }, 1500)
    const { promise: silence, reject } = Promise.withResolvers()
    const end = setTimeout(reject, PATIENCE, new Error(`This printer does not answer: ${name}`))
    try {
      const printer = await Promise.race([ask.call(printers, name).finally(keepPaper), silence])
      // A PDF would be as large as American paper everywhere, until somebody chooses another size.
      if (isNew && name === PDF && !prefs.prefHasUserValue(PDF_PAPER)) printer.settings.paperId = PAPERS[usualPaper].id
      return printer
    } catch (error) {
      // Somebody may have chosen another one meanwhile.
      if (work.currentPrinterName === name) {
        missing = words.silent(name)
        // While the window opens, print.js goes on to the next printer by itself. Later it would stay with this one.
        if (!document.body.hasAttribute('loading')) setTimeout(goBack, 0, missing)
      }
      throw error
    } finally {
      clearTimeout(slow)
      clearTimeout(end)
      if (isSlow) sayOnEmptySheet(words.preparing)
    }
  }

  document.addEventListener('available-destinations', group)
  byId('printer-picker').addEventListener('input', () => {
    missing = null
    byId('printer-note').textContent = words.asking
  })
}

/** print.js offers the paper of the printer that answered last. Only the chosen one counts. */
function keepPaper() {
  const { availablePaperSizes: sizes } = printers.availablePrinters[work.currentPrinterName] ?? {}
  if (sizes) printers.availablePaperSizes = sizes
}

/** To the printer from before. */
function goBack(why) {
  change(byId('printer-picker'), work.settings.printerName)
  missing = why
}

function group() {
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
  if (missing) return `${missing} ${isOnPaper(printerName) ? words.thisInstead : words.pdfInstead}`
  if (willSaveToFile) return words.makesFile
  if (!isOnPaper(printerName)) return words.noPaper
  return printerName === defaultSystemPrinter ? words.usual : ''
}

export function describePrinter(view) {
  const { printerName, supportsColor, supportsMonochrome } = view
  byId('printer-picker').title = printerName === PDF ? '' : printerName
  byId('printer-note').textContent = noteOn(view)
  byId('destination').dataset.good = String(hasPaper && !missing)

  const isFixed = !supportsColor || !supportsMonochrome
  const colour = byId('color-mode')
  colour.hidden = isFixed && printerName === PDF
  colour.toggleAttribute('fixed', isFixed)
  byId('colour-note').textContent = isFixed ? (supportsColor ? words.onlyColour : words.onlyBlack) : ''
}
