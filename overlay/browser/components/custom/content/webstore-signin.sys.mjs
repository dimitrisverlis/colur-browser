/* Signing in without a window (chrome.identity.launchWebAuthFlow with interactive: false), for whoever is signed in at the website already.
 * Claude does this after each start of the browser. Its website decides with a script in the page and then goes to the address of the
 * extension, https://<its 32 letters>.chromiumapp.org/, which Chrome keeps for this and which nobody ever reaches. The engine only follows a
 * server that sends it there, and gives up when a page has loaded. So here the page loads in a browser that nobody sees, and as soon as it
 * wants to go to that address, this is the answer. Whatever else a website could bring up from there stays away: a question for a password, a file,
 * another program. Nobody could know where it comes from.
 *
 * Errors have Chrome's words (identity_constants.h, web_auth_flow.cc there), because extensions look for some of them. */

import { nsContentDispatchChooser } from 'resource://gre/modules/ContentDispatchChooser.sys.mjs'
import { ExtensionUtils } from 'resource://gre/modules/ExtensionUtils.sys.mjs'
import { HiddenBrowserManager } from 'resource://gre/modules/HiddenFrame.sys.mjs'
import { clearTimeout, setTimeout } from 'resource://gre/modules/Timer.sys.mjs'
import { WebstorePackage } from './webstore-package.sys.mjs'

const { ExtensionError } = ExtensionUtils
const { TYPE_DOCUMENT, TYPE_SUBDOCUMENT } = Ci.nsIContentPolicy
const { LOCATION_CHANGE_ERROR_PAGE, STATE_IS_NETWORK, STATE_STOP } = Ci.nsIWebProgressListener

const FAILED = 'Authorization page could not be loaded.'
const LATE = 'Authorization page load timed out.'
const ASKS =
  "User interaction required. Try setting `abortOnLoadForNonInteractive` and `timeoutMsForNonInteractive` if multiple navigations are required, or if code is used for redirects in the authorization page after it's loaded."
const SCHEME = 'The auth url has an invalid scheme. Only http:// and https:// schemes are allowed.'
const GONE = 'The browser context has been shut down'

/** Chrome never waits longer. */
const LONGEST = 60_000

const ASKING = 'http-on-modify-request'
const ANSWERED = 'http-on-examine-response'

/** What the browser shows as a page. The last one is said when a server names no kind. */
const PAGES = ['application/xhtml+xml', 'application/x-unknown-content-type', 'text/html', 'text/plain']
/** Whether the browser would save this answer. A server that only sends on names any kind. */
function isFile(channel) {
  if (channel.responseStatus >= 300) return false
  try {
    if (channel.contentDisposition === Ci.nsIChannel.DISPOSITION_ATTACHMENT) return true
  } catch {
    // It says nothing about that.
  }
  return !PAGES.includes(channel.contentType)
}

/** The numbers of the browsers that nobody sees. No other program opens from there, and nobody is asked whether it may. */
const unseen = new Set()
const { handleURI } = nsContentDispatchChooser.prototype
nsContentDispatchChooser.prototype.handleURI = async function (handler, uri, principal, context, ...how) {
  if (!unseen.has(context?.top.browserId)) return handleURI.call(this, handler, uri, principal, context, ...how)
}

/** Loads the page and waits for what becomes of it. */
function follow(browser, { address, end, extension, time }) {
  const { promise, resolve, reject } = Promise.withResolvers()
  const fail = words => reject(new ExtensionError(words))
  // No history remembers what happens in here. The word on the element counts for the pages that come later (BrowsingContext.cpp).
  browser.setAttribute('disableglobalhistory', 'true')
  browser.browsingContext.useGlobalHistory = false
  const { browserId } = browser
  unseen.add(browserId)

  const observer = {
    observe(channel, topic) {
      const { loadInfo, URI } = channel.QueryInterface(Ci.nsIHttpChannel)
      const { externalContentPolicyType: type, targetBrowsingContext: target } = loadInfo
      if (![TYPE_DOCUMENT, TYPE_SUBDOCUMENT].includes(type) || target?.browserId !== browserId) return
      const isWhole = type === TYPE_DOCUMENT
      if (topic === ANSWERED) {
        if (!isFile(channel) && !(isWhole && channel.responseStatus >= 400)) return
        // The engine would save it, or ask the person for a name and a password.
        channel.cancel(Cr.NS_BINDING_ABORTED)
        return void (isWhole && fail(FAILED))
      }
      if (!isWhole || URI.prePath !== end) return
      // What stands in there is a key for the extension. Nobody else gets it, also not whoever would own that address.
      channel.cancel(Cr.NS_BINDING_ABORTED)
      resolve(URI.spec)
    },
  }
  let hasLoaded = false
  const listener = {
    QueryInterface: ChromeUtils.generateQI(['nsIWebProgressListener', 'nsISupportsWeakReference']),
    onLocationChange: ({ isTopLevel }, request, uri, flags) => isTopLevel && flags & LOCATION_CHANGE_ERROR_PAGE && fail(FAILED),
    onStateChange: ({ isTopLevel }, request, flags) => void (hasLoaded ||= isTopLevel && Boolean(flags & STATE_STOP && flags & STATE_IS_NETWORK)),
  }
  const gone = () => fail(GONE)

  for (const topic of [ASKING, ANSWERED]) Services.obs.addObserver(observer, topic)
  browser.addProgressListener(listener, Ci.nsIWebProgress.NOTIFY_STATE_NETWORK | Ci.nsIWebProgress.NOTIFY_LOCATION)
  browser.addEventListener('oop-browser-crashed', () => fail(FAILED))
  extension.on('shutdown', gone)
  const timer = setTimeout(() => fail(hasLoaded ? ASKS : LATE), time)
  browser.fixupAndLoadURIString(address, { triggeringPrincipal: extension.principal })

  return promise.finally(() => {
    clearTimeout(timer)
    unseen.delete(browserId)
    extension.off('shutdown', gone)
    browser.removeProgressListener(listener)
    for (const topic of [ASKING, ANSWERED]) Services.obs.removeObserver(observer, topic)
  })
}

/** Gives back the address with the answer of the website, or fails. Where it ends follows from the id of the extension, and not from what it asks
 * for, so no extension can get the answer that is meant for another one. */
export async function signInQuietly(extension, { url, timeoutMsForNonInteractive: time = LONGEST }) {
  if (!['http:', 'https:'].includes(URL.parse(url)?.protocol)) throw new ExtensionError(SCHEME)
  const end = `https://${WebstorePackage.nameOf(extension.id)}.chromiumapp.org`
  const how = { address: url, end, extension, time: Math.min(Math.max(time, 0), LONGEST) }
  return HiddenBrowserManager.withHiddenBrowser(browser => follow(browser, how))
}
