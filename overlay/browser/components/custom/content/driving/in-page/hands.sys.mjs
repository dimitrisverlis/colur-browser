/* The mouse, the fingers and what is dragged by an extension inside of a page. The keyboard has a file of its own (keyboard.sys.mjs). The main
 * process says what has to happen (driving/hands.sys.mjs). The events are made here, in the page's own process, and our window hears nothing of
 * them. For the page they are those of a person.
 *
 * One of these works for all frames of its process, because the engine itself finds the right one. Of a frame of another website it only
 * says that it lies there, and the main process goes on in that frame. Nothing here moves the real mouse or the real keyboard, and another
 * page in the same process notices nothing. */

import { ALT, CTRL, Keyboard, META, SHIFT } from './keyboard.sys.mjs'
import { editorOf, elementOf, focusOf, intoFrame, leaveEmptyLine, markLineOf, placeOf, scrollFrom } from './places.sys.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { ExtensionContent: 'resource://gre/modules/ExtensionContent.sys.mjs' })

const drags = Cc['@mozilla.org/widget/dragservice;1'].getService(Ci.nsIDragService)
const isWindows = Services.appinfo.OS === 'WINNT'

/** The numbers of the mouse, the pen and the first finger. The mouse of the person has 0. With that number a page that holds the pointer of the
 * extension would hold the one of the person too, also from behind (PointerEventHandler.cpp). So this mouse has 1, as every mouse in Chrome.
 * Pens and fingers have another number each time anyway. Theirs are high, because those of the person begin at the bottom. */
const POINTERS = { mouse: 1, pen: 0x5eee }
const FIRST_FINGER = 0x7000

/** The number of each button for the engine, and what it is worth among those that are down. */
const BUTTONS = { none: [0, 0], left: [0, 1], middle: [1, 4], right: [2, 2], back: [3, 8], forward: [4, 16] }

/** The engine counts Meta and Shift the other way round (nsIDOMWindowUtils). */
const forEngine = modifiers => (modifiers & (ALT | CTRL)) | (modifiers & SHIFT ? 4 : 0) | (modifiers & META ? 8 : 0)
const flagsOf = modifiers => ({
  altKey: Boolean(modifiers & ALT), ctrlKey: Boolean(modifiers & CTRL), metaKey: Boolean(modifiers & META), shiftKey: Boolean(modifiers & SHIFT),
})

/** What may be done with something that is dragged, in the numbers of Chrome's protocol and in those of the engine. */
const EFFECTS = { none: 0, copy: 1, link: 2, copyLink: 3, move: 16, copyMove: 17, linkMove: 18, all: 19 }
const ACTIONS = { copy: 1, move: 2, link: 4 }
const nameIn = (names, value) => Object.keys(names).find(name => names[name] === value)

/** Whatever a press, a key or something that is dragged can bring about. */
const EVENTS = [
  'auxclick', 'beforeinput', 'click', 'compositionend', 'compositionstart', 'compositionupdate', 'contextmenu', 'copy', 'cut', 'dblclick', 'drag',
  'dragend', 'dragenter', 'dragexit', 'dragleave', 'dragover', 'dragstart', 'drop', 'keydown', 'keypress', 'keyup', 'mousedown', 'mousemove',
  'mouseout', 'mouseover', 'mouseup', 'paste', 'pointerdown', 'pointermove', 'pointerout', 'pointerover', 'pointerup', 'touchcancel', 'touchend',
  'touchmove', 'touchstart', 'wheel',
]

/** With each of these a page may do for a while what only a person may bring about (NotifyTargetUserActivation in EventStateManager.cpp). */
const COUNTING = ['keydown', 'pointerdown', 'pointerup']

/** The engine and our window listen to the same events after the page. */
const AFTER_PAGE = { mozSystemGroup: true }
const BEFORE_ENGINE = { mozSystemGroup: true, capture: true }

