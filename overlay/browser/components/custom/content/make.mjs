/* Small helpers for building our own parts of the browser window. */

const HTML = 'http://www.w3.org/1999/xhtml'

/** Makes an element. `on` holds its listeners, everything else becomes an attribute. */
export function make(tag, properties = {}, ...children) {
  const element = document.createElementNS(HTML, tag)
  const { className, dataset, on = {}, ...attributes } = properties
  if (className) element.className = className
  Object.assign(element.dataset, dataset)
  for (const [name, value] of Object.entries(attributes)) {
    if (value !== undefined && value !== false) element.setAttribute(name, value === true ? '' : value)
  }
  for (const [name, listener] of Object.entries(on)) element.addEventListener(name, listener)
  element.append(...children.filter(child => child !== null && child !== undefined))
  return element
}

const addressOf = name => `url("${import.meta.resolve(`./icons/${name}.svg`)}")`

export function icon(name) {
  const element = make('span', { className: 'glass-icon', 'aria-hidden': 'true' })
  element.style.setProperty('--icon', addressOf(name))
  return element
}

/* ---- The colour of a picture says what kind of work it stands for (tokens.css). Blue is for all others. */

const TONES = {
  green: ['camera', 'check', 'circle-check', 'clipboard-paste', 'download', 'file-down', 'folder-open', 'puzzle', 'shield', 'shield-check'],
  amber: ['bell', 'bookmark', 'highlighter', 'hourglass', 'key-round', 'pin', 'star', 'sun', 'triangle-alert'],
  violet: ['book-open', 'eye', 'eye-off', 'lock', 'moon', 'palette', 'user-round'],
  red: ['copy-minus', 'list-x', 'log-out', 'power', 'scissors', 'shield-alert', 'trash-2', 'x'],
  plain: ['copy', 'ellipsis', 'info', 'pin-off', 'printer', 'settings', 'sliders-horizontal', 'text-select', 'undo-2', 'wrench'],
}

const toneOf = name => Object.keys(TONES).find(tone => TONES[tone].includes(name)) ?? 'blue'

/** A picture on a small tile of its own colour. */
export const iconTile = (name, tone = toneOf(name)) => make('span', { className: 'icon-tile', dataset: { tone } }, icon(name))

/** Gives a line of the engine's own lists such a picture. */
export function pictureLine(line, name) {
  line.style.setProperty('--menuitem-icon', addressOf(name))
  line.dataset.tone = toneOf(name)
}

/** A button that shows only a picture. Its name is there for the mouse and for screen readers. */
export const pictureButton = (picture, label, click, { on, ...properties } = {}) =>
  make(
    'button',
    { type: 'button', className: 'glass-control', 'aria-label': label, title: label, on: { click, ...on }, ...properties },
    icon(picture),
  )

export const wordButton = (label, click, properties = {}) =>
  make('button', { type: 'button', className: 'glass-button', on: { click }, ...properties }, label)

/** For what is pressed with the mouse while the keyboard stays where it is, in a page or in a window. */
export const stay = { mousedown: event => event.preventDefault() }

/** From a private window nothing stays in the clipboard history of Windows. */
export function copy(words) {
  const { PrivateBrowsingUtils } = ChromeUtils.importESModule('resource://gre/modules/PrivateBrowsingUtils.sys.mjs')
  const { Sensitive, NotSensitive } = Ci.nsIClipboardHelper
  const kind = PrivateBrowsingUtils.isWindowPrivate(window) ? Sensitive : NotSensitive
  Cc['@mozilla.org/widget/clipboardhelper;1'].getService(Ci.nsIClipboardHelper).copyString(words, null, kind)
}

/** The part of an address that says whose page it is, in its own letters. */
export function siteOf(address) {
  try {
    return Services.io.newURI(address).displayHost.replace(/^www\./, '')
  } catch {
    return ''
  }
}
