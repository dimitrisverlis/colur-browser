/* The document of a page, as an extension sees it that uses the page: its nodes, their places, what listens to them, the tree for screen
 * readers, and all of it at once (DOM, DOMDebugger, DOMSnapshot, Accessibility and CSS of Chrome's protocol). What has to look at the document
 * itself lies in the process of the page (in-page/document.sys.mjs). Here are the numbers of the nodes: this side gives them out, so it knows
 * from a number which document to ask, also in a frame of another website. `nodeId` and `backendNodeId` are the same number. */

import { setTimeout } from 'resource://gre/modules/Timer.sys.mjs'
import { GONE, INVALID, check, refuse } from './errors.sys.mjs'
import { contextOf } from './ids.sys.mjs'

/** So many numbers a document gets for its nodes at first, and eight times as many whenever they are used up. All of them stay below 2^31. */
const NUMBERS = 1 << 12
const MORE = 8
/** Whoever has used up so many gets no more. No page is so large, but a process that somebody else has taken over could ask for ever. */
const MOST = NUMBERS * MORE ** 4

/** After this nobody waits any more for a page that was to come. */
const LONGEST_WAY = 5000

/** A frame of another website that does not answer for so long is left out where everything is asked for. Chrome leaves out all of those. */
const PATIENCE = 2000

/** The next number for each tab. It never goes back, also not for another extension: whoever comes again with a number of before must not find
 * another node under it. */
const free = new WeakMap()

const isGiven = one => one !== undefined
const processOf = context => context?.currentWindowGlobal?.contentParentId
const NODE = { nodeId: 'number?', backendNodeId: 'number?', objectId: 'string?' }

/** Which document of a snapshot lies in which frame. It comes with the numbers of the frames, and only at the end it is known what these hold. */
function placed({ index, value }, places) {
  const known = value.map((id, at) => [index[at], places.get(id)]).filter(([, place]) => place !== undefined)
  return { index: known.map(([node]) => node), value: known.map(([, place]) => place) }
}

export default class Document {
  /** Which numbers belong to the nodes of which document: { first, end, context, page }, the newest at the end. */
  #given = []
  /** What was looked for: searchId → the numbers of the nodes. */
  #searches = new Map()
  #lastSearch = 0
  /** Whether the extension has asked for the document that is there now. Only then it hears `nodeId` beside `backendNodeId`. */
  #isKnown = false
  /** Whether it wants to see texts that are only blank. */
  #withBlanks = false
  /** For those that wait for the next page. */
  #coming = null

  constructor(session) {
    this.session = session
    this.tabKey = session.browser.permanentKey
    if (!free.has(this.tabKey)) free.set(this.tabKey, 1)
    // A handle for a node can make the first world of a document, and somebody has to hear of that.
    session.part('scripts')
  }

  end() {
    this.#coming?.resolve()
    this.#searches.clear()
  }

  /* ---- Numbers */

