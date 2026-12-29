/* How well the window draws while a whole page moves in it, and what glass of ours over that page costs. */

import { costOf, wait } from './measure.mjs'

export const DRAWINGS = [
  { name: 'a page that scrolls', hasGlass: false },
  { name: 'the same with glass over it', hasGlass: true },
]

/** Over the left half of the page, made as our windows are. */
function layGlass(browser) {
  const { left, top, width, height } = browser.getBoundingClientRect()
  const glass = browser.ownerDocument.createElementNS('http://www.w3.org/1999/xhtml', 'div')
  glass.style = `position: fixed; left: ${left + 40}px; top: ${top + 40}px; width: ${width / 2}px; height: ${height - 80}px; z-index: 9; border-radius: 12px; background: rgb(248 250 252 / 0.6); backdrop-filter: blur(24px) saturate(1.6)`
  browser.ownerDocument.body.append(glass)
  return glass
}

export async function draw(stage, { name, hasGlass }) {
  const glass = hasGlass ? layGlass(stage.browser) : null
  try {
    await stage.scroll()
    await wait(900)
    const before = await stage.drawn()
    const cost = await costOf(3000)
    return { ...cost, name, perSecond: Math.round(((await stage.drawn()) - before) / cost.lasted) }
  } finally {
    glass?.remove()
  }
}
