/* A picture of the page in front. The page darkens, and people say what they want of it: what they see, one piece, or
 * all of it down to the end. Whatever is lit will be in the picture.
 *
 * All of this lies in our own window, over the page and not in it, so no page can look different because of it, and
 * nothing depends on Firefox's picture tool. The page underneath is in picture-page.mjs, and what happens to the picture
 * afterwards in picture-card.mjs. */

import { between } from './geometry.mjs'
import { icon, make, pictureButton, wordButton } from './make.mjs'
import { closeCard, sayFailed, showPicture, TWICE } from './picture-card.mjs'
import { common, drawPage, fitting } from './picture-draw.mjs'
import { PicturedPage } from './picture-page.mjs'
import { language, text } from './texts.mjs'
import { uriOf } from './uri.mjs'

const WORDS = {
  el: {
    title: 'Τι να βγει στη φωτογραφία;',
    seen: 'Ό,τι φαίνεται',
    piece: 'Ένα κομμάτι',
    whole: 'Όλη η σελίδα',
    hint: 'Ή πατήστε πάνω σε μια εικόνα ή ένα κείμενο. Για δικό σας πλαίσιο, σύρετε το ποντίκι.',
    frame: 'Το πλαίσιο της φωτογραφίας',
    frameKeys: 'Με τα βέλη μετακινείται, με Shift και βέλη αλλάζει μέγεθος.',
    back: 'Πίσω',
    take: 'Φωτογράφιση',
    going: 'Διαβάζουμε τη σελίδα ως το τέλος…',
  },
  en: {
    title: 'What should be in the picture?',
    seen: 'What you see',
    piece: 'A part of it',
    whole: 'The whole page',
    hint: 'Or press a picture or some text. Drag the mouse to draw a frame of your own.',
    frame: 'The frame of the picture',
    frameKeys: 'The arrows move it. Shift and the arrows change its size.',
    back: 'Back',
    take: 'Take the picture',
    going: 'Reading the page to its end…',
  },
}
const words = WORDS[language]
const number = new Intl.NumberFormat(language)

const EDGES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
const SIDES = ['left', 'top', 'width', 'height']
const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
const FLOATING = '.picture-bar, .picture-tools'

/** Between a frame and its buttons, and between those and the edge of the page. */
const GAP = 9
const EDGE = 4
/** So far the mouse has to go before somebody means it: a press becomes a frame, or the first piece is lit. */
const MEANT = 6
/** The page scrolls while a frame is pulled this close to its edge, and at most so fast. */
const NEAR = 28
const FASTEST = 60
/** One line of the wheel, and one press of an arrow. */
const LINE = 32
const STEP = 10

const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve))
const space = () => document.getElementById('tabbrowser-tabbox')

/** What opens the tool may still go on afterwards: a key that is held down, or the second half of a double press. */
let isHeld = false
let pressedAt = -Infinity
for (const type of ['keydown', 'mousedown']) {
  window.addEventListener(
    type,
    ({ repeat = false, timeStamp }) => {
      isHeld = repeat
      pressedAt = type === 'mousedown' ? timeStamp : -Infinity
    },
    true,
  )
}

/* ---- Frames. All of them are in the pixels of the page. */

/** From one point to another, in whatever direction somebody went. */
const boxBetween = (a, b) => ({ left: Math.min(a.x, b.x), top: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) })

/** The edges named in `pulled` go somewhere else. Whoever pulls one past the other gets a frame on the other side of it. */
function pullEdges({ left, top, width, height }, pulled, by) {
  const from = { x: left + (pulled.includes('w') ? by.x : 0), y: top + (pulled.includes('n') ? by.y : 0) }
  const to = { x: left + width + (pulled.includes('e') ? by.x : 0), y: top + height + (pulled.includes('s') ? by.y : 0) }
  return boxBetween(from, to)
}

/** All of it goes somewhere else, but never out of the page. */
const move = (rect, by, page) => ({
  ...rect,
  left: between(rect.left + by.x, page.left, page.left + page.width - rect.width),
  top: between(rect.top + by.y, page.top, page.top + page.height - rect.height),
})

