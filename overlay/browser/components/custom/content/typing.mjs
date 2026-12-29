/* Whoever types into a window of ours keeps the keyboard. A page can bring up a message, a question for a name, another page or a small window of its
 * own at any moment, and each of these takes the keyboard. The rest of a main password would go there, letter by letter. So only a hand takes it away
 * from a field of ours, and whatever comes by itself waits behind. A window that has come that way hears nothing meanwhile (uncalled.sys.mjs), and a letter
 * that is typed just then still goes into the field. */

const { isMuted, join, noteHand, passOn, sendBack } = ChromeUtils.importESModule('resource://custom/uncalled.sys.mjs')

const FIELDS = '.glass-window :is(input, textarea)'

/** So long after a press or one of the keys for going elsewhere it is that hand which has moved the keyboard. A whole window takes longer to come. */
const SOON = 300
const LATER = 1500
const LEADS = ['Tab', 'Enter', 'Escape']
/** Keys that only do something in the field itself, also together with Ctrl. With Greek letters on them only their place says which ones they are. */
const EDITS = /^(Control|Alt|AltGraph|Meta|Shift|[acvxyz]|Arrow\w+|Home|End|Insert|Delete|Backspace)$/i
const isEdit = ({ key, code }) => EDITS.test(key) || (/^[^ -~]$/.test(key) && /^Key[ACVXYZ]$/.test(code))

let last = -Infinity
const isByHand = within => ChromeUtils.now() - last < within

/** The field that has the keyboard, or had it when something took it away without a hand, and since when. */
let field = null
let since = 0

/** A page, or a message of one. */
const isPage = part => part?.localName === 'browser'
const isSecret = part => part.type === 'password'
/** Something can cover a field for a moment. One for a secret counts as long as it is there at all, and nobody has put its window away. */
const isHere = part => Boolean(part?.isConnected && part.matches?.(FIELDS)) && (isSecret(part) ? !part.closest('[away]') : part.checkVisibility())

/** Where somebody types in this window. */
const current = () => [document.activeElement, field].find(isHere)
const isStolen = () => isHere(field) && document.activeElement !== field

/** With the third key of many keyboards, or with the option key of a Mac, signs are written. */
const isSign = event => [...event.key].length === 1 && (event.getModifierState('AltGraph') || (AppConstants.platform === 'macosx' && event.altKey && !event.ctrlKey && !event.metaKey))
const isShortcut = event => (event.ctrlKey || event.altKey || event.metaKey) && !isSign(event)

/** Whether this can lead from where somebody types to a page. In a field for a secret, and around it in the same window, no press does that and no key
 * but those that the whole browser knows. Otherwise a page would only have to wait for the next one. */
function leadsAway(event) {
  const at = current()
  const isAtSecret = Boolean(at) && isSecret(at)
  if (event.type === 'pointerdown') return !(isAtSecret && event.target.closest?.('.glass-window') === at.closest('.glass-window'))
  if (/^F\d/.test(event.key) || (isShortcut(event) && !isEdit(event))) return true
  return !isAtSecret && (LEADS.includes(event.key) || isShortcut(event))
}

/** A letter that somebody has typed while something else had the keyboard goes into the field after all. */
function take(event) {
  const at = current()
  if (!at || event.type !== 'keydown' || isShortcut(event)) return
  const isBack = event.key === 'Backspace'
  if ([...event.key].length !== 1 && !isBack) return
  const { selectionStart: from, selectionEnd: to } = at
  at.setRangeText(isBack ? '' : event.key, isBack && from === to ? Math.max(0, from - 1) : from, to, 'end')
  at.dispatchEvent(new Event('input', { bubbles: true }))
}

function takeBack() {
  const at = current()
  window.focus()
  at?.focus()
}

/** One of our windows has opened and wants the keyboard. Something of a page can have come to the front in the same moment. */
export const claimKeyboard = () => isMuted(Services.focus.activeWindow) && sendBack(Services.focus.activeWindow)

const swallow = event => {
  event.preventDefault()
  event.stopImmediatePropagation()
}

export function buildTyping() {
  const how = { capture: true }
  const typing = () => {
    const at = current()
    return at ? { since, isSecret: isSecret(at) } : null
  }
  join(window, { typing, hasCalled: () => isByHand(LATER), take, takeBack })

  const note = event => leadsAway(event) && (last = ChromeUtils.now())
  window.addEventListener(
    'pointerdown',
    event => {
      noteHand(window)
      // Whoever presses elsewhere while the field has lost the keyboard does not want it back there.
      if (note(event) && isStolen()) field = null
    },
    how,
  )
  window.addEventListener(
    'keydown',
    event => {
      if (isMuted(window)) {
        passOn(window, event)
        return swallow(event)
      }
      note(event)
      // Also what somebody pastes must not go anywhere else.
      if (!isStolen() || (isShortcut(event) && !isEdit(event))) return undefined
      take(event)
      field.focus()
      return swallow(event)
    },
    how,
  )
  for (const type of ['keypress', 'keyup']) window.addEventListener(type, event => isMuted(window) && swallow(event), how)

  document.addEventListener(
    'focus',
    ({ target }) => {
      if (isMuted(window)) {
        // Whatever writes signs out of several keys, such as those for an accent, speaks with whoever has the keyboard and not with the window.
        if (isPage(target)) Services.focus.clearFocus(window)
        return
      }
      if (!isHere(target)) return
      field = target
      since = ChromeUtils.now()
      // Whatever a hand has done until now has brought the keyboard here, and nothing else.
      last = -Infinity
    },
    how,
  )
  document.addEventListener(
    'blur',
    ({ target, relatedTarget: next }) => {
      if (target !== field) return
      const isLed = isByHand(SOON) || (next && !isPage(next) && (!isSecret(target) || next.closest('.glass-window')))
      if (!isHere(target) || isLed) {
        field = null
        return
      }
      // Whoever takes it back at this very moment keeps it, and no letter goes anywhere else. Before another page comes nobody has it for a moment.
      if (next || Services.focus.activeWindow === window) target.focus()
      // Some do it in more than one step, and then it is known only afterwards who has it.
      setTimeout(() => field === target && isStolen() && Services.focus.activeWindow === window && target.focus())
    },
    how,
  )

  /** Something else has come to the front. */
  const look = () => {
    const { activeWindow: other } = Services.focus
    if (isMuted(other)) sendBack(other)
  }
  const lookSoon = () => setTimeout(look)
  window.addEventListener('deactivate', lookSoon, how)
  // A Mac notes that a window is in use only after everybody has heard of it. When another one comes to the front before that, the note stays, and the first one hears
  // no key the next time that somebody presses in it (sendToplevelActivateEvents in nsCocoaWindow.mm). Until then this one is muted anyway.
  window.addEventListener('activate', AppConstants.platform === 'macosx' ? lookSoon : look, how)
  look()

  // A page that fills the screen covers the field, and could show one of its own there.
  const leaveWholeScreen = subject => subject === window && isHere(field) && isSecret(field) && FullScreen.exitDomFullScreen()
  Services.obs.addObserver(leaveWholeScreen, 'fullscreen-painted')
  window.addEventListener('unload', () => Services.obs.removeObserver(leaveWholeScreen, 'fullscreen-painted'), { once: true })
}
