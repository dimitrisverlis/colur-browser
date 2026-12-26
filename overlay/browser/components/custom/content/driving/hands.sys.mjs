/* The hands of an extension in a page: the mouse, the keyboard, fingers, and things that are dragged (Input of Chrome's protocol). Every event
 * is made in the page's own process (in-page/hands.sys.mjs), never through our window: there it could press our own questions and buttons.
 * Here stands what one process alone cannot know: in which frame a point lies, which one has the keyboard, and what comes after what. */

import { ExtensionParent } from 'resource://gre/modules/ExtensionParent.sys.mjs'
import { setTimeout } from 'resource://gre/modules/Timer.sys.mjs'
import { endGuard, guard, stay } from './beside-person.sys.mjs'
import { ownerOf, refusalOfAddress } from './closed.sys.mjs'
import { Drivers } from './drivers.sys.mjs'
import { GONE, check, refuse } from './errors.sys.mjs'
import { BUTTONS, checkGesture, readComposition, readDrag, readKey, readMouse, readText, readTouch, wrong } from './hands-checks.sys.mjs'

/** The windows of the engine's own functions for extensions. */
const { windowTracker } = ExtensionParent.apiManager.global

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

/** Something that needs a moment is tried again so often, with so many milliseconds between. */
const TRIES = 20
const PAUSE = 25
/** One step of a gesture. */
const STEP = 16

/** Chrome has no words for a frame in which nothing may be pressed. These are the ones for a page whose owner says nothing about it. */
const CLOSED = 'Cannot access contents of the page. Extension manifest must request permission to access the respective host.'

/** What each extension has copied with its keys. The clipboard of the person stays with the person. */
const clipboards = new WeakMap()

/** The outermost frame of the process in which the page around a frame lives. */
function rootAround(frame) {
  let outer = frame.parent
  while (outer?.parent && !outer.currentWindowGlobal?.isProcessRoot) outer = outer.parent
  return outer
}

/** The frame of another process that a document has named ({ frame }), and the point in it. A process may name only what lies in its own
 * documents: one that has been taken over could send a press or a text into another website, or round in circles for ever. */
function frameIn(context, { id, x, y }) {
  const frame = BrowsingContext.get(id)
  return frame && rootAround(frame) === context ? { context: frame, point: { x, y } } : null
}

export default class Hands {
  /** What is still under way. */
  #last = null
  /** The frames under the mouse, from the page inwards: one for each process. */
  #over = []
  /** The document in which a button went down. Until the last one is up again everything belongs to it, wherever the mouse is. */
  #held = null
  /** The frame of another process over which something is dragged, and the document in which something is that came from outside. */
  #target = null
  #guest = null
  /** Whether the extension carries further by itself what it begins to drag. */
  #isIntercepting = false
  /** The fingers that are down, by their numbers, and the document that they are on. */
  #fingers = new Set()
  #touched = null
  /** The last press in the page came from the person. */
  #isByPerson = false
  /** The extension has let go, and the page may not have heard of it yet. */
  #isStaying = false
  /** This page and those that it has opened. */
  #kept = new WeakSet()
  /** Where a press of the person is seen. */
  #noted = new WeakSet()
  #listening = new AbortController()

  constructor(session) {
    this.session = session
    guard(this)
    this.#notePerson()
    windowTracker.addListener('OverLink', this)
  }

