/* Where something is in a page: the element at a point, the one that has the keyboard, what is marked, what can still be scrolled, and what comes
 * after the last one that Tab finds. All of it works through frames of the same process. */

import { frameOf } from './tree.sys.mjs'

/** The element itself, or the one around a text, or the outermost one of a document. */
export const elementOf = node =>
  node.nodeType === node.ELEMENT_NODE ? node : (node.parentElement ?? node.ownerDocument?.documentElement ?? node.documentElement)

/** A point of a window as a point of the frame that this element shows, also when the frame is turned or drawn smaller. `isInside` is false on
 * its border: that belongs to the page around it. */
export function intoFrame(element, point) {
  const how = { box: 'content', relativeTo: element.ownerDocument }
  const [quad] = element.getBoxQuads(how)
  const { height = 0, width = 0 } = element.getBoxQuads({ ...how, ignoreTransforms: true })[0]?.getBounds() ?? {}
  // In a frame that cannot be seen there are no places.
  if (!width || !height) return { x: 0, y: 0, isInside: false }
  const { p1: corner, p2: right, p4: below } = quad
  const across = [(right.x - corner.x) / width, (right.y - corner.y) / width]
  const down = [(below.x - corner.x) / height, (below.y - corner.y) / height]
  const { x, y } = new element.documentGlobal.DOMMatrix([...across, ...down, corner.x, corner.y]).inverse().transformPoint(point)
  return { x, y, isInside: x >= 0 && y >= 0 && x < width && y < height }
}

/** What lies at a point of a window: the innermost element, also in shadow trees and in frames of the same process, the window that it
 * belongs to, and the point as that one counts. `foreign` is a frame of another process, and `inner` the point in it. */
export function placeOf(view, point) {
  let element = view.document.elementFromPoint(point.x, point.y)
  for (let tree; (tree = element?.openOrClosedShadowRoot) && !tree.isUAWidget(); ) {
    const inner = tree.elementFromPoint(point.x, point.y)
    if (!inner || inner === element) break
    element = inner
  }
  const frame = element && frameOf(element)
  const { isInside, ...inner } = frame ? intoFrame(element, point) : {}
  if (!isInside) return { element, view, point, foreign: null }
  return frame.docShell ? placeOf(frame.window, inner) : { element, view, point, foreign: frame, inner }
}

/** The same for the keyboard. */
export function focusOf(view) {
  const found = {}
  const element = Services.focus.getFocusedElementForWindow(view, true, found)
  const frame = element && frameOf(element)
  return { element, view: found.value ?? view, foreign: frame && !frame.docShell ? frame : null }
}
/** Only these have an editor of their own. A form also answers to the names of its fields, and these can be called like what is read here. */
const fieldOf = element => (['input', 'textarea'].includes(element?.localName) ? element : null)
export const editorOf = element => fieldOf(element)?.editor ?? null
/** Whoever is asked first what a command has to do at the place that has the keyboard. */
export const controllersOf = ({ element, view }) => fieldOf(element)?.controllers ?? view.controllers
export const canWriteIn = ({ element, view }) => Boolean(editorOf(element) || element?.isContentEditable || view.document.designMode === 'on')
/** What is marked. A field has a selection of its own. */
export const selectionOf = ({ element, view }) => editorOf(element)?.selection ?? view.getSelection()

/** Marks the line of a field in which the caret is, with the end of the line, as Chrome does it after three presses. Nothing is left to mark on an
 * empty line at the end, so it is the one before it. */
export function markLineOf(field) {
  if (field.localName === 'input') {
    field.select()
    return
  }
  const { selectionStart: caret, value } = field
  const at = caret === value.length && value.endsWith('\n') ? caret - 1 : caret
  const end = value.indexOf('\n', at)
  field.setSelectionRange(value.slice(0, at).lastIndexOf('\n') + 1, end < 0 ? value.length : end + 1)
}

/** On an empty line of a part that can be written in, three presses mark its break. Whoever writes over that writes at the end of the line above.
 * In Chrome nothing is marked there. */
export function leaveEmptyLine(selection) {
  if (selection.isCollapsed) return
  const range = selection.getRangeAt(0)
  if (!String(range) && !range.cloneContents().querySelector(':not(br)')) selection.collapseToStart()
}

/* ---- Scrolling */

/** Where a box would go. It moves only in the directions in which there is still room. */
function roomIn(box, { overflowX, overflowY }, left, top) {
  const goes = (how, way, now, least, most) => (!/hidden|clip/.test(how) && (way < 0 ? now > least : way > 0 && now < most) ? way : 0)
  return {
    left: goes(overflowX, left, box.scrollLeft, box.scrollLeftMin, box.scrollLeftMax),
    top: goes(overflowY, top, box.scrollTop, box.scrollTopMin, box.scrollTopMax),
  }
}

/** What holds for the page as a whole stands at <html>, or at <body> when nothing stands there. */
function styleOfPage({ body, defaultView: view, documentElement }) {
  const style = view.getComputedStyle(documentElement)
  return body && style.overflowX === 'visible' && style.overflowY === 'visible' ? view.getComputedStyle(body) : style
}

/** Moves the first box around an element that has room, at once. Gives back whether that is all, or somebody around it has to go on. */
export function scrollFrom(start, left, top) {
  for (let element = start; element; ) {
    const { documentGlobal: view, ownerDocument: page } = element
    const root = page.scrollingElement ?? page.documentElement
    const isRoot = element === root || element === page.documentElement
    const style = isRoot ? styleOfPage(page) : view.getComputedStyle(element)
    const box = isRoot ? root : element
    const way = roomIn(box, style, left, top)
    if (way.left || way.top) {
      box.scrollBy({ ...way, behavior: 'instant' })
      return true
    }
    const isKept =
      (top && box.scrollTopMax && style.overscrollBehaviorY !== 'auto') || (left && box.scrollLeftMax && style.overscrollBehaviorX !== 'auto')
    if (!isRoot && isKept) return true
    if (isRoot) element = view.browsingContext.embedderElement
    // What is fixed to the window does not move with the boxes around it.
    else if (style.position === 'fixed') element = root
    else element = element.assignedSlot ?? element.parentElement ?? element.getRootNode().host
  }
  return false
}

/* ---- Tab */

function* elementsIn(tree) {
  for (const element of tree.querySelectorAll('*')) {
    yield element
    if (element.openOrClosedShadowRoot) yield* elementsIn(element.openOrClosedShadowRoot)
  }
}

/** Of several radio buttons Tab only knows the one that is chosen. */
function isPassedOver({ checked, form, name, ownerDocument, type }) {
  if (type !== 'radio' || checked || !name) return false
  return [...ownerDocument.querySelectorAll('input[type=radio]:checked')].some(one => one.name === name && one.form === form)
}
const isStop = element => element.tabIndex >= 0 && Services.focus.elementIsFocusable(element, 0) && !isPassedOver(element)

/** Whether Tab finds nothing more in this document. Whatever has a number of its own (tabindex) comes first, in this order. */
export function isAtEnd({ document }, from, isBack) {
  const rank = ({ tabIndex }) => (tabIndex > 0 ? tabIndex : Infinity)
  let isPast = false
  for (const element of elementsIn(document)) {
    if (element === from) isPast = true
    else if (isStop(element)) {
      const isLater = !from || (rank(element) === rank(from) ? isPast : rank(element) > rank(from))
      if (isLater !== isBack) return false
    }
  }
  return true
}
