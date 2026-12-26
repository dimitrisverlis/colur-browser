/* The tab that an extension uses: its page and the frames in it, their names, where they go, and what happens on the way (Page.frame… and
 * Page.lifecycleEvent of Chrome's protocol). One listener hears of all frames of all processes, and follows the tab into its next page.
 * When a new document is there and the extension has heard of it, other parts hear it too (arrived). */

import { clearTimeout, setTimeout } from 'resource://gre/modules/Timer.sys.mjs'
import { isInForeign, ownerOf, refusalOfAddress } from './closed.sys.mjs'
import { errorTextOf, errorTextOfPage } from './failures.sys.mjs'
import { frameIdOf, hasLoaderId, loaderIdOf, newLoaderId, now, setLoaderId } from './ids.sys.mjs'

const { nsIDocShell, nsIWebProgress } = Ci
const { LOCATION_CHANGE_ERROR_PAGE, LOCATION_CHANGE_SAME_DOCUMENT, LOCATION_CHANGE_SESSION_STORE } = Ci.nsIWebProgressListener
const { STATE_START, STATE_STOP } = Ci.nsIWebProgressListener
const TOPICS = ['browsing-context-attached', 'browsing-context-discarded']
const ERROR_PAGE = /^about:(neterror|certerror|httpserror|blocked)/
/** LOAD_FLAGS_ERROR_PAGE in the kind of a load (nsDocShellLoadTypes.h). */
const FAILED = 0x10000
const ABORTED = 'net::ERR_ABORTED'
/** What the engine keeps in files of its own. Only the first address of a request says how such a page is called. */
const PACKED = ['file', 'jar']
const INNER = ['about', 'chrome', 'moz-extension', 'resource']
/** For so long a command waits until the engine begins with what it has asked for. */
const PATIENCE = 10_000

const LIFE = { DOMContentLoaded: 'Page.domContentEventFired', load: 'Page.loadEventFired' }
/** All that can happen to a document after it has arrived. */
const WHOLE_LIFE = ['DOMContentLoaded', 'load', 'networkAlmostIdle', 'networkIdle']

/** Without the part behind the #. */
const pageOf = address => address.split('#')[0]

function addressOf(request) {
  if (!(request instanceof Ci.nsIChannel)) return ''
  const { originalURI, URI } = request
  // Usually it is not the first one: a page that sends itself elsewhere (<meta http-equiv=refresh>) has its own address there.
  return (PACKED.includes(URI.scheme) && INNER.includes(originalURI.scheme) ? originalURI : URI).spec
}

/** Whether a website has said that something went wrong, and has sent no text with it so far. If none comes the engine shows its own page in the
 * place of an empty one (nsURILoader.cpp). In Chrome nobody hears of the empty one. */
function isBareError({ documentChannel: channel }) {
  return channel instanceof Ci.nsIHttpChannel && channel.responseStatus >= 400 && !channel.decodedBodySize
}

/** Our own page stands there because the process of the page has ended. In Chrome nobody hears of it. */
export const hasCrashed = ({ currentWindowGlobal: page }) => Boolean(page?.documentURI?.spec.startsWith('about:tabcrashed'))

/** A frame of another extension, such as the small window of a password manager. Nobody hears of it. */
function isForeign({ currentWindowGlobal: page }, policy) {
  const whose = ownerOf(page?.documentPrincipal)?.addonPolicy
  return Boolean(whose) && whose !== policy
}

