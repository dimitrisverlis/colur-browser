/* What this browser can do besides showing pages, by name. Whoever does not want one of these switches it off (setting-has.mjs), and from then on
 * nothing of it is seen: no button, no line in the menu or in a list, nothing in the box, no setting and no question. Whatever belongs to one of them
 * says so with `of`. Nothing is deleted, so all of it is there again as soon as somebody switches it on. */

const { prefs } = Services
const PREF = 'custom.has.'

/** Its name → the picture that stands for it. */
export const FEATURES = {
  passwords: 'key-round',
  phone: 'smartphone',
  people: 'users',
  account: 'user-round',
  bridge: 'star',
  translation: 'languages',
  reading: 'book-open',
  windows: 'picture-in-picture-2',
  proposals: 'puzzle',
  memory: 'memory-stick',
}
export const prefOf = name => PREF + name

/** Whether it is there. What belongs to none of them always is. */
export const has = name => !name || prefs.getBoolPref(PREF + name, true)

/** Calls `hear` whenever one of them comes or goes. */
export function followFeatures(hear) {
  const heard = () => hear()
  prefs.addObserver(PREF, heard)
  window.addEventListener('unload', () => prefs.removeObserver(PREF, heard))
}