const prevent = event => event.preventDefault()
const stop = event => event.stopPropagation()
/** Also for whoever listens at the same place. */
const stopAll = event => event.stopImmediatePropagation()
const hide = event => {
  event.stopImmediatePropagation()
  event.preventDefault()
}

/** Does something, and somebody listens meanwhile. `types` are names of events with spaces between. */
function whileHearing(target, types, listener, how, work) {
  for (const type of types.split(' ')) target.addEventListener(type, listener, how)
  try {
    return work()
  } finally {
    for (const type of types.split(' ')) target.removeEventListener(type, listener, how)
  }
}

/* ---- A mark of Chrome that the engine cannot make */

/** The worlds of content scripts, and what sets the mark in each of them. */
const markers = new WeakMap()
const MARKER = `(() => {
  let now = 0
  const kept = new WeakMap()
  const { get, ...how } = Object.getOwnPropertyDescriptor(PointerEvent.prototype, 'twist')
  Object.defineProperty(PointerEvent.prototype, 'twist', { ...how, get() {
    if (now && this.isTrusted && !kept.has(this) && /^pointer(down|up|move)$/.test(this.type)) kept.set(this, now)
    return kept.get(this) ?? get.call(this)
  } })
  return value => { now = value }
})()`

/** The engine's own call has no place for "twist". Extensions mark their presses with it, so that their own scripts in the page know them again.
 * So these read what was sent, and the page reads 0. */
function mark(view, id, value) {
  for (const { docShell, window } of view.browsingContext.getAllBrowsingContextsInSubtree()) {
    const world = docShell && lazy.ExtensionContent.getContextByExtensionId(id, window)?.sandbox
    if (!world) continue
    if (!markers.has(world)) markers.set(world, Cu.evalInSandbox(MARKER, world))
    markers.get(world)(value)
  }
}

/* ---- */

export default class Hands {
  /** The documents that are open to the extension, by the numbers of their windows. */
  #open = new Set()
  /** The buttons that are down, and where the mouse is. */
  #down = new Set()
  #at = null
  /** What is dragged, as the engine keeps it. `isTheirs`: the extension carries it further by itself (Input.setInterceptDrags). */
  #drag = null
  #isTheirs = false
  /** The place in a shadow tree over which it is now. */
  #inTree = null
  /** Where each finger is. */
  #fingers = new Map()
  /** The page hears nothing of what is made now. */
  #isSilent = false

  constructor(actor) {
    this.actor = actor
  }

  end() {
    if (!this.#hasSize) return
    this.#keyboard.settle()
    if (this.#drag) this.#endDrag(this.#at, 0, { isCancelled: true })
    // Somebody has stopped in the middle of a press. Nobody wants the click now.
    this.#letGo()
  }

  /** Everything comes this way. The main process says each time which documents are open to the extension. { isLost }: the page cannot hear it
   * yet. */
  async carryOut({ open, what, ...data }) {
    this.#open = new Set(open)
    if (this.#isBlank) return { isLost: true }
    try {
      return (await this[what](data)) ?? null
    } catch (error) {
      // A page can take itself away because of the first half of a press. Then the second one means nothing any more.
      if (error.inFull || this.#hasSize) throw error
      return null
    }
  }

  /** A page has none until its styles have arrived, and in a frame that is hidden. Any other question about it would make the page draw itself
   * too early. */
  get #hasSize() {
    const { document, windowUtils } = this.view ?? {}
    return Boolean(document?.documentElement) && windowUtils.getBoundsWithoutFlushing(document.documentElement).width > 0
  }
  /** Nobody can see the page yet. Until then nothing lies at any point of it for the engine, and it refuses what is meant for it (PresShell.cpp,
   * GetWidget in nsContentUtils.cpp). What has loaded and is still without any size stays so. It can have the keyboard all the same. */
  get #isBlank() {
    return this.#hasSize ? this.#utils.paintingSuppressed : this.view?.document.readyState !== 'complete'
  }

  /** Nothing when the document has gone, for example while it showed a message. */
  get view() {
    try {
      return this.actor.contentWindow
    } catch {
      return null
    }
  }
  get #utils() {
    return this.view.windowUtils
  }
  /** Above the windows of all frames: whoever listens here hears everything before the page does, or after it. */
  get #root() {
    return this.actor.docShell.chromeEventHandler
  }

