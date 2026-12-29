/* Lists that open with the right button of the mouse. They are the engine's own kind of list, because only
 * those may reach past the edge of the window. On top stands what was pressed, then the few things that
 * people do with it as large buttons, and the rest as lines. */

import { has } from './features.mjs'
import { chosenLines } from './list-choice.mjs'
import { make, pictureLine } from './make.mjs'

const GLOBE = import.meta.resolve('./icons/globe.svg')

/** The line of Firefox with this id, if it can be used now. Of several ids the first one that can. */
export const lineOf = ids =>
  [ids]
    .flat()
    .map(id => document.getElementById(id))
    .find(line => line && !line.hidden && !line.parentNode.hidden)

export const xul = (tag, className = '') => Object.assign(document.createXULElement(tag), { className })

/** What stands small beside the name of a line. A screen reader reads out only the name, so it belongs to that too. */
export function noteBeside(line, note) {
  line.setAttribute('acceltext', note)
  line.setAttribute('aria-label', `${line.getAttribute('label')}, ${note}`)
}

/** `image` is for a page, which has a picture of its own. `made` gets the line itself, for what is only known later. */
export function entry(className, { icon, image, words, press, checked, disabled, keys, made }) {
  const item = xul('menuitem', `menuitem-iconic ${className}`)
  item.setAttribute('label', words)
  pictureLine(item, icon)
  if (image) {
    item.style.setProperty('--menuitem-icon', `url("${CSS.escape(image)}")`)
    item.dataset.tone = 'page'
  }
  if (keys) noteBeside(item, keys)
  if (disabled) item.setAttribute('disabled', 'true')
  item.toggleAttribute('lit', Boolean(checked))
  item.addEventListener('command', event => {
    event.stopPropagation()
    press()
  })
  made?.(item)
  return item
}

/** Another list behind one line. */
export function deeper(className, { icon, words }, list = xul('menupopup')) {
  const line = xul('menu', `menu-iconic ${className}`)
  line.setAttribute('label', words)
  pictureLine(line, icon)
  line.append(list)
  return line
}

/** Turns { from, can, of, … } into an entry, or into nothing when it makes no sense here. `from` names the line of
 * Firefox that does the work. That one is pressed, and does not appear a second time. `of` says to which of the browser's features it belongs. */
function build(className, options) {
  if (!options) return null
  const { from, can, of, press } = options
  const line = from ? lineOf(from) : null
  if (from ? !line : can && !can()) return null
  line?.setAttribute('taken', '')
  if (!has(of)) return null
  return entry(className, {
    ...options,
    disabled: options.disabled ?? line?.hasAttribute('disabled'),
    checked: options.checked ?? line?.hasAttribute('checked'),
    press: () => (press ? press(line) : line.doCommand()),
  })
}

/** One thing that was pressed: what it is, large buttons, and lines. In a `list` with a name somebody can have put the lines into another order, or
 * some of them away (setting-menus.mjs). */
export function part({ id, list, head, tiles = [], lines = [] }) {
  const group = xul('menugroup', 'click-part')
  group.dataset.part = id
  const row = xul('menugroup', 'click-tiles')
  row.append(...tiles.map(options => build('click-tile', options)).filter(Boolean))
  const [chosen, others] = chosenLines(list, lines)
  // The engine has a line of its own for some of them, and would show that instead.
  for (const { from } of others) if (from) lineOf(from)?.setAttribute('taken', '')
  const rest = chosen.map(options => build('click-line', options)).filter(Boolean)
  if (!row.children.length && !rest.length) return null
  if (head) group.append(head)
  if (row.children.length) group.append(row)
  group.append(...rest)
  return group
}

export function head({ image, picture, title, note, quote }) {
  return make(
    'div',
    { className: quote ? 'click-head click-quote' : 'click-head' },
    image ? make('img', { src: image, alt: '', width: 20, height: 20, on: { error: event => (event.target.src = GLOBE) } }) : null,
    picture ?? null,
    make('span', {}, make('strong', {}, title), note ? make('small', {}, note) : null),
  )
}

function listOf(parts, more) {
  const list = xul('menupopup', 'click-list')
  list.append(...parts.filter(Boolean))
  more(list)
  list.addEventListener('popuphidden', ({ target }) => target === list && list.remove())
  document.getElementById('mainPopupSet').append(list)
  return list
}

/** It hangs from the end of its button, or from its beginning when it would reach out of the window there. */
const SO_WIDE = 260
const hangsFrom = button => (button.getBoundingClientRect().right < SO_WIDE ? 'after_start' : 'after_end')

/** Opens one under this button, also some time after it was pressed. */
export function openUnder(button, parts) {
  const list = listOf(parts, () => {})
  // The press that closes it would open it again when it is on the same button.
  list.setAttribute('consumeoutsideclicks', 'false')
  list.openPopup(button, hangsFrom(button), 0, 4, false, false)
  return list
}

/** Opens a list of ours where the mouse is, or under the button that was pressed, in place of whatever Firefox
 * has there. `more(list)` may still add to it before it is seen. */
export function openList(event, parts, more = () => {}) {
  event.preventDefault()
  event.stopPropagation()
  const list = listOf(parts, more)
  if (event.type === 'click') {
    // The press that closes it would open it again when it is on the same button.
    list.setAttribute('consumeoutsideclicks', 'false')
    // Only a list at the mouse is one of the right button. In such a one the engine also takes that button for a press on a line.
    list.openPopup(event.currentTarget, hangsFrom(event.currentTarget), 0, 4, false, false, event)
  } else list.openPopupAtScreen(event.screenX, event.screenY, true, event)
}
