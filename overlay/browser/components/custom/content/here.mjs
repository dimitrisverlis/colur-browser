/* «This page»: whether it is safe, what can be done with it, what it may do, and what it remembers. */

import { icon, make } from './make.mjs'
import { safety, whose } from './page-bar.mjs'
import { isReading, workTiles } from './page-work.mjs'
import { about, choiceRow, stepsRow, sureButton, switchRow } from './setting-rows.mjs'
import { text } from './texts.mjs'
import { say } from './toast.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  ContentBlockingAllowList: 'resource://gre/modules/ContentBlockingAllowList.sys.mjs',
  SiteDataManager: 'resource:///modules/SiteDataManager.sys.mjs',
  SitePermissions: 'resource:///modules/SitePermissions.sys.mjs',
})

const { STATE_BLOCKED_TRACKING_CONTENT, STATE_BLOCKED_SOCIALTRACKING_CONTENT, STATE_BLOCKED_FINGERPRINTING_CONTENT, STATE_BLOCKED_CRYPTOMINING_CONTENT, STATE_BLOCKED_EMAILTRACKING_CONTENT, STATE_COOKIES_BLOCKED_TRACKER } = Ci.nsIWebProgressListener
const BLOCKED = STATE_BLOCKED_TRACKING_CONTENT | STATE_BLOCKED_SOCIALTRACKING_CONTENT | STATE_BLOCKED_FINGERPRINTING_CONTENT | STATE_BLOCKED_CRYPTOMINING_CONTENT | STATE_BLOCKED_EMAILTRACKING_CONTENT | STATE_COOKIES_BLOCKED_TRACKER

const ZOOMS = [0.3, 0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.2, 1.33, 1.5, 1.7, 2, 2.4, 3]

/** What a page may ask for. The last two are off unless somebody allows them. */
const ASKED = [
  ['camera', 'video', text.camera],
  ['microphone', 'mic', text.microphone],
  ['geo', 'map-pin', text.location],
  ['desktop-notification', 'bell', text.notifications],
]
const ALLOWED = [
  ['autoplay-media', 'volume-2', text.soundAtOnce],
  ['popup', 'square-arrow-out-up-right', text.newWindows],
]

const group = (title, ...rows) =>
  make('section', { className: 'set-group' }, title ? make('h4', {}, title) : null, make('div', { className: 'set-panel' }, ...rows))

/** How many others were kept from following the person on this page. */
function blockedOn(browser) {
  try {
    const log = JSON.parse(browser.getContentBlockingLog())
    return Object.values(log).filter(entries => entries.some(([state, happened]) => happened && state & BLOCKED)).length
  } catch {
    return 0
  }
}

function trust(browser) {
  const safe = safety(browser)
  const name = whose(browser) || gBrowser.selectedTab.label
  const words = { safe: text.safeHint, unsafe: text.unsafeHint }[safe] ?? (isReading() ? text.readingHint : text.ownHint)
  const picture = { safe: 'lock', unsafe: 'triangle-alert' }[safe] ?? 'file-text'
  return make(
    'header',
    { className: 'set-headline' },
    make('span', { className: 'set-badge', dataset: { good: safe !== 'unsafe' } }, icon(picture)),
    make('div', {}, make('h3', {}, name), make('p', {}, words)),
  )
}

function sizeRow(browser) {
  const row = stepsRow(about('a-large-small', text.sizeHere), ZOOMS, value => FullZoom.setZoom(value, browser), value => `${Math.round(value * 100)}%`)
  row.show(ZoomManager.getZoomForBrowser(browser))
  return row
}

function protectionRow(browser) {
  const isOn = !lazy.ContentBlockingAllowList.includes(browser)
  const count = blockedOn(browser)
  const hint = !isOn ? text.protectionOffHere : count ? `${text.blockedHere} ${count}` : text.nothingBlocked
  const { element, show } = switchRow(about('shield-check', text.protection, hint), value => {
    if (value) lazy.ContentBlockingAllowList.remove(browser)
    else lazy.ContentBlockingAllowList.add(browser)
    browser.reload()
  })
  show(isOn)
  return element
}

function permissionRow([id, picture, title], browser, asks) {
  const { ALLOW, BLOCK } = lazy.SitePermissions
  const { contentPrincipal: principal } = browser
  const read = () => {
    const { state } = lazy.SitePermissions.getForPrincipal(principal, id, browser)
    if (state === ALLOW) return 'yes'
    return !asks || state === BLOCK ? 'no' : 'ask'
  }
  const options = [asks && ['ask', text.asksMe], ['yes', text.yes], ['no', text.no]].filter(Boolean).map(([value, name]) => ({ value, title: name }))
  const row = choiceRow(
    about(picture, title),
    options,
    value => {
      if (value === 'yes') lazy.SitePermissions.setForPrincipal(principal, id, ALLOW)
      else if (value === 'no' && asks) lazy.SitePermissions.setForPrincipal(principal, id, BLOCK)
      else lazy.SitePermissions.removeFromPrincipal(principal, id, browser)
      row.show(read())
      say(text.afterReload, { button: [text.reload, () => browser.reload()] })
    },
    { label: title },
  )
  row.show(read())
  return row.element
}

function fillHere(win) {
  const { signal } = win.closed
  win.body.classList.add('here-body')

  let zoomed

  const show = () => {
    const browser = gBrowser.selectedBrowser
    const isSite = /^https?$/.test(browser.currentURI.scheme)
    const size = sizeRow(browser)
    const host = isSite && browser.currentURI.host
    zoomed = size
    win.body.replaceChildren(
      ...[
        trust(browser),
        make('div', { className: 'tiles' }, ...workTiles(() => win.close())),
        // The text has a size of its own, and two of them would multiply each other.
        !isReading() && group(null, size.element, lazy.ContentBlockingAllowList.canHandle(browser) ? protectionRow(browser) : null),
        isSite && group(text.mayDo, ...ASKED.map(one => permissionRow(one, browser, true)), ...ALLOWED.map(one => permissionRow(one, browser, false))),
        isSite &&
          group(
            null,
            make(
              'div',
              { className: 'set-row' },
              about('cookie', text.siteData, text.siteDataHint),
              sureButton(text.erase, text.yesForget, async () => {
                await lazy.SiteDataManager.remove(host)
                browser.reload()
              }),
            ),
          ),
      ].filter(Boolean),
    )
  }

  gBrowser.tabContainer.addEventListener('TabSelect', show, { signal })
  const listener = {
    QueryInterface: ChromeUtils.generateQI(['nsIWebProgressListener', 'nsISupportsWeakReference']),
    onLocationChange: show,
    onSecurityChange: show,
    onContentBlockingEvent: show,
  }
  gBrowser.addProgressListener(listener)
  signal.addEventListener('abort', () => gBrowser.removeProgressListener(listener))
  window.addEventListener('FullZoomChange', () => zoomed.show(ZoomManager.getZoomForBrowser(gBrowser.selectedBrowser)), { signal })
  show()
}

export const here = {
  id: 'here',
  title: text.here,
  icon: 'sliders-horizontal',
  size: { width: 500, height: 640 },
  fill: fillHere,
}
