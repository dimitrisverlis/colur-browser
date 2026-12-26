/* What a page sends and gets over the network, for the extension that uses it: Network, Fetch, and the cookies in Storage of Chrome's protocol. The
 * engine's observer for its own developer tools tells what happens (NetworkObserver.sys.mjs). It hears of all tabs, and only what belongs to this
 * one is looked at. What becomes of a request stands in requests.sys.mjs, what waits for the extension in holding.sys.mjs. */

import { NetworkObserver } from 'resource://devtools/shared/network-observer/NetworkObserver.sys.mjs'
import { NetworkUtils } from 'resource://devtools/shared/network-observer/NetworkUtils.sys.mjs'
import { NetUtil } from 'resource://gre/modules/NetUtil.sys.mjs'
import { clearTimeout, setTimeout } from 'resource://gre/modules/Timer.sys.mjs'
import { attempt, isToken, streamOf, written } from './bytes.sys.mjs'
import { ownerOf, refusalOfAddress } from './closed.sys.mjs'
import { Cookies } from './cookies.sys.mjs'
import { check, INVALID, refuse } from './errors.sys.mjs'
import { fits, Holding, piecesOf } from './holding.sys.mjs'
import { hasLoaderId, loaderIdOf, now } from './ids.sys.mjs'
import { Listener, Request } from './requests.sys.mjs'
import { Sockets } from './sockets.sys.mjs'

const TOPICS = ['modify-request', 'before-connect', 'examine-response', 'examine-merged-response', 'stop-request'].map(name => `http-on-${name}`)
/** A new tab, window or frame is there. */
const OPENED = 'browsing-context-attached'
const { TYPE_DOCUMENT, TYPE_INTERNAL_IMAGE_FAVICON, TYPE_SUBDOCUMENT } = Ci.nsIContentPolicy
const { INHIBIT_CACHING, LOAD_BYPASS_CACHE, VALIDATE_ALWAYS } = Ci.nsIRequest

/** Extensions turn the domain off and on again within a moment. In Chrome a request that is under way meanwhile goes on under its old name. So we
 * listen on for so long, and only say nothing. */
const LINGER = 3000
/** What Chrome keeps of the texts of answers: of one, and of all together. Nobody can ask for more than the last so many requests. */
const ONE = 20_000_000
const ALL = 200_000_000
const MOST = 5000

/** No page may set these itself, and Chrome does not let an extension do it either (cors::IsForbiddenRequestHeader). */
const FORBIDDEN = [
  'accept-(charset|encoding)|access-control-request-(headers|method|private-network)|connection|content-length|cookie2?|date|dnt|expect|host',
  'keep-alive|origin|referer|set-cookie|te|trailer|transfer-encoding|upgrade|via|(proxy|sec)-.*',
]
const isForbidden = name => new RegExp(`^(${FORBIDDEN.join('|')})$`, 'i').test(name)

/** Without a network the engine takes everything out of the cache, however old it is. With the first of these it looks whether that is still good, as
 * Chrome does. And what must not come from the cache gets the second one, because otherwise the engine gives up before the extension can hold it
 * (nsHttpChannel::OnBeforeConnect). */
const offline = flags => (flags & LOAD_BYPASS_CACHE ? (flags & ~LOAD_BYPASS_CACHE) | VALIDATE_ALWAYS : flags) | INHIBIT_CACHING

/** Chrome's word for what an extension does not let a page load. */
const BLOCKED = 'inspector'

/** The tabs in which the switch for the cache is ours → whether somebody still wants it. */
const passing = new Map()
/** The process of a page writes its own old copy of this switch back whenever it begins to load something (nsDocShell::LoadURI). So this waits until
 * that process has heard of the change, and looks again. */
async function useCacheAgain(browserId) {
  const clear = () => {
    const top = BrowsingContext.getCurrentTopByBrowserId(browserId)
    if (top && !passing.get(browserId)) top.defaultLoadFlags &= ~LOAD_BYPASS_CACHE
    return top?.embedderElement?.frameLoader
  }
  await attempt(() => clear()?.requestTabStateFlush())?.catch(() => {})
  clear()
  if (!passing.get(browserId)) passing.delete(browserId)
}

