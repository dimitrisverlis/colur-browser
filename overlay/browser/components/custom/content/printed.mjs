/* What became of printing. The window for it is gone by then (print-window.mjs), so it is said in the browser window. */

import { text } from './texts.mjs'
import { say } from './toast.mjs'

export function buildPrinted() {
  window.addEventListener('printed', ({ detail: { words, picture, file } }) =>
    // The PDF opens as a page, right here. Whoever has chosen a program for PDFs gets that one.
    say(words, { picture, button: file && [text.open, () => openTrustedLinkIn(PathUtils.toFileURI(file), 'tab')] }),
  )
}
