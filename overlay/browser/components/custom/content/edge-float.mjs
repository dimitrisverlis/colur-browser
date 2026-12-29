/* The edge that is none: a small bar over the page, wherever somebody has put it. It is dragged by its grip, and near a side, a corner or the middle
 * it goes right there. Where it is stands in the description as two parts of the page, so it keeps its place in a window of any size. */

import { ARRANGED, layoutNow } from './edges.mjs'
import { between } from './geometry.mjs'
import { make } from './make.mjs'
import { keepOwn } from './setting-arrange.mjs'

/** What the description calls it. */
const FLOAT = 'float'
/** So near to one of these places it goes there. */
const NEAR = 28
/** So much of the page is seen between it and the sides. */
const APART = 12
/** In the middle above, until somebody says otherwise. */
const FIRST = { across: 0.5, down: 0 }

/** Whatever stands there, it is somewhere on the page. */
function spotOf({ ways }) {
  const { across, down } = { ...FIRST, ...ways?.[FLOAT] }
  const part = (value, usual) => (Number.isFinite(value) ? between(value, 0, 1) : usual)
  return { across: part(across, FIRST.across), down: part(down, FIRST.down) }
}

export function buildFloat() {
  const float = document.getElementById('edge-float')
  const space = document.getElementById('tabbrowser-tabbox')
  const grip = make('span', { className: 'float-grip' })
  float.prepend(grip)

  /** How far it can go in each direction. */
  const room = () => ({ width: space.clientWidth - float.offsetWidth - 2 * APART, height: space.clientHeight - float.offsetHeight - 2 * APART })

  function place({ across, down } = spotOf(layoutNow())) {
    if (float.hidden) return
    const { width, height } = room()
    float.style.left = `${Math.round(APART + Math.max(0, width) * across)}px`
    float.style.top = `${Math.round(APART + Math.max(0, height) * down)}px`
  }

  grip.addEventListener('pointerdown', event => {
    if (event.button) return
    event.preventDefault()
    const { pointerId, clientX: fromX, clientY: fromY } = event
    const [left, top] = [float.offsetLeft, float.offsetTop]
    const listen = new AbortController()
    const how = { signal: listen.signal }
    let spot = null
    grip.setPointerCapture(pointerId)
    const along = (value, whole) => {
      const found = [0, 0.5, 1].find(one => Math.abs(value - one * whole) < NEAR)
      return found ?? between(value / whole, 0, 1)
    }
    grip.addEventListener('pointermove', ({ clientX, clientY }) => {
      const { width, height } = room()
      spot = { across: along(left - APART + clientX - fromX, Math.max(1, width)), down: along(top - APART + clientY - fromY, Math.max(1, height)) }
      place(spot)
    }, how)
    const stop = () => {
      listen.abort()
      if (!spot) return
      const layout = layoutNow()
      const short = value => Math.round(value * 1000) / 1000
      keepOwn({ ...layout, ways: { ...layout.ways, [FLOAT]: { ...layout.ways?.[FLOAT], across: short(spot.across), down: short(spot.down) } } })
    }
    for (const type of ['pointerup', 'pointercancel']) grip.addEventListener(type, stop, how)
  })

  const sizes = new ResizeObserver(() => place())
  for (const one of [space, float]) sizes.observe(one)
  const arranged = where => where === window && place()
  Services.obs.addObserver(arranged, ARRANGED)
  window.addEventListener('unload', () => Services.obs.removeObserver(arranged, ARRANGED))
}
