/* What a value of a page is in the words of Chrome's protocol (Runtime.RemoteObject), and what went wrong there (ExceptionDetails). It is all
 * read through the engine's Debugger, so no script of the page runs on the way and the page cannot lie about it. Only for a value that is
 * wanted as plain data its getters run, as in Chrome, with the rights of the page.
 * A world is a place for scripts in a document (scripts.sys.mjs). It keeps what an extension still has in its hand. */

import { addDebuggerToGlobal } from 'resource://gre/modules/jsdebugger.sys.mjs'
import { refuse } from '../errors.sys.mjs'

if (!globalThis.Debugger) addDebuggerToGlobal(globalThis)
// Another module of ours can put a second one in its place, and the objects of one are strangers to the other.
const { Debugger } = globalThis
/** Each document needs one of its own. As long as one lives it can keep a page that is long gone: the window of the tab is the same object on
 * every page, and what the Debugger has noted about it belongs to the first one. */
export const newTools = () => new Debugger()
/** Everything that is no plain value comes from the Debugger as one of these. */
export const isObject = value => value instanceof Debugger.Object

/** Where a script stands that has no address. The page reads this in Error.stack, as in Chrome. The extension gets an empty text. */
export const NOWHERE = '<anonymous>'
/** For what an extension puts into a page by other ways the engine has a name of its own (ExtensionContent.sys.mjs). */
const isNowhere = address => address === NOWHERE || address === '<anonymous code>'
export const addressFor = address => (isNowhere(address) ? '' : address)
/** The line of the small script that only calls a function for an extension (scripts.sys.mjs). No other script begins there. */
export const CALLING = 0

/* ---- Looking at an object without touching it */

const quietly = look => {
  try {
    return look()
  } catch {
    // Some objects of other websites may not even be looked at.
    return undefined
  }
}
const ownOf = (object, name) => quietly(() => object.getOwnPropertyDescriptor(name))
/** Also of one that was made in another window of the page. Of that the Debugger sees only the wrapper around it. */
export const isProxy = object => object.isProxy || Boolean(quietly(() => Cu.isProxy(object.unsafeDereference())))

/** An object and what it inherits from. It ends at a proxy, because that would ask the page, and in front of a chain without end. */
export function* chainOf(object) {
  for (let at = object, left = 100; at && !isProxy(at) && left; left--) {
    yield at
    const here = at
    at = quietly(() => here.proto)
  }
}

/** What stands under this name if it is plain data. */
function dataOf(object, name) {
  for (const at of chainOf(object)) {
    const found = ownOf(at, name)
    if (found) return found.value
  }
  return undefined
}

/** Chrome has other names for these. The list has no parent, because a page can call a class "constructor". */
const CLASSES = {
  __proto__: null,
  BoundFunctionObject: 'Function',
  CSSStyleProperties: 'CSSStyleDeclaration',
  'Intl.NumberFormat': 'NumberFormat',
  'Map Iterator': 'MapIterator',
  'Set Iterator': 'SetIterator',
}

/** The name of the class of an object, found in the same way as in V8 (JSReceiver::GetConstructorName). */
function classOf(object) {
  if (isProxy(object)) return object.callable ? 'Function' : 'Object'
  const kind = CLASSES[object.class] ?? object.class
  for (const at of chainOf(object)) {
    const tag = ownOf(at, Symbol.toStringTag)?.value
    if (typeof tag === 'string') return CLASSES[tag] ?? (/^(Async)?Generator$/.test(tag) ? kind : tag)
    const maker = ownOf(at, 'constructor')?.value
    const name = isObject(maker) && maker.callable && !isProxy(maker) ? dataOf(maker, 'name') : ''
    if (typeof name === 'string' && name && name !== 'Object') return name
  }
  return kind
}

/* ---- What an object is called */

function textOfNode(node) {
  if (node.nodeType === node.DOCUMENT_TYPE_NODE) return `<!DOCTYPE ${node.nodeName}>`
  if (node.nodeType !== node.ELEMENT_NODE) return node.nodeName
  const { classList, id, localName, prefix } = node
  return (prefix ? `${prefix}:` : '') + localName + (id ? `#${id}` : '') + [...classList].map(one => `.${one}`).join('')
}

const NATIVE = '{ [native code] }'
function textOfFunction(object) {
  if (isProxy(object) || object.isBoundFunction) return `function () ${NATIVE}`
  const text = quietly(() => Function.prototype.toString.call(Cu.waiveXrays(object.unsafeDereference())))
  return text?.replace(/\{\s*\[native code\]\s*\}$/, NATIVE) ?? `function () ${NATIVE}`
}

