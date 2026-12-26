/* One request of a page from its first word to its last, and what Chrome's protocol tells of it (the domain Network). The engine's observer for its
 * own developer tools knows what happens, and calls the methods here that begin with `add` (NetworkObserver.sys.mjs). After a redirect there is a
 * new request with the same number. A web socket begins as a request too (sockets.sys.mjs). */

import { NetworkHelper } from 'resource://devtools/shared/network-observer/NetworkHelper.sys.mjs'
import { NetworkUtils } from 'resource://devtools/shared/network-observer/NetworkUtils.sys.mjs'
import { clearTimeout, setTimeout } from 'resource://gre/modules/Timer.sys.mjs'
import { answeredHeaders, askedHeaders, asObject, attempt, isAddedLater, isInternal, isSecret, linesOf } from './bytes.sys.mjs'
import { read, sentWith, textOf, unpack } from './bytes.sys.mjs'
import { refusalOfAddress } from './closed.sys.mjs'
import { refuse } from './errors.sys.mjs'
import { beforehand, describeFailure, reasonOf } from './failures.sys.mjs'
import { contextOf, frameIdOf, hasLoaderId, loaderIdOf, now } from './ids.sys.mjs'

/* ---- Kinds */

/** What the engine calls a request (nsIContentPolicy.idl) → what Chrome calls it. What stands in no line is Other. */
const KINDS = {
  DOCUMENT: 'Document',
  SUBDOCUMENT: 'Document',
  STYLESHEET: 'Stylesheet',
  XSLT: 'Stylesheet',
  IMAGE: 'Image',
  IMAGESET: 'Image',
  MEDIA: 'Media',
  FONT: 'Font',
  UA_FONT: 'Font',
  SCRIPT: 'Script',
  XMLHTTPREQUEST: 'XHR',
  FETCH: 'Fetch',
  WEBSOCKET: 'WebSocket',
  WEB_MANIFEST: 'Manifest',
  PING: 'Ping',
  BEACON: 'Ping',
  CSP_REPORT: 'CSPViolationReport',
  WEB_IDENTITY: 'FedCM',
  // Only inside of the engine these two are kinds of their own.
  INTERNAL_EVENTSOURCE: 'EventSource',
  INTERNAL_TRACK: 'TextTrack',
}
const kinds = new Map(Object.entries(KINDS).map(([name, kind]) => [Ci.nsIContentPolicy[`TYPE_${name}`], kind]))

export function kindOf(channel) {
  const { externalContentPolicyType, internalContentPolicyType, isPreflight } = channel.loadInfo
  if (isPreflight) return 'Preflight'
  const kind = kinds.get(internalContentPolicyType) ?? kinds.get(externalContentPolicyType)
  // Only this header tells <link rel=prefetch> from the rest (nsPrefetchService.cpp).
  return kind ?? (attempt(() => channel.getRequestHeader('Sec-Purpose'), '').startsWith('prefetch') ? 'Prefetch' : 'Other')
}

/* ---- One request */

const { nsILoadInfo: rule } = Ci
const originOf = (address, base) => attempt(() => `${new URL(address, base).origin}/`, '')
const { NS_BINDING_ABORTED, NS_BINDING_REDIRECTED, NS_ERROR_DOM_BAD_URI, NS_OK } = Cr
const { REDIRECT_MODE_FOLLOW, REDIRECT_MODE_MANUAL } = Ci.nsIHttpChannelInternal
const NOTHING = 'No data found for resource with given identifier'
const isLocal = host => /^(localhost|127\..*|::1)$/.test(host)
const TLS = { 1: 'TLS 1.0', 2: 'TLS 1.1', 3: 'TLS 1.2', 4: 'TLS 1.3' }
/** For so long the process of a page may take until it says that the page may not read an answer. */
const DOUBT = 1000
/** For so long the engine's observer may take until it has read what the channel has already got. */
const READING = 100

/** Chrome gives these up when the server says that something went wrong. For the page they would be of no use. */
const NEEDS_SUCCESS = ['Font', 'Prefetch', 'Script', 'Stylesheet']

