/* The nodes of a document, for the extension that uses the page (driving/document.sys.mjs): their numbers, where they are, what listens to them,
 * how to find them, and changes to them. The main process gives out the numbers, and says with each question which documents of this process
 * are open to the extension. Nothing here goes into any other. The insides of the browser's own fields and players are never shown either: a
 * handle to one of those would give a page more than it may have. */

import { GONE, refuse } from '../errors.sys.mjs'
import { frameIdOf } from '../ids.sys.mjs'
import { holdLook } from './looks.sys.mjs'
import { placeOf } from './places.sys.mjs'
import { captureSnapshot, describe, htmlOf, inOneList, isContainer } from './snapshot.sys.mjs'
import { attributesOf, frameOf, leaveTree, nodesIn, nodesLike, partOfTree, rootOfTree, shadowOf, shownIn, walk, wholeTree } from './tree.sys.mjs'
import { newTools } from './values.sys.mjs'

const { CDATA_SECTION_NODE, COMMENT_NODE, DOCUMENT_FRAGMENT_NODE, ELEMENT_NODE, PROCESSING_INSTRUCTION_NODE, TEXT_NODE } = Node
const SVG = 'http://www.w3.org/2000/svg'

/** The document in a frame, as long as it lives in this process: its WindowGlobalChild. */
const pageIn = context => context?.currentWindowContext?.windowGlobalChild ?? null

/** A document has given away all of its numbers. The main process asks again and brings more. */
class NoNumbersLeft {
  constructor(page) {
    this.page = page
  }
}

/** -1 means all layers. */
const layersOf = depth => (depth < 0 ? Infinity : depth)

/** Reads HTML without running anything of it. The page has no hand in it, so its rules for such texts (trusted types) do not stop it. What comes
 * out belongs to no page yet: importNode() makes nodes of the page of it. */
const readPage = html => new DOMParser().parseFromString(html, 'text/html')
/** What only exists in a whole document, and how that calls it. Without a parent: in a drawing an element can be called "constructor". */
const WHOLE = { __proto__: null, '#document': 'documentElement', BODY: 'body', HEAD: 'head', HTML: 'documentElement' }
function readPart(html, parent) {
  if (parent?.namespaceURI === SVG && parent.localName !== 'foreignObject') return nodesIn(readPage(`<svg>${html}</svg>`).querySelector('svg'))
  // In a template also a line of a table may stand alone.
  return nodesIn(readPage(`<template>${html}</template>`).querySelector('template').content)
}

/* ---- Places */

const flat = ({ p1, p2, p3, p4 }) => [p1, p2, p3, p4].flatMap(({ x, y }) => [x, y])

/** The box around some boxes. */
function around(quads) {
  const [xs, ys] = [0, 1].map(first => quads.flatMap(quad => quad.filter((_, at) => at % 2 === first)))
  const [left, top, right, bottom] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
  return [left, top, right, top, right, bottom, left, bottom]
}

/** What stands in a line has no box of its own, only those of its parts. Drawings (SVG) call themselves so too, but they have one. */
function isInLine(node) {
  if (node.nodeType !== ELEMENT_NODE || !node.isConnected || node.namespaceURI === SVG) return false
  return ['contents', 'inline'].includes(node.documentGlobal.getComputedStyle(node)?.display)
}

/** Whether nothing of an element can be seen, to the side and downwards, because the boxes around it or the window cut it off. */
function isOutOfSight(element) {
  const { documentGlobal: window } = element
  const { left, top, right, bottom } = element.getBoundingClientRect()
  let [across, down] = [
    [left, right],
    [top, bottom],
  ]
  const cut = ([from, to], first, last) => [Math.max(from, first), Math.min(to, last)]
  const { body, documentElement: all } = element.ownerDocument
  for (let box = element.flattenedTreeParentNode; box; box = box.flattenedTreeParentNode) {
    // What these two cut off, the window cuts off.
    if (box.nodeType !== ELEMENT_NODE || box === body || box === all) continue
    const { overflowX, overflowY } = window.getComputedStyle(box)
    if (overflowX === 'visible' && overflowY === 'visible') continue
    const edge = box.getBoundingClientRect()
    across = cut(across, edge.left, edge.right)
    down = cut(down, edge.top, edge.bottom)
  }
  return [cut(across, 0, window.innerWidth), cut(down, 0, window.innerHeight)].map(([from, to]) => from >= to)
}

