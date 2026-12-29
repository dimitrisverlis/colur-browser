/* What a page asks for: where the person is, the camera, a password to remember. The same for an extension that
 * wants to come in. Firefox asks. From us comes the place where the question appears, because the one that
 * Firefox knows is hidden in our window, and words that help to decide. */

import { make } from './make.mjs'
import { text } from './texts.mjs'
import { isAddressInSight, signFor } from './whose.mjs'

/** Next to the name of the page that asks: where the address stands, or on its own window. */
function anchor() {
  const panel = document.getElementById(gBrowser.selectedTab.linkedPanel)
  return panel?.querySelector('.page-window-parts .glass-bar h2') ?? (isAddressInSight() ? document.getElementById('page-name') : signFor())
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

/** Whether neither a field of ours nor the page has the keyboard. */
export function isKeyboardFree() {
  const at = document.activeElement
  return !at || at === document.body || at === document.documentElement || document.getElementById('notification-popup').contains(at)
}

const holding = new WeakMap()

/** Whatever closes here gives the keyboard to the page below it. As long as somebody holds it this page does not get it that way, and only by a press
 * in it. Gives back how that ends. */
export function holdKeyboard(browser) {
  let isHeld = true
  holding.set(browser, (holding.get(browser) ?? 0) + 1)
  browser.focus = () => {}
  return () => {
    if (!isHeld) return
    isHeld = false
    holding.set(browser, holding.get(browser) - 1)
    if (!holding.get(browser)) delete browser.focus
  }
}

/** When a question goes the engine gives the keyboard to its page, also while somebody is typing an address or a password. A page can bring that
 * about at any moment, and would hear the rest. So it gets the keyboard only when nobody else has it. */
function keepKeyboard() {
  const { _dismiss } = PopupNotifications
  PopupNotifications._dismiss = function (...how) {
    const { browser } = this.panel.firstElementChild?.notification ?? {}
    const release = browser && !isKeyboardFree() ? holdKeyboard(browser) : null
    try {
      return _dismiss.apply(this, how)
    } finally {
      release?.()
    }
  }
}

/** Where the engine puts a question about the screen. The same question also asks about the camera and the microphone. */
const SCREEN = 'webRTC-shareScreen-notification-icon'

/** A Mac since macOS 14, and Linux with Wayland, bring a window of their own in which somebody chooses what to share. Then the engine has filled its list with
 * one line about that, and it is chosen already. Nobody has to press on it. */
function forScreen({ eventCallback, ...options }) {
  const { screen, screenLater } = text.questionHints
  return {
    ...options,
    hintText: screen,
    eventCallback(topic, ...more) {
      const result = eventCallback?.call(this, topic, ...more)
      if (topic === 'showing') {
        const list = document.getElementById('webRTC-selectWindow-menulist')
        const isLater = Boolean(list.selectedItem?.mediaSource)
        list.hidden = isLater
        this.options.hintText = isLater ? `${screen} ${screenLater}` : screen
      }
      return result
    },
  }
}

export function buildQuestions() {
  askAboutExtensions()
  guideKeyboard()
  window.addEventListener(
    'load',
    () => {
      const { show } = PopupNotifications
      keepKeyboard()
      PopupNotifications._getVisibleAnchorElement = anchor
      PopupNotifications.show = function (browser, id, message, place, main, others, given = {}) {
        const options = place === SCREEN ? forScreen(given) : given
        const ours = text.questionHints[id]
        // Where the system has to allow it too, the engine says so. That does not tell anybody when to say yes.
        const hintText = id === 'geolocation' && options.hintText ? `${ours} ${options.hintText}` : options.hintText || ours
        // This one would go away with a press in the page, and the way back to it is hidden here.
        const persistent = options.persistent || (id === 'password' && !options.dismissed)
        // Somebody has just asked for it, maybe with the keyboard. So the next press of Tab goes to its buttons. The one about a passkey says itself
        // whether that is so (vault-passkey.mjs).
        const isUnasked = Boolean(options.customElementOptions?.strings.isUnasked)
        const autofocus = (id === 'addon-webext-permissions' && !isUnasked) || (id === 'vault-passkey' && options.autofocus)
        // It is about the extension and not about the page behind it, which can go on to other ones as often as it wants.
        const persistence = isUnasked ? Infinity : options.persistence
        return show.call(this, browser, id, message, place, main, others, { ...options, hintText, persistent, persistence, autofocus })
      }
    },
    { once: true },
  )
}
