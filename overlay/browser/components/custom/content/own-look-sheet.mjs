/* Somebody's own styles, laid over ours in each window: pieces with a name, each of which can be off. The window where they are written is
 * own-look.mjs. */

import { whatIsWrong } from './own-look-check.mjs'

const { prefs } = Services
/** [{ name, css, isOn, draft }]. A draft is what somebody had written and not kept. */
export const PIECES = 'custom.look.pieces'

export function piecesNow() {
  try {
    const all = JSON.parse(prefs.getStringPref(PIECES, '[]'))
    return Array.isArray(all) ? all.filter(one => typeof one?.name === 'string' && typeof one.css === 'string') : []
  } catch {
    return []
  }
}

let sheet = null

function apply() {
  // Whoever starts the browser without everything that they have added gets it without this too.
  const some = Services.appinfo.inSafeMode ? [] : piecesNow().filter(({ isOn, css }) => isOn && !whatIsWrong(css))
  const next = some.length ? `data:text/css;charset=utf-8,${encodeURIComponent(some.map(({ css }) => css).join('\n'))}` : null
  if (next === sheet) return
  const { AUTHOR_SHEET } = windowUtils
  if (next) windowUtils.loadSheetUsingURIString(next, AUTHOR_SHEET)
  if (sheet) windowUtils.removeSheetUsingURIString(sheet, AUTHOR_SHEET)
  sheet = next
}

/** Before anything is painted. */
export function layOwnLook() {
  apply()
  prefs.addObserver(PIECES, apply)
  window.addEventListener('unload', () => prefs.removeObserver(PIECES, apply))
}
