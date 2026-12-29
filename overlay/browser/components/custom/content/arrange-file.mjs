/* How somebody has arranged and shaped their window, as a small file that they can give to others. It holds places, sizes and colours, and nothing
 * about the person: no page, no name, and not which extensions they have. Whoever opens one tries it out first (keep-this.mjs). */

import { AT_LEFT, AT_SIDE, LAYOUT, layoutNow } from './edges.mjs'
import { forAll, readHome } from './home-layout.mjs'
import { HOME_PREFS, homeNow, keepHome } from './home-parts.mjs'
import { tryOut } from './keep-this.mjs'
import { EDGES, read, tidy } from './layout.mjs'
import { WIDTH } from './rail.mjs'
import { keepOwn, OWN } from './setting-arrange.mjs'
import { prefs } from './setting-kinds.mjs'
import { SETTINGS } from './setting-list.mjs'
import { language, text } from './texts.mjs'
import { THEMES } from './theme-colours.mjs'
import { say } from './toast.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { FileUtils: 'resource://gre/modules/FileUtils.sys.mjs' })

const WORDS = {
  el: {
    save: 'Σε αρχείο',
    open: 'Από αρχείο',
    saveTitle: 'Το στήσιμό σας σε ένα αρχείο',
    openTitle: 'Ένα στήσιμο από αρχείο',
    kind: 'Στήσιμο',
    name: 'Στήσιμο',
    saved: 'Αποθηκεύτηκε. Έχει μέσα θέσεις, μεγέθη και χρώματα, και τίποτα για εσάς.',
    broken: 'Αυτό το αρχείο δεν έχει μέσα ένα στήσιμο.',
  },
  en: {
    save: 'Into a file',
    open: 'From a file',
    saveTitle: 'Your arrangement as a file',
    openTitle: 'An arrangement out of a file',
    kind: 'Arrangement',
    name: 'Arrangement',
    saved: 'Saved. It holds places, sizes and colours, and nothing about you.',
    broken: 'There is no arrangement in this file.',
  },
}
export const words = WORDS[language]

/** So the file says what it is. */
const KIND = 'colur-arrangement'
/** Nobody needs more for it. */
const LARGEST = 64 * 1024

/** The settings that go along, each with its own list of what it can be. */
const SHAPE = ['density', 'corners', 'pageGap', 'glassCover']
const isTheme = said => typeof said === 'string' && (/^own \d{1,3} \d{1,3}( \d{1,3} \d{1,3})?$/.test(said) || Object.hasOwn(THEMES, said))

/** Of what somebody has put there themselves only the kind of thing it is would help others, and some would tell about them. */
const isForAll = id => !/^(page|addon):/.test(id) && !(id.startsWith('kept:') && !['kept:tiles', 'kept:pins'].includes(id))

export function forOthers(layout) {
  const edges = Object.fromEntries(EDGES.flatMap(edge => (layout.edges[edge] ? [[edge, layout.edges[edge].map(line => line.filter(isForAll))]] : [])))
  const ways = Object.fromEntries(Object.entries(layout.ways ?? {}).filter(([id]) => isForAll(id)))
  return tidy({ ...layout, edges, ways })
}

function wordsNow() {
  const shape = Object.fromEntries(SHAPE.map(id => [id, SETTINGS[id].read()]))
  return JSON.stringify({ kind: KIND, version: 1, layout: forOthers(layoutNow()), home: forAll(homeNow()), column: prefs.isSet(WIDTH) ? prefs.get(WIDTH) : 0, shape, theme: SETTINGS.theme.read() }, null, 1)
}

/** What a file says, or null when it is none of ours. Whatever in it makes no sense is left out. */
export function understand(said) {
  let found
  try {
    found = JSON.parse(said)
  } catch {
    return null
  }
  const layout = found?.kind === KIND ? read(JSON.stringify(found.layout ?? null)) : null
  if (!layout) return null
  const shape = Object.fromEntries(SHAPE.map(id => [id, SETTINGS[id].options.includes(found.shape?.[id]) ? found.shape[id] : 'usual']))
  const home = readHome(JSON.stringify(found.home ?? null))
  const column = Number.isInteger(found.column) && found.column >= 200 && found.column <= 420 ? found.column : 0
  return { layout: forOthers(layout), home: home && forAll(home), shape, column, theme: isTheme(found.theme) ? found.theme : null }
}

async function pick(mode, title) {
  const picker = Cc['@mozilla.org/filepicker;1'].createInstance(Ci.nsIFilePicker)
  picker.init(window.browsingContext, title, mode)
  picker.appendFilter(words.kind, '*.json')
  picker.defaultExtension = 'json'
  if (mode === Ci.nsIFilePicker.modeSave) picker.defaultString = `${words.name}.json`
  return (await new Promise(resolve => picker.open(resolve))) === Ci.nsIFilePicker.returnCancel ? null : picker.file.path
}

export async function saveArrangement() {
  const path = await pick(Ci.nsIFilePicker.modeSave, words.saveTitle)
  if (!path) return
  await IOUtils.writeUTF8(path, wordsNow())
  say(words.saved, { button: [text.open, () => new lazy.FileUtils.File(path).reveal()] })
}

/** Everything that a file can change. */
const touched = () => [LAYOUT, OWN, AT_SIDE, AT_LEFT, WIDTH, ...HOME_PREFS, ...SETTINGS.theme.prefs, ...SHAPE.flatMap(id => SETTINGS[id].prefs)]

export async function openArrangement() {
  const path = await pick(Ci.nsIFilePicker.modeOpen, words.openTitle)
  if (!path) return
  const { size } = await IOUtils.stat(path)
  const found = size <= LARGEST ? understand(await IOUtils.readUTF8(path).catch(() => '')) : null
  if (!found) {
    say(words.broken, { picture: 'info' })
    return
  }
  tryOut(touched(), () => {
    for (const [id, value] of Object.entries(found.shape)) SETTINGS[id].write(value)
    if (found.theme) SETTINGS.theme.write(found.theme)
    if (found.column) prefs.set(WIDTH, found.column)
    else prefs.reset(WIDTH)
    keepOwn(found.layout)
    if (found.home) keepHome(found.home)
  })
}
