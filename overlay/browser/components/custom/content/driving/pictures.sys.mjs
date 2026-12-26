/* Pictures of a page and its measures, for the extension that uses it (Page.captureScreenshot, Page.startScreencast, Page.getLayoutMetrics).
 * The engine draws the page anew for this, into the memory (WindowGlobalParent.drawSnapshot). So it works in the same way for a page behind
 * others and in a minimised window, nobody sees anything of it, and nothing of our own window can be in such a picture.
 *
 * A frame of another extension, such as the window of a password manager, is not in it either. One plain colour lies over its place.
 *
 * An extension presses where it has seen something, so a picture needs exactly the points that it reckons with. Three kinds of pixels meet
 * here: those of the page, those of the window (a zoomed page has fewer of its own), and the points of the screen, of which there are 1.5 for
 * each pixel of the window when Windows shows everything at 150 %. */

import { clearTimeout, setTimeout } from 'resource://gre/modules/Timer.sys.mjs'
import { zoomOf } from './device.sys.mjs'
import { GONE, INVALID, check, refuse } from './errors.sys.mjs'
import { now } from './ids.sys.mjs'

const TYPES = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }

/** No canvas can be longer than this (gfx.canvas.max-size), and one with more points only fills the memory. */
const LONGEST = 32_766
const MOST_POINTS = 160_000_000
/** The engine draws nothing smaller than this (CrossProcessPaint.cpp). */
const SMALLEST = 0.05
/** So many pixels of the page are drawn at once. Of a very long page the engine would have to hold everything in the memory. */
const STRIP = 4096
/** The engine draws in a moment. When it takes this long, nothing will ever come, and nobody shall wait for it. */
const LONGEST_WAIT = 10_000
/** So often it is tried again when the page leaves or changes its size in the middle. */
const TRIES = 5
/** Less than this is a mistake in the sums. */
const NOTHING = 0.001
/** Lies over what nobody may see. */
const COVER = '#808080'
/** How much larger two fingers can make a page. Its process could say anything. */
const [LEAST_SCALE, MOST_SCALE] = ['apz.min_zoom', 'apz.max_zoom'].map(name => Services.prefs.getFloatPref(name))

/** What can be over in a moment: a document has gone and the next one is on its way (session.sys.mjs), or a tab is going to another window. */
const PASSING = [GONE, 'Not attached to an active page', 'Cannot take screenshot with 0 width.', 'Cannot take screenshot with 0 height.']
const FAILED = 'Unable to capture screenshot'

const pause = ms => new Promise(resolve => setTimeout(resolve, ms))

/** The last whole pixel before this place with which a whole point begins as well. From any other the letters would lie between two points
 * and come out blurred. */
function beginning(at, points) {
  const first = Math.floor(at + NOTHING)
  const off = one => Math.abs(one * points - Math.round(one * points))
  return Array.from({ length: 64 }, (_, less) => first - less).reduce((best, one) => (off(one) < off(best) - NOTHING ? one : best))
}

/** The box around two others. */
const boxAround = (one, other) => ({
  left: Math.min(one.left, other.left),
  top: Math.min(one.top, other.top),
  right: Math.max(one.right, other.right),
  bottom: Math.max(one.bottom, other.bottom),
})

/** A canvas of this size, and what puts one picture after the other onto it. Under all of them lies this colour. `cover` paints a
 * box over that counts in pixels of the page. */
function sheet([wide, tall], colour) {
  const canvas = new OffscreenCanvas(wide, tall)
  const pen = canvas.getContext('2d')
  pen.fillStyle = colour
  pen.fillRect(0, 0, wide, tall)
  const put = (picture, x, y, larger) => {
    // Two strips share a little. In a picture that one can look through it would be there twice.
    pen.clearRect(0, y, wide, tall)
    pen.fillRect(0, y, wide, tall)
    pen.drawImage(picture, x, y, picture.width * larger, picture.height * larger)
    picture.close()
  }
  const cover = ({ bottom, left, right, top }, points, [fromX, fromY] = [0, 0]) => {
    // A little more, because the engine rounds the edges of a frame in its own way.
    const [x, y] = [Math.floor(left * points) - 1, Math.floor(top * points) - 1]
    pen.fillStyle = COVER
    pen.fillRect(x - fromX, y - fromY, Math.ceil(right * points) + 1 - x, Math.ceil(bottom * points) + 1 - y)
    pen.fillStyle = colour
  }
  return { canvas, cover, put }
}

