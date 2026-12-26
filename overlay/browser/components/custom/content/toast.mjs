/* A short message at the bottom of the page, with one button that takes the last step back. */

import { icon, make, pictureButton, wordButton } from './make.mjs'
import { text } from './texts.mjs'

const SHOWN = 6000

let box
let timer
let waiting
/** Nobody has pressed for what stands there. */
let isAlone = false

function pause() {
  clearTimeout(waiting)
  box.inert = true
  waiting = setTimeout(() => (box.inert = false), Services.prefs.getIntPref('security.dialog_enable_delay'))
}
let whenGone
/** The message waits for its work to end. */
let isBusy = false

/** Nobody can take the last step back any more. Whoever hears that may have something else to say, and that is not over yet. */
function finish() {
  const gone = whenGone
  whenGone = null
  gone?.()
}

function hide() {
  clearTimeout(timer)
  // Whoever has used the keyboard here goes on in the page.
  if (box.contains(document.activeElement)) gBrowser.selectedBrowser.focus()
  box.hidden = true
  finish()
}

/** `undo` takes the step back, and `gone` is called once that is no longer possible. `button` is for a message
 * that offers something else: [label, press]. A message that `stays` waits for the next one or until somebody closes it, for
 * work that takes its time and for what went wrong. A page can bring one about that is `unasked`, and lure somebody to press just where
 * its button appears, so for a moment that cannot be pressed. Gives back what ends this very message. */
export function say(words, { undo, gone, button, picture = 'circle-check', stays = false, isUnasked = false } = {}) {
  if (!box) {
    box = make('div', { id: 'toast', className: 'own', role: 'status', hidden: true })
    // Whoever reads slowly points at it, or goes to its button with the keyboard, and it stays.
    for (const type of ['mouseenter', 'focusin']) box.addEventListener(type, () => clearTimeout(timer))
    for (const type of ['mouseleave', 'focusout']) {
      box.addEventListener(type, () => {
        clearTimeout(timer)
        if (!isBusy) timer = setTimeout(hide, SHOWN / 2)
      })
    }
    box.addEventListener('keydown', ({ key }) => key === 'Escape' && hide())
    // A page can cover it with a small window or by filling the screen, and let go just under a press (windows.mjs).
    for (const type of ['activate', 'MozDOMFullscreen:Exited', 'popuphidden']) window.addEventListener(type, ({ target }) => (isAlone && target.localName !== 'tooltip' ? pause() : null))
    document.getElementById('tabbrowser-tabbox').append(box)
    window.addEventListener('unload', finish)
  }
  finish()
  whenGone = gone
  isBusy = stays
  const [label, press] = button ?? (undo ? [text.undo, undo] : [])
  const sentence = make('span', {}, words)
  isAlone = isUnasked
  clearTimeout(waiting)
  box.inert = false
  if (isUnasked) pause()
  box.replaceChildren(
    icon(picture),
    sentence,
    ...(press
      ? [
          wordButton(label, () => {
            whenGone = null
            hide()
            press()
          }),
        ]
      : []),
    pictureButton('x', text.close, hide),
  )
  box.hidden = false
  clearTimeout(timer)
  if (!stays) timer = setTimeout(hide, SHOWN)
  return () => {
    if (sentence.isConnected && !box.hidden) hide()
  }
}
