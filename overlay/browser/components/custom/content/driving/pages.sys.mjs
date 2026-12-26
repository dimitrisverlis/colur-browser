/* The page as a whole, for the extension that uses it: Page, Target and Inspector of Chrome's protocol. What happens on the way from one page
 * to the next is told by frames.sys.mjs. */

import { WebNavigationManager } from 'resource://gre/modules/WebNavigation.sys.mjs'
import { refusalOfAddress } from './closed.sys.mjs'
import { INVALID, check, refuse } from './errors.sys.mjs'
import { hasCrashed, treeOf } from './frames.sys.mjs'
import { browserContextIdOf, contextOf, frameIdOf, loaderIdOf } from './ids.sys.mjs'

const { scriptSecurityManager } = Services
const { nsIReferrerInfo, nsIWebNavigation } = Ci
const { DISALLOW_SCRIPT, DONT_REPORT_ERRORS } = Ci.nsIScriptSecurityManager

/** When a page is asked for, when its rules against foreign scripts can still be taken off the answer, and where they stand. */
const ASKED = 'http-on-modify-request'
const ANSWERED = ['http-on-examine-response', 'http-on-examine-cached-response', 'http-on-examine-merged-response']
const POLICIES = ['content-security-policy', 'content-security-policy-report-only']
const DOCUMENTS = [Ci.nsIContentPolicy.TYPE_DOCUMENT, Ci.nsIContentPolicy.TYPE_SUBDOCUMENT]

/** What these commands are given. Whatever is not used here is still looked at, as in Chrome. */
const NAVIGATE = { url: 'string', frameId: 'string?', referrer: 'string?', referrerPolicy: 'string?', transitionType: 'string?' }
const RELOAD = { ignoreCache: 'boolean?', loaderId: 'string?', scriptToEvaluateOnLoad: 'string?' }
const CREATE = { url: 'string', background: 'boolean?', browserContextId: 'string?', newWindow: 'boolean?' }

/** Of these an extension may use none in Chrome either: they are about pages that it has not taken. With what each of them has to be given. */
const REFUSED = {
  activateTarget: { targetId: 'string' },
  attachToBrowserTarget: {},
  attachToTarget: { targetId: 'string' },
  createBrowserContext: {},
  disposeBrowserContext: { browserContextId: 'string' },
  getBrowserContexts: {},
  getDevToolsTarget: { targetId: 'string' },
  getTargets: {},
  loadTarget: { targetId: 'string' },
  openDevTools: { targetId: 'string' },
  setDiscoverTargets: { discover: 'boolean' },
}

/** The part of Page.navigate and the like that asks whether an extension may go there at all, in Chrome's words. */
function refusalToOpen({ policy, principal }, uri) {
  if (uri.schemeIs('file') && !policy.fileSchemeAllowed) return 'Navigating to local URL is not allowed'
  try {
    scriptSecurityManager.checkLoadURIWithPrincipal(principal, uri, DISALLOW_SCRIPT | DONT_REPORT_ERRORS)
    return refusalOfAddress(policy, uri) ? 'Not allowed' : null
  } catch {
    return 'Not allowed'
  }
}

/** For whom a page is opened. A website sees a visit from the extension as one of the person, with everything that it knows. A page that has no
 * website of its own (data:, about:blank) would belong to the extension, and nothing could be done in it. */
const whoOpens = ({ principal }, { scheme }) => (['about', 'data'].includes(scheme) ? scriptSecurityManager.createNullPrincipal({}) : principal)

/** noReferrer and the others of Chrome have the same names in the engine: NO_REFERRER. */
function referrerFrom({ referrer = '', referrerPolicy }) {
  const name = referrerPolicy === undefined ? 'EMPTY' : referrerPolicy.replace(/[A-Z]/g, '_$&').toUpperCase()
  if (!(name in nsIReferrerInfo) || referrerPolicy === 'empty') refuse('Invalid referrerPolicy', INVALID)
  if (!URL.canParse(referrer)) return null
  const info = Cc['@mozilla.org/referrer-info;1'].createInstance(nsIReferrerInfo)
  info.init(nsIReferrerInfo[name], true, Services.io.newURI(referrer))
  return info
}