  end() {
    windowTracker.removeListener('OverLink', this)
    // The last press can also still be on its way to a busy page.
    this.#isStaying = this.hasPressed || (!this.#isByPerson && Boolean(this.#last))
    if (this.#isStaying) stay(this, this.session.browserId)
    else this.leave()
  }
  leave() {
    this.#listening.abort()
    endGuard(this)
  }

  /** Nothing else may go to the page before this has arrived there. */
  get wait() {
    return this.#last
  }

  /* ---- Beside the person (beside-person.sys.mjs) */

  /** A moment ago the extension has pressed something in the page, and the person nothing since then. */
  get hasPressed() {
    return !this.#isByPerson && (this.#isStaying || Drivers.hasPressed(this.session.browserId))
  }
  /** Before every press and key: it may not count for the extension as one of the person. */
  press() {
    // In another window the tab has another <browser>.
    this.keepBehind(this.session.browser)
    this.#notePerson()
    this.#isByPerson = false
    Drivers.press(this.session.browserId)
  }
  /** The page gets a press only now, because it was busy. There it counts from now on, so it has to count here for as long. */
  hear(what) {
    if (what === 'pressed') this.press()
  }

  /** Another page lies in front of this one. */
  get isBehind() {
    const { browser, window } = this.session
    return Boolean(window) && window.gBrowser.selectedBrowser !== browser
  }
  /** The person is not at this page. `active` is the window in which they have the keyboard, or null when it is none of ours. */
  isAwayFrom(active = Services.focus.activeWindow) {
    return this.isBehind || active !== this.session.window
  }

  /** As long as the person is elsewhere, neither this page nor one that it has opened comes to the front because a script gives it the focus. */
  keepBehind(browser) {
    if (!browser || this.#kept.has(browser)) return
    this.#kept.add(browser)
    const { signal } = this.#listening
    const stopFocus = event => {
      if (!this.isAwayFrom()) return
      event.preventDefault()
      event.stopPropagation()
    }
    browser.addEventListener('framefocusrequested', stopFocus, { signal })
  }

  /** What the person presses comes through our window, and what the extension presses does not. */
  #notePerson() {
    const { browser } = this.session
    if (!browser || this.#noted.has(browser)) return
    this.#noted.add(browser)
    const note = () => void (this.#isByPerson = true)
    const how = { capture: true, mozSystemGroup: true, signal: this.#listening.signal }
    for (const type of ['keydown', 'mousedown', 'touchstart']) browser.addEventListener(type, note, how)
  }

  /** Our window shows the address of a link under the mouse, and the engine does not say in which page that is. */
  async handleEvent({ detail: { url }, target: window }) {
    if (!url || window !== this.session.window || !this.isBehind) return
    const said = await Promise.all(this.#processes.map(context => this.#ask(context, 'isOnLink', { address: url }).catch(() => ({}))))
    if (said.some(({ isThere }) => isThere)) window.XULBrowserWindow.setOverLink('')
  }

  /* ---- The way into the page */

  /** One after the other, in the order in which they came. */
  #inTurn(work) {
    const { session } = this
    // Nobody can press anything in a page that shows a message. Chrome says yes and forgets it.
    if (session.parts.messages.isOpen) return null
    const before = this.#last
    const done = (async () => {
      await before
      if (session.isOver) return
      // A page that sleeps takes the mouse away from what holds it with every event, and nothing glides in it (PresShell.cpp).
      session.part('awake').keep()
      await work()
    })()
    const settled = done
      .catch(() => {})
      .then(() => {
        if (this.#last === settled) this.#last = null
      })
    this.#last = settled
    return done
  }

  /** Asks the other half in a document. It hears each time which documents are open to the extension: several of them can live in the same
   * process, and only there can be seen where an event really arrives. { closed }: the number of the frame in which nothing may be pressed. */
  async #ask(context, what, data) {
    const { session } = this
    for (let tries = TRIES; tries; tries--) {
      // The extension has let go in the middle of it.
      if (session.isOver) return {}
      if (!session.mayUse(context)) return { closed: context.id }
      const open = session.contexts.filter(session.mayUse).map(({ currentWindowGlobal: page }) => page.innerWindowId)
      try {
        const said = await session.ask(context, 'hands.carryOut', { ...data, open, what })
        if (!said?.isLost) return said ?? {}
      } catch (error) {
        // The page has gone because of what it heard. That is a success for Chrome too.
        if (error.message === GONE) return {}
        throw error
      }
      // A page that has just been loaded hears nothing yet.
      await wait(PAUSE)
    }
    return {}
  }

  /** Goes from the page inwards until somebody has done it. A frame of another website lives in another process: the document around it only
   * says that it lies there ({ frame }), and nothing has happened yet. Gives back what came of it, and the way. */
  async #inside(what, data) {
    const way = []
    let place = { context: this.session.top }
    for (;;) {
      const { context, point } = place
      way.push(context)
      const said = await this.#ask(context, what, { ...data, ...point })
      if (!said.frame) return { context, said, way }
      place = frameIn(context, said.frame)
      // The page has just taken it away. What was meant for it is lost.
      if (!place) return { context, said: {}, way }
    }
  }

  /** The same for what must not go into a closed document. */
  async #intoOpen(what, data) {
    const done = await this.#inside(what, data)
    this.#refuseClosed(done.said)
    return done
  }
  #refuseClosed({ closed }) {
    if (!closed) return
    const owner = ownerOf(BrowsingContext.get(closed)?.currentWindowGlobal?.documentPrincipal)
    refuse((owner?.isContentPrincipal && refusalOfAddress(this.session.extension.policy, owner.URI)) || CLOSED)
  }

  /** The same point in a frame that is known, wherever it lies. */
  async #convert({ x, y }, page) {
    const chain = []
    for (let context = page.browsingContext; context.parent; context = context.parent) {
      if (context.currentWindowGlobal?.isProcessRoot) chain.unshift(context)
    }
    let outer = this.session.top
    let point = { x, y }
    for (const context of chain) {
      const inner = await this.#ask(outer, 'convert', { ...point, id: context.id })
      point = { x: inner.x, y: inner.y }
      outer = context
    }
    return point
  }

