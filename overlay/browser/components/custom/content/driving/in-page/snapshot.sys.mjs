/* What stands in a document, written down for an extension: a node with those in it (DOM.Node of Chrome's protocol), its HTML, and the whole
 * document at once in lists that belong together (DOMSnapshot.captureSnapshot), which is the quick way for large pages. `half` is our half in
 * the document (document.sys.mjs). It knows the numbers of the nodes, and which frames may be looked into. */

import { frameIdOf } from '../ids.sys.mjs'
import { attributesOf, frameOf, nodesIn, shadowOf, shownIn, walk } from './tree.sys.mjs'

const { ATTRIBUTE_NODE, DOCUMENT_FRAGMENT_NODE, DOCUMENT_NODE, DOCUMENT_TYPE_NODE, ELEMENT_NODE } = Node
const { CDATA_SECTION_NODE, COMMENT_NODE, PROCESSING_INSTRUCTION_NODE, TEXT_NODE } = Node
const SVG = 'http://www.w3.org/2000/svg'

/** Chrome cuts off longer texts in the tree. */
const LONGEST = 10_000

export const isContainer = ({ nodeType }) => [ELEMENT_NODE, DOCUMENT_NODE, DOCUMENT_FRAGMENT_NODE].includes(nodeType)
const hasText = nodeType => [TEXT_NODE, COMMENT_NODE, CDATA_SECTION_NODE, PROCESSING_INSTRUCTION_NODE].includes(nodeType)
const isBlank = node => node.nodeType === TEXT_NODE && !/[^\s]|[\u00a0\u202f\ufeff]/.test(node.data)
const isSlot = node => node.localName === 'slot' && Boolean(node.containingShadowRoot)

/* ---- One node, with those in it */

/** Whether a person can scroll in it. That of the whole page belongs to the document. */
function isScrollable(node) {
  const isWhole = node.nodeType === DOCUMENT_NODE
  const box = isWhole ? node.scrollingElement : node
  if (!(box?.scrollTopMax > 0 || box?.scrollLeftMax > 0)) return false
  if (!isWhole && [node.ownerDocument.documentElement, node.ownerDocument.scrollingElement].includes(node)) return false
  const { overflowX, overflowY } = box.documentGlobal.getComputedStyle(box)
  return [overflowX, overflowY].some(one => ['auto', 'scroll'].includes(one) || (isWhole && one === 'visible'))
}

const mention = (half, node) => ({ nodeType: node.nodeType, nodeName: node.nodeName, backendNodeId: half.numberOf(node) })

/** What only some kinds of nodes have. */
function ownOf(half, node, depth, how) {
  const { nodeType } = node
  if (hasText(nodeType)) return { nodeValue: node.length > LONGEST ? `${node.data.slice(0, LONGEST)}\u2026` : node.data }
  if (nodeType === ELEMENT_NODE) return ofElement(half, node, depth, how)
  if (nodeType === ATTRIBUTE_NODE) return { localName: node.localName, name: node.name, value: node.value }
  if (nodeType === DOCUMENT_TYPE_NODE) return { publicId: node.publicId, systemId: node.systemId }
  if (nodeType === DOCUMENT_FRAGMENT_NODE) return node.host ? { shadowRootType: node.mode } : {}
  if (nodeType !== DOCUMENT_NODE) return {}
  return {
    documentURL: node.documentURI,
    baseURL: node.baseURI,
    xmlVersion: node.contentType === 'text/html' ? '' : '1.0',
    compatibilityMode: node.compatMode === 'BackCompat' ? 'QuirksMode' : 'NoQuirksMode',
  }
}

function ofElement(half, element, depth, how) {
  const about = { localName: element.localName, attributes: attributesOf(element) }
  if (element.namespaceURI === SVG) about.isSVG = true
  const frame = frameOf(element)
  if (frame) {
    about.frameId = frameIdOf(frame)
    // Of a document in another process Chrome shows nothing here either. It has a tree of its own.
    const inside = half.halfIn(frame, how)
    if (inside) about.contentDocument = describe(inside, inside.window.document, depth, how)
  } else if (element.parentNode === half.document) about.frameId = frameIdOf(half.window.browsingContext)
  const shadow = shadowOf(element)
  if (shadow) about.shadowRoots = [describe(half, shadow, depth, how)]
  if (HTMLTemplateElement.isInstance(element)) about.templateContent = describe(half, element.content, 0, how)
  const slot = element.openOrClosedAssignedSlot
  if (slot) about.assignedSlot = mention(half, slot)
  if (isSlot(element)) {
    const given = element.assignedNodes().filter(one => how.withBlanks || !isBlank(one))
    about.distributedNodes = given.map(one => mention(half, one))
  }
  return about
}

/** Chrome's DOM.Node. `depth` says how many layers below it come along, with `pierce` also in shadows and frames. In a whole tree (`isWhole`)
 * some elements bring the next layer in any case, and a text that is alone in its element always comes with it, as in Chrome. */
