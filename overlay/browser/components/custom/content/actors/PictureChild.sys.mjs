/* The part of the picture tool that stands in a page, and in every page inside it. It says how large the page is, what
 * can be seen of it and what lies under the mouse, and it moves the page. Places go to the window in pixels of the
 * screen, so it does not matter how far a page is zoomed or how deep it lies inside another one. */

import { setTimeout } from 'resource://gre/modules/Timer.sys.mjs'

/** What is smaller belongs to something larger, and that is what people mean. */
const LEAST = { width: 48, height: 18 }

/** The room around words, so that they do not touch the edge of the picture. */
const ROOM = 8

/** These end where they end. The edges of everything else are those of the words in it. */
const THINGS = 'img, picture, canvas, svg, video, iframe, frame, embed, object, button, input, select, textarea'

/** The longest that going through a page and waiting for its pictures may take, one stop on the way, and the wait at the
 * end for those that are still coming. */
const PATIENCE = 12_000
const STOP = 450
const LAST = 3000

/** What takes longer than this to fade or slide in is a show of its own. So often more of it is looked for. */
const ARRIVAL = 3000
const MOST_LOOKS = 20

/** A page that nobody can see is not drawn, and it would never be ready. */
const LATEST_DRAWN = 400

/** Many pages show a grey nothing until somebody comes near, and keep the real picture under one of these names. */
const PROMISED = '[data-src], [data-srcset], [data-lazy-src], [data-lazy-srcset], [data-original]'
const isAsleep = image => image.matches('.lazyload') || (image.matches(PROMISED) && /^(data:|$)/.test(image.currentSrc))

/** What stands around a list often throws a shadow on its edge, or lets it fade out there. */
const SHADOW = 48

/** What covers more of a place than this is no bar at its edge. */
const MOST_COVERED = 0.4

/** One small step shows what moves and what stays. */
const STEP = 40

/** What does not want to meet the mouse lies over the page all the same. Pages cannot see this sheet. */
const ALL_MEET = 'data:text/css,*{pointer-events:auto!important}'

const rest = ms => new Promise(resolve => setTimeout(resolve, ms))

const isEmpty = ({ width, height }) => width <= 0 || height <= 0

/** The part of the first box that lies inside the second one. */
function common(a, b) {
  const left = Math.max(a.left, b.left)
  const top = Math.max(a.top, b.top)
  return new DOMRect(left, top, Math.min(a.right, b.right) - left, Math.min(a.bottom, b.bottom) - top)
}

const isClear = colour => colour === 'transparent' || /, 0\)$/.test(colour)

/** Whether somebody sees where it begins and ends. */
const hasEdges = style =>
  !isClear(style.backgroundColor) ||
  style.backgroundImage !== 'none' ||
  style.boxShadow !== 'none' ||
  ['Top', 'Right', 'Bottom', 'Left'].some(side => parseFloat(style[`border${side}Width`]) > 0 && !isClear(style[`border${side}Color`]))

/** How round each of its corners is, in pixels. */
const cornersOf = (style, width) =>
  ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].map(corner => {
    const round = style[`border${corner}Radius`]
    return round.includes('%') ? (parseFloat(round) / 100) * width : parseFloat(round)
  })

export class CustomPictureChild extends JSWindowActorChild {
  #follow = null
  /** What moves when the picture reaches further than the window: the page, or something in it that scrolls. */
  #moving = null
  /** Where that was before it had to move for its picture (`left`, `at`), and what is known about it since then: how much
   * `came` in above, how much of its top is covered (`above`), some words in it (`mark`), the pictures for which it waited in
   * vain (`given`), whether it takes away what nobody sees (`isShy`), how often to look for more that fades in (`looks`), and
   * our `sheet`. */
  #from = null

