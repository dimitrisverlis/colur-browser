/* What the page about a page that stopped cannot know, and what it cannot do. */

import { keepBack, keepsHistory, stoppedTabs, stopsLately } from 'resource://custom/crashes.sys.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  FaviconUtils: 'moz-src:///toolkit/modules/FaviconUtils.sys.mjs',
  PlacesUtils: 'resource://gre/modules/PlacesUtils.sys.mjs',
  PrivateBrowsingUtils: 'resource://gre/modules/PrivateBrowsingUtils.sys.mjs',
  SessionStore: 'resource:///modules/sessionstore/SessionStore.sys.mjs',
  TabCrashHandler: 'resource:///modules/ContentCrashHandlers.sys.mjs',
  UpdateListener: 'resource://gre/modules/UpdateListener.sys.mjs',
  ZoomUI: 'resource:///modules/ZoomUI.sys.mjs',
})

const HOME = 'about:home'
const REPORTS = 'browser.crashReports.unsubmittedCheck.autoSubmit2'
const PICTURE = 64
const isWeb = ({ scheme }) => scheme === 'http' || scheme === 'https'
const siteOf = uri => (isWeb(uri) ? uri.displayHost.replace(/^www\./, '') : '')
const isPrivate = window => lazy.PrivateBrowsingUtils.isWindowPrivate(window)

/** The page that shows a picture is not allowed to open anything, so it gets the plain dots of it. */
function dotsOf(image) {
  if (!image?.naturalWidth) return null
  const canvas = image.ownerDocument.createElementNS('http://www.w3.org/1999/xhtml', 'canvas')
  canvas.width = canvas.height = Math.min(PICTURE, image.naturalWidth)
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL()
}

/** The picture of a page as large as there is one, which takes a moment. The drawing of a site is opened in a process
 * of its own, as for the list of pages. */
async function largePictureOf({ linkedBrowser: browser, documentGlobal: window }) {
  const { currentURI: uri } = browser
  const kept = isWeb(uri) ? await lazy.PlacesUtils.favicons.getFaviconForPage(uri, PICTURE).catch(() => null) : null
  let source = kept?.dataURI.spec ?? browser.mIconURL
  if (!source) return null
  if (source.startsWith('data:image/svg')) {
    const colorScheme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
    source = lazy.FaviconUtils.getMozRemoteImageURL(source, { size: PICTURE, colorScheme })
  }
  const image = new window.Image()
  image.src = source
  await image.decode().catch(() => {})
  return dotsOf(image)
}

/** Where a page is in its history, as it will come back. */
function placeOf(tab) {
  const { entries = [], index = 0 } = JSON.parse(lazy.SessionStore.getTabState(tab))
  const [before, now] = [entries[index - 2], entries[index - 1]]
  return { before: before?.url === 'about:blank' ? null : before, now }
}

function pageOf(tab, own) {
  const { currentURI, browserId } = tab.linkedBrowser
  return { id: browserId, name: placeOf(tab).now?.title?.trim() || '', site: siteOf(currentURI), image: dotsOf(tab.iconImage), isThis: tab === own }
}

/** This page, and all others that stopped and were not opened again yet. Private ones are named only in a private
 * window. */
const stoppedPages = tab => [...new Set([tab, ...stoppedTabs()])].filter(one => isPrivate(one.documentGlobal) === isPrivate(tab.documentGlobal))

/** Nothing is sent about this crash. Others that stopped at the same moment have the same report, so they say so too. */
function refuse(browser) {
  const { browserMap } = lazy.TabCrashHandler
  keepBack(lazy.TabCrashHandler.getDumpID(browser))
  for (const { linkedBrowser: other } of stoppedTabs()) {
    if (other !== browser && browserMap.get(other) === browserMap.get(browser)) other.browsingContext.currentWindowGlobal.getActor('CustomCrashed').sendAsyncMessage('hear', { isRefused: true })
  }
}

function factsAbout(tab) {
  const { linkedBrowser: browser, documentGlobal: window } = tab
  const { currentURI: uri } = browser
  const { before } = placeOf(tab)
  const stopped = stoppedPages(tab)
  const windows = [...Services.wm.getEnumerator('navigator:browser')]
  return {
    pages: stopped.map(one => pageOf(one, tab)),
    ...stopsLately(browser),
    // Pages that stopped together say the same.
    isAgain: stopped.some(({ linkedBrowser }) => stopsLately(linkedBrowser).times > 1),
    before: before && browser.canGoBack ? { name: before.title?.trim() || siteOf(Services.io.newURI(before.url)), isHome: before.url === HOME } : null,
    isHome: uri.spec === HOME,
    isAlone: window.gBrowser.tabs.length === 1,
    hasOthers: windows.reduce((sum, { gBrowser }) => sum + (gBrowser?.tabs.length ?? 0), 0) > stopped.length,
    isInHistory: isWeb(uri) && !isPrivate(window) && keepsHistory(),
    hasPrivate: windows.some(isPrivate),
    canOpenPrivately: isWeb(uri) && lazy.PrivateBrowsingUtils.enabled && !isPrivate(window),
  }
}

/** What else can be done with a page that stops again and again. */
const WAYS = {
  back: browser => browser.goBack(),
  home: browser => browser.fixupAndLoadURIString(HOME, { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() }),
  privately: browser => browser.documentGlobal.openTrustedLinkIn(browser.currentURI.spec, 'window', { private: true }),
  // Every open page is asked first whether it may be left, and so is whoever has a download running.
  restart: () => lazy.UpdateListener.requestRestart(),
}

export class CustomCrashedParent extends JSWindowActorParent {
  /** The settings can lie open over this page, and somebody turns the reports on or off. */
  #tellReports = () => this.sendAsyncMessage('hear', { reportsAreOn: Services.prefs.getBoolPref(REPORTS) })

  actorCreated() {
    Services.prefs.addObserver(REPORTS, this.#tellReports)
  }

  didDestroy() {
    Services.prefs.removeObserver(REPORTS, this.#tellReports)
  }

  async receiveMessage(message) {
    const { name } = message
    const browser = this.browsingContext.top.embedderElement
    const tab = browser?.documentGlobal.gBrowser?.getTabForBrowser(browser)
    if (!tab) return
    if (name === 'ready') {
      this.sendAsyncMessage('hear', factsAbout(tab))
      // Firefox gives this page the usual size. Whoever reads all pages larger needs that here as well.
      browser.documentGlobal.ZoomManager.setZoomForBrowser(browser, await lazy.ZoomUI.getGlobalValue())
      const images = await Promise.all(stoppedPages(tab).map(async one => [one.linkedBrowser.browserId, await largePictureOf(one)]))
      // It may have been opened again meanwhile.
      if (!this.browsingContext?.isDiscarded) this.sendAsyncMessage('hear', { images })
    } else if (name === 'refuse') {
      refuse(browser)
    } else if (Object.hasOwn(WAYS, name)) {
      lazy.TabCrashHandler.maybeSendCrashReport(browser, message)
      WAYS[name](browser)
      // Somebody said no to that.
      if (name === 'restart' && !Services.startup.shuttingDown) this.sendAsyncMessage('hear', factsAbout(tab))
    }
  }
}
