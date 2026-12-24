/* Unpacks a chunk that is packed with LZMA in an .xz file, as the smallest disk images are. Such a file is a row of blocks,
 * a block is a row of pieces, and each piece says how long it is, packed and unpacked. */

import { letters, must } from './limits.mjs'

const MAGIC = '\xfd7zXZ\0'
const LZMA2 = 0x21
/** How many bytes of a checksum follow each block, by the number of its kind. */
const CHECKSUMS = { 0: 0, 1: 4, 4: 8, 10: 32 }

/** Fills `out` and says after each piece how far it is. */
export function* unpackXz(packed, out) {
  must(letters(packed, 0, 6) === MAGIC)
  const checksum = CHECKSUMS[packed[7] & 15]
  const lzma = newLzma(packed, out)
  // Behind the last block stands a list of all of them, which begins with a zero.
  for (let at = 12; packed[at]; ) {
    at = yield* unpackBlock(packed, at, lzma)
    must(checksum !== undefined)
    at = ((at + 3) & ~3) + checksum
  }
}

function* unpackBlock(packed, start, lzma) {
  const headerEnd = start + (packed[start] + 1) * 4
  const flags = packed[start + 1]
  let at = start + 2
  // Its two sizes may stand here. They take as many bytes as they need, and only the last one of each is below 128.
  for (let sizes = ((flags >> 6) & 1) + (flags >> 7); sizes > 0 && at < headerEnd; at++) if (packed[at] < 128) sizes--
  must((flags & 3) === 0 && packed[at] === LZMA2)
  for (at = headerEnd; packed[at] !== 0; ) {
    at = lzma.unpackPiece(at)
    yield lzma.filled()
  }
  return at + 1
}

/* A probability is a number of 2048. All of them begin in the middle and learn from every bit. */
const even = count => new Uint16Array(count).fill(1024)
const newLengths = () => ({ choices: even(2), short: even(128), middle: even(128), long: even(256) })

/** The state says what was made last: below 7 it was a letter, otherwise a copy. */
const FIRST_COPY = 7

/** All of it is one function, because nearly every bit needs nearly everything in it. number() does most of the work, and it is
 * twice as fast with variables of its own. Both numbers of the coder keep their sign (| 0) for the same reason. */
