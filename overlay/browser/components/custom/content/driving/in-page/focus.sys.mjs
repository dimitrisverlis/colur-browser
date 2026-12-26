/* A page believes that it has the keyboard, although another page or another program has it. That it can be seen comes from outside
 * (driving/awake.sys.mjs). The engine knows only one focus for all pages of a process, and whoever moves it really takes the keyboard away from
 * the person. So nothing is moved here. The engine still writes down in such a page which element has the focus, but tells nobody. The rest is
 * done here: the page gets the events, the styles and the answers that it would get. When the person really comes to the page, the engine does
 * everything itself, and the page hears nothing of the coming and going.
 *
 * Of all documents in a page only one has the keyboard. The way to it leads from the page inwards, through the frame that has the focus in each
 * of them. A frame of another process does not see that way, so the main process tells it. */

import { clearInterval, setInterval } from 'resource://gre/modules/Timer.sys.mjs'
import { holdLook } from './looks.sys.mjs'

const FOCUS = ['blur', 'focus', 'focusin', 'focusout']
/** After these the keyboard can be somewhere else. */
const INPUT = ['keydown', 'keypress', 'keyup', 'mousedown', 'mouseup', 'touchend']
/** The engine also gives the focus to a field with `autofocus` or to something in a dialog that opens, and takes it away from what disappears.
 * Of that nobody hears anything, so somebody looks, after so many milliseconds. */
const LOOKS_EVERY = 100
const FRAMES = 'embed, frame, iframe, object'
/** The browser always shows where the keyboard is when somebody can write there. In these nobody can. */
const PRESSED = ['button', 'checkbox', 'color', 'file', 'image', 'radio', 'range', 'reset', 'submit'].map(type => `[type=${type}]`)
const WRITTEN_IN = `textarea, select, [contenteditable], input:not(${PRESSED})`

/** What has the focus in this document alone, also inside of a shadow. */
const focusedIn = view => Services.focus.getFocusedElementForWindow(view, false, {})

/** This part in another document of the same process, or nothing. */
const partIn = page => page?.getActor('CustomDriven').part('focus')
/** In all documents of the page that stand in one another in this process, the outermost one first. */
function partsAround(context) {
  while (context.embedderElement) context = context.parent
  const inside = one => {
    const part = partIn(one.currentWindowContext?.windowGlobalChild)
    return part ? [part, ...one.children.flatMap(inside)] : []
  }
  return inside(context)
}

/** Counts how often somebody has looked where the keyboard is. */
let turns = 0
/** The windows that still have to hear that the keyboard is gone → what tells them. */
const late = new WeakMap()

export default class Focus {
  static hears = ['DOMWindowCreated', 'DOMDocElementInserted']

  /** The element that has the keyboard, as far as the page knows. */
  #at = null
  /** Whether this document has it, and not one of its frames or another document. Also this is what the page knows. */
  #isIn = false
  /** Whether the way led to this document when somebody looked last, and to which of its frames it went on. */
  #wasHeld = false
  #frame = null
  /** What the main process has said. */
  #isTold = false

  /** Above the windows of all frames, and the window of this document. */
  #root = null
  #view = null
  #timer = null
  #undo = []
  /** What ends the looks of the element that has the keyboard. */
  #shown = []
  #isOurs = false
  /** The last press, until it is clear what the page has done with it. */
  #press = null
  /** The last thing was a press. Then a button does not show that it has the keyboard. */
  #isMouse = false
  /** What the engine tells changes nothing for the page. */
  #isBack = false
  #isAway = false

  constructor(actor) {
    this.actor = actor
  }