/** What writes a canvas down in this type. Out of its range Chrome takes 80 as well. */
function writerOf(format, quality = 80) {
  const type = Object.hasOwn(TYPES, format) ? TYPES[format] : refuse('Invalid image format', INVALID)
  return async canvas => {
    const blob = await canvas.convertToBlob({ type, quality: (quality >= 0 && quality <= 100 ? quality : 80) / 100 })
    return new Uint8Array(await blob.arrayBuffer()).toBase64()
  }
}

function checkClip(clip) {
  const names = ['height', 'scale', 'width', 'x', 'y']
  const named = value => Object.fromEntries(names.map(name => [`clip.${name}`, value(name)]))
  check(
    named(name => clip[name]),
    named(() => 'number'),
  )
  const { height, scale, width } = clip
  if (width === 0) refuse('Cannot take screenshot with 0 width.')
  if (height === 0) refuse('Cannot take screenshot with 0 height.')
  if (!(width > 0 && height > 0 && scale > 0)) refuse('Clip width, height, and scale must be positive', INVALID)
  if (!names.every(name => Number.isFinite(clip[name]))) refuse('Clip parameters must be finite', INVALID)
}

/** One picture after the other, as long as somebody wants them and the page looks different each time (Page.startScreencast). */
class Cast {
  #hasStopped = false
  #isBusy = false
  #last = null
  #timer = null
  #unanswered = 0

  /** `take()` gives { data, metadata }. No more than `most` pictures go out without an answer. */
  constructor(session, number, { every, most, take }) {
    Object.assign(this, { every, most, number, session, take })
    // Whoever turns the page off (Page.disable) does not want this either. But it also works for somebody who has never turned it on.
    this.wasOn = session.on.has('Page')
    Services.obs.addObserver(this, 'browsing-context-active-change')
    this.#look()
  }

