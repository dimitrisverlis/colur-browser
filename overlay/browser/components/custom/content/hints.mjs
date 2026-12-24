/* What shows itself while the mouse rests on something. Firefox knows when it has to appear and how it
 * keeps out of the way of the mouse. What it says is ours: a link tells first of all whose page it opens. */

import { icon, make } from './make.mjs'
import { text } from './texts.mjs'
import { behindText, uriOf } from './uri.mjs'

const LONGEST = 400
const LONGEST_BEFORE = 40

/** Readable letters instead of codes. Signs that turn the direction of the words around stay codes. */
const readable = address =>
  Services.textToSubURI
    .unEscapeURIForUI(address.slice(0, LONGEST))
    .replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, encodeURIComponent)

/** The name of a site in two parts. Only the last one belongs to somebody. What stands before it can be
 * anything: in "nbg.gr.sign-in.example" the page is of "sign-in.example". */
export function nameOf(uri) {
  const host = uri.displayHost.replace(/^www\./, '')
  let owned = host
  try {
    const parts = Services.eTLD.getBaseDomain(uri).split('.').length
    owned = host.split('.').slice(-parts).join('.')
  } catch {
    // An address in numbers, or a computer in the same house.
  }
  const before = host.slice(0, host.length - owned.length)
  return { before: before.length > LONGEST_BEFORE ? `…${before.slice(-LONGEST_BEFORE)}` : before, owned }
}

const isWeb = uri => uri.schemeIs('http') || uri.schemeIs('https')

/** What is known about a link: a picture, whose page it opens, and the rest of its address. */
function describe(address) {
  const uri = behindText(Services.io.newURI(address))
  if (uri.schemeIs('mailto') || uri.schemeIs('tel')) {
    return { picture: uri.schemeIs('tel') ? 'phone' : 'mail', owned: readable(uri.pathQueryRef.split('?')[0]) }
  }
  if (!isWeb(uri)) return { picture: 'file', after: readable(address) }

  const here = uriOf(gBrowser)
  if (uri.hasRef && uri.equalsExceptRef(here)) return { picture: 'text-search', owned: text.samePage }
  const { before, owned } = nameOf(uri)
  const leaves = isWeb(here) && nameOf(here).owned !== owned
  const after = readable(uri.pathQueryRef)
  return { picture: leaves ? 'external-link' : 'link', before, owned, after: after === '/' ? '' : after }
}

function words(address) {
  try {
    const { picture, before, owned, after } = describe(address)
    return [
      icon(picture),
      before ? make('span', { className: 'link-before' }, before) : null,
      owned ? make('strong', {}, owned) : null,
      after ? make('span', { className: 'link-after' }, after) : null,
    ].filter(Boolean)
  } catch {
    return [make('span', { className: 'link-after' }, readable(address))]
  }
}

export function buildHints() {
  let address = ''
  let shown = ''
  const card = make('div', { className: 'link-card' })
  // On the card of a page stands its site. The address of a page that is a part of the browser says nothing to anybody.
  gBrowser.tabContainer.addEventListener('TabHoverStart', ({ target }) => document.getElementById('tab-preview-panel').toggleAttribute('ours', !isWeb(uriOf(target.linkedBrowser))))
  // Firefox writes a shortened address into its own label. Ours takes its place and has the whole one.
  Object.defineProperty(card, 'value', {
    get: () => shown,
    set(value) {
      shown = value
      // A link that only runs something on the page leads nowhere.
      card.hidden = address.startsWith('javascript:')
      if (!card.hidden) card.replaceChildren(...words(address))
    },
  })
  window.addEventListener('OverLink', ({ detail }) => (address = detail.url))
  Object.defineProperty(StatusPanel, '_labelElement', { value: card })
  StatusPanel.panel.append(card)

  // The names of our buttons. Without this the engine draws them itself, where our styles cannot reach.
  for (const id of ['navigator-toolbox', 'browser']) document.getElementById(id).setAttribute('tooltip', 'aHTMLTooltip')
}
