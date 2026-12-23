/* The pages behind the two arrows, by their names: with the right button on one of them. An arrow goes one step,
 * this goes anywhere at once. */

import { openList, part } from './list.mjs'

const MOST = 12
const HOME = /^about:(home|newtab|privatebrowsing|welcome)\b/

/** From the nearest to the farthest, in the direction of the arrow. */
function pagesBehind(step) {
  const { sessionHistory: pages } = gBrowser.selectedBrowser.browsingContext
  const found = []
  for (let at = pages.index + step; at >= 0 && at < pages.count && found.length < MOST; at += step) {
    const { title, URI: address } = pages.getEntryAtIndex(at)
    const isHome = HOME.test(address.spec)
    found.push({ icon: 'house', image: isHome ? null : `page-icon:${address.spec}`, words: title || address.displaySpec, press: () => gBrowser.gotoIndex(at) })
  }
  return found
}

export function buildBackList() {
  // Before the bar opens its own list. Without any pages behind the arrow it does.
  const open = event => {
    const arrow = event.target.closest?.('#back-button, #forward-button')
    const lines = arrow ? pagesBehind(arrow.id === 'back-button' ? -1 : 1) : []
    if (lines.length) openList(event, [part({ id: 'behind', lines })])
  }
  window.addEventListener('contextmenu', open, true)
}
