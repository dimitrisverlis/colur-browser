/* Edges that wait until the mouse comes to them. The page has their room, and they lie over it while they are there (edges.css). One stays for as long
 * as somebody needs it: while they write in it or go through it with the keyboard, while a list of it is open, and while they drag something.
 *
 * On the whole screen (F11) the engine does the same with all of them together (rail.mjs), except where they stay beside the page. */

import { ARRANGED, hidesNow, hostOf, setButtonsGone } from './edges.mjs'

/** Whoever hears this knows that an edge has come or gone, and with it whatever stands there. */
export const EDGES_MOVED = 'custom-edges-moved'

/** Somebody who only passes by means nothing, and nobody loses an edge because of a clumsy move. */
const [COMES, GOES] = [90, 340]
/** So near to the side of the window the mouse has to be. At the top the first few points belong to Windows, which makes the window larger there. */
const NEAR = { left: 7, right: 7, top: 15, bar: 15, bottom: 9 }
/** So far beside an edge it may go while that is there. */
const AROUND = 36

/** Whether somebody has something in their hand now. The engine also tells of a drag that never becomes one, and then not of its end. */
const isDragging = () => Boolean(Cc['@mozilla.org/widget/dragservice;1'].getService(Ci.nsIDragService).getCurrentSession(window))

/** What is open over the window without having come out of one of its edges. */
const NOTHING = '#tab-preview-panel, #PopupAutoComplete, #notification-popup, tooltip'

export function buildHiding() {
  /** Those that come and go together: { edges, isNear, isThere }. The bar and what lies above it have the same way in. */
  let groups = []
  let isPopupOpen = false
  let isPressed = false

  const hostsOf = ({ edges }) => edges.map(hostOf)
  const has = (group, part) => hostsOf(group).some(host => host.contains(part))

  function isHeld(group) {
    const at = document.activeElement
    if (has(group, at) && !gURLBar.contains(at) && at.matches(':focus-visible, input')) return true
    // What has opened by a key, while nobody was near, does not bring its edge.
    const hasOpened = () => hostsOf(group).some(host => host.querySelector('[open]:not(.kept-item), [aria-expanded="true"]:not(.kept-item)'))
    return group.isThere && (isPopupOpen || isPressed || isDragging() || hasOpened())
  }

  function set(group, isThere) {
    clearTimeout(group.timer)
    group.timer = 0
    if (group.isThere === isThere) return
    group.isThere = isThere
    for (const host of hostsOf(group)) host.toggleAttribute('gone', !isThere)
    setButtonsGone(groups.some(one => !one.isThere && hostsOf(one).some(host => host.querySelector('[data-part="controls"]'))))
    window.dispatchEvent(new CustomEvent(EDGES_MOVED))
  }

  const should = group => group.isNear || isHeld(group)
  function settle(group) {
    const wanted = should(group)
    if (wanted === group.isThere) {
      clearTimeout(group.timer)
      group.timer = 0
    } else if (!group.timer) group.timer = setTimeout(() => ((group.timer = 0), set(group, should(group))), wanted ? COMES : GOES)
  }
  const settleAll = () => groups.forEach(settle)

  /** Where the mouse has to be for this one, in the window. */
  function rectOf(group) {
    const [edge] = group.edges
    const { innerWidth: wide, innerHeight: high } = window
    // Outside of the window it can still be on its way.
    const all = { left: -60, top: -60, right: wide + 60, bottom: high + 60 }
    if (edge === 'float') {
      const { left, top, right, bottom } = hostOf(edge).getBoundingClientRect()
      return { left: left - AROUND, top: top - AROUND, right: right + AROUND, bottom: bottom + AROUND }
    }
    if (group.isThere) {
      const rects = hostsOf(group).map(host => host.getBoundingClientRect())
      const side = { left: 'right', top: 'bottom', bar: 'bottom', right: 'left', bottom: 'top' }[edge]
      const far = side === 'left' || side === 'top' ? Math.min(...rects.map(rect => rect[side])) - AROUND : Math.max(...rects.map(rect => rect[side])) + AROUND
      return { ...all, [side]: far }
    }
    const near = NEAR[edge]
    if (edge === 'left') return { ...all, right: near }
    if (edge === 'right') return { ...all, left: wide - near }
    if (edge === 'bottom') return { ...all, top: high - near }
    // The bar begins below what always lies above it, and beside a column that is always there.
    const { left, right, bottom } = gNavToolbox.getBoundingClientRect()
    return { ...all, left, right, bottom: Math.max(0, bottom) + near }
  }

  /** The engine follows the mouse for us, also over the page (MousePosTracker). */
  const listenerOf = group => ({
    getMouseTargetRect: () => rectOf(group),
    onMouseEnter() {
      group.isNear = true
      settle(group)
    },
    onMouseLeave() {
      group.isNear = false
      settle(group)
    },
  })

  function begin() {
    const hides = hidesNow()
    const key = hides.join(' ')
    // The very same ones can be another element now, when the pages have gone to another edge.
    const hosts = hides.map(hostOf)
    if (groups.key === key && groups.hosts.every((host, at) => host === hosts[at])) return
    for (const { listener, timer } of groups) {
      MousePosTracker.removeListener(listener)
      clearTimeout(timer)
    }
    for (const host of document.querySelectorAll('[data-edge][gone]')) host.removeAttribute('gone')
    const areBoth = hides.includes('top') && hides.includes('bar')
    groups = hides.filter(edge => !(areBoth && edge === 'bar')).map(edge => ({ edges: areBoth && edge === 'top' ? ['top', 'bar'] : [edge], isNear: false, isThere: true, timer: 0 }))
    Object.assign(groups, { key, hosts })
    setButtonsGone(false)
    for (const group of groups) {
      group.listener = listenerOf(group)
      MousePosTracker.addListener(group.listener)
      if (!should(group)) set(group, false)
    }
    window.dispatchEvent(new CustomEvent(EDGES_MOVED))
  }

  // Whoever comes to something there with the keyboard has to see it at once.
  document.addEventListener('focusin', ({ target }) => {
    for (const group of groups) if (has(group, target) && isHeld(group)) set(group, true)
    settleAll()
  })
  document.addEventListener('focusout', () => setTimeout(settleAll))

  const isOurs = ({ target }) => target.ownerDocument === document && !target.matches(NOTHING)
  window.addEventListener('popupshown', event => isOurs(event) && ((isPopupOpen = true), settleAll()))
  window.addEventListener('popuphidden', event => {
    if (!isOurs(event)) return
    isPopupOpen = [...document.querySelectorAll('menupopup, panel')].some(one => one !== event.target && one.state === 'open' && !one.matches(NOTHING))
    settleAll()
  })
  // The buttons say so when something of ours has opened out of them (popup.mjs).
  new MutationObserver(settleAll).observe(document.documentElement, { subtree: true, attributeFilter: ['aria-expanded', 'open'] })
  for (const type of ['dragend', 'drop']) window.addEventListener(type, () => setTimeout(settleAll), true)
  window.addEventListener('pointerdown', () => (isPressed = true), true)
  for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, () => ((isPressed = false), settleAll()), true)
  // The mouse has left the window, perhaps through that very side. When it comes back the engine tells us anew.
  document.documentElement.addEventListener('mouseleave', () => {
    for (const group of groups) {
      group.isNear = false
      group.listener._hover = false
    }
    settleAll()
  })

  begin()
  const arranged = where => where === window && begin()
  Services.obs.addObserver(arranged, ARRANGED)
  window.addEventListener('unload', () => Services.obs.removeObserver(arranged, ARRANGED))
}
