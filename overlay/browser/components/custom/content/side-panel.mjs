/* What an extension shows beside the page, with its picture, its name and a cross above it. */

import { make, pictureButton } from './make.mjs'
import { text } from './texts.mjs'

export function buildSidePanel() {
  const box = document.getElementById('sidebar-box')
  const picture = make('img', { alt: '' })
  const title = make('h2')
  box.prepend(make('header', { className: 'glass-bar own' }, picture, title, pictureButton('x', text.close, () => SidebarController.hide())))

  const name = id => {
    const panel = SidebarController.sidebars.get(id)
    if (!panel) return
    // An extension without a picture gets ours, in the colour of the words beside it.
    picture.src = panel.iconUrl.includes('/extensionGeneric.') ? 'chrome://custom/content/icons/puzzle.svg' : panel.iconUrl
    title.textContent = panel.label
  }
  box.addEventListener('sidebar-show', ({ detail }) => name(detail.viewId))
  window.addEventListener('SidebarItemChanged', () => name(SidebarController.currentID))
}
