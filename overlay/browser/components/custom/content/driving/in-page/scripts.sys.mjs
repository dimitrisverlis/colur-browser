/* Scripts of an extension in a document (driving/scripts.sys.mjs is the other half). They run in a world: that of the page itself, or one of
 * their own, which has the same document but sees no name of the page, and of which the page sees nothing.
 * No script here has more rights than the page. No text is ever put together with a name that the page can change, and a function is called by
 * the engine's Debugger and not by its own `apply`, because a page can put something else in the place of that. */

import { isOpen } from '../closed.sys.mjs'
import { refuse } from '../errors.sys.mjs'
import { consoleCode } from './console-mode.sys.mjs'
import { follow, uncaught } from './console.sys.mjs'
import {
  CALLING, NOWHERE, chainOf, framesOf, headOf, isError, isObject, isProxy, keysOf, nameOfKey, newTools, remoteOf, thrownOf,
} from './values.sys.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { WebstoreScripts: 'resource://custom/webstore-scripts.sys.mjs' })

/* ---- Worlds */

/** The process of the page gives the numbers of the worlds. So none comes twice in a tab, and all of them are whole numbers below 2^31. */
const FIRST = (Services.appinfo.uniqueProcessID % 32_768) * 65_536
const numbers = new Set()
let last = 0
function newNumber() {
  do last = (last % 65_535) + 1
  while (numbers.has(FIRST + last))
  numbers.add(FIRST + last)
  return FIRST + last
}

/** In Chrome `window` is the global of a world of its own. Here the page's window stands behind it, so what a script gives to its global (var,
 * function, globalThis.x) is not on `window`. The function that comes out of this puts it there, for this world alone. */
const JOIN = `(() => {
  const { defineProperty, getOwnPropertyNames } = Object
  const known = new Set(getOwnPropertyNames(globalThis))
  return () => {
    for (const name of getOwnPropertyNames(globalThis)) {
      if (known.has(name)) continue
      known.add(name)
      try {
        defineProperty(window, name, { get: () => globalThis[name], set(value) { globalThis[name] = value }, configurable: true, enumerable: true })
      } catch {}
    }
  }
})()`

class World {
  /** What the console has declared here. It may say so again (console-mode.sys.mjs). */
  declared = new Set()
  #held = new Map()
  #last = 0
  #join = null
  #tools

  constructor(tools, window, { isOwn, name, focus }) {
    this.#tools = tools
    Object.assign(this, { contextId: newNumber(), isOwn, name })
    // The page's own ones would give lists of bytes that a script beside it may not read.
    const wantGlobalProperties = ['TextDecoder', 'TextEncoder']
    const wants = { wantComponents: false, wantExportHelpers: true, wantGlobalProperties, wantXrays: true }
    // With the window alone as its owner, instead of this list, the page could climb into it from any object that it gets.
    this.global = isOwn ? new Cu.Sandbox([window], { sandboxPrototype: window, sameZoneAs: window, ...wants }) : window
    this.ref = tools.makeGlobalObjectReference(this.global)
    // Otherwise the engine writes down only for the first fifty errors of a document where they were.
    tools.enableUnlimitedStacksCapturing(this.ref)
    if (!isOwn) return
    this.#join = this.run(JOIN).return
    // What scripts beside a page find in Chrome.
    lazy.WebstoreScripts.world(this.global, { ...focus, window })
  }

  /** After this none of the scripts in a world of its own can do anything any more, also not when an event comes. A function that was put into the
   * page can stay there and still lead here. So nothing may be left here that keeps the page. */
  end() {
    numbers.delete(this.contextId)
    this.#held.clear()
    if (this.isOwn) Cu.nukeSandbox(this.global)
    else this.#tools.disableUnlimitedStacksCapturing(this.ref)
    this.#join = this.#tools = this.global = this.ref = null
  }

  /** Runs a text at the top of this world. Gives back { return }, or { throw, stack }, or null when somebody has ended it. */
  run(code, { mayUseEval = true, url = NOWHERE } = {}) {
    const end = this.ref.executeInGlobal(code, { url, bypassCSP: mayUseEval, hideFromDebugger: true })
    this.#join?.apply(undefined, [])
    return end
  }

  /** What `this` is at the top of a script. */
  get self() {
    return this.run('this').return
  }