  end() {
    if (!this.#root) return
    const view = this.#view
    const element = this.#at?.deref()
    const isNews = this.#isIn && !this.#isReal
    this.#hide()
    this.#leave()
    if (!isNews) return
    const tell = () => {
      if (!late.delete(view) || view.document !== this.actor.doc) return
      if (element) for (const type of ['blur', 'focusout']) this.#tell(element, type)
      this.#tellWindow('blur')
    }
    late.set(view, tell)
    // The engine too says only a moment later that nobody sees the page any more (Document.cpp), and in Chrome that comes first.
    Services.tm.dispatchToMainThread(tell)
  }

  /** A new document, before its first script. In a frame it can take over the window of the empty one that was there first. */
  handleEvent() {
    this.start(true)
  }

  /** The page is really in front and has the keyboard. */
  get #isReal() {
    return Services.focus.activeBrowsingContext === this.actor.browsingContext?.top
  }

  /** Whether the way leads to this document or to one of its frames. */
  get isHeld() {
    const { embedderElement: frame, parent } = this.actor.browsingContext ?? {}
    if (!parent) return true
    // The document around it lives in another process.
    if (!frame) return this.#isTold
    const { documentGlobal: around } = frame
    return focusedIn(around) === frame && Boolean(partIn(around.windowGlobalChild)?.isHeld)
  }

