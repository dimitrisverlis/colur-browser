/* The cookies that an extension gets with the page that it uses (Network.getCookies and its relatives). Chrome gives it the cookies of all websites
 * at which the person is signed in, also those that no script may read. Here it gets less: only those of websites that stand in this tab now and
 * are open to the extension, of a frame only what it has in this page, and all of it only out of the same container and the same kind of window.
 * To all other questions the answer is as if there were no cookies, clearing takes away no others, and the headers of requests do not name them
 * either (mayKnow). */

import { attempt } from './bytes.sys.mjs'
import { refusalOfAddress } from './closed.sys.mjs'
import { check, INVALID, refuse } from './errors.sys.mjs'

const { nsICookie: kind } = Ci
const SAME_SITE = { None: kind.SAMESITE_NONE, Lax: kind.SAMESITE_LAX, Strict: kind.SAMESITE_STRICT }
const YEAR = 365 * 24 * 60 * 60 * 1000

const isWeb = uri => uri.schemeIs('http') || uri.schemeIs('https')

/** Extensions send what they want, and the engine throws at an address that is none. */
const read = address => attempt(() => Services.io.newURI(address))
/** The address of a host. A dot in front only says "and all below it", and a number with colons in it needs brackets. */
const addressOf = (scheme, host) => read(`${scheme}://${host.replace(/^\./, '').replace(/^[^[]*:.*$/, '[$&]')}/`)
/** The website of an address: example.com for www.example.com. A number, and a name without a dot, belong to themselves. */
const siteOf = uri => Services.eTLD.getSchemelessSite(uri)

/** The address of what stands in the tab or in a frame, or of the document that has made it. */
function placeOf({ currentWindowGlobal: page }) {
  const { documentPrincipal: owner, documentURI } = page ?? {}
  return [documentURI, owner?.isContentPrincipal ? owner.URI : null].find(uri => uri && isWeb(uri)) ?? null
}

/** The page to which a cookie belongs that a frame of another website has got there: (https,example.com) → https://example.com. The third word is
 * a port, and an `f` at the end says that yet another website stands between the page and the frame. */
function pageOf({ originAttributes: { partitionKey } }) {
  const [, scheme, site, rest] = /^\((\w+),([^,)]+)(.*)\)$/.exec(partitionKey) ?? []
  return site ? { topLevelSite: `${scheme}://${site}`, isFar: rest.endsWith(',f') } : null
}

/** One of them as Chrome's protocol describes it (Network.Cookie). */
function describe(cookie) {
  const sameSite = Object.keys(SAME_SITE).find(word => SAME_SITE[word] === cookie.sameSite)
  const { topLevelSite, isFar } = pageOf(cookie) ?? {}
  const hasCrossSiteAncestor = isFar || (topLevelSite && siteOf(addressOf('https', cookie.rawHost)) !== siteOf(read(topLevelSite)))
  return {
    name: cookie.name,
    value: cookie.value,
    domain: cookie.host,
    path: cookie.path,
    expires: cookie.isSession ? -1 : cookie.expiry / 1000,
    size: cookie.name.length + cookie.value.length,
    httpOnly: cookie.isHttpOnly,
    secure: cookie.isSecure,
    session: cookie.isSession,
    ...(sameSite ? { sameSite } : {}),
    priority: 'Medium',
    sourceScheme: cookie.schemeMap & kind.SCHEME_HTTPS ? 'Secure' : cookie.schemeMap & kind.SCHEME_HTTP ? 'NonSecure' : 'Unset',
    sourcePort: -1,
    ...(topLevelSite ? { partitionKey: { topLevelSite, hasCrossSiteAncestor } } : {}),
  }
}

/** Whether a cookie goes along with a request to an address. */
function fits({ expiry, isDomain, isSecure, path, rawHost }, uri) {
  const { asciiHost: host, filePath } = uri
  const isThere = host === rawHost || (isDomain && host.endsWith(`.${rawHost}`))
  const isBelow = filePath === path || filePath.startsWith(path.replace(/\/?$/, '/'))
  // On this computer itself a page counts as safe without https too.
  const isSafe = () => uri.schemeIs('https') || Services.scriptSecurityManager.createContentPrincipal(uri, {}).isOriginPotentiallyTrustworthy
  return isThere && isBelow && expiry > Date.now() && (!isSecure || isSafe())
}

export class Cookies {
  constructor(session) {
    this.session = session
  }

