/* What every window over the page can do, whether it holds a list of ours or a whole page: lie above the
 * others, be moved and pulled, and fill a side of the space. */

import { between, fit, refit, SMALLEST, snapRect, snapZone, stretch, tiles } from './geometry.mjs'
import { icon, make } from './make.mjs'

const EDGES = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']

const all = new Set()
let layer
let shadow
let highest = 0

export const area = () => ({ width: layer.clientWidth, height: layer.clientHeight })

/** The blue line belongs to the window that has the keyboard, or to none when it is in the page behind. */
export function showActive() {
  for (const win of all) {
    const isActive = win.frame.contains(document.activeElement)
    if (isActive === win.isInFront) continue
    win.frame.toggleAttribute('active', isActive)
    win.changed()
  }
}

/** The space over the page, made for the first window. It is as large as the page. */
export function prepare() {
  if (layer) return layer
  shadow = make('div', { className: 'glass-snap', hidden: true })
  layer = make('div', { id: 'glass-layer', className: 'own' }, shadow)
  document.getElementById('tabbrowser-tabbox').append(layer)

  new ResizeObserver(() => {
    for (const win of all) win.settle()
  }).observe(layer)

  document.addEventListener('focusin', showActive)
  document.addEventListener('focusout', () => setTimeout(showActive))
  return layer
}

/** A window that fills one side leaves the rest of the space to the page behind it. */
function makeRoom() {
  const taken = side => Math.max(0, ...[...all].filter(win => !win.away && win.zone === side).map(win => win.rect.width))
  const left = taken('left')
  const right = taken('right')
  const isRoom = area().width - left - right >= SMALLEST.width
  const space = layer.parentNode
  space.style.setProperty('--room-left', `${isRoom ? left : 0}px`)
  space.style.setProperty('--room-right', `${isRoom ? right : 0}px`)
  space.toggleAttribute('shared', isRoom && left + right > 0)
}

/** Shows where something will land, or nothing. */
export function showLanding(rect) {
  shadow.hidden = !rect
  for (const side of ['left', 'top', 'width', 'height']) if (rect) shadow.style[side] = `${rect[side]}px`
}

export const control = (picture, label, click, className = '') =>
  make('button', { type: 'button', className: `glass-control ${className}`, 'aria-label': label, title: label, on: { click } }, icon(picture))

export const edges = () => EDGES.map(name => make('div', { className: 'glass-edge', dataset: { edges: name } }))

export class Floating {
  /** The side, the corner or the whole space that it fills, or null for a place of its own. */
  zone = null
  share = 0.5
  /** Put away: it is still there, but not to be seen. */
  away = false
  /** Where somebody put it last, and how large the space was then. */
  #own
  /** The box of a page is still there when its window is gone. Nothing of the window may listen to it then. */
  #left = new AbortController()

  constructor(frame, rect) {
    this.frame = frame
    this.free = rect
    all.add(this)
    this.place(rect)
    frame.addEventListener('pointerdown', event => this.#press(event), { capture: true, signal: this.#left.signal })
  }

  place(rect) {
    this.#own = { rect, space: area() }
    this.#lay(rect)
  }

  /** It lies on whole screen pixels, so that the text and the blur stay sharp while it moves. */
  #lay(rect) {
    this.rect = rect
    for (const side of ['left', 'top', 'width', 'height']) {
      this.frame.style[side] = `${Math.round(rect[side] * devicePixelRatio) / devicePixelRatio}px`
    }
  }

  /** The space has another size now. Whoever makes it as it was before finds everything as it was. */
  settle() {
    this.#lay(this.zone ? snapRect(this.zone, area(), this.share) : refit(this.#own.rect, this.#own.space, area()))
    makeRoom()
  }

  raise() {
    this.frame.style.zIndex = String(++highest)
  }

  /** What stands for it in the list of pages. A window that nobody can put away has nothing there. */
  listed = null

  /** Whether it has the keyboard. */
  get isInFront() {
    return this.frame.hasAttribute('active')
  }

  /** For whoever shows elsewhere how this window is: it came to the front or left it, went away or came back. */
  changed() {}

  get height() {
    return Number(this.frame.style.zIndex)
  }

  setZone(zone, share = 0.5) {
    if (!this.zone && zone) this.free = this.rect
    this.zone = zone
    this.share = share
    this.#mark()
    this.place(zone ? snapRect(zone, area(), share) : fit(this.free, area()))
    makeRoom()
  }

