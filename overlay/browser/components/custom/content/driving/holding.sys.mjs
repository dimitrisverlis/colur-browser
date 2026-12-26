/* Requests that wait until an extension has said how they go on (the domain Fetch of Chrome's protocol): before they go out, when the head of the
 * answer is here, or when somebody asks for a password. Extensions let a password go out only when they can stop an answer that would carry it to
 * another website. So whatever cannot be held is stopped for good (guard in network.sys.mjs), and whatever waits goes on when the extension has
 * gone. */

import { NetworkUtils } from 'resource://devtools/shared/network-observer/NetworkUtils.sys.mjs'
import { NetUtil } from 'resource://gre/modules/NetUtil.sys.mjs'
import { clearTimeout, setTimeout } from 'resource://gre/modules/Timer.sys.mjs'
import { answeredHeaders, askedHeaders, attempt, bytesOf, isAddedLater, isToken } from './bytes.sys.mjs'
import { sentWith, streamOf, streamSentWith, unpack, unpackingFor, written } from './bytes.sys.mjs'
import { refusalOfAddress } from './closed.sys.mjs'
import { check, INVALID, refuse } from './errors.sys.mjs'
import { failureOf } from './failures.sys.mjs'
import { kindOf } from './requests.sys.mjs'

/* ---- Which requests are meant */

/** Chrome sorts requests otherwise here than in the domain Network: these three are one kind and have one name. */
const GROUPS = { EventSource: 'XHR', Fetch: 'XHR', XHR: 'XHR' }
const PLAIN = ['Document', 'Stylesheet', 'Image', 'Media', 'Font', 'Script', 'Prefetch', 'CSPViolationReport', 'Ping']
const { TYPE_INTERNAL_SERVICE_WORKER, TYPE_INTERNAL_SHARED_WORKER, TYPE_INTERNAL_WORKER, TYPE_INTERNAL_WORKER_STATIC_MODULE } = Ci.nsIContentPolicy
const WORKERS = [TYPE_INTERNAL_SERVICE_WORKER, TYPE_INTERNAL_SHARED_WORKER, TYPE_INTERNAL_WORKER, TYPE_INTERNAL_WORKER_STATIC_MODULE]

function groupOf(channel) {
  // The script of a worker is one of the others.
  if (WORKERS.includes(channel.loadInfo.internalContentPolicyType)) return 'Other'
  const kind = kindOf(channel)
  return GROUPS[kind] ?? (PLAIN.includes(kind) ? kind : 'Other')
}
/** What somebody means who asks for a kind. */
const MEANT = {
  ...Object.fromEntries([...PLAIN, 'Other'].filter(kind => kind !== 'Prefetch').map(kind => [kind, [kind]])),
  XHR: ['XHR'],
  EventSource: ['XHR'],
  Fetch: ['XHR', 'Prefetch'],
}

/* An address against a pattern. Extensions give patterns for what they hold, and for what shall not be loaded. */
const [ANY, MAYBE] = [Symbol('any letters'), Symbol('one letter or none')]
/** In a pattern a star stands for any letters, a question mark for one or none, and a backslash takes the next letter as it is. */
export const piecesOf = pattern => [...pattern.matchAll(/\\(.)|(.)/gs)].map(([, plain, sign]) => plain ?? { '*': ANY, '?': MAYBE }[sign] ?? sign)

/** Whether an address fits from its first letter to its last. This goes through the pattern once, and remembers up to which places in the address it
 * can have come. A regular expression tries one way after the other, and with a few stars a single long address would stop the whole browser. */
export function fits(address, pieces) {
  const places = [...Array(address.length + 1).keys()]
  let reached = [0]
  for (const piece of pieces) {
    if (piece === ANY) reached = places.slice(reached[0])
    else if (piece === MAYBE) reached = [...new Set(reached.flatMap(at => [at, at + 1]))]
    else reached = reached.filter(at => address[at] === piece).map(at => at + 1)
    if (!reached.length) return false
  }
  return reached.includes(address.length)
}

