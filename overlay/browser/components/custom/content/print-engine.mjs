/* What the engine gives the window for printing (print.js and the card around it), and how to speak to it. */

const frame = window.docShell.chromeEventHandler

/** The browser window. */
export const outside = frame.documentGlobal
/** The card over the page. This page is only the part of it beside the sheets. */
export const box = frame.closest('.dialogBox')
export const sheets = box?.querySelector('print-preview')
/** The page that is printed. Its window can also belong to an extension, and then there is none. */
export const page = box?.closest('.browserSidebarContainer')?.querySelector('.browserStack > browser')

/** The two parts of print.js: the one that works, and the one that knows the printers. */
export const { PrintEventHandler: work, PrintSettingsViewProxy: printers } = window
export const PDF = outside.PrintUtils.SAVE_TO_PDF_PRINTER

export const byId = id => document.getElementById(id)
export const all = selector => [...document.querySelectorAll(selector)]

/** Gives a field or a list of print.js another value, as somebody would who uses it. */
export function change(field, value) {
  field.value = value
  field.dispatchEvent(new Event('input', { bubbles: true }))
}

/** While the engine draws, an empty sheet stands there with a word about that. */
export function sayOnEmptySheet(words) {
  const place = sheets.querySelector('.print-pending-label')
  place.removeAttribute('data-l10n-id')
  place.textContent = words
}