  #mark() {
    if (this.zone) this.frame.setAttribute('zone', this.zone)
    else this.frame.removeAttribute('zone')
  }

  /** Puts it away, into the entry that stands for it among the open pages. */
  async putAway() {
    await this.#travel()
    this.away = true
    this.frame.setAttribute('away', '')
    makeRoom()
    this.changed()
  }

  /** And back out of there. */
  bringBack() {
    if (!this.away) return
    this.away = false
    this.frame.removeAttribute('away')
    this.frame.setAttribute('returned', '')
    makeRoom()
    this.changed()
    this.#travel({ isBack: true })
  }

  /** Shows where it goes and where it comes from. */
  async #travel({ isBack = false } = {}) {
    if (!this.listed?.checkVisibility() || matchMedia('(prefers-reduced-motion)').matches) return
    const from = this.frame.getBoundingClientRect()
    const to = this.listed.getBoundingClientRect()
    const x = to.left + to.width / 2 - from.left - from.width / 2
    const y = to.top + to.height / 2 - from.top - from.height / 2
    // Not as `transform`: with that the engine cannot know that the window stays straight, and draws the page anew for each step (docs/speed.md).
    const small = { translate: `${x}px ${y}px`, scale: `${to.width / from.width} ${to.height / from.height}`, opacity: 0.2 }
    await this.frame.animate(isBack ? [small, {}] : [{}, small], { duration: 180, easing: isBack ? 'cubic-bezier(0.2, 0.85, 0.4, 1)' : 'cubic-bezier(0.3, 0, 0.8, 0.15)' }).finished
  }

  /** It is gone, or it is no window any more. */
  leave() {
    this.#left.abort()
    // Somebody may have been pulling it just now.
    showLanding(null)
    all.delete(this)
    makeRoom()
  }

  /* ---- The mouse, a finger or a pen */

  #press(event) {
    this.raise()
    if (event.button !== 0) return
    const { edges: pulled } = event.target.dataset ?? {}
    if (pulled) this.#pull(event, pulled)
    else if (event.target.closest('.glass-bar') && !event.target.closest('button')) this.#drag(event)
  }

  #pull(event, pulled) {
    const isBetween = pulled === { left: 'e', right: 'w' }[this.zone]
    if (!isBetween) {
      this.#follow(event, (dx, dy, from) => {
        this.zone = null
        this.#mark()
        this.place(stretch(from, pulled, dx, dy, area()))
        makeRoom()
      })
      return
    }
    // The line between two halves: what one side gains, the other side gives.
    const other = [...all].find(win => !win.away && win.zone === { left: 'right', right: 'left' }[this.zone])
    this.#follow(event, (dx, dy, from) => {
      const { width } = area()
      const wanted = between(from.width + (this.zone === 'left' ? dx : -dx), SMALLEST.width, width - SMALLEST.width)
      this.setZone(this.zone, wanted / width)
      other?.setZone(other.zone, 1 - wanted / width)
    })
  }

  #drag(event) {
    let zone = null
    this.#follow(
      event,
      (dx, dy, from, move) => {
        const point = layer.getBoundingClientRect()
        const x = move.clientX - point.left
        const y = move.clientY - point.top
        if (this.zone) {
          // Pulled out of a side: its own size again, with the pointer still on the title bar.
          const grip = (x - from.left) / from.width
          this.setZone(null)
          Object.assign(from, this.rect, { left: x - grip * this.rect.width - dx, top: from.top })
        }
        this.place(fit({ ...from, left: from.left + dx, top: from.top + dy }, area()))
        zone = snapZone(x, y, area())
        showLanding(zone && snapRect(zone, area()))
      },
      () => {
        showLanding(null)
        if (zone) this.setZone(zone)
      },
    )
  }

  #follow(event, move, end = () => {}) {
    const from = { ...this.rect }
    const { target, pointerId, clientX, clientY } = event
    const listen = new AbortController()
    let moved = false
    target.setPointerCapture(pointerId)
    target.addEventListener(
      'pointermove',
      next => {
        const dx = next.clientX - clientX
        const dy = next.clientY - clientY
        if (!moved && Math.hypot(dx, dy) < 4) return
        moved = true
        move(dx, dy, from, next)
      },
      { signal: listen.signal },
    )
    const stop = () => {
      listen.abort()
      if (moved) end()
    }
    target.addEventListener('pointerup', stop, { signal: listen.signal })
    target.addEventListener('pointercancel', stop, { signal: listen.signal })
  }
}

/** The windows that can be put next to each other and closed all at once, in the order in which they stand in the
 * list of pages. The guide is not one of them. */
export const everyWindow = () =>
  [...all].filter(win => win.listed).sort((a, b) => (a.listed.compareDocumentPosition(b.listed) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))

/** Puts all of them next to each other, those that were put away too. */
export function spread() {
  const windows = everyWindow()
  const places = tiles(windows.length, area())
  windows.forEach((win, index) => {
    win.show({ focus: false })
    win.setZone(null)
    win.place(fit(places[index], area()))
  })
}

/** The windows that fill one side, and so make the page behind them smaller. */
export const beside = () => [...all].filter(win => !win.away && /^(left|right)$/.test(win.zone))

/** The window on top of all the others that can be seen, or nothing. */
export const topmost = (which = () => true) => [...all].filter(win => !win.away && which(win)).sort((a, b) => b.height - a.height)[0]