function readPattern({ requestStage: stage = 'Request', resourceType, urlPattern = '*' }) {
  if (resourceType && !Object.hasOwn(MEANT, resourceType)) refuse(`Unknown resource type in fetch filter: '${resourceType}'`, INVALID)
  if (!['Request', 'Response'].includes(stage)) refuse(`Unsupported request stage '${stage}'`, INVALID)
  return { stage, groups: resourceType ? MEANT[resourceType] : null, address: piecesOf(urlPattern) }
}

/* ---- Answers that an extension thinks up */

/** The words behind a number, when the extension gives none. */
const PHRASES = {
  100: 'Continue',
  101: 'Switching Protocols',
  103: 'Early Hints',
  200: 'OK',
  201: 'Created',
  202: 'Accepted',
  203: 'Non-Authoritative Information',
  204: 'No Content',
  205: 'Reset Content',
  206: 'Partial Content',
  300: 'Multiple Choices',
  301: 'Moved Permanently',
  302: 'Found',
  303: 'See Other',
  304: 'Not Modified',
  305: 'Use Proxy',
  307: 'Temporary Redirect',
  308: 'Permanent Redirect',
  400: 'Bad Request',
  401: 'Unauthorized',
  402: 'Payment Required',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  406: 'Not Acceptable',
  407: 'Proxy Authentication Required',
  408: 'Request Timeout',
  409: 'Conflict',
  410: 'Gone',
  411: 'Length Required',
  412: 'Precondition Failed',
  413: 'Request Entity Too Large',
  414: 'Request-URI Too Long',
  415: 'Unsupported Media Type',
  416: 'Requested Range Not Satisfiable',
  417: 'Expectation Failed',
  418: "I'm a teapot",
  421: 'Misdirected Request',
  425: 'Too Early',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  501: 'Not Implemented',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
  504: 'Gateway Timeout',
  505: 'HTTP Version Not Supported',
}

function readHeader({ name, value }) {
  if (typeof name !== 'string' || typeof value !== 'string' || !isToken(name) || /[\0\r\n]/.test(value)) refuse(`Invalid header: ${name}`, INVALID)
  return [name, value]
}
/** These the network makes itself. */
const isUnsafe = name => /^(content-length|cookie2|host|keep-alive|trailer|transfer-encoding|upgrade|proxy-.*)$/i.test(name)
/** How an answer is packed and how long it is the engine does not let anybody change. That stays as the server has said it. */
const isFixed = name => /^(content-encoding|content-length|trailer|transfer-encoding)$/i.test(name)

/** Bytes come in base64. */
function unwrap(value, name) {
  const wrong = `Failed to deserialize params.${name} - BINDINGS: binary value expected at position 8`
  return attempt(() => atob(value)) ?? refuse('Invalid parameters', INVALID, wrong)
}
/** Lines with a sign between them that stands in no header. */
const linesOf = letters =>
  letters
    .split('\0')
    .filter(Boolean)
    .map(line => ({ name: line.slice(0, line.indexOf(':')), value: line.slice(line.indexOf(':') + 1).trim() }))

const isLocation = name => /^location$/i.test(name)
const isSameOrigin = (uri, address) => new URL(uri.spec).origin === new URL(address).origin

/** Gives a request the text that it takes along. The engine has to be able to read it a second time, for example after a redirect. */
function sendWith(channel, letters, method) {
  const stream = Cc['@mozilla.org/io/string-input-stream;1'].createInstance(Ci.nsIStringInputStream)
  stream.setByteStringData(letters)
  channel.QueryInterface(Ci.nsIUploadChannel2).explicitSetUploadStream(stream, null, -1, method, false)
}

/** Whether another request can take along the same. */
const canCopy = stream => !stream || (stream instanceof Ci.nsICloneableInputStream && stream.cloneable)

/** Over HTTP/2 and HTTP/3 the engine makes 200 of any number that it is given here: it writes "H2 303 See Other" and then does not understand that
 * itself (nsHttpChannel::SetResponseStatus, nsHttpResponseHead::ParseVersion). After that it calls the answer HTTP/1.1, so the second time is
 * right. */
function setStatus(channel, status, phrase) {
  channel.setResponseStatus(status, phrase)
  if (channel.responseStatus !== status) channel.setResponseStatus(status, phrase)
  if (channel.responseStatus !== status) throw new Error(`The engine does not take ${status} for an answer`)
}