  start(isNew = false) {
    if (this.#root) return
    this.#view = this.actor.contentWindow
    // An extension often lets go and comes back at once.
    late.get(this.#view)?.()
    this.#root = this.#view.windowRoot
    for (const type of [...FOCUS, ...INPUT]) this.#root.addEventListener(type, this.#hear, true)
    this.#root.addEventListener('pagehide', this.#goes, { mozSystemGroup: true })
    this.#teach()
    const { embedderElement: frame, parent } = this.actor.browsingContext
    // One of them looks for all documents that stand in it.
    if (!frame) this.#timer = setInterval(() => this.sync(), LOOKS_EVERY)
    if (!frame && parent) this.actor.sendAsyncMessage('awake.began')
    if (!isNew && !this.#isReal) return Services.tm.dispatchToMainThread(() => this.sync())
    // A new page begins with the keyboard. And where the person is the engine has told everything.
    const { isHeld, isIn, now } = this.#look()
    this.#at = now && new WeakRef(now)
    this.#isIn = isIn
    this.#wasHeld = isHeld
  }

  /** The root is there for all documents that come one after the other, so whoever listens there has to go with its own. The window would not do:
   * a page can take everything away that listens there (document.open). When the tab goes to another window the engine says the same, but there
   * the page stays as it is. */
  #goes = ({ inFrameSwap, target }) => {
    if (target === this.actor.doc && !inFrameSwap) this.#leave()
  }

  #leave() {
    for (const type of [...FOCUS, ...INPUT]) this.#root.removeEventListener(type, this.#hear, true)
    this.#root.removeEventListener('pagehide', this.#goes, { mozSystemGroup: true })
    clearInterval(this.#timer)
    this.#root = this.#at = this.#frame = this.#press = null
    this.#isIn = this.#isTold = this.#wasHeld = false
    for (const undo of this.#undo.splice(0)) undo()
  }

  /** What the page can ask, and what it can do by itself. */
  #teach() {
    const get = (owner, name) => Object.getOwnPropertyDescriptor(owner, name) ?? {}
    const put = (Kind, name, make) => {
      const owner = Cu.waiveXrays(Kind.prototype)
      const before = get(owner, name)
      // The page can have put something of its own there that nobody may change.
      if (!before.configurable || typeof before.value !== 'function') return
      // Without names for what it is given: the engine counts `...how` as one, and the page can see how many there are (length).
      const ours = { call() { return make(this, before.value, [...arguments]) } }.call
      // Made in this way it looks like one of the engine's: without a prototype, and as `function hasFocus() { [native code] }`.
      const value = Cu.exportFunction(ours, owner, { defineAs: name })
      Object.defineProperty(owner, name, { ...before, value })
      // It can also do that afterwards. Then ours only hands on what it is asked.
      const isOurs = now => now.configurable && Cu.unwaiveXrays(now.value) === Cu.unwaiveXrays(value)
      this.#undo.push(() => isOurs(get(owner, name)) && Object.defineProperty(owner, name, before))
    }
    const isMeant = document => Boolean(this.#root) && Cu.unwaiveXrays(document) === this.actor.doc
    // The engine's own ones, whatever the page has put under these names.
    const { Document, HTMLElement, SVGElement } = this.#view
    put(Document, 'hasFocus', (document, own) => own.call(document) || (isMeant(document) && this.isHeld))
    for (const Kind of [HTMLElement, SVGElement]) {
      for (const name of ['focus', 'blur']) {
        put(Kind, name, (element, own, how) => {
          // Not own.apply(): the page may not read our list.
          Reflect.apply(own, element, how)
          this.moved()
        })
      }
    }
  }

  /** Before the page hears it. */
  #hear = event => {
    const { composedTarget: target, isTrusted, type } = event
    if (this.#isOurs || !isTrusted) return
    if (INPUT.includes(type)) return this.#afterInput(event)
    const { doc } = this.actor
    if (target === this.#view || target === doc) return this.#hearWindow(event, target)
    if (target.ownerDocument !== doc) return
    // The person comes to this page or leaves it. The page has had the keyboard all the time, so it hears of neither.
    if (type === 'focus') this.#isBack = this.#at?.deref() === target
    if (type === 'blur') this.#isAway = focusedIn(this.#view) === target
    // Each of them comes twice, the second time as focusin and focusout.
    if (type.startsWith('focus') && type !== 'focusout' ? this.#isBack : this.#isAway) {
      if (type === 'blur') this.#show(target)
      return event.stopImmediatePropagation()
    }
    // Something else really gets it. The page hears that from the engine.
    if (type === 'blur') this.#hide()
    if (type === 'blur' || type === 'focus') this.#at = type === 'focus' ? new WeakRef(target) : null
  }
  /** The same for the document as a whole. The engine tells the document first, and then the window. */
  #hearWindow(event, target) {
    const { type } = event
    // The person has gone from one document of the page into another one.
    if (type === 'focus' && !this.#isIn) return void (this.#isIn = target === this.#view)
    event.stopImmediatePropagation()
    // Where the person has gone can be seen a moment later.
    if (type === 'blur') Services.tm.dispatchToMainThread(() => this.sync())
  }

  /** The engine moves the focus only after everybody has heard the event. What the one before has done the page hears before this one. */
  #afterInput(event) {
    const { target, type } = event
    // One of them is enough for all documents here.
    const isOutermost = !this.actor.browsingContext.embedderElement
    if (isOutermost) this.sync()
    this.#isMouse = type.startsWith('mouse')
    if (type === 'mousedown' && target.ownerDocument === this.actor.doc) this.#press = event
    if (isOutermost) Services.tm.dispatchToMainThread(() => this.sync())
  }

  /* ---- Where the keyboard is */

  /** Tells the page what the engine has changed. Whoever presses something here can call it at once, otherwise it happens a moment later. */
  sync() {
    if (!this.#root) return
    // Not every document that goes away says so. And nobody can tell one that is closed to the extension that it is over.
    if (!this.actor.manager) return clearInterval(this.#timer)
    if (!this.actor.notes?.focus) return this.end()
    const states = this.#tellAll()
    const taken = states.find(({ isTaken }) => isTaken)
    if (taken) taken.part.actor.sendAsyncMessage('awake.taken')
    else if (states.some(({ isNews }) => isNews)) this.actor.sendAsyncMessage('awake.moved')
  }
  #tellAll() {
    const turn = ++turns
    const isOver = () => turn !== turns
    const states = partsAround(this.actor.browsingContext).map(part => part.#look()).filter(Boolean)
    // Who loses it hears that first. A page that hears it can move the keyboard again, and then everything is told already.
    for (const isIn of [false, true]) for (const state of states) if (state.isIn === isIn && !isOver()) state.part.#move(state, isOver)
    return states
  }

  /** A script has moved it. In a frame the engine also changes the documents around, and only the main process can tell those of others. */
  moved() {
    this.sync()
    if (this.#root && !this.isHeld) this.actor.sendAsyncMessage('awake.moved')
  }

  /** The main process has looked whether the way leads to this document. */
  hold(isHeld) {
    this.#isTold = isHeld
    this.sync()
  }

  /** To which frame it goes on from here, by the number of its context. A script in there can have changed that. */
  frame() {
    if (this.#root) this.#tellAll()
    const element = focusedIn(this.actor.contentWindow)
    return (element?.matches(FRAMES) && element.browsingContext?.id) || null
  }
  /** Lets it go on to a frame. The engine only writes that down, as when the page itself does it. */
  give(id) {
    const frame = BrowsingContext.get(id)?.embedderElement
    if (frame && !this.#isReal) Services.focus.setFocus(frame, Services.focus.FLAG_NOSCROLL)
  }

  #look() {
    if (!this.#root || !this.actor.doc) return null
    const element = focusedIn(this.#view)
    // A press takes the keyboard to where it lands, unless the page has prevented that.
    const isPressed = Boolean(this.#press) && !this.#press.defaultPrevented
    this.#press = null
    // Then the engine has given the focus to something, and to all frames on the way. After a press beside everything it does so only in a page
    // that is really in front, or when the frame is of the same process.
    if (isPressed && element) partsAround(this.actor.browsingContext)[0].#isTold = true
    const { isHeld } = this
    const isTaken = isPressed && !isHeld && !this.#isReal
    const frame = element?.matches(FRAMES) ? element : null
    const isIn = this.#isReal ? Services.focus.focusedWindow === this.#view : isHeld && !frame
    const isNews = isIn !== this.#isIn || isHeld !== this.#wasHeld || frame !== (this.#frame?.deref() ?? null)
    return { part: this, frame, isHeld, isIn, isNews, isTaken, now: isIn && !frame ? element : null }
  }

  #move({ frame, isHeld, isIn, now }, isOver) {
    const before = this.#at?.deref() ?? null
    const isReal = this.#isReal
    // In front the engine tells the page of its elements itself, and takes the focus away from a document that the person leaves.
    if (isReal) now = before
    else if (this.#wasHeld && !isHeld) Services.focus.clearFocus(this.#view)
    this.#wasHeld = isHeld
    this.#frame = frame && new WeakRef(frame)
    if (before && before !== now) {
      this.#at = null
      this.#hide()
      this.#tell(before, 'blur', now)
      this.#tell(before, 'focusout', now)
    }
    if (this.#isIn && !isIn) {
      this.#isIn = false
      this.#tellWindow('blur')
    }
    if (isIn && !this.#isIn && !isOver()) {
      this.#isIn = true
      this.#tellWindow('focus')
    }
    if (!now || before === now || isOver()) return
    this.#at = new WeakRef(now)
    this.#show(now)
    this.#tell(now, 'focus', before)
    this.#tell(now, 'focusin', before)
  }

  /* ---- What the page notices */

  #show(element) {
    this.#hide()
    const looks = this.#isMouse && !element.matches(WRITTEN_IN) ? [':focus'] : [':focus', ':focus-visible']
    // An element with a shadow has them too when something in there has the keyboard.
    for (let host = element; host; host = host.getRootNode().host) {
      for (const look of looks) this.#shown.push(holdLook(host, look))
      for (let one = host; one; one = one.parentElement) this.#shown.push(holdLook(one, ':focus-within'))
    }
  }
  #hide() {
    for (const end of this.#shown.splice(0)) end()
  }

  /** An event that is made with all rights counts as real for the page and for the engine: a field says `change` after `blur`. */
  #tell(target, type, relatedTarget = null) {
    const view = this.#view
    if (target !== view && !target.isConnected) return
    this.#isOurs = true
    try {
      target.dispatchEvent(new view.FocusEvent(type, { bubbles: type.startsWith('focus') && type !== 'focus', composed: true, view, relatedTarget }))
    } finally {
      this.#isOurs = false
    }
  }
  #tellWindow(type) {
    for (const one of [this.actor.doc, this.#view]) this.#tell(one, type)
  }
}
