/* Our own lists as glass windows over the page. One set per browser window. Each has an entry among the open
 * pages, goes into it when it is put away, and comes back out of it. */

import { addEntry } from './entries.mjs'
import { area, control, edges, Floating, prepare, topmost } from './floating.mjs'
import { firstPlace } from './geometry.mjs'
import { icon, make } from './make.mjs'
import { text } from './texts.mjs'
import { claimKeyboard } from './typing.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { BrowserWindowTracker: 'resource:///modules/BrowserWindowTracker.sys.mjs' })

const SIZE = { width: 540, height: 460 }

const windows = new Map()

// The lists follow settings, downloads and extensions, which are still there when the browser window is gone.
window.addEventListener('unload', () => {
  for (const { closed } of windows.values()) closed.abort('unload')
})

// A page can cover a window that came by itself, and let go just under a press: with a small window of its own, with the list of a
// drop-down, or by filling the whole screen. So whenever ours can be seen again, it waits once more.
for (const type of ['activate', 'MozDOMFullscreen:Exited', 'popuphidden']) {
  window.addEventListener(type, ({ target }) => {
    // The small name beside the mouse covers nothing.
    if (target.localName === 'tooltip') return
    for (const win of windows.values()) if (win.isUnasked) win.pause()
  })
}

/** Calls `show` with whatever is told to all windows under this name, for as long as this one is there. */
export function hearAll(name, show) {
  const hear = ({ wrappedJSObject: what }) => show(what)
  Services.obs.addObserver(hear, name)
  window.addEventListener('unload', () => Services.obs.removeObserver(hear, name), { once: true })
}

/** Whether this is the window that was used last, also when it lies on another desktop of Windows. A private one is never meant: what is
 * told to all has nothing to do with it. */
export const isUsedLast = () => lazy.BrowserWindowTracker.getTopWindow({ private: false, allowFromInactiveWorkspace: true }) === window

/** Work can go on when the whole browser window in which somebody asked for it has been closed. What came of it is then told to
 * all windows under a name, and only the one that was used last shows it. */
export const hearLate = (name, show) => hearAll(name, what => isUsedLast() && show(what))

/** The button that opens a window has the id of the window behind `open-`. It is lit while the window is open. */
const buttonOf = id => document.getElementById(`open-${id}`)

class GlassWindow extends Floating {
  #waiting

