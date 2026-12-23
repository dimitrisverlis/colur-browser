/* What a page asks for: where the person is, the camera, a password to remember. The same for an extension that
 * wants to come in. Firefox asks. From us comes the place where the question appears, because the one that
 * Firefox knows is hidden in our window, and words that help to decide. */

import { text } from './texts.mjs'

/** Next to the name of the page that asks: in the bar, or on its own window. */
function anchor() {
  const panel = document.getElementById(gBrowser.selectedTab.linkedPanel)
  return panel?.querySelector('.page-window-parts .glass-bar h2') ?? document.getElementById('page-name')
}

/** What an extension will be able to do. */
function askAboutExtensions() {
  const { prototype: question } = customElements.get('addon-webext-permissions-notification')
  const { render } = question
  question.render = function () {
    const { sectionHeaders } = this.notification.options.customElementOptions.strings
    if (sectionHeaders) Object.assign(sectionHeaders, { required: text.addon.asksFor, optional: '' })
    render.call(this)
    const box = this.querySelector('.webext-perm-privatebrowsing moz-checkbox')
    box?.removeAttribute('data-l10n-id')
    if (box) box.label = text.addon.privately
  }
}

export function buildQuestions() {
  askAboutExtensions()
  window.addEventListener(
    'load',
    () => {
      const { show } = PopupNotifications
      PopupNotifications._getVisibleAnchorElement = anchor
      PopupNotifications.show = function (browser, id, message, place, main, others, options = {}) {
        const hintText = options.hintText || text.questionHints[id]
        // This one would go away with a press in the page, and the way back to it is hidden here.
        const persistent = options.persistent || (id === 'password' && !options.dismissed)
        return show.call(this, browser, id, message, place, main, others, { ...options, hintText, persistent })
      }
    },
    { once: true },
  )
}
