/* Whose page this is, for whoever has put the address away or hidden the edge where it stands. A small sign over the page says it for a moment with
 * each new site, and for as long as somebody writes a password. It stays while the connection is not safe, or while the page sees or hears
 * somebody. No page can cover it, and as long as the address is in sight it is not there. */

import { ask } from './at-field.mjs'
import { openBox } from './box.mjs'
import { EDGES_MOVED } from './edge-hide.mjs'
import { ARRANGED } from './edges.mjs'
import { icon, make, stay } from './make.mjs'
import { safety, USES, whose, whoseParts } from './page-bar.mjs'
import { isInSight } from './parts.mjs'
import { text } from './texts.mjs'

/** So long somebody can read it when they come to a new site, and after the last letter of a password. */
const SHOWN = 4000
/** The page is asked about its field no more often than this. */
const SELDOM = 800

let sign

/** What questions of a page hang from while its name is nowhere else (questions.mjs). It is there from that moment on. */
export function signFor() {
  show(SHOWN)
  return sign
}

/** Its name alone does not say whose it is, and neither does the lock in a folded column. */
export const isAddressInSight = () => isInSight(document.querySelector('#page-name > .page-site'))

let until = 0
let timer

function show(time = 0) {
  until = Math.max(until, performance.now() + time)
  clearTimeout(timer)
  const left = until - performance.now()
  const { selectedBrowser: browser, selectedTab: tab } = gBrowser
  const isUnsafe = safety(browser) === 'unsafe'
  const use = USES[tab.getAttribute('sharing')]
  const isAsking = PopupNotifications.panel.state === 'open' || PopupNotifications.panel.state === 'showing'
  sign.hidden = isAddressInSight() || !whose(browser) || !(left > 0 || isUnsafe || use || isAsking)
  if (sign.hidden) return
  if (left > 0) timer = setTimeout(show, left + 20)
  sign.toggleAttribute('unsafe', isUnsafe)
  sign.replaceChildren(
    icon(isUnsafe ? 'triangle-alert' : safety(browser) === 'safe' ? 'lock' : 'globe'),
    make('span', { className: 'page-site' }, ...whoseParts(browser)),
    ...(isUnsafe ? [make('span', { className: 'whose-word' }, text.notSafe)] : []),
    ...(use ? [icon(use)] : []),
  )
}

/** The part of an address that belongs to somebody. */
const siteNow = () => whose(gBrowser.selectedBrowser)

export function buildWhose() {
  sign = make('button', { type: 'button', id: 'whose', title: text.changeAddress, hidden: true, on: { click: () => openBox(), ...stay } })
  document.getElementById('tabbrowser-tabbox').append(make('div', { id: 'whose-place', className: 'own' }, sign))

  let site = siteNow()
  const look = () => {
    const isNew = siteNow() !== site
    site = siteNow()
    show(isNew ? SHOWN : 0)
  }
  gBrowser.tabContainer.addEventListener('TabSelect', look)
  gBrowser.tabContainer.addEventListener('TabAttrModified', ({ target }) => target.selected && show())
  gBrowser.addProgressListener({
    QueryInterface: ChromeUtils.generateQI(['nsIWebProgressListener', 'nsISupportsWeakReference']),
    onLocationChange: look,
    onSecurityChange: () => show(),
  })

  // Whoever writes a password sees to whom they give it.
  let asked = 0
  window.addEventListener(
    'keydown',
    async ({ target, timeStamp }) => {
      if (target.localName !== 'browser' || timeStamp - asked < SELDOM || isAddressInSight()) return
      asked = timeStamp
      if (await ask('isSecret').catch(() => false)) show(SHOWN)
    },
    true,
  )

  // It can also give way to other things in its line.
  new ResizeObserver(() => show()).observe(document.querySelector('#page-name > .page-site'))
  window.addEventListener(EDGES_MOVED, () => show())
  const arranged = where => where === window && show()
  Services.obs.addObserver(arranged, ARRANGED)
  window.addEventListener('unload', () => Services.obs.removeObserver(arranged, ARRANGED))
}