  stop() {
    if (this.#hasStopped) return
    this.#hasStopped = true
    clearTimeout(this.#timer)
    Services.obs.removeObserver(this, 'browsing-context-active-change')
  }

  get isOver() {
    return this.#hasStopped || (this.wasOn && !this.session.on.has('Page'))
  }

  /** The page came to the front or went away from there. Behind others it only goes on when it is kept awake (awake.sys.mjs). */
  observe(context) {
    if (context === this.session.top) this.#look()
  }
  #look() {
    const { isActive } = this.session.top
    if (isActive === this.isSeen) return
    this.isSeen = isActive
    this.#last = null
    this.session.tell('Page.screencastVisibilityChanged', { visible: isActive })
    this.#go()
  }

  answered(number) {
    if (number !== this.number || !this.#unanswered) return
    this.#unanswered--
    if (!this.#timer) this.#go()
  }

  async #go() {
    clearTimeout(this.#timer)
    this.#timer = null
    if (this.isOver) return this.stop()
    // What nobody sees is not drawn in Chrome either. An answer, or whoever comes back to the page, wakes this up again.
    if (this.#isBusy || !this.isSeen || this.#unanswered >= this.most) return
    this.#isBusy = true
    // Between two pages there is nothing to draw.
    const picture = await this.take().catch(() => null)
    this.#isBusy = false
    if (this.isOver) return
    if (picture && this.isSeen && picture.data !== this.#last) {
      this.#last = picture.data
      this.#unanswered++
      this.session.tell('Page.screencastFrame', { ...picture, sessionId: this.number })
    }
    this.#timer = setTimeout(() => this.#go(), this.every)
  }
}

export default class Pictures {
  #cast = null
  #casts = 0

  constructor(session) {
    this.session = session
  }

  end() {
    this.#cast?.stop()
  }

  /* ---- How large everything is */

  /** What the window knows: the place of the page in it, in pixels of the window, and how many of them each pixel of the page has (`zoom`).
   * `sharpness` is how many points each pixel of the window has. An extension can want another one than that of the screen (device.sys.mjs). */
  #place() {
    const { browser, parts, top, window } = this.session
    if (!browser || !top.currentWindowGlobal) refuse('Not attached to an active page')
    // This size stays the same while a page goes into our list of pages and is shown smaller and smaller.
    const style = window.getComputedStyle(browser)
    const [width, height] = [style.width, style.height].map(one => parseFloat(one) || 0)
    return { height, sharpness: parts.device?.sharpness || window.devicePixelRatio, width, zoom: zoomOf(top, window) }
  }

  /** What the page knows (in-page/page.sys.mjs). Nothing, when it can only be looked at. */
  #measures() {
    const { session } = this
    return session.inside(session.top) ? session.ask(session.top, 'page.measures') : null
  }

  'Page.getLayoutMetrics'() {
    return this.#again(() => this.#metrics())
  }

  async #metrics() {
    const { height, width, zoom } = this.#place()
    const size = { height: height / zoom, width: width / zoom }
    const alone = { ...size, left: 0, seen: { ...size, offsetX: 0, offsetY: 0, pageX: 0, pageY: 0, scale: 1 }, top: 0 }
    const { height: allHeight, left, seen, top, width: allWidth } = (await this.#measures()) ?? alone
    const { offsetX, offsetY, pageX: seenX, pageY: seenY, scale } = seen
    // The old three count in points of the screen, whatever sharpness somebody wants.
    const points = zoom * this.session.window.devicePixelRatio
    const [pageX, pageY, clientWidth, clientHeight] = [left, top, seen.width * scale, seen.height * scale].map(one => Math.round(one * points))
    // Only the pixels that are seen entirely.
    const entire = (from, size) => {
      const first = Math.ceil(from / points - NOTHING)
      return [first, Math.floor((from + size) / points + NOTHING) - first]
    }
    const [cssX, cssWidth] = entire(pageX, clientWidth)
    const [cssY, cssHeight] = entire(pageY, clientHeight)
    const visual = (clientHeight, clientWidth) => ({ clientHeight, clientWidth, offsetX, offsetY, pageX: seenX, pageY: seenY, scale, zoom })
    const content = by => ({ height: Math.floor(allHeight * by + NOTHING), width: Math.floor(allWidth * by + NOTHING), x: 0, y: 0 })
    return {
      contentSize: content(points),
      cssContentSize: content(1),
      cssLayoutViewport: { clientHeight: cssHeight, clientWidth: cssWidth, pageX: cssX, pageY: cssY },
      cssVisualViewport: visual(seen.height, seen.width),
      layoutViewport: { clientHeight, clientWidth, pageX, pageY },
      visualViewport: visual(Math.round(seen.height * points), Math.round(seen.width * points)),
    }
  }

  /* ---- Drawing */

  get #colour() {
    return this.session.parts.device?.background ?? '#fff'
  }

  /** Where the frames of other extensions lie now, by their numbers: boxes in pixels of the page, from the corner of what one sees. */
  async #foreign() {
    const { session } = this
    const places = await Promise.all(
      session.part('frames').foreign.map(async frame => {
        if (!frame.parent) refuse(FAILED)
        let place = null
        for (let one = frame; one.parent; one = one.parent) {
          place = await session.ask(one.parent, 'page.frameAt', { id: one.id, inside: place })
          if (!place) return []
        }
        return [[frame.id, place]]
      }),
    )
    return new Map(places.flat())
  }

