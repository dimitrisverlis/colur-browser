/* Windows that come by themselves while somebody types into a field of ours in another one (typing.mjs). With the very press by which somebody asks for their
 * passwords a page can open a small window of its own, and a moment later that one has the keyboard. To take the keyboard back is not enough: it takes a
 * moment everywhere, and on some systems no window can. So such a window hears no key. What is typed there goes to where it was meant, until a hand has
 * pressed in it, or nobody types there any more. */

/** For five seconds after a press a page can open one. It can take a moment more until it is there. */
const RECENT = 6000
/** One can come right under the mouse, just when somebody presses. */
const TOO_SOON = 1000
/** So long after it was told to a window has gone behind the other one, where that is possible at all. */
const PATIENCE = 600

/** Every window of the browser, and what it says about itself: { typing, hasCalled, take, takeBack } (typing.mjs). */
const all = new Map()
/** When a window came, which one was in front then, and whether a hand had called it. */
const came = new WeakMap()
/** When a hand has pressed in a window last. */
const pressed = new WeakMap()

Services.ww.registerNotification((window, topic) => {
  if (topic !== 'domwindowopened') return
  const { activeWindow } = Services.focus
  came.set(window, { at: ChromeUtils.now(), before: activeWindow && Cu.getWeakReference(activeWindow), isCalled: [...all.values()].some(({ hasCalled }) => hasCalled()) })
})

/** Whether a page has asked for it. */
function isOfPage({ docShell }) {
  const { initialOpenWindowInfo } = docShell?.treeOwner?.QueryInterface(Ci.nsIInterfaceRequestor).getInterface(Ci.nsIAppWindow) ?? {}
  return Boolean(initialOpenWindowInfo)
}

/** Whether this window has to leave that one alone. A page can bring its windows to the front again at any time, so while somebody types something secret
 * this holds for all of them. */
function disturbs(window, typist) {
  const about = came.get(window)
  const typing = window !== typist && all.get(typist)?.typing()
  if (!about || !typing || pressed.get(window) > typing.since) return false
  // One of them can open the next.
  const before = about.before?.get()
  if (!before || (before !== typist && !disturbs(before, typist))) return false
  if (isOfPage(window)) return typing.isSecret || about.at > typing.since - RECENT
  return about.at > typing.since && !about.isCalled
}

const typistOf = window => window && [...all.keys()].find(one => disturbs(window, one))

/** Whether it hears no keys now. */
export const isMuted = window => Boolean(typistOf(window))

/** What was typed there goes to where it was meant. */
export const passOn = (window, event) => all.get(typistOf(window))?.take(event)

/** Such a window has come to the front. The other one takes the keyboard back, and where no window can do that, this one goes out of the way. */
export function sendBack(window) {
  all.get(typistOf(window))?.takeBack()
  window.setTimeout(() => Services.focus.activeWindow === window && isMuted(window) && window.minimize(), PATIENCE)
}

/** A hand has pressed in it. */
export function noteHand(window) {
  if (isMuted(window)) {
    if (ChromeUtils.now() - came.get(window).at < TOO_SOON) return
    window.focus()
  }
  pressed.set(window, ChromeUtils.now())
}

export function join(window, about) {
  all.set(window, about)
  window.addEventListener('unload', () => all.delete(window), { once: true })
}
