/* The question when a page wants a passkey (vault-passkeys.sys.mjs). It hangs from the name of the page, as every other one does, so no page can
 * draw over it or press in it, and somebody sees for which page it is. */

import { make, wordButton } from './make.mjs'
import { holdKeyboard, isKeyboardFree } from './questions.mjs'
import { onceRead } from './setting-rows.mjs'
import { say } from './toast.mjs'
import { askToProve } from './vault-open.mjs'
import { why, words } from './vault-words.mjs'
import { tidy } from './words.mjs'

const lazy = {}
ChromeUtils.defineLazyGetter(lazy, 'passkeys', () => ChromeUtils.importESModule('resource://custom/vault-passkeys.sys.mjs'))

/** The engine takes this element for questions with this name. */
const ID = 'vault-passkey'
let place = null

function build() {
  const content = document.createXULElement('popupnotificationcontent')
  content.setAttribute('orient', 'vertical')
  place = make('div', { className: 'passkey-question' })
  content.append(place)
  const element = document.createXULElement('popupnotification')
  element.id = `${ID}-notification`
  element.hidden = true
  element.append(content)
  document.getElementById('password-notification').after(element)
}

/** Who wants it, when that is not simply the page in front: an extension, or a part of the page that comes from somebody else. */
async function whoAsks(browser, origin) {
  const { from } = words.passkey
  const { hostname, protocol } = new URL(origin)
  if (protocol === 'moz-extension:') return from.extension(await extensionCalled(hostname))
  const { originNoSuffix: inFront } = browser.contentPrincipal
  return inFront === origin ? '' : from.page(hostname, URL.parse(inFront)?.hostname)
}

/** Here the engine calls an extension by the sum of its number, with letters from a to p as digits (WebAuthnUtil.cpp). */
async function extensionCalled(host) {
  for (const { id, name } of WebExtensionPolicy.getActiveExtensions()) {
    const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(id))).toHex()
    if (sum.replace(/./g, digit => 'abcdefghijklmnop'[parseInt(digit, 16)]) === host) return tidy(name)
  }
  return '?'
}

/* ---- The keyboard. While a page asks for something it belongs to nobody, to our question or to a window of ours. The page gets it back when nobody can
 * be typing something that is not meant for it, and not before all of that is over. */

/** When Windows shows nothing for so long, the page has the keyboard again. And first it gets its answer: some ask for the next one as soon as they
 * have the keyboard, and that would end the one before it. */
const LATER = 1000
const SOON = 200

/** Takes it from the page, which does not fill the screen any more either. Gives back how it gets the keyboard again: `isNow` after somebody has
 * answered. When the page itself gives up, that is as late as for one for which nothing was here, and nobody can tell the two apart. */
function takeFrom(browser) {
  const since = performance.now()
  const isInFront = () => browser === gBrowser.selectedBrowser
  if (isInFront()) FullScreen.exitDomFullScreen()
  if (document.activeElement === browser) Services.focus.clearFocus(window)
  const release = holdKeyboard(browser)
  const give = () => {
    release()
    if (isInFront() && isKeyboardFree()) browser.focus()
  }
  // Windows can have a window of its own in front for it. When that one goes, this one is in use again.
  const look = () => (Services.focus.activeWindow === window ? give() : window.addEventListener('activate', give, { once: true }))
  return isNow => (isNow ? setTimeout(give, SOON) : setTimeout(look, Math.max(0, LATER - (performance.now() - since))))
}

/** So long after the last letter somebody can still be typing something that was meant for the page. */
const TYPING = 1000

/** Somebody can also pass over some fields of a form with one Tab after the other. So after each of them the buttons wait this much longer. */
const PASSING = 500

/** Hears the keys while the question stands. Whoever fills in a form without looking would go from one of its buttons to the next, and press one
 * in the end. `calm` lets the question begin anew. Gives back how that ends. */