  /** Calls a function. A page can forbid eval, and only a text may be free of that, together with all that it calls. So a text of ours calls it,
   * with a name that nobody else sees. */
  call(called, self, given, { mayUseEval = true } = {}) {
    let end = null
    const go = this.refTo(Cu.exportFunction(() => void (end = called.apply(self, given)), this.global))
    const how = { url: NOWHERE, lineNumber: CALLING, bypassCSP: mayUseEval, hideFromDebugger: true, useInnerBindings: true }
    this.ref.executeInGlobalWithBindings('__go()', { __go: go }, how)
    this.#join?.apply(undefined, [])
    return end
  }

  /** Something of ours, such as a node or a copy, as the scripts of this world see it. */
  refTo = raw => this.ref.makeDebuggeeValue(raw)
  copyIn = value => (value !== null && typeof value === 'object' ? this.refTo(Cu.cloneInto(value, this.global)) : value)

  /* What the extension still has in its hand: number → { value, group } */

  hold(value, group) {
    const objectId = `${this.contextId}.${++this.#last}`
    this.#held.set(objectId, { value, group })
    return objectId
  }
  find = objectId => this.#held.get(objectId) ?? refuse('Could not find object with given id')
  letGo(isMeant) {
    for (const [objectId, one] of this.#held) if (isMeant(objectId, one)) this.#held.delete(objectId)
  }
  /** All of a group but the newest. */
  letGoOld(group, most) {
    const all = [...this.#held].filter(([, one]) => one.group === group)
    for (const [objectId] of all.slice(0, -most)) this.#held.delete(objectId)
  }
}

/* ---- The end of a document */

/** Every world keeps its document alive, so a document that goes has to let go of its worlds. By the number of the document. */
const documents = new Map()
const GONE = 'inner-window-destroyed'
const watch = { observe: subject => documents.get(subject.QueryInterface(Ci.nsISupportsPRUint64).data)?.end() }

/* ---- What a page can say without end */

/** The main process also draws our window, and pages can speak much faster than it hears. So only so many calls and lines are on their way to it
 * at once, from all documents of this process together, and the others wait here. A long text takes the room of several. */
const ROOM = 500
const LETTERS = 10_000
/** Of a console nobody needs more than the engine itself keeps. */
const LINES = 1000
let room = ROOM
/** What has no room yet. */
const late = { calls: [], lines: [] }

async function send({ scripts, what, data }) {
  const size = 1 + JSON.stringify(data).length / LETTERS
  room -= size
  try {
    // The answer says only that somebody has heard it.
    await scripts.actor.sendQuery(`scripts.${what}`, data)
  } catch {
    // The document has gone, and with it everybody who wanted to hear that.
  }
  room += size
  sendLate()
}
function sendLate() {
  while (room > 0) {
    // An extension waits for the calls.
    const next = late.calls.shift() ?? late.lines.shift()
    if (!next) return
    send(next)
  }
}

/* ---- What comes out of a script */

/** A script can say where it seems to come from. The last word counts, as in V8. */
const addressOf = code => [...code.matchAll(/\/\/[#@]\s*sourceURL=\s*(\S+)\s*$/gm)].at(-1)?.[1] ?? NOWHERE

/** The answer to a script: what it gave, or what went wrong. */
function answerOf(world, end, { generatePreview, objectGroup: group, replMode, returnByValue, serializationOptions }) {
  if (!end) refuse('Execution was terminated')
  const as = returnByValue || serializationOptions?.serialization === 'json' ? 'data' : generatePreview ? 'preview' : 'handle'
  if ('return' in end) return { result: remoteOf(world, end.return, { as, group }) }
  const { code, inPromise, stack, throw: thrown } = end
  const text = inPromise && !replMode ? `Uncaught (in promise)${isError(thrown) ? ` ${headOf(thrown)}` : ''}` : 'Uncaught'
  const answer = thrownOf(world, thrown, { code, group, inPromise, stack, text })
  return inPromise ? { ...answer, result: remoteOf(world, thrown, { as, group }) } : answer
}

export default class Scripts {
  static hears = ['DOMWindowCreated', 'DOMDocElementInserted', 'DOMContentLoaded']

  worlds = new Map()
  /** The world in which something of the extension runs at this moment. */
  running = null
  #tools = newTools()
  /** For everybody who waits for a promise of the page: what ends that. */
  #waiting = new Set()
  /** The document that has begun here. And the one that was looked at last, with what came out of that. */
  #begun = null
  #seen = null
  #isFree = false
  /** What ends the listening to the console. What it said before this time is forgotten. */
  #unfollow = null
  #since = 0

  constructor(actor) {
    this.actor = actor
    this.page = actor.manager.innerWindowId
    if (!documents.size) Services.obs.addObserver(watch, GONE)
    documents.set(this.page, this)
  }

  end() {
    if (!documents.delete(this.page)) return
    if (!documents.size) Services.obs.removeObserver(watch, GONE)
    this.disable()
    for (const kind of ['calls', 'lines']) late[kind] = late[kind].filter(({ scripts }) => scripts !== this)
    // The page has the promise in its hand, and through it whoever waits. As long as somebody does, it could not go.
    this.#waiting.forEach(leave => leave())
    for (const world of this.worlds.values()) world.end()
    this.worlds.clear()
    this.#tools = null
  }

  #tell(what, data) {
    try {
      this.actor.sendAsyncMessage(`scripts.${what}`, data)
    } catch (error) {
      // A script can take away the frame in which it runs. Then nobody hears of it any more.
      if (error.name !== 'InvalidStateError') throw error
    }
  }
  /** For what a page can say without end: 'called', 'logged' and 'thrown'. */
  #speak(what, data) {
    const waiting = what === 'called' ? late.calls : late.lines
    waiting.push({ scripts: this, what, data })
    if (late.lines.length > LINES) late.lines.shift()
    sendLate()
  }

  /** What the main process has written down for this part: { isOn, asks, bindings, scripts }. */
  get #notes() {
    return this.actor.notes?.scripts ?? {}
  }

  /** Whether the extension may use this document. The main process looks too, but it hears of a new document only when its first scripts would
   * have run already. */
  get #isOpen() {
    const { doc, notes } = this.actor
    if (this.#seen !== doc) {
      this.#seen = doc
      const policy = WebExtensionPolicy.getByID(notes?.own)
      if (this.#isInClosed) return (this.#isFree = false)
      const page = { documentPrincipal: doc.nodePrincipal, documentURI: doc.documentURIObject }
      this.#isFree = Boolean(policy) && isOpen(asInMain(policy, notes.scripts?.asks), { top: {}, currentWindowGlobal: page })
    }
    return this.#isFree
  }

  /** Whether it stands in a frame of another extension. Whose frame that is this process does not see (frames.sys.mjs). */
  get #isInClosed() {
    const { browsingContext, notes } = this.actor
    for (let at = browsingContext; at; at = at.parent) if (notes?.closed?.includes(at.id)) return true
    return false
  }

  /* ---- The document */

  handleEvent({ type }) {
    const { doc } = this.actor
    if (!this.#isOpen) return
    if (type === 'DOMContentLoaded') return void this.#tell('read')
    // Every frame and every new tab begins with an empty page that nobody wanted. If it stays it is told again, with its first element. If
    // another one of the same website follows in the frame, it takes over the window with everything in it.
    if (this.#begun === doc || (type === 'DOMWindowCreated' && doc.isInitialDocument)) return
    this.#begun = doc
    this.#begin()
  }

  /** This is before the first script of the page. */
  #begin() {
    const { isOn, scripts = [] } = this.#notes
    // Somebody can have said something already in the empty page before it.
    if (isOn) for (const [what, line] of this.enable()) this.#speak(what, line)
    this.#ofPage()
    if (scripts.length) this.#limit({}, () => scripts.forEach(script => this.runNow(script)))
  }

  /** The only place where a world is made, and without one nothing can run. */
  #make(name, isOwn) {
    if (!this.#isOpen) refuse('Cannot find default execution context')
    const { actor } = this
    const isFeigned = () => Boolean(actor.notes?.focus)
    const focus = { isFeigned, moved: () => isFeigned() && actor.part('focus').sync() }
    const world = new World(this.#tools, actor.doc.defaultView, { isOwn, name, focus })
    this.worlds.set(world.contextId, world)
    this.#tell('made', { contextId: world.contextId, name, isOwn })
    for (const binding of this.#notes.bindings ?? []) if ([undefined, name].includes(binding.worldName)) this.#put(world, binding.name)
    return world
  }
  #find = isMeant => [...this.worlds.values()].find(isMeant)
  #ofPage() {
    return this.#find(({ isOwn }) => !isOwn) ?? this.#make('', false)
  }
  /** Of one name there is only one, but without a name each is a new one. */
  #own(name) {
    // In every document the world of the page is the first.
    this.#ofPage()
    return (name && this.#find(world => world.isOwn && world.name === name)) || this.#make(name ?? '', true)
  }

  /* ---- For the other parts */

  /** The number of the page's own world. */
  get main() {
    return this.#ofPage().contextId
  }
  /** { ref, global, name, contextId }, where `ref` is the Debugger.Object of its global. */
  worldOf = contextId => (contextId === undefined ? this.#ofPage() : (this.worlds.get(contextId) ?? refuse('Cannot find context with specified id')))
  #worldWith = objectId => this.worldOf(Number.parseInt(objectId, 10))
  /** Any value or node, with a handle for the extension. */
  remote(value, contextId, group) {
    const world = this.worldOf(contextId)
    return remoteOf(world, world.refTo(value), { group })
  }
  /** The value itself, as the page's own world sees it. */
  objectOf(objectId) {
    const { value } = this.#worldWith(objectId).find(objectId)
    return isObject(value) ? Cu.unwaiveXrays(value.unsafeDereference()) : value
  }

  /** The world to which these values belong, as far as that can be seen. The world of the page may not even look at an object of another one. */
  worldFor(...values) {
    for (const value of values) {
      if (value === null || !['function', 'object'].includes(typeof value)) continue
      const global = Cu.getGlobalForObject(value)
      const own = this.#find(world => world.isOwn && world.global === global)
      if (own) return own
    }
    return this.#ofPage()
  }

  /* ---- The console */

  /** From now on it is heard. Gives back what was said before: [['logged' or 'thrown', what], …]. */
  enable() {
    this.#ofPage()
    if (this.#unfollow) return []
    const { past, end } = follow(this, (what, line) => this.#speak(what, line))
    this.#unfollow = end
    return past.filter(([, { timestamp }]) => timestamp >= this.#since)
  }
  disable() {
    this.#unfollow?.()
    this.#unfollow = null
    for (const world of this.worlds.values()) world.letGo(() => true)
  }
  /** A page can speak forever, and everything that it names would stay in the memory. */
  letGoOld(group, most) {
    for (const world of this.worlds.values()) world.letGoOld(group, most)
  }
  /** Nobody wants to hear again what was said until now. */
  discard() {
    this.#since = Date.now()
  }

  /* ---- Worlds, scripts and functions that the extension puts in */

  makeWorld({ name }) {
    return { executionContextId: this.#own(name).contextId }
  }

  /** For a script that runs in every new document. Nobody waits for what it gives, and what goes wrong in it is an error like all others. */
  runNow({ source, worldName }) {
    const world = worldName ? this.#own(worldName) : this.#ofPage()
    const end = this.#inside(world, () => world.run(source, { url: addressOf(source) }))
    if (end && 'throw' in end && this.#unfollow) this.#speak('thrown', uncaught(this, world, end, source))
  }

  /** A function under this name, which tells the extension its one text. It is a plain property, as in Chrome: the page can put something else
   * there, and every script of the page can call it. */
  #put(world, name) {
    const call = Cu.exportFunction((...given) => {
      // It stays in the page when the extension has gone.
      if (!this.worlds.has(world.contextId)) return
      // Whoever calls sees an error of its own world, never one of ours.
      if (given.length !== 1 || typeof given[0] !== 'string') throw new world.global.Error('Invalid arguments: should be exactly one string.')
      this.#speak('called', { name, payload: given[0], executionContextId: world.contextId })
    }, world.global)
    try {
      Cu.waiveXrays(world.global)[name] = call
    } catch {
      // The page has something there that cannot be changed.
    }
  }
  bind({ contextId, name, worldName }) {
    if (contextId !== undefined) return this.#put(this.worldOf(contextId), name)
    this.#ofPage()
    for (const world of this.worlds.values()) if (worldName === undefined || worldName === world.name) this.#put(world, name)
  }

  /* ---- Running */

  #inside(world, work) {
    const before = this.running
    this.running = world
    try {
      return work()
    } finally {
      this.running = before
    }
  }

  /** Does what can take as long as it wants. The main process hears when it begins and when it is over, because it may have to end it. It is not
   * over before everything has run that waits for nothing else, such as what stands behind `await 1`. */
  #limit({ number, stop }, work) {
    this.#tell('begins', number)
    try {
      return work()
    } finally {
      // This comes at the end of what the thread does now, and before anything else.
      Services.tm.dispatchDirectTaskToCurrentThread(() => {
        if (stop) this.goOn(stop)
        this.#tell('ran', number)
      })
    }
  }
  /** A stop that comes too late would wait for the next long script of the page. So its number is used up. */
  goOn(stop) {
    this.actor.docShell?.setCancelContentJSEpoch(stop)
  }

  /** Waits as `await` does, also for what only has a `then`. The page does not notice it, whatever it has made of its promises. */
  async #settle(world, value) {
    if (!isObject(value)) return { return: value }
    const promise = value.isPromise ? value : world.run('(async value => value)').return.apply(undefined, [value]).return
    const { promise: left, resolve: leave } = Promise.withResolvers()
    this.#waiting.add(leave)
    try {
      await Promise.race([promise.unsafeDereference(), left])
    } catch {
      // Why it has failed stands in the promise.
    } finally {
      this.#waiting.delete(leave)
    }
    const { promiseState } = promise
    if (promiseState === 'pending') refuse('Execution context was destroyed.')
    if (promiseState === 'fulfilled') return { return: promise.promiseValue }
    return { throw: promise.promiseReason, stack: promise.promiseResolutionSite ?? promise.promiseAllocationSite, inPromise: true }
  }

  /** Runs something and makes the answer. */
  async #run(world, { number, stop, ...how }, work) {
    const { awaitPromise, replMode } = how
    let end
    const runs = () => {
      end = work()
      const isWaiting = end && 'return' in end && (end.isAsync || (awaitPromise && !replMode))
      return isWaiting ? null : answerOf(world, end, how)
    }
    const answer = this.#limit({ number, stop }, () => this.#inside(world, runs))
    if (answer) return answer
    const { isAsync } = end
    end = await this.#settle(world, end.return)
    if (isAsync && isObject(end.return)) end = { return: end.return.getOwnPropertyDescriptor('value')?.value }
    return answerOf(world, end, how)
  }

  evaluate({ contextId, expression, allowUnsafeEvalBlockedByCSP: mayUseEval = true, throwOnSideEffect, userGesture, ...how }) {
    const world = this.worldOf(contextId)
    if (throwOnSideEffect) return this.#refuseEffects(world, how)
    if (userGesture) this.actor.doc.notifyUserGestureActivation()
    const { code, isAsync, names } = how.replMode ? consoleCode(expression) : { code: expression, names: [] }
    const where = { url: addressOf(expression), mayUseEval }
    return this.#run(world, how, () => {
      const fresh = names.filter(name => !world.declared.has(name))
      // The engine refuses here what the page has declared itself, as Chrome does.
      const declared = fresh.length ? world.run(`let ${fresh.join(',')}`, where) : { return: undefined }
      if (!declared || 'throw' in declared) return declared
      fresh.forEach(name => world.declared.add(name))
      let end = world.run(code, where)
      if (isAsync && end && 'return' in end) end = world.call(end.return, undefined, [world.self], where)
      if (!end) return end
      // In console mode an error counts as a promise that ended with it. But a script with a mistake in its text did not even begin.
      return 'throw' in end ? { ...end, code, inPromise: Boolean(how.replMode) && framesOf(end.stack).length > 0 } : { ...end, isAsync }
    })
  }

  /** For whoever wants a script only if it changes nothing. The engine cannot promise that, and Chrome too refuses whatever is not certain. */
  #refuseEffects(world, how) {
    const error = world.refTo(Cu.cloneInto(new EvalError('Possible side-effect in debug-evaluate'), world.global))
    const { exceptionDetails, result } = thrownOf(world, error, { group: how.objectGroup })
    return { result, exceptionDetails: { ...exceptionDetails, lineNumber: -1, columnNumber: -1 } }
  }

  #argument(world, { objectId, unserializableValue: words, value }) {
    if (objectId !== undefined) {
      if (Number.parseInt(objectId, 10) !== world.contextId) refuse('Argument should belong to the same JavaScript world as target object')
      return world.find(objectId).value
    }
    if (words === undefined) return world.copyIn(value)
    if (/^(NaN|-?Infinity|-0)$/.test(words)) return Number(words)
    return /^-?\d+n$/.test(words) ? BigInt(words.slice(0, -1)) : refuse("Couldn't parse value object in call argument")
  }

