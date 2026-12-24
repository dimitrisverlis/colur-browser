/* Websites that may talk to an extension of the Chrome Web Store. Its maker names them in the manifest
 * (externally_connectable). Mostly it is their own site, so that whoever signs in there is signed in in the extension too.
 *
 * Only these pages get chrome.runtime (actors/WebsitesChild.sys.mjs). Before a message is delivered, the main process asks
 * here again (ExtensionParent). Every other page hears what it would hear without the extension, so none finds out which
 * extensions somebody has. */

import { WebstorePackage } from './webstore-package.sys.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { ExtensionParent: 'resource://gre/modules/ExtensionParent.sys.mjs' })

const ACTOR = 'CustomWebsites'

/** *, *.com or *.co.uk: not a website, but a whole part of the web. */
function isWide(host) {
  if (!host.startsWith('*')) return false
  try {
    Services.eTLD.getBaseDomainFromHost(host.slice(2))
    return false
  } catch {
    return true
  }
}

/** Only safe pages, and only of sites that belong to somebody. Chrome also takes plain http and, since version 107, the
 * whole web. But then every page could see that somebody has this extension. */
const sitesIn = (patterns = []) =>
  patterns
    .map(pattern => /^(?:https|\*):\/\/([^/]+)(\/.*)$/.exec(pattern))
    .filter(found => found && !isWide(found[1]))
    .map(([, host, path]) => `https://${host}${path}`)

const known = new WeakMap()

/** The sites that an extension names. Works in the main process and in those of the pages. */
function sitesOf(policy) {
  if (!WebstorePackage.isStoreId(policy.id)) return null
  if (!known.has(policy)) {
    const manifest = policy.extension?.manifest ?? Services.cpmm.sharedData.get(`extension/${policy.id}/manifest`)
    known.set(policy, new MatchPatternSet(sitesIn(manifest?.webstore?.externally_connectable?.matches)))
  }
  return known.get(policy)
}

/** Whether an extension names this page. What a site has locked into a box without a name of its own does not count. */
const names = (policy, uri, principal) =>
  Boolean(sitesOf(policy)?.matches(uri)) && principal.isSameOrigin(uri) && (policy.privateBrowsingAllowed || !principal.isInPrivateBrowsing)

let now = ''

/** Tells the engine in which pages our part is needed. In all others it does not even wake up. */
async function renew(leaving) {
  const patterns = WebExtensionPolicy.getActiveExtensions()
    .filter(({ id }) => id !== leaving)
    .flatMap(policy => sitesOf(policy)?.patterns ?? [])
    .map(({ pattern }) => pattern)
  if (patterns.join() === now) return
  if (now) ChromeUtils.unregisterWindowActor(ACTOR)
  now = patterns.join()
  // Without any it would be needed everywhere.
  if (!now) return
  ChromeUtils.registerWindowActor(ACTOR, {
    child: { esModuleURI: 'resource://custom/actors/WebsitesChild.sys.mjs', events: { DOMWindowCreated: {}, DOMDocElementInserted: {}, pageshow: {} } },
    matches: patterns,
    allFrames: true,
  })

  // Pages that are open already, such as the one that asked somebody to add the extension. The engine tells them about the
  // extension itself right after this.
  await null
  const sites = new MatchPatternSet(patterns)
  const browsers = [...Services.wm.getEnumerator('navigator:browser')].flatMap(({ gBrowser }) => gBrowser?.browsers ?? [])
  const pages = browsers.flatMap(({ browsingContext }) => browsingContext?.getAllBrowsingContextsInSubtree() ?? []).map(({ currentWindowGlobal }) => currentWindowGlobal)
  for (const page of pages) if (page?.documentURI && !page.isClosed && sites.matches(page.documentURI)) page.getActor(ACTOR).sendAsyncMessage('look')
}

export const WebstoreWebsites = {
  /** From the start of the browser on: a page looks for chrome.runtime in its first lines. */
  watch() {
    const { apiManager } = lazy.ExtensionParent
    // No extension waits for this.
    apiManager.on('startup', () => void renew())
    apiManager.on('shutdown', (_, { id }) => void renew(id))
    renew()
  },

  /** Whether any extension that runs here names this page. */
  isNamed: ({ documentURIObject, nodePrincipal }) => WebExtensionPolicy.getActiveExtensions().some(policy => names(policy, documentURIObject, nodePrincipal)),

  /** Whether an extension listens to what a page or a script of its own says, a website, or another extension. As in Chrome:
   * whoever names nobody listens to all extensions and to no website. */
  listensTo({ id, manifest, policy }, { actor, extensionId }) {
    if (extensionId === id) return true
    if (!extensionId) return names(policy, actor.manager.documentURI, actor.manager.documentPrincipal)
    const rules = manifest.webstore?.externally_connectable
    return !rules || Boolean(rules.ids?.some(one => one === '*' || WebstorePackage.idOf(one) === extensionId))
  },
}
