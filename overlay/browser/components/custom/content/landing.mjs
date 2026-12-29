/* Where a part would land that somebody is pulling over the window. Only sums, no page: every rectangle is { left, top, right, bottom }, and the
 * place that comes out is one that layout.mjs understands. arrange.mjs measures the window and shows what comes out of here. */

import { isBlock, isColumn, mayStand } from './layout.mjs'

/** So close to an edge somebody means it, also when they are a little beside it. */
const NEAR = 14
/** Of the height of a line in a column so much at its top and its bottom means the room between two lines. */
const BETWEEN = 0.28
/** How thick the mark is that shows the place. */
const MARK = 3

const isIn = ({ left, top, right, bottom }, x, y, more = 0) => x >= left - more && x <= right + more && y >= top - more && y <= bottom + more
const middle = ({ left, right }) => (left + right) / 2

/** The place in a line, and a mark that stands upright between two parts. */
function inLine({ rect, parts }, x) {
  const found = parts.findIndex(part => x < middle(part.rect))
  const index = found < 0 ? parts.length : found
  const [before, after] = [parts[index - 1], parts[index]]
  const across = before && after ? (before.rect.right + after.rect.left) / 2 : before ? before.rect.right + MARK : after ? after.rect.left - MARK : rect.left + MARK * 2
  const { top, bottom } = (before ?? after)?.rect ?? rect
  return { at: after ? after.at : before ? before.at + 1 : 0, mark: { left: across - MARK / 2, right: across + MARK / 2, top, bottom } }
}

/** `edges` holds { edge, rect, lines: [{ row, rect, parts: [{ id, at, rect }] }] } for each that can be seen, in the order in which they lie above
 * each other. What cannot be seen is not among it, so each line and each part says which one it is. Gives back { edge, row, at, isNew, mark }, or
 * null where nothing can stand. */
export function landing(edges, id, x, y) {
  const all = edges.filter(({ edge }) => mayStand(id, edge))
  const found = all.find(({ rect }) => isIn(rect, x, y)) ?? all.find(({ rect }) => isIn(rect, x, y, NEAR))
  if (!found) return null
  const { edge, rect, lines } = found
  if (!isColumn(edge)) return { edge, row: 0, isNew: false, ...inLine(lines[0] ?? { rect, parts: [] }, x) }

  const lying = (row, at) => ({ edge, row, at: 0, isNew: true, mark: { left: rect.left + 6, right: rect.right - 6, top: at - MARK / 2, bottom: at + MARK / 2 } })
  if (!lines.length) return lying(0, rect.top + MARK * 3)
  for (const [index, line] of lines.entries()) {
    const { row } = line
    const { top, bottom } = line.rect
    if (y > bottom) continue
    const part = (y - top) / (bottom - top)
    // What needs a line for itself has no neighbours.
    const isAlone = isBlock(id) || line.parts.some(one => isBlock(one.id))
    if (isAlone ? part < 0.5 : part < BETWEEN) return lying(row, index ? (lines[index - 1].rect.bottom + top) / 2 : top)
    if (isAlone || part > 1 - BETWEEN) return lying(row + 1, lines[index + 1] ? (bottom + lines[index + 1].rect.top) / 2 : bottom)
    return { edge, row, isNew: false, ...inLine(line, x) }
  }
  return lying(lines.at(-1).row + 1, lines.at(-1).rect.bottom + MARK)
}

/** The next place for somebody who moves a part with the arrows. The parts that nobody can see are passed over, or a press would seem to do nothing.
 * Null at the end of an edge (beyond). */
export function stepFrom({ edges }, { edge, row, at }, key, isSeen) {
  const lines = edges[edge]
  const line = lines[row]
  const sideways = { ArrowLeft: -1, ArrowRight: 1 }[key]
  const upright = { ArrowUp: -1, ArrowDown: 1 }[key]
  if (sideways) {
    let to = at + sideways
    while (line[to] && !isSeen(line[to])) to += sideways
    return to < 0 || to >= line.length ? null : { edge, row, at: sideways > 0 ? to + 1 : to }
  }
  if (!isColumn(edge) || !upright) return null
  // Out of a line that it shares it goes into one of its own first.
  if (line.length > 1) return { edge, row: upright > 0 ? row + 1 : row, at: 0, isNew: true }
  let to = row + upright
  while (lines[to] && !lines[to].some(isSeen)) to += upright
  return lines[to] ? { edge, row: upright > 0 ? to + 1 : to, at: 0, isNew: true } : null
}

/** The same with Shift: into the line above or below, behind everything that stands there. Null where nothing else can stand in it. */
export function besideFrom({ edges }, id, { edge, row }, key, isSeen) {
  const upright = { ArrowUp: -1, ArrowDown: 1 }[key]
  if (!isColumn(edge) || !upright || isBlock(id)) return null
  const lines = edges[edge]
  let to = row + upright
  while (lines[to] && !lines[to].some(isSeen)) to += upright
  return lines[to] && !lines[to].some(isBlock) ? { edge, row: to, at: lines[to].length, isNew: false } : null
}

/** Which edges lie in the direction of an arrow, the nearest one first. */
const BEYOND = {
  top: { ArrowDown: ['bar', 'bottom'] },
  bar: { ArrowUp: ['top'], ArrowLeft: ['left'], ArrowRight: ['right'], ArrowDown: ['float', 'bottom'] },
  left: { ArrowRight: ['bar', 'right'], ArrowUp: ['top'], ArrowDown: ['bottom'] },
  right: { ArrowLeft: ['bar', 'left'], ArrowUp: ['top'], ArrowDown: ['bottom'] },
  bottom: { ArrowUp: ['float', 'top'], ArrowLeft: ['left'], ArrowRight: ['right'] },
  float: { ArrowUp: ['bar'], ArrowDown: ['bottom'], ArrowLeft: ['left'], ArrowRight: ['right'] },
}

/** Where a part goes at the end of its edge: into the next one that can have it, at the side from which it comes. */
export function beyond({ edges }, id, { edge }, key) {
  const next = BEYOND[edge]?.[key]?.find(one => mayStand(id, one))
  if (!next) return null
  const lines = edges[next] ?? []
  if (isColumn(next)) return { edge: next, row: 0, at: 0, isNew: true }
  return { edge: next, row: 0, at: key === 'ArrowLeft' ? (lines[0]?.length ?? 0) : 0, isNew: false }
}
