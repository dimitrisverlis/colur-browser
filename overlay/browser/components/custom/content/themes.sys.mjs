/* Which theme somebody has, and which drawing behind the home page. The colours go into one sheet that the engine lays over our window and over all
 * pages of ours, also over those that are open already, and the drawing into another one for the home page. Pages of the internet get neither, because
 * it would tell them something about this person. The styles ask for these colours by their names and have the usual ones for whoever has no theme
 * (tokens.css). */

import { DRAWING, KIND, lookNow } from './home-look.mjs'
import { drawingsOf } from './theme-art.mjs'
import { coloursOf, linesOf, themeOf } from './theme-colours.mjs'

const { prefs } = Services
const { USER_SHEET } = Ci.nsIStyleSheetService
const sheets = Cc['@mozilla.org/content/style-sheet-service;1'].getService(Ci.nsIStyleSheetService)

const THEME = 'custom.theme'
/** Whoever draws something outside of the styles hears of another theme by this name (frame.mjs). */
export const CHANGED = 'custom-theme'

// An empty frame belongs to the page that has made it, and that page can read everything in it.
const OURS = 'chrome://.*|about:(?!blank|srcdoc).*'
const HOME = 'about:(home|newtab|welcome).*'
const within = (addresses, lines) => `@-moz-document regexp("${addresses}") { :root { ${lines} } }`

/** One sheet of the engine, with words that can change. */
class Sheet {
  #words = ''
  #address = null

  /** Gives back whether anything is different now. */
  say(words) {
    if (words === this.#words) return false
    this.#words = words
    const before = this.#address
    this.#address = words ? Services.io.newURI(`data:text/css;base64,${btoa(words)}`) : null
    // The new one first, or everything would be blue for a moment.
    if (this.#address) sheets.loadAndRegisterSheet(this.#address, USER_SHEET)
    if (before) sheets.unregisterSheet(before, USER_SHEET)
    return true
  }
}

const [colours, drawing] = [new Sheet(), new Sheet()]

function apply() {
  const chosen = prefs.getStringPref(THEME, 'blue')
  const theme = themeOf(chosen)
  const { kind, drawing: details } = lookNow()
  // Before there is a photograph the drawing stands there too (home.css).
  const [day, night] = kind === 'none' ? ['none', 'none'] : drawingsOf(chosen.split(' ')[0], theme, details)
  drawing.say(within(HOME, `--theme-drawing: ${day}; --theme-drawing-dark: ${night};`))
  if (colours.say(theme ? within(OURS, linesOf(coloursOf(theme))) : '')) Services.obs.notifyObservers(null, CHANGED)
}

/** Before the first window. */
export function startThemes() {
  apply()
  for (const name of [THEME, KIND, DRAWING]) prefs.addObserver(name, apply)
}
