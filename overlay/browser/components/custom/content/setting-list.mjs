/* Every setting of the browser, once. The settings window, the box and the undo list all read this. Each section has a file of its own, with
 * its settings and what they are called in both languages (setting-look.mjs and so on).
 *
 * A setting has
 * - `kind`: how it is drawn (setting-rows.mjs)
 * - `read()` and `write(value)` for its value, which is always a plain one. Both may take their time
 * - `prefs`: the engine's own names of it, so that the window notices when something else changes it
 * - `changed()` and `reset()`: whether it is still as at first, and how it gets there again
 * - `isRare`: few people need it, so it waits behind one line
 * - `isHere()`: whether this computer has it at all
 * - `of`: to which of the browser's features it belongs (features.mjs). While that is off nobody sees the setting
 * One that can fail says what then `failed`, or has a sentence of that name among its words. */

import { has } from './features.mjs'
import * as advanced from './setting-advanced.mjs'
import * as downloads from './setting-downloads.mjs'
import * as features from './setting-has.mjs'
import * as help from './setting-help.mjs'
import { prefs, UNCHANGED } from './setting-kinds.mjs'
import * as spoken from './setting-language.mjs'
import * as look from './setting-look.mjs'
import * as pages from './setting-pages.mjs'
import * as passwords from './setting-passwords.mjs'
import * as safety from './setting-safety.mjs'
import * as sites from './setting-sites.mjs'
import * as start from './setting-start.mjs'
import { SECTION_NAMES } from './setting-texts.mjs'
import { language } from './texts.mjs'

export const SECTIONS = [
  { id: 'overview', icon: 'layout-grid' },
  { id: 'look', icon: 'palette' },
  { id: 'has', icon: 'list-checks' },
  { id: 'start', icon: 'search' },
  { id: 'pages', icon: 'layers' },
  { id: 'keys', icon: 'keyboard' },
  { id: 'safety', icon: 'shield-check' },
  { id: 'passwords', icon: 'key-round', of: 'passwords' },
  { id: 'downloads', icon: 'download' },
  { id: 'sites', icon: 'hand' },
  { id: 'language', icon: 'languages' },
  { id: 'addons', icon: 'puzzle' },
  { id: 'help', icon: 'circle-help' },
  { id: 'advanced', icon: 'wrench' },
]

const PARTS = { look, has: features, start, pages, safety, passwords, downloads, sites, language: spoken, help, advanced }

/** What all of them are called, and the sections too. */
export const settingWords = Object.assign({ sections: SECTION_NAMES[language] }, ...Object.values(PARTS).map(({ words }) => words[language]))

const usually = names => ({ changed: () => names.some(name => prefs.isSet(name)), reset: () => names.forEach(name => prefs.reset(name)) })

export const SETTINGS = Object.fromEntries(
  Object.entries(PARTS).flatMap(([section, { settings }]) => Object.entries(settings).map(([id, setting]) => [id, Object.assign(setting, { ...(setting.prefs && usually(setting.prefs)), ...setting, id, section })])),
)

const sectionOf = id => SECTIONS.find(one => one.id === id) ?? {}
export const isHere = ({ isHere: isThere, of, section }) => has(of ?? sectionOf(section).of) && (isThere?.() ?? true)

/* ---- What was changed lately, so that every change can be taken back. */

const LOG = 'custom.settings.changes'
const KEPT = 12

export function recentChanges() {
  try {
    return JSON.parse(prefs.get(LOG, '[]')).filter(({ id }) => SETTINGS[id])
  } catch {
    return []
  }
}

const keep = changes => prefs.set(LOG, JSON.stringify(changes.slice(0, KEPT)))

/** Changes a setting and remembers how it was. Gives back UNCHANGED when somebody has thought better of it on the way. */
export async function change(setting, value) {
  const before = await setting.read()
  const said = await setting.write(value)
  if (said === UNCHANGED || before === value) return said
  const others = recentChanges().filter(({ id }) => id !== setting.id)
  const first = recentChanges().find(({ id }) => id === setting.id)
  // Back to where it started: there is nothing left to take back.
  if (first?.before === value) keep(others)
  else keep([{ id: setting.id, before: first ? first.before : before, after: value, when: Date.now() }, ...others])
  return said
}

export async function takeBack(id) {
  const found = recentChanges().find(one => one.id === id)
  if (!found) return
  await SETTINGS[id].write(found.before)
  keep(recentChanges().filter(one => one.id !== id))
}

/* ---- What is different from how it was at first, whenever that was */

export async function changedSettings() {
  const all = Object.values(SETTINGS).filter(setting => setting.changed && setting.reset && isHere(setting))
  const are = await Promise.all(all.map(async setting => Boolean(await setting.changed())))
  return all.filter((_setting, at) => are[at])
}

/** Puts one of them back. That can be taken back as well. */
export async function putBack(setting) {
  const before = await setting.read()
  await setting.reset()
  const others = recentChanges().filter(({ id }) => id !== setting.id)
  keep([{ id: setting.id, before, after: await setting.read(), when: Date.now() }, ...others])
}

export async function resetAll() {
  for (const setting of await changedSettings()) await Promise.resolve(setting.reset()).catch(console.error)
  prefs.reset(LOG)
}