/** Whoever the engine's observer tells of a request has to have all of these. */
export class Listener {
  addCacheDetails() {}
  addEventTimings() {}
  addRawHeaders() {}
  addRequestPostData() {}
  addResponseCache() {}
  addResponseContent() {}
  addResponseContentComplete() {}
  addResponseStart() {}
  addSecurityInfo() {}
  addServerTimings() {}
  addServiceWorkerTimings() {}
  onAuthPrompt(question, { forwardAuthPrompt }) {
    forwardAuthPrompt()
  }
}

export class Request extends Listener {
  /** How many bytes of the answer have come. */
  received = 0

  /** `number` is that of the engine's ChannelWrapper, which stays the same over redirects. `before` is the request that has led to this one. */
  constructor(network, channel, number, before) {
    super()
    const { loadInfo, URI: uri } = channel
    const { session } = network
    this.network = network
    this.channel = channel
    this.number = number
    this.began = now()
    this.isHttp = channel instanceof Ci.nsIHttpChannel
    this.hop = attempt(() => channel.redirectCount, 0)
    this.kind = kindOf(channel)
    this.url = uri.specIgnoringRef
    /** An extension that may not go there learns that there was a request to this website, but not what it was about, nor what was sent. */
    this.isClosed = this.isHttp && refusalOfAddress(session.extension.policy, uri) !== null
    this.address = this.isClosed ? originOf(this.url) : this.url
    this.keepsSecrets = !network.cookies.mayKnow(uri)

    // After a redirect the frame that has asked can be gone.
    const context = BrowsingContext.get(NetworkUtils.getChannelBrowsingContextID(channel)) ?? session.top
    this.frameId = before?.frameId ?? frameIdOf(context)
    // The engine makes requests of workers in the main process, and those that outlive their page too. Both have no window, only a tab. That of the
    // page has the page as its owner, a worker has its script.
    const isLoose = !loadInfo.browsingContextID && Boolean(loadInfo.associatedBrowsingContextID)
    const page = context.currentWindowGlobal
    const isOfWorker = isLoose && loadInfo.loadingPrincipal?.spec !== page?.documentPrincipal.spec
    this.asker = isLoose ? (isOfWorker ? null : page) : WindowGlobalParent.getByInnerWindowId(loadInfo.innerWindowID)
    if (this.isDocument) {
      // The address with which it began. When the engine has made https of http by itself, this is the second channel, and nobody has told of the
      // first.
      const { spec } = this.hop ? channel.originalURI : uri
      this.id = this.loaderId = before?.loaderId ?? session.part('frames').begin(context, spec, number).loaderId
    } else {
      this.id = `1000.${number}`
      this.loaderId = before?.loaderId ?? loaderIdOf(this.asker)
    }
    this.documentURL = this.#addressOfAsker(context)
    const maySee = !this.isClosed && network.isOpen(this.isDocument ? loadInfo.triggeringPrincipal : loadInfo.loadingPrincipal)
    this.sent = this.isHttp && maySee ? sentWith(channel) : null
    // The page itself asks whether there is something new. Then "no" is the answer that it gets.
    this.asksForNews = this.isHttp && ['If-None-Match', 'If-Modified-Since'].some(name => attempt(() => channel.getRequestHeader(name)))
  }

  get isDocument() {
    return this.kind === 'Document'
  }

