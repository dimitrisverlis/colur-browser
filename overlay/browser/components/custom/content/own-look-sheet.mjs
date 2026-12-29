/* Somebody's own styles, laid over ours in each window: pieces with a name, each of which can be off. The window where they are written is
 * own-look.mjs. */

import { whatIsWrong } from './own-look-check.mjs'

const { prefs } = Services
/** [{ name, css, isOn, draft }]. A draft is what somebody had written and not kept. */
export const PIECES = 'custom.look.pieces'

/** Half a letter, and the sign with which some files begin, are read in different ways by different readers. */
const clean = css => css.toWellFormed().replace(/^\uFEFF+/, '')

export function piecesNow() {
  try {
    const all = JSON.parse(prefs.getStringPref(PIECES, '[]'))
    return Array.isArray(all) ? all.filter(one => typeof one?.name === 'string' && typeof one.css === 'string') : []
  } catch {
    return []
  }
}

/** The addresses of the sheets that lie over ours now. */
let sheets = []

/** Each piece is a sheet of its own, so whatever somebody has left open in one of them ends there. What is checked is letter by letter what is laid. */
function apply() {
  // Whoever starts the browser without everything that they have added gets it without this too.
  const some = Services.appinfo.inSafeMode ? [] : piecesNow().filter(({ isOn }) => isOn).map(({ css }) => clean(css)).filter(css => !whatIsWrong(css))
  const next = [...new Set(some.map(css => `data:text/css;charset=utf-8,${encodeURIComponent(css)}`))]
  if (next.join() === sheets.join()) return
  const { AUTHOR_SHEET } = windowUtils
  const before = sheets
  sheets = next
  // The later one wins, so all of them are laid anew in their order, and the old ones go only then.
  for (const one of before) if (next.includes(one)) windowUtils.removeSheetUsingURIString(one, AUTHOR_SHEET)
  for (const one of next) windowUtils.loadSheetUsingURIString(one, AUTHOR_SHEET)
  for (const one of before) if (!next.includes(one)) windowUtils.removeSheetUsingURIString(one, AUTHOR_SHEET)
}

/** Before anything is painted. */
export function layOwnLook() {
  apply()
  prefs.addObserver(PIECES, apply)
  window.addEventListener('unload', () => prefs.removeObserver(PIECES, apply))
}
