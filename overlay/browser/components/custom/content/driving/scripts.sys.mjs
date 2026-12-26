/* Scripts of an extension in the pages that it uses: Runtime, Console and Log of Chrome's protocol, and the worlds of Page. The scripts run in
 * the process of the page (in-page/scripts.sys.mjs). Here stands which worlds there are in the documents of the tab, and what a new document has
 * to know before its first script. And here a script is ended that takes too long.
 * The order counts for extensions: a frame is told before the worlds in it, and what a script brings about before its answer. */

import { clearTimeout, setTimeout } from 'resource://gre/modules/Timer.sys.mjs'
import { check, GONE, ProtocolError, refuse } from './errors.sys.mjs'
import { contextOf, frameIdOf } from './ids.sys.mjs'

const NO_WORLD = 'Cannot find context with specified id'
/** The numbers of the worlds begin with that of their process (in-page/scripts.sys.mjs). */
const EACH = 65_536
const PROCESSES = 32_768
/** A frame that hangs holds up the others for no longer. */
const PATIENCE = 1000

/** The engine can end the script of a page, for somebody who wants to go elsewhere. It counts these wishes. Nobody goes to these two addresses:
 * with the first it only counts, because such an address does not leave the page, and with the second it ends what runs. */
const { NAVIGATE_URL } = Ci.nsIRemoteTab
const HERE = Services.io.newURI('javascript:void(0)')
const ELSEWHERE = Services.io.newURI('https://stop.invalid/')

/** The number of the document that is in a frame now. */
const pageOf = context => context?.currentWindowGlobal?.innerWindowId
/** To which website its scripts belong, as Chrome writes it. An empty frame belongs to the page around it, and a box to nobody. */
function originOf({ currentWindowGlobal: { documentPrincipal: owner } }) {
  if (!owner.isContentPrincipal) return '://'
  return owner.schemeIs('file') ? 'file://' : owner.originNoSuffix
}
const HOW = ['awaitPromise', 'generatePreview', 'returnByValue', 'throwOnSideEffect', 'userGesture']
const FLAGS = Object.fromEntries(HOW.map(name => [name, 'boolean?']))

export default class Scripts {
  /** The worlds in all documents, by their numbers: { contextId, uniqueId, name, isOwn, context, frameId, page }. `context` is the number of the
   * BrowsingContext, and `page` that of the document. */
  worlds = new Map()
  /** The documents of which the extension has heard, and what the others have to say until then. */
  #known = new Set()
  #early = new Map()
  /** The page of now. */
  #page
  /** The answer to Runtime.enable, and what was said while it was made. */
  #enabled = null
  #meanwhile = null

  /** For every new document: identifier → { source, worldName }, and { name, worldName }. A binding for one world has its `contextId`. */
  #scripts = new Map()
  #bindings = []
  #added = 0

  /** What an extension runs in the documents, by its number: { context, page, userGesture, stop, timeout, end, isRunning, timer }. */
  #runs = new Map()
  #asked = 0