  /** A picture, and the boxes in it that have to be covered. A frame can move while the page is drawn, so its place before and that afterwards
   * count, and everything between them. A `rect` counts from the very top of the page, and then the boxes do so too. */
  async #snapshot(rect, points) {
    const [before, picture] = await Promise.all([this.#foreign(), this.#draw(rect, points)])
    const after = await this.#foreign()
    const fromTop = ({ bottom, left, right, scrolled: [x, y], top }) =>
      rect ? { left: left + x, top: top + y, right: right + x, bottom: bottom + y } : { left, top, right, bottom }
    const closed = [...new Set([...before.keys(), ...after.keys()])].map(id => {
      const [one, other] = [before.get(id) ?? after.get(id), after.get(id) ?? before.get(id)].map(fromTop)
      return boxAround(one, other)
    })
    return { picture, closed }
  }

  /** Under a page without a colour of its own lies white, but an extension can want another one, or none at all. For that the engine has to
   * believe that one can look through the page. It is told so only for the moment in which it draws, and nobody sees anything of it. */
  async #draw(rect, points) {
    const { browser, parts, top } = this.session
    const isClear = Boolean(parts.device?.background) && !browser.hasAttribute('transparent')
    if (isClear) browser.setAttribute('transparent', 'true')
    let drawing
    try {
      drawing = top.currentWindowGlobal.drawSnapshot(rect, points, this.#colour)
    } finally {
      if (isClear) browser.removeAttribute('transparent')
    }
    const { promise: late, resolve } = Promise.withResolvers()
    const timer = setTimeout(resolve, LONGEST_WAIT)
    const picture = await Promise.race([drawing, late]).finally(() => clearTimeout(timer))
    return picture ?? refuse(FAILED)
  }

  /** A part of the page, in its own pixels from its very top, as a picture of exactly this size. What does not scroll with the page lies
   * where the page is scrolled to now, as in Chrome. */
  async #part({ x, y, width, height }, points, size) {
    const { currentWindowGlobal: page } = this.session.top
    const { canvas, cover, put } = sheet(size, this.#colour)
    const scale = Math.max(points, SMALLEST)
    const [left, top, strip] = [beginning(x, points), beginning(y, points), beginning(STRIP, points)]
    // The engine leaves out what does not fill a whole point at the end, so every strip is a little longer than it would have to be.
    const [right, bottom] = [Math.ceil(x + width) + 1, Math.ceil(y + height) + 1]
    for (let from = top; from < bottom; from += strip) {
      const { closed, picture } = await this.#snapshot(new DOMRect(left, from, right - left, Math.min(strip + 1, bottom - from)), scale)
      if (this.session.isOver || this.session.top?.currentWindowGlobal !== page) refuse(GONE)
      // Rounded in the same way as the engine rounds the edges of what stands there.
      const [across, down] = [Math.round(left * points) - Math.round(x * points), Math.round(from * points) - Math.round(y * points)]
      put(picture, across, down, points / scale)
      for (const box of closed) cover(box, points, [Math.round(x * points), Math.round(y * points)])
    }
    return canvas
  }

  /** Everything that is seen of the page now, with its scroll bars. `fit(wide, tall)` says how much smaller it has to be. */
  async #view(fit = () => 1) {
    const place = this.#place()
    const { height, sharpness, width, zoom } = place
    if (!width || !height) refuse(`Cannot take screenshot with 0 ${width ? 'height' : 'width'}.`)
    const smaller = fit(width * sharpness, height * sharpness)
    const size = [width, height].map(one => Math.max(1, Math.round(one * sharpness * smaller)))
    if (Math.max(...size) > LONGEST || size[0] * size[1] > MOST_POINTS) refuse('Page is too large.')
    const points = sharpness * zoom * smaller
    const scale = Math.max(points, SMALLEST)
    // All at once, so that nothing that is sent afterwards can change the page before it is drawn.
    const [{ closed, picture }, measures] = await Promise.all([this.#snapshot(null, scale), this.#measures()])
    const seen = measures?.seen
    // Two fingers have made the page larger. The engine draws it as if nobody had.
    if (seen && seen.scale !== 1) {
      picture.close()
      if (!(seen.scale >= LEAST_SCALE && seen.scale <= MOST_SCALE)) refuse(FAILED)
      const larger = points * seen.scale
      // How much of the page is seen follows from the size of the picture, and nobody has to be asked.
      const part = { x: seen.pageX, y: seen.pageY, width: size[0] / larger, height: size[1] / larger }
      return { canvas: await this.#part(part, larger, size), measures, place }
    }
    // The engine draws only whole pixels of the page, so a little more can come. With anything else the page has not heard of its new size yet.
    const isOther = [picture.width, picture.height].some((one, at) => Math.abs((one * points) / scale - size[at]) > points + 2)
    if (isOther) {
      picture.close()
      throw new Error('The page still has another size')
    }
    const { canvas, cover, put } = sheet(size, this.#colour)
    put(picture, 0, 0, points / scale)
    for (const box of closed) cover(box, points)
    return { canvas, measures, place }
  }

  /** What an extension wants by its place on the page. It counts in pixels of the window there. */
  #clip({ x, y, width, height, scale }, tooLarge) {
    const { sharpness, zoom } = this.#place()
    const size = [width, height].map(one => Math.max(1, Math.round(one * sharpness * scale)))
    if (Math.max(...size) > LONGEST || size[0] * size[1] > MOST_POINTS) tooLarge()
    return this.#part({ x: x / zoom, y: y / zoom, width: width / zoom, height: height / zoom }, sharpness * zoom * scale, size)
  }

  async #whole() {
    // Of a page that can only be looked at nobody knows how long it is.
    if (!this.session.inside(this.session.top)) return (await this.#view()).canvas
    const { cssContentSize: all } = await this.#metrics()
    const { zoom } = this.#place()
    return this.#clip({ x: 0, y: 0, width: all.width * zoom, height: all.height * zoom, scale: 1 }, () => refuse('Page is too large.'))
  }

  /** The page can leave or get another size in the middle. Then it is done again with what is there now. */
  async #again(work) {
    for (let tries = 1; ; tries++) {
      try {
        return await work()
      } catch (error) {
        const isOurs = Boolean(error.inFull)
        if (isOurs && !PASSING.includes(error.message)) throw error
        if (tries === TRIES) refuse(isOurs ? error.message : FAILED)
      }
      await this.session.part('frames').wait
      await pause(50)
      // Meanwhile the extension can have let go, or the page is one that it may not see.
      if (this.session.isOver) refuse(GONE)
    }
  }

  async 'Page.captureScreenshot'(params) {
    const flags = { captureBeyondViewport: 'boolean?', fromSurface: 'boolean?', optimizeForSpeed: 'boolean?' }
    check(params, { ...flags, clip: 'object?', format: 'string?', quality: 'number?' })
    const { captureBeyondViewport, clip, format = 'png', fromSurface = true, quality } = params
    if (clip) checkClip(clip)
    const write = writerOf(format, quality)
    if (!fromSurface) refuse('Only screenshots from surface are allowed.')
    const canvas = await this.#again(async () => {
      if (clip) return this.#clip(clip, () => refuse('Screenshot clip dimensions are too large', INVALID))
      return captureBeyondViewport ? this.#whole() : (await this.#view()).canvas
    })
    return { data: await write(canvas) }
  }