function newLzma(packed, out) {
  let at = 0
  let filled = 0
  /** Everything counts from here: a packer can forget what came before, and then it begins as if there was nothing. */
  let start = 0

  /* ---- The coder: which bit is meant depends on how likely it is. */

  let range = 0
  let code = 0

  function bit(odds, index) {
    const chance = odds[index]
    const bound = Math.imul(range >>> 11, chance)
    let value = 0
    if (code >>> 0 < bound >>> 0) {
      range = bound
      odds[index] = chance + ((2048 - chance) >> 5)
    } else {
      range = (range - bound) | 0
      code = (code - bound) | 0
      odds[index] = chance - (chance >> 5)
      value = 1
    }
    if (range >>> 24 === 0) {
      range <<= 8
      code = (code << 8) | packed[at++]
    }
    return value
  }

  /** A number below the limit, the highest bit first. What is known of it already says where the probability of the next bit
   * stands. */
  function number(odds, from, limit) {
    let myRange = range
    let myCode = code
    let myAt = at
    let value = 1
    while (value < limit) {
      const index = from + value
      const chance = odds[index]
      const bound = Math.imul(myRange >>> 11, chance)
      if (myCode >>> 0 < bound >>> 0) {
        myRange = bound
        odds[index] = chance + ((2048 - chance) >> 5)
        value <<= 1
      } else {
        myRange = (myRange - bound) | 0
        myCode = (myCode - bound) | 0
        odds[index] = chance - (chance >> 5)
        value = (value << 1) | 1
      }
      if (myRange >>> 24 === 0) {
        myRange <<= 8
        myCode = (myCode << 8) | packed[myAt++]
      }
    }
    range = myRange
    code = myCode
    at = myAt
    return value - limit
  }

  /** The same for a number that was written with its last bit first. */
  function backwards(odds, from, bits) {
    const written = number(odds, from, 1 << bits)
    let value = 0
    for (let i = 0; i < bits; i++) value = (value << 1) | ((written >> i) & 1)
    return value
  }

  /** A number of which each bit is as likely as its opposite. */
  function plain(bits) {
    let value = 0
    for (let i = 0; i < bits; i++) {
      range >>>= 1
      const isSet = code >>> 0 >= range >>> 0
      if (isSet) code = (code - range) | 0
      value = (value << 1) | (isSet ? 1 : 0)
      if (range >>> 24 === 0) {
        range <<= 8
        code = (code << 8) | packed[at++]
      }
    }
    return value
  }

  /* ---- What it has learned, and the last four distances. */

  let letterBits = 0
  let letterPlaces = 0
  let places = 0
  let state = 0
  let first = 0
  let second = 0
  let third = 0
  let fourth = 0
  let odds = null

  function setProperties(byte) {
    must(byte < 225)
    const placeBits = Math.floor(byte / 9) % 5
    letterBits = byte % 9
    must(letterBits + placeBits <= 4)
    letterPlaces = (1 << placeBits) - 1
    places = (1 << Math.floor(byte / 45)) - 1
    odds = {}
  }

  function beginAnew() {
    must(odds)
    state = first = second = third = fourth = 0
    odds = {
      letters: even((letterPlaces + 1) * 0x300 << letterBits),
      isCopy: even(192),
      isOld: even(12),
      isNotFirst: even(12),
      isNotSecond: even(12),
      isNotThird: even(12),
      isLong: even(192),
      slots: even(256),
      distances: even(128),
      ends: even(16),
      lengths: newLengths(),
      oldLengths: newLengths(),
    }
  }

  /* ---- Letters and copies */

  function letter() {
    const place = filled - start
    const before = place ? out[filled - 1] : 0
    const from = 0x300 * (((place & letterPlaces) << letterBits) + (before >> (8 - letterBits)))
    const value = state < FIRST_COPY ? number(odds.letters, from, 256) : letterAfterCopy(from)
    out[filled++] = value
    state = state < 4 ? 0 : state < 10 ? state - 3 : state - 6
  }

  /** A copy has just ended, so this byte is another one than the next one there. That one helps to guess as long as their
   * bits agree: until then the probabilities stand in another part of the table. */
  function letterAfterCopy(from) {
    let other = out[filled - first - 1]
    let part = 256
    let value = 1
    while (value < 256) {
      other <<= 1
      const expected = other & part
      const next = bit(odds.letters, from + part + expected + value)
      value = (value << 1) | next
      part &= next ? expected : ~expected
    }
    return value - 256
  }

  function lengthFrom(lengths, place) {
    if (!bit(lengths.choices, 0)) return 2 + number(lengths.short, place << 3, 8)
    if (!bit(lengths.choices, 1)) return 10 + number(lengths.middle, place << 3, 8)
    return 18 + number(lengths.long, 0, 256)
  }

  function newDistance(length) {
    const slot = number(odds.slots, Math.min(length - 2, 3) << 6, 64)
    if (slot < 4) return slot
    const bits = (slot >> 1) - 1
    const nearest = (2 | (slot & 1)) << bits
    if (slot < 14) return nearest + backwards(odds.distances, nearest - slot, bits)
    return nearest + (plain(bits - 4) << 4) + backwards(odds.ends, 0, 4)
  }

  /** Brings one of the last distances to the front. */
  function chooseOld() {
    let chosen = second
    if (bit(odds.isNotSecond, state)) {
      chosen = third
      if (bit(odds.isNotThird, state)) {
        chosen = fourth
        fourth = third
      }
      third = second
    }
    second = first
    first = chosen
  }

  /** Decides how long the next copy is and leaves its distance in `first`. */
  function nextCopy() {
    const place = (filled - start) & places
    const wasCopy = state >= FIRST_COPY
    if (!bit(odds.isOld, state)) {
      const length = lengthFrom(odds.lengths, place)
      fourth = third
      third = second
      second = first
      first = newDistance(length)
      state = wasCopy ? 10 : 7
      return length
    }
    if (bit(odds.isNotFirst, state)) chooseOld()
    else if (!bit(odds.isLong, (state << 4) + place)) {
      state = wasCopy ? 11 : 9
      return 1
    }
    state = wasCopy ? 11 : 8
    return lengthFrom(odds.oldLengths, place)
  }

  function copy(end) {
    const length = nextCopy()
    must(first >= 0 && first < filled - start && filled + length <= end)
    let to = filled
    for (let from = filled - first - 1; from < filled - first - 1 + length; from++) out[to++] = out[from]
    filled = to
  }

  const pairAt = place => (packed[place] << 8) | packed[place + 1]

  /** Unpacks the piece that begins here and says where the next one begins. */
  function unpackPiece(head) {
    const kind = packed[head]
    must(kind < 3 || kind >= 128)
    const isPacked = kind >= 128
    const end = filled + (isPacked ? (kind & 31) << 16 : 0) + pairAt(head + 1) + 1
    must(end <= out.length)
    if (!isPacked) {
      const next = head + 3 + end - filled
      must(next <= packed.length)
      if (kind === 1) start = filled
      out.set(packed.subarray(head + 3, next), filled)
      filled = end
      return next
    }
    // It may forget everything (3), bring new properties (2), learn anew (1), or just go on.
    const reset = (kind >> 5) & 3
    at = head + 5
    if (reset === 3) start = filled
    if (reset >= 2) setProperties(packed[at++])
    if (reset >= 1) beginAnew()
    must(odds?.letters)
    const next = at + pairAt(head + 3) + 1
    range = -1
    code = (pairAt(at + 1) << 16) | pairAt(at + 3)
    at += 5
    while (filled < end) {
      if (bit(odds.isCopy, (state << 4) + ((filled - start) & places))) copy(end)
      else letter()
    }
    return next
  }

  return { unpackPiece, filled: () => filled }
}
