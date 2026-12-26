/* The question when a page wants a passkey (vault-passkeys.sys.mjs). It hangs from the name of the page, as every other one does, so no page can
 * draw over it or press in it. */

import { make, wordButton } from './make.mjs'
import { say } from './toast.mjs'
import { why, words } from './vault-words.mjs'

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

/** Resolves with one of `all`, with true for a yes, with «elsewhere», or with null when somebody wants none of it. */
function ask({ browser, signal, kind, site, user, all = null }) {
  const { title, hint, yes, elsewhere } = words.passkey[kind]
  let chosen = all?.[0] ?? true
  return new Promise(resolve => {
    let note = null
    const end = answer => {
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
        make('span', {}, make('b', {}, one.user || words.unnamed), one.title && one.title !== one.user ? make('small', {}, one.title) : null),
      )
    const fill = () => {
      const other = wordButton(elsewhere, () => {
        end('elsewhere')
        note.remove()
      })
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
        hintText: hint(all?.length === 1 ? all[0].user : user, all?.length ?? 0),
        persistent: true,
        hideClose: true,
        autofocus: true,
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
  setPasskeyAsker(window, { ask, tell })
  usePasskeys()
}
