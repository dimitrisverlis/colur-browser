/* What the reader for PDF files cannot do on its own: take the colours of the theme, open the card that finds a word, which
 * belongs to the window and is the same on every page, and hear whether a file was really saved. */

import { coloursOf, linesOf, themeOf } from '../theme-colours.mjs'

const { prefs } = Services
const THEME = 'custom.theme'

function sheetFor(chosen) {
  const theme = themeOf(chosen)
  return theme ? `data:text/css;base64,${btoa(`:root { ${linesOf(coloursOf(theme))} }`)}` : null
}

export class CustomPdfChild extends JSWindowActorChild {
  #sheet = null
  #isWatching = false

  handleEvent({ type }) {
    // Any page can send an event with these names. Only the reader is heard.
    if (this.document.nodePrincipal.originNoSuffix !== 'resource://pdf.js') return
    if (type === 'pdf:begins') this.#begin()
    // Somebody has gone back to it, and there was another theme in the meantime.
    else if (type === 'pageshow') this.#dress()
    else this.sendAsyncMessage(type)
  }

  #begin() {
    if (this.#isWatching) return
    this.#isWatching = true
    this.#dress()
    prefs.addObserver(THEME, this.#dress)
  }

  /** The reader has the address of its file, so the sheet for all pages of ours does not find it (themes.sys.mjs). No other page can look into it. */
  #dress = () => {
    const { windowUtils } = this.contentWindow ?? {}
    const next = sheetFor(prefs.getStringPref(THEME, 'blue'))
    if (!windowUtils || next === this.#sheet) return
    if (next) windowUtils.loadSheetUsingURIString(next, windowUtils.USER_SHEET)
    if (this.#sheet) windowUtils.removeSheetUsingURIString(this.#sheet, windowUtils.USER_SHEET)
    this.#sheet = next
  }

  didDestroy() {
    if (this.#isWatching) prefs.removeObserver(THEME, this.#dress)
  }

  receiveMessage({ name, data: detail }) {
    const { document, contentWindow } = this
    // The page may have been left in the meantime.
    if (!contentWindow) return
    document.dispatchEvent(new contentWindow.CustomEvent(name, Cu.cloneInto({ detail }, contentWindow)))
  }
}