  /* ---- One after the other */

  'Page.startScreencast'(params) {
    const numbers = ['everyNthFrame', 'maxFramesInFlight', 'maxHeight', 'maxWidth', 'quality']
    check(params, { ...Object.fromEntries(numbers.map(name => [name, 'number?'])), format: 'string?', sendLastFrame: 'boolean?' })
    const { everyNthFrame = 1, format = 'png', maxFramesInFlight = 3, maxHeight = 0, maxWidth = 0, quality } = params
    if (this.#cast && !this.#cast.isOver) refuse('Screencast is already active')
    this.#cast?.stop()
    this.#place()
    if (maxFramesInFlight <= 0) refuse('maxFramesInFlight must be a positive integer', INVALID)
    if (everyNthFrame <= 0) refuse('everyNthFrame must be a positive integer', INVALID)
    const write = writerOf(format, quality)
    const fit = (wide, tall) => Math.min(1, maxWidth > 0 ? maxWidth / wide : 1, maxHeight > 0 ? maxHeight / tall : 1)
    const take = async () => {
      const { canvas, measures, place } = await this.#view(fit)
      const { height: deviceHeight, width: deviceWidth, zoom } = place
      const { left = 0, seen, top = 0 } = measures ?? {}
      const scrolled = { offsetTop: 0, pageScaleFactor: seen?.scale ?? 1, scrollOffsetX: left * zoom, scrollOffsetY: top * zoom }
      const metadata = { deviceHeight, deviceWidth, ...scrolled, timestamp: Date.now() / 1000, monotonicTimestamp: now() }
      return { data: await write(canvas), metadata }
    }
    // Chrome counts the frames that it shows, 60 in a second. Here somebody has to look whether anything is different, at most ten times.
    this.#cast = new Cast(this.session, ++this.#casts, { every: Math.max(100, (everyNthFrame * 1000) / 60), most: maxFramesInFlight, take })
  }

  'Page.screencastFrameAck'(params) {
    check(params, { sessionId: 'number' })
    this.#cast?.answered(params.sessionId)
  }

  'Page.stopScreencast'() {
    this.#cast?.stop()
    this.#cast = null
  }
}
