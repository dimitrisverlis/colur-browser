/* Which pages an extension may not use, and what it hears then, in Chrome's words (debugger_api.cc there). What counts is whose page it is,
 * and not only its address: of a PDF, and of a page that did not arrive, the address is still that of the website. */

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { SessionStore: 'resource:///modules/sessionstore/SessionStore.sys.mjs' })

const WORDS = {
  browser: 'Cannot access a chrome:// URL',
  file: 'Cannot navigate to a file URL without local file access.',
  other: 'Cannot access a chrome-extension:// URL of different extension',
  page: 'Cannot access contents of the page. Extension manifest must request permission to access the respective host.',
  policy: 'This page cannot be scripted due to an ExtensionsSettings policy.',
  store: 'The extensions gallery cannot be scripted.',
  target: 'Cannot attach to this target.',
}
const STORES = ['chromewebstore.google.com', 'chrome.google.com', 'addons.mozilla.org']
const WEB = ['http', 'https', 'data']

/** Pages of the browser in the place of one that did not arrive or has stopped. An extension keeps such a tab, but only to go elsewhere. */
const STAND_INS = ['neterror', 'tabcrashed']
/** On these somebody could switch a protection off. */
const WARNINGS = ['blocked', 'certerror', 'httpsonlyerror', 'restricted']

/** Tabs that the browser itself has opened for something secret, by what a tab keeps in every window and also when it sleeps. */
const secret = new WeakSet()
/** The same, written down with what the engine remembers of a tab: it stands in every copy too, and in a tab that was closed and comes back. */
const SECRET = 'custom-secret'
const tabOf = browser => browser?.documentGlobal?.gBrowser?.getTabForBrowser(browser) ?? null

/** For the pages of Google and of Mozilla on which there are passwords or keys. Gives back what ends it. */
export function keepOut(browser) {
  const { permanentKey } = browser
  secret.add(permanentKey)
  lazy.SessionStore.setCustomTabValue(tabOf(browser), SECRET, 'yes')
  return () => {
    secret.delete(permanentKey)
    const tab = tabOf(browser)
    if (tab) lazy.SessionStore.deleteCustomTabValue(tab, SECRET)
  }
}
function isSecret(browser) {
  if (secret.has(browser?.permanentKey)) return true
  const tab = tabOf(browser)
  return Boolean(tab) && lazy.SessionStore.getCustomTabValue(tab, SECRET) !== ''
}

/** A copy of a tab is there for a moment before the engine has written down what it is a copy of. For each window. */
export function keepCopiesOut(gBrowser) {
  const { duplicateTab } = gBrowser
  gBrowser.duplicateTab = function (tab, ...how) {
    const copy = duplicateTab.call(this, tab, ...how)
    if (isSecret(tab.linkedBrowser)) keepOut(copy.linkedBrowser)
    return copy
  }
}

/** What an extension asks for in its manifest. */
const wanted = new WeakMap()
function asksFor(policy, uri) {
  if (!wanted.has(policy)) wanted.set(policy, new MatchPatternSet(policy.extension?.manifest.webstore?.host_permissions ?? [], { ignorePath: true, restrictSchemes: false }))
  return wanted.get(policy).matches(uri)
}

/** By address: for a page that is on its way, for one that sleeps, and for what a command names. Null when nothing speaks against it. */
export function refusalOfAddress(policy, uri) {
  if (uri.schemeIs('blob')) {
    const { origin } = new URL(uri.spec)
    return origin === 'null' ? null : refusalOfAddress(policy, Services.io.newURI(origin))
  }
  if (uri.schemeIs('about')) {
    const [name] = uri.filePath.split('?')
    if (WARNINGS.includes(name)) return WORDS.target
    return ['blank', 'srcdoc', ...STAND_INS].includes(name) ? null : WORDS.browser
  }
  if (uri.schemeIs('chrome') || uri.schemeIs('resource')) return WORDS.browser
  if (uri.schemeIs('moz-extension')) return WebExtensionPolicy.getByURI(uri) === policy ? null : WORDS.other
  if (uri.schemeIs('file')) return policy.fileSchemeAllowed ? null : WORDS.file
  if (!WEB.includes(uri.scheme)) return WORDS.page
  if (uri.schemeIs('data')) return null
  // With a dot at the end of its name it is the same server.
  if (uri.host.endsWith('.')) return refusalOfAddress(policy, uri.mutate().setHost(uri.host.replace(/\.+$/, '')).finalize())
  if (WebExtensionPolicy.isRestrictedURI(uri) || STORES.some(store => uri.host === store || uri.host.endsWith(`.${store}`))) return WORDS.store
  if (policy.checkGuarded(uri) || policy.quarantinedFromURI(uri)) return WORDS.policy
  // The right to use pages counts for all websites, whichever the manifest names. But a website that the person has taken away from the extension
  // stays closed.
  return !policy.canAccessURI(uri) && asksFor(policy, uri) ? WORDS.page : null
}

/** Whose page it is. In a box a document has no owner of its own, only the note of who put it there. */
export const ownerOf = owner => (owner?.isNullPrincipal ? owner.precursorPrincipal : owner) ?? null

const isPdf = ({ originNoSuffix }) => originNoSuffix === 'resource://pdf.js'
const isStandIn = ({ documentURI: uri }) => uri?.schemeIs('about') && STAND_INS.includes(uri.filePath.split('?')[0])

function refusalOfDocument(policy, { documentPrincipal: owner, documentURI }) {
  if (owner.isSystemPrincipal) return WORDS.browser
  if (owner.addonPolicy) return owner.addonPolicy === policy ? null : WORDS.other
  return refusalOfAddress(policy, documentURI) ?? (owner.isContentPrincipal && !isPdf(owner) ? refusalOfAddress(policy, owner.URI) : null)
}

/** Why an extension may not have this tab at all. Null when it may. One that sleeps has only its address. */
export function refusalOf(policy, browser, { isAsleep = false } = {}) {
  if (isSecret(browser)) return WORDS.target
  // `view-source:` and the like stand only here.
  const refused = refusalOfAddress(policy, browser.currentURI)
  const page = isAsleep ? null : browser.browsingContext?.currentWindowGlobal
  return refused ?? (page ? refusalOfDocument(policy, page) : null)
}

/** Whether a frame stands in one of another extension, however deep. */
export function isInForeign({ parent }, policy) {
  const whose = ownerOf(parent?.currentWindowGlobal?.documentPrincipal)?.addonPolicy
  return Boolean(parent) && ((Boolean(whose) && whose !== policy) || isInForeign(parent, policy))
}

/** Whether scripts, presses and keys may go into a document: the page itself, or a frame in it. The browser's own reader for PDFs and what
 * stands in the place of a page can only be looked at, and pages of extensions have a life of their own. A website
 * in a frame of another extension is as closed as that frame. */
export function isOpen(policy, context) {
  const page = context?.currentWindowGlobal
  if (!page || isSecret(context.top.embedderElement) || isInForeign(context, policy)) return false
  const { documentPrincipal: owner } = page
  const whose = ownerOf(owner)
  if (whose?.addonPolicy || isPdf(owner) || isStandIn(page)) return false
  if (!whose) return !refusalOfDocument(policy, page)
  return whose.isContentPrincipal && !refusalOfDocument(policy, page) && !refusalOfAddress(policy, whose.URI)
}