  /** The addresses of all documents in the tab that are open to the extension. */
  get #places() {
    const { contexts, mayUse } = this.session
    return contexts.filter(mayUse).map(placeOf).filter(Boolean)
  }

  /** The websites of these documents, and whether they have the same cookies here as in a tab of their own. A frame of another website gets others in
   * every page, unless the person has allowed it more (requestStorageAccess). */
  get #sites() {
    const { contexts, mayUse, top } = this.session
    const main = top && placeOf(top)
    const sites = new Map()
    for (const context of contexts.filter(mayUse)) {
      const place = placeOf(context)
      if (!place) continue
      const site = siteOf(place)
      const { cookieJarSettings, usingStorageAccess } = context.currentWindowGlobal
      const isAtHome = (main && siteOf(main) === site) || usingStorageAccess || !cookieJarSettings?.partitionForeign
      sites.set(site, sites.get(site) || isAtHome)
    }
    return sites
  }

  /** Whether the extension may know what the person has at this address. Asked for every single request. */
  mayKnow = uri => {
    const { contexts, extension, mayUse } = this.session
    if (!isWeb(uri) || refusalOfAddress(extension.policy, uri)) return false
    const site = siteOf(uri)
    return contexts.some(context => {
      const place = placeOf(context)
      return place && siteOf(place) === site && mayUse(context)
    })
  }
  #mayKnowHost = host => ['https', 'http'].map(scheme => addressOf(scheme, host)).every(uri => uri && this.mayKnow(uri))

  /** The container and the kind of window. */
  get #attributes() {
    const { privateBrowsingId = 0, userContextId = 0 } = this.session.top?.originAttributes ?? {}
    return { firstPartyDomain: '', privateBrowsingId, userContextId }
  }

  /** The word under which the engine keeps what frames of other websites have in this page alone. */
  get #here() {
    const { top } = this.session
    const place = top && placeOf(top)
    return place ? ChromeUtils.getPartitionKeyFromURL(place.spec, '') : null
  }

  /** All that the extension may know of. */
  get #all() {
    const here = this.#here
    const pattern = JSON.stringify(this.#attributes)
    return [...this.#sites].flatMap(([site, isAtHome]) => {
      const isHere = ({ originAttributes: { partitionKey } }) => (partitionKey ? partitionKey.replace(/,f\)$/, ')') === here : isAtHome)
      return Services.cookies.getCookiesWithOriginAttributes(pattern, site).filter(cookie => isHere(cookie) && this.#mayKnowHost(cookie.rawHost))
    })
  }

  /** For some addresses, or for all documents of the tab. */
  get(params) {
    const { urls } = check(params, { urls: 'array?' })
    const asked = (urls?.map(read) ?? this.#places).filter(uri => uri && this.mayKnow(uri))
    return { cookies: this.#all.filter(cookie => asked.some(uri => fits(cookie, uri))).map(describe) }
  }

  getAll() {
    return { cookies: this.#all.map(describe) }
  }

  /** Gives back whether the engine has taken it. */
  set(params) {
    return this.#prepare(params)()
  }

  /** What is wrong is said before anything is written down. */
  setAll(params) {
    const { cookies } = check(params, { cookies: 'array' })
    const prepared = attempt(() => cookies.map(one => this.#prepare(one)))
    // Of several Chrome does not say what it is.
    if (!prepared) refuse('Invalid cookie fields', INVALID)
    for (const write of prepared) write()
  }

  /** Looks at what an extension wants to set, and gives back what does it. */
  #prepare(params) {
    check(params, { name: 'string', value: 'string', url: 'string?', domain: 'string?', path: 'string?', secure: 'boolean?' })
    check(params, { httpOnly: 'boolean?', sameSite: 'string?', expires: 'number?', partitionKey: 'object?' })
    const { name, value, url, domain, path = '/', secure = false, httpOnly = false, sameSite, expires = -1, partitionKey } = params
    if (!url && !domain) refuse('At least one of the url or domain needs to be specified', INVALID)
    const uri = url ? read(url) : null
    if (url && !(uri && isWeb(uri))) refuse('URL must have scheme http or https', INVALID)
    const host = (domain || uri.asciiHost).toLowerCase()
    const isSecure = secure || Boolean(uri?.schemeIs('https'))
    // The engine looks at these two beginnings only when a website brings the cookie itself.
    const isOfHost = isSecure && !domain?.startsWith('.') && path === '/'
    if ((/^__secure-/i.test(name) && !isSecure) || (/^__host-/i.test(name) && !isOfHost)) refuse('Sanitizing cookie failed', INVALID)
    if (!this.#mayKnowHost(host)) refuse('Permission denied')
    const partition = partitionKey?.topLevelSite ? this.#partition(partitionKey, host) : ''
    if (!partition && !this.#sites.get(siteOf(addressOf('https', host)))) refuse('Permission denied')
    const attributes = { ...this.#attributes, partitionKey: partition }
    const isSession = expires < 0
    const until = Services.cookies.maybeCapExpiry(isSession ? Date.now() + YEAR : expires * 1000)
    const rule = SAME_SITE[sameSite] ?? kind.SAMESITE_UNSET
    const scheme = isSecure ? kind.SCHEME_HTTPS : kind.SCHEME_HTTP
    const all = [host, path, name, value, isSecure, httpOnly, isSession, until, attributes, rule, scheme, Boolean(partition)]
    return () => Services.cookies.add(...all).result === Ci.nsICookieValidation.eOK
  }

  /** What frames have in another page is not to be had here. */
  #partition({ hasCrossSiteAncestor, topLevelSite }, host) {
    const top = read(topLevelSite)
    if (!top || !isWeb(top)) refuse('Deserializing cookie partition key failed', INVALID)
    const here = this.#here
    if (ChromeUtils.getPartitionKeyFromURL(top.spec, '') !== here) refuse('Permission denied')
    const isFar = hasCrossSiteAncestor && siteOf(addressOf('https', host)) === siteOf(top)
    return isFar ? here.replace(/\)$/, ',f)') : here
  }

  remove(params) {
    check(params, { name: 'string', url: 'string?', domain: 'string?', path: 'string?', partitionKey: 'object?' })
    const { name, url, domain, path, partitionKey } = params
    if (!url && !domain) refuse('At least one of the url and domain needs to be specified', INVALID)
    const uri = domain ? null : read(url)
    if (!domain && !(uri && isWeb(uri))) refuse('An http or https url URL must be specified', INVALID)
    const host = domain || uri.asciiHost
    const isMeant = cookie => cookie.name === name && cookie.host === host && (!path || cookie.path === path)
    this.#remove(this.#all.filter(cookie => isMeant(cookie) && pageOf(cookie)?.topLevelSite === partitionKey?.topLevelSite))
  }

  clear() {
    this.#remove(this.#all)
  }

  #remove(cookies) {
    for (const { host, name, originAttributes, path } of cookies) Services.cookies.remove(host, name, path, originAttributes)
  }
}
