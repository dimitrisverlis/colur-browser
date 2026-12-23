/* The page that a picture is taken of, for the tool that lies over it: where its pieces are, how it moves, and how each
 * part of it is drawn. What stands in the page itself and answers is PictureChild.sys.mjs. */

import { make } from './make.mjs'
import { common, cutOut, drawPage, emptyPicture, fill, fitting, isInside, withHeight } from './picture-draw.mjs'

const { followers } = ChromeUtils.importESModule('resource://custom/actors/PictureParent.sys.mjs')

/** A busy page may take this long to show itself as it is now. After that it is used as it moves on. */
const PATIENCE = 400
/** A page that does not answer in this time hangs. */
const LONGEST_SILENCE = 3000

/** The room around something that lies over a page, for its shadow. */
const SHADOW = 48

/** So often a bit of a list is drawn anew because something came in above it. */
const ANEW = 5

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const around = ({ left, top, width, height }) => ({ left: left - SHADOW, top: top - SHADOW, width: width + 2 * SHADOW, height: height + 2 * SHADOW })
const ask = async (context, name, data) => context.currentWindowGlobal.getActor('CustomPicture').sendQuery(name, data)

/** A page says which other one lies inside it at some place. It is believed only when that is so. */
const insideOf = (found, context) => (found?.inside?.parent === context ? found.inside : null)

/** What has more than can be seen: the page itself, a list in it, or a page inside it. Or nothing has. */
async function findLong(context, isTop = true) {
  const found = await ask(context, 'long').catch(() => null)
  const inside = insideOf(found, context)
  if (inside) return findLong(inside, false)
  return found?.box ? { box: found.box, context, isPage: isTop && Boolean(found.isPage) } : null
}

export class PicturedPage {
  /** What can be seen of the page now, and all there is of it (`page`), in its own pixels. `scale` is how many pixels of
   * the screen each of them takes. */
  view = null
  /** What «the whole page» means here, when that is more than can be seen: { box, context, isPage }. */
  long = null
  /** The page as it was when somebody wanted a picture, on a canvas that covers it exactly. A menu that was open closes as
   * soon as the page loses the keyboard, and a film goes on, but the picture shows what the person saw. It is gone once
   * the page moves. */
  still = null

  constructor(browser) {
    this.browser = browser
  }