/** Where the mouse is now, also when it is not over this window. */
function mouseNow() {
  const [x, y] = [{}, {}]
  windowUtils.getLastOverWindowPointerLocationInCSSPixels(x, y)
  return { x: x.value, y: y.value }
}

/** Whose picture it is. */
const about = browser => ({ browser, name: gBrowser.getTabForBrowser(browser)?.label, address: uriOf(browser).spec })

/* ---- */

let tool = null
/** When somebody last took a picture with the same keys that open the tool. */
let againAt = -Infinity

class PictureTool {
  /** What is lit now, or nothing. */
  lit = null
  /** Whether that is a frame of the person's own, with edges to pull, and not just what lies under the mouse. */
  isOwn = false

  #ended = new AbortController()
  #isBusy = false
  /** When somebody pressed what opened the tool, if that was with the mouse. */
  #opener = pressedAt
  /** Where the mouse rested then. It lights nothing before somebody really moves it. */
  #rests = mouseNow()
  /** A pull that is going on: { isDrawn, go, draw }. */
  #pull = null
  /** Where the mouse is, while it is over the page, and the next place that has to be looked at. */
  #mouse = null
  #next = null
  #isLooking = false
  /** The choice whose meaning is shown on the page now. */
  #shown = null
  /** Whether somebody went from one choice to another with the keyboard. */
  #hasTurned = false
  #ownSince = 0

