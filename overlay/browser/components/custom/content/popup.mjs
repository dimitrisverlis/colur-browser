/* Something small that opens under its button and goes away as soon as somebody turns to anything else. */

import { between } from './geometry.mjs'
import { make } from './make.mjs'

const MARGIN = 10

let open

export function closePopup() {
  open?.element.remove()
  open?.shown.abort()
  open = null
}

/** Opens it under the button, or closes it. `fill` gets a signal that ends with it, and returns what it holds. */
export function togglePopup(button, { id, label, fill }) {
  const isOpen = open?.button === button
  closePopup()
  if (isOpen) return

  const shown = new AbortController()
  const { signal } = shown
  const element = make('div', { id, className: 'popup own', role: 'dialog', tabindex: '-1', 'aria-label': label }, ...fill(signal))
  open = { button, element, shown }
  document.body.append(element)
  const { left, bottom } = button.getBoundingClientRect()
  element.style.top = `${bottom + 6}px`
  element.style.left = `${between(left, MARGIN, innerWidth - element.offsetWidth - MARGIN)}px`
  button.ariaExpanded = 'true'
  signal.addEventListener('abort', () => (button.ariaExpanded = 'false'))

  element.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      closePopup()
      button.focus()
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
