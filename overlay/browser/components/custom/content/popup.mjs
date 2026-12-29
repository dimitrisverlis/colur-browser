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

/** A button as high as this is a whole piece of the window, such as a part of the home page (arrange.mjs). */
const HIGH = 120

/** Below its button if it fits there, otherwise above it, or beside it when the button stands in the middle of a column. A button that is itself a
 * large piece has room for it, and otherwise it gets the side with more room. It never reaches out of the window: what does not fit can be moved.
 * Somebody can have put the button away, and then it lies in the corner of the page. */
function place(button, element) {
  const { style, scrollTop } = element
  const put = (name, value) => style.setProperty(name, `${value}px`)
  for (const name of ['left', 'top', 'bottom', '--room']) style.removeProperty(name)
  const { offsetWidth: width, offsetHeight: height } = element
  const across = left => put('left', between(left, MARGIN, innerWidth - width - MARGIN))
  const down = top => {
    put('top', top)
    put('--room', innerHeight - top - MARGIN)
  }
  const inside = top => down(between(top, MARGIN, innerHeight - height - MARGIN))

  const isThere = isInSight(button)
  const { left, right, top, bottom } = (isThere ? button : document.getElementById('tabbrowser-tabbox')).getBoundingClientRect()
  const below = innerHeight - bottom - GAP - MARGIN
  const above = top - GAP - MARGIN
  const beside = right + GAP + width + MARGIN <= innerWidth ? right + GAP : left - GAP - width
  const isTight = height > Math.max(below, above)
  if (!isThere || (isTight && beside < MARGIN && bottom - top > HIGH)) {
    across(left + MARGIN)
    inside(top + MARGIN)
  } else if (isTight && beside >= MARGIN) {
    across(beside)
    inside(top)
  } else {
    across(left)
    if (height <= below || below >= above) down(bottom + GAP)
    else {
      put('bottom', innerHeight - top + GAP)
      put('--room', above)
    }
  }
  element.scrollTop = scrollTop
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
  // Part of what it holds can come a moment later, and then it may need another place. As soon as somebody has touched it, it stays where it is.
  let isStill = false
  const sizes = new ResizeObserver(() => requestAnimationFrame(() => signal.aborted || isStill || place(button, element)))
  sizes.observe(element)
  signal.addEventListener('abort', () => sizes.disconnect())
  for (const name of ['pointermove', 'keydown']) element.addEventListener(name, () => (isStill = true), { signal, once: true })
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