  constructor(page) {
    this.page = page
    this.#build()
    this.#listen()
    space().setAttribute('picture', '')
    // Whoever came with the keys sees what Enter takes.
    this.choices[0].focus({ focusVisible: this.#opener === -Infinity })
  }

  #build() {
    const choice = (id, press) =>
      make(
        'button',
        { type: 'button', className: 'picture-choice', dataset: { choice: id }, on: { click: press, mouseenter: () => this.#show(id), mouseleave: () => this.#show(null) } },
        make('img', { src: import.meta.resolve(`./icons/picture-${id}.svg`), alt: '', decoding: 'sync' }),
        make('span', {}, words[id]),
      )
    this.choices = [
      choice('seen', event => this.take('seen', event)),
      choice('piece', event => this.own(this.#rectOf('piece'), event)),
      choice('whole', event => this.take('whole', event)),
    ]
    this.bar = make(
      'div',
      { className: 'picture-bar' },
      make('header', {}, make('h2', { id: 'picture-title' }, words.title), pictureButton('x', text.close, () => this.close())),
      make('div', { className: 'picture-choices' }, ...this.choices),
      make('p', { className: 'picture-hint' }, icon('mouse-pointer-click'), make('span', {}, words.hint)),
    )
    this.size = make('output', { className: 'picture-size' })
    this.tools = make(
      'div',
      { className: 'picture-tools' },
      this.size,
      wordButton(words.back, () => this.back()),
      wordButton(words.take, event => this.take('lit', event), { className: 'glass-button primary' }),
      make('p', { id: 'picture-keys' }, words.frameKeys),
    )
    this.frame = make('div', { className: 'picture-frame', role: 'group', 'aria-label': words.frame, 'aria-describedby': 'picture-keys' }, ...EDGES.map(edges => make('i', { dataset: { edges } })))
    this.layer = make('div', { className: 'picture-layer own', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'picture-title' }, this.page.still, this.frame, this.tools, this.bar)
    this.page.browser.parentNode.append(this.layer)
    this.#lay()
  }

  #listen() {
    const { layer, page } = this
    const { signal } = this.#ended
    const listen = (target, type, act, more) => target.addEventListener(type, act, { signal, ...more })
    // The second half of a double press still belongs to what opened the tool.
    for (const type of ['pointerdown', 'click']) listen(layer, type, event => event.timeStamp - this.#opener < TWICE && event.stopImmediatePropagation(), { capture: true })
    listen(layer, 'pointermove', event => this.#point(event))
    listen(layer, 'pointerleave', () => {
      this.#mouse = null
      if (!this.#pull) this.#show(null)
    })
    listen(layer, 'pointerdown', event => this.#press(event))
    listen(layer, 'dblclick', event => event.target === this.frame && performance.now() - this.#ownSince > TWICE && this.take('lit', event))
    listen(layer, 'wheel', event => this.#wheel(event), { passive: false })
    listen(layer, 'contextmenu', event => event.preventDefault())
    listen(layer, 'keydown', event => this.#key(event))
    // The keyboard goes from one choice to the next, and the page shows what each of them means.
    listen(layer, 'focusin', ({ target }) => this.#hasTurned && this.#show(target.dataset.choice ?? null))

    // Whoever turns to anything else does not want a picture any more.
    const elsewhere = ({ target }) => layer.contains(target) || this.close({ focus: false })
    listen(document, 'mousedown', elsewhere, { capture: true })
    listen(document, 'focusin', elsewhere)
    listen(gBrowser.tabContainer, 'TabSelect', () => this.close({ focus: false }))
    listen(window, 'resize', () => this.#lay())
    const another = {
      QueryInterface: ChromeUtils.generateQI(['nsIWebProgressListener', 'nsISupportsWeakReference']),
      onLocationChange: (progress, request, location, flags) => {
        if (progress.isTopLevel && !(flags & Ci.nsIWebProgressListener.LOCATION_CHANGE_SAME_DOCUMENT)) this.close()
      },
    }
    gBrowser.addProgressListener(another)
    signal.addEventListener('abort', () => gBrowser.removeProgressListener(another))
    page.follow({ moved: view => this.#moved(view), gone: () => this.close() }, signal)
  }

  close({ focus = true } = {}) {
    if (tool !== this) return
    tool = null
    const { layer } = this
    const hadKeyboard = layer.contains(document.activeElement)
    this.#ended.abort()
    layer.replaceChildren()
    layer.setAttribute('gone', '')
    setTimeout(() => layer.remove(), TWICE)
    space().removeAttribute('picture')
    if (focus && hadKeyboard) this.page.browser.focus()
  }

  /* ---- What is lit */

  #rectOf(id) {
    const { seen, whole } = this.page
    if (id === 'whole') return whole
    if (id === 'seen') return seen
    return { left: seen.left + seen.width * 0.2, top: seen.top + seen.height * 0.16, width: seen.width * 0.6, height: seen.height * 0.48 }
  }

  /** Whether the mouse has lit something on the page itself. */
  get #isPiece() {
    return Boolean(this.lit) && !this.isOwn && !this.#shown && !this.#isBusy
  }

  /** Lights what one of the choices would take. */
  #show(id) {
    if (this.#isBusy || this.isOwn) return
    this.#shown = id
    this.light(id && this.#rectOf(id), { glides: true })
  }

  /** The light can glide from one thing to the next. But it never lags behind the page or a hand. */
  light(rect, { glides = false } = {}) {
    this.lit = rect
    this.#lay({ glides })
  }

  /** A frame that stays, to be pulled and moved until it is right. Whoever made it with the keyboard is told its keys. */
  own(rect, { detail = 1 } = {}) {
    const hasKeyboard = detail === 0
    this.isOwn = true
    this.#ownSince = performance.now()
    this.#shown = null
    this.layer.toggleAttribute('keys', hasKeyboard)
    this.light(rect)
    this.frame.focus({ focusVisible: hasKeyboard })
  }

  back() {
    this.isOwn = false
    this.light(null)
    this.choices[1].focus()
  }

  /** The page scrolled, was zoomed, or has another size now. */
  #moved(view) {
    if (this.#isBusy) {
      this.#progress((0.7 * (view.top + view.height)) / view.page.height)
      return
    }
    const { page } = this
    page.view = view
    page.still?.remove()
    page.still = null
    if (this.#shown) this.lit = this.#rectOf(this.#shown)
    this.#lay()
    if (this.#pull) this.#pull.draw()
    else if (this.#mouse && !this.#shown && !this.isOwn) this.#look(this.#mouse)
  }

  /** Puts everything where it belongs. */
  #lay({ glides = false } = {}) {
    const { layer, frame, tools, bar, lit, isOwn, page } = this
    const isPulled = Boolean(this.#pull?.isDrawn)
    layer.toggleAttribute('lit', Boolean(lit))
    layer.toggleAttribute('piece', this.#isPiece)
    layer.toggleAttribute('own', isOwn)
    layer.toggleAttribute('glides', glides)
    bar.hidden = isOwn || isPulled
    tools.hidden = !isOwn || isPulled
    frame.hidden = !lit
    if (isOwn) frame.setAttribute('tabindex', '0')
    else frame.removeAttribute('tabindex')
    if (!lit) return

    const box = page.toWindow(lit)
    const { clientWidth, clientHeight } = layer
    const [right, bottom] = [box.left + box.width, box.top + box.height]
    for (const side of SIDES) frame.style[side] = `${box[side]}px`
    // At the edge of the page there is no room for the line around it.
    frame.toggleAttribute('full', box.left < 2 || box.top < 2 || right > clientWidth - 2 || bottom > clientHeight - 2)
    if (!isOwn) return
    const { scale } = fitting(lit, page.view.scale)
    this.size.textContent = [lit.width, lit.height].map(pixels => number.format(Math.round(pixels * scale))).join(' × ')
    if (isPulled) return

    // Under the corner where the mouse was let go, or wherever else there is room near it.
    const { offsetWidth: wide, offsetHeight: tall } = tools
    const over = box.top - tall - GAP
    const top = bottom + GAP + tall + EDGE <= clientHeight ? bottom + GAP : over >= EDGE ? over : Math.min(bottom, clientHeight) - tall - GAP
    tools.style.top = `${between(top, EDGE, clientHeight - tall - EDGE)}px`
    tools.style.left = `${between(right - wide, EDGE, clientWidth - wide - EDGE)}px`
  }

  /* ---- The mouse, a finger or a pen */

  #point(event) {
    if (this.#pull) {
      this.#pull.go(event)
      return
    }
    const { target, clientX, clientY } = event
    if (this.#rests && Math.hypot(clientX - this.#rests.x, clientY - this.#rests.y) < MEANT) return
    this.#rests = null
    const isOverPage = !target.closest(FLOATING)
    this.#mouse = isOverPage ? { clientX, clientY } : null
    if (this.isOwn || this.#isBusy) return
    if (isOverPage) {
      this.#shown = null
      this.#look(this.#mouse)
    } else if (!target.closest('[data-choice]')) this.#show(null)
  }

  /** Lights the piece at this place. While the page is still looking at one place, only the last of all the next ones counts. */
  async #look(place) {
    this.#next = place
    if (this.#isLooking) return
    this.#isLooking = true
    while (this.#next) {
      const now = this.#next
      this.#next = null
      const piece = await this.page.pieceAt(now)
      if (tool === this && this.#mouse && !this.isOwn && !this.#isBusy) this.light(piece, { glides: true })
    }
    this.#isLooking = false
  }

  #press(event) {
    const { target, pointerId, clientX, clientY } = event
    if (event.button || this.#isBusy || target.closest(FLOATING)) return
    const { layer, isOwn } = this
    const frameAt = this.#pulling(event)
    let last = event
    const pull = (this.#pull = {
      isDrawn: false,
      go: next => {
        last = next
        if (!pull.isDrawn) {
          if (Math.hypot(last.clientX - clientX, last.clientY - clientY) < MEANT) return
          pull.isDrawn = this.isOwn = true
          this.#scrollAtEdges(() => this.#pull === pull && last, event)
        }
        pull.draw()
      },
      draw: () => pull.isDrawn && this.light(frameAt(this.page.pointAt(last))),
    })
    layer.setPointerCapture(pointerId)

    const over = new AbortController()
    const stop = async ({ type }) => {
      over.abort()
      this.#pull = null
      if (pull.isDrawn) {
        if (this.lit) this.own(this.lit)
        else this.back()
      } else if (!isOwn && type === 'pointerup') {
        // What was lit last can lie elsewhere: the mouse may be faster than the page, and a finger comes from nowhere.
        const piece = await this.page.pieceAt(event)
        if (piece && tool === this) this.take(piece)
      }
    }
    for (const type of ['pointerup', 'pointercancel']) layer.addEventListener(type, stop, { signal: over.signal })
  }

  /** What becomes of the frame while somebody pulls: an edge of it moves, or all of it, or there is a new one. */
  #pulling(event) {
    const { page, lit } = this
    const { edges } = event.target.dataset
    const from = page.pointAt(event)
    const way = now => ({ x: now.x - from.x, y: now.y - from.y })
    if (edges) return now => common(pullEdges(lit, edges, way(now)), page.view.page) ?? lit
    if (event.target === this.frame) return now => move(lit, way(now), page.view.page)
    return now => common(boxBetween(from, now), page.view.page)
  }

  /** A frame can be larger than what is seen: the page moves on as long as somebody pulls at its edge. */
  async #scrollAtEdges(last, from) {
    const push = (at, start, low, high) => (at < low + NEAR && at < start ? at - low - NEAR : at > high - NEAR && at > start ? at - high + NEAR : 0)
    for (let now = last(); now && tool === this; now = last()) {
      const { left, top, right, bottom } = this.layer.getBoundingClientRect()
      const dx = between(push(now.clientX, from.clientX, left, right), -FASTEST, FASTEST)
      const dy = between(push(now.clientY, from.clientY, top, bottom), -FASTEST, FASTEST)
      if (dx || dy) await this.page.scroll({ dx, dy })
      await nextFrame()
    }
  }

  #wheel(event) {
    event.preventDefault()
    if (this.#isBusy || event.ctrlKey) return
    const { deltaX, deltaY, deltaMode, clientX, clientY, shiftKey } = event
    const step = { [WheelEvent.DOM_DELTA_PIXEL]: 1, [WheelEvent.DOM_DELTA_LINE]: LINE }[deltaMode] ?? this.layer.clientHeight
    const { x, y } = windowUtils.toScreenRect(clientX, clientY, 1, 1)
    this.page.scroll({ dx: (shiftKey ? deltaY : deltaX) * step, dy: shiftKey ? 0 : deltaY * step, at: { x, y } })
  }

  /* ---- The keyboard */

  #key(event) {
    const act = this.#meaningOf(event)
    if (!act) return
    event.preventDefault()
    event.stopPropagation()
    act()
  }

  /** What a key does here, or nothing if it means the same as everywhere. */
  #meaningOf(event) {
    const { key, target, shiftKey, ctrlKey, altKey } = event
    if (key === 'Escape') return () => this.close()
    // With these somebody goes to another page.
    if (altKey || (ctrlKey && key === 'Tab')) return null
    if (key === 'Tab') return () => this.#turn(shiftKey ? -1 : 1, [...this.layer.querySelectorAll('[tabindex="0"], button')])
    if (this.#isBusy) return null
    if (this.isOwn) return target === this.frame ? this.#meaningOnFrame(event) : null
    return this.#meaningOnChoices(event)
  }

  #meaningOnFrame({ key, code, shiftKey, ctrlKey, metaKey }) {
    const isAccel = ctrlKey || metaKey
    // Whoever is used to copying and saving means the same as Enter.
    if (key === 'Enter' || (isAccel && /^Key[CS]$/.test(code))) return () => this.take('lit', { detail: 0 })
    if (!ARROWS[key]) return null
    const [x, y] = ARROWS[key].map(way => way * (isAccel ? 1 : STEP))
    return () => this.#nudge(x, y, shiftKey)
  }

  #meaningOnChoices({ key, target }) {
    if (/^(Enter| )$/.test(key) && this.#isPiece) return () => this.take('lit', { detail: 0 })
    if (target.dataset.choice && /^Arrow(Left|Right)$/.test(key)) return () => this.#turn(ARROWS[key][0], this.choices)
    const most = this.layer.clientHeight * 0.9
    const dy = { ArrowUp: -LINE * 3, ArrowDown: LINE * 3, PageUp: -most, PageDown: most, Home: -1e7, End: 1e7 }[key]
    return dy ? () => this.page.scroll({ dy }) : null
  }

  #turn(by, all) {
    this.#hasTurned = true
    const stops = all.filter(one => one.checkVisibility())
    stops.at((stops.indexOf(document.activeElement) + by) % stops.length)?.focus({ focusVisible: true })
  }

  /** Moves the frame a little, or only its lower right corner, and keeps in sight what moved. */
  #nudge(x, y, isSize) {
    const { page, lit, layer } = this
    const all = page.view.page
    this.light(isSize ? common({ ...lit, width: Math.max(STEP, lit.width + x), height: Math.max(STEP, lit.height + y) }, all) : move(lit, { x, y }, all))
    const { left, top, width, height } = page.toWindow(this.lit)
    const need = (from, to, room, way) => (way > 0 && to > room ? to - room + NEAR : way < 0 && from < 0 ? from - NEAR : 0)
    const dx = need(left, left + width, layer.clientWidth, x)
    const dy = need(top, top + height, layer.clientHeight, y)
    if (dx || dy) page.scroll({ dx, dy })
  }

  /* ---- The picture */

  /** The same keys once more take the frame, or simply what can be seen. */
  async again() {
    await this.take(this.isOwn ? 'lit' : 'seen', { detail: 0 })
    againAt = performance.now()
  }

  /** `what` is one of the choices, a part of the page, or what is lit. The keyboard follows to the picture only if it was
   * used. */
  async take(what, { detail = 1 } = {}) {
    const rect = typeof what === 'object' ? what : what === 'lit' ? this.lit : this.#rectOf(what)
    if (this.#isBusy || !rect) return
    this.#isBusy = true
    this.light(rect)
    // On the way to its end a page can take the name and the address of the next article.
    const whose = about(this.page.browser)
    const { signal } = this.#ended
    let picture
    try {
      picture = await this.#draw(rect, what === 'whole' && this.page.long, signal)
    } catch (error) {
      if (signal.aborted) return
      this.close()
      sayFailed(error)
      return
    }
    const { x, y } = this.layer.getBoundingClientRect()
    const from = common(this.page.toWindow(rect), { left: 0, top: 0, width: this.layer.clientWidth, height: this.layer.clientHeight })
    this.close()
    showPicture({ ...picture, ...whose, hasKeyboard: detail === 0, from: from && { ...from, left: from.left + x, top: from.top + y } })
  }

  async #draw(rect, isWhole, signal) {
    const { page, layer } = this
    if (!isWhole && page.isSeen(rect)) return page.drawSeen(rect, { signal })
    layer.prepend(await page.cover())
    if (isWhole || !page.isSmall(rect)) this.#sayBusy()
    const how = { signal, progress: part => this.#progress(part) }
    return isWhole ? page.drawWhole(how) : page.drawFar(rect, how)
  }

  #sayBusy() {
    this.line = make('progress', { max: 1, value: 0, 'aria-label': words.going })
    this.bar.setAttribute('busy', '')
    this.bar.replaceChildren(icon('camera'), make('div', {}, make('p', { role: 'status' }, words.going), this.line), wordButton(text.cancel, () => this.close()))
    this.isOwn = false
    this.#lay()
    this.bar.querySelector('button').focus()
  }

  #progress(part) {
    if (this.line) this.line.value = Math.max(this.line.value, Math.min(1, part))
  }
}

/** While a film fills the screen nobody wants to be asked: the picture is of this very moment. A line around the screen
 * says that it was taken, and the card waits until the film is small again. */
async function takeAtOnce(page) {
  const { browser, view } = page
  const canvas = await drawPage(browser, view, view.scale)
  const line = make('div', { className: 'picture-flash', popover: 'manual' })
  document.body.append(line)
  line.showPopover()
  line.animate([{ opacity: 1 }, { opacity: 1 }, { opacity: 0 }], 700).finished.finally(() => line.remove())
  showPicture({ canvas, ...about(browser) })
}

let isOpening = false

/** Asks what the picture should show. The same keys once more take what can be seen. But whoever only holds them down, or
 * presses them once too often, does not want one picture after the other. */
export async function takePicture() {
  if (isHeld || performance.now() - againAt < TWICE) return
  if (tool) tool.again()
  if (tool || isOpening) return
  isOpening = true
  closeCard()
  const { selectedBrowser: browser } = gBrowser
  const page = new PicturedPage(browser)
  try {
    await page.meet()
    // A message of the page lies over it and has to be answered first.
    if (document.documentElement.hasAttribute('inDOMFullscreen') || browser.hasAttribute('tabDialogShowing')) await takeAtOnce(page)
    else if (gBrowser.selectedBrowser === browser) tool = new PictureTool(page)
  } catch (error) {
    sayFailed(error)
  } finally {
    isOpening = false
  }
}