/** What Page.getFrameTree and Page.frameNavigated say about a frame. Of one that is closed to the extension only that it is there. */
function describe(context, policy) {
  const { currentWindowGlobal: page } = context
  const isFailed = ERROR_PAGE.test(page?.documentURI?.spec)
  const uri = (isFailed ? null : page?.documentURI) ?? Services.io.newURI('about:blank')
  const isClosed = !isFailed && Boolean(refusalOfAddress(policy, uri))
  const { isOriginPotentiallyTrustworthy: isSafe, originNoSuffix: origin = '' } = page?.documentPrincipal ?? {}
  const isSite = !isClosed && !uri.schemeIs('about') && /^(https?|moz-extension):/.test(origin)
  const isLocal = isSite && /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|$)/.test(origin)
  let domainAndRegistry = ''
  try {
    domainAndRegistry = Services.eTLD.getBaseDomain(uri)
  } catch {
    // Numbers, and addresses without a name, have none.
  }
  let mimeType = 'text/html'
  try {
    mimeType = page.documentChannel.contentType
  } catch {
    // Not every document was requested.
  }
  return {
    id: frameIdOf(context),
    ...(context.parent ? { parentId: frameIdOf(context.parent), name: context.name } : {}),
    loaderId: loaderIdOf(page),
    url: isFailed ? 'chrome-error://chromewebdata/' : isClosed ? '' : uri.specIgnoringRef,
    ...(uri.hasRef && !isClosed ? { urlFragment: `#${uri.ref}` } : {}),
    ...(isFailed ? { unreachableUrl: context.currentURI.spec } : {}),
    domainAndRegistry,
    securityOrigin: isSite ? origin : '://',
    securityOriginDetails: { isLocalhost: isLocal },
    mimeType,
    adFrameStatus: { adFrameType: 'none' },
    secureContextType: isLocal ? 'SecureLocalhost' : isSafe ? 'Secure' : 'InsecureScheme',
    crossOriginIsolatedContextType: 'NotIsolated',
    gatedAPIFeatures: [],
  }
}

/** A frame with all frames in it. `more(context)` adds something to each. */
export function treeOf(context, policy, more = () => ({})) {
  const childFrames = context.children.filter(child => !isForeign(child, policy)).map(child => treeOf(child, policy, more))
  return { frame: describe(context, policy), ...(childFrames.length ? { childFrames } : {}), ...more(context) }
}

export default class Frames {
  QueryInterface = ChromeUtils.generateQI(['nsIWebProgressListener', 'nsISupportsWeakReference', 'nsIObserver'])

  /** Loads that are under way, by frame: { loaderId, url, navigationType, request, isStarted, isAsked, isTold, errorText, done(answer) }.
   * `isStarted`: the engine has said so. `isTold`: the extension has heard of it. */
  loads = new Map()
  /** Those that a command has asked for, and of which the engine has said nothing yet. */
  asked = new Map()
  /** The frames that the extension knows of, with their parents, their last addresses, the document in which they stand, and whether a page has
   * already come into them. */
  known = new Map()
  /** Whether it wants to hear Page.lifecycleEvent. */
  wantsLife = false
  /** Pages that may still be replaced in this way, by frame: what tells of them. */
  #doubtful = new Map()
  /** Documents that tell just now what has happened to them before. */
  #telling = new WeakSet()
  /** Documents of which everything has been told that nobody else tells. */
  #complete = new WeakSet()
  /** How often a script has written a document anew. */
  #openings = new WeakMap()
  #arriving = null

  constructor(session) {
    this.session = session
    for (const context of session.contexts) if (this.#isOpen(context)) this.#remember(context)
    this.#noteClosed()
    this.#findLoad()
    this.top.webProgress.addProgressListener(this, nsIWebProgress.NOTIFY_STATE_WINDOW | nsIWebProgress.NOTIFY_LOCATION)
    for (const topic of TOPICS) Services.obs.addObserver(this, topic)
  }

  end() {
    for (const topic of TOPICS) Services.obs.removeObserver(this, topic)
    this.#giveUp()
    this.top?.webProgress.removeProgressListener(this)
  }

  get top() {
    return this.session.top
  }

  /** As long as the tab is on its way to another page. */
  get wait() {
    const id = this.top && frameIdOf(this.top)
    const load = this.loads.get(id)
    if (!this.asked.has(id) && !load?.isStarted && !load?.isAsked) return null
    return (this.#arriving ??= Promise.withResolvers()).promise
  }
  #arrive() {
    if (this.wait) return
    this.#arriving?.resolve()
    this.#arriving = null
  }

  /* ---- Which frames there are */

  #isOpen(context) {
    const { policy } = this.session.extension
    return !context.parent || (this.known.has(frameIdOf(context.parent)) && !isForeign(context, policy) && !isInForeign(context, policy))
  }