  /** Where a point really lies, without doing anything there: { context, point }, or { closed }. */
  async #find({ x, y }) {
    let place = { context: this.session.top, point: { x, y } }
    for (;;) {
      const { closed, frame } = await this.#ask(place.context, 'place', place.point)
      if (closed) return { closed }
      if (!frame) return place
      place = frameIn(place.context, frame)
      if (!place) return {}
    }
  }

  #isHere = page => Boolean(page) && page.browsingContext.currentWindowGlobal === page && page.browsingContext.top === this.session.top

  /** The outermost document of each process. */
  get #processes() {
    return this.session.contexts.filter(context => context.currentWindowGlobal?.isProcessRoot && this.session.mayUse(context))
  }

  /** After every press and key the focus can be elsewhere, also in the pages around a frame. */
  #tellFocus() {
    if (this.session.notes.focus) this.session.toAll('focus.sync')
  }

  /* ---- The mouse */

  'Input.dispatchMouseEvent'(params) {
    const event = readMouse(params)
    return this.#inTurn(() => (event.type === 'mouseWheel' ? this.#wheel(event) : this.#mouse(event)))
  }

  async #mouse(event) {
    const { button, buttons = 0, type } = event
    if (type !== 'mouseMoved') this.press()
    if (!this.#isHere(this.#held)) this.#held = null
    const isLast = type === 'mouseReleased' && !(buttons & ~BUTTONS[button])
    const how = { ...event, intercept: this.#isIntercepting }
    const { context, said, way } = this.#held ? await this.#mouseHeld(how, isLast) : await this.#inside('mouse', how)
    if (type === 'mousePressed') {
      this.#refuseClosed(said)
      this.#held = context.currentWindowGlobal
    }
    if (type !== 'mouseMoved') this.#tellFocus()
    if (way) await this.#arrive(way)
    if (said.drag) this.session.tell('Input.dragIntercepted', { data: said.drag })
    if (said.isDragging) await this.#dragAcross(event, context)
  }

  async #mouseHeld(event, isLast) {
    const page = this.#held
    const point = await this.#convert(event, page)
    const effect = isLast ? await this.#dropAcross(event) : 0
    if (isLast) this.#held = null
    const { browsingContext: context } = page
    return { context, said: await this.#ask(context, 'mouse', { ...event, ...point, effect, isHeld: true }) }
  }

  /** Tells the frames of other processes that are not under the mouse any more. */
  async #arrive(way) {
    const isLeft = context => !way.includes(context) && !context.isDiscarded && this.session.mayUse(context)
    const left = this.#over.filter(isLeft)
    this.#over = way
    for (const context of left) await this.#ask(context, 'leave')
  }

  /* ---- Scrolling */

  /** Gives back false when the point lies outside of the window. */
  async #wheel(event) {
    const { said, way } = await this.#inside('wheel', event)
    if (said.isOutside) return false
    // A frame that cannot move any further gives it to the page around it. A closed one hears nothing, and does not move.
    let goesOn = said.closed || said.goesOn
    for (let inner = way.pop(); goesOn && way.length; inner = way.pop()) {
      ;({ goesOn } = await this.#ask(way.at(-1), 'scrollAround', { ...event, id: inner.id }))
    }
    return true
  }

  /** Many small turns of the wheel, as Chrome does it: whoever listens hears all of them, and together they are exactly the distance. */
  'Input.synthesizeScrollGesture'(params) {
    checkGesture(params)
    const { repeatCount = 0, repeatDelayMs = 250, xDistance = 0, xOverscroll = 0, yDistance = 0, yOverscroll = 0 } = params
    // Positive numbers go to the left and up here, and to the right and down for the wheel.
    const ways = [[-xDistance, -yDistance], [xOverscroll, yOverscroll]].filter(([right, down]) => right || down)
    return this.#inTurn(async () => {
      for (let round = 0; round <= repeatCount; round++) {
        if (round) await wait(repeatDelayMs)
        for (const [right, down] of ways) await this.#scroll(params, right, down)
      }
    })
  }
  async #scroll({ speed = 800, x, y }, right, down) {
    const distance = Math.max(Math.abs(right), Math.abs(down))
    const steps = Math.max(1, Math.ceil(((distance / speed) * 1000) / STEP))
    for (let step = 1; step <= steps && !this.session.isOver; step++) {
      if (!(await this.#wheel({ x, y, deltaX: right / steps, deltaY: down / steps }))) wrong('Position out of bounds')
      if (step < steps) await wait(STEP)
    }
  }

  /* ---- What is dragged */

  'Input.setInterceptDrags'(params) {
    this.#isIntercepting = check(params, { enabled: 'boolean' }).enabled
  }

  /** The document in which it began only knows its own process. What is dragged into a frame of another one gets a second drag there, with the
   * same words in it. */
  async #dragAcross(event, source) {
    if (this.#processes.length < 2) return
    const { context = source, point } = await this.#find(event)
    const target = context === source ? null : context
    if (this.#target !== target) await this.#leaveTarget()
    this.#target = target
    if (!target) return
    const data = await this.#ask(source, 'dragged')
    await this.#ask(target, 'drag', { ...event, ...point, type: 'dragOver', data })
  }
  /** Gives back what the page there has taken it for. */
  async #dropAcross(event) {
    const target = this.#target
    if (!target) return 0
    const { context, point } = await this.#find(event)
    if (context !== target) return this.#leaveTarget()
    this.#target = null
    const { effect = 0 } = await this.#ask(target, 'drag', { ...event, ...point, type: 'drop' })
    return effect
  }
  async #leaveTarget() {
    const target = this.#target
    this.#target = null
    if (target && this.session.mayUse(target)) await this.#ask(target, 'drag', { type: 'dragCancel', x: 0, y: 0 })
    return 0
  }

  'Input.cancelDragging'() {
    return this.#inTurn(async () => {
      await this.#leaveTarget()
      await this.#freeMouse()
    })
  }
  async #freeMouse() {
    const { isFree } = await this.#ask(this.#isHere(this.#held) ? this.#held.browsingContext : this.session.top, 'cancelDrag')
    if (isFree) this.#held = null
  }

  /** Something that comes from outside. It goes its own way, also while the mouse does something else. */
  'Input.dispatchDragEvent'(params) {
    const event = readDrag(params)
    return this.#inTurn(async () => {
      this.press()
      const { context, said } = await this.#inside('drag', event)
      const before = this.#guest
      this.#guest = said.closed || ['dragCancel', 'drop'].includes(event.type) ? null : context
      // It has left the document in which it was until now.
      if (before && before !== context) await this.#ask(before, 'drag', { type: 'dragCancel', x: 0, y: 0 })
      this.#refuseClosed(said)
      // It can be what the mouse has picked up in the page, and not everybody says afterwards that the button is up (Playwright does not).
      if (event.type === 'drop') await this.#freeMouse()
    })
  }

  /* ---- The keyboard */

  'Input.dispatchKeyEvent'(params) {
    const event = readKey(params)
    return this.#inTurn(async () => {
      const { extension } = this.session
      this.press()
      const { context, said } = await this.#intoOpen('key', event)
      if (said.copied) clipboards.set(extension, said.copied)
      if (said.pastes) await this.#ask(context, 'paste', { isPlain: said.isPlain, items: clipboards.get(extension) ?? [] })
      if (said.leaves) await this.#leaveFrame(context, said.isBack)
      if (said.enters) await this.#enterFrame(context)
      this.#tellFocus()
    })
  }

  /** Tab goes out of a frame of another process, into the page around it. */
  async #leaveFrame(context, isBack) {
    let inner = context
    let said
    do {
      const outer = rootAround(inner)
      said = await this.#ask(outer, 'goAround', { id: inner.id, isBack })
      inner = outer
    } while (said.leaves)
    if (said.enters) await this.#enterFrame(inner)
  }
  /** Tab is on its way into a frame of another process. The next key has to find it there. */
  async #enterFrame(context) {
    for (let tries = TRIES; tries && !(await this.#ask(context, 'isElsewhere')).isThere; tries--) await wait(PAUSE)
  }

  'Input.insertText'(params) {
    return this.#write('text', readText(params))
  }
  'Input.imeSetComposition'(params) {
    return this.#write('compose', readComposition(params))
  }
  #write(what, event) {
    return this.#inTurn(async () => {
      this.press()
      await this.#intoOpen(what, event)
    })
  }

  /* ---- Fingers */

  /** All of them belong to the document on which the first one came down. */
  'Input.dispatchTouchEvent'(params) {
    const event = readTouch(params, this.#fingers.size)
    const { touchPoints: points, type } = event
    const isAll = type === 'touchCancel' || (type === 'touchEnd' && !points.length)
    if (isAll) this.#fingers.clear()
    else for (const { id } of points) this.#fingers[type === 'touchEnd' ? 'delete' : 'add'](id)
    return this.#inTurn(async () => {
      this.press()
      if (!this.#isHere(this.#touched)) {
        if (type !== 'touchStart') return
        const place = await this.#find(points[0])
        this.#refuseClosed(place)
        this.#touched = place.context?.currentWindowGlobal
        if (!this.#touched) return
      }
      const page = this.#touched
      const touchPoints = []
      for (const point of points) touchPoints.push({ ...point, ...(await this.#convert(point, page)) })
      if (isAll) this.#touched = null
      this.#refuseClosed(await this.#ask(page.browsingContext, 'touch', { ...event, touchPoints }))
      this.#tellFocus()
    })
  }
}
