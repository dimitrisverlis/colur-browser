/* What the questions about files (ask-file.mjs) and about links (ask-program.mjs) have in common: the ways that somebody
 * can choose from, programs with their names and pictures, and the small window around it all. */

import { icon, make } from './make.mjs'
import { language } from './texts.mjs'

const { nsILocalHandlerApp, nsIWebHandlerApp, nsIFilePicker } = Ci
const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { getMozRemoteImageURL: 'moz-src:///toolkit/modules/FaviconUtils.sys.mjs' })

export const byId = id => document.getElementById(id)

/* ---- The window */

/** Before anything is seen: without Firefox's look, and with large letters for whoever wants them. */
export function prepare() {
  const root = document.documentElement
  byId('not-used').sheet.disabled = true
  root.lang = language
  root.toggleAttribute('easy', Services.prefs.getBoolPref('custom.easy', false))
  document.subDialogSetDefaultFocus = start
  // «No» never has to wait. This comes before the engine, which swallows every key in the first moment.
  window.addEventListener('keydown', escape, true)
}

function escape(event) {
  if (event.key !== 'Escape') return
  event.preventDefault()
  byId('no').click()
}

/** Over a page this is a card, and otherwise a window of its own. Each is made as large as what stands in it now. */
export const isCard = () => document.documentElement.hasAttribute('subdialog')
export const fit = () => (isCard() ? window.resizeDialog() : window.sizeToContent())

/* ---- The ways to choose from */

/** One of them. `image` is the address of a picture, `picture` the name of one of ours. */
export function way({ value, title, note, image, picture = 'app-window', disabled }) {
  const tile = make('span', { className: 'tile' }, image ? make('img', { src: image, alt: '' }) : icon(picture))
  // Some programs have no picture of their own.
  tile.querySelector('img')?.addEventListener('error', event => event.target.replaceWith(icon(picture)))
  return make(
    'label',
    { className: 'way' },
    make('input', { type: 'radio', name: 'way', value, disabled }),
    tile,
    make('span', {}, make('strong', {}, title), note ? make('small', {}, note) : null),
  )
}

export const wayChosen = () => document.querySelector('[name="way"]:checked')

const form = document.querySelector('form')

/** Where the keyboard begins: at «no» if there is a warning, at the way that is chosen, or at the first one if none is.
 * Without any ways it is the main button. Until that can be pressed it is the whole card, and never the page behind. */
export function start() {
  const ways = byId('ways')
  const main = ways.hidden ? byId('yes') : (wayChosen() ?? ways.querySelector('input'))
  const at = byId('warning').hidden ? main : byId('no')
  ;(at.disabled ? form : at).focus()
}

/** Nobody can say yes in the first moment, so that no press counts that was meant for something else. */
export function allow(isAllowed) {
  byId('yes').disabled = !isAllowed
  // Whoever is in another part of the browser meanwhile stays there.
  if (isAllowed && document.hasFocus() && [document.body, form].includes(document.activeElement)) start()
}

/* ---- Programs */

/** What a program calls itself, or the name of its file. */
function nameOf(file) {
  try {
    if (Ci.nsILocalFileWin && file instanceof Ci.nsILocalFileWin) return file.getVersionInfoField('FileDescription') || file.leafName
    if (Ci.nsILocalFileMac && file instanceof Ci.nsILocalFileMac) return file.bundleDisplayName
  } catch {
    // Not every program says its name.
  }
  return file.leafName
}

/** Windows knows some only by their file, such as «Applications\7zFM.exe». */
const look = (name, file) => ({
  title: !name || /\\|\.exe$/i.test(name) ? nameOf(file) : name,
  image: `moz-icon://${Services.io.newFileURI(file).spec}?size=32`,
})

/** A program as { title, note, image, picture }. */
export function describe(program) {
  if (program instanceof nsILocalHandlerApp) return look(program.name, program.executable)
  if (program instanceof nsIWebHandlerApp) {
    const { scheme, prePath, displayHost } = Services.io.newURI(program.uriTemplate)
    const image = /^https?$/.test(scheme) ? lazy.getMozRemoteImageURL(`${prePath}/favicon.ico`, { size: 32 }) : null
    return { title: program.name, note: displayHost, image, picture: 'globe' }
  }
  return { title: program.name }
}

/** The program that the computer itself uses for this. */
export function describeUsual(info) {
  const { defaultDescription: name } = info
  try {
    return look(name, info.defaultExecutable)
  } catch {
    // Not every computer says which file that is.
    return { title: name }
  }
}

/** Lets somebody look for a program on the computer. Nothing, if they change their mind. */
export async function findProgram(title) {
  const picker = Cc['@mozilla.org/filepicker;1'].createInstance(nsIFilePicker)
  picker.init(window.browsingContext, title, nsIFilePicker.modeOpen)
  picker.appendFilters(nsIFilePicker.filterApps)
  try {
    // Where programs are on Windows.
    picker.displayDirectory = Services.dirsvc.get('ProgF', Ci.nsIFile)
  } catch {
    // Other computers open the window where it was last.
  }
  const answer = await new Promise(resolve => picker.open(resolve))
  if (answer !== nsIFilePicker.returnOK || !picker.file) return null
  const program = Cc['@mozilla.org/uriloader/local-handler-app;1'].createInstance(nsILocalHandlerApp)
  program.name = nameOf(picker.file)
  program.executable = picker.file
  return program
}
