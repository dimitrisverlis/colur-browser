/* A short message at the bottom of the page, with one button that takes the last step back. */

import { icon, make, pictureButton, wordButton } from './make.mjs'
import { text } from './texts.mjs'

const SHOWN = 6000

let box
let timer
let whenGone
/** The message waits for its work to end. */
let isBusy = false

/** Nobody can take the last step back any more. */
function finish() {
  whenGone?.()
  whenGone = null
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
 * work that takes its time and for what went wrong. Gives back what ends this very message. */
export function say(words, { undo, gone, button, picture = 'circle-check', stays = false } = {}) {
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
    document.getElementById('tabbrowser-tabbox').append(box)
    window.addEventListener('unload', finish)
  }
  finish()
  whenGone = gone
  isBusy = stays
  const [label, press] = button ?? (undo ? [text.undo, undo] : [])
  const sentence = make('span', {}, words)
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
