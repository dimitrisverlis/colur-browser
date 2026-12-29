/* A question before something is done, in a small window of its own. */

import { inTheMiddle } from './geometry.mjs'
import { iconTile, make, wordButton } from './make.mjs'
import { text } from './texts.mjs'
import { closeWindow, openWindow } from './windows.mjs'

const ID = 'ask-first'

/** Gives back whether somebody has said yes. `lines` are the sentences that say what will happen. */
export function askFirst({ title, picture, lines, yes }) {
  closeWindow(ID)
  return new Promise(resolve =>
    openWindow({
      id: ID,
      title,
      icon: picture,
      size: { width: 460, height: 190 + 46 * lines.length },
      place: inTheMiddle,
      isSimple: true,
      fill(win) {
        let isYes = false
        win.body.classList.add('ask-body')
        win.body.append(
          make('ul', {}, ...lines.map(({ picture: one, words }) => make('li', {}, iconTile(one ?? picture), make('span', {}, words)))),
          make('div', { className: 'note-buttons' }, wordButton(yes, () => ((isYes = true), win.close()), { className: 'glass-button primary', autofocus: true }), wordButton(text.no, () => win.close())),
        )
        win.closed.signal.addEventListener('abort', () => resolve(isYes))
      },
    }),
  )
}