const wordAt = (code, { errorColumnNumber: column, errorLineNumber: line }) =>
  /^[\w$]*/.exec(code.split(/\r\n|[\n\r\u2028\u2029]/)[line - 1]?.slice(column - 1) ?? '')[0]
/** Sentences of V8 that extensions look for. `code` is the text with the mistake in it. */
const WORDS = {
  JSMSG_AWAIT_OUTSIDE_ASYNC_OR_MODULE: () => 'await is only valid in async functions and the top level bodies of modules',
  JSMSG_BAD_RETURN_OR_YIELD: () => 'Illegal return statement',
  JSMSG_LABEL_NOT_FOUND: (_, error, code = '') => `Undefined label '${wordAt(code, error)}'`,
  JSMSG_REDECLARED_VAR: words => `Identifier '${/(\S+)$/.exec(words)?.[1]}' has already been declared`,
}
const stackOf = Object.getOwnPropertyDescriptor(Error.prototype, 'stack').get

/** The frames that are ours stand around those of the page, because it is all one stack. */
const isOurs = (source, line) => /^(self-hosted$|\[|chrome:|resource:)/.test(source) || (source === NOWHERE && line === CALLING)
/** No more than V8 writes down. */
const [LINES, FRAMES] = [10, 200]

/** "add@http://a.b/c.js:1:2" as V8 writes it: "    at add (http://a.b/c.js:1:2)". What an error of the class `maker` does while it is made V8 leaves
 * out. */
function placesOf(stack, maker) {
  const places = []
  for (const line of stack.split('\n')) {
    const [, words, address, row, column] = /^([^@]*)@(.*):(\d+):(\d+)$/.exec(line) ?? []
    if (!address || isOurs(address, Number(row))) continue
    // In front of a star stands what the function has waited for.
    const name = words.slice(words.lastIndexOf('*') + 1)
    const place = `${addressFor(address) || NOWHERE}:${row}:${column}`
    places.push({ name, text: `\n    at ${name ? `${name} (${place})` : place}` })
  }
  const first = places.findIndex(({ name }) => name === maker) + 1
  return places.slice(first, first + LINES).map(({ text }) => text).join('')
}

/** The two parts of the text of an error: what is wrong, and where it was made. */
function textOfError(object, code) {
  const raw = object.unsafeDereference()
  const maker = classOf(object)
  const whole = (name, words, stack = '') => ({ head: name + (words ? `: ${words}` : ''), places: placesOf(stack, maker) })
  if (DOMException.isInstance(raw)) return whole(raw.name, raw.message, raw.stack)
  const said = dataOf(object, 'name')
  const words = dataOf(object, 'message')
  return whole(
    typeof said === 'string' && said && said !== 'Error' ? said : maker,
    typeof words === 'string' ? (WORDS[object.errorMessageName]?.(words, object, code) ?? words) : '',
    // The engine's own getter knows where the error was made, whatever the page has put over it.
    quietly(() => stackOf.call(raw)),
  )
}
export const isError = value => isObject(value) && (value.isError || value.class === 'DOMException')
export const headOf = error => textOfError(error).head

const LISTS = /^(NodeList|RadioNodeList|DOMTokenList|HTML(All|Options|FormControls)?Collection)$/
const NUMBERS = /^((Big)?(Ui|I)nt\d+(Clamped)?|Float\d+)Array$/
const sizeOf = { Map: Object.getOwnPropertyDescriptor(Map.prototype, 'size').get, Set: Object.getOwnPropertyDescriptor(Set.prototype, 'size').get }
const BYTES = [ArrayBuffer, DataView, globalThis.SharedArrayBuffer].filter(Boolean)
const bytesOf = Object.fromEntries(BYTES.map(({ name, prototype }) => [name, Object.getOwnPropertyDescriptor(prototype, 'byteLength').get]))
const lengthOf = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype), 'length').get

/** The kind of an object and the words for it, as V8 and Blink choose them (ValueMirror::create, valueSubtype). `code` is the text of a script
 * if the object is a mistake in it. Such an error was made nowhere. */
