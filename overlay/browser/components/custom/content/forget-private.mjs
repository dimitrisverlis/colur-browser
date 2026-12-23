/* In a private window: everything that happened in it is forgotten at once, and one can begin again. The engine
 * has a button for this. From us comes the question that it asks first. */

import { iconTile, make, wordButton } from './make.mjs'
import { closePopup, togglePopup } from './popup.mjs'
import { text } from './texts.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  ResetPBMPanel: 'moz-src:///browser/components/privatebrowsing/ResetPBMPanel.sys.mjs',
})

const BUTTON = '#reset-pbm-toolbar-button'
const { forgetPrivate: words } = text

function ask(button) {
  const forget = () => {
    closePopup()
    lazy.ResetPBMPanel._restartPBM(window)
  }
  togglePopup(button, {
    id: 'forget',
    label: words.title,
    fill: () => [
      make('header', { className: 'popup-head' }, iconTile('trash-2'), make('h2', {}, words.title)),
      make('p', {}, words.hint),
      make('div', { className: 'note-buttons' }, wordButton(words.yes, forget, { className: 'glass-button primary' }), wordButton(text.no, closePopup)),
    ],
  })
}

export function buildForgetPrivate() {
  // The engine would open a panel of its own with the first of these, so it must not hear any of them.
  const take = event => {
    const button = event.target.closest?.(BUTTON)
    if (!button || event.button > 0) return
    event.stopImmediatePropagation()
    if (event.type === 'command') ask(button)
  }
  for (const type of ['mousedown', 'click', 'command']) document.getElementById('nav-bar').addEventListener(type, take, true)
}
