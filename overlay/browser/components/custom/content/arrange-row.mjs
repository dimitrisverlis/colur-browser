/* The row for the arrangement of the window: a small drawing of each one, made out of its own description, so it always shows what somebody gets.
 * Where there is little room, in the menu and in the box, there are only names. */

import { isBlock, isColumn, PAGES } from './layout.mjs'
import { make, wordButton } from './make.mjs'

/** What a part looks like from far away (settings.css). */
function shapeOf(id) {
  const kind = id.split(':')[0]
  if (['space', 'gap', 'line'].includes(kind)) return kind
  if (id === 'address' || id === 'search') return 'field'
  if (id === 'menu') return 'name'
  if (id === 'kept:tiles') return 'tiles'
  return id === PAGES ? 'pages' : isBlock(id) ? null : 'dot'
}

/** Others have nothing to show most of the time. */
const isSeen = id => !['favourites', 'reading', 'forget', 'windows', 'controls'].includes(id)

const drawLine = ids => {
  const shapes = ids.filter(isSeen).map(shapeOf).filter(Boolean)
  return shapes.length ? make('span', {}, ...shapes.map(shape => make('i', { dataset: { shape } }))) : null
}

/** The whole window, as small as a stamp. */
export function drawingOf(layout) {
  const edge = name => {
    const lines = (layout.edges[name] ?? []).map(drawLine)
    return lines.some(Boolean) ? make('span', { className: isColumn(name) ? 'mini-column' : 'mini-line', dataset: { mini: name } }, ...lines) : null
  }
  const hides = layout.hides ?? []
  return make('span', { className: 'mini', 'aria-hidden': 'true', ...(hides.length && { dataset: { hides: hides.join(' ') } }) }, ...['top', 'left', 'bar', 'right', 'bottom'].map(edge))
}

/** One of them, to be chosen. `one` is what the setting has about it (setting-arrange.mjs). */
export const arrangeCard = ({ value, title, layout }, { options, isChosen, choose, small }) =>
  make(
    'button',
    { type: 'button', role: 'radio', className: 'set-choice', 'aria-checked': String(isChosen), title, dataset: { value }, on: { click: () => choose(value) } },
    small ? null : drawingOf(layout),
    make('span', {}, title ?? options[value]),
  )

export function arrangeRow(parts, { title, options, byHand }, { ready, open }, choose, { small }) {
  const choices = make('span', { className: 'set-choices', role: 'radiogroup', 'aria-label': title })
  const element = make('div', { className: 'set-row', dataset: { look: small ? 'pills' : 'arrangements' }, many: true }, parts, choices, small ? null : wordButton(byHand, open))
  return {
    element,
    /** Somebody's own ones change with every change that they make, so all are drawn anew. */
    show(value) {
      const { value: used } = choices.contains(document.activeElement) ? document.activeElement.dataset : {}
      choices.replaceChildren(...ready().map(one => arrangeCard(one, { options, isChosen: one.value === value, choose, small })))
      if (used) choices.querySelector(`[data-value="${CSS.escape(used)}"]`)?.focus()
    },
  }
}