/** The engine refuses such changes when it has asked all who may make them, unless it is told that this is still to come. */
function unlock(channel, change) {
  channel.requestObserversCalled = false
  try {
    change()
  } finally {
    channel.requestObserversCalled = true
  }
}

/** Stands between the engine and the page. It takes what the server sends, and gives it to the page as soon as it may, or another text instead. */
class Basin {
  QueryInterface = ChromeUtils.generateQI(['nsIRequestObserver', 'nsIStreamListener'])
  #pieces = []
  #isLetOut = false
  /** Whether the page has got the end as well. */
  #isOver = false
  #whole = Promise.withResolvers()

  constructor(channel) {
    this.channel = channel.QueryInterface(Ci.nsIEncodedChannel)
    const how = attempt(() => channel.getResponseHeader('Content-Encoding'), '').toLowerCase()
    this.encodings = how.split(/[\s,]+/).filter(one => NetworkUtils.ACCEPTED_COMPRESSION_ENCODINGS.includes(one))
    // Otherwise the engine unpacks it here, because nobody has told it yet that the process of the page does that.
    this.unpacks = channel.applyConversion
    channel.applyConversion = false
    this.next = channel.QueryInterface(Ci.nsITraceableChannel).setNewListener(this)
  }

  /** The bytes of the whole answer. */
  async read() {
    await this.#whole.promise
    if (this.text !== undefined) refuse('Another command has cancelled the fetch request')
    return unpack(this.#pieces, this.encodings)
  }

  /** From now on it goes to the page. `text` stands in the place of what the server has sent, and is not packed. */
  letOut(text) {
    this.text = text
    this.#isLetOut = true
    if (text === undefined) this.channel.applyConversion = this.unpacks
    else this.#whole.resolve()
    if (this.request) this.#give()
  }

  #give() {
    const { channel, request, text } = this
    this.next.onStartRequest(request)
    // Whoever saves a file says only now whether it has to be unpacked. The channel could do that only at its own beginning, which can be over.
    const unpacksHere = channel.applyConversion
    channel.applyConversion = false
    if (text === undefined) {
      if (unpacksHere) this.next = unpackingFor(this.next, this.encodings)
      this.#givePieces()
      if (this.status !== undefined) this.#giveEnd(this.status)
    } else {
      // However the server goes on with its own answer, nobody has to wait for its end.
      this.#pass(bytesOf(text).buffer, 0)
      this.#giveEnd(Cr.NS_OK)
    }
  }
  #givePieces() {
    let at = 0
    for (const piece of this.#pieces) {
      // The extension can have stopped it after it had come in whole.
      if (this.request.canceled) return
      try {
        this.#pass(piece, at)
      } catch ({ result }) {
        // What a server calls packed can be something else.
        return void this.request.cancel(result)
      }
      at += piece.byteLength
    }
  }
  #pass(piece, at) {
    if (piece.byteLength) this.next.onDataAvailable(this.request, streamOf(piece), at, piece.byteLength)
  }
  #giveEnd(whole) {
    const { canceled: isStopped, status } = this.request
    this.#isOver = true
    this.next.onStopRequest(this.request, isStopped ? status : whole)
  }

  onStartRequest(request) {
    this.request = request.QueryInterface(Ci.nsIHttpChannel)
    if (this.#isLetOut) this.#give()
  }

  onDataAvailable(request, stream, offset, count) {
    // Of an answer that is replaced nobody needs this any more, but it has to be taken all the same.
    const piece = NetUtil.readInputStream(stream, count)
    if (this.text !== undefined) return
    // Somebody can still wait for the whole of it when it goes to the page already (read).
    this.#pieces.push(piece)
    if (this.#isLetOut) this.#pass(piece, offset)
  }

  onStopRequest(request, status) {
    this.status = status
    this.#whole.resolve()
    if (this.#isLetOut && !this.#isOver) this.#giveEnd(status)
  }
}

/** The engine is silent about a request that the page gives up while it is held. */
const LOOK = 200
let last = 0

export class Holding {
  handlesPasswords = false
  /** What waits for the extension, by the name that it has for it: { request, stage, answers, basin }. */
  #waiting = new Map()
  /** Null as long as the domain is off. */
  #patterns = null
  /** Addresses of which the page has got another answer than the one from the server. */
  #changed = new Set()
  /** Our own requests to another address, as long as they are under way (#fetchFrom). */
  #elsewhere = new Set()

  constructor(network) {
    this.network = network
  }

  get isOn() {
    return Boolean(this.#patterns)
  }

  #say(event, params) {
    this.network.session.say(`Fetch.${event}`, params)
  }

  /** What is held already stays so. Without any pattern nothing more is held, and the domain is still on. */
  enable({ handleAuthRequests = false, patterns = [{}] }) {
    const wanted = patterns.map(readPattern)
    if (!wanted.length && handleAuthRequests) refuse("Can't specify empty patterns with handleAuth set", INVALID)
    this.#patterns = wanted
    this.handlesPasswords = handleAuthRequests
  }

  /** Everything goes on, and the answers that were changed for this page are kept for no other one. Now the browser itself asks for a password that a
   * page still waits for, unless the tab is closing. */
  end() {
    const { tab } = this.network.session
    const isClosing = !tab || tab.closing
    this.#patterns = null
    this.handlesPasswords = false
    clearTimeout(this.timer)
    this.timer = null
    for (const other of this.#elsewhere) other.cancel(Cr.NS_BINDING_ABORTED)
    this.#elsewhere.clear()
    for (const one of [...this.#waiting.values()]) {
      if (!one.answers) attempt(() => this.#letOut(one))
      else if (isClosing) one.answers.cancelAuthPrompt()
      else one.answers.forwardAuthPrompt()
    }
    this.#waiting.clear()
    for (const url of this.#changed) ChromeUtils.clearResourceCache({ url })
    this.#changed.clear()
  }

  /** Requests of other kinds need not become slower when nobody but us listens. */
  matters = channel => this.handlesPasswords || Boolean(this.#patterns?.some(({ groups }) => !groups || groups.includes(groupOf(channel))))

  /** Chrome does not offer these either: web sockets, the question to another website beforehand, and what a service worker has answered. */
  wants(request, stage) {
    if (!this.isOn || !request.isHttp || ['Preflight', 'WebSocket'].includes(request.kind) || request.isFromWorker) return false
    if (stage === 'Response' && request.stopsAgain !== undefined) return request.stopsAgain
    request.group ??= groupOf(request.channel)
    const isMeant = ({ address, groups }) => (!groups || groups.includes(request.group)) && fits(request.url, address)
    return this.#patterns.some(pattern => pattern.stage === stage && isMeant(pattern))
  }

  /* ---- What the extension hears */

  /** Each address on the way has a name of its own: interception-job-7.0, and after a redirect interception-job-7.1. */
  #nameOf(request) {
    return (request.job ??= `${request.jobBefore?.replace(/\.\d+$/, '') ?? `interception-job-${++last}`}.${request.hop}`)
  }

  #describe(request) {
    return {
      requestId: this.#nameOf(request),
      request: { ...request.describe({ isWhole: true }), ...(request.elsewhere ? { url: request.elsewhere } : {}) },
      frameId: request.frameId,
      resourceType: request.group === 'Prefetch' ? 'Fetch' : request.group,
      // Its name in the domain Network, when that has told of it.
      ...(request.isTold ? { networkId: request.id } : {}),
    }
  }

  /** The channel counts how often it was stopped. So another extension can hold the same request, and it waits for the slower one. */
  hold(request, stage) {
    const { channel, jobBefore: redirectedRequestId, made, response } = request
    channel.suspend()
    request.isHeld = true
    this.#waiting.set(this.#nameOf(request), { request, stage })
    this.#look()
    const answer = stage === 'Response' && {
      responseStatusCode: made?.status ?? response.status,
      responseStatusText: made?.phrase ?? response.statusText,
      responseHeaders: request.shown(made?.headers ?? answeredHeaders(channel)).map(([name, value]) => ({ name, value })),
    }
    this.#say('requestPaused', { ...this.#describe(request), ...answer, ...(redirectedRequestId ? { redirectedRequestId } : {}) })
  }

  /** There is no answer, so there is nothing left to hold. The extension hears of it as in Chrome, and may answer. */
  tellFailure(request, responseErrorReason) {
    this.#waiting.set(this.#nameOf(request), { request, stage: 'Failure' })
    this.#say('requestPaused', { ...this.#describe(request), responseErrorReason })
  }

  askForPassword(request, { isProxy, realm, scheme }, answers) {
    const { channel, url } = request
    request.group ??= groupOf(channel)
    this.#waiting.set(this.#nameOf(request), { request, stage: 'Password', answers })
    const { host, port, type } = isProxy ? channel.QueryInterface(Ci.nsIProxiedChannel).proxyInfo : {}
    const { origin } = new URL(isProxy ? `${type === 'https' ? 'https' : 'http'}://${host}:${port}` : url)
    const authChallenge = { source: isProxy ? 'Proxy' : 'Server', origin, scheme: scheme.toLowerCase(), realm }
    this.#say('authRequired', { ...this.#describe(request), authChallenge })
  }

  /** As long as something waits. */
  #look() {
    this.timer ??= setTimeout(() => {
      this.timer = null
      for (const one of [...this.#waiting.values()]) if (this.#isGivenUp(one)) attempt(() => this.#letOut(one))
      if (this.#waiting.size) this.#look()
    }, LOOK)
  }
  #isGivenUp = ({ request, stage }) => ['Request', 'Response'].includes(stage) && request.channel.canceled

  /* ---- What it answers */

  #find(id, wantsPassword = false) {
    if (!this.isOn) refuse('Fetch domain is not enabled')
    const one = this.#waiting.get(id)
    if (one && this.#isGivenUp(one)) this.#letOut(one)
    else if (one) {
      const isPassword = one.stage === 'Password'
      if (isPassword !== wantsPassword) refuse(isPassword ? 'authChallengeResponse required.' : 'authChallengeResponse not expected.', INVALID)
      return one
    }
    return refuse('Invalid InterceptionId.', INVALID)
  }

  /** It goes on, as it is now. */
  #letOut(one) {
    const { basin, request, stage, text } = one
    this.#waiting.delete(request.job)
    if (!['Request', 'Response'].includes(stage)) return
    const { channel } = request
    request.letGo()
    try {
      // A password can still be asked for. Then this is not the answer yet.
      if (stage === 'Response' && !channel.canceled && !request.asksForPassword) request.show()
    } finally {
      if (!one.isFlowing) channel.resume()
      // The page can have gone at this moment, and then nobody takes it.
      if (basin) attempt(() => basin.letOut(text))
    }
  }

  /** Of a place that is closed to it an extension may only say whether something goes on. */
  #mayChange({ request }) {
    if (request.isClosed) refuse('Permission denied')
  }

  continueRequest(params) {
    check(params, { requestId: 'string', url: 'string?', method: 'string?', postData: 'string?', headers: 'array?', interceptResponse: 'boolean?' })
    const { headers, interceptResponse, method, postData, requestId, url } = params
    const wanted = headers?.map(readHeader)
    const unsafe = wanted?.find(([name]) => isUnsafe(name))
    if (unsafe) refuse(`Unsafe header: ${unsafe[0]}`, INVALID)
    const letters = postData === undefined ? undefined : unwrap(postData, 'postData')
    const one = this.#find(requestId)
    const { request, stage } = one
    const { channel } = request
    if ([headers, method, postData, url].some(Boolean) && stage !== 'Failure') this.#mayChange(one)
    if (interceptResponse !== undefined) request.stopsAgain = interceptResponse
    if (stage === 'Response' && url && request.leadsOn) this.#leadTo(request, url)
    if (stage === 'Request') {
      const elsewhere = url && url !== request.url ? this.#addressFor(url) : null
      if (elsewhere && letters === undefined && !canCopy(streamSentWith(channel))) refuse('Internal error', -32603)
      if (method) unlock(channel, () => (channel.requestMethod = method))
      if (wanted) this.#setHeaders(request, wanted)
      if (letters !== undefined) this.#setSent(request, letters)
      if (elsewhere) return this.#fetchFrom(one, elsewhere)
    }
    this.#letOut(one)
  }

  /** Changes to which address an answer leads on. */
  #leadTo(request, url) {
    const { channel, made } = request
    if (made) this.#make(request, { ...made, headers: [...made.headers.filter(([name]) => !isLocation(name)), ['Location', url]] })
    else channel.setResponseHeader('Location', url, false)
  }

  /** The page keeps the old address, so nothing may come this way that the extension could not have there. */
  #addressFor(url) {
    const uri = attempt(() => Services.io.newURI(url)) ?? refuse('Invalid parameters', INVALID)
    if (!/^https?$/.test(uri.scheme) || refusalOfAddress(this.network.session.extension.policy, uri)) refuse('Permission denied')
    return uri
  }

  /** What Chrome only adds later on stays, and so does what the extension was not told of. */
  #setHeaders(request, headers) {
    const { channel } = request
    const names = new Set(headers.map(([name]) => name.toLowerCase()))
    const isKept = name => isAddedLater(name) || /^(cookie|user-agent|upgrade-insecure-requests)$/i.test(name) || !request.shown([[name, '']]).length
    for (const [name] of askedHeaders(channel)) if (!names.has(name.toLowerCase()) && !isKept(name)) channel.setRequestHeader(name, '', false)
    const set = new Set()
    for (const [name, value] of request.shown(headers)) {
      const lower = name.toLowerCase()
      if (value) channel.setRequestHeader(name, written(value), set.has(lower))
      else channel.setEmptyRequestHeader(name)
      set.add(lower)
    }
  }

  #setSent(request, letters) {
    const { channel } = request
    // The engine keeps a length that is there already, and the server would refuse the rest (HttpBaseChannel::ExplicitSetUploadStreamLength).
    channel.setRequestHeader('Content-Length', '', false)
    unlock(channel, () => sendWith(channel, letters, channel.requestMethod))
    request.sent = sentWith(channel)
  }

  /** The engine can send a request on to another address without the page noticing (transparentRedirectTo). But only a document gets a text that way,
   * and when that comes from another website its process stops. So this fetches it, and the page gets it as an answer of ours. */
  #fetchFrom({ request }, uri) {
    const { channel } = request
    const other = this.#channelTo(uri, request)
    this.#waiting.delete(request.job)
    this.#elsewhere.add(other)
    const goOn = (status, stream) => {
      request.letGo()
      // Otherwise the extension has let go meanwhile, and the request goes where the page wanted it to go.
      if (this.#elsewhere.delete(other)) {
        if (!Components.isSuccessCode(status)) channel.cancel(status)
        else this.network.guard(channel, () => this.#handOver(request, other, stream))
      }
      channel.resume()
    }
    try {
      NetUtil.asyncFetch(other, (stream, status) => goOn(status, stream))
    } catch ({ result }) {
      // The engine does not even begin, for example because of the port.
      goOn(result)
    }
  }

  /** The same request to another address. */
  #channelTo(uri, { channel, url }) {
    const { loadInfo } = channel
    // With the rights of the page the engine would hold back what comes from another website. Where it leads on to the page goes itself.
    const securityFlags = Ci.nsILoadInfo.SEC_ALLOW_CROSS_ORIGIN_SEC_CONTEXT_IS_NULL | Ci.nsILoadInfo.SEC_DONT_FOLLOW_REDIRECTS
    const how = { uri, loadUsingSystemPrincipal: true, securityFlags, contentPolicyType: loadInfo.externalContentPolicyType }
    const other = NetUtil.newChannel(how).QueryInterface(Ci.nsIHttpChannel)
    other.loadInfo.originAttributes = loadInfo.originAttributes
    if (loadInfo.originAttributes.privateBrowsingId) other.QueryInterface(Ci.nsIPrivateBrowsingChannel).setPrivate(true)
    // Another website learns neither who asks nor from which page. The engine adds nothing to such a request itself.
    other.loadFlags |= Ci.nsIRequest.LOAD_ANONYMOUS
    const isPrivate = name => /^(authorization|cookie|referer)$/i.test(name) && !isSameOrigin(uri, url)
    const isLeft = name => /^(connection|content-length|host|sec-fetch-.*)$/i.test(name) || isPrivate(name)
    for (const [name, value] of askedHeaders(channel)) if (!isLeft(name)) other.setRequestHeader(name, written(value), false)
    // A copy of what is sent along, and not the letters that we have read of it: what is very large was not read (sentWith).
    const sent = streamSentWith(channel)?.QueryInterface(Ci.nsICloneableInputStream).clone()
    if (sent) other.QueryInterface(Ci.nsIUploadChannel2).explicitSetUploadStream(sent, null, -1, channel.requestMethod, false)
    else other.requestMethod = channel.requestMethod
    return other
  }

  /** The page gets what has come from there, and the extension may look at it before. */
  #handOver(request, other, stream) {
    const text = attempt(() => NetUtil.readInputStreamToString(stream, stream.available()), '')
    const isOwn = ([name]) => !/^set-cookie$/i.test(name) || isSameOrigin(other.URI, request.url)
    // Where it leads on to is meant from there, and the page would look for it at the old address.
    const inFull = ([name, value]) => [name, isLocation(name) ? attempt(() => other.URI.resolve(value), value) : value]
    const headers = answeredHeaders(other).filter(isOwn).map(inFull)
    this.#make(request, { status: other.responseStatus, phrase: other.responseStatusText, headers, text })
    request.elsewhere = other.URI.spec
    if (this.wants(request, 'Response')) this.hold(request, 'Response')
  }

  /** The server is not asked at all. The engine says nothing of such an answer, so the request keeps it (request.made). */
  #make(request, { status, phrase, headers, text = '' }) {
    const answer = Cc['@mozilla.org/network/replaced-http-response;1'].createInstance(Ci.nsIReplacedHttpResponse)
    answer.responseStatus = status
    answer.responseStatusText = phrase
    answer.responseBody = text
    const mine = headers.filter(([name]) => !isFixed(name))
    for (const [name, value] of mine) answer.setResponseHeader(name, written(value), true)
    request.channel.QueryInterface(Ci.nsIHttpChannelInternal).setResponseOverride(answer)
    request.made = { status, phrase, headers: mine, text }
    request.leadsOn = NetworkUtils.isRedirect(status) && mine.some(([name]) => isLocation(name))
    this.#changed.add(request.url)
  }

  fulfillRequest(params) {
    check(params, { requestId: 'string', responseCode: 'number', responseHeaders: 'array?', binaryResponseHeaders: 'string?' })
    this.#answer(check(params, { body: 'string?', responsePhrase: 'string?' }))
  }

  #answer({ requestId, responseCode: status, responsePhrase, responseHeaders, binaryResponseHeaders, body }) {
    const phrase = responsePhrase || PHRASES[status]
    if (!phrase) refuse('Invalid http status code or phrase', INVALID)
    if (responseHeaders && binaryResponseHeaders) refuse('Only one of responseHeaders or binaryHeaders may be present', INVALID)
    const headers = (responseHeaders ?? linesOf(unwrap(binaryResponseHeaders ?? '', 'binaryResponseHeaders'))).map(readHeader)
    const text = body === undefined ? undefined : unwrap(body, 'body')
    const one = this.#find(requestId)
    const { request, stage } = one
    const isRedirect = NetworkUtils.isRedirect(status)
    // When somebody has read the answer it is too late to go elsewhere.
    if (stage === 'Failure' || (isRedirect && one.basin)) refuse('Invalid state for continueInterceptedRequest')
    // An extension makes 303 of 307, so that what was sent does not go to another website. This is good for every place.
    if (!(isRedirect && request.leadsOn)) this.#mayChange(one)
    // When the engine does not take something, the answer must not go on as it was.
    this.network.guard(request.channel, () => this.#replace(one, { status, phrase, headers, text }))
    this.#letOut(one)
  }

  #replace(one, { status, phrase, headers, text }) {
    const { request, stage } = one
    const { made } = request
    if (stage === 'Request' || made) return this.#make(request, { status, phrase, headers: request.shown(headers), text: text ?? made?.text })
    this.#change(request, { status, phrase, headers: request.isClosed ? null : headers })
    // Where it leads on to another address nobody sees a text.
    if (text === undefined || request.leadsOn) return
    one.basin ??= new Basin(request.channel)
    one.text = text
    request.isReplaced = true
    // When the server has not come to its end yet, it does not matter any more how that is.
    request.endsWell = one.basin.status === undefined
  }

  /** The head of an answer. `headers` take the place of those that the extension was told of. The others stay: it cannot mean to take them away. */
  #change(request, { status, phrase, headers }) {
    const channel = request.channel.QueryInterface(Ci.nsIHttpChannelInternal)
    const mine = headers && request.shown(headers).filter(([name]) => !isFixed(name))
    const old = mine ? request.shown(answeredHeaders(channel)).filter(([name]) => !isFixed(name) && !/^content-type$/i.test(name)) : []
    for (const [name] of old) channel.setResponseHeader(name, '', false)
    for (const [name, value] of mine ?? []) {
      if (/^content-type$/i.test(name)) channel.contentType = value
      else channel.setResponseHeader(name, written(value), true)
    }
    setStatus(channel, status, phrase)
    request.response = request.respond({ status, phrase, headers: mine ?? answeredHeaders(channel) })
    request.leadsOn = NetworkUtils.isRedirect(status) && Boolean(attempt(() => channel.getResponseHeader('Location')))
    request.isChanged = true
    this.#changed.add(request.url)
    this.forget(request)
  }

  /** In Chrome the changed answer does not get into its store, so no other page can get it from there. */
  forget({ channel }) {
    attempt(() => channel.QueryInterface(Ci.nsICachingChannel).cacheToken.QueryInterface(Ci.nsICacheEntry).asyncDoom(null))
  }

  failRequest(params) {
    const { errorReason, requestId } = check(params, { requestId: 'string', errorReason: 'string' })
    const failure = failureOf(errorReason) ?? refuse('Unknown errorReason', INVALID)
    const one = this.#find(requestId)
    const { request, stage } = one
    if (stage !== 'Failure') {
      const { errorText, status } = failure
      request.failure = { errorText, ...(errorReason === 'BlockedByClient' ? { blockedReason: 'inspector' } : {}) }
      request.channel.cancel(status)
    }
    this.#letOut(one)
  }

  continueResponse(params) {
    check(params, { requestId: 'string', responseCode: 'number?', responseHeaders: 'array?', binaryResponseHeaders: 'string?' })
    const { binaryResponseHeaders, requestId, responseCode, responseHeaders, responsePhrase } = check(params, { responsePhrase: 'string?' })
    const hasHeaders = Boolean(responseHeaders || binaryResponseHeaders)
    if (responseCode !== undefined && hasHeaders) return this.#answer(params)
    if (responseCode !== undefined || hasHeaders || responsePhrase) refuse('Cannot override only status or headers, both should be provided')
    this.#letOut(this.#find(requestId))
  }

  continueWithAuth(params) {
    const { authChallengeResponse, requestId } = check(params, { requestId: 'string', authChallengeResponse: 'object' })
    const { password = '', response, username = '' } = authChallengeResponse
    if (!['CancelAuth', 'Default', 'ProvideCredentials'].includes(response)) refuse('Unrecognized authChallengeResponse', INVALID)
    const one = this.#find(requestId, true)
    const { answers } = one
    this.#letOut(one)
    if (response === 'ProvideCredentials') answers.provideAuthCredentials(username, password)
    else if (response === 'CancelAuth') answers.cancelAuthPrompt()
    else answers.forwardAuthPrompt()
  }

  /** Lets the whole answer come in while the page still waits. */
  async getResponseBody(params) {
    const { requestId } = check(params, { requestId: 'string' })
    const one = this.#find(requestId)
    const { request, stage } = one
    // Where it leads on to another address there is none, and the next request would take our listener along.
    if (stage !== 'Response' || request.leadsOn) refuse('Can only get response body on requests captured after headers received.')
    this.#mayChange(one)
    if (request.made) return { body: btoa(request.made.text), base64Encoded: true }
    if (!one.basin) {
      one.basin = new Basin(request.channel)
      one.isFlowing = true
      request.channel.resume()
    }
    const bytes = await one.basin.read()
    return { body: bytes.toBase64(), base64Encoded: true }
  }
}
