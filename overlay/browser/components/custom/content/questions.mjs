/* What a page asks for: where the person is, the camera, a password to remember. The same for an extension that
 * wants to come in. Firefox asks. From us comes the place where the question appears, because the one that
 * Firefox knows is hidden in our window, and words that help to decide. */

import { make } from './make.mjs'
import { text } from './texts.mjs'

/** Next to the name of the page that asks: in the bar, or on its own window. */
function anchor() {
  const panel = document.getElementById(gBrowser.selectedTab.linkedPanel)
  return panel?.querySelector('.page-window-parts .glass-bar h2') ?? document.getElementById('page-name')
}

/** One from the Chrome Web Store: where it comes from, and what it needs that only Chrome has. */
function aboutStore({ isControlling, isLater, lacks }) {
  const { control, from, lacks: words } = text.webstore
  const missing = [
    make('h2', {}, words.title),
    make('ul', { className: 'addon-webext-perm-list' }, ...lacks.map(name => make('li', { className: 'webext-perm-lacking' }, words[name]))),
    make('strong', {}, words.so),
  ]
  return make('div', { className: 'webstore-about' }, ...[...(isLater ? [] : from), ...(isControlling ? control.about : [])].map(sentence => make('p', {}, sentence)), ...(lacks.length ? missing : []))
}

/** What an extension will be able to do. */
function askAboutExtensions() {
  const { prototype: question } = customElements.get('addon-webext-permissions-notification')
  const { render } = question
  question.render = function () {
    const { strings } = this.notification.options.customElementOptions
    const { sectionHeaders, webstore } = strings
    // The same element asks about every extension.
    this.querySelector('.webstore-about')?.remove()
    if (webstore) this.querySelector('.addon-webext-perm-notification-content').prepend(aboutStore(webstore))
    if (sectionHeaders) Object.assign(sectionHeaders, { required: text.addon.asksFor, optional: '' })
    render.call(this)
    // What stands over a list of sites would not break into lines.
    for (const label of this.querySelectorAll('.webext-perm-granted > label')) {
      label.textContent = label.value
      label.removeAttribute('value')
    }
    const box = this.querySelector('.webext-perm-privatebrowsing moz-checkbox')
    box?.removeAttribute('data-l10n-id')
    if (box) box.label = text.addon.privately
  }
}

/** These keys move a long question, by so much of what is seen of it. */
const STEPS = { ArrowDown: 0.2, ArrowUp: -0.2, PageDown: 0.9, PageUp: -0.9 }

/** The keyboard goes the way that people see: first no on the left, then yes on the right. */
function guideKeyboard() {
  const { prototype: question } = customElements.get('popupnotification')
  const { show } = question
  question.show = function () {
    show.call(this)
    // The engine knows this order from other systems.
    this.querySelector('.panel-footer').platform = 'linux'
  }
  // Until somebody presses Tab nothing in the question has the keyboard. Its keys arrive here all the same.
  window.addEventListener('keydown', ({ key, target }) => {
    if (!(key in STEPS) || target.matches('browser, input')) return
    const long = document.querySelector('#notification-popup .addon-webext-perm-notification-content')
    long?.scrollBy(0, STEPS[key] * long.clientHeight)
  })
}

export function buildQuestions() {
  askAboutExtensions()
  guideKeyboard()
  window.addEventListener(
    'load',
    () => {
      const { show } = PopupNotifications
      PopupNotifications._getVisibleAnchorElement = anchor
      PopupNotifications.show = function (browser, id, message, place, main, others, options = {}) {
        const hintText = options.hintText || text.questionHints[id]
        // This one would go away with a press in the page, and the way back to it is hidden here.
        const persistent = options.persistent || (id === 'password' && !options.dismissed)
        // Somebody has just asked for it, maybe with the keyboard. So the next press of Tab goes to its buttons. One about a passkey takes the
        // keyboard away from a page that could mean it badly (vault-passkey.mjs).
        const isUnasked = Boolean(options.customElementOptions?.strings.isUnasked)
        const autofocus = (id === 'addon-webext-permissions' && !isUnasked) || id === 'vault-passkey'
        // It is about the extension and not about the page behind it, which can go on to other ones as often as it wants.
        const persistence = isUnasked ? Infinity : options.persistence
        return show.call(this, browser, id, message, place, main, others, { ...options, hintText, persistent, persistence, autofocus })
      }
    },
    { once: true },
  )
}
