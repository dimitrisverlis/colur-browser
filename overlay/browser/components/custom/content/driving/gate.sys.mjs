/* chrome.debugger for one extension, around the commands themselves: which page it may take, with which words it hears no, and when it ends
 * (debugger_api.cc in Chrome). The sessions belong here and not to the page that has asked, because the background of an extension comes and
 * goes. */

import { ExtensionParent } from 'resource://gre/modules/ExtensionParent.sys.mjs'
import { ExtensionUtils } from 'resource://gre/modules/ExtensionUtils.sys.mjs'
import { WebstorePackage } from '../webstore-package.sys.mjs'
import { refusalOf, refusalOfAddress } from './closed.sys.mjs'
import { Drivers } from './drivers.sys.mjs'
import { frameIdOf, sleepingIdOf, viewIdOf } from './ids.sys.mjs'
import { Session } from './session.sys.mjs'

const { ExtensionError } = ExtensionUtils
const { STATE_IS_DOCUMENT, STATE_START, LOCATION_CHANGE_SESSION_STORE } = Ci.nsIWebProgressListener
const VERSIONS = ['1.0', '1.1', '1.2', '1.3']
/** Chrome has no words for these two. Extensions show them to the person. */
const STOPPED =
  'The user has stopped this or said no to it. It can go on as soon as the user has turned to the extension again, for example with its button or in its panel.'
const NOT_ALLOWED = 'The user has not allowed this extension to use pages.'

/** The tabs and windows of the engine's own functions for extensions. */
const { apiManager } = ExtensionParent
const { tabTracker, windowTracker } = apiManager.global

const no = words => {
  throw new ExtensionError(words)
}
/** null and what is missing are the same in Chrome. */
const without = what => (what && typeof what === 'object' && !Array.isArray(what) ? Object.fromEntries(Object.entries(what).filter(([, one]) => one !== null && one !== undefined).map(([key, one]) => [key, without(one)])) : what)

/** Pages of extensions that are no tabs have no number that would do. */
const numbers = new WeakMap()
let last = 0
function numberOf(view) {
  if (!numbers.has(view)) numbers.set(view, ++last)
  return numbers.get(view)
}

export class Gate {
  /** By what a tab keeps when it goes to another page, another process or another window, and when it sleeps. */
  sessions = new Map()

  /** `ask()` asks the person whether this extension may use pages at all. `tell(name, source, …)` tells the extension: 'event' or 'end'. */
  constructor(extension, { ask, tell }) {
    Object.assign(this, { ask, extension, tell })
    this.hearRemoved = (type, { nativeTab }) => this.end(this.sessionOf(nativeTab))
    tabTracker.on('tab-removed', this.hearRemoved)
    windowTracker.addListener('progress', this)
    windowTracker.addListener('TabBrowserDiscarded', this)
    windowTracker.addListener('oop-browser-crashed', this)
    // The person has taken a right away, in the settings: that to use pages, or that to the website in one of them.
    this.hearRefused = (type, { permissions }) => {
      if (permissions.includes('debugger')) return this.cancel()
      for (const one of [...this.sessions.values()]) if (one.session.browser && refusalOf(extension.policy, one.session.browser)) this.end(one)
    }
    extension.on('remove-permissions', this.hearRefused)
    // When something is told to a background that sleeps, it starts again.
    extension.on('background-script-started', this.stayAwake)
    // All extensions share one process. When that has ended nobody knows any more how a request goes on that is held.
    this.hearCrashed = () => [...this.sessions.values()].forEach(one => this.end(one))
    apiManager.on('extension-process-crash', this.hearCrashed)
  }

  shutdown() {
    this.isOver = true
    for (const one of [...this.sessions.values()]) this.#drop(one, { isGone: true })
    tabTracker.off('tab-removed', this.hearRemoved)
    windowTracker.removeListener('progress', this)
    windowTracker.removeListener('TabBrowserDiscarded', this)
    windowTracker.removeListener('oop-browser-crashed', this)
    this.extension.off('remove-permissions', this.hearRefused)
    this.extension.off('background-script-started', this.stayAwake)
    apiManager.off('extension-process-crash', this.hearCrashed)
  }

  isOver = false
  sessionOf = tab => this.sessions.get(tab?.linkedBrowser?.permanentKey)

  /* ---- What is meant. Chrome looks at all of this again for every single command. */