  callFunctionOn({ contextId, objectId, functionDeclaration, arguments: given = [], throwOnSideEffect, userGesture, ...how }) {
    const world = this.worldOf(contextId)
    if (throwOnSideEffect) return this.#refuseEffects(world, how)
    const self = objectId === undefined ? world.self : world.find(objectId).value
    const handed = given.map(one => this.#argument(world, one))
    if (userGesture) this.actor.doc.notifyUserGestureActivation()
    // It may end with a comment.
    const code = `(${functionDeclaration}\n)`
    const made = world.run(code, { url: addressOf(functionDeclaration) })
    if (!made || 'throw' in made) return answerOf(world, made && { ...made, code }, {})
    if (!isObject(made.return) || !made.return.callable) refuse('Given expression does not evaluate to a function')
    return this.#run(world, how, () => world.call(made.return, self, handed))
  }

  async awaitPromise({ objectId, ...how }) {
    const world = this.#worldWith(objectId)
    const { value } = world.find(objectId)
    if (!value.isPromise) refuse('Could not find promise with given id')
    return answerOf(world, await this.#settle(world, value), how)
  }

  /* ---- Objects that the extension has in its hand */

  release({ objectId }) {
    const world = this.#worldWith(objectId)
    world.find(objectId)
    world.letGo(one => one === objectId)
  }
  releaseGroup({ objectGroup }) {
    for (const world of this.worlds.values()) world.letGo((_, { group }) => group === objectGroup)
  }

  /** What is declared with let, const or class. The engine tells this only to somebody who watches the scripts there, so that happens for a
   * moment. */
  names({ contextId }) {
    const watcher = newTools()
    try {
      return { names: watcher.addDebuggee(this.worldOf(contextId).global).asEnvironment().names() }
    } finally {
      watcher.removeAllDebuggees()
    }
  }

  properties({ objectId, accessorPropertiesOnly, generatePreview, nonIndexedPropertiesOnly, ownProperties }) {
    const world = this.#worldWith(objectId)
    const { value: object, group } = world.find(objectId)
    if (!isObject(object)) refuse('Value with given id is not an object')
    const show = value => remoteOf(world, value, { as: generatePreview ? 'preview' : 'handle', group })
    const seen = new Set()
    const result = []
    for (const at of chainOf(object)) {
      if (ownProperties && at !== object) break
      for (const key of keysOf(at)) {
        if (seen.has(key) || (nonIndexedPropertiesOnly && /^\d+$/.test(nameOfKey(key)))) continue
        seen.add(key)
        const found = at.getOwnPropertyDescriptor(key)
        if (!found || (accessorPropertiesOnly && 'value' in found)) continue
        const { configurable, enumerable } = found
        const symbol = typeof key === 'symbol' ? { symbol: show(key) } : {}
        result.push({ name: nameOfKey(key), ...contentOf(object, key, found, show), configurable, enumerable, isOwn: at === object, ...symbol })
      }
    }
    const inside = accessorPropertiesOnly || isProxy(object) ? [] : insideOf(object).map(([name, value]) => ({ name, value: show(value) }))
    return { result, ...(inside.length ? { internalProperties: inside } : {}) }
  }
}

/** What stands under a name of an object. What only the engine's own code gives (innerHTML, value) is read at once, as in Chrome. */
function contentOf(object, key, { get, set, value, writable }, show) {
  if (writable !== undefined) return { value: show(value), writable }
  if (isObject(get) && get.isNativeGetterWithJitInfo() && key !== '__proto__') {
    const end = get.apply(object, [])
    if (end && 'return' in end) return { value: show(end.return), writable: false }
  }
  return { get: show(get), set: show(set) }
}

/** What Chrome tells of the inside of an object. */
function insideOf(object) {
  const inside = object.proto ? [['[[Prototype]]', object.proto]] : []
  if (!object.isPromise) return inside
  const { promiseState } = object
  const result = { fulfilled: () => object.promiseValue, rejected: () => object.promiseReason }[promiseState]?.()
  return [...inside, ['[[PromiseState]]', promiseState], ['[[PromiseResult]]', result]]
}

/** An extension as closed.sys.mjs wants to see it. What its manifest asks for is not at hand in this process, so the main process writes it down. */
const asInMain = (policy, asks = []) => ({
  extension: { manifest: { webstore: { host_permissions: asks } } },
  get fileSchemeAllowed() {
    return policy.fileSchemeAllowed
  },
  canAccessURI: uri => policy.canAccessURI(uri),
  checkGuarded: uri => policy.checkGuarded(uri),
  quarantinedFromURI: uri => policy.quarantinedFromURI(uri),
})