/* ---- Listeners */

/** What lies behind a proxy or a bound function. Nothing of the page runs for that. */
function behind(one) {
  while (one?.isProxy || one?.isBoundFunction) one = one.isProxy ? one.proxyTarget : one.boundTargetFunction
  return one
}

/** The function that hears the events. An object often has it from its class. */
function hearerOf(listener) {
  if (listener.callable) return behind(listener)
  for (let one = behind(listener); one; one = behind(one.proto)) {
    const found = one.getOwnPropertyDescriptor('handleEvent')
    // What a getter gives only the page knows.
    if (found) return behind(found.get ?? found.value)
  }
  return null
}

/** Where the function of a listener was written, or nothing when it hears nothing. */
function originOf(tools, listener) {
  try {
    const hearer = hearerOf(tools.addDebuggee(Cu.getGlobalForObject(listener)).makeDebuggeeValue(listener))
    if (!hearer?.callable) return null
    // What stands in an attribute (onclick) has no line.
    const { source, startColumn = 1, startLine = 1 } = hearer.script ?? {}
    return { scriptId: String(source?.id ?? 0), lineNumber: Math.max(0, startLine - 1), columnNumber: Math.max(0, startColumn - 1) }
  } catch {
    // The window of another website, for example. It hears nothing either.
    return null
  }
}
function originsOf(listeners) {
  const tools = newTools()
  try {
    return listeners.map(one => originOf(tools, one))
  } finally {
    // The engine only tells it of pages that somebody is looking into, and these are slower meanwhile.
    tools.removeAllDebuggees()
  }
}

export default class Document {
  /** Numbers do not keep nodes alive. */
  #numbers = new WeakMap()
  #nodes = new Map()
  /** Those that this document may still give away: { first, end }. */
  #range = {}
  #next = 0
  #over = new AbortController()
  /** What CSS.forcePseudoState holds: the number of an element → what ends it there. */
  #held = new Map()

  constructor(actor) {
    this.actor = actor
  }

  end() {
    this.#over.abort()
    this.letGo()
    leaveTree(this.page)
    this.#numbers = new WeakMap()
    this.#nodes.clear()
  }

  /** The number of its window, and of the document in it. */
  get page() {
    return this.actor.manager.innerWindowId
  }
  get document() {
    return this.actor.doc
  }
  get window() {
    return this.actor.contentWindow
  }

  /** Every question of the main process comes here. `open` are the documents that may be looked into: [window, first number, end]. */
  async answer({ what, params, open, withBlanks }) {
    if (!this.window) refuse(GONE)
    const how = { ...params, open: new Map(open.map(([page, first, end]) => [page, { first, end }])), withBlanks }
    this.#take(how.open.get(this.page))
    try {
      return { answer: await this[what](how) }
    } catch (error) {
      if (error instanceof NoNumbersLeft) return { full: error.page }
      throw error
    }
  }

  /* ---- Numbers */

  #take(range) {
    if (!range || range.first === this.#range.first) return
    this.#range = range
    this.#next = range.first
    for (const [number, node] of this.#nodes) if (!node.get()) this.#nodes.delete(number)
  }

  /** The number of a node of this document. It stays the same as long as the node lives. */
  numberOf(node) {
    const known = this.#numbers.get(node)
    if (known) return known
    if (!this.#next || this.#next === this.#range.end) throw new NoNumbersLeft(this.page)
    const number = this.#next++
    this.#numbers.set(node, number)
    this.#nodes.set(number, Cu.getWeakReference(node))
    return number
  }

  /** For other parts, when a node needs a number although nobody has asked. */
  async numberFor(node) {
    const half = this.#halfOf(node)
    try {
      return half.numberOf(node)
    } catch (error) {
      if (!(error instanceof NoNumbersLeft)) throw error
      const [first, end] = (await half.actor.sendQuery('document.numbers')) ?? []
      if (!first) return undefined
      half.#take({ first, end })
      return half.numberOf(node)
    }
  }

  /** The node that a command names. */
  nodeOf({ nodeId, backendNodeId, objectId }) {
    if (nodeId !== undefined) return this.#nodes.get(nodeId)?.get() ?? refuse('Could not find node with given id')
    if (backendNodeId !== undefined) return this.#nodes.get(backendNodeId)?.get() ?? refuse('No node found for given backend id')
    if (objectId === undefined) refuse('Either nodeId, backendNodeId or objectId must be specified')
    const value = this.#objectOf(objectId)
    return Node.isInstance(value) ? value : refuse("Object id doesn't reference a Node")
  }
  #objectOf = objectId => Cu.unwaiveXrays(this.actor.part('scripts').objectOf(objectId))

  #elementOf(how) {
    const node = this.nodeOf(how)
    return node.nodeType === ELEMENT_NODE ? node : refuse('Node is not an Element')
  }
  #containerOf(how) {
    const node = this.nodeOf(how)
    return isContainer(node) ? node : refuse('Not a container node')
  }

