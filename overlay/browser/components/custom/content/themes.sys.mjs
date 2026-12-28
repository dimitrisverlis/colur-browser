/* Which theme somebody has. Its colours go into one sheet that the engine lays over our window and over all pages of ours, also over those that are
 * open already. Pages of the internet do not get it, because it would tell them something about this person. The styles ask for these colours by
 * their names and have the usual ones for whoever has no theme (tokens.css). */

import { drawingOf } from './theme-art.mjs'
import { coloursOf, linesOf, themeOf, tonesOf } from './theme-colours.mjs'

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

/** As words for the engine, or nothing for the usual look. */
function sheetFor(chosen) {
  const theme = themeOf(chosen)
  if (!theme) return ''
  const [day, night] = tonesOf(theme).map(({ tones, light }) => drawingOf(chosen.split(' ')[0], tones, light))
  return `${within(OURS, linesOf(coloursOf(theme)))} ${within(HOME, `--theme-drawing: ${day}; --theme-drawing-dark: ${night};`)}`
}

let words = ''
let sheet = null

function apply() {
  const next = sheetFor(prefs.getStringPref(THEME, 'blue'))
  if (next === words) return
  words = next
  const before = sheet
  sheet = next ? Services.io.newURI(`data:text/css;base64,${btoa(next)}`) : null
  // The new one first, or everything would be blue for a moment.
  if (sheet) sheets.loadAndRegisterSheet(sheet, USER_SHEET)
  if (before) sheets.unregisterSheet(before, USER_SHEET)
  Services.obs.notifyObservers(null, CHANGED)
}

/** Before the first window. */
export function startThemes() {
  apply()
  prefs.addObserver(THEME, apply)
}