/** Makes a page as slow as the extension wants it (Network.emulateNetworkConditions). What the engine has for this goes on slowing down whatever is
 * under way when it is taken off (NetworkThrottleManager.sys.mjs). Here all of that comes through at once then. */
class Brake {
  /** What has come and is not with the page yet: { time, work }. All requests share one line, so the first of them is always the next one. */
  #coming = []
  /** When the line is free again. */
  #free = 0
  /** What lets a request go on → its timer. */
  #waiting = new Map()

  constructor({ downloadThroughput, latency, uploadThroughput }) {
    this.latency = latency
    this.speed = downloadThroughput > 0 ? downloadThroughput : Infinity
    if (!(uploadThroughput > 0)) return
    this.queue = Cc['@mozilla.org/network/throttlequeue;1'].createInstance(Ci.nsIInputChannelThrottleQueue)
    this.queue.init(Math.ceil(uploadThroughput), Math.ceil(uploadThroughput))
  }

  /** A request goes out. */
  send(channel) {
    if (this.queue) channel.QueryInterface(Ci.nsIThrottledInputChannel).throttleQueue = this.queue
  }

  /** The head of its answer is here. */
  start({ began, channel, leadsOn }) {
    const early = this.latency - (now() - began) * 1000
    if (early >= 1) {
      channel.suspend()
      const go = () => {
        this.#waiting.delete(go)
        channel.resume()
      }
      this.#waiting.set(go, setTimeout(go, early))
    }
    // The next request would take our listener along.
    if (this.speed === Infinity || leadsOn) return
    const listener = {
      QueryInterface: ChromeUtils.generateQI(['nsIRequestObserver', 'nsIStreamListener']),
      onStartRequest: request => next.onStartRequest(request),
      onDataAvailable: (request, stream, offset, size) => {
        const piece = NetUtil.readInputStream(stream, size)
        this.#pass(size, () => next.onDataAvailable(request, streamOf(piece), offset, size))
      },
      onStopRequest: (request, status) => this.#pass(0, () => next.onStopRequest(request, status)),
    }
    const next = channel.QueryInterface(Ci.nsITraceableChannel).setNewListener(listener)
  }

