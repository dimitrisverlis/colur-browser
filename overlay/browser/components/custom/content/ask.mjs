/* What the questions about files (ask-file.mjs) and about links (ask-program.mjs) have in common: the small window, the
 * ways that somebody can choose from, and programs with their names and pictures. */

import { icon, make } from './make.mjs'
import { language } from './texts.mjs'

const { nsIFilePicker, nsIGIOHandlerApp, nsILocalHandlerApp, nsIWebHandlerApp } = Ci
const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { getMozRemoteImageURL: 'moz-src:///toolkit/modules/FaviconUtils.sys.mjs' })

export const byId = id => document.getElementById(id)
const form = document.querySelector('form')

/* ---- The window. Over a page it is a card, and otherwise a window of its own. Several cards wait behind each other: then
 * only the first one is seen, and only that one may have the keyboard. */

const isCard = () => document.documentElement.hasAttribute('subdialog')
let isFitting = false

/** Before anything is seen: without Firefox's look, and with large letters for whoever wants them. */
export function prepare() {
  const root = document.documentElement
  byId('not-used').sheet.disabled = true
  root.lang = language
  root.toggleAttribute('easy', Services.prefs.getBoolPref('custom.easy', false))
  // The engine calls this when the card is in front, also after it has waited behind another one, and whenever it gets
  // another size.
  document.subDialogSetDefaultFocus = isNew => {
    if (isFitting) return
    start()
    if (isNew) again()
  }
  window.addEventListener('keydown', early, true)
}

/** Makes it as large as what stands in it now. The keyboard stays where it is. */
export function fit() {
  isFitting = true
  if (isCard()) window.resizeDialog()
  else window.sizeToContent()
  isFitting = false
}

/** For a window of its own, which does neither by itself. */
export function begin() {
  if (isCard()) return
  fit()
  start()
}

/** Where the keyboard begins: at «no» if there is a warning or no «yes» at all, at the way that is chosen, or at the main
 * button if there is nothing to choose. Until that can be pressed it is the whole card, and never the page behind. */
export function start() {
  const [ways, find, no, yes] = ['ways', 'find', 'no', 'yes'].map(byId)
  const first = ways.hidden ? yes : (wayChosen() ?? ways.querySelector('input') ?? find)
  const at = byId('warning').hidden && !yes.hidden ? first : no
  ;(at.disabled ? form : at).focus()
}

/* ---- Nobody can say yes in the first moment, so that no press counts that was meant for something else. */

let clock

/** `helper` is the engine's clock for this moment (EnableDelayHelper). It calls `allow`. */
export const waitFor = helper => (clock = helper)

function again() {
  clock?.onBlur()
  if (document.hasFocus()) clock?.onFocus()
}

/** This comes before the engine, which swallows every key in that moment. */
function early(event) {
  if (event.key === 'Escape') {
    // «No» never has to wait.
    event.preventDefault()
    byId('no').click()
  } else if (byId('yes').disabled && ['Enter', ' '].includes(event.key)) {
    // Whoever presses again and again means something else.
    again()
  }
}

export function allow(isAllowed) {
  byId('yes').disabled = !isAllowed
  // Whoever is in another part of the browser meanwhile stays there.
  if (isAllowed && document.hasFocus() && [document.body, form].includes(document.activeElement)) start()
}

/* ---- The ways to choose from */

const tileOf = (picture, image) => {
  const tile = make('span', { className: 'tile' }, image ? make('img', { src: image, alt: '' }) : icon(picture))
  // Some programs have no picture of their own.
  tile.querySelector('img')?.addEventListener('error', event => event.target.replaceWith(icon(picture)))
  return tile
}
const wordsOf = (title, note) => make('span', {}, make('strong', {}, title), note ? make('small', {}, note) : null)

/** One of them. `image` is the address of a picture, `picture` the name of one of ours. */
const way = ({ value, title, note, image, picture = 'app-window', disabled }) =>
  make('label', { className: 'way' }, make('input', { type: 'radio', name: 'way', value, disabled }), tileOf(picture, image), wordsOf(title, note))

export const wayChosen = () => document.querySelector('[name="way"]:checked')

/** Shows these ways, with one of them chosen. */
export function showWays(ways, chosen) {
  byId('ways').replaceChildren(...ways.map(way))
  const radio = document.querySelector(`[name="way"][value="${chosen}"]`)
  if (radio) radio.checked = true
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

/** Whether it is still on the computer. */
export const isThere = program => !(program instanceof nsILocalHandlerApp) || Boolean(program.executable?.exists())

/** A program as { title, note, image, picture }. */
export function describe(program) {
  if (program instanceof nsILocalHandlerApp) return look(program.name, program.executable)
  if (program instanceof nsIGIOHandlerApp) return { title: program.name, image: `moz-icon://${program.id}?size=32` }
  if (program instanceof nsIWebHandlerApp) {
    const { scheme, prePath, displayHost } = Services.io.newURI(program.uriTemplate)
    const image = /^https?$/.test(scheme) ? lazy.getMozRemoteImageURL(`${prePath}/favicon.ico`, { size: 32 }) : null
    return { title: program.name, note: displayHost, image, picture: 'globe' }
  }
  return { title: program.name }
}

/** The program that the computer itself uses for this. It can be without a name. */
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
async function findProgram(title) {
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

/** The button under the ways that leads to all the other programs. `found` gets the one that somebody picks. */
export function offerOthers({ title, note }, question, found) {
  const button = byId('find')
  button.replaceChildren(tileOf('folder-search'), wordsOf(title, note), icon('chevron-right'))
  button.onclick = async () => {
    const program = await findProgram(question)
    if (program) found(program)
  }
}