  /** Hears from the page what the tool has to know. Fails when the page does not answer. */
  async meet() {
    const silence = wait(LONGEST_SILENCE).then(() => {
      throw new Error('The page does not answer')
    })
    this.view = await Promise.race([ask(this.#context, 'view'), silence])
    // What is seen of a page is never larger than its place in the window.
    const { width, height } = this.browser.getBoundingClientRect()
    if (!isInside(this.toWindow(this.seen), { left: 0, top: 0, width: width + 2, height: height + 2 })) throw new Error('The page gave a wrong answer')
    const soon = promise => Promise.race([promise, wait(PATIENCE)])
    const [still, long] = await Promise.all([soon(this.#drawStill()), soon(findLong(this.#context))])
    this.still = still ?? null
    this.long = long ?? null
  }

  get #context() {
    return this.browser.browsingContext
  }

  /** `moved` is called each time that something moves in the page, and `gone` when it stops working, until the signal ends it. */
  follow(follower, signal) {
    followers.set(this.browser, follower)
    ask(this.#context, 'follow').catch(() => {})
    signal.addEventListener('abort', () => {
      followers.delete(this.browser)
      for (const context of new Set([this.#context, this.long?.context ?? this.#context])) ask(context, 'leave').catch(() => {})
    })
  }

  /* ---- Between the page and the window. One pixel of a page that is zoomed takes more than one of the window. */

  get #ratio() {
    return this.view.scale / devicePixelRatio
  }

  /** From the page to the space that it has in the window. */
  toWindow({ left, top, width, height }) {
    const ratio = this.#ratio
    return { left: (left - this.view.left) * ratio, top: (top - this.view.top) * ratio, width: width * ratio, height: height * ratio }
  }

  /** The point of the page under the mouse. */
  pointAt({ clientX, clientY }) {
    const { left, top } = this.browser.getBoundingClientRect()
    return { x: this.view.left + (clientX - left) / this.#ratio, y: this.view.top + (clientY - top) / this.#ratio }
  }

  /** From the screen to the page, as it stood in `view`. */
  #fromScreen({ left, top, width, height }, view = this.view) {
    const { scale } = view
    const space = this.browser.getBoundingClientRect()
    const { x, y } = windowUtils.toScreenRect(space.left, space.top, 1, 1)
    return { left: view.left + (left - x) / scale, top: view.top + (top - y) / scale, width: width / scale, height: height / scale }
  }

  /* ---- What is where */

  get seen() {
    const { left, top, width, height } = this.view
    return { left, top, width, height }
  }

  /** What is seen of «the whole page»: all of the page, or the list in it that goes on. */
  get whole() {
    return this.long && !this.long.isPage ? this.#fromScreen(this.long.box) : this.view.page
  }

  isSeen(rect) {
    return isInside(rect, this.view)
  }

  /** Which picture, paragraph or table lies under the mouse, also in a page inside this one. */
  async pieceAt({ clientX, clientY }) {
    const { x, y } = windowUtils.toScreenRect(clientX, clientY, 1, 1)
    let found = null
    let context = this.#context
    while (context) {
      const next = await ask(context, 'piece', { x, y }).catch(() => null)
      const seen = next && (found ? common(found, next) : next)
      if (!seen) break
      found = seen
      context = insideOf(next, context)
    }
    return found && common(this.#fromScreen(found), this.view.page)
  }

  /** Moves the page by pixels of the window. With a place on the screen (`at`) that moves first which lies there, as it does
   * under the wheel of the mouse, and the page around it once that is at its end. */
  async scroll({ dx = 0, dy = 0, at }) {
    const by = { dx: dx / this.#ratio, dy: dy / this.#ratio, isWhole: !at, x: 0, y: 0, ...at }
    const contexts = [this.#context]
    while (at) {
      const inside = insideOf(await ask(contexts[0], 'piece', at).catch(() => null), contexts[0])
      if (!inside) break
      contexts.unshift(inside)
    }
    for (const context of contexts) {
      if (!(await ask(context, 'scroll', by).catch(() => false))) continue
      // Only the page itself says when it moves. For one inside it that is said here.
      if (context !== this.#context) followers.get(this.browser)?.moved(this.view)
      return
    }
  }

  /* ---- The picture */

  async #drawStill() {
    const picture = await drawPage(this.browser, this.view, this.view.scale)
    const still = make('canvas', { className: 'picture-still', width: picture.width, height: picture.height, 'aria-hidden': 'true' })
    still.getContext('2d', { willReadFrequently: true }).drawImage(picture, 0, 0)
    still.style.width = `${picture.width / devicePixelRatio}px`
    still.style.height = `${picture.height / devicePixelRatio}px`
    return still
  }

  /** The page has to move for some pictures. Nobody wants to watch that, so its still lies over it. */
  async cover() {
    this.still ??= await this.#drawStill()
    return this.still
  }

  async drawSeen(rect = this.view, { signal } = {}) {
    const { view, still } = this
    return { canvas: still ? cutOut(still, view, rect, view.scale) : await drawPage(this.browser, rect, view.scale, { signal }) }
  }

  /** Whether it fits into the window with room around it, so that it can be drawn as it is seen there. */
  isSmall({ width, height }) {
    return width <= this.view.width && height <= this.view.height * 0.7
  }

  /** A part that lies outside of the window, or reaches out of it. */
  async drawFar(rect, { signal, progress }) {
    const { view } = this
    if (this.isSmall(rect)) {
      const { stays } = await ask(this.#context, 'goTo', { left: rect.left - (view.width - rect.width) / 2, top: rect.top - (view.height - rect.height) / 2 })
      // A message at the end of the window can still lie over it.
      if (!stays.some(box => common(around(box), rect))) {
        const canvas = await drawPage(this.browser, rect, view.scale, { signal })
        await ask(this.#context, 'comeBack')
        return { canvas }
      }
    }
    return this.#drawAtTop(rect, await ask(this.#context, 'goTo', { left: 0, top: 0 }), { signal, progress })
  }

  /** The page down to its end, or the list in it. */
  async drawWhole({ signal, progress }) {
    const { long, view } = this
    if (!long.isPage) {
      const picture = await this.#drawByBits(long.context, null, { signal, progress })
      await ask(long.context, 'comeBack')
      return picture
    }
    const { most } = fitting({ width: view.page.width, height: Infinity }, view.scale)
    const now = await ask(this.#context, 'goThrough', most)
    signal.throwIfAborted()
    return { ...(await this.#drawAtTop(now.page, now, { signal, progress: part => progress(0.7 + 0.3 * part) })), canBePdf: true }
  }

  /** While the page stands at its top, the parts that never scroll away lie where they belong, and not across the picture.
   * A page can be shy: it takes away what nobody can see. */
  async #drawAtTop(rect, now, { signal, progress }) {
    signal.throwIfAborted()
    const picture = await (now.isShy ? this.#drawByBits(this.#context, rect, { signal, progress }) : this.#drawAtOnce(rect, { signal, progress }))
    if (now.stays.length) await this.#moveToEnd(picture, rect, now, signal)
    await ask(this.#context, 'comeBack')
    return picture
  }

  async #drawAtOnce(rect, { signal, progress }) {
    const { scale, isCut, width, height } = fitting(rect, this.view.scale)
    return { canvas: await drawPage(this.browser, { ...rect, width, height }, scale, { asAtTop: true, signal, progress }), scale, isCut }
  }

  /** What stays at the end of the window, as a message or a round button, was drawn there, and so in the middle of the page.
   * People expect it where it is when they come to the end. */
  async #moveToEnd({ canvas, scale, isCut }, rect, { stays, columns, paper, height, page }, signal) {
    const pen = canvas.getContext('2d')
    /** Puts one place of the page into the picture, out of another picture of the page that begins at `from`: all of it but
     * `not`, and only as far as its corners are `round`. */
    const put = (picture, from, place, { not = [], round = 0 } = {}) => {
      const on = (origin, { left, top, width, height }) => [left - origin.left, top - origin.top, width, height].map(pixels => Math.round(pixels * scale))
      const [, , ...size] = on(rect, place)
      const outline = new Path2D()
      outline.roundRect(...on(rect, place), [round].flat().map(pixels => pixels * scale))
      for (const other of not) outline.rect(...on(rect, other))
      pen.save()
      pen.clip(outline, 'evenodd')
      pen.drawImage(picture, ...on(from, place), ...on(rect, place).slice(0, 2), ...size)
      pen.restore()
    }

    const covered = stays.map(around)
    const top = Math.min(...covered.map(box => box.top))
    const part = common(rect, { ...rect, top, height: Math.max(...covered.map(box => box.top + box.height)) - top })
    if (part) {
      // Bit by bit, each from where nothing covers it. But a column at the side goes along, and nobody knows what of it is
      // under a message.
      const { canvas: clear } = await this.#drawByBits(this.#context, part, { signal, scale, asAtTop: false })
      const ofColumns = box => columns.map(({ left, width }) => box && common(box, { ...page, left, width })).filter(Boolean)
      stays.forEach((box, n) => {
        const place = common(covered[n], part)
        if (place) put(clear, part, place, { not: ofColumns(place) })
        for (const hidden of ofColumns(common(box, part))) fill(canvas, rect, hidden, scale, paper)
      })
    }

    const end = page.top + page.height
    if (isCut || rect.top + rect.height < end - 1) return
    const now = await ask(this.#context, 'goTo', { left: 0, top: end - height })
    for (const box of now.stays) {
      // Around it there may be a column that went along, and here nothing of that shall be seen.
      const isAlone = !now.columns.some(column => common(column, around(box)))
      const place = common(isAlone ? around(box) : box, rect)
      if (place) put(await drawPage(this.browser, place, scale, { signal }), place, place, { round: isAlone ? 0 : box.round })
    }
  }

  /** Long lists hold only what somebody can see, and so do shy pages. Each bit is drawn while it is there. `part` is what is
   * wanted of a page. Without it all of what moves in `context` is drawn, and that can become longer or shorter on the way:
   * some lists only guess how long they are. */
  async #drawByBits(context, part, { signal, progress = () => {}, scale: wanted = this.view.scale, asAtTop = true }) {
    const isTop = context === this.#context
    // It may have been drawn anew since the tool opened.
    if (!part) await ask(context, 'long')
    const begin = part?.top ?? 0
    // What covers the end of the window while the page stands at its top is taken away later.
    const stand = line => ask(context, 'stand', { line, isOpen: Boolean(part) && asAtTop && line <= 0 })
    let now = await stand(begin)
    const space = this.#fromScreen(now.box)
    const { left, width } = part ?? space
    const first = part?.height ?? now.total
    const size = fitting({ width, height: first }, wanted)
    const { scale } = size
    // Some lists never end: whoever comes to the bottom gets more.
    const most = part ? size.height : Math.min(size.most, Math.max(first * 3, space.height * 10))
    let end = Math.min(most, first)
    let canvas = emptyPicture(size.width * scale, end * scale)
    let done = 0
    let again = ANEW
    while (done < end) {
      signal.throwIfAborted()
      const onPage = box => this.#fromScreen(box, isTop ? now.view : this.view)
      const seen = onPage(now.box)
      // At its end it cannot go further, and shows again what is drawn already.
      const known = Math.max(0, begin + done - now.at)
      const room = Math.floor(seen.height - known)
      const height = Math.min(end - done, end - done > room ? room - 1 : room)
      if (height <= 0) break
      // One line more than its share, so that no white one can stay between this bit and the next.
      const place = { left, width: size.width, top: seen.top + known, height: height + 1 }
      const bit = await drawPage(this.browser, place, scale, { asAtTop, signal })
      // A column at the side that goes along belongs only to the beginning.
      if (done) for (const box of now.beside) fill(bit, place, onPage(box), scale, now.paper)
      const next = done + height < end ? await stand(begin + done + height) : null
      if (next?.hasMoved && again-- > 0) {
        now = await stand(begin + done)
        continue
      }
      canvas.getContext('2d').drawImage(bit, 0, Math.round(done * scale))
      done += height
      now = next ?? now
      if (!part) end = Math.min(most, now.total)
      if (end * scale > canvas.height + 1) canvas = withHeight(canvas, Math.min(most, end * 1.5) * scale)
      progress(done / end)
    }
    done = Math.min(done, end)
    if (done * scale < canvas.height - 1) canvas = withHeight(canvas, done * scale)
    // On a zoomed page the end can lie in the middle of a pixel.
    return { canvas, scale, isCut: size.width < width || done < (part?.height ?? now.total) - 4 }
  }
}