  /** Pages of the extension that are no tabs, such as its panel. */
  get #views() {
    return [...this.extension.views].filter(({ viewType }) => ['popup', 'sidebar'].includes(viewType))
  }

  #tabNamed = id => [...windowTracker.browserWindows()].flatMap(({ gBrowser }) => gBrowser?.tabs ?? []).find(tab => this.#idOf(tab) === id)
  #idOf = tab => (tab.linkedPanel && tab.linkedBrowser.browsingContext ? frameIdOf(tab.linkedBrowser.browsingContext) : sleepingIdOf(tabTracker.getId(tab)))

  find({ tabId, extensionId, targetId }) {
    const [kind, name] = tabId !== undefined ? ['tab', tabId] : extensionId !== undefined ? ['background page', extensionId] : ['target', targetId]
    if (name === undefined) no('Either tab id or extension id must be specified.')
    const view = kind === 'target' && this.#views.find(one => viewIdOf(numberOf(one)) === name)
    if (view) return { kind, name, view }
    const tab = kind === 'tab' ? tabTracker.getTab(name, null) : kind === 'target' ? this.#tabNamed(name) : null
    if (!tab || !this.extension.canAccessWindow(tab.documentGlobal)) no(`No ${kind} with given id ${name}.`)
    const refused = this.#refusalOf(tab)
    if (refused) no(refused)
    return { kind, name, tab }
  }

  #refusalOf = tab => refusalOf(this.extension.policy, tab.linkedBrowser, { isAsleep: !tab.linkedPanel })

  /* ---- The five functions */

  /** It can take minutes until the person has answered. An extension that has fallen asleep by then would not know that it has the page. */
  attach(target, version) {
    const done = this.#attach(target, version)
    this.#wakefulUntil(done.catch(() => {}))
    return done
  }
  async #attach(target, version) {
    const found = this.find(target)
    if (!VERSIONS.includes(version)) no(`Requested protocol version is not supported: ${version}.`)
    if (found.view) return
    const { kind, name, tab } = found
    const isTaken = () => this.sessionOf(tab) || Session.of(tab.linkedBrowser.browserId)
    const taken = `Another debugger is already attached to the ${kind} with id: ${name}.`
    if (isTaken()) no(taken)
    if (!Drivers.mayBegin(this.extension.id)) no(STOPPED)
    if (!this.extension.hasPermission('debugger') && !(await this.ask())) no(NOT_ALLOWED)
    if (!tab.linkedPanel) await this.#wake(tab)
    // All of this takes a moment. Meanwhile the extension can have gone, and the person can have taken the right away or pressed the stop.
    if (this.isOver || !this.extension.hasPermission('debugger')) no(NOT_ALLOWED)
    if (!Drivers.mayBegin(this.extension.id)) no(STOPPED)
    this.find(target)
    if (isTaken()) no(taken)

    // Events name the tab in the way in which it was named here.
    const source = target.tabId === undefined ? { targetId: target.targetId } : { tabId: target.tabId }
    const { linkedBrowser: browser } = tab
    const session = new Session({ browser, extension: this.extension, tell: (method, params) => this.tell('event', source, method, params) })
    const one = { browserId: browser.browserId, key: browser.permanentKey, session, slept: !tab.undiscardable || tab.hasAttribute('floats'), source, waiting: new Set() }
    this.sessions.set(one.key, one)
    try {
      session.begin()
    } catch (error) {
      this.#drop(one)
      throw error
    }
    tab.undiscardable = true
    if (this.sessions.size === 1) this.stayAwake()
    Drivers.begin(this.extension, one.browserId, () => this.end(one, 'canceled_by_user'))
  }

  /** Asked for by the extension: whoever waits is told, but there is no onDetach. */
  detach(target) {
    const found = this.find(target)
    if (!found.view) this.#drop(this.#taken(found))
  }

  async send({ sessionId, ...target }, method, params) {
    const found = this.find(target)
    // Of its own panel an extension only wants that it comes to the front.
    if (found.view) return method === 'Page.bringToFront' ? (found.view.xulBrowser?.focus(), {}) : no(JSON.stringify({ code: -32601, message: `'${method}' wasn't found` }))
    const { session, waiting } = this.#taken(found)
    // All frames belong to the one session of the tab (docs/driving.md), so there are no others.
    if (sessionId !== undefined) no(JSON.stringify({ code: -32001, message: 'Session with given id not found.' }))
    const { promise: cutOff, reject } = Promise.withResolvers()
    waiting.add(reject)
    try {
      return await Promise.race([session.run(method, without(params) ?? {}), cutOff])
    } catch (error) {
      if (error instanceof ExtensionError) throw error
      if (!error.inFull) Cu.reportError(error)
      return no(error.inFull ?? JSON.stringify({ code: -32603, message: 'Internal error' }))
    } finally {
      waiting.delete(reject)
    }
  }

  /** All tabs that the extension may see, and its own pages that are none. */
  targets() {
    const { extension } = this
    const tabs = [...windowTracker.browserWindows()].filter(window => window.gBrowser && extension.canAccessWindow(window)).flatMap(({ gBrowser }) => [...gBrowser.tabs])
    return [
      ...tabs.map(tab => {
        const { linkedBrowser: browser } = tab
        const isClosed = Boolean(this.#refusalOf(tab))
        return {
          id: this.#idOf(tab),
          type: 'page',
          // Those that it may not use anyway need not tell what they are.
          // An empty page has a name of ours in the list of tabs.
          title: isClosed ? '' : browser.currentURI.spec === 'about:blank' ? 'about:blank' : tab.label,
          url: isClosed ? '' : browser.currentURI.spec,
          attached: Boolean(this.sessionOf(tab) ?? Session.of(browser.browserId)),
          tabId: tabTracker.getId(tab),
        }
      }),
      ...this.#views.map(view => ({ id: viewIdOf(numberOf(view)), type: 'page', title: view.xulBrowser?.contentTitle ?? '', url: view.uri.spec, attached: false, extensionId: WebstorePackage.nameOf(extension.id) })),
    ]
  }

  #taken = ({ kind, name, tab }) => this.sessionOf(tab) ?? no(`Debugger is not attached to the ${kind} with id: ${name}.`)

  /* ---- The end */

  #drop({ browserId, key, session, slept, waiting }, how) {
    if (!this.sessions.delete(key)) return
    const { tab } = session
    session.end()
    if (slept && tab) tab.undiscardable = tab.hasAttribute('floats')
    waiting.forEach(reject => reject(new ExtensionError('Detached while handling command.')))
    Drivers.end(this.extension, browserId, how)
    if (!this.sessions.size) this.letSleep?.()
  }

  /** Not asked for by the extension. Whoever waits hears it first, and only then comes onDetach. */
  end(one, reason = 'target_closed') {
    if (!one || this.sessions.get(one.key) !== one) return
    this.#drop(one, { isGone: true })
    Services.tm.dispatchToMainThread(() => this.tell('end', one.source, reason))
  }

  /** The person does not want it any more. */
  cancel = () => [...this.sessions.values()].forEach(one => this.end(one, 'canceled_by_user'))

  handleEvent({ target, type, isTopFrame }) {
    if (type === 'TabBrowserDiscarded') this.end(this.sessionOf(target))
    if (type === 'oop-browser-crashed' && isTopFrame !== false) this.sessions.get(target.permanentKey)?.session.part('pages').crashed?.()
  }

  /** A tab is on its way to a page that is closed to the extension. Chrome ends it before that page is there. */
  onStateChange(browser, progress, request, flags) {
    const starts = progress.isTopLevel && flags & STATE_START && flags & STATE_IS_DOCUMENT && request instanceof Ci.nsIChannel
    // What a javascript: address gives belongs to the page itself. When it is there, onLocationChange looks at it.
    if (!starts || request.originalURI.schemeIs('javascript')) return
    if (refusalOfAddress(this.extension.policy, request.originalURI)) this.end(this.sessions.get(browser.permanentKey))
  }
  /** It is there. It can be another one than it was on the way to. */
  onLocationChange(browser, progress, request, uri, flags) {
    const one = this.sessions.get(browser.permanentKey)
    if (one && progress.isTopLevel && !(flags & LOCATION_CHANGE_SESSION_STORE) && refusalOf(this.extension.policy, browser)) this.end(one)
  }

  /* ---- Awake */

  /** Loads a tab that sleeps, behind the others. It can close meanwhile. */
  #wake(tab) {
    const { linkedBrowser: browser } = tab
    const { promise, resolve } = Promise.withResolvers()
    const listener = {
      onLocationChange(which, progress, request, uri, flags) {
        // It says first where it was, and only then its page is there.
        if (which === browser && progress.isTopLevel && !(flags & LOCATION_CHANGE_SESSION_STORE)) resolve()
      },
    }
    const closed = (type, { nativeTab }) => nativeTab === tab && resolve()
    tabTracker.on('tab-removed', closed)
    windowTracker.addListener('progress', listener)
    // One that began with the empty page would load that first, and the engine would then load it again instead of the page that was there.
    if (browser.currentURI.spec !== 'about:blank') browser.setAttribute('nodefaultsrc', 'true')
    browser.reload()
    return promise.finally(() => {
      windowTracker.removeListener('progress', listener)
      tabTracker.off('tab-removed', closed)
    })
  }

  /** An extension that uses a page does not fall asleep meanwhile. */
  stayAwake = () => {
    if (!this.sessions.size) return
    const { promise, resolve } = Promise.withResolvers()
    this.letSleep?.()
    this.letSleep = resolve
    this.#wakefulUntil(promise)
  }
  #wakefulUntil(promise) {
    if (this.extension.backgroundState === 'running') this.extension.emit('background-script-idle-waituntil', { promise, reason: 'debugger' })
  }
}