  /** A simple window has only one button in its title bar, the one that closes it, and no entry in the list. */
  constructor({ id, title, icon: picture, fill, size = SIZE, place = firstPlace, isSimple = false }) {
    const layer = prepare()
    const body = make('div', { className: 'glass-body' })
    const maximise = control('square', text.maximise, () => this.toggleFull())
    const bar = make(
      'header',
      { className: 'glass-bar' },
      icon(picture),
      make('h2', { id: `${id}-title` }, title),
      ...(isSimple ? [] : [control('minus', text.minimise, () => this.minimise(), 'glass-minimise'), maximise]),
      control('x', text.close, () => this.close(), 'glass-close'),
    )
    const frame = make(
      'section',
      { className: 'glass-window', id, role: 'dialog', tabindex: '-1', 'aria-labelledby': `${id}-title` },
      bar,
      body,
      ...edges(),
    )
    super(frame, place(size, area(), windows.size))
    Object.assign(this, { id, title, picture, isSimple, body, bar, maximise })

    frame.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !event.defaultPrevented) this.close()
    })
    // A control that goes away takes the keyboard with it, and the engine tells nobody. The window would look as if it
    // were in use and hear no key any more.
    new MutationObserver(() => {
      const at = document.activeElement
      const isLost = at === document.body || (body.contains(at) && (at.disabled || !at.checkVisibility()))
      if (this.isInFront && isLost) this.takeKeyboard()
    }).observe(body, { childList: true, subtree: true, attributeFilter: ['disabled', 'hidden'] })
    frame.addEventListener('pointerdown', () => body.inert && this.pause())
    // Whoever has pressed something in it knows that it is there.
    body.addEventListener('click', () => (this.isUnasked = false), { capture: true })
    bar.addEventListener('dblclick', event => {
      if (!event.target.closest('button')) this.toggleFull()
    })

    layer.append(frame)
    if (!isSimple) {
      this.entry = addEntry(this)
      this.listed = this.entry.element
    }
    windows.set(id, this)
    this.fill(fill)
  }

  /** Puts something into the window, in place of what it held before. */
  fill(fill) {
    this.closed?.abort()
    this.closed = new AbortController()
    this.body.className = 'glass-body'
    this.body.inert = false
    this.isUnasked = false
    this.beforeClose = null
    this.body.replaceChildren()
    fill(this)
  }

  show({ focus = true } = {}) {
    this.bringBack()
    this.raise()
    if (focus) this.takeKeyboard()
    this.changed()
  }

  /** Gives it to the part that is meant to have it. In a small window that can stand below everything there is to read, and then the person
   * begins at the top. */
  takeKeyboard() {
    const wanted = this.body.querySelector('[autofocus]')
    const [part, body] = [wanted, this.body].map(one => one?.getBoundingClientRect())
    ;(part && part.top >= body.top && part.bottom <= body.bottom ? wanted : this.frame).focus()
    claimKeyboard()
  }

  /** For a window that opens by itself. A page can bring that about and lure somebody to press just where a button of
   * ours appears. So for a moment nothing in it can be pressed, and a press that comes too early makes it wait anew. */
  pause() {
    this.isUnasked = true
    clearTimeout(this.#waiting)
    // The engine would take the keyboard away from whatever has it in there, and give it to nobody.
    if (this.body.contains(document.activeElement)) this.frame.focus()
    this.body.inert = true
    this.#waiting = setTimeout(() => (this.body.inert = false), Services.prefs.getIntPref('security.dialog_enable_delay'))
  }

  async minimise() {
    if (this.isSimple) return this.close()
    const { isInFront } = this
    await this.putAway()
    if (isInFront) turnToNext()
  }

  changed() {
    this.entry?.show()
    const button = buttonOf(this.id)
    if (button) button.ariaPressed = this.away ? null : 'true'
  }

  setZone(zone, share) {
    super.setZone(zone, share)
    const isFull = zone === 'full'
    this.maximise.ariaLabel = this.maximise.title = isFull ? text.restore : text.maximise
    this.maximise.replaceChildren(icon(isFull ? 'copy' : 'square'))
  }

  toggleFull() {
    this.setZone(this.zone === 'full' ? null : 'full')
  }

  /** What fills it can set `beforeClose(go)`, for something that would be lost without a question. When that gives back true it has asked, and calls
   * `go()` as soon as there is an answer. */
  close({ isSure = false } = {}) {
    if (!isSure && this.beforeClose?.(() => this.close({ isSure: true }))) return
    const { isInFront } = this
    this.closed.abort()
    this.leave()
    this.frame.remove()
    this.entry?.remove()
    windows.delete(this.id)
    const button = buttonOf(this.id)
    if (button) button.ariaPressed = null
    if (isInFront) turnToNext()
  }

  end() {
    this.close()
  }
}

/** The keyboard goes to what lies on top now. */
function turnToNext() {
  const next = topmost()
  ;(next instanceof GlassWindow ? next.frame : gBrowser.selectedBrowser).focus()
}

/** The button of a window that is in use closes it again. */
export function toggleWindow(options) {
  const win = windows.get(options.id)
  if (win?.isInFront && !win.away) win.close()
  else openWindow(options)
}

export const closeWindow = id => windows.get(id)?.close()

/** The window in which this part lies. */
export const windowOf = part => windows.get(part.closest('.glass-window')?.id)

/** Opens a window, or brings it to the front when it is open already, then filled `anew` if it holds
 * something else each time. Without focus it does not take the keyboard away from whoever is typing. */
export function openWindow(options, { focus, anew = false } = {}) {
  const known = windows.get(options.id)
  const fill = () => known.fill(options.fill)
  // Whatever somebody is just writing in it is asked about first.
  if (known && anew && !known.beforeClose?.(fill)) fill()
  const win = known ?? new GlassWindow(options)
  win.show({ focus })
  return win
}