  /** The half in the document of a frame, when that lives in this process and is open to the extension. */
  halfIn(context, { open }) {
    const page = pageIn(context)
    const range = page && open.get(page.innerWindowId)
    if (!range) return null
    const half = page.getActor('CustomDriven').part('document')
    half.#take(range)
    return half
  }

  /** The half that has the number of a node: one out of a frame belongs to the document there. */
  #halfOf(node, how) {
    const context = node.documentGlobal?.browsingContext
    if (!context || context === this.actor.browsingContext) return this
    return (how ? this.halfIn(context, how) : pageIn(context)?.getActor('CustomDriven').part('document')) ?? this
  }

  /** This half and those in its frames, one after the other. */
  *#all(how) {
    yield this
    for (const frame of this.window.browsingContext.children) {
      const half = this.halfIn(frame, how)
      if (half) yield* half.#all(how)
    }
  }

  number(how) {
    const node = this.nodeOf(how)
    return this.#halfOf(node, how).numberOf(node)
  }

  isThere({ number }) {
    return Boolean(this.#nodes.get(number)?.get())
  }

  handle({ number, contextId, objectGroup }) {
    const node = this.#nodes.get(number)?.get() ?? refuse('No node with given id found')
    const scripts = this.actor.part('scripts')
    return scripts.remote(node, contextId ?? scripts.main, objectGroup)
  }

  /** Waits until the document has been read ('interactive'), or everything in it is there ('complete'). Says whether there was a wait. */
  until({ state }) {
    const { document, window } = this
    if (document.readyState === 'complete' || document.readyState === state) return false
    const { promise, resolve } = Promise.withResolvers()
    const [target, name] = state === 'complete' ? [window, 'load'] : [document, 'DOMContentLoaded']
    target.addEventListener(name, () => resolve(true), { mozSystemGroup: true, once: true, signal: this.#over.signal })
    return promise
  }

  /* ---- What a node is */

  describe({ depth = 0, ...how }) {
    const node = this.nodeOf(how)
    return describe(this.#halfOf(node, how), node, layersOf(depth), how)
  }
  tree({ depth, ...how }) {
    return describe(this, this.document, layersOf(depth), { ...how, isWhole: true })
  }
  flatTree(how) {
    return inOneList(this.tree(how))
  }
  children({ depth, ...how }) {
    const node = this.nodeOf(how)
    return isContainer(node) ? describe(this, node, layersOf(depth), { ...how, isWhole: true }).children : null
  }
  html({ includeShadowDOM, ...how }) {
    return htmlOf(this.nodeOf(how), includeShadowDOM)
  }

  /** The element in which a frame stands. */
  owner({ id }) {
    return this.numberOf(BrowsingContext.get(id)?.embedderElement ?? refuse('Frame with the given id was not found.'))
  }

  /* ---- Finding */

  #select(node, name, selector) {
    try {
      return node[name](selector)
    } catch {
      return refuse('DOM Error while querying')
    }
  }
  find({ selector, ...how }) {
    const element = this.#select(this.#containerOf(how), 'querySelector', selector)
    return element ? this.numberOf(element) : 0
  }
  findAll({ selector, ...how }) {
    return Array.from(this.#select(this.#containerOf(how), 'querySelectorAll', selector), one => this.numberOf(one))
  }

  /** As in Chrome's developer tools: first everything that fits as a selector, then what has the words in a text, a name or an attribute, then
   * what fits as an XPath. */
  search({ query, ...how }) {
    const fits = fitsWords(query.trim().toLowerCase())
    const all = [...this.#all(how)].map(half => ({ half, nodes: half.document.documentElement ? [...walk(half.document.documentElement)] : [] }))
    const found = new Map()
    const add = half => node => found.has(node) || found.set(node, half)
    for (const { half, nodes } of all) {
      const roots = [half.document, ...nodes.filter(one => one.nodeType === DOCUMENT_FRAGMENT_NODE)]
      for (const root of roots) for (const one of selected(root, query)) add(half)(one)
    }
    for (const { half, nodes } of all) nodes.filter(fits).forEach(add(half))
    for (const { half } of all) onPath(half.document, query).forEach(add(half))
    return Array.from(found, ([node, half]) => half.numberOf(node))
  }

  /* ---- Changes. What comes in here has no more rights than the page: its rules for scripts count for it too. */

  #edit(work) {
    try {
      work()
    } catch (error) {
      refuse(`${error.name} ${error.message}`)
    }
  }

  attributes(how) {
    return attributesOf(this.#elementOf(how))
  }
  setAttribute({ name, value, ...how }) {
    const element = this.#elementOf(how)
    this.#edit(() => element.setAttribute(name, value))
  }
  removeAttribute({ name, ...how }) {
    this.#elementOf(how).removeAttribute(name)
  }

  /** `text` holds attributes as they stand in HTML. `name` is the one that they take the place of. */
  setAttributes({ text, name, ...how }) {
    const element = this.#elementOf(how)
    const { ownerDocument: document } = element
    const tag = element.namespaceURI === SVG ? 'svg' : 'span'
    const [box] = readPart(`<${tag} ${text}></${tag}>`)
    const given = [...(box?.attributes ?? refuse('Could not parse value as attributes'))]
    this.#edit(() => given.forEach(one => element.setAttributeNode(document.importNode(one))))
    const old = document.contentType === 'text/html' ? name?.toLowerCase() : name
    if (old?.trim() && !given.some(one => one.name === old)) element.removeAttribute(old)
  }

  #editable(how) {
    const node = this.nodeOf(how)
    return node.nodeType === DOCUMENT_FRAGMENT_NODE && node.host ? refuse('Cannot edit shadow roots') : node
  }
  setText({ value, ...how }) {
    const node = this.#editable(how)
    if (![TEXT_NODE, PROCESSING_INSTRUCTION_NODE].includes(node.nodeType)) refuse('Can only set value of text nodes or processing instructions')
    node.data = value
  }
  remove(how) {
    const node = this.#editable(how)
    if (!node.parentNode) refuse('Cannot remove detached node')
    node.remove()
  }

  setHtml({ outerHTML: html, ...how }) {
    const node = this.#editable(how)
    const document = node.ownerDocument ?? node
    const whole = WHOLE[node.nodeName]
    if (whole) document[whole].replaceWith(document.importNode(readPage(html)[whole], true))
    else if (node.nodeType === TEXT_NODE && !/[<&]/.test(html)) node.data = html
    else node.replaceWith(...readPart(html, node.parentNode).map(one => document.importNode(one, true)))
  }

  /* ---- Where a node is */

  /** The outermost document around this one that lives in the same process. All places count from the corner of what is seen of it. */
  get #outermost() {
    let { manager: page } = this.actor
    for (let outer; (outer = pageIn(page.browsingContext.parent)); ) page = outer
    return page.contentWindow.document
  }
  /** The number of its frame. The main process knows what lies around that. */
  get #from() {
    return this.#outermost.defaultView.browsingContext.id
  }

  #quads(node, box = 'border', relativeTo = this.#outermost) {
    if (!node.isConnected || !node.getBoxQuads) return []
    try {
      return node.getBoxQuads({ box, relativeTo, createFramesForSuppressedWhitespace: false }).map(flat)
    } catch {
      // The document has nothing yet that could be drawn.
      return []
    }
  }

  /** Where somebody could press. An element in a line has one place in each line, and what stands in it counts: a link around a picture is as
   * large as the picture. */
  #places(node) {
    const inside = isInLine(node) ? shownIn(node).flatMap(one => this.#places(one)) : []
    return inside.length ? inside : this.#quads(node)
  }

  quads(how) {
    const node = this.nodeOf(how)
    const half = this.#halfOf(node, how)
    return { quads: half.#places(node), from: half.#from }
  }

  boxes(how) {
    const node = this.nodeOf(how)
    const half = this.#halfOf(node, how)
    const all = ['content', 'padding', 'border', 'margin'].map(box => half.#quads(node, box))
    const [, , border] = all
    if (!border.length) refuse('Could not compute box model.')
    const [left, top, , , right, bottom] = around(border)
    return {
      quads: all.map(quads => (quads.length === 1 ? quads[0] : around(quads))),
      width: node.offsetWidth ?? Math.ceil(right) - Math.floor(left),
      height: node.offsetHeight ?? Math.ceil(bottom) - Math.floor(top),
      from: half.#from,
    }
  }

  /** Where the window of a frame lies, and how large it is for those inside. */
  windowOf({ id }) {
    const element = BrowsingContext.get(id)?.embedderElement
    const [quad] = (element && this.#quads(element, 'content')) || []
    if (!quad) refuse('Could not compute content quads.')
    const { paddingBottom, paddingLeft, paddingRight, paddingTop } = this.window.getComputedStyle(element)
    const width = element.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight)
    const height = element.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom)
    return { quad, width: width || 1, height: height || 1, from: this.#from }
  }

  /** The innermost element at a point. x and y count from the corner of the whole page, as in Chrome. */
  nodeAt({ x, y, ...how }) {
    const { scrollX, scrollY } = this.window
    let { element: node, view } = placeOf(this.window, { x: x - scrollX, y: y - scrollY })
    // In a frame there may be nothing but the document.
    if (view !== this.window) node ??= view.document
    while (view !== this.window) {
      const { browsingContext: context } = view
      // Of one that is closed to the extension only the frame itself counts.
      if (!this.halfIn(context, how)) node = context.embedderElement
      view = context.embedderElement.documentGlobal
    }
    if (!node) refuse('No node found at given location')
    const half = this.#halfOf(node, how)
    return { backendNodeId: half.numberOf(node), frameId: frameIdOf(half.window.browsingContext) }
  }

  scrollTo(how) {
    const node = this.nodeOf(how)
    if (!node.isConnected) refuse('Node is detached from document')
    const firstShown = one => (this.#quads(one).length ? one : shownIn(one).map(firstShown).find(Boolean))
    const shown = firstShown(node) ?? refuse('Node does not have a layout object')
    const element = shown.nodeType === ELEMENT_NODE ? shown : shown.flattenedTreeParentNode
    // What is seen in part only moves as far as it has to.
    const [inline, block] = isOutOfSight(element).map(isOut => (isOut ? 'center' : 'nearest'))
    element.scrollIntoView({ block, inline, behavior: 'instant' })
  }

  focus(how) {
    const element = this.#elementOf(how)
    if (!Services.focus.elementIsFocusable(element, 0)) refuse('Element is not focusable')
    element.focus()
  }

  /* ---- What listens */

  /** What listens to a node, a window or anything else that hears events. It counts what the page's own scripts have put there, and with `pierce`
   * also those of extensions, but never the browser itself. */
  #listenersOf(target, pierce) {
    const found = Services.els.getListenerInfoFor(target).filter(({ inSystemEventGroup, listenerObject: listener }) => {
      if (!listener || inSystemEventGroup) return false
      const owner = Cu.getObjectPrincipal(listener)
      return !owner.isSystemPrincipal && (pierce || !owner.isExpandedPrincipal)
    })
    if (!found.length) return []
    const more = { passive: false, once: false, ...(Node.isInstance(target) ? { backendNodeId: this.numberOf(target) } : {}) }
    return found.map(({ capturing, listenerObject, type }) => ({ listener: listenerObject, about: { type, useCapture: capturing, ...more } }))
  }

  listeners({ depth = 1, objectId, pierce, ...how }) {
    const target = this.#objectOf(objectId)
    if (!EventTarget.isInstance(target)) return []
    // A page can have the window of a frame in its hand that is closed to it, and to the extension.
    if (Window.isInstance(target) && target !== this.window && !this.halfIn(BrowsingContext.getFromWindow(target), how)) return []
    const all = []
    const go = (half, node, layers) => {
      all.push(...half.#listenersOf(node, pierce))
      if (layers <= 1) return
      const inside = pierce && half.halfIn(frameOf(node), how)
      if (inside) go(inside, inside.document, layers - 1)
      const shadow = pierce && shadowOf(node)
      if (shadow) go(half, shadow, layers - 1)
      for (const child of nodesIn(node)) go(half, child, layers - 1)
    }
    if (Node.isInstance(target)) go(this.#halfOf(target, how), target, layersOf(depth))
    else all.push(...this.#listenersOf(target, pierce))
    const origins = originsOf(all.map(({ listener }) => listener))
    const known = all.flatMap(({ about }, at) => (origins[at] ? [{ ...about, ...origins[at] }] : []))
    // Those come first that also hear first.
    return [...known.filter(({ useCapture }) => useCapture), ...known.filter(({ useCapture }) => !useCapture)]
  }

  /* ---- How it would look while it has the focus */

  style(how) {
    const node = this.nodeOf(how)
    const element = node.nodeType === ELEMENT_NODE ? node : (node.parentElement ?? refuse('Node is not an element and does not have a parent element'))
    const style = this.window.getComputedStyle(element)
    return Array.from(style, name => ({ name, value: style.getPropertyValue(name) }))
  }

  /** These words take the place of those that were held on the element before. */
  hold({ forcedPseudoClasses: words, ...how }) {
    const element = this.#elementOf(how)
    const number = this.numberOf(element)
    const before = this.#held.get(number) ?? []
    const ends = words.map(word => holdLook(element, `:${word}`))
    // Whatever contains the one with the focus knows about it.
    if (words.includes('focus') || words.includes('focus-within')) {
      for (let outer = element; outer; outer = outer.flattenedTreeParentNode) {
        if (outer.nodeType === ELEMENT_NODE) ends.push(holdLook(outer, ':focus-within'))
      }
    }
    this.#held.set(number, ends)
    for (const end of before) end()
  }
  letGo() {
    for (const ends of this.#held.values()) for (const end of ends) end()
    this.#held.clear()
  }

  /* ---- All of it at once, and the tree for screen readers */

  snapshot(how) {
    return captureSnapshot(this, how)
  }

  spokenTree({ depth }) {
    return wholeTree(this, depth)
  }
  spokenRoot() {
    return rootOfTree(this)
  }
  spokenPart({ fetchRelatives = true, ...how }) {
    const node = this.nodeOf(how)
    return partOfTree(this.#halfOf(node, how), node, fetchRelatives)
  }
  spokenLike({ accessibleName, role, ...how }) {
    const node = this.nodeOf(how)
    return nodesLike(this.#halfOf(node, how), node, { name: accessibleName, role })
  }
}

/* ---- Three ways to search. What makes no sense in one of them finds nothing there. */

function selected(root, selector) {
  try {
    return [...root.querySelectorAll(selector)]
  } catch {
    return []
  }
}

function onPath(document, path) {
  try {
    const found = document.evaluate(path, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null)
    // An attribute counts for its element.
    return Array.from({ length: found.snapshotLength }, (_, at) => found.snapshotItem(at)).map(node => node.ownerElement ?? node)
  } catch {
    return []
  }
}

/** The words in small letters: `<div` is the beginning of a name, `"some words"` a whole attribute. */
function fitsWords(words) {
  const [, open, tag, close] = /^(<\/?)?(.*?)(>)?$/s.exec(words)
  const isName = name => (open && close ? name === tag : open ? name.startsWith(tag) : close ? name.endsWith(tag) : name.includes(words))
  const whole = /^"(.*)"$/s.exec(words)?.[1]
  const part = words.replace(/^"|"$/g, '')
  const isValue = value => (whole === undefined ? value.includes(part) : value === whole)
  const isAttribute = ({ localName, value }) => localName.toLowerCase().includes(words) || isValue(value.toLowerCase())
  return node => {
    if ([CDATA_SECTION_NODE, COMMENT_NODE, TEXT_NODE].includes(node.nodeType)) return node.data.toLowerCase().includes(words)
    return node.nodeType === ELEMENT_NODE && (isName(node.nodeName.toLowerCase()) || [...node.attributes].some(isAttribute))
  }
}
