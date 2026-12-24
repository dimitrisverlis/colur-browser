/* How wide and how high a picture is when somebody looks at it, by what stands at its beginning. That says what a square
 * from its middle is. It also shows what may be drawn at all: a small file can be made to unpack to billions of points,
 * and whatever draws it would stand still for as long as that takes. */

const letters = (bytes, from, length) => String.fromCharCode(...bytes.subarray(from, from + length))
const big = (bytes, at, length) => bytes.subarray(at, at + length).reduce((sum, byte) => sum * 256 + byte, 0)
const little = (bytes, at, length) => bytes.subarray(at, at + length).reduceRight((sum, byte) => sum * 256 + byte, 0)

const ORIENTATION = 0x112

/** Whoever holds a camera upright gets a picture that lies on its side, with a note that says so. */
function isOnItsSide(notes) {
  const number = letters(notes, 0, 2) === 'II' ? little : big
  const list = number(notes, 4, 4)
  const end = Math.min(notes.length, list + 2 + number(notes, list, 2) * 12)
  for (let at = list + 2; at < end; at += 12) if (number(notes, at, 2) === ORIENTATION) return number(notes, at + 8, 2) > 4
  return false
}

/** A PNG is a row of parts. The notes of a camera are of use only before the picture itself. */
function ofPng(bytes) {
  const measures = [big(bytes, 16, 4), big(bytes, 20, 4)]
  for (let at = 8; at + 12 < bytes.length; ) {
    const length = big(bytes, at, 4)
    const kind = letters(bytes, at + 4, 4)
    if (kind === 'eXIf') return isOnItsSide(bytes.subarray(at + 8, at + 8 + length)) ? measures.reverse() : measures
    if (kind === 'IDAT') break
    at += 12 + length
  }
  return measures
}

/** A JPEG is a row of parts too, each with its length. The measures stand in the one that begins a frame. */
function ofJpeg(bytes) {
  let isTurned = false
  let at = 2
  while (at + 9 < bytes.length && bytes[at] === 0xff) {
    const kind = bytes[at + 1]
    if (kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind)) {
      const measures = [big(bytes, at + 7, 2), big(bytes, at + 5, 2)]
      return isTurned ? measures.reverse() : measures
    }
    const length = big(bytes, at + 2, 2)
    if (kind === 0xe1 && letters(bytes, at + 4, 6) === 'Exif\0\0') isTurned = isOnItsSide(bytes.subarray(at + 10, at + 2 + length))
    // Any number of FF may stand before the letter of a part.
    at += kind === 0xff ? 1 : 2 + length
  }
  return null
}

function ofWebp(bytes) {
  const kind = letters(bytes, 12, 4)
  if (kind === 'VP8 ') return [little(bytes, 26, 2) & 0x3fff, little(bytes, 28, 2) & 0x3fff]
  if (kind === 'VP8X') return [little(bytes, 24, 3) + 1, little(bytes, 27, 3) + 1]
  if (kind !== 'VP8L') return null
  const both = little(bytes, 21, 4)
  return [(both % 2 ** 14) + 1, (Math.floor(both / 2 ** 14) % 2 ** 14) + 1]
}

/** AVIF says it once for each picture in the file. The others are small pieces of it, or what shines through. */
function ofAvif(bytes) {
  const start = letters(bytes, 0, 2 ** 15)
  const all = [...start.matchAll(/ispe/g)].map(({ index }) => [big(bytes, index + 8, 4), big(bytes, index + 12, 4)])
  if (!all.length) return null
  const largest = all.reduce((a, b) => (b[0] * b[1] > a[0] * a[1] ? b : a))
  const turn = start.indexOf('irot')
  // Counted in quarters.
  return turn >= 0 && bytes[turn + 4] % 2 ? largest.reverse() : largest
}

/** Width and height, or nothing for kinds that it does not know. */
export function measuresOf(bytes) {
  if (bytes.length < 32) return null
  if (letters(bytes, 1, 3) === 'PNG') return ofPng(bytes)
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return ofJpeg(bytes)
  if (letters(bytes, 0, 4) === 'GIF8') return [little(bytes, 6, 2), little(bytes, 8, 2)]
  if (letters(bytes, 0, 4) === 'RIFF' && letters(bytes, 8, 4) === 'WEBP') return ofWebp(bytes)
  // The height may be written as less than nothing. Then the rows stand from the top to the bottom.
  if (letters(bytes, 0, 2) === 'BM') return [little(bytes, 18, 4), Math.abs(little(bytes, 22, 4) | 0)]
  if (letters(bytes, 4, 4) === 'ftyp') return ofAvif(bytes)
  // An icon holds several sizes, all of them square and none of them larger.
  if (big(bytes, 0, 4) === 0x100) return [256, 256]
  return null
}
