/* The home page as somebody has it now: what stands on it, and where (home-layout.mjs). As long as nobody has arranged it (arrange.mjs), four simple
 * settings say what it shows, and afterwards the description says all of it. */

import { has } from './features.mjs'
import { KEPT, partsOf, putHome, readHome, roomOnHome, takeOutHome, usualHome, wayOf, writeHome } from './home-layout.mjs'
import { language } from './texts.mjs'

const { prefs } = Services
export const HOME_LAYOUT = 'custom.home.layout'
/** What somebody can choose in the settings (setting-start.mjs) → the parts that are meant. */
const MEANT = { clock: ['home:hello', 'home:clock'], places: ['home:places'], last: ['home:last'], phone: ['home:phone'] }
const prefOf = name => `custom.home.${name}`
/** Everything that says how the page is. */
export const HOME_PREFS = [HOME_LAYOUT, ...Object.keys(MEANT).map(prefOf)]

/** The usual page, as far as somebody wants it. */
function usualNow() {
  const away = Object.entries(MEANT).flatMap(([name, ids]) => (prefs.getBoolPref(prefOf(name), true) ? [] : ids))
  return usualHome(id => !away.includes(id))
}
export const isOwnHome = () => prefs.getStringPref(HOME_LAYOUT, '') !== ''
export const homeNow = () => readHome(prefs.getStringPref(HOME_LAYOUT, '')) ?? usualNow()

export function keepHome(layout) {
  const words = writeHome(layout)
  if (words === writeHome(usualNow())) prefs.clearUserPref(HOME_LAYOUT)
  else prefs.setStringPref(HOME_LAYOUT, words)
}

/** Which of those four things it shows. */
export function shownOnHome() {
  const there = partsOf(homeNow())
  return Object.keys(MEANT).filter(name => MEANT[name].some(id => there.includes(id)))
}

/** Shows these, and none of the others. Whatever comes back goes to where it is for everybody. */
export function showOnHome(wanted) {
  if (!isOwnHome()) {
    for (const name of Object.keys(MEANT)) if (name !== 'phone' || has('phone')) prefs.setBoolPref(prefOf(name), wanted.includes(name))
    return
  }
  const before = shownOnHome()
  let layout = homeNow()
  for (const [name, ids] of Object.entries(MEANT)) {
    if (wanted.includes(name) === before.includes(name) || (name === 'phone' && !has('phone'))) continue
    for (const id of ids) layout = wanted.includes(name) ? putHome(layout, id, roomOnHome(layout, id)) : takeOutHome(layout, id)
  }
  keepHome(layout)
}

/** What the page has to know about it: the lines, and what somebody has said about each part. Whatever belongs to a feature that is off is not
 * there. */
export function homeShape() {
  const layout = homeNow()
  const rows = layout.edges.home.map(line => line.filter(id => id !== 'home:phone' || has('phone'))).filter(line => line.length)
  return { rows, ways: Object.fromEntries(rows.flat().map(id => [id, wayOf(layout, id)])), wide: layout.wide ?? 'usual', stands: layout.stands ?? 'top' }
}

/** The names of the folders of favourites that stand there (kept-part.mjs). */
export const foldersOnHome = () => partsOf(homeNow()).filter(id => id.startsWith(KEPT)).map(id => id.slice(KEPT.length))

/* ---- What they are called, for whoever arranges the page */

const NAMES = {
  el: { hello: 'Χαιρετισμός και ημερομηνία', clock: 'Ρολόι', field: 'Πεδίο αναζήτησης', places: 'Τα μέρη σας', last: 'Εκεί που σταματήσατε', phone: 'Από το κινητό σας' },
  en: { hello: 'Greeting and date', clock: 'Clock', field: 'Search field', places: 'Your places', last: 'Where you stopped', phone: 'From your phone' },
}
const PICTURES = { hello: 'type', clock: 'clock', field: 'search', places: 'layout-grid', last: 'history', phone: 'smartphone' }

/** Those that everybody can have, in the order in which they are shown: { id, picture, title }. */
export const homeChoices = () =>
  Object.entries(NAMES[language])
    .filter(([name]) => name !== 'phone' || has('phone'))
    .map(([name, title]) => ({ id: `home:${name}`, group: 'home', picture: PICTURES[name], title }))