function describe(object, code) {
  const raw = object.unsafeDereference()
  const name = classOf(object)
  const kind = object.class
  const counted = (subtype, count) => ({ subtype, count, description: `${name}(${count})` })
  const named = subtype => ({ subtype, description: name })
  if (isProxy(object)) {
    const target = object.isProxy ? object.proxyTarget : null
    return { subtype: 'proxy', description: target ? `Proxy(${isProxy(target) ? 'Object' : classOf(target)})` : 'Proxy' }
  }
  if (Node.isInstance(raw)) return { subtype: 'node', description: textOfNode(raw) }
  if (LISTS.test(kind)) return counted('array', raw.length)
  if (isError(object)) {
    const { head, places } = textOfError(object, code)
    return { subtype: 'error', description: code === undefined ? head + places : head }
  }
  // What stands inside of these is read by functions of our own from the bare object. So nothing of the page takes part.
  const bare = Cu.waiveXrays(raw)
  if (NUMBERS.test(kind)) return counted('typedarray', lengthOf.call(bare))
  switch (kind) {
    case 'RegExp':
      return { subtype: 'regexp', description: RegExp.prototype.toString.call(raw) }
    case 'Date':
      return { subtype: 'date', description: Date.prototype.toString.call(raw) }
    case 'Map':
    case 'Set':
      return counted(kind.toLowerCase(), sizeOf[kind].call(bare))
    case 'Promise':
    case 'WeakMap':
    case 'WeakSet':
      return named(kind.toLowerCase())
    case 'Map Iterator':
    case 'Set Iterator':
      return named('iterator')
    case 'Generator':
    case 'AsyncGenerator':
      return named('generator')
    case 'ArrayBuffer':
    case 'SharedArrayBuffer':
      return counted('arraybuffer', bytesOf[kind].call(bare))
    case 'DataView':
      return counted('dataview', bytesOf.DataView.call(bare))
    case 'Array':
    case 'Arguments': {
      const length = ownOf(object, 'length')?.value
      return typeof length === 'number' ? counted('array', length) : { description: name }
    }
  }
  return { description: name }
}

/* ---- As plain data */

const NOT_AS_DATA = "Object couldn't be returned by value"
/** So many values at most: a page can hand over objects that make new ones without end. */
const MOST = 5_000_000

/** What V8 makes of a value (toProtocolValue): toJSON is not asked, functions are {}, and what is undefined goes. */
function copyOf(value, depth = 1000, room = { left: MOST }) {
  if (depth <= 0) refuse('Object reference chain is too long')
  if (value === null || value === undefined) return null
  if (typeof value === 'number') return Number.isFinite(value) ? value + 0 : null
  if (typeof value === 'boolean' || typeof value === 'string') return value
  if (!isObject(value)) refuse(NOT_AS_DATA)
  const read = name => {
    const end = value.getProperty(name)
    if (end && 'return' in end) return end.return
    return end ? refuse('Internal error', -32603) : refuse('Execution was terminated')
  }
  const take = count => (room.left -= count) < 0 && refuse(NOT_AS_DATA)
  if (value.class === 'Array' && !isProxy(value)) {
    const { value: length } = value.getOwnPropertyDescriptor('length')
    take(length)
    return Array.from({ length }, (_, at) => copyOf(read(String(at)), depth - 1, room))
  }
  // Chrome leaves out what an object only seems to have: all names of localStorage and dataset, and those of a proxy that are no numbers.
  const isReal = name => (isProxy(value) ? /^\d+$/.test(name) : !/^(DOMStringMap|Storage)$/.test(value.class))
  const copy = {}
  for (const name of quietly(() => value.getOwnPropertyNames()) ?? refuse('Internal error', -32603)) {
    if (!isReal(name) || !ownOf(value, name)?.enumerable) continue
    take(1)
    const one = read(name)
    if (one === undefined) continue
    // Not copy[name] = …, because one of the names can be __proto__.
    Object.defineProperty(copy, name, { value: copyOf(one, depth - 1, room), configurable: true, enumerable: true, writable: true })
  }
  return copy
}

/* ---- A value for an extension */

const shorten = text => (text.length <= 100 ? text : `${text.slice(0, 50)}\u2026${text.slice(-49)}`)

/** A value that is no object. */
function plainOf(value) {
  if (value === null) return { type: 'object', subtype: 'null', value: null }
  const type = typeof value
  if (type === 'bigint') return { type, unserializableValue: `${value}n`, description: shorten(`${value}n`) }
  if (type === 'symbol') return { type, description: `Symbol(${value.description ?? ''})` }
  if (type !== 'number') return { type, ...(value === undefined ? {} : { value }) }
  const description = Object.is(value, -0) ? '-0' : String(value)
  return { type, ...(Number.isFinite(value) && description !== '-0' ? { value } : { unserializableValue: description }), description }
}

/** document.all can be called, and still Chrome takes it for an object. */
const typeOf = object => (object.callable && !isProxy(object) && object.class !== 'HTMLAllCollection' ? 'function' : 'object')

/** What the extension gets for a value. `as` is 'handle': it can go on using the object by its number. 'data': a copy, for returnByValue.
 * 'preview': a handle and the first things in it. `group` is the name of the handles that it lets go of together. */