function hearKeys(calm) {
  let last = performance.now()
  const hear = event => {
    if (!isKeyboardFree() || event.ctrlKey || event.altKey || event.metaKey || event.key === 'Escape') return
    const isLetter = event.isComposing || (event.key.length === 1 && event.key !== ' ') || ['Process', 'Dead', 'Backspace', 'Delete'].includes(event.key)
    if (isLetter) {
      last = performance.now()
      Services.focus.clearFocus(window)
      calm()
    } else if (performance.now() - last > TYPING) {
      if (event.key === 'Tab') calm(PASSING)
      return
    }
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  window.addEventListener('keydown', hear, true)
  return () => window.removeEventListener('keydown', hear, true)
}

/** A page that fills the screen covers its own name. So this one does not while the question stands, and our bar stays, too. Gives back how that
 * ends. */
function keepNameInSight(browser) {
  const topics = {
    'fullscreen-painted': subject => subject === window && browser === gBrowser.selectedBrowser && FullScreen.exitDomFullScreen(),
    'fullscreen-nav-toolbox': (subject, what) => what === 'hidden' && subject === gNavToolbox && FullScreen.showNavToolbox(),
  }
  const hear = (subject, topic, what) => topics[topic](subject, what)
  for (const topic of Object.keys(topics)) Services.obs.addObserver(hear, topic)
  if (window.fullScreen) FullScreen.showNavToolbox()
  return () => Object.keys(topics).forEach(topic => Services.obs.removeObserver(hear, topic))
}

/** Resolves with one of `all`, with true for a yes, with «elsewhere», or with null when somebody wants none of it. */
async function ask({ browser, signal, origin, kind, site, user = '', all = null }) {
  const { title, hint, yes, elsewhere } = words.passkey[kind]
  const about = hint(tidy(all?.length === 1 ? all[0].user : user), all?.length ?? 0)
  let chosen = all?.[0] ?? true
  const who = await whoAsks(browser, origin)
  if (signal.aborted) return null
  return new Promise(resolve => {
    let note = null
    let isOver = false
    const releases = [keepNameInSight(browser), hearKeys((more = 0) => note && (note.timeShown = ChromeUtils.now() + more))]
    const end = answer => {
      if (isOver) return
      isOver = true
      for (const release of releases) release()
      resolve(answer)
      signal.removeEventListener('abort', leave)
    }
    const leave = () => {
      end(null)
      note?.remove()
    }
    const row = one =>
      make(
        'label',
        { className: 'passkey-row' },
        make('input', { type: 'radio', name: ID, checked: one === chosen, on: { change: () => (chosen = one) } }),
        make('span', {}, make('b', {}, tidy(one.user) || words.unnamed), one.title && one.title !== one.user ? make('small', {}, tidy(one.title)) : null),
      )
    const fill = () => {
      // Somebody can be typing in the page when it comes, and the keyboard goes to it.
      const other = wordButton(
        elsewhere,
        onceRead(() => {
          end('elsewhere')
          note.remove()
        }),
      )
      place.replaceChildren(...(all?.length > 1 ? [make('div', { className: 'passkey-list', role: 'radiogroup', 'aria-label': title.replace('<>', site) }, ...all.map(row))] : []), other)
    }
    signal.addEventListener('abort', leave)
    note = PopupNotifications.show(
      browser,
      ID,
      title,
      null,
      { label: yes, accessKey: yes[0], callback: () => end(chosen) },
      [{ label: words.passkey.cancel, accessKey: words.passkey.cancel[0], callback: () => end(null), disableSecurityDelay: true }],
      {
        name: site,
        hintText: [who, about].filter(Boolean).join(' '),
        // Then the Tab key goes to its buttons. Whoever is typing in a field of ours goes on with that.
        autofocus: isKeyboardFree(),
        persistent: true,
        hideClose: true,
        eventCallback(what) {
          if (what === 'showing') fill()
          // The page has gone on to another one.
          if (what === 'removed') end(null)
        },
      },
    )
  })
}

/** What came of it, for whoever looks at this window. */
function tell(what, site) {
  const { said } = words.passkey
  if (what === 'made') return say(said.made(site), { picture: 'fingerprint' })
  return say(said[what]?.(site) ?? why(what), { picture: 'triangle-alert' })
}

export function buildPasskeys() {
  const { canKeep, setPasskeyAsker, usePasskeys } = lazy.passkeys
  if (!canKeep) return
  build()
  setPasskeyAsker(window, { ask, prove: askToProve, takeFrom, tell })
  usePasskeys()
}