export function describe(half, node, depth, how, parentId) {
  const { nodeType } = node
  const nodeId = half.numberOf(node)
  const about = { nodeId, backendNodeId: nodeId, nodeType, nodeName: node.nodeName, localName: '', nodeValue: '' }
  if (parentId) about.parentId = parentId
  Object.assign(about, ownOf(half, node, how.pierce ? depth : 0, how))
  if (!isContainer(node)) return about
  if (nodeType !== DOCUMENT_FRAGMENT_NODE && isScrollable(node)) about.isScrollable = true
  const inside = nodesIn(node)
  const children = how.withBlanks ? inside : inside.filter(one => !isBlank(one))
  about.childNodeCount = children.length
  const bringsMore = how.isWhole && (about.shadowRoots || about.templateContent || about.distributedNodes)
  const layers = depth || (bringsMore ? 1 : 0)
  if (layers) about.children = children.map(one => describe(half, one, layers - 1, how, nodeId))
  else if (how.isWhole && inside.length === 1 && inside[0].nodeType === TEXT_NODE) about.children = [describe(half, inside[0], 0, how, nodeId)]
  return about
}

/** The same tree as one list, each node behind those in it. */
export function inOneList(root) {
  const all = []
  const spread = node => {
    for (const one of [node.contentDocument, ...(node.shadowRoots ?? []), node.templateContent]) if (one) spread(one)
    for (const child of node.children ?? []) {
      spread(child)
      all.push(child)
    }
    delete node.children
  }
  spread(root)
  return [...all, root]
}

/** The HTML of a node, with `withShadows` also what stands in shadows. */
export function htmlOf(node, withShadows) {
  if ([DOCUMENT_FRAGMENT_NODE, DOCUMENT_NODE].includes(node.nodeType)) return nodesIn(node).map(one => htmlOf(one, withShadows)).join('')
  if (node.nodeType !== ELEMENT_NODE) return new XMLSerializer().serializeToString(node)
  const whole = node.outerHTML
  const shadowRoots = withShadows ? [...walk(node)].filter(one => one.nodeType === DOCUMENT_FRAGMENT_NODE) : []
  if (!shadowRoots.length) return whole
  // The engine only writes shadows into the inside of an element.
  const end = `</${node.nodeName.toLowerCase()}>`
  const begin = whole.slice(0, whole.length - end.length - node.innerHTML.length)
  return begin + node.getHTML({ shadowRoots }) + end
}

/* ---- The whole document in lists */

const RECTANGLES = {
  offsetRects: ['offsetLeft', 'offsetTop', 'offsetWidth', 'offsetHeight'],
  scrollRects: ['scrollLeft', 'scrollTop', 'scrollWidth', 'scrollHeight'],
  clientRects: ['clientLeft', 'clientTop', 'clientWidth', 'clientHeight'],
}
const PRESSABLE = 'a[href], area[href], button:enabled, input:enabled, label, select:enabled, summary, textarea:enabled, [contenteditable]'
const PRESSES = ['click', 'mousedown', 'mouseup']
const ABOVE_ALL = ':modal, :popover-open, :fullscreen'

/** Only few nodes have these. */
const rare = () => ({ index: [], value: [] })
const put = (list, index, value) => {
  list.index.push(index)
  list.value.push(value)
}

const hearsPresses = target => PRESSES.some(type => Services.els.hasListenersFor(target, type))
/** Between two lines there is a text that nobody draws. A range would make a box for it. */
const isDrawn = text => /\S/.test(text.data) || text.getBoxQuads({ createFramesForSuppressedWhitespace: false }).some(({ p1, p2 }) => p1.x !== p2.x)

