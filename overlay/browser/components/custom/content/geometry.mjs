/* Where the windows over the page may sit. Only sums, no page: `area` is the size of the space that the
 * windows live in, and a `rect` is { left, top, width, height } inside it. */

export const SMALLEST = { width: 340, height: 220 }
export const MARGIN = 20
const STEP = 28
const EDGE = 26
const CORNER = 90
const GAP = 8

export const between = (value, low, high) => Math.max(low, Math.min(value, Math.max(low, high)))

/** Keeps a window inside the area, smaller if it has to be. */
export function fit(rect, area) {
  const width = Math.min(Math.max(rect.width, SMALLEST.width), area.width)
  const height = Math.min(Math.max(rect.height, SMALLEST.height), area.height)
  return {
    width,
    height,
    left: between(rect.left, 0, area.width - width),
    top: between(rect.top, 0, area.height - height),
  }
}

/** The same window in an area of another size: near the side where it was, or in the middle if it was there. */
export function refit(rect, before, area) {
  const { width, height } = fit(rect, area)
  const follow = (at, size, now, room, space) => (room > size ? (at / (room - size)) * (space - now) : 0)
  return {
    width,
    height,
    left: follow(rect.left, rect.width, width, before.width, area.width),
    top: follow(rect.top, rect.height, height, before.height, area.height),
  }
}

/** A new window opens at the top right, under its button. Each next one steps down and left. */
export function firstPlace(size, area, open) {
  return fit({ ...size, left: area.width - size.width - MARGIN - open * STEP, top: MARGIN + open * STEP }, area)
}

/** Settings and questions open in the middle, with a little of the page around them. */
export function inTheMiddle(size, area) {
  const width = Math.min(size.width, area.width - 48)
  const height = Math.min(size.height, area.height - 48)
  return { width, height, left: (area.width - width) / 2, top: (area.height - height) / 2 }
}

/** A page needs room to be read, and enough has to stay free to see that another page lies behind it. */
export const pageSize = area => ({
  width: Math.round(between(area.width * 0.6, 460, 1100)),
  height: Math.round(between(area.height * 0.8, 340, 960)),
})

/** The part of the area that a window takes when it is dropped with the pointer at this point. */
export function snapZone(x, y, area) {
  const left = x <= EDGE
  const right = x >= area.width - EDGE
  if (left || right) {
    const side = left ? 'left' : 'right'
    if (y <= CORNER) return `top-${side}`
    if (y >= area.height - CORNER) return `bottom-${side}`
    return side
  }
  return y <= EDGE / 2 ? 'full' : null
}

/** `share` is how much of the width a window at the side takes. The odd pixel goes to the right and to
 * the bottom, so that two halves always meet. */
export function snapRect(zone, area, share = 0.5) {
  const isLeft = zone.endsWith('left')
  const toLeft = Math.floor(area.width * (isLeft ? share : 1 - share))
  const halfHeight = Math.floor(area.height / 2)
  const horizontal = isLeft ? { left: 0, width: toLeft } : { left: toLeft, width: area.width - toLeft }
  if (zone === 'full') return { left: 0, top: 0, width: area.width, height: area.height }
  if (zone.startsWith('top')) return { ...horizontal, top: 0, height: halfHeight }
  if (zone.startsWith('bottom')) return { ...horizontal, top: halfHeight, height: area.height - halfHeight }
  return { ...horizontal, top: 0, height: area.height }
}

/** Places for this many windows next to and under each other, so that each one can be seen. The last row
 * fills the whole width too. */
export function tiles(count, area) {
  const columns = Math.ceil(Math.sqrt(count))
  const rows = Math.ceil(count / columns)
  const height = area.height / rows
  return Array.from({ length: count }, (_, index) => {
    const row = Math.floor(index / columns)
    const width = area.width / (row === rows - 1 ? count - row * columns : columns)
    const left = (index - row * columns) * width
    return { left: left + GAP / 2, top: row * height + GAP / 2, width: width - GAP, height: height - GAP }
  })
}

/** Pulls one or two edges. `edges` holds the letters n, s, e and w. */
export function stretch(rect, edges, dx, dy, area) {
  let { left, top } = rect
  let right = left + rect.width
  let bottom = top + rect.height
  if (edges.includes('w')) left = between(left + dx, 0, right - SMALLEST.width)
  if (edges.includes('e')) right = between(right + dx, left + SMALLEST.width, area.width)
  if (edges.includes('n')) top = between(top + dy, 0, bottom - SMALLEST.height)
  if (edges.includes('s')) bottom = between(bottom + dy, top + SMALLEST.height, area.height)
  return { left, top, width: right - left, height: bottom - top }
}
