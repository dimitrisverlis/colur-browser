/* Draws a page, or a part of it, into a picture. A `rect` is { left, top, width, height } in the page's own pixels, and
 * `scale` is how many points of the picture each of them gets.
 *
 * Firefox has a function for this too (ScreenshotsUtils.createCanvas). It cannot be stopped, it shows a message of
 * Firefox when a page is too long, and what always stays at the top of a page ends up in the middle of the picture. */

/** No picture can be longer or wider than this, and one with more points only fills the memory. */
const LONGEST = 32_766
const MOST_POINTS = 160_000_000

/** As much as the engine draws at once. Of a very long page it would have to hold everything in memory. */
const STRIP = 1024

/** Less than this is a mistake in the sums and not a part of the page. */
const NOTHING = 0.01

/** The engine draws a strip in a moment. When it takes this long it will never come, and nobody shall wait for it. */
const LONGEST_WAIT = 10_000

export const isInside = (inner, outer) =>
  inner.left >= outer.left - 0.5 &&
  inner.top >= outer.top - 0.5 &&
  inner.left + inner.width <= outer.left + outer.width + 0.5 &&
  inner.top + inner.height <= outer.top + outer.height + 0.5

/** The part that two of them share, or null. */
export function common(a, b) {
  const left = Math.max(a.left, b.left)
  const top = Math.max(a.top, b.top)
  const width = Math.min(a.left + a.width, b.left + b.width) - left
  const height = Math.min(a.top + a.height, b.top + b.height) - top
  return width > 0 && height > 0 ? { left, top, width, height } : null
}

/** How sharp a picture of this size can be, and how much of it there is room for: `most` is the height that it could have.
 * First it becomes less sharp, down to one point for each pixel, which is still easy to read. Only what is longer even then
 * is cut off at the end. */
export function fitting({ width, height }, scale) {
  const sharpest = Math.min(LONGEST / Math.max(width, height), Math.sqrt(MOST_POINTS / (width * height)))
  const use = Math.min(scale, Math.max(sharpest, Math.min(1, scale)))
  const wide = Math.min(width, Math.floor(LONGEST / use))
  const most = Math.floor(Math.min(LONGEST / use, MOST_POINTS / (wide * use * use)))
  return { scale: use, width: wide, height: Math.min(height, most), most, isCut: wide < width || most < height }
}

/** White, like the paper under every page. */
export function emptyPicture(width, height) {
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(width)), Math.max(1, Math.round(height)))
  const pen = canvas.getContext('2d', { willReadFrequently: true })
  pen.fillStyle = '#fff'
  pen.fillRect(0, 0, canvas.width, canvas.height)
  return canvas
}

/** The same picture with room at its end, or without what is left over there. */
export function withHeight(picture, height) {
  const canvas = emptyPicture(picture.width, height)
  canvas.getContext('2d').drawImage(picture, 0, 0)
  return canvas
}

/** The height of a strip that comes out in whole points. Otherwise a little would be missing between any two of them. */
function stripFor(scale) {
  const missing = height => Math.abs(height * scale - Math.round(height * scale))
  return Array.from({ length: 200 }, (_, less) => STRIP - less).reduce((best, height) => (missing(height) < missing(best) - 1e-6 ? height : best))
}

async function snapshot(browser, rect, scale, asAtTop) {
  const late = new Promise((_, reject) => setTimeout(reject, LONGEST_WAIT, new Error('The page was not drawn')))
  return Promise.race([browser.browsingContext.currentWindowGlobal.drawSnapshot(rect, scale, '#fff', asAtTop), late])
}

/** `asAtTop` draws what never scrolls away where it is at the very beginning of the page. */
export async function drawPage(browser, { left, top, width, height }, scale, { asAtTop = false, signal, progress = () => {} } = {}) {
  const canvas = emptyPicture(width * scale, height * scale)
  const pen = canvas.getContext('2d')
  // The engine draws whole pixels of the page only. On a zoomed page a part can begin in the middle of one.
  const x = Math.floor(left + NOTHING)
  const y = Math.floor(top + NOTHING)
  const wide = Math.ceil(left + width - NOTHING) - x
  const tall = Math.ceil(top + height - NOTHING) - y
  const strip = stripFor(scale)
  for (let from = 0; from < tall; from += strip) {
    signal?.throwIfAborted()
    const part = await snapshot(browser, new DOMRect(x, y + from, wide, Math.min(strip, tall - from)), scale, asAtTop)
    pen.drawImage(part, -Math.round((left - x) * scale), Math.round(from * scale) - Math.round((top - y) * scale))
    part.close()
    progress(Math.min(1, (from + strip) / tall))
  }
  signal?.throwIfAborted()
  return canvas
}

/** Paints over a part of a picture. `origin` is where on the page that one begins. */
export function fill(picture, origin, rect, scale, colour) {
  const pen = picture.getContext('2d')
  pen.fillStyle = colour
  pen.fillRect((rect.left - origin.left) * scale, (rect.top - origin.top) * scale, rect.width * scale, rect.height * scale)
}

/** A piece out of a picture that is there already. `origin` is where on the page that one begins. */
export function cutOut(picture, origin, rect, scale) {
  const x = Math.max(0, Math.round((rect.left - origin.left) * scale))
  const y = Math.max(0, Math.round((rect.top - origin.top) * scale))
  const width = Math.max(1, Math.min(picture.width - x, Math.round(rect.width * scale)))
  const height = Math.max(1, Math.min(picture.height - y, Math.round(rect.height * scale)))
  const canvas = new OffscreenCanvas(width, height)
  canvas.getContext('2d', { willReadFrequently: true }).drawImage(picture, x, y, width, height, 0, 0, width, height)
  return canvas
}