  /** The document to which a number belongs, as long as it is there. */
  #contextOf(number) {
    const { context: id, page } = this.#given.findLast(({ first, end }) => first <= number && number < end) ?? {}
    const context = id && BrowsingContext.get(id)
    return context?.currentWindowGlobal?.innerWindowId === page ? context : null
  }

  #numbersOf = ({ id, currentWindowGlobal: { innerWindowId } }) => this.#given.findLast(({ context, page }) => context === id && page === innerWindowId)

  #give(context, count) {
    // Those of documents that have gone are not looked for any more.
    this.#given = this.#given.filter(({ first }) => this.#contextOf(first))
    const first = free.get(this.tabKey)
    const some = { first, end: first + count, context: context.id, page: context.currentWindowGlobal.innerWindowId }
    free.set(this.tabKey, some.end)
    this.#given.push(some)
    return some
  }

  /** The documents of one process that are open to the extension, with the numbers for their nodes. Those that are missing here are closed: the
   * half in the page does not go into them. */
  #openBeside(context) {
    const beside = this.session.contexts.filter(one => processOf(one) === processOf(context) && this.session.mayUse(one))
    return beside.map(one => {
      const { first, end, page } = this.#numbersOf(one) ?? this.#give(one, NUMBERS)
      return [page, first, end]
    })
  }

  /** A document has used up all numbers that it had when it was asked (`open`). */
  #giveMore(page, open) {
    const [, asked] = open.find(([one]) => one === page) ?? refuse(GONE)
    const { context, first, end } = this.#given.findLast(one => one.page === page) ?? refuse(GONE)
    // Another question can have come to the same end before this one.
    if (first !== asked) return
    if (end - first >= MOST) refuse('Internal error', -32603)
    this.#give(BrowsingContext.get(context), (end - first) * MORE)
  }

  /* ---- Questions to a document */

  /** It is asked again whenever one of the documents there needs more numbers. */
  async #ask(context, what, params = {}) {
    const page = context?.currentWindowGlobal
    for (;;) {
      // What begins in a page after the end would stay there. And the next page has other nodes, or none yet.
      if (this.session.isOver || context?.currentWindowGlobal !== page) refuse(GONE)
      const open = page ? this.#openBeside(context) : []
      const { answer, full } = await this.session.ask(context, 'document.answer', { what, params, open, withBlanks: this.#withBlanks })
      if (!full) return answer
      this.#giveMore(full, open)
    }
  }

  /** Does something with the page that is there now. When the tab goes to another page meanwhile, it is done again there, as in Chrome. */
  async #withPage(work) {
    const { session } = this
    for (;;) {
      // In another process a tab begins with an empty page, for a moment in which nobody speaks of the one that comes.
      if (session.top?.currentWindowGlobal?.isUncommittedInitialDocument) await this.#nextPage()
      const page = session.top?.currentWindowGlobal
      try {
        return await work()
      } catch (error) {
        if (!error.inFull || session.isOver || !session.top || session.top.currentWindowGlobal === page) throw error
        await session.part('frames').wait
      }
    }
  }
  #nextPage() {
    const { promise, resolve } = (this.#coming ??= Promise.withResolvers())
    setTimeout(resolve, LONGEST_WAY)
    return promise
  }
  #askPage = (what, params) => this.#withPage(() => this.#ask(this.session.top, what, params))

  /** Which document has the node that a command names. */
  #placeOf({ nodeId, backendNodeId, objectId }) {
    if (isGiven(nodeId)) return this.#contextOf(nodeId) ?? refuse('Could not find node with given id')
    if (isGiven(backendNodeId)) return this.#contextOf(backendNodeId) ?? refuse('No node found for given backend id')
    if (objectId === undefined) refuse('Either nodeId, backendNodeId or objectId must be specified')
    return this.session.part('scripts').placeOf({ objectId }).context
  }

  #askAt(params, what, more = {}) {
    check(params, { ...NODE, ...more })
    return this.#ask(this.#placeOf(params), what, params)
  }
  /** For those commands that only know `nodeId`. */
  #askNode(params, what, more = {}) {
    check(params, { nodeId: 'number', ...more })
    return this.#ask(this.#placeOf({ nodeId: params.nodeId }), what, params)
  }

  /** What the half in a document wants. A node may need a number also when nobody has asked (in-page: numberFor). */
  hear(what, data, context) {
    if (what !== 'numbers') return undefined
    const { first, end } = this.#give(context, NUMBERS)
    return [first, end]
  }

  /* ---- New documents */

  /** Another document is there (frames.sys.mjs). */
  arrived(context) {
    if (context.parent) return
    this.#coming?.resolve()
    this.#coming = null
    this.#forget()
    this.session.say('DOM.documentUpdated')
    this.#follow('DOM', { isNew: true })
    this.#follow('Accessibility', { isNew: true })
  }

  /** What an extension saw of a document before it was read to the end is not all of it. So it hears again when it has been read, and of the
   * tree for screen readers when everything in the page is there. Nobody hears it of a document that was there already. */
  async #follow(domain, { isNew = false } = {}) {
    const { session } = this
    if (!session.on.has(domain)) return
    const isTree = domain === 'Accessibility'
    const page = session.top?.currentWindowGlobal
    try {
      const hasWaited = await this.#ask(session.top, 'until', { state: isTree ? 'complete' : 'interactive' })
      if ((!isNew && !hasWaited) || session.top?.currentWindowGlobal !== page) return
      if (isTree) session.say('Accessibility.loadComplete', { root: await this.#ask(session.top, 'spokenRoot') })
      else session.say('DOM.documentUpdated')
    } catch (error) {
      // It has gone away before.
      if (!error.inFull) Cu.reportError(error)
    }
  }

  #forget() {
    this.#isKnown = false
    this.#searches.clear()
  }

  /* ---- DOM: the tree */

  'DOM.enable'({ includeWhitespace }) {
    const { on } = this.session
    if (on.has('DOM')) return
    on.add('DOM')
    this.#withBlanks = includeWhitespace === 'all'
    this.#follow('DOM')
  }

  'DOM.disable'() {
    if (!this.session.on.delete('DOM')) refuse("DOM agent hasn't been enabled")
    this.#withBlanks = false
    this.#forget()
  }

  async 'DOM.getDocument'(params) {
    check(params, { depth: 'number?', pierce: 'boolean?' })
    // Whoever asks for the document also hears of the next one.
    this['DOM.enable']({})
    const root = await this.#askPage('tree', { depth: 2, ...params })
    this.#isKnown = true
    return { root }
  }

  async 'DOM.getFlattenedDocument'(params) {
    check(params, { depth: 'number?', pierce: 'boolean?' })
    if (!this.session.on.has('DOM')) refuse("DOM agent hasn't been enabled")
    const nodes = await this.#askPage('flatTree', { depth: -1, ...params })
    this.#isKnown = true
    return { nodes }
  }

  async 'DOM.describeNode'(params) {
    return { node: await this.#askAt(params, 'describe', { depth: 'number?', pierce: 'boolean?' }) }
  }

  async 'DOM.requestChildNodes'(params) {
    check(params, { nodeId: 'number', depth: 'number?', pierce: 'boolean?' })
    const { nodeId, depth = 1 } = params
    if (depth === 0 || depth < -1) refuse('Please provide a positive integer as a depth or -1 for entire subtree')
    const context = this.#contextOf(nodeId)
    const nodes = context && (await this.#ask(context, 'children', { ...params, depth }))
    if (nodes) this.session.say('DOM.setChildNodes', { parentId: nodeId, nodes })
  }

  async 'DOM.requestNode'(params) {
    check(params, { objectId: 'string' })
    return { nodeId: await this.#askAt(params, 'number') }
  }

  async 'DOM.pushNodesByBackendIdsToFrontend'(params) {
    check(params, { backendNodeIds: 'array' })
    if (!this.#isKnown) refuse('Document needs to be requested first')
    const isThere = async number => {
      const context = this.#contextOf(number)
      return Boolean(context) && this.#ask(context, 'isThere', { number }).catch(() => false)
    }
    return { nodeIds: await Promise.all(params.backendNodeIds.map(async number => ((await isThere(number)) ? number : 0))) }
  }

  async 'DOM.resolveNode'(params) {
    check(params, { nodeId: 'number?', backendNodeId: 'number?', objectGroup: 'string?', executionContextId: 'number?' })
    const { nodeId, backendNodeId, executionContextId: contextId, objectGroup } = params
    if (isGiven(nodeId) === isGiven(backendNodeId)) refuse('Either nodeId or backendNodeId must be specified.')
    const number = nodeId ?? backendNodeId
    const context = this.#contextOf(number)
    // The numbers only grow, so a smaller one was somebody's once.
    if (!context) refuse(number > 0 && number < free.get(this.tabKey) ? 'Node with given id does not belong to the document' : 'No node with given id found')
    if (contextId !== undefined && !this.#isWorldOf(context, contextId)) refuse('Node with given id does not belong to the document')
    return { object: await this.#ask(context, 'handle', { number, contextId, objectGroup }) }
  }

  #isWorldOf(context, contextId) {
    try {
      return this.session.part('scripts').placeOf({ contextId }).context === context
    } catch {
      return false
    }
  }

  async 'DOM.querySelector'(params) {
    return { nodeId: await this.#askNode(params, 'find', { selector: 'string' }) }
  }
  async 'DOM.querySelectorAll'(params) {
    return { nodeIds: await this.#askNode(params, 'findAll', { selector: 'string' }) }
  }

  async 'DOM.getFrameOwner'(params) {
    check(params, { frameId: 'string' })
    const context = contextOf(params.frameId)
    if (context?.top.browserId !== this.session.browserId) refuse('Frame with the given id was not found.')
    if (!context.parent) refuse('Frame with the given id does not belong to the target.')
    return this.#withNodeId({ backendNodeId: await this.#ask(context.parent, 'owner', { id: context.id }) })
  }

  #withNodeId = answer => ({ ...answer, ...(this.#isKnown ? { nodeId: answer.backendNodeId } : {}) })

  /* ---- DOM: search */

  async 'DOM.performSearch'(params) {
    check(params, { query: 'string' })
    if (!this.session.on.has('DOM')) refuse('DOM agent is not enabled')
    const found = await this.#askPage('search', params)
    const searchId = `${this.session.browserId}.${this.#lastSearch++}`
    this.#searches.set(searchId, found)
    return { searchId, resultCount: found.length }
  }

  'DOM.getSearchResults'(params) {
    check(params, { searchId: 'string', fromIndex: 'number', toIndex: 'number' })
    const { searchId, fromIndex: from, toIndex: to } = params
    const found = this.#searches.get(searchId) ?? refuse('No search session with given id found')
    if (from < 0 || to > found.length || from >= to) refuse('Invalid search result range')
    return { nodeIds: found.slice(from, to) }
  }

  'DOM.discardSearchResults'({ searchId }) {
    this.#searches.delete(searchId)
  }

  /* ---- DOM: changes */

  async 'DOM.getAttributes'(params) {
    return { attributes: await this.#askNode(params, 'attributes') }
  }
  'DOM.setAttributeValue'(params) {
    return this.#askNode(params, 'setAttribute', { name: 'string', value: 'string' })
  }
  'DOM.setAttributesAsText'(params) {
    return this.#askNode(params, 'setAttributes', { text: 'string', name: 'string?' })
  }
  'DOM.removeAttribute'(params) {
    return this.#askNode(params, 'removeAttribute', { name: 'string' })
  }
  'DOM.setNodeValue'(params) {
    return this.#askNode(params, 'setText', { value: 'string' })
  }
  'DOM.removeNode'(params) {
    return this.#askNode(params, 'remove')
  }
  async 'DOM.getOuterHTML'(params) {
    return { outerHTML: await this.#askAt(params, 'html', { includeShadowDOM: 'boolean?' }) }
  }
  'DOM.setOuterHTML'(params) {
    return this.#askNode(params, 'setHtml', { outerHTML: 'string' })
  }

  /* ---- DOM: places */

  async 'DOM.getBoxModel'(params) {
    const { width, height, ...boxes } = await this.#askAt(params, 'boxes')
    const [content, padding, border, margin] = await this.#seenFromTop(boxes)
    return { model: { content, padding, border, margin, width, height } }
  }

  async 'DOM.getContentQuads'(params) {
    return { quads: await this.#seenFromTop(await this.#askAt(params, 'quads')) }
  }

  /** All places count from the corner of what is seen of the page. A process only knows where its own frames lie, so its places count from the
   * outermost of these (`from`). Where that one lies has to be asked of the document around it. */
  async #seenFromTop({ quads, from }) {
    const frame = BrowsingContext.get(from)
    if (!frame?.parent || !quads.length) return quads
    const { quad, width, height, from: around } = await this.#ask(frame.parent, 'windowOf', { id: from })
    // Such a frame can be turned or made larger.
    const [left, top, rightX, rightY, , , downX, downY] = quad
    const [across, down] = [
      [(rightX - left) / width, (rightY - top) / width],
      [(downX - left) / height, (downY - top) / height],
    ]
    const move = (x, y) => [left + across[0] * x + down[0] * y, top + across[1] * x + down[1] * y]
    return this.#seenFromTop({ quads: quads.map(one => [0, 2, 4, 6].flatMap(at => move(one[at], one[at + 1]))), from: around })
  }

  async 'DOM.getNodeForLocation'(params) {
    check(params, { x: 'number', y: 'number' })
    return this.#withNodeId(await this.#askPage('nodeAt', params))
  }

  'DOM.scrollIntoViewIfNeeded'(params) {
    return this.#askAt(params, 'scrollTo')
  }
  async 'DOM.focus'(params) {
    await this.#askAt(params, 'focus')
    // In a page behind others the engine moves the focus and tells nobody (in-page/focus.sys.mjs).
    if (this.session.notes.focus) this.session.toAll('focus.sync')
  }

  /* ---- DOMDebugger */

  async 'DOMDebugger.getEventListeners'(params) {
    check(params, { objectId: 'string', depth: 'number?', pierce: 'boolean?' })
    return { listeners: await this.#askAt(params, 'listeners') }
  }

  /* ---- CSS: only what is needed to see how something looks while it has the focus */

  'CSS.enable'() {
    if (!this.session.on.has('DOM')) refuse('DOM agent needs to be enabled first.')
    this.session.on.add('CSS')
  }
  'CSS.disable'() {
    this.session.on.delete('CSS')
    this.session.toAll('document.letGo')
  }
  #needCss() {
    if (!this.session.on.has('CSS')) refuse('CSS agent was not enabled')
  }
  'CSS.forcePseudoState'(params) {
    this.#needCss()
    return this.#askNode(params, 'hold', { forcedPseudoClasses: 'array' })
  }
  async 'CSS.getComputedStyleForNode'(params) {
    this.#needCss()
    return { computedStyle: await this.#askNode(params, 'style'), extraFields: { isAppearanceBase: false } }
  }

  /* ---- DOMSnapshot */

  'DOMSnapshot.enable'() {
    this.session.on.add('DOMSnapshot')
  }
  'DOMSnapshot.disable'() {
    if (!this.session.on.delete('DOMSnapshot')) refuse("DOM snapshot agent hasn't been enabled.")
  }

  /** All documents of the tab that are open to the extension, also those of other websites: it has only this one session for them. Texts are
   * numbers in one common list, so one document is asked after the other. */
  'DOMSnapshot.captureSnapshot'(params) {
    check(params, { computedStyles: 'array', includeDOMRects: 'boolean?', includePaintOrder: 'boolean?' })
    return this.#withPage(() => this.#capture(params))
  }
  async #capture(params) {
    const contexts = this.session.contexts.filter(this.session.mayUse)
    if (!contexts.length) refuse('Document is not available')
    const documents = []
    const strings = []
    const places = new Map()
    const stuck = new Set()
    for (const context of contexts) {
      const process = processOf(context)
      if (stuck.has(process)) continue
      try {
        const one = await this.#unlessStuck(process, this.#ask(context, 'snapshot', { ...params, firstString: strings.length }))
        if (!one) stuck.add(process)
        else {
          places.set(context.id, documents.push(one.document) - 1)
          for (const text of one.strings) strings.push(text)
        }
      } catch (error) {
        // A frame can go away meanwhile.
        if (!error.inFull || !context.parent) throw error
      }
    }
    for (const { nodes } of documents) nodes.contentDocumentIndex = placed(nodes.contentDocumentIndex, places)
    return { documents, strings }
  }
  /** Frames of other websites have processes of their own. The page does not notice when one of these hangs, so nobody waits for it long. */
  #unlessStuck(process, answer) {
    if (process === processOf(this.session.top)) return answer
    return Promise.race([answer, new Promise(resolve => setTimeout(resolve, PATIENCE))])
  }

  /* ---- Accessibility */

  'Accessibility.enable'() {
    const { on } = this.session
    if (on.has('Accessibility')) return
    on.add('Accessibility')
    this.#follow('Accessibility')
  }
  'Accessibility.disable'() {
    this.session.on.delete('Accessibility')
  }

  /** Every frame has a tree of its own. */
  #askFrame({ frameId, ...params }, what) {
    if (frameId === undefined) return this.#askPage(what, params)
    const context = contextOf(frameId)
    if (context?.top.browserId !== this.session.browserId) refuse('Frame with the given frameId is not found.', INVALID)
    return context === this.session.top ? this.#askPage(what, params) : this.#ask(context, what, params)
  }

  async 'Accessibility.getFullAXTree'(params) {
    check(params, { depth: 'number?', frameId: 'string?' })
    return { nodes: await this.#askFrame(params, 'spokenTree') }
  }

  async 'Accessibility.getRootAXNode'(params) {
    check(params, { frameId: 'string?' })
    if (!this.session.on.has('Accessibility')) refuse('Accessibility has not been enabled.')
    return { node: await this.#askFrame(params, 'spokenRoot') }
  }

  async 'Accessibility.getPartialAXTree'(params) {
    return { nodes: await this.#askAt(params, 'spokenPart', { fetchRelatives: 'boolean?' }) }
  }

  async 'Accessibility.queryAXTree'(params) {
    return { nodes: await this.#askAt(params, 'spokenLike', { accessibleName: 'string?', role: 'string?' }) }
  }
}
