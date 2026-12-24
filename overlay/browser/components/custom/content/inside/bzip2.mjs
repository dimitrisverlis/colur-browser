/* Unpacks a chunk that is packed with bzip2. Its data is a row of blocks of up to 900 000 bytes, and each of them can only be
 * unpacked as a whole: its bytes are sorted by what follows them, and only the last step brings them back into their order. */

import { must, viewOf, withSpare } from './limits.mjs'

const START = 0x425a68
const BLOCK = 0x314159265359
const END = 0x177245385090

const LARGEST_BLOCK = 900_000
const LONGEST_CODE = 20
/** Codes up to this length are found with one look into a table. Nearly all of them are shorter. */
const QUICK = 10
/** After so many symbols another table of codes may be used. */
const GROUP = 50

/** One place for the bytes of all blocks of all chunks. A file could be made of thousands of tiny ones, and a place for each
 * of them would take many gigabytes. No block is ever left half done, so they do not get into each other's way. */
let space

/** Fills `out` and says after each block how far it is. */
export function* unpackBzip2(packed, out) {
  const bits = new Bits(withSpare(packed))
  space ??= new Uint32Array(LARGEST_BLOCK)
  let filled = 0
  while (filled < out.length) {
    must(bits.take(24) === START)
    // How large its blocks can be. There is room for the largest ones anyway.
    bits.at += 8
    for (;;) {
      const signature = bits.take(24) * 2 ** 24 + bits.take(24)
      // A checksum of 32 bits. A wrong picture would be seen anyway.
      bits.at += 32
      if (signature === END) break
      must(signature === BLOCK)
      filled = putInOrder(readBlock(bits), out, filled)
      yield filled
    }
    bits.at = (bits.at + 7) & ~7
  }
}

/** Takes numbers of up to 24 bits out of bytes, the highest bit first. */
class Bits {
  at = 0

  constructor(bytes) {
    this.view = viewOf(bytes)
  }

  take(count) {
    const value = (this.view.getUint32(this.at >>> 3) << (this.at & 7)) >>> (32 - count)
    this.at += count
    return value
  }

  /** How many ones stand here before the next zero. */
  ones() {
    let count = 0
    while (this.take(1)) count++
    return count
  }
}

function readBlock(bits) {
  // Very old versions could shuffle a block. Nobody has done so since 1997.
  must(bits.take(1) === 0)
  const origin = bits.take(24)
  const known = readKnownBytes(bits)
  const tableCount = bits.take(3)
  const choices = readChoices(bits, bits.take(15), tableCount)
  const tables = Array.from({ length: tableCount }, () => readTable(bits, known.length + 2))
  const { bytes, counts } = readBytes(bits, tables, choices, known)
  must(origin < bytes.length)
  return { origin, bytes, counts }
}

/** The bytes that appear in this block at all, in two steps: which sixteenths of all bytes, and which of those. */
function readKnownBytes(bits) {
  const known = []
  const groups = bits.take(16)
  for (let group = 0; group < 16; group++) {
    if (!(groups & (0x8000 >> group))) continue
    const members = bits.take(16)
    for (let i = 0; i < 16; i++) if (members & (0x8000 >> i)) known.push(group * 16 + i)
  }
  must(known.length)
  return known
}

/** Which table counts for which group of symbols. Those that were used last have the smallest numbers. */
function readChoices(bits, count, tableCount) {
  const latest = [0, 1, 2, 3, 4, 5]
  return Uint8Array.from({ length: count }, () => {
    const place = bits.ones()
    must(place < tableCount)
    latest.unshift(...latest.splice(place, 1))
    return latest[0]
  })
}

/** The codes follow from their lengths alone: short ones come first, and those of the same length in the order of their symbols. */
function readTable(bits, size) {
  const lengths = new Uint8Array(size)
  let length = bits.take(5)
  for (let i = 0; i < size; i++) {
    while (bits.take(1)) length += bits.take(1) ? -1 : 1
    must(length > 0 && length <= LONGEST_CODE)
    lengths[i] = length
  }
  const symbols = new Uint16Array(size)
  const quick = new Uint16Array(1 << QUICK)
  const limits = new Int32Array(LONGEST_CODE + 2)
  const shifts = new Int32Array(LONGEST_CODE + 2)
  let code = 0
  let count = 0
  for (length = 1; length <= LONGEST_CODE; length++) {
    shifts[length] = count - code
    for (let symbol = 0; symbol < size; symbol++) {
      if (lengths[symbol] !== length) continue
      symbols[count++] = symbol
      if (length <= QUICK) quick.fill((symbol << 5) | length, code << (QUICK - length), (code + 1) << (QUICK - length))
      code++
    }
    limits[length] = code << (LONGEST_CODE - length)
    must(limits[length] <= 1 << LONGEST_CODE)
    code <<= 1
  }
  return { symbols, quick, limits, shifts }
}

/** The bytes of a block, still sorted, and how often each one appears. */
function readBytes(bits, tables, choices, known) {
  const { view } = bits
  const bytes = space
  let { at } = bits
  // Bytes that appeared last stand in front, so their numbers are small.
  const latest = Uint8Array.from(known)
  const end = latest.length + 1
  const counts = new Uint32Array(256)
  let filled = 0
  // The two smallest symbols are the digits of a number that says how often the byte in front comes again.
  let run = 0
  let digit = 1
  for (let group = 0; ; group++) {
    must(group < choices.length)
    const { symbols, quick, limits, shifts } = tables[choices[group]]
    for (let i = 0; i < GROUP; i++) {
      const next = (view.getUint32(at >>> 3) << (at & 7)) >>> (32 - LONGEST_CODE)
      let symbol = quick[next >>> (LONGEST_CODE - QUICK)]
      let length = symbol & 31
      if (length) symbol >>= 5
      else {
        length = QUICK + 1
        while (next >= limits[length]) must(++length <= LONGEST_CODE)
        symbol = symbols[(next >>> (LONGEST_CODE - length)) + shifts[length]]
      }
      at += length
      if (symbol < 2) {
        run += (symbol + 1) * digit
        digit *= 2
        must(run <= bytes.length)
        continue
      }
      if (run) {
        must(filled + run <= bytes.length)
        bytes.fill(latest[0], filled, filled + run)
        counts[latest[0]] += run
        filled += run
        run = 0
        digit = 1
      }
      if (symbol === end) {
        bits.at = at
        return { bytes: bytes.subarray(0, filled), counts }
      }
      must(filled < bytes.length)
      const byte = latest[symbol - 1]
      latest.copyWithin(1, 0, symbol - 1)
      latest[0] = byte
      counts[byte]++
      bytes[filled++] = byte
    }
  }
}

/** Each byte stands in the lowest 8 bits of its place. The other 24 get the place of the one that follows it. */
function putInOrder({ origin, bytes, counts }, out, filled) {
  let sum = 0
  const starts = counts.map(count => (sum += count) - count)
  for (let i = 0; i < bytes.length; i++) bytes[starts[bytes[i] & 255]++] |= i << 8
  let place = bytes[origin] >>> 8
  let last = -1
  let same = 0
  for (let i = 0; i < bytes.length; i++) {
    const next = bytes[place]
    const byte = next & 255
    place = next >>> 8
    if (same === 4) {
      // After four equal bytes stands how many more of them follow.
      must(filled + byte <= out.length)
      out.fill(last, filled, filled + byte)
      filled += byte
      same = 0
      last = -1
      continue
    }
    same = byte === last ? same + 1 : 1
    last = byte
    out[filled++] = byte
  }
  must(filled <= out.length)
  return filled
}