/** All texts are numbers in one list. They begin with `firstString`, because the lists of all frames become one. */
export function captureSnapshot(half, { computedStyles, includeDOMRects, firstString }) {
  const { document, window } = half
  const strings = []
  const known = new Map()
  const textOf = text => {
    if (!text) return -1
    if (!known.has(text)) known.set(text, firstString + strings.push(text) - 1)
    return known.get(text)
  }

  const nodes = {
    parentIndex: [],
    nodeType: [],
    shadowRootType: rare(),
    nodeName: [],
    nodeValue: [],
    backendNodeId: [],
    attributes: [],
    textValue: rare(),
    inputValue: rare(),
    inputChecked: { index: [] },
    optionSelected: { index: [] },
    // The numbers of the frames. The main process puts in which documents these are.
    contentDocumentIndex: rare(),
    pseudoType: rare(),
    pseudoIdentifier: rare(),
    isClickable: { index: [] },
    currentSourceURL: rare(),
    originURL: rare(),
  }
  const layout = { nodeIndex: [], styles: [], bounds: [], text: [], stackingContexts: { index: [] } }
  if (includeDOMRects) for (const name of Object.keys(RECTANGLES)) layout[name] = []
  const textBoxes = { layoutIndex: [], bounds: [], start: [], length: [] }

  const { devicePixelRatio: sharpness, scrollX, scrollY } = window
  const range = document.createRange()
  /** In points of the screen, from the corner of the whole document. */
  const placeOf = ({ x, y, width, height }) => [x + scrollX, y + scrollY, width, height].map(one => one * sharpness)

  /** How an element looks, for itself and for the texts in it. */
  function looksOf(element) {
    if (!computedStyles.length) return []
    const style = window.getComputedStyle(element)
    // This engine has no such style, but the same thing.
    const overlay = () => (element.matches(ABOVE_ALL) ? 'auto' : 'none')
    return computedStyles.map(name => textOf(name === 'overlay' ? overlay() : style.getPropertyValue(name)))
  }

  function draw(node, index, box, looks = []) {
    const isElement = node.nodeType === ELEMENT_NODE
    layout.nodeIndex.push(index)
    layout.bounds.push(box)
    layout.text.push(node.nodeType === TEXT_NODE ? textOf(node.data) : -1)
    layout.styles.push(looks)
    if (!includeDOMRects) return
    for (const [name, sides] of Object.entries(RECTANGLES)) layout[name].push(isElement ? sides.map(side => node[side] ?? 0) : [])
  }

  /** What only some elements can say. */
  function ask(element, index) {
    const { localName } = element
    const frame = frameOf(element)
    if (frame) put(nodes.contentDocumentIndex, index, frame.id)
    if (localName === 'textarea') put(nodes.textValue, index, textOf(element.value))
    if (localName === 'img') put(nodes.currentSourceURL, index, textOf(element.currentSrc))
    if (localName === 'option' && element.selected) nodes.optionSelected.index.push(index)
    if (localName === 'input') {
      put(nodes.inputValue, index, textOf(element.value))
      if (['checkbox', 'radio'].includes(element.type) && element.checked) nodes.inputChecked.index.push(index)
    }
    if (element.matches(PRESSABLE) || hearsPresses(element)) nodes.isClickable.index.push(index)
  }

  /** Where each line of a text is, and which letters stand in it. */
  function drawLines({ data }, { rectList, textList }) {
    const layoutIndex = layout.nodeIndex.length - 1
    let start = 0
    textList.forEach((line, number) => {
      start = Math.max(start, data.indexOf(line, start))
      textBoxes.layoutIndex.push(layoutIndex)
      textBoxes.bounds.push(placeOf(rectList.item(number)))
      textBoxes.start.push(start)
      textBoxes.length.push(line.length)
      start += line.length
    })
  }

  /** `mode` is that of the shadow in which a node stands: Chrome gives the shadow itself no place of its own in the list. `looks` are those of the
   * element around it. */
  function visit(node, parent, mode, looks) {
    const { nodeType } = node
    const index = nodes.nodeName.length
    const isElement = nodeType === ELEMENT_NODE
    nodes.parentIndex.push(parent)
    nodes.nodeType.push(nodeType)
    nodes.nodeName.push(textOf(node.nodeName))
    nodes.nodeValue.push(hasText(nodeType) && nodeType !== PROCESSING_INSTRUCTION_NODE ? textOf(node.data) : -1)
    nodes.backendNodeId.push(half.numberOf(node))
    nodes.attributes.push(isElement ? attributesOf(node).map(textOf) : [])
    if (mode) put(nodes.shadowRootType, index, textOf(mode))

    let own = looks
    if (isElement) {
      ask(node, index)
      own = looksOf(node)
      const box = placeOf(node.getBoundingClientRect())
      // Something without any size can still be there.
      if (box[2] || box[3] || node.getClientRects().length) draw(node, index, box, own)
    } else if (nodeType === TEXT_NODE && isDrawn(node)) {
      range.selectNodeContents(node)
      const lines = range.getClientRectsAndTexts()
      if (lines.rectList.length) {
        draw(node, index, placeOf(range.getBoundingClientRect()), looks)
        drawLines(node, lines)
      }
    } else if (nodeType === DOCUMENT_NODE) {
      if (hearsPresses(node)) nodes.isClickable.index.push(index)
      draw(node, index, [0, 0, window.innerWidth * sharpness, window.innerHeight * sharpness])
    }
    const shadow = shadowOf(node)
    for (const child of shownIn(node)) visit(child, index, (shadow ?? child.containingShadowRoot)?.mode, own)
  }
  visit(document, -1)

  const { doctype, scrollingElement: whole } = document
  return {
    strings,
    document: {
      documentURL: textOf(document.documentURI),
      title: textOf(document.title),
      baseURL: textOf(document.baseURI),
      contentLanguage: -1,
      encodingName: textOf(document.characterSet),
      publicId: textOf(doctype?.publicId),
      systemId: textOf(doctype?.systemId),
      frameId: textOf(frameIdOf(window.browsingContext)),
      nodes,
      layout,
      textBoxes,
      scrollOffsetX: scrollX * sharpness,
      scrollOffsetY: scrollY * sharpness,
      contentWidth: Math.round((whole?.scrollWidth ?? 0) * sharpness),
      contentHeight: Math.round((whole?.scrollHeight ?? 0) * sharpness),
    },
  }
}