  constructor(session) {
    this.session = session
    this.#page = pageOf(session.top)
    session.contexts.filter(this.#isShown).forEach(context => this.#known.add(pageOf(context)))
  }

  end() {
    this.#stopAll()
  }

  /** Of some frames the extension never hears, such as those of other extensions and whatever stands in them (frames.sys.mjs). */
  #isShown = context => this.session.part('frames').known.has(frameIdOf(context))

  /* ---- Where a world is */

  /** The document and the number of the world that a command means: { context, contextId }. Without a number it is the world of the page. */
  placeOf({ contextId, frameId, objectId, uniqueContextId }) {
    const { session } = this
    if (uniqueContextId !== undefined) {
      if (!/^-?\d+\.-?\d+$/.test(uniqueContextId)) refuse('invalid uniqueContextId', -32602)
      contextId = Number.parseInt(uniqueContextId, 10)
      // Chrome has other words for a world that never was than for one that is gone.
      if (contextId < EACH) refuse('uniqueContextId not found', -32602)
      if (this.worlds.get(contextId)?.uniqueId !== uniqueContextId) refuse(NO_WORLD)
    }
    if (objectId !== undefined) contextId = /^\d+\.\d+$/.test(objectId) ? Number.parseInt(objectId, 10) : refuse('Invalid remote object id')
    if (contextId !== undefined) {
      const world = this.worlds.get(contextId)
      const context = world && BrowsingContext.get(world.context)
      return world && pageOf(context) === world.page && session.inside(context) ? { context, contextId } : refuse(NO_WORLD)
    }
    const context = frameId === undefined ? session.top : contextOf(frameId)
    if (session.inside(context) && this.#isShown(context)) return { context }
    return frameId === undefined ? refuse('Cannot find default execution context') : refuse('No frame for given id found', -32602)
  }

  /** Asks a document. When it goes away meanwhile, Chrome has other words for a frame than for the page. */
  async #ask(context, what, data) {
    const page = pageOf(this.session.top)
    try {
      return await this.session.ask(context, `scripts.${what}`, data)
    } catch (error) {
      if (error.message === GONE && context.parent && pageOf(this.session.top) === page) refuse('Execution context was destroyed.')
      throw error
    }
  }
  #askWhere(what, place, data) {
    const { context, contextId } = this.placeOf(place)
    return this.#ask(context, what, { ...data, contextId })
  }
  /** Tells all documents, and waits only for the page itself. */
  async #askAll(what, data) {
    const { session } = this
    const frames = session.contexts.filter(context => context.parent && this.#isShown(context))
    for (const context of frames) session.inside(context)?.sendAsyncMessage(`scripts.${what}`, data)
    if (session.inside(session.top)) await this.#ask(session.top, what, data)
  }

  /* ---- The order of what is told */

  /** What this part has to tell of a frame comes right before or after that the frame is there or gone. */
  before(method, { frame }) {
    if (!['Page.frameDetached', 'Page.frameNavigated'].includes(method)) return
    this.#renew()
    if (frame) this.#forget(frame.id, pageOf(contextOf(frame.id)))
  }
  after(method, { frame, frameId }) {
    if (method === 'Page.frameDetached') this.#forget(frameId)
    const context = method === 'Page.frameNavigated' && contextOf(frame.id)
    if (context) this.#announce(context)
  }

  /** The tab has gone to another page, and everything before is over. */
  #renew() {
    const page = pageOf(this.session.top)
    if (!page || page === this.#page) return
    this.#page = page
    for (const world of this.worlds.values()) this.#runs.delete(world.page)
    this.worlds.clear()
    this.#known.clear()
    this.#early.clear()
    this.session.say('Runtime.executionContextsCleared')
  }