  /* ---- How an event is made */

  #isOpen = view => this.#open.has(view.windowGlobalChild?.innerWindowId)

  /** Why nothing can be done at a place: a frame of another process lies there, and the main process has to go on in it ({ frame }), or the
   * document is closed to the extension ({ closed }, the number of the frame). */
  hindranceAt({ foreign, inner, view }) {
    if (foreign) return { frame: { id: foreign.id, ...inner } }
    return this.#isOpen(view) ? null : { closed: view.browsingContext.id }
  }

  /** Looks at everything before the page does. A listener of the page can bring something else under the mouse, or give it the keyboard,
   * between two events of one press. If that is closed to the extension, the event ends here. */
  #watch = event => {
    const { altKey, composedTarget, ctrlKey, isTrusted, key, metaKey, type } = event
    if (!isTrusted) return
    const view = composedTarget.documentGlobal ?? composedTarget
    if (this.#isSilent || !this.#isOpen(view)) {
      hide(event)
      return
    }
    // Two parts of the engine listen above the windows. One would show the words of an element in our window, and leave the page for whatever is
    // let go where nobody takes it, even search for it in the web (nsDocShellTreeOwner.cpp). The other would open the field for finding, and
    // take the keyboard away from the person (FindBarChild.sys.mjs).
    const isForFinding = () => (ctrlKey ? key.toLowerCase() === 'f' : !altKey && !metaKey && [...key].length === 1 && key !== ' ')
    const isHeard = ['dragover', 'drop', 'mousemove'].includes(type) || (type === 'keypress' && isForFinding())
    if (isHeard) view.addEventListener(type, stop, { ...AFTER_PAGE, once: true })
    if (COUNTING.includes(type)) this.actor.sendAsyncMessage('hands.pressed')
  }

  /** Lets the page hear something as if it came from outside. */
  act(work) {
    const root = this.#root
    const utils = this.#utils
    const level = utils.microTaskLevel
    for (const type of EVENTS) root.addEventListener(type, this.#watch, true)
    // A message of the main process is a script for the engine, and promises wait until it has ended. Those of the page do not.
    utils.microTaskLevel = 0
    try {
      return work()
    } finally {
      for (const type of EVENTS) root.removeEventListener(type, this.#watch, true)
      try {
        // In a page behind others the engine moves the focus and tells nobody.
        if (this.view && this.actor.notes?.focus) this.actor.part('focus').sync()
      } finally {
        utils.microTaskLevel = level
      }
    }
  }

  /* For the keyboard: somebody listens above the windows of all frames while it does something. */

  /** The page does not hear these events, and the engine does nothing because of them. */
  whileHiding = (types, work) => whileHearing(this.#root, types, hide, true, work)
  /** Only the page does not hear them. */
  whileHushing = (types, work) => whileHearing(this.#root, types, stopAll, true, work)
  /** The page has heard it, and the engine does not know yet what to do. */
  beforeEngine = (type, listener, work) => whileHearing(this.#root, type, listener, BEFORE_ENGINE, work)
  /** Last of all. */
  afterPage = (type, listener, work) => whileHearing(this.#root, type, listener, AFTER_PAGE, work)

  /** The numbers of a command count from the corner of what is seen, those of the engine from the corner of the window. In a page that
   * somebody has made larger with two fingers this is not the same. */
  #pointOf({ x, y }) {
    if (this.actor.browsingContext.parent) return { x, y }
    const { offsetLeft, offsetTop } = this.view.visualViewport
    return { x: x + offsetLeft, y: y + offsetTop }
  }

  /* ---- Questions about places */

  place = event => this.hindranceAt(placeOf(this.view, this.#pointOf(event)))

  /** The point in a frame that is known, wherever it lies. */
  convert({ id, ...event }) {
    const frames = [BrowsingContext.get(id)?.embedderElement]
    if (!frames[0]) return null
    while (frames[0].documentGlobal !== this.view) frames.unshift(frames[0].documentGlobal.browsingContext.embedderElement)
    const { x, y } = frames.reduce((point, element) => intoFrame(element, point), this.#pointOf(event))
    return { x, y }
  }

  /** Whether the mouse of the extension rests on a link to this address. */
  isOnLink({ address }) {
    const link = this.#at && placeOf(this.view, this.#at).element?.closest(':is(a, area):any-link')
    if (!link) return { isThere: false }
    // In a drawing the address of a link is an object, and not always the whole address.
    const uri = Services.io.newURI(link.href.animVal ?? link.href, null, link.baseURIObject)
    return { isThere: Services.io.createExposableURI(uri).displaySpec === address }
  }

  /** Whether the keyboard is in a frame of another process. */
  isElsewhere = () => ({ isThere: Boolean(focusOf(this.view).foreign) })

  /* ---- The mouse */

  /** The engine's own call. It has to know that the event is made: otherwise it throws it away as long as the page has not been drawn a few
   * times (PresShell.cpp), and makes a drag of Windows out of whatever is dragged. */
  #send(type, { x, y }, { button = 'none', force, modifiers = 0, pointerType }, more, how) {
    const [identifier, inputSource] = pointerType === 'pen' ? [POINTERS.pen, 2] : [POINTERS.mouse, 1]
    const event = { identifier, inputSource, button: BUTTONS[button][0], modifiers: forEngine(modifiers), ...more }
    // Without a number the engine takes the usual one.
    if (force) event.pressure = force
    return this.view.synthesizeMouseEvent(type, x, y, event, { isDOMEventSynthesized: true, ...how })
  }
  /** Tells the page only what the mouse is over now. */
  #hover = (point, event, buttons = 0) =>
    this.#send('mousemove', point, { ...event, button: 'none' }, { buttons }, { isWidgetEventSynthesized: true })

  /** A move, a press or a release. It answers { frame } when a frame of another process lies there: then nothing has happened yet. */
  mouse(event) {
    const { isHeld, twist, type } = event
    const point = this.#pointOf(event)
    const hindrance = this.hindranceAt(placeOf(this.view, point))
    // While something is held everything belongs to the document in which that began.
    const isFree = !isHeld && !this.#down.size
    if (isFree && hindrance?.frame) {
      this.#at = point
      this.act(() => this.#hover(point, event))
      return hindrance
    }
    if (hindrance?.closed) {
      if (type === 'mousePressed') return hindrance
      if (isFree) return null
    }
    const work = { mouseMoved: this.#move, mousePressed: this.#press, mouseReleased: this.#release }[type]
    if (!twist) return work(point, event)
    const { own } = this.actor.notes
    mark(this.view, own, twist)
    try {
      return work(point, event)
    } finally {
      if (this.view) mark(this.view, own, 0)
    }
  }

  /** The mouse has gone to a frame of another process. What is held here holds it too. */
  leave() {
    if (!this.#at || this.#drag || this.#down.size) return
    this.#at = null
    this.act(() => this.#send('mousecancel', { x: 0, y: 0 }, {}))
  }

  /** What hangs on the mouse. What came from outside does not. */
  get #carried() {
    return this.#down.size ? this.#drag : null
  }

  #move = (point, event) => {
    const { intercept, modifiers } = event
    this.#at = point
    if (this.#carried) return this.#isTheirs ? null : this.#dragTo(point, modifiers)
    const { dragSession: before } = this.#utils
    this.act(() => this.#tellMove(point, event))
    // The engine itself begins to drag as soon as the mouse has gone far enough. From then on it hears of no mouse any more.
    const drag = this.view && this.#utils.dragSession
    if (!drag || drag === before) return null
    this.#drag = drag
    this.#isTheirs = Boolean(intercept)
    return intercept ? { drag: this.dragged() } : this.#dragTo(point, modifiers)
  }

  /** When something begins to be dragged the engine says so before the page has heard of the move. In Chrome the move comes first, and Playwright
   * looks for what is dragged only after it. So the page hears the move while "dragstart" waits, and not a second time afterwards. */
  #tellMove(point, { button = 'none', buttons = 0, ...event }) {
    const move = () => this.#send('mousemove', point, event, { buttons: buttons | BUTTONS[button][1] })
    let isTold = false
    const tellFirst = () => {
      move()
      isTold = true
    }
    const hideSecond = event => isTold && hide(event)
    whileHearing(this.#root, 'mousemove pointermove', hideSecond, true, () => whileHearing(this.#root, 'dragstart', tellFirst, true, move))
  }

  #press = (point, event) => {
    const { button = 'none', buttons = 0, clickCount = 0, modifiers = 0 } = event
    const now = buttons | BUTTONS[button][1]
    // The engine drags only one thing at a time, and somebody has forgotten this one.
    if (this.#drag && !this.#carried) this.cancelDrag()
    this.#at = point
    this.#down.add(button)
    const press = () =>
      this.act(() => {
        // Nobody presses something without coming there first. Chrome tells the page so too.
        this.#hover(point, event, now)
        const send = () => this.#send('mousedown', point, event, { buttons: now, clickCount })
        if (button === 'left' && clickCount > 2 && !(modifiers & SHIFT)) this.#markLine(send)
        else send()
      })
    // Our window would show its round sign for scrolling (AutoScrollChild.sys.mjs). It listens at the root, so this stops it one step above.
    if (button === 'middle') whileHearing(this.actor.docShell.messageManager, 'mousedown', stop, BEFORE_ENGINE, press)
    else press()
    if (button === 'right' && !isWindows) this.#tellMenu(point, event, now)
    return null
  }

  /** The third press marks what it marks in Chrome. In the empty part of a field, below its text, the engine marks nothing. Extensions press the
   * middle of a field and write over what is marked, and would write behind the old text. */
  #markLine(press) {
    let pressed = null
    const hear = event => void (pressed = event.defaultPrevented ? null : event.composedTarget)
    whileHearing(this.#root, 'mousedown', hear, AFTER_PAGE, press)
    if (!pressed || !this.view) return
    const { element, view } = focusOf(this.view)
    if (element === pressed && editorOf(element)) markLineOf(element)
    else if (element?.isContentEditable && element.contains(pressed)) leaveEmptyLine(view.getSelection())
  }

  #release = (point, event) => {
    const { button = 'none', buttons = 0, clickCount = 0, effect, modifiers } = event
    const isNew = this.#at?.x !== point.x || this.#at?.y !== point.y
    const now = buttons & ~BUTTONS[button][1]
    this.#at = point
    if (this.#carried) {
      this.#endDrag(point, modifiers, { effect, isCancelled: this.#isTheirs })
      return null
    }
    this.#down.delete(button)
    this.act(() => {
      if (isNew) this.#hover(point, event, now)
      this.#send('mouseup', point, event, { buttons: now, clickCount })
    })
    if (button === 'right' && isWindows && this.view) this.#tellMenu(point, event, now)
    if (!now) this.#letGo()
    return null
  }

  /** The page gets its "contextmenu", and our window shows no menu. */
  #tellMenu(point, event, buttons) {
    const tell = () => this.act(() => this.#send('contextmenu', point, event, { buttons, clickCount: 0 }))
    this.beforeEngine('contextmenu', prevent, tell)
  }

  /** The engine still waits for the release of what is down: after something was dragged, and when another button was let go because no click
   * shall come ("press and hold" of Claude). The next move would begin to drag, and the next release would click. The page hears nothing. */
  #letGo() {
    const buttons = [...this.#down]
    this.#down.clear()
    if (!this.view) return
    this.#isSilent = true
    try {
      for (const button of buttons) this.act(() => this.#send('mouseup', this.#at, { button }, { buttons: 0, clickCount: 0 }))
    } finally {
      this.#isSilent = false
    }
  }

  /* ---- The wheel */

  /** The page hears of it, and then the box under the mouse moves, at once and exactly so far. The engine itself would glide, stop after one
   * screen, not move at all in a page behind others, zoom with Ctrl, and go back in the history with Alt. { goesOn }: the page around has to
   * scroll. */
  async wheel(event) {
    await this.#drawn()
    if (!this.view) return null
    const { deltaX = 0, deltaY = 0, modifiers = 0 } = event
    const { innerHeight, innerWidth } = this.view
    const point = this.#pointOf(event)
    if (!(point.x >= 0 && point.y >= 0 && point.x < innerWidth && point.y < innerHeight)) return { isOutside: true }
    const { closed, frame } = this.hindranceAt(placeOf(this.view, point)) ?? {}
    if (frame) return { frame }
    // A closed frame hears nothing of it, and does not scroll. The page around it does.
    if (closed) return this.scrollAround({ id: closed, deltaX, deltaY })
    const heard = this.#tellWheel(point, deltaX, deltaY, modifiers)
    // Until a page was drawn a few times the engine throws away what is not marked as made, and here there is no such mark (PresShell.cpp).
    if (!heard) return { isLost: true }
    if (heard.isPrevented || modifiers & (ALT | CTRL)) return null
    return { goesOn: !scrollFrom(elementOf(heard.target), deltaX, deltaY) }
  }
  /** The place that was written in comes into sight only with the next picture of the page. That would take back a part of the way. Chrome waits
   * for the picture too. */
  async #drawn() {
    if (!this.#keyboard.hasWritten) return
    this.#keyboard.hasWritten = false
    const { view } = this
    await new Promise(resolve => {
      view.requestAnimationFrame(resolve)
      // Should nothing be drawn at all.
      view.setTimeout(resolve, 100)
    })
  }

  #tellWheel({ x, y }, deltaX, deltaY, modifiers) {
    const { devicePixelRatio } = this.view
    const [right, down] = [deltaX * devicePixelRatio, deltaY * devicePixelRatio]
    const lines = [Math.trunc(right), Math.trunc(down)]
    let heard = null
    const hear = event => {
      heard = { isPrevented: event.defaultPrevented, target: event.composedTarget }
      event.preventDefault()
    }
    const turn = () => this.act(() => this.#utils.sendWheelEvent(x, y, right, down, 0, 0, forEngine(modifiers), ...lines, 0))
    // What nobody but the engine listens to cannot be prevented. So there is one more listener, only for this moment: as long as it stands
    // there, the scrolling of the person waits for the page.
    const watched = () => whileHearing(this.#root, 'wheel', () => {}, { passive: false }, turn)
    // Otherwise it would go where the last one went.
    ChromeUtils.endWheelTransaction(this.view)
    whileHearing(this.#root, 'wheel', hear, { ...BEFORE_ENGINE, passive: false }, watched)
    return heard
  }

  /** Around a frame that could not move any further. */
  scrollAround({ id, deltaX = 0, deltaY = 0 }) {
    const element = BrowsingContext.get(id)?.embedderElement
    return { goesOn: Boolean(element) && !scrollFrom(element, deltaX, deltaY) }
  }

  /* ---- What is dragged */

  /** Tells an element of it. The engine puts in what is dragged, and makes "dragenter" and "dragleave" by itself. */
  #tellDrag(type, place, modifiers) {
    const { element, point: { x, y }, view } = place
    const before = this.#inTree
    if (before && before.element !== element && ['dragexit', 'dragover'].includes(type)) {
      this.#inTree = null
      this.#tellInTree('dragleave', before, modifiers)
    }
    if (!element || !this.#isOpen(view)) return
    if (element.getRootNode() !== view.document) {
      this.#tellInTree(type === 'dragexit' ? 'dragleave' : type, place, modifiers)
      return
    }
    // Here the engine wants pixels of the screen.
    const screen = view.windowUtils.toScreenRect(x, y, 0, 0)
    const how = { ...this.#aboutDrag(type, place, modifiers), screenX: Math.round(screen.x), screenY: Math.round(screen.y), dataTransfer: null }
    view.windowUtils.dispatchDOMEventViaPresShellForTesting(element, new view.DragEvent(type, how))
  }
  #aboutDrag = (type, { point: { x, y }, view }, modifiers) => ({
    bubbles: true, cancelable: true, composed: true, view, clientX: Math.round(x), clientY: Math.round(y), buttons: type === 'drop' ? 0 : 1,
    ...flagsOf(modifiers),
  })

  /** The engine refuses whatever lies in a shadow tree. There only the listeners of the page hear of it, and their answer is carried over. */
  #tellInTree(type, place, modifiers) {
    const { element, view } = place
    const drag = this.#drag
    const { dataTransfer: data } = drag
    if (type === 'dragover' && !this.#inTree) {
      // The last thing that the engine knows of lies outside, and has been left.
      this.#tellDrag('dragexit', { ...place, element: view.document.documentElement }, modifiers)
      this.#inTree = place
      this.#tellInTree('dragenter', place, modifiers)
    }
    const copy = data.mozCloneForEvent(type)
    copy.dropEffect = { dragleave: 'none', drop: data.dropEffect }[type] ?? 'copy'
    const isTaken = !element.dispatchEvent(new view.DragEvent(type, { ...this.#aboutDrag(type, place, modifiers), dataTransfer: copy }))
    if (type !== 'dragover') return
    drag.canDrop = isTaken
    data.dropEffect = isTaken ? copy.dropEffect : 'none'
    drag.dragAction = ACTIONS[data.dropEffect] ?? 0
  }

  #dragTo(point, modifiers = 0) {
    const drag = this.#drag
    const { sourceNode } = drag
    this.act(() => {
      if (sourceNode?.isConnected) this.#tellDrag('drag', { element: elementOf(sourceNode), point, view: sourceNode.documentGlobal }, modifiers)
      if (!this.view || this.#utils.dragSession !== drag) return
      // Each place says anew whether something can be let go there.
      drag.canDrop = false
      this.#tellDrag('dragover', placeOf(this.view, point), modifiers)
    })
    return { isDragging: true }
  }

  /** `effect` is what a frame of another process has taken it for. */
  #endDrag(point, modifiers = 0, { effect = 0, isCancelled = false } = {}) {
    const drag = this.#drag
    this.#isTheirs = false
    this.act(() => {
      try {
        const place = placeOf(this.view, point)
        const isTaken = !isCancelled && !effect && drag.canDrop && drag.dragAction && this.#isOpen(place.view)
        if (isCancelled) drag.userCancelled()
        this.#tellDrag(isTaken ? 'drop' : 'dragexit', place, modifiers)
        if (!isTaken) {
          drag.canDrop = Boolean(effect)
          drag.dragAction = effect
          drag.dataTransfer.dropEffect = nameIn(ACTIONS, effect) ?? 'none'
        }
        const screen = this.#utils.toScreenRectInCSSUnits(point.x, point.y, 0, 0)
        if (drag.sourceNode) drag.setDragEndPointForTests(screen.x, screen.y)
      } finally {
        this.#drag = this.#inTree = null
        drag.endDragSession(true, forEngine(modifiers))
      }
    })
    this.#letGo()
  }

  /** { isFree }: no button is down any more. */
  cancelDrag() {
    if (this.#drag) this.#endDrag(this.#at, 0, { isCancelled: true })
    return { isFree: !this.#down.size }
  }

  /** What is in it, as Chrome's protocol says it. Pictures and files are left out. */
  dragged() {
    if (!this.#drag) return null
    const { dataTransfer: data } = this.#drag
    const types = [...data.types].filter(type => !/^(text\/_moz|application\/x-moz|Files$)/.test(type))
    const items = types.map(mimeType => ({ mimeType, data: data.getData(mimeType) }))
    return { items, dragOperationsMask: EFFECTS[data.effectAllowed] ?? EFFECTS.all }
  }

  /** Something that comes from outside (Input.dispatchDragEvent), or from a frame of another process. { effect }: what the page takes it for. */
  drag(event) {
    const { data, modifiers, type } = event
    const point = this.#pointOf(event)
    const place = placeOf(this.view, point)
    const isCancelled = type === 'dragCancel'
    const hindrance = isCancelled ? null : this.hindranceAt(place)
    if (hindrance) return hindrance
    if (!this.#drag && isCancelled) return null
    if (!this.#drag) this.#beginDrag(data)
    this.#at = point
    if (!isCancelled) this.#dragTo(point, modifiers)
    const effect = this.#drag?.canDrop ? this.#drag.dragAction : 0
    if (this.#drag && (isCancelled || type === 'drop')) this.#endDrag(point, modifiers, { isCancelled })
    return { effect }
  }
  #beginDrag({ dragOperationsMask, items }) {
    const { DataTransfer } = this.view
    const allowed = dragOperationsMask & EFFECTS.all
    const actions = Object.keys(ACTIONS).filter(name => allowed & EFFECTS[name])
    drags.startDragSessionForTests(this.view, actions.reduce((sum, name) => sum | ACTIONS[name], 0))
    const data = new DataTransfer()
    for (const item of items) data.setData(item.mimeType, item.data)
    // Without this nothing may be let go anywhere.
    data.effectAllowed = nameIn(EFFECTS, allowed)
    this.#drag = this.#utils.dragSession
    this.#drag.dataTransfer = data
  }

  /* ---- The keyboard (keyboard.sys.mjs) */

  #keyboard = new Keyboard(this)
  key = event => this.#keyboard.key(event)
  text = event => this.#keyboard.text(event)
  compose = event => this.#keyboard.compose(event)
  paste = event => this.#keyboard.paste(event)
  goAround = event => this.#keyboard.goAround(event)

  /* ---- Fingers */

  /** Each finger that comes or goes has an event of its own, as in Chrome. The engine scrolls nothing because of them. */
  touch({ modifiers = 0, touchPoints, type }) {
    const fingers = this.#fingers
    const points = touchPoints.map(point => ({ ...point, ...this.#pointOf(point) }))
    const hindrance = type === 'touchStart' && points.map(point => this.hindranceAt(placeOf(this.view, point))).find(one => one?.closed)
    if (hindrance) return hindrance
    const about = ({ force = 1, id, radiusX = 1, radiusY = 1, rotationAngle = 0, tiltX = 0, tiltY = 0, twist = 0, x, y }) => ({
      identifier: FIRST_FINGER + id, offsetX: Math.round(x), offsetY: Math.round(y), pressure: force, rotationAngle, twist,
      radiiX: Math.max(1, Math.round(radiusX)), radiiY: Math.max(1, Math.round(radiusY)), tiltX: Math.round(tiltX), tiltY: Math.round(tiltY),
    })
    const tell = (what, all) => {
      const { view } = this
      if (all.length && view) this.act(() => view.synthesizeTouchEvent(what, all.map(about), forEngine(modifiers), { isDOMEventSynthesized: true }))
    }
    if (type === 'touchStart') {
      for (const point of points) tell('touchstart', [...fingers.set(point.id, point).values()])
      return null
    }
    if (type === 'touchMove') {
      for (const point of points) fingers.set(point.id, point)
      tell('touchmove', [...fingers.values()])
      return null
    }
    const gone = [...fingers.values()].filter(({ id }) => !points.length || points.some(point => point.id === id))
    for (const { id } of gone) fingers.delete(id)
    if (type === 'touchCancel') tell('touchcancel', gone)
    else for (const finger of gone) tell('touchend', [finger])
    return null
  }
}
