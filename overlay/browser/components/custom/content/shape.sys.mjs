/* How round the corners are, and in which letters the browser writes. As with a theme (themes.sys.mjs) one sheet of the engine brings both to our
 * window and to all pages of ours, and to no page of the internet. The styles ask for them by names that begin with --shape (tokens.css). */

const { prefs } = Services
const { USER_SHEET } = Ci.nsIStyleSheetService
const sheets = Cc['@mozilla.org/content/style-sheet-service;1'].getService(Ci.nsIStyleSheetService)

const CORNERS = 'custom.shape.corners'
const LETTERS = 'custom.shape.letters'

/** So many times the usual roundness. */
const ROUND = { straight: 0, round: 1.7 }

// An empty frame belongs to the page that has made it, and that page can read everything in it.
const OURS = 'chrome://.*|about:(?!blank|srcdoc).*'

function linesNow() {
  const round = ROUND[prefs.getStringPref(CORNERS, 'usual')]
  // The name of a font, and nothing that would end the string.
  const letters = prefs.getStringPref(LETTERS, '').replace(/["\\\n\r]/g, '')
  return [round !== undefined && `--shape-round: ${round};`, letters && `--shape-letters: "${letters}";`].filter(Boolean).join(' ')
}

let words = ''
let sheet = null

function apply() {
  const next = linesNow()
  if (next === words) return
  words = next
  const before = sheet
  sheet = next ? Services.io.newURI(`data:text/css;charset=utf-8,${encodeURIComponent(`@-moz-document regexp("${OURS}") { :root { ${next} } }`)}`) : null
  // The new one first, or everything would be as usual for a moment.
  if (sheet) sheets.loadAndRegisterSheet(sheet, USER_SHEET)
  if (before) sheets.unregisterSheet(before, USER_SHEET)
}

/** Before the first window. */
export function startShape() {
  apply()
  for (const name of [CORNERS, LETTERS]) prefs.addObserver(name, apply)
}
