/* What an extension shows beside the page, with its picture, its name and a cross above it. */

import { make, pictureButton } from './make.mjs'
import { text } from './texts.mjs'

export function buildSidePanel() {
  const box = document.getElementById('sidebar-box')
  const picture = make('img', { alt: '' })
  const title = make('h2')
  const close = () => SidebarController.hide()
  box.prepend(make('header', { className: 'glass-bar own', on: { keydown: ({ key }) => key === 'Escape' && close() } }, picture, title, pictureButton('x', text.close, close)))

  const name = id => {
    const { extensionId, iconUrl } = SidebarController.sidebars.get(id) ?? {}
    const policy = WebExtensionPolicy.getByID(extensionId)
    if (!policy) return
    const own = [iconUrl, policy.extension.getPreferredIcon(32)].find(address => !address.includes('/extensionGeneric.'))
    // An extension without a picture gets ours, in the colour of the words beside it.
    picture.src = own ?? 'chrome://custom/content/icons/puzzle.svg'
    // The title of the panel itself often only says "open". People know the extension by its name.
    title.title = title.textContent = policy.name
  }
  box.addEventListener('sidebar-show', ({ detail }) => name(detail.viewId))
  window.addEventListener('SidebarItemChanged', () => name(SidebarController.currentID))
  // Somebody has opened it with a press. If the keyboard was on what they have pressed, it goes along.
  box.addEventListener('SidebarFocused', () => {
    if (!document.activeElement?.matches('browser, input')) SidebarController.browser.contentDocument.getElementById('webext-panels-browser')?.focus()
  })
}
