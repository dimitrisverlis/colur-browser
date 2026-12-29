/* Something small that opens beside its button and goes away as soon as somebody turns to anything else. */

import { between } from './geometry.mjs'
import { make } from './make.mjs'
import { isInSight } from './parts.mjs'

const MARGIN = 10
const GAP = 6

let open

export function closePopup() {
  open?.element.remove()
  open?.shown.abort()
  open = null
}

/** Below its button if it fits there, otherwise above it, or beside it when the button stands in the middle of a column. In a very low window it
 * gets the side with more room, and what is in it can be moved. Somebody can have put the button away, and then it lies in the corner of the page. */
function place(button, element) {
  const put = (name, value) => element.style.setProperty(name, `${value}px`)
  const { offsetWidth: width, offsetHeight: height } = element
  const across = left => put('left', between(left, MARGIN, innerWidth - width - MARGIN))
  if (!isInSight(button)) {
    const { left, top } = document.getElementById('tabbrowser-tabbox').getBoundingClientRect()
    put('top', top + MARGIN)
    return across(left + MARGIN)
  }
  const { left, right, top, bottom } = button.getBoundingClientRect()
  const below = innerHeight - bottom - GAP - MARGIN
  const above = top - GAP - MARGIN
  const isRoomBehind = right + GAP + width + MARGIN <= innerWidth
  if (height > Math.max(below, above) && height <= innerHeight - 2 * MARGIN && (isRoomBehind || left - GAP - width >= MARGIN)) {
    put('top', between(top, MARGIN, innerHeight - height - MARGIN))
    return across(isRoomBehind ? right + GAP : left - GAP - width)
  }
  const isBelow = height <= below || below >= above
  if (isBelow) put('top', bottom + GAP)
  else put('bottom', innerHeight - top + GAP)
  if (height > (isBelow ? below : above)) put('max-height', isBelow ? below : above)
  return across(left)
}

/** Opens it beside the button, or closes it. `fill` gets a signal that ends with it, and returns what it holds. */
export function togglePopup(button, { id, label, fill }) {
  const isOpen = open?.button === button
  closePopup()
  if (isOpen) return

  const shown = new AbortController()
  const { signal } = shown
  const element = make('div', { id, className: 'popup own', role: 'dialog', tabindex: '-1', 'aria-label': label }, ...fill(signal))
  open = { button, element, shown }
  document.body.append(element)
  place(button, element)
  button.ariaExpanded = 'true'
  signal.addEventListener('abort', () => (button.ariaExpanded = 'false'))

  element.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      closePopup()
      if (isInSight(button)) button.focus()
      else gBrowser.selectedBrowser.focus()
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (!step) return
    event.preventDefault()
    const stops = [...element.querySelectorAll('button:not([disabled])')]
    stops.at((stops.indexOf(document.activeElement) + step) % stops.length).focus()
  })
  const elsewhere = ({ target }) => {
    if (!element.contains(target) && !button.contains(target)) closePopup()
  }
  document.addEventListener('mousedown', elsewhere, { signal, capture: true })
  document.addEventListener('focusin', elsewhere, { signal })
  window.addEventListener('blur', event => event.target === window && closePopup(), { signal })
  element.focus()
}