  #pass(size, work) {
    this.#free = Math.max(this.#free, Date.now()) + (size / this.speed) * 1000
    this.#coming.push({ time: this.#free, work })
    this.#go()
  }

  #go() {
    // The page can have gone meanwhile, and then nobody takes it.
    while (this.#coming[0]?.time <= Date.now()) attempt(this.#coming.shift().work)
    clearTimeout(this.timer)
    if (this.#coming.length) this.timer = setTimeout(() => this.#go(), this.#coming[0].time - Date.now())
  }

  end() {
    this.queue?.init(0xffffffff, 0xffffffff)
    this.speed = Infinity
    this.#free = 0
    for (const one of this.#coming) one.time = 0
    this.#go()
    for (const [go, timer] of [...this.#waiting]) {
      clearTimeout(timer)
      go()
    }
  }
}

export default class Network {
  QueryInterface = ChromeUtils.generateQI(['nsIObserver'])
  brake = null
  /** How much of what a page sends stands in Network.requestWillBeSent. 0 is no limit. */
  longest = 0
  #limits = { one: ONE, all: ALL }

  /** The channels of this tab from their first word on → the request that each of them has become. */
  #channels = new Map()
  /** The number of a request that is under way → where it is now. */
  #underWay = new Map()
  /** Requests for whose texts the extension can ask, by their names. */
  #known = new Map()

  #blocked = []
  #headers = []
  #isOffline = false
  #passesCache = false
  #passesWorkers = false

  constructor(session) {
    this.session = session
    this.cookies = new Cookies(session)
    this.holding = new Holding(this)
    this.sockets = new Sockets(session)
    this.filter = { sessionContext: { type: 'browser-element', browserId: session.browserId } }
  }

  end() {
    this.holding.end()
    this.#reset()
    clearTimeout(this.lingering)
    this.#leave()
  }

  get isTelling() {
    return this.session.on.has('Network')
  }

  /* ---- Listening */

  /** As long as somebody wants to know something, or has changed something. */
  #listen() {
    const { brake, holding, isTelling, lingering } = this
    const isChanging = brake || this.#blocked.length || this.#headers.length || this.#isOffline || this.#passesWorkers
    if (!(isTelling || lingering || holding.isOn || isChanging)) return this.#leave()
    if (!this.isListening) {
      this.isListening = true
      // Whoever comes last hears everything first (nsObserverList.cpp). The observer has to tell us before we look whether it did (#isMissed).
      for (const topic of TOPICS) Services.obs.addObserver(this, topic)
      const isForeign = channel => !this.#isOurs(channel) || !this.#matters(channel)
      this.observer = new NetworkObserver({ decodeResponseBodies: false, ignoreChannelFunction: isForeign, onNetworkEvent: this.#meet })
    }
    const { observer } = this
    observer.setAuthPromptListenerEnabled(holding.handlesPasswords)
    // As long as nobody can ask for a text, none is kept. For the engine 0 would be no limit.
    observer.setSaveRequestAndResponseBodies(isTelling && this.#limits.one > 0)
    observer.setResponseBodyLimit(this.#limits.one)
  }

  #leave() {
    if (!this.isListening) return
    this.isListening = false
    for (const topic of TOPICS) Services.obs.removeObserver(this, topic)
    this.observer?.destroy()
    this.observer = null
    // When one listener goes the engine sets its switch the wrong way round for the others. Asking for it puts it right
    // (nsHttpActivityDistributor.cpp).
    void Cc['@mozilla.org/network/http-activity-distributor;1'].getService(Ci.nsIHttpActivityDistributor).isActive
    this.sockets.end()
    this.#channels.clear()
    this.#underWay.clear()
  }

  /** The window asks for the pictures of pages itself. And of a frame that is closed to the extension, such as that of a password manager, it hears
   * only where that goes, as in the events of the page. */
  #isOurs(channel) {
    const { externalContentPolicyType, internalContentPolicyType, loadingPrincipal } = channel.loadInfo
    if (internalContentPolicyType === TYPE_INTERNAL_IMAGE_FAVICON) return false
    if (!attempt(() => NetworkUtils.matchRequest(channel, this.filter))) return this.#wasOurs(channel)
    return [TYPE_DOCUMENT, TYPE_SUBDOCUMENT].includes(externalContentPolicyType) || this.isOpen(loadingPrincipal)
  }
  /** Some go on when their page has gone (sendBeacon), also to another address. Then the engine may know no tab for them any more. */
  #wasOurs(channel) {
    return this.#channels.has(channel.channelId) || (channel.loadInfo.redirectChain.length > 0 && this.#underWay.has(ChannelWrapper.get(channel).id))
  }

  /** Whether the extension may know what somebody sends. In a box a document has no name of its own, only the note of who has put it there. */
  isOpen(owner) {
    const whose = ownerOf(owner)
    if (!whose || whose.isSystemPrincipal) return true
    return whose.isContentPrincipal && !whose.addonPolicy && !refusalOfAddress(this.session.extension.policy, whose.URI)
  }

  /** When only a few kinds of requests are to be held, the rest of the page need not become slower. */
  #matters(channel) {
    const { brake, holding, isTelling, lingering } = this
    return Boolean(isTelling || lingering || brake || this.#blocked.length || this.#headers.length) || holding.matters(channel)
  }

  observe(channel, topic) {
    if (topic === OPENED) return this.#keepCache(channel)
    if (!(channel instanceof Ci.nsIHttpChannel)) return
    if (topic === 'http-on-modify-request') return this.#prepare(channel)
    const { channelId } = channel
    const request = this.#channels.get(channelId)
    if (topic === 'http-on-examine-merged-response') return void request?.addMergedResponse()
    if (topic !== 'http-on-stop-request') return this.#isMissed(channel, request, topic) ? channel.cancel(Cr.NS_ERROR_FAILURE) : undefined
    if (request?.isChanged) this.holding.forget({ channel })
    if (!request || request.isMoved) this.#channels.delete(channelId)
    request?.stop(channel.status)
  }

  /** The first word of a request. */
  #prepare(channel) {
    if (!this.#isOurs(channel)) return
    // It comes a second time when the engine asks again with a password.
    if (!this.#channels.has(channel.channelId)) this.#channels.set(channel.channelId, null)
    // The engine looks at this only afterwards (nsHttpChannel::ContinueOnBeforeConnect).
    if (this.#passesWorkers) channel.loadFlags |= Ci.nsIChannel.LOAD_BYPASS_SERVICE_WORKER
    if (this.#isOffline) channel.loadFlags = offline(channel.loadFlags)
    this.brake?.send(channel)
  }

  /** The observer keeps its own mistakes to itself (DevToolsInfaillibleUtils.sys.mjs). So this looks whether it has really told us of a request that
   * goes out now, and of an answer that has to be held. */
  #isMissed(channel, request, topic) {
    if (topic === 'http-on-before-connect') return request === null && this.holding.matters(channel)
    return request && !request.isHeld && channel.responseStatus !== 304 && this.holding.wants(request, 'Response')
  }

  /** What goes wrong here must not let a request through that the extension believes to be held. */
  guard(channel, work) {
    try {
      return work()
    } catch (error) {
      Cu.reportError(error)
      if (this.holding.isOn) channel.cancel(Cr.NS_ERROR_FAILURE)
      return null
    }
  }

  /** The observer has met a new channel, or one that a rule has stopped (`blockedReason`). */
  #meet = ({ blockedReason }, channel) => this.guard(channel, () => this.#take(channel, blockedReason)) ?? new Listener()

  #take(channel, blockedReason) {
    // Without this step the counter of redirects is not there.
    if (channel instanceof Ci.nsITimedChannel) channel.QueryInterface(Ci.nsITimedChannel)
    // It was under way already when we came. The observer would not follow it to its end.
    if (channel instanceof Ci.nsIHttpChannel && !this.#channels.has(channel.channelId)) return null
    const number = ChannelWrapper.get(channel).id
    const before = this.#underWay.get(number)
    if (before && before.hop === attempt(() => channel.redirectCount, 0)) return this.#goOn(before, channel)
    if (before) {
      before.isMoved = true
      // The engine says nothing of an answer that an extension has made.
      if (before.made) before.response ??= before.respond(before.made)
    }
    if (blockedReason === undefined && this.#isBlocked(channel)) {
      channel.cancel(Cr.NS_BINDING_ABORTED)
      blockedReason = BLOCKED
    }
    const request = new Request(this, channel, number, before)
    request.jobBefore = before?.job
    this.#underWay.set(number, request)
    this.#channels.set(channel.channelId, request)
    const cause = request.kind === 'Preflight' ? [...this.#underWay.values()].findLast(one => one !== request && one.url === request.url) : undefined
    if (blockedReason === undefined) this.#addHeaders(request)
    this.#forgetOldPages()
    request.begin({ before, cause })
    if (request.isTold) this.#known.set(request.id, request)
    if (blockedReason === BLOCKED) request.failure = { errorText: 'net::ERR_BLOCKED_BY_CLIENT', blockedReason }
    if (blockedReason !== undefined) request.end()
    else if (this.holding.wants(request, 'Request')) this.holding.hold(request, 'Request')
    return request
  }

  /** The same request once more, for example with a password. */
  #goOn(request, channel) {
    this.#channels.delete(request.channel.channelId)
    this.#channels.set(channel.channelId, request)
    return Object.assign(request, { channel, firstStatus: undefined })
  }

  askForPassword(request, question, answers) {
    const current = this.#underWay.get(request.number) ?? request
    if (this.holding.handlesPasswords && !current.isOver && !current.isClosed) this.holding.askForPassword(current, question, answers)
    else answers.forwardAuthPrompt()
  }

  /** A request has come to its end. */
  over(request) {
    this.#channels.delete(request.channel.channelId)
    if (this.#underWay.get(request.number) === request) this.#underWay.delete(request.number)
    // As in Chrome the oldest texts go first.
    let room = this.#limits.all
    for (const one of [...this.#known.values()].reverse()) {
      room -= one.weight
      if (room < 0 && one.isOver) one.forget()
    }
    if (this.#known.size > MOST) this.#known.delete(this.#known.keys().next().value)
  }

  /** As in Chrome nobody can ask for what the page before has loaded. */
  #forgetOldPages() {
    const page = this.session.top?.currentWindowGlobal
    if (!page || !hasLoaderId(page) || loaderIdOf(page) === this.page) return
    this.page = loaderIdOf(page)
    for (const [id, { isOver, loaderId }] of this.#known) if (isOver && loaderId !== this.page) this.#known.delete(id)
  }

  /* ---- Network */

  'Network.enable'(params) {
    check(params, { maxPostDataSize: 'number?', maxResourceBufferSize: 'number?', maxTotalBufferSize: 'number?' })
    const { maxPostDataSize = 0, maxResourceBufferSize = ONE, maxTotalBufferSize = ALL } = params
    this.longest = maxPostDataSize
    this.#limits = { one: maxResourceBufferSize, all: maxTotalBufferSize }
    this.session.on.add('Network')
    clearTimeout(this.lingering)
    this.lingering = null
    this.#listen()
  }

  'Network.disable'() {
    this.#reset()
    if (this.session.on.delete('Network')) {
      for (const [id, { isOver }] of this.#known) if (isOver) this.#known.delete(id)
      this.lingering = setTimeout(() => {
        this.lingering = null
        this.#listen()
      }, LINGER)
    }
    this.#listen()
  }

  #find(id, words) {
    this.#forgetOldPages()
    return this.#known.get(id) ?? refuse(words)
  }

  'Network.getResponseBody'(params) {
    const { requestId } = check(params, { requestId: 'string' })
    return this.#find(requestId, 'No resource with given identifier found').read()
  }

  'Network.getRequestPostData'(params) {
    const { requestId } = check(params, { requestId: 'string' })
    return this.#find(requestId, 'No resource with given id was found').readSent()
  }

  /* ---- What an extension changes for this page. Nothing of it touches another tab, and all of it is put back. */

  /** As in Chrome this ends with the domain. Only that service workers are passed by stays: extensions rely on it when a password goes out. */
  #reset() {
    this.#blocked = []
    this.#headers = []
    this.brake?.end()
    this.brake = null
    this.#passCache(false)
    this.#goOffline(false)
  }

  'Network.setExtraHTTPHeaders'(params) {
    const { headers } = check(params, { headers: 'object' })
    const wanted = Object.entries(headers)
    if (!wanted.every(([, value]) => typeof value === 'string')) refuse('Invalid header value, string expected', INVALID)
    if (!wanted.every(([name]) => isToken(name))) refuse('Invalid header name', INVALID)
    if (wanted.some(([, value]) => /[\0\r\n]/.test(value))) refuse('Invalid header value', INVALID)
    this.#headers = wanted.filter(([name]) => !isForbidden(name))
    this.#listen()
  }

  /** Another website gets nothing of it, unless the page itself goes there: Chrome would have to ask that website first. */
  #addHeaders({ channel, isClosed, isDocument, isHttp }) {
    if (!this.#headers.length || !isHttp || isClosed) return
    const { loadingPrincipal } = channel.loadInfo
    if (!isDocument && !attempt(() => loadingPrincipal.isSameOrigin(channel.URI))) return
    for (const [name, value] of this.#headers) channel.setRequestHeader(name, written(value), false)
  }

  'Network.setCacheDisabled'(params) {
    this.#passCache(check(params, { cacheDisabled: 'boolean' }).cacheDisabled)
  }

  /** Only this bit is ours. The same number says how names are looked up, and the engine's developer tools can have set it before. */
  #passCache(isWanted) {
    const { browserId, top } = this.session
    if (isWanted === this.#passesCache || (isWanted && !passing.has(browserId) && top.defaultLoadFlags & LOAD_BYPASS_CACHE)) return
    this.#passesCache = isWanted
    passing.set(browserId, isWanted)
    if (isWanted) {
      top.defaultLoadFlags |= LOAD_BYPASS_CACHE
      Services.obs.addObserver(this, OPENED)
    } else {
      Services.obs.removeObserver(this, OPENED)
      useCacheAgain(browserId)
    }
  }
  /** A window that the page opens takes such things over from it, and would keep them (BrowsingContext::CreateDetached). */
  #keepCache(context) {
    if (!context.parent && context.opener?.top.browserId === this.session.browserId) context.defaultLoadFlags &= ~LOAD_BYPASS_CACHE
  }

  'Network.setBypassServiceWorker'(params) {
    this.#passesWorkers = check(params, { bypass: 'boolean' }).bypass
    this.#listen()
  }

  /** A part of an address is enough, and * stands for anything. */
  'Network.setBlockedURLs'(params) {
    const { urlPatterns = [], urls = [] } = check(params, { urls: 'array?', urlPatterns: 'array?' })
    const wanted = [...urls, ...urlPatterns.filter(({ block }) => block).map(({ urlPattern }) => urlPattern)]
    // Here only the star means something else than itself.
    this.#blocked = wanted.map(address => piecesOf(`*${address.toLowerCase().replace(/[?\\]/g, '\\$&')}*`))
    this.#listen()
  }
  #isBlocked({ URI: uri }) {
    if (!this.#blocked.length) return false
    // Addresses that begin with data: bring a whole file along, and nobody means what stands at its end.
    const address = uri.spec.slice(0, 1 << 16).toLowerCase()
    return this.#blocked.some(pieces => fits(address, pieces))
  }

  'Network.emulateNetworkConditions'(params) {
    check(params, { offline: 'boolean', latency: 'number', downloadThroughput: 'number', uploadThroughput: 'number' })
    const { downloadThroughput, latency, offline, uploadThroughput } = params
    this.#goOffline(offline)
    this.brake?.end()
    this.brake = latency > 0 || downloadThroughput > 0 || uploadThroughput > 0 ? new Brake(params) : null
    this.#listen()
  }

  #goOffline(isWanted) {
    const { top } = this.session
    if (isWanted === this.#isOffline || !top) return
    this.#isOffline = isWanted
    top.forceOffline = isWanted
  }

  /** The same as in Emulation. */
  'Network.setUserAgentOverride'(params) {
    return this.session.part('device')['Emulation.setUserAgentOverride'](params)
  }

  /* ---- Cookies (cookies.sys.mjs) */

  'Network.getCookies'(params) {
    return this.cookies.get(params)
  }
  'Network.getAllCookies'() {
    return this.cookies.getAll()
  }
  'Network.setCookie'(params) {
    return { success: this.cookies.set(params) }
  }
  'Network.setCookies'(params) {
    this.cookies.setAll(params)
  }
  'Network.deleteCookies'(params) {
    this.cookies.remove(params)
  }
  'Network.clearBrowserCookies'() {
    this.cookies.clear()
  }
  'Storage.getCookies'() {
    return this.cookies.getAll()
  }
  'Storage.setCookies'(params) {
    this.cookies.setAll(params)
  }
  'Storage.clearCookies'() {
    this.cookies.clear()
  }

  /* ---- Requests that wait for the extension (holding.sys.mjs) */

  'Fetch.enable'(params) {
    this.holding.enable(check(params, { patterns: 'array?', handleAuthRequests: 'boolean?' }))
    this.session.on.add('Fetch')
    try {
      this.#listen()
    } catch (error) {
      // Nobody may believe that something is held now.
      this['Fetch.disable']()
      throw error
    }
  }
  'Fetch.disable'() {
    this.holding.end()
    this.session.on.delete('Fetch')
    this.#listen()
  }
  'Fetch.continueRequest'(params) {
    this.holding.continueRequest(params)
  }
  'Fetch.continueResponse'(params) {
    this.holding.continueResponse(params)
  }
  'Fetch.continueWithAuth'(params) {
    this.holding.continueWithAuth(params)
  }
  'Fetch.failRequest'(params) {
    this.holding.failRequest(params)
  }
  'Fetch.fulfillRequest'(params) {
    this.holding.fulfillRequest(params)
  }
  'Fetch.getResponseBody'(params) {
    return this.holding.getResponseBody(params)
  }
}
