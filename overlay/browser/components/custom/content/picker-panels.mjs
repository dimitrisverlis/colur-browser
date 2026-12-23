/* The panels in which the calendar, the clock and the colours open. What stands in them are pages of their own. From
 * here come their size and their place, and what they want to know about the field. */

import { ask, larger } from './at-field.mjs'

/** A day of birth begins with the year, and some pages suggest colours. */
const QUESTIONS = { DateTimePickerPanel: 'isBirth', ColorPickerPanel: 'colours' }

/** How wide and how high they are, counted in the size of their letters. It is always the same, so nothing jumps. */
const WIDE = 21.75
const HIGH = 26
const GAP = 4

/** A page that is busy just then keeps nobody waiting in front of an empty card. They open without its answer. */
const inTime = answer => Promise.race([answer, new Promise(resolve => setTimeout(resolve, 400))]).catch(() => null)

/** The engine would make them smaller where there is no room for all of it, neither above the field nor under it. Then
 * the last lines would be missing. So they stand beside the field, or over it when it is as wide as the page. At a very
 * wide field they open where it was pressed, because its button is at the other end than its beginning. */
function placeOf([place, left, top, width, height], wide, high, pressedAt) {
  const { availLeft, availTop, availWidth, availHeight } = screen
  const bottom = availTop + availHeight
  const isAtEnd = width > 2 * wide && pressedAt > left + width / 2
  if (Math.max(top - availTop, bottom - top - height) >= high) return [isAtEnd ? 'after_end' : place, left, top, width, height]
  if (Math.max(left - availLeft, availLeft + availWidth - left - width) >= wide) return ['end_before', left, top, width, height]
  return [place, Math.max(left, left + width - wide), bottom - high, wide, 0]
}

export function buildPickerPanels() {
  // Whoever opened them with a key wants to see where the keyboard is.
  let byKeyboard = false
  let pressedAt = 0
  for (const type of ['keydown', 'mousedown']) {
    window.addEventListener(type, ({ screenX = 0 }) => ([byKeyboard, pressedAt] = [type === 'keydown', screenX]), true)
  }

  for (const [id, question] of Object.entries(QUESTIONS)) {
    const panel = document.createXULElement('panel')
    // The engine makes them like this when they are missing (InputPickerParentCommon.sys.mjs), except for the last one:
    // they may slide along the field until all of it is on the screen.
    const how = { id, type: 'arrow', orient: 'vertical', ignorekeys: true, noautofocus: true, consumeoutsideclicks: 'never', level: 'parent', tabspecific: true, flip: 'slide' }
    for (const [name, value] of Object.entries(how)) panel.setAttribute(name, value)

    const { openPopupAtScreenRect } = panel
    panel.openPopupAtScreenRect = (...where) => {
      const usual = document.documentElement.hasAttribute('easy') ? 19 : 16
      const letters = Math.min(usual * larger(), (screen.availHeight - 4 * GAP) / HIGH)
      Object.assign(panel.querySelector('iframe').style, { fontSize: `${letters}px`, width: `${WIDE * letters}px`, height: `${HIGH * letters}px` })
      Object.assign(panel, { byKeyboard, [question]: inTime(ask(question)) })
      const [place, ...rest] = placeOf(where, WIDE * letters + 2 * GAP, HIGH * letters + 2 * GAP, pressedAt)
      panel.toggleAttribute('beside', place === 'end_before')
      openPopupAtScreenRect.call(panel, place, ...rest)
    }
    document.getElementById('mainPopupSet').append(panel)
  }
}