  #remember(context, hasPage = context.currentWindowGlobal?.isInitialDocument === false) {
    const { currentURI, parent, parentWindowContext: around } = context
    this.known.set(frameIdOf(context), { parent: parent && frameIdOf(parent), url: currentURI?.spec, around: around?.innerWindowId, hasPage })
  }
  #meet(context) {
    this.#remember(context)
    this.session.say('Page.frameAttached', { frameId: frameIdOf(context), parentFrameId: frameIdOf(context.parent) })
  }
  #forget(id, reason = 'remove') {
    for (const [child, { parent }] of [...this.known]) if (parent === id) this.#forget(child, reason)
    if (this.known.delete(id)) this.session.say('Page.frameDetached', { frameId: id, reason })
    this.#doubtful.delete(id)
    this.#end(this.loads, id)
    this.#end(this.asked, id)
  }

  observe(context, topic) {
    if (!context.parent || context.top.browserId !== this.session.browserId) return
    if (topic === 'browsing-context-discarded') this.#forget(frameIdOf(context))
    else if (this.#isOpen(context)) this.#meet(context)
    else this.#noteClosed()
  }

  /** A website inside of a frame of another extension is as closed as that frame, but its process does not see whose frame that is. So the
   * numbers of all frames in there are written down as soon as they are here, before a document comes into them (in-page/scripts.sys.mjs). Only
   * a frame that such a website makes itself can begin a moment before that. So whoever reads this has to look at the frames around it too. */
  #noteClosed() {
    const { contexts, extension } = this.session
    const closed = contexts.filter(context => isInForeign(context, extension.policy)).map(({ id }) => id)
    if (closed.length) this.session.note('closed', closed)
  }

  /** Whether the extension hears of this frame. One can go to a page of another extension, and come back from there. */
  #isKnown(context) {
    const isKnown = this.known.has(frameIdOf(context))
    if (!context.parent || context.isDiscarded) return isKnown
    const isOpen = this.#isOpen(context)
    if (isKnown && !isOpen) this.#forget(frameIdOf(context), 'swap')
    if (!isKnown && isOpen) this.#meet(context)
    return isOpen
  }

  /** The frames of other extensions that stand in the page, for whoever makes a picture of it: they must not be seen there. When a document around
   * one of them cannot be asked where it lies, the frame with that document counts in its place. */
  get foreign() {
    const { contexts, extension, mayUse } = this.session
    const isOuter = context => context.parent && isForeign(context, extension.policy) && !isInForeign(context, extension.policy)
    const askable = context => {
      let found = context
      for (let around = context.parent; around; around = around.parent) if (!mayUse(around)) found = around
      return found
    }
    return [...new Set(contexts.filter(isOuter).map(askable))]
  }

  /* ---- What a command wants */

  /** Sends a frame somewhere: `start` hands it to the engine. Gives back what comes of it, as soon as the new page is there: { loaderId,
   * errorText, isDownload }. As in Chrome the extension hears of the beginning at once, and not only when the engine has begun. */
  send(context, { navigationType, patience = PATIENCE, url }, start) {
    const id = frameIdOf(context)
    const { promise, resolve: done } = Promise.withResolvers()
    const load = { loaderId: newLoaderId(), url, navigationType, isAsked: true, done }
    this.#end(this.asked, id)
    this.asked.set(id, load)
    this.#begins(id, load)
    this.#hurry(id, load, patience)
    try {
      start()
    } catch (error) {
      this.#fail(id, load)
      throw error
    }
    return promise
  }

  /** There are things of which the engine says nothing at all when it does not do them. */
  #hurry(id, load, patience) {
    load.timer = setTimeout(() => {
      // The page may still ask whether somebody really wants to leave it.
      if (this.session.parts.messages.isOpen) this.#hurry(id, load, patience)
      else this.#fail(id, load)
    }, patience)
  }
  /** Nothing comes of it. */
  #fail(id, load, answer) {
    const list = [this.asked, this.loads].find(one => one.get(id) === load)
    if (!list || load.isStarted) return
    this.session.say('Page.frameStoppedLoading', { frameId: id })
    this.#end(list, id, answer)
  }

  /** Something is over. That is the answer to whoever has asked for it. */
  #end(list, id, answer = { errorText: ABORTED }) {
    const load = list.get(id)
    list.delete(id)
    clearTimeout(load?.timer)
    load?.done?.({ loaderId: load.loaderId, ...answer })
    this.#arrive()
  }
  #giveUp() {
    for (const list of [this.loads, this.asked]) for (const id of [...list.keys()]) this.#end(list, id)
  }

  /** Somebody wants to stay on the page (beforeunload). Then nothing begins, and the engine says nothing more about it. */
  stayed() {
    const id = this.top && frameIdOf(this.top)
    for (const list of [this.asked, this.loads]) if (list.has(id)) this.#fail(id, list.get(id), { loaderId: undefined, errorText: ABORTED })
  }

  /** The process of the page has ended, and with it everything that was under way there. */
  crashed() {
    const id = frameIdOf(this.top)
    for (const [child, { parent }] of [...this.known]) if (parent === id) this.#forget(child)
    this.#giveUp()
  }

  /* ---- What the engine tells */

  /** The load that is under way in a frame. Whoever hears of it first gives it its number: a request comes from another place than its state,
   * and Network.requestWillBeSent has to name the same one. `request` is null for the state (START), and for a request the number of its
   * ChannelWrapper, which stays over redirects. A load takes one of each. So a second START, or a request where there is one already, is
   * another load, also when the address is the same. */
  begin(context, url, request = null) {
    const id = frameIdOf(context)
    const mark = request === null ? { isStarted: true } : { request }
    const before = this.loads.get(id)
    const isFree = before && (request === null ? !before.isStarted : !before.request || before.request === request)
    if (isFree && before.url === url) return Object.assign(before, mark)
    if (before) this.#end(this.loads, id)
    const asked = this.asked.get(id)
    const isAsked = asked && pageOf(asked.url) === pageOf(url)
    if (isAsked) this.asked.delete(id)
    const load = Object.assign(isAsked ? asked : { loaderId: newLoaderId() }, { url }, mark)
    this.loads.set(id, load)
    return load
  }

  /** The tab can be on its way already when somebody begins to use it. */
  #findLoad() {
    const { currentWindowGlobal: page, webProgress } = this.top
    const url = webProgress.isLoadingDocument ? addressOf(webProgress.documentRequest) : ''
    // The address of a page can have changed since it was loaded, but not the one that was asked for.
    if (!url || url === page?.documentURI?.spec || url === addressOf(page?.documentChannel)) return
    const load = Object.assign(this.begin(this.top, url), { navigationType: 'differentDocument', isTold: true })
    // Nobody can be quite sure of it, so nobody waits for ever.
    load.timer = setTimeout(() => this.loads.get(frameIdOf(this.top)) === load && this.#end(this.loads, frameIdOf(this.top)), PATIENCE)
  }

  onStateChange({ browsingContext: context, loadType }, request, flags, status) {
    if (context.parent && !this.known.has(frameIdOf(context))) return
    if (flags & STATE_START) this.#started(context, loadType, addressOf(request))
    if (flags & STATE_STOP) this.#stopped(context, loadType, status)
  }

  #started(context, loadType, url) {
    const frameId = frameIdOf(context)
    // The empty page that every new frame begins with.
    const isFirstOfAll = url === 'about:blank' && !this.asked.has(frameId) && (context.currentWindowGlobal?.isUncommittedInitialDocument ?? true)
    if (isFirstOfAll) return void this.session.say('Page.frameStartedLoading', { frameId })
    const load = this.begin(context, url)
    clearTimeout(load.timer)
    if (load.isTold) return
    const isReload = Boolean(loadType & nsIDocShell.LOAD_CMD_RELOAD)
    const isInPast = !context.parent && context.top.sessionHistory?.requestedIndex >= 0
    load.navigationType = isReload ? 'reload' : isInPast ? 'historyDifferentDocument' : 'differentDocument'
    // The main process writes down what it loads before it begins, and hears of what a page loads by itself only afterwards. One that came to
    // nothing (204, a file) stays written down there, so the address has to be the same.
    if (!isReload && !isInPast && context.mostRecentLoadingSessionHistoryEntry?.URI?.spec !== url) {
      const reason = this.known.get(frameId).hasPage ? 'scriptInitiated' : 'initialFrameNavigation'
      this.session.say('Page.frameRequestedNavigation', { frameId, reason, url: this.#shown(url), disposition: 'currentTab' })
    }
    this.#begins(frameId, load)
  }

  /** An address that is closed to the extension stays unknown to it. */
  #shown(url) {
    const isClosed = URL.canParse(url) && refusalOfAddress(this.session.extension.policy, Services.io.newURI(url))
    return isClosed ? '' : url
  }

  #begins(frameId, load) {
    load.isTold = true
    this.#sayWhere(frameId, load)
    this.session.say('Page.frameStartedLoading', { frameId })
  }
  #sayWhere(frameId, { loaderId, navigationType, url }) {
    this.session.say('Page.frameStartedNavigating', { frameId, url: this.#shown(url), loaderId, navigationType })
  }
  /** For whoever begins to listen while the tab is on its way. */
  repeat() {
    const id = frameIdOf(this.top)
    const load = this.loads.get(id) ?? this.asked.get(id)
    if (load?.isTold) this.#sayWhere(id, load)
  }

  #stopped(context, loadType, status) {
    const id = frameIdOf(context)
    if (this.#doubtful.has(id) && !(loadType & FAILED)) {
      this.#doubtful.get(id)()
      this.#tellRest(context)
    }
    const load = this.loads.get(id)
    // This is the end of the load before: the next one has been asked for already, but its START is still to come.
    if (load ? !load.isStarted : this.asked.has(id)) return
    // When nothing went wrong and there is no new page all the same, it is a file that is saved.
    const isDownload = Boolean(load) && Components.isSuccessCode(status)
    const errorText = isDownload ? ABORTED : errorTextOf(status)
    if (load && loadType & FAILED && errorText !== ABORTED) {
      // The page that says what went wrong comes right afterwards.
      load.errorText = errorText
      return
    }
    // Nothing is heard out of a document that is closed to the extension, such as the reader for PDFs.
    if (!load && !this.session.mayUse(context)) this.#tellRest(context)
    this.session.say('Page.frameStoppedLoading', { frameId: id })
    if (load) this.#end(this.loads, id, { errorText, isDownload })
  }

  onLocationChange({ browsingContext: context, loadType }, request, uri, flags) {
    // A tab whose process has ended shows the address of what will be loaded again.
    if (flags & LOCATION_CHANGE_SESSION_STORE || hasCrashed(context) || !this.#isKnown(context)) return
    if (flags & LOCATION_CHANGE_SAME_DOCUMENT) this.#moved(context, loadType, uri.spec)
    else this.#arrived(context, loadType, flags)
  }

  /** Another address, but the same document. */
  async #moved(context, loadType, url) {
    const frameId = frameIdOf(context)
    const frame = this.known.get(frameId)
    const isAsked = this.asked.has(frameId)
    const isPush = Boolean(loadType & nsIDocShell.LOAD_CMD_PUSHSTATE)
    const isNew = isAsked || frame.url !== url
    frame.url = url
    // The engine also says this when a frame goes away. Then nothing has changed. And the reader for PDFs does it for itself.
    if (!isNew && !(isPush && this.session.mayUse(context) && (await this.#hasPushed(context)))) return
    const isLoading = this.loads.has(frameId)
    if (!isAsked && !isLoading) this.session.say('Page.frameStartedLoading', { frameId })
    this.session.say('Page.navigatedWithinDocument', { frameId, url: this.#shown(url), navigationType: isPush ? 'historyApi' : 'fragment' })
    if (!isLoading) this.session.say('Page.frameStoppedLoading', { frameId })
    if (isAsked) this.#end(this.asked, frameId, { loaderId: undefined })
  }
  /** Of a script that writes the page anew (document.open) the engine says the same as of pushState with the address that is there already. But then
   * the document has told that it begins again (#opened) before it answers here. */
  async #hasPushed(context) {
    const { currentWindowGlobal: page } = context
    const before = this.#openings.get(page)
    await this.session.ask(context, 'page.answer').catch(() => {})
    return context.currentWindowGlobal === page && this.#openings.get(page) === before && !this.session.isOver
  }

  /** Another document is there. */
  #arrived(context, loadType, flags, isSure = Boolean(flags & LOCATION_CHANGE_ERROR_PAGE)) {
    const { currentWindowGlobal: page } = context
    const id = frameIdOf(context)
    this.#doubtful.delete(id)
    if (!isSure && isBareError(page)) return void this.#doubtful.set(id, () => this.#arrived(context, loadType, flags, true))
    // Some errors come without any START, for example that of a forbidden port.
    const load = this.loads.get(id) ?? this.asked.get(id)
    const isBack = Boolean(loadType & nsIDocShell.LOAD_CMD_HISTORY) && hasLoaderId(page)
    if (!isBack) setLoaderId(page, load?.loaderId ?? newLoaderId())
    for (const [child, { around, parent }] of [...this.known]) if (parent === id && around !== page.innerWindowId) this.#forget(child)
    this.#remember(context, true)
    const isFailed = Boolean(flags & LOCATION_CHANGE_ERROR_PAGE)
    this.live(context, 'init')
    const frame = describe(context, this.session.extension.policy)
    this.session.say('Page.frameNavigated', { frame, type: isBack ? 'BackForwardCacheRestore' : 'Navigation' })
    const answer = { loaderId: loaderIdOf(page), ...(isFailed ? { errorText: load?.errorText ?? errorTextOfPage(page.documentURI.spec) } : {}) }
    for (const list of [this.loads, this.asked]) this.#end(list, id, answer)
    for (const part of Object.values(this.session.parts)) part.arrived?.(context)
    if (!isFailed) return
    // The engine says nothing more of such a page: no end, and no `load`.
    this.#tellRest(context)
    this.session.say('Page.frameStoppedLoading', { frameId: id })
  }

  /* ---- The life of a document */

  /** From a document itself (in-page/page.sys.mjs): that it begins again, or a step of its life, with how many milliseconds ago that was. */
  hear(what, data, context) {
    const { currentWindowGlobal: page } = context
    if (page.isUncommittedInitialDocument || !this.known.has(frameIdOf(context))) return
    if (what === 'opened') return this.#opened(context)
    const tell = this.#doubtful.get(frameIdOf(context))
    if (tell && isBareError(page)) return
    tell?.()
    // Its process could say anything.
    if (WHOLE_LIFE.includes(data.name)) this.live(context, data.name, data.ago)
  }

  /** A script writes a document anew. It stays the same one, but everything in it begins again. */
  #opened(context) {
    const { currentWindowGlobal: page } = context
    this.#openings.set(page, (this.#openings.get(page) ?? 0) + 1)
    this.session.say('Page.documentOpened', { frame: describe(context, this.session.extension.policy) })
    this.live(context, 'init')
  }

  live(context, name, ago = 0) {
    if (!context.parent && LIFE[name]) this.session.say(LIFE[name], { timestamp: now() - ago / 1000 })
    if (this.wantsLife && !this.#telling.has(context.currentWindowGlobal)) this.#sayLife(context, name, ago)
  }
  #sayLife(context, name, ago = 0) {
    const loaderId = loaderIdOf(context.currentWindowGlobal)
    this.session.say('Page.lifecycleEvent', { frameId: frameIdOf(context), loaderId, name, timestamp: now() - ago / 1000 })
  }

  #tellRest(context) {
    const { currentWindowGlobal: page } = context
    if (this.#complete.has(page)) return
    this.#complete.add(page)
    for (const name of WHOLE_LIFE) this.live(context, name)
  }

  /** Page.setLifecycleEventsEnabled. Whoever turns it on hears first what has happened so far. */
  async followLife(isWanted) {
    this.wantsLife = isWanted
    this.session.note('life', isWanted)
    if (!isWanted) return this.session.toAll('page.rest')
    await Promise.all(this.session.contexts.filter(context => this.known.has(frameIdOf(context))).map(context => this.#tellPast(context)))
  }
  async #tellPast(context) {
    const { currentWindowGlobal: page } = context
    this.#telling.add(page)
    // One that is closed to the extension cannot be asked.
    const isOpen = this.session.mayUse(context)
    const past = isOpen ? await this.session.ask(context, 'page.past').catch(() => null) : WHOLE_LIFE.map(name => ({ name }))
    this.#telling.delete(page)
    // One that has gone away meanwhile has nothing to tell.
    if (!past || context.currentWindowGlobal !== page) return
    for (const { ago, name } of [{ name: 'commit' }, ...past]) this.#sayLife(context, name, ago)
  }
}
