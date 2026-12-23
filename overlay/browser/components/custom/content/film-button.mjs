/* What opens with the right button of the mouse on the small button that lies on videos: it can stand on the other
 * side, or go away. Whoever sends it away gets it back at once, or later in the settings. */

import { pictureLine } from './make.mjs'
import { language } from './texts.mjs'
import { say } from './toast.mjs'

const WORDS = {
  el: { move: 'Στην άλλη πλευρά του βίντεο', hide: 'Να μη φαίνεται αυτό το κουμπί', isHidden: 'Το κουμπί δεν θα φαίνεται πια πάνω στα βίντεο' },
  en: { move: 'To the other side of the video', hide: 'Do not show this button', isHidden: 'This button will no longer show on videos' },
}

const text = WORDS[language]
const SHOWN = 'media.videocontrols.picture-in-picture.video-toggle.enabled'

/** The engine names its lines anew each time that the list opens. */
function call(line, words, picture) {
  line.removeAttribute('data-l10n-id')
  line.removeAttribute('accesskey')
  line.setAttribute('label', words)
  line.classList.add('menuitem-iconic')
  pictureLine(line, picture)
}

export function buildFilmButton() {
  const list = document.getElementById('pictureInPictureToggleContextMenu')
  const [hide, move] = ['context_HidePictureInPictureToggle', 'context_MovePictureInPictureToggle'].map(id => document.getElementById(id))
  list.append(hide)
  list.addEventListener('popupshowing', () => {
    call(move, text.move, 'arrow-left-right')
    call(hide, text.hide, 'eye-off')
  })
  hide.addEventListener('command', () => say(text.isHidden, { undo: () => Services.prefs.clearUserPref(SHOWN), picture: 'eye-off' }))
}