  receiveMessage({ name, data }) {
    if (name === 'view') return this.#view()
    if (name === 'piece') return this.#piece(data)
    if (name === 'scroll') return this.#scroll(data)
    if (name === 'follow') return this.#listen()
    if (name === 'long') return this.#long()
    if (name === 'stand') return this.#stand(data)
    if (name === 'goTo') return this.#goTo(data)
    if (name === 'goThrough') return this.#goThrough(data)
    if (name === 'comeBack') return this.#comeBack()
    if (name === 'leave') return this.#leave()
    return undefined
  }

  didDestroy() {
    this.#follow?.abort()
  }

  /** What scrolls when the page does. */
  get #all() {
    return this.document.scrollingElement ?? this.document.documentElement
  }

  /** What can be seen now and all there is, in the page's own pixels. `scale` is how many pixels of the screen each of them takes. */
  #view() {
    const page = this.contentWindow
    const { pageLeft: left, pageTop: top, width, height, scale } = page.visualViewport
    const { scrollWidth = 0, scrollHeight = 0 } = this.#all ?? {}
    return {
      left,
      top,
      width,
      height,
      scale: page.devicePixelRatio * scale,
      page: { left: page.scrollMinX, top: page.scrollMinY, width: Math.max(scrollWidth, width), height: Math.max(scrollHeight, height) },
    }
  }

  /** Tells the window each time that something moves on the page. */
  #listen() {
    this.#follow?.abort()
    this.#follow = new AbortController()
    const { signal } = this.#follow
    const page = this.contentWindow
    let isWaiting = false
    const tell = () => {
      if (isWaiting) return
      isWaiting = true
      page.requestAnimationFrame(() => {
        isWaiting = false
        if (!signal.aborted) this.sendAsyncMessage('moved', this.#view())
      })
    }
    for (const type of ['scroll', 'resize']) {
      page.addEventListener(type, tell, { signal, capture: true, passive: true })
      page.visualViewport.addEventListener(type, tell, { signal })
    }
  }

  #leave() {
    this.#follow?.abort()
    return this.#comeBack()
  }

  /* ---- What lies under the mouse */

  /** From the screen to the inside of this page. */
  #inside({ x, y }) {
    const { left, top, width: scale } = this.contentWindow.windowUtils.toScreenRect(0, 0, 1, 1)
    return [(x - left) / scale, (y - top) / scale]
  }

  #elementAt(point) {
    return this.#deepest(...this.#inside(point))
  }

  #deepest(x, y) {
    let element = this.document.elementFromPoint(x, y)
    while (element && !element.matches(THINGS)) {
      const deeper = element.openOrClosedShadowRoot?.elementFromPoint(x, y)
      if (!deeper || deeper === element) break
      element = deeper
    }
    return element
  }

  /** The picture, the paragraph or the table at this point, or nothing. A page inside this one has to be asked itself. */
  #piece(point) {
    const element = this.#elementAt(point)
    const box = element && this.#boxAround(element)
    return box && { ...this.#onScreen(box), inside: element.browsingContext ?? null }
  }

  #boxAround(element) {
    const { contentWindow: page, document } = this
    const { innerWidth, innerHeight } = page
    for (let node = element; node; node = node.flattenedTreeParentNode) {
      if (node === document.body || node === document.documentElement) return null
      if (node.nodeType !== node.ELEMENT_NODE) continue
      const isThing = node.matches(THINGS)
      const style = page.getComputedStyle(node)
      // A word in a sentence is not a piece, and what stands under a picture belongs to it.
      if (!isThing && (style.display === 'inline' || style.display === 'contents' || node.localName === 'figcaption')) continue
      const own = node.getBoundingClientRect()
      if (own.width < LEAST.width || own.height < LEAST.height) continue
      const table = isThing ? null : this.#tableOf(node, innerHeight)
      // For all that can be seen there is a button, and nobody means what is even larger.
      const isTooLarge = own.height > innerHeight * 1.3 || (own.height > innerHeight * 0.9 && own.width > innerWidth * 0.9)
      if (isTooLarge && !isThing && !table) return null

      const found = table ?? node
      const box = isThing || table || hasEdges(style) ? found.getBoundingClientRect() : this.#aroundWords(node, own)
      const seen = this.#notHidden(found, box)
      return isEmpty(seen) ? null : seen
    }
    return null
  }

  /** The table to which these words belong, or only their line of it when all of it cannot be seen. Many old pages use a
   * table only to put things next to each other. */
  #tableOf(node, most) {
    const table = node.closest('table')
    if (!table?.querySelector('th, caption') || table.querySelector('table')) return null
    return table.getBoundingClientRect().height <= most ? table : node.closest('tr')
  }

  /** A paragraph is as wide as its column even when it has only two words. */
  #aroundWords(node, own) {
    const range = this.document.createRange()
    range.selectNodeContents(node)
    const words = common(range.getBoundingClientRect(), own)
    return isEmpty(words) ? own : new DOMRect(words.x - ROOM, words.y - ROOM, words.width + 2 * ROOM, words.height + 2 * ROOM)
  }

  /** Without what has been scrolled out of the boxes around it. */
  #notHidden(element, box) {
    const { contentWindow: page, document } = this
    let seen = box
    for (let node = element.flattenedTreeParentNode; node && node !== document.body; node = node.flattenedTreeParentNode) {
      if (node.nodeType === node.ELEMENT_NODE && page.getComputedStyle(node).overflowY !== 'visible') seen = common(seen, node.getBoundingClientRect())
    }
    return seen
  }

  /* ---- Moving the page */

  /** Scrolls what lies at this point, as the wheel of the mouse would, or the page itself. Says whether something moved. */
  #scroll({ x, y, dx, dy, isWhole }) {
    const page = this.contentWindow
    const move = one => {
      const { scrollLeft, scrollTop } = one
      one.scrollBy({ left: dx, top: dy, behavior: 'instant' })
      return one.scrollLeft !== scrollLeft || one.scrollTop !== scrollTop
    }
    const all = this.#all
    if (!isWhole) {
      for (let node = this.#elementAt({ x, y }); node && node !== all; node = node.flattenedTreeParentNode) {
        if (node.nodeType === node.ELEMENT_NODE && /auto|scroll/.test(page.getComputedStyle(node).overflow) && move(node)) return true
      }
    }
    return move(all)
  }

  /* ---- What can only be seen when the page moves */

  /** What people mean by the whole page. That is the page itself, if it has more than can be seen. In a mailbox or a chat it
   * is the list or the letter in the middle that scrolls, and sometimes that is a page of its own. Such a page can be a
   * little too long by mistake. */
  #long() {
    const { contentWindow: page } = this
    const { innerWidth, innerHeight } = page
    const { scrollWidth, scrollHeight } = this.#all
    this.#moving = this.#all
    const all = { isPage: true, box: this.#onScreen(this.#space) }
    const more = Math.max(scrollHeight - innerHeight, scrollWidth - innerWidth)
    if (more > innerHeight / 20) return all
    for (let node = this.#deepest(innerWidth / 2, innerHeight / 2); node; node = node.flattenedTreeParentNode) {
      if (node.nodeType !== node.ELEMENT_NODE) continue
      const { width, height } = node.getBoundingClientRect()
      if (width * height < innerWidth * innerHeight * 0.3) continue
      if (node.browsingContext) return { inside: node.browsingContext }
      if (!/auto|scroll/.test(page.getComputedStyle(node).overflowY) || node.scrollHeight <= node.clientHeight + 1) continue
      this.#moving = node
      return { box: this.#onScreen(this.#space) }
    }
    return more > 1 ? all : null
  }

  /** Where in the window that can be seen which moves, in the page's own pixels. */
  get #space() {
    const one = this.#moving
    if (one === this.#all) {
      const { width, height } = this.contentWindow.visualViewport
      return new DOMRect(0, 0, width, height)
    }
    const { left, top } = one.getBoundingClientRect()
    return new DOMRect(left + one.clientLeft, top + one.clientTop, one.clientWidth, one.clientHeight)
  }

  #onScreen(box) {
    const { x: left, y: top, width, height } = this.contentWindow.windowUtils.toScreenRect(box.left, box.top, box.width, box.height)
    return { left, top, width, height }
  }

  /** Where its beginning is. A chat can count backwards from its end. */
  get #least() {
    return this.#moving === this.#all ? 0 : this.#moving.scrollTopMin
  }

  /** Which line of it stands at the top now. */
  get #at() {
    return this.#moving.scrollTop - this.#least
  }

  get #isAtEnd() {
    return this.#moving.scrollTop >= this.#moving.scrollTopMax - 1
  }

  #go(at, left = this.#moving.scrollLeft) {
    this.#moving.scrollTo({ left, top: at + this.#least, behavior: 'instant' })
  }

  /** Gives the page time to notice that it stands elsewhere: it hears of it when it is drawn, and answers the next time. */
  async #notice(ms) {
    const { contentWindow: page } = this
    const drawn = () => new Promise(resolve => page.requestAnimationFrame(resolve))
    await Promise.race([drawn().then(drawn), rest(LATEST_DRAWN)])
    await rest(ms)
  }

  #remember() {
    const one = (this.#moving ??= this.#all)
    if (this.#from) return
    this.#from = { left: one.scrollLeft, at: this.#at, came: 0, above: 0, mark: null, given: new Set(), isShy: false, looks: MOST_LOOKS, sheet: null }
    if (one === this.#all) return
    // Some lists want to stand only at the beginning of a part. Others show their scroll bar only while they move, on top of
    // what is in them. Where it has a place of its own the words would move without it, and there it is not in the picture.
    const hasPlace = one.offsetWidth - one.clientWidth > one.clientLeft * 2 + 2
    const { windowUtils } = this.contentWindow
    this.#from.sheet = `data:text/css,*{scroll-snap-type:none!important${hasPlace ? '' : ';scrollbar-width:none!important'}}`
    windowUtils.loadSheetUsingURIString(this.#from.sheet, windowUtils.AGENT_SHEET)
  }

  /** Whether something is no longer there, not drawn, or has faded away, because it cannot be seen now. */
  #isGone(element) {
    return element && (!element.isConnected || !element.checkVisibility({ contentVisibilityAuto: true, opacityProperty: true, visibilityProperty: true }))
  }

  #inTheMiddle() {
    const { innerWidth, innerHeight } = this.contentWindow
    return this.document.elementFromPoint(innerWidth / 2, innerHeight / 2)
  }

  /** Waits until no picture of the page is like this any more, but not for ever, and for each of them only once: some lie in
   * a closed menu and never come. */
  async #none(isWaiting, ms) {
    const until = Date.now() + ms
    const waiting = () => [...this.document.images].filter(image => !this.#from.given.has(image) && isWaiting(image) && image.checkVisibility())
    while (this.#from && Date.now() < until && waiting().length) await rest(50)
    if (this.#from) for (const image of waiting()) this.#from.given.add(image)
  }

  /** What fades or slides in or out just now, because somebody came or went. */
  #fading() {
    return this.document.getAnimations().filter(({ playState, playbackRate, currentTime, effect }) => effect?.target && playState === 'running' && playbackRate > 0 && effect.getComputedTiming().endTime - currentTime <= ARRIVAL)
  }

  /** All of that is where it wants to be at once. Nobody sees it happen, because a still of the page lies over the page. What
   * never stops moving is helped only once, and where new things come for ever, as when it snows, nobody looks so long again. */
  async #arrive() {
    const helped = new Set()
    for (let look = 0; look < this.#from?.looks; look++) {
      const fading = this.#fading().filter(({ effect }) => !helped.has(effect.target))
      if (!fading.length) return
      for (const one of fading) {
        helped.add(one.effect.target)
        one.finish()
      }
      await rest(50)
    }
    if (this.#from) this.#from.looks = 2
  }

  #isSeen(image) {
    const { innerWidth, innerHeight } = this.contentWindow
    const { top, bottom, left, right } = image.getBoundingClientRect()
    return bottom > 0 && top < innerHeight && right > 0 && left < innerWidth
  }

  /** Stands somewhere else for a moment. `isShy` says that the page takes away what it showed here. */
  async #goTo({ left, top }) {
    this.#moving = this.#all
    this.#remember()
    const here = this.#inTheMiddle()
    this.#go(top, left)
    await this.#notice(90)
    await this.#arrive()
    return this.#found(Boolean(this.#isGone(here)))
  }

  /** Goes down to the end of the page once, as a person would, and stands at its top. Many pages fetch their pictures only
   * when somebody comes near them, and those would be missing. `most` is how far the picture can reach. */
  async #goThrough(most) {
    this.#moving = this.#all
    this.#remember()
    this.#hideOurs(true)
    const { innerHeight } = this.contentWindow
    const all = this.#all
    const until = Date.now() + PATIENCE
    const farthest = Math.min(most, Math.max(all.scrollHeight * 3, innerHeight * 10))
    const met = []
    const faded = new Set()
    const coming = new Set()
    let end = Infinity
    // Some pages never end: whoever comes to the bottom gets more. That is walked through once as well. What comes in even
    // later is left out, because its pictures are missing.
    for (let turn = 0, top = 0; turn < 2; turn++) {
      for (; this.#from && top < Math.min(all.scrollHeight, farthest) && Date.now() < until; top += innerHeight) {
        this.#go(top)
        await this.#notice(20)
        await this.#none(image => isAsleep(image) && this.#isSeen(image), STOP)
        met.push(this.#inTheMiddle())
        for (const { effect } of this.#fading()) faded.add(effect.target)
        for (const image of this.document.images) if (!image.complete && this.#isSeen(image)) coming.add(image)
      }
      const known = new Set(this.document.images)
      const tall = all.scrollHeight
      if (!this.#from) return null
      this.#go(0, 0)
      this.#from.given.clear()
      await this.#none(image => coming.has(image) && !image.complete, LAST)
      // A bar at the top often comes back only then.
      await rest(250)
      await this.#arrive()
      if (!this.#from) return null
      end = this.#moreAfter(tall, known)
      top = end
      if (end === Infinity) break
    }
    const isAway = one => this.#isGone(one) && one.getBoundingClientRect().top > innerHeight && !this.#isHeld(one)
    const found = this.#found(met.filter(one => this.#isGone(one)).length > met.length / 4 || [...faded].some(isAway))
    found.page.height = Math.min(found.page.height, end)
    return found
  }

  /** The strip and the buttons around our «Μόνο το κείμενο» are no part of the text (reading.css). */
  #hideOurs(isHidden) {
    if (this.document.documentURI.startsWith('about:reader')) this.document.documentElement.toggleAttribute('pictured', isHidden)
  }

  /** All that has to be known to draw the page as it stands now. */
  #found(isShy) {
    if (this.#from) this.#from.isShy = isShy
    return { ...this.#view(), isShy, ...this.#atEnd() }
  }

  /** Where that begins which came in near the end of the page after somebody had been there. `tall` and `known` are how long
   * the page was then and which pictures it had. */
  #moreAfter(tall, known) {
    if (this.#all.scrollHeight < tall + 200) return Infinity
    const { scrollY, innerHeight } = this.contentWindow
    const tops = [...this.document.images].filter(image => !known.has(image) && image.checkVisibility()).map(image => image.getBoundingClientRect().top + scrollY)
    return Math.floor(Math.min(...tops.filter(top => top > tall - 3 * innerHeight)))
  }

  /** Brings a line of what moves to the top, waits for what is there, and says where it can be seen now. `hasMoved` says
   * that something came in above it since the last time, and `beside` where a column at the side goes along. With `isOpen`
   * it counts as seen even where something covers its end. */
  async #stand({ line, isOpen }) {
    this.#remember()
    const from = this.#from
    const hasMoved = this.#settle()
    const shadow = Math.min(SHADOW, this.#space.height / 8)
    let above = line > 0 ? from.above : 0
    let covered
    for (let turn = 0; turn < 4 && this.#from; turn++) {
      this.#go(line + from.came - above)
      from.mark = this.#mark(above)
      // Such a page often looks where it stands only ten times in a second.
      await this.#notice(from.isShy ? 120 : 50)
      await this.#none(image => (isAsleep(image) || !image.complete) && this.#isSeen(image), 2 * STOP)
      await this.#arrive()
      const isElsewhere = this.#settle()
      covered = this.#covered()
      const need = line > 0 ? covered.above + shadow : 0
      if (need > above) above = from.above = need
      else if (!isElsewhere) break
    }
    from.mark = this.#mark(Math.max(above, covered.above))
    const under = isOpen ? 0 : covered.below
    // On a page, what comes in from below often begins to appear only when it has come a little higher.
    const edge = this.#moving === this.#all ? (this.#space.height - above - under) / 5 : shadow
    const below = this.#isAtEnd ? 0 : under + edge
    const { left, top, width, height } = this.#onScreen(this.#space)
    const scale = height / this.#space.height
    return {
      at: this.#at - from.came + above,
      total: this.#moving.scrollHeight - from.came,
      hasMoved,
      view: this.#view(),
      box: { left, width, top: top + above * scale, height: height - (above + below) * scale },
      beside: covered.beside.map(box => this.#onScreen(box)),
      paper: this.#paper(),
    }
  }

  /** The colour under everything that moves. */
  #paper() {
    for (let node = this.#moving === this.#all ? this.document.body : this.#moving; node; node = node.flattenedTreeParentNode) {
      const colour = node.nodeType === node.ELEMENT_NODE && this.contentWindow.getComputedStyle(node).backgroundColor
      if (colour && !isClear(colour)) return colour
    }
    return 'white'
  }

  /** Some words near the top, so far down that nothing covers them, and where they stand. */
  #mark(down) {
    const { left, top, width } = this.#space
    const height = element => element.getBoundingClientRect().height
    const [element] = [8, 40, 80, 120]
      .map(y => this.document.elementFromPoint(left + width / 2, top + down + y))
      .filter(found => found && this.#moving.contains(found) && !this.#isHeld(found))
      .sort((a, b) => height(a) - height(b))
    return { element, place: element && this.#placeOf(element), at: this.#at, total: this.#moving.scrollHeight }
  }

  /** Whether it does not simply go along with the page. */
  #isHeld(element, how = ['sticky', 'fixed']) {
    for (let node = element; node && node !== this.#moving; node = node.parentElement) if (how.includes(this.contentWindow.getComputedStyle(node).position)) return true
    return false
  }

  #placeOf(element) {
    return element.getBoundingClientRect().top - this.#space.top + this.#at
  }

  /** When a chat stands at its beginning, older words come in above, and then everything else stands lower. Something that only
   * moves by itself does not make the list longer. */
  #settle() {
    const mark = this.#from?.mark
    if (!mark) return false
    this.#from.mark = null
    // At its end a list that becomes shorter goes back by itself, and nothing stands elsewhere.
    const by = mark.element?.isConnected ? this.#placeOf(mark.element) - mark.place : this.#isAtEnd ? 0 : this.#at - mark.at
    const longer = this.#moving.scrollHeight - mark.total
    if (Math.abs(by) <= 1 || by * longer < 0 || Math.abs(by) > Math.abs(longer) + 1) return false
    this.#from.came += by
    return true
  }

  /** Everything that is drawn in a part of the window, the topmost first. */
  #everythingIn({ left, top, width, height }) {
    const { windowUtils } = this.contentWindow
    windowUtils.loadSheetUsingURIString(ALL_MEET, windowUtils.AGENT_SHEET)
    const found = windowUtils.nodesFromRect(left, top, 0, width, height, 0, true, true, false)
    windowUtils.removeSheetUsingURIString(ALL_MEET, windowUtils.AGENT_SHEET)
    return [...found].filter(node => node.nodeType === node.ELEMENT_NODE)
  }

  /** What stays where it is while the rest moves: a bar at the top, a message or a round button at the end. One small step
   * shows it. */
  #staying(space = this.#space) {
    const { contentWindow: page } = this
    const one = this.#moving
    const all = this.#everythingIn(space)
    // What lies around it or behind it covers nothing.
    const around = new Set()
    for (let node = one; node; node = node.flattenedTreeParentNode) around.add(node)
    const over = (all.includes(one) ? all.slice(0, all.indexOf(one)) : all).filter(element => !around.has(element))

    const boxes = () => over.map(element => element.getBoundingClientRect())
    const at = this.#at
    const before = boxes()
    this.#go(at + (this.#isAtEnd ? -STEP : STEP))
    const hasMoved = this.#at !== at
    const after = boxes()
    this.#go(at)
    if (!hasMoved) return []

    // Something clear that lets the mouse through only holds other things, and what is one with a larger thing goes with it.
    const isSomething = element => {
      const style = page.getComputedStyle(element)
      return element.checkVisibility({ opacityProperty: true }) && (style.pointerEvents !== 'none' || element.matches(THINGS) || hasEdges(style))
    }
    const staying = new Map(over.map((element, n) => [element, before[n]]).filter(([element, box], n) => !isEmpty(box) && Math.abs(box.top - after[n].top) < 1 && isSomething(element)))
    const isPart = element => {
      for (let node = element.flattenedTreeParentNode; node; node = node.flattenedTreeParentNode) if (staying.has(node)) return true
      return false
    }
    return [...staying].filter(([element]) => !isPart(element)).map(([element, box]) => ({ element, box }))
  }

  /** A list of chapters or of friends that stays at the side. */
  #isColumn({ width, height }) {
    const { width: wide, height: tall } = this.#space
    return height > tall * MOST_COVERED && width <= wide * MOST_COVERED
  }

  /** How much of its top and of its end is covered, and where columns at its side go along. */
  #covered() {
    const { top, bottom, height } = this.#space
    const staying = this.#staying()
    const most = parts => Math.max(0, ...parts.filter(part => part <= height * MOST_COVERED))
    return {
      above: most(staying.map(({ box }) => box.bottom - top)),
      below: most(staying.map(({ box }) => bottom - box.top)),
      beside: staying.filter(({ element, box }) => this.#isColumn(box) && this.#isHeld(element, ['sticky'])).map(({ box }) => box),
    }
  }

  /** What `stays` at the end of the window, and the `columns` at its side, as places on the page as it lies now. Some of it waits
   * below the window until its time comes, and there it would be in the picture although nobody sees it. */
  #atEnd() {
    const { width, height } = this.#space
    const { contentWindow: page } = this
    const { scrollX, scrollY } = page
    const onPage = ({ left, top, width, height }) => ({ left: left + scrollX, top: top + scrollY, width, height })
    const staying = this.#staying(new DOMRect(0, 0, width, height * 2))
    const columns = staying.map(({ box }) => box).filter(box => this.#isColumn(box))
    // A round button over a column goes along with it.
    const isOnColumn = box => columns.some(column => common(column, box).width > box.width / 2 && !isEmpty(common(column, box)))
    return {
      stays: staying
        .filter(({ box }) => box.top >= height * (1 - MOST_COVERED) && !isOnColumn(box))
        .map(({ element, box }) => ({ ...onPage(box), round: cornersOf(page.getComputedStyle(element), box.width) })),
      columns: columns.map(onPage),
      paper: this.#paper(),
    }
  }

  async #comeBack() {
    const from = this.#from
    if (!from) return
    this.#settle()
    this.#from = null
    this.#hideOurs(false)
    this.#go(from.at + from.came, from.left)
    if (from.sheet) {
      const { windowUtils } = this.contentWindow
      windowUtils.removeSheetUsingURIString(from.sheet, windowUtils.AGENT_SHEET)
    }
    await rest(50)
  }
}