  /** Extensions drop their list as soon as this belongs to another website. In Chrome frames of other websites and workers have a session of their
   * own, so there nobody hears of them. Here they are told as something that the page has asked for. */
  #addressOfAsker(context) {
    const page = this.network.session.top?.currentWindowGlobal?.documentURI
    const own = this.isDocument ? this.channel.URI : this.asker?.documentURI
    if (this.isDocument && !context.parent) return this.address
    const isOfPage = own && page && attempt(() => own.asciiHost === page.asciiHost)
    return (isOfPage ? own : page ?? own ?? this.channel.URI).specIgnoringRef
  }

  #say(event, params = {}) {
    this.network.session.say(`Network.${event}`, { requestId: this.id, ...params })
  }

  /** Those of which the extension may know. Of a website that is closed to it that is only where it leads on to. */
  shown(headers) {
    if (!this.isClosed) return headers.filter(([name]) => !isInternal(name) && !(this.keepsSecrets && isSecret(name)))
    const isLocation = name => /^location$/i.test(name)
    return headers
      .filter(([name]) => isLocation(name) || /^sec-fetch-/i.test(name))
      .map(([name, value]) => [name, isLocation(name) ? originOf(value, this.url) : value])
  }

  /* ---- What Chrome's protocol calls Request and Response */

  /** `isWhole` also has the cookies, and what was sent along however long it is. */
  describe({ isWhole = false } = {}) {
    const { channel, sent } = this
    const isTold = ([name]) => !isAddedLater(name) && (isWhole || !/^cookie$/i.test(name))
    const headers = this.isHttp ? this.shown(askedHeaders(channel)).filter(isTold) : []
    const { longest } = this.network
    const isShort = isWhole || this.isDocument || !longest || sent?.size <= longest
    const text = sent?.letters && isShort ? read(sent.letters) : null
    return {
      url: this.address,
      ...(channel.URI.hasRef && !this.isClosed ? { urlFragment: `#${channel.URI.ref}` } : {}),
      method: this.isHttp ? channel.requestMethod : 'GET',
      headers: asObject(headers),
      ...(sent ? { hasPostData: true } : {}),
      ...(text === null ? {} : { postData: text }),
      ...(sent?.letters && isShort ? { postDataEntries: [{ bytes: btoa(sent.letters) }] } : {}),
      mixedContentType: 'none',
      initialPriority: this.isDocument ? 'VeryHigh' : this.#priority(),
      referrerPolicy: NetworkUtils.getReferrerPolicy(channel) || 'strict-origin-when-cross-origin',
    }
  }

  #priority() {
    const priority = NetworkUtils.getChannelPriority(this.channel) ?? 0
    if (priority < 0) return priority <= -20 ? 'VeryHigh' : 'High'
    return priority === 0 ? 'Medium' : priority < 20 ? 'Low' : 'VeryLow'
  }

  /** Who wanted it. The line in the script that did only the process of the page would know. */
  #initiator() {
    const { cause, channel } = this
    const { loadInfo } = channel
    if (this.kind === 'Preflight') return { type: 'preflight', ...(cause ? { requestId: cause.id } : {}) }
    if (this.kind === 'Other' || (this.isDocument && !loadInfo.frameBrowsingContextID)) return { type: 'other' }
    const who = loadInfo.triggeringPrincipal
    const isScript = ['XHR', 'Fetch', 'EventSource', 'Ping'].includes(this.kind)
    return { type: isScript ? 'script' : 'parser', ...(who?.isContentPrincipal && this.network.isOpen(who) ? { url: who.spec } : {}) }
  }

  /** From the channel as it is now, or `made`, an answer that an extension has thought up: { status, phrase, headers }. */
  respond(made) {
    const { channel, isHttp } = this
    const isSafe = channel.URI.schemeIs('https') || channel.URI.schemeIs('wss')
    const headers = made?.headers ?? (isHttp ? answeredHeaders(channel) : [['Content-Type', channel.contentType]])
    const isFromLine = isHttp && !made && !this.isFromCache
    const timing = isFromLine && this.#timing()
    const identity = isFromLine && isSafe && this.#identity()
    const address = isFromLine && attempt(() => channel.QueryInterface(Ci.nsIHttpChannelInternal).remoteAddress)
    return {
      url: this.address,
      status: made?.status ?? (isHttp ? attempt(() => channel.responseStatus, 0) : 200),
      statusText: made?.phrase ?? (isHttp ? attempt(() => channel.responseStatusText, '') : 'OK'),
      // Chrome shows new cookies only in responseReceivedExtraInfo.
      headers: asObject(this.shown(headers).filter(([name]) => !/^set-cookie$/i.test(name))),
      mimeType: attempt(() => channel.contentType, '').replace('application/x-unknown-content-type', ''),
      charset: attempt(() => channel.contentCharset, '') ?? '',
      connectionReused: false,
      connectionId: 0,
      ...(address ? { remoteIPAddress: address, remotePort: attempt(() => channel.remotePort, 0) } : {}),
      fromDiskCache: Boolean(this.isFromCache),
      fromServiceWorker: Boolean(this.isFromWorker),
      fromPrefetchCache: false,
      encodedDataLength: this.head?.length ?? 0,
      ...(timing ? { timing } : {}),
      responseTime: Date.now(),
      protocol: isHttp ? NetworkUtils.getProtocol(channel) : channel.URI.scheme,
      securityState: isSafe || isLocal(attempt(() => channel.URI.asciiHost, '')) ? 'secure' : 'insecure',
      ...(identity ? { securityDetails: identity } : {}),
    }
  }

  /** In milliseconds since the beginning. The engine counts in microseconds, by the clock on the wall. */
  #timing() {
    const { channel } = this
    if (!attempt(() => channel.requestStartTime)) return null
    const start = channel.asyncOpenTime
    const since = time => (time >= start ? (time - start) / 1000 : -1)
    return {
      requestTime: now() - (Date.now() - start / 1000) / 1000,
      proxyStart: -1,
      proxyEnd: -1,
      dnsStart: since(channel.domainLookupStartTime),
      dnsEnd: since(channel.domainLookupEndTime),
      connectStart: since(channel.connectStartTime),
      connectEnd: since(channel.connectEndTime),
      sslStart: since(channel.secureConnectionStartTime),
      sslEnd: channel.secureConnectionStartTime ? since(channel.connectEndTime) : -1,
      workerStart: -1,
      workerReady: -1,
      workerFetchStart: -1,
      workerRespondWithSettled: -1,
      sendStart: since(channel.requestStartTime),
      sendEnd: since(channel.requestStartTime),
      pushStart: 0,
      pushEnd: 0,
      receiveHeadersStart: since(channel.responseStartTime),
      receiveHeadersEnd: since(channel.responseStartTime),
    }
  }

  /** The certificate of the server. */
  #identity() {
    const { securityInfo: safety } = this.channel
    const identity = attempt(() => safety?.serverCert)
    if (!identity) return null
    return {
      protocol: TLS[safety.protocolVersion] ?? '',
      keyExchange: '',
      keyExchangeGroup: safety.keaGroupName,
      cipher: safety.cipherName,
      certificateId: 0,
      subjectName: identity.commonName,
      sanList: [],
      issuer: identity.issuerCommonName || identity.issuerOrganization,
      validFrom: identity.validity.notBefore / 1e6,
      validTo: identity.validity.notAfter / 1e6,
      signedCertificateTimestampList: [],
      certificateTransparencyCompliance: 'unknown',
      encryptedClientHello: Boolean(attempt(() => safety.isAcceptedEch)),
    }
  }

  /* ---- What happens, in this order */

  /** It goes out. After a redirect this also tells what the server had said. `cause` is the request for which another website is asked beforehand. */
  begin({ before, cause } = {}) {
    // The engine tells what goes through a socket only for those of a window. In Chrome one of a worker belongs to a session of its own.
    if (!this.network.isTelling || (this.kind === 'WebSocket' && !this.channel.loadInfo.innerWindowID)) return
    this.isTold = true
    this.cause = cause
    if (this.kind === 'WebSocket') this.network.sockets.begin(this)
    else this.#sayRequest({ before })
  }

  #sayRequest({ address = this.address, before }) {
    this.#say('requestWillBeSent', {
      loaderId: this.loaderId,
      documentURL: this.documentURL,
      request: { ...this.describe(), url: address },
      timestamp: now(),
      wallTime: Date.now() / 1000,
      initiator: this.#initiator(),
      redirectHasExtraInfo: Boolean(before?.hasExtraInfo),
      ...(before?.response ? { redirectResponse: before.response } : {}),
      type: this.kind,
      frameId: this.frameId,
      hasUserGesture: this.channel.loadInfo.hasValidUserGestureActivation,
    })
  }

  addRawHeaders({ rawHeaders }) {
    // With a password the same request goes out once more, and Chrome tells of that only once.
    if (!this.isTold || this.isOver || this.isOut) return
    this.isOut = true
    const headers = asObject(this.shown(linesOf(rawHeaders)))
    if (this.kind === 'WebSocket') return this.network.sockets.ask(this, headers)
    const connectTiming = { requestTime: now() }
    this.#say('requestWillBeSentExtraInfo', { associatedCookies: [], headers, connectTiming, siteHasCookieInOtherPartition: false })
  }

  /** The head of the answer is here. The engine waits meanwhile, so the answer can still be held. */
  addResponseStart(answer) {
    this.network.guard(this.channel, () => this.#answer(answer))
  }

  #answer({ fromCache, fromServiceWorker, rawHeaders }) {
    if (this.isOver) return
    const { channel, network } = this
    this.isFromWorker = fromServiceWorker
    this.isFromCache = fromCache && !fromServiceWorker
    this.head = rawHeaders
    this.response = this.respond()
    if (this.kind === 'WebSocket') return this.isTold && network.sockets.answer(this)
    this.leadsOn = NetworkUtils.isRedirect(this.response.status) && Boolean(attempt(() => channel.getResponseHeader('Location')))
    this.isUnchanged = this.response.status === 304
    if (this.isFromCache) this.isTold && this.#say('requestServedFromCache')
    else if (this.isHttp && !fromServiceWorker) {
      network.brake?.start(this)
      if (this.isTold) this.untoldHead = this.#wholeHead()
      if (!this.asksForPassword) this.#sayHead()
    }
    // Only the engine wanted to know whether what it has is still good. The page gets the whole answer (addMergedResponse).
    if (this.isUnchanged && !this.asksForNews) return
    this.offer()
  }

  /** Whether the engine will perhaps ask once more, with a password. Chrome only tells of the last answer. */
  get asksForPassword() {
    return [401, 407].includes(this.response?.status)
  }

  /** The head as it came, with the new cookies. */
  #wholeHead() {
    const isShown = line => this.shown([[line.slice(0, line.indexOf(':')), '']]).length > 0
    const headersText = this.isClosed ? '' : this.head?.split('\r\n').filter(isShown).join('\r\n')
    return {
      blockedCookies: [],
      headers: asObject(this.shown(answeredHeaders(this.channel))),
      resourceIPAddressSpace: 'Unknown',
      statusCode: this.response.status,
      ...(headersText ? { headersText } : {}),
    }
  }
  #sayHead() {
    if (!this.untoldHead) return
    this.hasExtraInfo = true
    this.#say('responseReceivedExtraInfo', this.untoldHead)
    this.untoldHead = null
  }

  /** Nothing is new, and the engine has put its own copy together with what the server has said. */
  addMergedResponse() {
    if (this.asksForNews || this.isOver) return
    this.network.guard(this.channel, () => {
      this.response = this.respond()
      this.offer()
    })
  }

  /** An extension may hold it. */
  offer() {
    if (this.network.holding.wants(this, 'Response')) this.network.holding.hold(this, 'Response')
    else if (!this.asksForPassword) this.show()
  }

  /** The answer goes to the page. */
  show() {
    if (!this.isTold || !this.response) return
    this.#sayHead()
    if (this.isShown || this.leadsOn || this.kind === 'WebSocket' || this.#isKeptFromPage()) return
    this.isShown = true
    const { frameId, hasExtraInfo = false, kind: type, loaderId, response } = this
    this.#say('responseReceived', { loaderId, timestamp: now(), type, response, hasExtraInfo, frameId })
  }

  /** Whether the page has asked another website that does not let it read the answer. Chrome tells of no answer then. Here the process of the page
   * decides it, and says so only when the whole answer has passed this place. */
  #isKeptFromPage() {
    const { channel } = this
    // What a service worker answers is good for its page, whatever stands in the head.
    if (!this.isHttp || this.isFromWorker) return false
    const { cookiePolicy, isPreflight, securityMode } = channel.loadInfo
    if (isPreflight || securityMode !== rule.SEC_REQUIRE_CORS_INHERITS_SEC_CONTEXT) return false
    const origin = attempt(() => channel.getRequestHeader('Origin'))
    if (!origin || attempt(() => new URL(this.url).origin) === origin) return false
    const said = name => attempt(() => channel.getResponseHeader(`Access-Control-Allow-${name}`))
    if (cookiePolicy === rule.SEC_COOKIES_INCLUDE) return said('Origin') !== origin || said('Credentials') !== 'true'
    return !['*', origin].includes(said('Origin'))
  }

  /** After each piece, with all pieces so far. */
  addResponseContent(content) {
    if (this.isOver || this.isMoved) return
    const size = content.encodedBodySize ?? content.size ?? 0
    const more = size - this.received
    this.content = content
    if (more <= 0) return
    this.received = size
    if (!this.isHeld && this.response) this.show()
    if (this.isShown) this.#say('dataReceived', { timestamp: now(), dataLength: more, encodedDataLength: this.isFromCache ? 0 : more })
  }

  addResponseContentComplete({ truncated: isTruncated = false } = {}) {
    if (this.isOver || this.isMoved) return
    // Only its beginning is there, and nobody can do anything with that.
    if (isTruncated) Object.assign(this, { content: null, isEvicted: true })
    // Another request goes on with it, but it can still be to come. One that leads to a page of an extension is never told.
    if (this.leadsOn && this.channel.status === NS_BINDING_REDIRECTED) this.#endIn(DOUBT, NS_OK)
    else this.end()
  }

  onAuthPrompt(question, answers) {
    // The engine asks the first request, also when the question belongs to where that one has led.
    this.network.askForPassword(this, question, answers)
  }

  /** The channel has come to its end. When the page may not read an answer it does so twice: first all is well, and a moment later it is not. */
  stop(status) {
    // Later on it can have another status, because the process of the page stops the request too. This only counts when the page has given up an
    // answer that it has not got yet.
    if (this.firstStatus === undefined || (this.isHeld && !Components.isSuccessCode(status))) this.firstStatus = status
    else if (this.isInDoubt && !Components.isSuccessCode(status)) return this.end(status)
    this.#endUnchanged()
  }

  /** The extension has said how it goes on. */
  letGo() {
    this.isHeld = false
    this.#endUnchanged()
  }

  /** When nothing is new (304) the engine's observer looks into the cache before it says that all has come. From the second time on it waits there
   * until the memory is cleaned (CacheEntry.sys.mjs). So such a request ends by itself, as soon as the page may have the whole answer. */
  #endUnchanged() {
    if (this.isUnchanged && this.firstStatus !== undefined && !this.isHeld && !this.isInDoubt) this.#endIn(READING)
  }

  /** Unless something else ends it before. */
  #endIn(ms, ...how) {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.end(...how), ms)
  }

  /** The last word. `reason` is that of the rule that has stopped it. */
  end(status = this.firstStatus ?? this.channel.status, reason = this.channel.loadInfo.requestBlockingReason) {
    if (this.isOver || this.isMoved) return
    if (this.made) this.response ??= this.respond(this.made)
    const isGood = !this.failure && this.#isGood(status)
    if (isGood && !this.isInDoubt && this.#isKeptFromPage()) {
      this.isInDoubt = true
      return this.#endIn(DOUBT, NS_ERROR_DOM_BAD_URI, rule.BLOCKING_REASON_CORSMISSINGALLOWORIGIN)
    }
    clearTimeout(this.timer)
    if (isGood) this.show()
    if (!isGood) this.#fail(status, reason)
    else if (this.leadsOn && this.#redirectMode !== REDIRECT_MODE_FOLLOW) this.#stayHere()
    else if (this.#isUseless()) this.#fail(NS_BINDING_ABORTED, 0)
    else if (this.isTold && this.kind !== 'WebSocket') this.#say('loadingFinished', { timestamp: now(), encodedDataLength: this.#length() })
    if (this.endsWell) this.isDocument ? this.#dropRest(this.channel) : this.channel.cancel(NS_BINDING_ABORTED)
    this.isOver = true
    this.type = attempt(() => this.channel.contentType, '')
    this.network.over(this)
    this.asker = this.cause = this.channel = null
  }

  /** The page gets a text of the extension, and nobody needs the rest of what the server sends. It would only take up the line. But as long as the
   * new document is not there, that would be lost with it. */
  #dropRest(channel) {
    const last = contextOf(this.frameId)?.currentWindowGlobal
    // A new process begins with an empty page. And the next page can be there already when we look.
    const isHere = page => page && !page.isInitialDocument && (page !== last || (hasLoaderId(page) && loaderIdOf(page) === this.loaderId))
    const look = times => {
      const context = contextOf(this.frameId)
      if (!context || isHere(context.currentWindowGlobal)) channel.cancel(NS_BINDING_ABORTED)
      else if (times) setTimeout(look, 100, times - 1)
    }
    look(100)
  }

  /** The engine has other words for some ends that are good (NetworkUtils.getBlockedReason). */
  #isGood(status) {
    if (Components.isSuccessCode(status) || (this.endsWell && !this.channel.canceled)) return true
    if (!this.response) return false
    const name = ChromeUtils.getXPCOMErrorName(status)
    if (['NS_ERROR_PARSED_DATA_CACHED', 'NS_IMAGELIB_ERROR_FAILURE'].includes(name)) return true
    // An answer of a service worker that comes from another address goes on in a second channel (InterceptedHttpChannel.cpp).
    return (name === 'NS_ERROR_ABORT' && (this.kind === 'Ping' || this.isFromWorker)) || (name === 'NS_BINDING_REDIRECTED' && this.isFromWorker)
  }

  get #redirectMode() {
    return attempt(() => this.channel.QueryInterface(Ci.nsIHttpChannelInternal).redirectMode, REDIRECT_MODE_FOLLOW)
  }
  /** The page has asked in such a way that nobody goes on to the next address (fetch with redirect: 'manual' or 'error'). In the first case Chrome
   * tells of the next request too, and that nothing comes of it. */
  #stayHere() {
    if (this.#redirectMode !== REDIRECT_MODE_MANUAL) return this.#fail(Cr.NS_ERROR_FAILURE, 0)
    const next = attempt(() => Services.io.newURI(this.channel.getResponseHeader('Location'), null, this.channel.URI))
    if (next && this.isTold) {
      const isClosed = refusalOfAddress(this.network.session.extension.policy, next) !== null
      this.#sayRequest({ address: isClosed ? originOf(next.spec) : next.specIgnoringRef, before: this })
    }
    this.#fail(NS_BINDING_ABORTED, 0)
  }

  /** The whole answer has come, but not for the page: it is a file that is saved, or the server has nothing better to say than that there is a
   * mistake. */
  #isUseless() {
    if (NEEDS_SUCCESS.includes(this.kind)) return this.response?.status >= 400
    return this.isDocument && attempt(() => this.channel.QueryInterface(Ci.nsIHttpChannelInternal).channelIsForDownload, false)
  }

  /** How much has come over the line, with the head. */
  #length() {
    if (!this.isHttp || this.isFromCache) return 0
    return attempt(() => this.channel.transferSize, 0) || this.received
  }

  /** `failure` is what an extension has wanted: { errorText, blockedReason }. */
  #fail(status, reason) {
    const { holding, sockets } = this.network
    const { blockedReason, corsError, errorText } = this.failure ?? describeFailure(status, reason)
    const isGivenUp = errorText === 'net::ERR_ABORTED'
    if (!isGivenUp && !this.failure && !this.response && holding.wants(this, 'Response')) holding.tellFailure(this, reasonOf(errorText))
    if (!this.isTold) return
    if (this.kind === 'WebSocket') return sockets.fail(this, errorText)
    // The reason lies with the question beforehand, and Chrome says it of the request for which that was asked.
    if (corsError && this.cause) this.cause.corsError = beforehand(corsError)
    const problem = this.corsError ?? corsError
    this.#say('loadingFailed', {
      timestamp: now(),
      type: this.kind,
      errorText,
      canceled: isGivenUp,
      ...(blockedReason ? { blockedReason } : {}),
      ...(problem ? { corsErrorStatus: { corsError: problem, failedParameter: '' } } : {}),
    })
  }

  /* ---- Afterwards */

  /** The text of the answer, or base64 when it is none. */
  async read() {
    const { content, isClosed, isEvicted, isReplaced, type } = this
    if (isEvicted) refuse('Request content was evicted from inspector cache')
    if (!content || !this.isOver || isClosed || !this.response) refuse(NOTHING)
    // Addresses that begin with data: bring it along themselves.
    if (!content.encodedData) return { body: content.text ?? '', base64Encoded: content.encoding === 'base64' }
    // A text of an extension is not packed, whatever the head of the answer says. And what a server calls packed can be something else.
    const bytes = await unpack(content.encodedData, isReplaced ? [] : content.compressionEncodings).catch(() => refuse(NOTHING))
    if (!NetworkHelper.isTextMimeType(type)) return { body: bytes.toBase64(), base64Encoded: true }
    return { body: textOf(bytes, { charset: content.contentCharset, type }), base64Encoded: false }
  }

  readSent() {
    if (!this.sent?.letters) refuse('No post data available for the request')
    const text = read(this.sent.letters)
    return text === null ? { postData: btoa(this.sent.letters), base64Encoded: true } : { postData: text, base64Encoded: false }
  }

  /** How much room the texts take. */
  get weight() {
    return (this.content ? this.received : 0) + (this.sent?.letters?.length ?? 0)
  }
  /** They take too much. */
  forget() {
    this.content = this.sent = null
    this.isEvicted = true
  }
}
