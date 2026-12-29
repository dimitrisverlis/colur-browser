/* In a narrow window, or when somebody has put very much into one line, not all of it fits there. What stands last goes first, and waits in a list
 * behind a button at the end of the line. That is only so in a window that somebody has arranged: the usual one knows by itself what it can do
 * without (bar.css), and in a column there is always more room below. */

import { words } from './arrange-words.mjs'
import { ARRANGED, layoutNow } from './edges.mjs'
import { openList, part } from './list.mjs'
import { pictureButton } from './make.mjs'
import { choiceOf } from './part-list.mjs'

const root = document.documentElement

/** These are there whatever happens. Extensions can do a lot, so nobody has to look for them. The pages, the windows and the favourites make themselves
 * smaller, and the address too, up to a point. */
const STAY = ['address', 'pages', 'windows', 'favourites', 'menu', 'addons', 'controls']
/** They only keep things apart, so nobody misses them. */
const isFiller = ({ dataset }) => /^(space|gap|line):|^clock$/.test(dataset.part)

/** What shares one line: the edge itself where the pages stand in it, and otherwise its only line. */
const boxOf = edge => (edge.id === 'TabsToolbar' ? edge : edge.querySelector('.line'))

/** A button inside of a part, or the part itself. */
const buttonIn = one => [one, ...one.querySelectorAll('toolbarbutton, button')].find(each => each.matches('toolbarbutton, button') && getComputedStyle(each).display !== 'none') ?? one

export function buildFit() {
  const rests = new Map()
  /** The one that somebody has taken out of the list last. It has its place in the line now, and whatever it opens can hang from it. */
  let taken = null

  const press = one => {
    taken = one
    fitAll()
    // The engine listens for this one in a way of its own (addons-button.mjs).
    if (one.dataset.part === 'addons') gUnifiedExtensions.togglePanel()
    else buttonIn(one).click()
  }

  /** The button for the others, at the end of this line. The buttons of the window keep the corner. */
  function restOf(box, last) {
    if (!rests.has(box)) {
      const open = event => {
        const hidden = [...box.querySelectorAll('[squeezed]')].filter(one => !isFiller(one))
        const { ways = {} } = layoutNow()
        const lineOf = one => {
          const { title, picture, image } = choiceOf(one.dataset.part ?? `addon:${one.dataset.extensionid}`, ways[one.dataset.part])
          return { icon: picture, image, words: title, disabled: Boolean(buttonIn(one).disabled), press: () => press(one) }
        }
        openList(event, [part({ id: 'rest', lines: hidden.map(lineOf) })])
      }
      rests.set(box, pictureButton('chevrons-right', words.rest, open, { className: 'glass-control line-rest' }))
    }
    const rest = rests.get(box)
    if (last?.dataset.part === 'controls') last.before(rest)
    else if (last) last.after(rest)
    else box.append(rest)
    return rest
  }

  /** So much of it has to go that the rest fits. */
  function fit(box) {
    const lines = box.matches('.line') ? [box] : [...box.querySelectorAll(':scope > .line')]
    const all = lines.flatMap(line => [...line.children].filter(one => one.matches('[data-part], .unified-extensions-item')))
    for (const one of all) one.removeAttribute('squeezed')
    box.removeAttribute('tight')
    if (rests.has(box)) rests.get(box).hidden = true
    const isTooMuch = () => box.scrollWidth > box.clientWidth + 1
    if (root.getAttribute('arranged') !== 'own' || !isTooMuch()) return
    const rest = restOf(box, lines.at(-1)?.contains(all.at(-1)) ? all.at(-1) : null)
    const canGo = all.filter(one => one !== taken && !STAY.includes(one.dataset.part) && one.checkVisibility())
    // What only keeps things apart goes before anything else.
    const inTurn = [...canGo.filter(isFiller), ...canGo.filter(one => !isFiller(one)).reverse()]
    for (const one of inTurn) {
      one.setAttribute('squeezed', '')
      rest.hidden = isFiller(one)
      if (!isTooMuch()) return
    }
    // Then the address gives way too, except for its lock (bar.css).
    box.toggleAttribute('tight', true)
  }

  const boxes = () => ['#edge-top', '#TabsToolbar', '#nav-bar', '#edge-bottom'].map(id => document.querySelector(id)).filter(edge => edge.checkVisibility()).map(boxOf).filter(Boolean)
  const fitAll = () => boxes().forEach(fit)

  // The window gets smaller, or a button comes and goes with the page.
  const sizes = new ResizeObserver(fitAll)
  const follow = where => {
    if (where !== window) return
    sizes.disconnect()
    for (const [box, rest] of rests) if (!box.isConnected) rests.delete(box) && rest.remove()
    fitAll()
    if (root.getAttribute('arranged') !== 'own') return
    for (const box of boxes()) for (const one of [box, ...box.querySelectorAll('[data-part], .unified-extensions-item')]) sizes.observe(one)
  }
  follow(window)
  Services.obs.addObserver(follow, ARRANGED)
  window.addEventListener('unload', () => Services.obs.removeObserver(follow, ARRANGED))
}
