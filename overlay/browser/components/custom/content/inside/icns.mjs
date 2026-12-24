/* Takes one picture out of an .icns file, which holds the logo of a program in many sizes: as PNG, or in very old programs
 * as plain colours. The engine cannot show JPEG 2000, the third kind, so it is passed over. */

import { bytesAt, letters, must, viewOf } from './limits.mjs'

const LARGEST_PICTURE = 8 * 2 ** 20
/** No logo is wider than 1024. A picture that says more of itself would only cost memory. */
const WIDEST = 2048
const MOST_PICTURES = 64

/** Enough of each picture to see what it is. */
const START = 24
const PNG = '\x89PNG\r\n\x1a\n'

/* The old kinds: how wide they are and in which other one stands how much of each point is seen. */
const OLD = { is32: [16, 's8mk'], il32: [32, 'l8mk'], ih32: [48, 'h8mk'], it32: [128, 't8mk'] }
/* Two later kinds have all of it in one. */
const NEWER = { ic04: 16, ic05: 32 }

/** The smallest PNG that is wide enough, otherwise plain colours that are, otherwise the largest that there is. */
export async function pictureIn(file, size) {
  const entries = await entriesIn(file)
  const fits = one => one.width >= size
  const order = one => (fits(one) ? (one.isPng ? 0 : 1) : 2)
  const pictures = entries.filter(entry => entry.width).sort((a, b) => order(a) - order(b) || (fits(a) ? a.width - b.width : b.width - a.width))
  for (const picture of pictures) {
    const found = await (picture.isPng ? png(file, picture) : colours(file, picture, entries)).catch(() => null)
    if (found) return found
  }
  return null
}

/** What stands in the file: a kind of four letters, a length, and the picture itself, one after the other. */
async function entriesIn(file) {
  must(letters(await bytesAt(file, 0, 4), 0, 4) === 'icns')
  const entries = []
  for (let at = 8; at + 8 <= file.size && entries.length < MOST_PICTURES; ) {
    const head = await bytesAt(file, at, Math.min(8 + START, file.size - at))
    const length = viewOf(head).getUint32(4)
    // What was read before can still be good when the end of the file is missing.
    if (length < 8 || at + length > file.size) break
    const kind = letters(head, 0, 4)
    const isPng = length > START && letters(head, 8, 8) === PNG
    entries.push({ kind, isPng, at: at + 8, length: length - 8, width: isPng ? widthOf(viewOf(head)) : widthOfColours(kind, head) })
    at += length
  }
  return entries
}

function widthOf(head) {
  const width = head.getUint32(8 + 16)
  const height = head.getUint32(8 + 20)
  return width <= WIDEST && height <= WIDEST ? width : 0
}

const widthOfColours = (kind, head) => OLD[kind]?.[0] ?? (letters(head, 8, 4) === 'ARGB' ? (NEWER[kind] ?? 0) : 0)

async function png(file, { at, length }) {
  must(length <= LARGEST_PICTURE)
  return { type: 'image/png', bytes: await bytesAt(file, at, length) }
}

/** First all of the reds, then all of the greens and all of the blues. */
async function colours(file, { kind, at, length, width }, entries) {
  const count = width * width
  must(length <= count * 5)
  const bytes = await bytesAt(file, at, length)
  const rgba = new Uint8ClampedArray(count * 4).fill(255)
  if (NEWER[kind]) {
    const parts = unpack(bytes.subarray(4), count * 4)
    ;[3, 0, 1, 2].forEach((channel, part) => spread(parts.subarray(part * count), rgba, channel))
  } else {
    // The largest one begins with four zeros that nobody needs.
    const parts = unpack(bytes.subarray(kind === 'it32' ? 4 : 0), count * 3)
    for (const channel of [0, 1, 2]) spread(parts.subarray(channel * count), rgba, channel)
    const mask = entries.find(entry => entry.kind === OLD[kind][1])
    if (mask?.length === count) spread(await bytesAt(file, mask.at, count), rgba, 3)
  }
  return { width, height: width, rgba }
}

function spread(values, rgba, channel) {
  for (let to = channel, i = 0; to < rgba.length; to += 4, i++) rgba[to] = values[i]
}

/** Either some bytes that differ, or one byte that comes many times. */
function unpack(packed, length) {
  const out = new Uint8Array(length)
  let filled = 0
  for (let at = 0; filled < length; ) {
    must(at < packed.length)
    const order = packed[at++]
    if (order < 128) {
      const part = packed.subarray(at, at + order + 1)
      must(filled + part.length <= length)
      out.set(part, filled)
      filled += part.length
      at += part.length
    } else {
      out.fill(packed[at++], filled, filled + order - 125)
      filled += order - 125
    }
  }
  return out
}