  /** A frame is gone, or has another document now: `page`. */
  #forget(frameId, page) {
    for (const { contextId, frameId: at, page: before, uniqueId } of this.worlds.values()) {
      if (at !== frameId || before === page) continue
      this.worlds.delete(contextId)
      this.#known.delete(before)
      this.#early.delete(before)
      this.#runs.delete(before)
      this.session.say('Runtime.executionContextDestroyed', { executionContextId: contextId, executionContextUniqueId: uniqueId })
    }
  }

  /** The extension has heard of a document. So it can hear now what the document had to say before. */
  #announce(context) {
    const page = pageOf(context)
    const early = this.#early.get(page) ?? []
    this.#known.add(page)
    this.#early.delete(page)
    early.forEach(([what, data]) => this.#tell(what, data))
  }
  /** An empty first page in a frame is never told, and still there can be a script in it. */
  #isKnown = context => this.#known.has(pageOf(context)) || Boolean(context?.currentWindowGlobal?.isInitialDocument)

  hear(what, data, context) {
    this.#renew()
    if (what === 'begins') return this.#begins(data, context)
    if (what === 'ran') return this.#ran(data, context)
    // It has been read, so nobody will tell of it any more, whatever the reason.
    if (what === 'read') return void (this.#isShown(context) && this.#announce(context))
    const page = pageOf(context)
    if (what === 'made') this.#keep(data, context)
    // A document speaks only for the worlds in it, whatever its process says.
    const { contextId, executionContextId = contextId } = data.exceptionDetails ?? data
    if (this.worlds.get(executionContextId)?.page !== page) return
    if (this.#isKnown(context)) return this.#tell(what, data)
    if (!this.#early.has(page)) this.#early.set(page, [])
    this.#early.get(page).push([what, data])
  }

  #keep({ contextId, isOwn, name }, context) {
    if (Math.floor(contextId / EACH) !== context.currentWindowGlobal.contentParentId % PROCESSES) return
    const page = pageOf(context)
    this.worlds.set(contextId, { contextId, uniqueId: `${contextId}.${page}`, name, isOwn, context: context.id, frameId: frameIdOf(context), page })
  }

  #tell(what, data) {
    const { session } = this
    if (what === 'made') return this.#tellWorld(this.worlds.get(data.contextId))
    if (what === 'called') return this.#bindings.some(({ name }) => name === data.name) && session.tell('Runtime.bindingCalled', data)
    if (this.#isElsewhere(data)) return
    if (this.#meanwhile) return void this.#meanwhile.push([what, data])
    session.say(what === 'thrown' ? 'Runtime.exceptionThrown' : 'Runtime.consoleAPICalled', data)
  }
  /** Whether a line of the console comes from a frame of another website, or from one inside of it. In Chrome such a frame has a session of its
   * own, and nobody hears of its console here. Claude throws away all lines of a page as soon as one comes from another website. */
  #isElsewhere({ exceptionDetails, executionContextId = exceptionDetails.executionContextId }) {
    for (let context = BrowsingContext.get(this.worlds.get(executionContextId)?.context); context?.parent; context = context.parent) {
      if (context.currentWindowGlobal?.isProcessRoot) return true
    }
    return false
  }
  #tellWorld(world) {
    const context = world && BrowsingContext.get(world.context)
    if (!context) return
    const { contextId: id, frameId, isOwn, name, uniqueId } = world
    const auxData = { isDefault: !isOwn, type: isOwn ? 'isolated' : 'default', frameId }
    this.session.say('Runtime.executionContextCreated', { context: { id, origin: originOf(context), name, uniqueId, auxData } })
  }

  /** Writes down what every new document has to know before its first script. */
  #write() {
    const { extension, on } = this.session
    const isOn = on.has('Runtime')
    const bindings = this.#bindings.filter(({ contextId }) => contextId === undefined)
    const scripts = [...this.#scripts.values()]
    const isEmpty = !isOn && !bindings.length && !scripts.length
    this.session.note('scripts', isEmpty ? null : { isOn, asks: extension.manifest.webstore?.host_permissions, bindings, scripts })
  }

  /* ---- Runtime */

  'Runtime.enable'() {
    const { on } = this.session
    if (!on.has('Runtime')) {
      on.add('Runtime')
      this.#enabled = this.#enable()
    }
    return this.#enabled
  }

  /** First all worlds are told, then what the console has said since the page was loaded, and only then there is an answer. */
  async #enable() {
    const { session } = this
    this.#write()
    for (const world of this.worlds.values()) if (this.#isKnown(BrowsingContext.get(world.context))) this.#tellWorld(world)
    // Whatever is said while this waits comes after what was said before.
    const meanwhile = (this.#meanwhile = [])
    const enable = context => {
      const patience = new Promise(resolve => setTimeout(resolve, PATIENCE, []))
      return Promise.race([this.#ask(context, 'enable').catch(() => []), patience])
    }
    const open = session.contexts.filter(context => session.inside(context) && this.#isShown(context))
    const before = (await Promise.all(open.map(enable))).flat()
    before.sort(([, one], [, other]) => one.timestamp - other.timestamp)
    if (this.#meanwhile === meanwhile) this.#meanwhile = null
    for (const [what, data] of [...before, ...meanwhile]) this.#tell(what, data)
  }

  /** With it goes everything that the extension has in its hand. */
  async 'Runtime.disable'() {
    this.session.on.delete('Runtime')
    this.#bindings = []
    this.#write()
    await this.#askAll('disable')
  }

  async 'Runtime.evaluate'(params) {
    const names = { contextId: 'number?', uniqueContextId: 'string?', objectGroup: 'string?' }
    check(params, { expression: 'string', replMode: 'boolean?', timeout: 'number?', ...names, ...FLAGS })
    const { contextId, uniqueContextId } = params
    if (contextId !== undefined && uniqueContextId !== undefined) refuse('contextId and uniqueContextId are mutually exclusive', -32602)
    return this.#run('evaluate', { contextId, uniqueContextId }, params)
  }

  async 'Runtime.callFunctionOn'(params) {
    const names = { executionContextId: 'number?', objectId: 'string?', uniqueContextId: 'string?', objectGroup: 'string?' }
    check(params, { functionDeclaration: 'string', arguments: 'array?', ...names, ...FLAGS })
    const { executionContextId: contextId, objectId, uniqueContextId } = params
    const count = [contextId, objectId, uniqueContextId].filter(one => one !== undefined).length
    if (!count) refuse('Either objectId or executionContextId or uniqueContextId must be specified', -32602)
    if (count > 1) refuse('ObjectId, executionContextId and uniqueContextId must mutually exclude each other', -32602)
    return this.#run('callFunctionOn', { contextId, objectId, uniqueContextId }, params)
  }

  async 'Runtime.awaitPromise'(params) {
    const { promiseObjectId: objectId, ...how } = check(params, { promiseObjectId: 'string', generatePreview: 'boolean?', returnByValue: 'boolean?' })
    return this.#askWhere('awaitPromise', { objectId }, { ...how, objectId })
  }
  async 'Runtime.getProperties'(params) {
    return this.#askWhere('properties', check(params, { objectId: 'string' }), params)
  }
  async 'Runtime.globalLexicalScopeNames'(params) {
    return this.#askWhere('names', { contextId: check(params, { executionContextId: 'number?' }).executionContextId })
  }
  async 'Runtime.releaseObject'(params) {
    await this.#askWhere('release', check(params, { objectId: 'string' }), params)
  }
  async 'Runtime.releaseObjectGroup'(params) {
    await this.#askAll('releaseGroup', check(params, { objectGroup: 'string' }))
  }

  /** A function in the page that tells the extension something: in one world, in all of one name, or everywhere. */
  async 'Runtime.addBinding'(params) {
    check(params, { name: 'string', executionContextId: 'number?', executionContextName: 'string?' })
    const { executionContextId: contextId, executionContextName: worldName, name } = params
    if (contextId !== undefined && worldName !== undefined) refuse('executionContextName is mutually exclusive with executionContextId', -32602)
    if (worldName === '') refuse('Invalid executionContextName', -32602)
    if (contextId !== undefined && !this.worlds.has(contextId)) refuse('Cannot find execution context with given executionContextId', -32602)
    this.#bindings.push({ name, contextId, worldName })
    if (contextId !== undefined) return void (await this.#askWhere('bind', { contextId }, { name }))
    this.#write()
    await this.#askAll('bind', { name, worldName })
  }
  /** The function stays where it is, as in Chrome, but nobody hears of it any more. */
  'Runtime.removeBinding'(params) {
    const { name: gone } = check(params, { name: 'string' })
    this.#bindings = this.#bindings.filter(({ name }) => name !== gone)
    this.#write()
  }

  async 'Runtime.discardConsoleEntries'() {
    await this.#askAll('discard')
  }
  'Runtime.runIfWaitingForDebugger'() {}
  'Runtime.terminateExecution'() {
    this.#stopAll()
  }

  /* ---- Console and Log. Everything that an extension wants to read of a console comes with Runtime */

  'Console.enable'() {}
  'Console.disable'() {}
  'Console.clearMessages'() {}
  'Log.enable'() {}
  'Log.disable'() {}
  'Log.clear'() {}

  /* ---- Page */

  async 'Page.createIsolatedWorld'(params) {
    const { frameId, worldName: name } = check(params, { frameId: 'string', worldName: 'string?' })
    return this.#askWhere('makeWorld', { frameId }, { name })
  }

  async 'Page.addScriptToEvaluateOnNewDocument'(params) {
    const { runImmediately, source, worldName } = check(params, { source: 'string', runImmediately: 'boolean?', worldName: 'string?' })
    const identifier = String(++this.#added)
    this.#scripts.set(identifier, { source, worldName })
    this.#write()
    if (runImmediately) await this.#askAll('runNow', { source, worldName })
    return { identifier }
  }
  'Page.removeScriptToEvaluateOnNewDocument'(params) {
    if (!this.#scripts.delete(check(params, { identifier: 'string' }).identifier)) refuse('Script not found')
    this.#write()
  }

  /* ---- Running, and ending what takes too long */

  /** `timeout` counts for the script alone, and not for a promise that comes out of it. */
  async #run(what, place, { timeout, ...params }) {
    const { context, contextId } = this.placeOf(place)
    const { browser } = this.session
    // The page takes it for a press of the person. The extension itself gains nothing by it.
    if (params.userGesture) this.session.part('hands').press()
    const number = ++this.#asked
    const stop = browser.webNavigation.maybeCancelContentJSExecution(NAVIGATE_URL, { uri: HERE })
    const { promise: tooLong, reject } = Promise.withResolvers()
    const end = () => reject(new ProtocolError('Execution was terminated'))
    const run = { context, page: pageOf(context), userGesture: params.userGesture, stop, timeout, end }
    this.#runs.set(number, run)
    try {
      return await Promise.race([this.#ask(context, what, { ...params, contextId, number, stop }), tooLong])
    } finally {
      clearTimeout(run.timer)
      this.#runs.delete(number)
    }
  }

  /** Something begins to run in a document. Its scripts from Page.addScriptToEvaluateOnNewDocument nobody has asked for one by one, so they go by
   * the number of the document. */
  #begins(number, context) {
    const page = pageOf(context)
    if (number === undefined) this.#runs.set(page, { context, page })
    const run = this.#runs.get(number ?? page)
    if (run?.page !== page) return
    run.isRunning = true
    // A page that was busy hears of the press only now, and it counts from now on.
    if (run.userGesture) this.session.part('hands').press()
    if (run.timeout !== undefined) run.timer = setTimeout(() => this.#stop(run), run.timeout)
  }
  #ran(number, context) {
    const page = pageOf(context)
    const run = this.#runs.get(number ?? page)
    if (run?.page !== page) return
    run.isRunning = false
    clearTimeout(run.timer)
    if (number === undefined) this.#runs.delete(page)
  }

  /** Ends a script, and answers for it at once. The engine can end only what runs in the process of the page itself, and nothing in a world of
   * its own (HangMonitorChild::InterruptCallback). There the extension has its answer, but the script goes on until it ends by itself. */
  #stop(run) {
    run.end?.()
    const { session } = this
    const { browser, top } = session
    const isNear = run.context.currentWindowGlobal?.osPid === top?.currentWindowGlobal?.osPid
    if (!run.isRunning || pageOf(run.context) !== run.page || !isNear || !browser) return
    run.isRunning = false
    const epoch = run.stop ?? browser.webNavigation.maybeCancelContentJSExecution(NAVIGATE_URL, { uri: HERE })
    browser.frameLoader?.remoteTab?.maybeCancelContentJSExecution(NAVIGATE_URL, { uri: ELSEWHERE, epoch })
    // If it has just ended by itself, the wish would wait for the next long script of the page.
    if (!run.stop) session.inside(run.context)?.sendAsyncMessage('scripts.goOn', epoch)
  }
  #stopAll() {
    for (const run of this.#runs.values()) if (run.isRunning) this.#stop(run)
  }
}
