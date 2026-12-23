/* The windows over the page stand among the open pages, as in the taskbar of Workflow Repair. Each of them has an
 * entry here from the moment it opens. A press on it puts the window away when it is in front, and brings it
 * to the front when it is not. */

import { everyWindow, spread } from './floating.mjs'
import { head, openList, part } from './list.mjs'
import { iconTile, make, stay } from './make.mjs'
import { SHAPES } from './shapes.mjs'
import { text } from './texts.mjs'

const { windows: words } = text

/** The entries of all windows. It is a part of the list of pages, wherever that stands (rail.mjs). */
export const entries = make('div', { id: 'window-entries', className: 'own strip-part', role: 'toolbar', 'aria-label': words.title })

/** What can be done with all windows at once. Pages that are windows become pages like the others again. */
export const allWindowsPart = () =>
  part({
    id: 'windows',
    lines: [
      { icon: 'layout-grid', words: words.spread, can: () => everyWindow().length > 1, press: spread },
      { icon: 'list-x', words: words.closeAll, can: () => everyWindow().length > 0, press: () => everyWindow().forEach(win => win.end()) },
    ],
  })

const listOf = win => [
  part({
    id: 'window',
    head: head({ picture: iconTile(win.picture), title: win.title }),
    tiles: SHAPES.filter(({ id }) => id !== (win.zone ?? 'window')).map(({ id, icon }) => ({
      icon,
      words: text.click.shapes[id],
      press() {
        win.show()
        win.setZone(id === 'window' ? null : id)
      },
    })),
    lines: [
      win.away ? { icon: 'chevron-up', words: words.bringBack, press: () => win.show() } : { icon: 'minus', words: text.minimise, press: () => win.minimise() },
      { icon: 'x', words: text.close, press: () => win.close() },
    ],
  }),
  allWindowsPart(),
]

/** Lets the entries be put in another order. The one that is held stays where it is, because it has the mouse. The
 * others go around it as soon as the mouse is past their middle. */
function pull(element, { button, pointerId }) {
  if (button) return
  const listen = new AbortController()
  const { signal } = listen
  const isRow = getComputedStyle(entries).flexDirection === 'row'
  const middleOf = other => {
    const { left, top, width, height } = other.getBoundingClientRect()
    return isRow ? left + width / 2 : top + height / 2
  }
  let moved = false
  element.setPointerCapture(pointerId)
  element.addEventListener(
    'pointermove',
    ({ clientX, clientY }) => {
      const at = isRow ? clientX : clientY
      const { previousElementSibling: before, nextElementSibling: after } = element
      if (before && at < middleOf(before)) element.after(before)
      else if (after && at > middleOf(after)) element.before(after)
      else return
      moved = true
      element.toggleAttribute('pulled', true)
    },
    { signal },
  )
  const stop = () => {
    listen.abort()
    element.removeAttribute('pulled')
    // Letting go is no press.
    if (moved) element.addEventListener('click', event => event.stopImmediatePropagation(), { capture: true, once: true })
  }
  for (const type of ['pointerup', 'pointercancel']) element.addEventListener(type, stop, { signal })
}

/** The keyboard stops here once, and goes from one entry to the next with the arrows. */
function stopAt(entry) {
  for (const one of entries.children) one.tabIndex = one === entry ? 0 : -1
}
entries.addEventListener('focusin', ({ target }) => stopAt(target))
entries.addEventListener('keydown', event => {
  const all = [...entries.children]
  const now = all.indexOf(document.activeElement)
  const to = { ArrowRight: now + 1, ArrowDown: now + 1, ArrowLeft: now - 1, ArrowUp: now - 1, Home: 0, End: -1 }[event.key]
  if (to === undefined) return
  event.preventDefault()
  all.at(to % all.length).focus()
})

export function addEntry(win) {
  const element = make(
    'button',
    {
      type: 'button',
      className: 'window-entry',
      on: {
        // Without this a window in front would not be in front any more by the time of the click.
        ...stay,
        pointerdown: event => pull(element, event),
        click: () => (win.isInFront ? win.minimise() : win.show()),
        auxclick: event => event.button === 1 && win.close(),
        contextmenu: event => openList(event, listOf(win)),
      },
    },
    iconTile(win.picture),
    make('span', { className: 'entry-word' }, win.title),
    make('span', { className: 'entry-mark', 'aria-hidden': 'true' }),
  )
  entries.append(element)
  stopAt(entries.firstChild)
  return {
    element,
    /** Shows how its window is now. */
    show() {
      element.ariaPressed = String(win.isInFront)
      element.toggleAttribute('away', win.away)
      element.title = win.away ? `${win.title} (${words.away})` : win.title
    },
    remove() {
      element.remove()
      stopAt(entries.firstChild)
    },
  }
}