/** For so long a command that is answered at once keeps the others waiting, when the engine does not begin with what it wants. */
const SOON = 1000

export default class Pages {
  /** It is the extension that closes the tab, and not the person (messages.sys.mjs). */
  isClosing = false
  #isBypassing = false
  #hasCrashed = false

  constructor(session) {
    this.session = session
  }

  end() {
    this.#follow(false)
    this.#bypass(false)
  }

  get #frames() {
    return this.session.part('frames')
  }

  /* ---- Page: turning on and off */

  /** Everything that comes without being asked for, but only while the extension wants it. */
  #follow(isWanted) {
    WebNavigationManager[isWanted ? 'addListener' : 'removeListener']('onCreatedNavigationTarget', this.#tellWindow)
  }
  #tellWindow = ({ browser, sourceTabBrowser, url }) => {
    if (sourceTabBrowser?.browserId !== this.session.browserId) return
    // The engine makes a hidden copy of a page that is printed, and tells of it as of a window.
    if (!browser.documentGlobal.gBrowser?.getTabForBrowser(browser)) return
    const windowName = browser.browsingContext.name || '_blank'
    // The engine does not say how it was asked for, and stops a window that nobody has pressed for.
    this.session.say('Page.windowOpen', { url: url || 'about:blank', windowName, windowFeatures: [], userGesture: true })
  }

  /** Claude takes the answer for the sign that the page shows no message any more, so it waits until something can go to the page again. */
  async 'Page.enable'() {
    const { on } = this.session
    if (!on.has('Page')) {
      on.add('Page')
      this.#frames.repeat()
      this.#follow(true)
      await this.session.part('files').follow()
    }
    await this.session.quiet()
  }

  /** What has been set with commands of Page goes with it. */
  'Page.disable'() {
    const { on, parts } = this.session
    on.delete('Page')
    this.#follow(false)
    this.#bypass(false)
    parts.files?.rest()
    parts.pictures?.['Page.stopScreencast']?.({})
    if (this.#frames.wantsLife) this.#frames.followLife(false)
  }

  async 'Page.setLifecycleEventsEnabled'(params) {
    await this.#frames.followLife(check(params, { enabled: 'boolean' }).enabled)
  }

  /* ---- Page: where it goes */

  async 'Page.navigate'(params) {
    const { frameId, url } = check(params, NAVIGATE)
    const { browserId, extension, top } = this.session
    if (!URL.canParse(url)) refuse('Cannot navigate to invalid URL')
    const uri = Services.io.newURI(url)
    const refusal = refusalToOpen(extension, uri)
    if (refusal) refuse(refusal)
    const context = frameId === undefined ? top : contextOf(frameId)
    if (context?.top.browserId !== browserId || !this.#frames.known.has(frameIdOf(context))) refuse('No frame with given id found')
    const how = {
      triggeringPrincipal: whoOpens(extension, uri),
      referrerInfo: referrerFrom(params),
      // Otherwise the engine shows such a page only when the person has typed its address.
      loadFlags: uri.schemeIs('data') ? nsIWebNavigation.LOAD_FLAGS_FORCE_ALLOW_DATA_URI : nsIWebNavigation.LOAD_FLAGS_NONE,
      // Without this an address with http: could be asked for with https: first.
      schemelessInput: Ci.nsILoadInfo.SchemelessInputTypeSchemeful,
    }
    const isHere = uri.hasRef && context.currentURI.specIgnoringRef === uri.specIgnoringRef
    const navigationType = isHere ? 'sameDocument' : 'differentDocument'
    const answer = await this.#frames.send(context, { url: uri.spec, navigationType }, () => context.loadURI(uri, how))
    return { frameId: frameIdOf(context), isDownload: false, ...answer }
  }

  /** As in Chrome it answers as soon as the page is on its way. */
  'Page.reload'(params) {
    const { ignoreCache, loaderId, scriptToEvaluateOnLoad } = check(params, RELOAD)
    const { top } = this.session
    // Nobody uses this. Page.addScriptToEvaluateOnNewDocument does the same.
    if (scriptToEvaluateOnLoad) refuse('scriptToEvaluateOnLoad is not supported')
    const isLate = loaderId !== undefined && loaderId !== loaderIdOf(top.currentWindowGlobal)
    if (isLate) refuse('Reload was discarded because the page already navigated', INVALID)
    const { sessionHistory: past } = top
    const entry = past?.count && past.index >= 0 ? past.getEntryAtIndex(past.index) : null
    // The engine would ask the person. Nobody may order or pay twice because a program wanted to look again.
    if (entry?.hasPostData) refuse('This page came out of a form that was sent. Loading it again would send the form once more.')
    const { LOAD_FLAGS_BYPASS_CACHE, LOAD_FLAGS_BYPASS_PROXY, LOAD_FLAGS_NONE } = nsIWebNavigation
    const flags = ignoreCache ? LOAD_FLAGS_BYPASS_CACHE | LOAD_FLAGS_BYPASS_PROXY : LOAD_FLAGS_NONE
    const navigationType = ignoreCache ? 'reloadBypassingCache' : 'reload'
    // Asked in this way the engine also takes the frames anew (browsingContext.sys.mjs in remote/).
    const reload = () => (entry ? past.reload(flags) : top.reload(flags))
    this.#frames.send(top, { url: top.currentURI.spec, navigationType, patience: SOON }, reload)
  }

  'Page.stopLoading'() {
    this.session.top.stop(nsIWebNavigation.STOP_ALL)
  }

  /* ---- Page: where it was */

  get #entries() {
    const { currentURI: URI, sessionHistory: past } = this.session.top ?? {}
    if (past?.count) return Array.from({ length: past.count }, (_, at) => past.getEntryAtIndex(at))
    // The empty page of a new tab does not stand in the history of the engine.
    return URI ? [{ ID: 0, URI, title: '' }] : []
  }

  /** Claude asks this before each key, and an error would mean that the key is not pressed. So it always answers. */
  'Page.getNavigationHistory'() {
    const { extension, top } = this.session
    const entries = this.#entries.map(({ ID: id, URI, title }) => {
      // The extension hears only of pages that it could open.
      const url = refusalToOpen(extension, URI) ? '' : URI.spec
      // The engine calls a page without a name by its address.
      return { id, url, userTypedURL: url, title: url === title ? '' : url && title, transitionType: 'link' }
    })
    return { currentIndex: Math.max(top?.sessionHistory?.index ?? 0, 0), entries }
  }

  'Page.navigateToHistoryEntry'(params) {
    const { entryId } = check(params, { entryId: 'number' })
    const { extension, top } = this.session
    const entries = this.#entries
    const at = entries.findIndex(({ ID }) => ID === entryId)
    const { sessionHistory: past } = top
    if (at < 0 || !past?.count) refuse('No entry with passed id', INVALID)
    const refusal = refusalToOpen(extension, entries[at].URI)
    if (refusal) refuse(refusal)
    if (at === past.index) return
    const isHere = entries[at].sharesDocumentWith(entries[past.index])
    const navigationType = isHere ? 'historySameDocument' : 'historyDifferentDocument'
    this.#frames.send(top, { url: entries[at].URI.spec, navigationType, patience: SOON }, () => top.goToIndex(at))
  }

  'Page.resetNavigationHistory'() {
    this.session.browser.purgeSessionHistory()
  }

  /* ---- Page: the tab around it */

  /** It is answered before the tab is gone, and the page may still ask whether somebody really wants to leave it. */
  'Page.close'() {
    this.#close()
  }
  #close(how) {
    Services.tm.dispatchToMainThread(() => {
      const { tab, window } = this.session
      if (!tab) return
      this.isClosing = true
      // It comes back only when the page has its answer.
      window.gBrowser.removeTab(tab, how)
      this.isClosing = false
    })
  }

  'Page.bringToFront'() {
    const { tab, window } = this.session
    window.gBrowser.selectedTab = tab
    if (window.windowState === window.STATE_MINIMIZED) window.restore()
    window.focus()
  }

  /** A page of ours never stands still, so only the way back from there can be done. */
  'Page.setWebLifecycleState'(params) {
    const { state } = check(params, { state: 'string' })
    if (state !== 'active') refuse(state === 'frozen' ? 'Not supported' : 'Unidentified lifecycle state')
  }

  'Page.setDownloadBehavior'(params) {
    check(params, { behavior: 'string', downloadPath: 'string?' })
    // The mistake is Chrome's.
    refuse('Cannot not access browser-level commands')
  }

  /* ---- Page: the rules of a website against foreign scripts */

  /** For the pages that come from now on. */
  'Page.setBypassCSP'(params) {
    this.#bypass(check(params, { enabled: 'boolean' }).enabled)
  }
  #bypass(isWanted) {
    if (isWanted === this.#isBypassing) return
    this.#isBypassing = isWanted
    for (const topic of [ASKED, ...ANSWERED]) Services.obs[isWanted ? 'addObserver' : 'removeObserver'](this.#takeOff, topic)
  }
  #takeOff = (channel, topic) => {
    const { loadInfo, URI } = channel.QueryInterface(Ci.nsIHttpChannel)
    const context = loadInfo.targetBrowsingContext ?? loadInfo.browsingContext
    if (!DOCUMENTS.includes(loadInfo.externalContentPolicyType) || context?.top.browserId !== this.session.browserId) return
    // Whatever is closed to the extension keeps its rules.
    if (!this.#frames.known.has(frameIdOf(context)) || refusalOfAddress(this.session.extension.policy, URI)) return
    // Otherwise the page would lie in the cache without its rules, also for the person and for later.
    if (topic === ASKED) channel.loadFlags |= Ci.nsIRequest.INHIBIT_CACHING
    else for (const name of POLICIES) channel.setResponseHeader(name, '', false)
  }

  /* ---- Page: what belongs to it */

  #assertAlive() {
    if (this.#hasCrashed || hasCrashed(this.session.top)) refuse('Target crashed')
  }

  /** Asks a document, and once more the one that has come in its place meanwhile. Chrome sends such commands again too. */
  async #ask(what) {
    const { top } = this.session
    try {
      return await this.session.ask(top, what)
    } catch (error) {
      const { top: next } = this.session
      if (!next || next.currentWindowGlobal === top.currentWindowGlobal || !this.session.inside(next)) throw error
      return this.session.ask(next, what)
    }
  }

  /** It goes by way of the page itself: whoever asks wants to know whether the page still answers, and has done what came before. */
  async 'Page.getFrameTree'() {
    this.#assertAlive()
    if (this.session.inside(this.session.top)) await this.#ask('page.answer')
    return { frameTree: treeOf(this.session.top, this.session.extension.policy) }
  }

  async 'Page.getResourceTree'() {
    this.#assertAlive()
    const { session } = this
    // A frame that is closed to the extension, or has gone away meanwhile, has nothing to tell.
    const list = async context => [context.id, await session.ask(context, 'page.resources').catch(() => [])]
    const lists = new Map(await Promise.all(session.contexts.map(list)))
    return { frameTree: treeOf(session.top, session.extension.policy, ({ id }) => ({ resources: lists.get(id) ?? [] })) }
  }

  'Page.getResourceContent'(params) {
    const { frameId, url } = check(params, { frameId: 'string', url: 'string' })
    if (!this.session.on.has('Page')) refuse('Agent is not enabled.')
    const context = contextOf(frameId)
    if (context?.top.browserId !== this.session.browserId || !this.#frames.known.has(frameId)) refuse('No frame for given id found')
    return this.session.ask(context, 'page.resource', url)
  }

  /* ---- The process of the page */

  'Inspector.enable'() {}
  'Inspector.disable'() {}

  /** Called by the gate. In Chrome this comes also to those who have not asked for it. */
  crashed() {
    this.#hasCrashed = true
    this.#frames.crashed()
    this.session.tell('Inspector.targetCrashed')
  }
  arrived(context) {
    if (!this.#hasCrashed || context.parent) return
    this.#hasCrashed = false
    this.session.tell('Inspector.targetReloadedAfterCrash')
  }

  /* ---- Target. The only one that an extension has here is the tab itself: all frames belong to it (docs/driving.md). */

  #isOwn = targetId => targetId === frameIdOf(this.session.top)

  'Target.getTargetInfo'(params) {
    const { targetId } = check(params, { targetId: 'string?' })
    if (targetId !== undefined && !this.#isOwn(targetId)) refuse('Not allowed')
    const { browser, top } = this.session
    const url = browser.currentURI.spec
    const title = browser.contentTitle || url
    const more = { attached: true, canAccessOpener: Boolean(top.opener), browserContextId: browserContextIdOf(top) }
    return { targetInfo: { targetId: frameIdOf(top), type: 'page', title, url, ...more } }
  }

  'Target.closeTarget'(params) {
    const { targetId } = check(params, { targetId: 'string' })
    if (!this.#isOwn(targetId)) refuse(...(contextOf(targetId) ? ['Not allowed'] : ['No target with given id found', INVALID]))
    this.#close({ skipPermitUnload: true })
    return { success: true }
  }

  /** A new tab beside this one. It comes to the front only when this one is there: whoever looks at another page goes on doing so. */
  'Target.createTarget'(params) {
    const { background, browserContextId, url } = check(params, CREATE)
    if (browserContextId !== undefined) refuse('browserContextId is only allowed for Browser target', INVALID)
    const uri = Services.io.newURI(URL.canParse(url) ? url : 'about:blank')
    const { extension, tab, window } = this.session
    const refusal = refusalToOpen(extension, uri)
    if (refusal) refuse(uri.schemeIs('file') ? 'Creating a target with a local URL is not allowed' : refusal)
    const { gBrowser } = window
    const how = { inBackground: true, tabIndex: tab._tPos + 1, userContextId: tab.userContextId }
    const made = gBrowser.addTab(uri.spec, { ...how, triggeringPrincipal: whoOpens(extension, uri) })
    if (!background && gBrowser.selectedTab === tab) gBrowser.selectedTab = made
    return { targetId: frameIdOf(made.linkedBrowser.browsingContext) }
  }

  'Target.setAutoAttach'(params) {
    const { autoAttach, filter } = check(params, { autoAttach: 'boolean', waitForDebuggerOnStart: 'boolean', flatten: 'boolean?', filter: 'array?' })
    if (!autoAttach && filter?.length) refuse('Target filter should be empty when disabling auto-attach', INVALID)
  }

  'Target.autoAttachRelated'(params) {
    check(params, { targetId: 'string', waitForDebuggerOnStart: 'boolean' })
    refuse('Target.autoAttachRelated is only supported on the Browser target')
  }
  'Target.exposeDevToolsProtocol'(params) {
    check(params, { targetId: 'string' })
    refuse('Not allowed', INVALID)
  }
  'Target.setRemoteLocations'() {
    refuse('Cannot set remote locations from untrusted client')
  }

  /** There are no sessions beside that of the tab. */
  'Target.detachFromTarget'({ sessionId, targetId }) {
    if (sessionId !== undefined) refuse('No session with given id', INVALID)
    refuse(targetId !== undefined ? 'No session for given target id' : 'Session id must be specified', INVALID)
  }
  'Target.sendMessageToTarget'(params) {
    check(params, { message: 'string' })
    this['Target.detachFromTarget'](params)
  }
}

for (const [name, wanted] of Object.entries(REFUSED)) {
  Pages.prototype[`Target.${name}`] = params => {
    check(params, wanted)
    refuse('Not allowed')
  }
}