export function remoteOf(world, value, { as = 'handle', code, group } = {}) {
  if (!isObject(value)) {
    if (typeof value !== 'symbol') return plainOf(value)
    return as === 'data' ? refuse(NOT_AS_DATA) : { ...plainOf(value), objectId: world.hold(value, group) }
  }
  const type = typeOf(value)
  if (as === 'data') return { type, value: copyOf(value) }
  const className = quietly(() => classOf(value)) ?? 'Object'
  const words = (type === 'function' ? { description: textOfFunction(value) } : quietly(() => describe(value, code))) ?? { description: className }
  const { description, subtype } = words
  const preview = as === 'preview' && type === 'object' ? { preview: previewOf(value, words) } : {}
  return { type, ...(subtype ? { subtype } : {}), className, description, objectId: world.hold(value, group), ...preview }
}

/** One line of a preview. */
function partOf(name, found) {
  if (!('value' in found)) return { name, type: 'accessor' }
  const { value } = found
  if (!isObject(value)) {
    const { type, subtype, description, value: plain } = plainOf(value)
    return { name, type, value: shorten(description ?? String(plain)), ...(subtype ? { subtype } : {}) }
  }
  const type = typeOf(value)
  if (type === 'function') return { name, type, value: '' }
  const { subtype, description } = quietly(() => describe(value)) ?? { description: 'Object' }
  return { name, type, value: shorten(description), ...(subtype ? { subtype } : {}) }
}

export const nameOfKey = key => (typeof key === 'symbol' ? `Symbol(${key.description ?? ''})` : key)
export const keysOf = object => quietly(() => [...object.getOwnPropertyNames(), ...object.getOwnPropertySymbols()]) ?? []

/** At most five names, or a hundred numbers of a list, each in a few words. */
function previewOf(object, { count = 0, description, subtype }) {
  const properties = []
  const left = { names: 5, numbers: 100 }
  let overflow = false
  // What stands in a proxy of another window nobody can say without asking the page.
  const shown = object.isProxy ? object.proxyTarget : object
  // The engine would write down all names of a long list first.
  const isLong = /array$/.test(subtype) && count > left.numbers
  const keys = isLong ? Array.from({ length: left.numbers + 1 }, (_, at) => String(at)) : shown && !isProxy(shown) ? keysOf(shown) : []
  for (const key of keys) {
    const found = ownOf(shown, key)
    if (!found || key === 'constructor' || (subtype === 'array' && key === 'length')) continue
    if (left[/^\d+$/.test(nameOfKey(key)) ? 'numbers' : 'names']-- <= 0) {
      overflow = true
      break
    }
    properties.push(partOf(nameOfKey(key), found))
  }
  return { type: 'object', ...(subtype ? { subtype } : {}), description, overflow, properties }
}

/* ---- What went wrong */

export function framesOf(stack) {
  const frames = []
  for (let at = stack; at && frames.length < FRAMES; at = at.parent ?? at.asyncParent) {
    if (isOurs(at.source, at.line)) continue
    const place = { url: addressFor(at.source), lineNumber: at.line - 1, columnNumber: at.column - 1 }
    frames.push({ functionName: at.functionDisplayName ?? '', scriptId: String(at.sourceId), ...place })
  }
  return frames
}

/** A mistake in the text of the script itself. Such an error has no frames, and extensions tell by this that the script did not run. One
 * mistake the engine finds only when the script begins, in its first place: a name that is there already. */
function isInText(thrown, [first, ...more]) {
  if (!isObject(thrown) || thrown.class !== 'SyntaxError') return false
  return !first || (thrown.errorMessageName === 'JSMSG_REDECLARED_VAR' && !more.length && !first.lineNumber && !first.columnNumber)
}

let exceptions = 0

/** `inPromise`: nobody threw it, but a promise ended with it. `code`: the text of the script. Gives back both parts of the answer to a script,
 * because the error is its result too. */
export function thrownOf(world, thrown, { code = '', group, inPromise = false, stack, text = 'Uncaught' } = {}) {
  const all = framesOf(stack)
  const isMistake = isInText(thrown, all)
  const frames = isMistake ? [] : all
  const { errorColumnNumber: column = 1, errorLineNumber: line = 1 } = isMistake ? thrown : {}
  const [{ columnNumber, lineNumber, scriptId } = { columnNumber: column - 1, lineNumber: line - 1, scriptId: '0' }] = frames
  const tell = () => remoteOf(world, thrown, { as: isError(thrown) ? 'handle' : 'preview', code: isMistake ? code : undefined, group })
  const exceptionDetails = {
    exceptionId: ++exceptions,
    text,
    lineNumber,
    columnNumber,
    ...(inPromise && !frames.length ? {} : { scriptId }),
    ...(frames.length ? { stackTrace: { callFrames: frames } } : {}),
    exception: tell(),
  }
  return { result: tell(), exceptionDetails }
}
