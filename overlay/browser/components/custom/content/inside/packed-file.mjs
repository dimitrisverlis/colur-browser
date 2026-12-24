/* Files that the file system itself has packed. Nobody notices it on a Mac. How a file is packed stands in an attribute of it,
 * and what is packed stands there too when it is short, or otherwise in its resources, in blocks of 64 kilobytes. */

import { inflate } from './inflate.mjs'
import { bytesAt, letters, must, openInside, viewOf, wide } from './limits.mjs'
import { unpackLzfse } from './lzfse.mjs'
import { unpackLzvn } from './lzvn.mjs'

/** The name of that attribute, and the mark on a file that has it. */
export const PACKING = 'com.apple.decmpfs'
export const IS_PACKED = 0x20

const HEAD = 16
const BLOCK = 65536
const LARGEST_ATTRIBUTE = 2 * BLOCK
const LARGEST_FILE = 8 * 2 ** 20

async function toTheEnd(steps, out) {
  let filled = 0
  for await (const now of steps) filled = now
  must(filled === out.length)
}

/* Each packing says by the first byte that a block became no smaller and stands there as it was. */
const PLAIN = { isPlain: () => true, unpack: null }
const ZLIB = { isPlain: first => (first & 15) === 15, unpack: (packed, out) => toTheEnd(inflate(packed, out), out) }
const LZVN = { isPlain: first => first === 6, unpack: (packed, out) => unpackLzvn(packed, out, 0, out.length) }
const LZFSE = { isPlain: first => first !== 0x62, unpack: (packed, out) => toTheEnd(unpackLzfse(packed, out), out) }

/* By their numbers. Odd ones stand in the attribute, even ones in the resources. */
const WAYS = { 3: ZLIB, 4: ZLIB, 7: LZVN, 8: LZVN, 9: PLAIN, 10: PLAIN, 11: LZFSE, 12: LZFSE }
const ZLIB_OUTSIDE = 4

/** The file as it was before. `packing` is that attribute, and resourcesOf() opens the resources of the file. */
export async function unpackFile(packing, resourcesOf, allowance) {
  must(packing.size <= LARGEST_ATTRIBUTE)
  const attribute = await bytesAt(packing, 0, packing.size)
  must(letters(attribute, 0, 4) === 'fpmc')
  const head = viewOf(attribute)
  const kind = head.getUint32(4, true)
  const size = wide(head, 8, true)
  const way = WAYS[kind]
  must(way && size <= LARGEST_FILE)
  allowance.take('unpacked', size)
  const out = new Uint8Array(size)
  if (kind % 2) await unpackBlock(way, attribute.subarray(HEAD), out)
  else {
    const resources = await resourcesOf()
    const places = await (kind === ZLIB_OUTSIDE ? placesInTable : placesInRow)(resources, Math.ceil(size / BLOCK))
    for (const [i, { from, length }] of places.entries()) {
      must(length <= BLOCK * 2)
      await unpackBlock(way, await bytesAt(resources, from, length), out.subarray(i * BLOCK, (i + 1) * BLOCK))
    }
  }
  return openInside(out)
}

async function unpackBlock({ isPlain, unpack }, packed, out) {
  if (!out.length) return
  if (!isPlain(packed[0])) return unpack(packed, out)
  must(packed.length > out.length)
  out.set(packed.subarray(1, out.length + 1))
}

/** With zlib the blocks are a resource like others: behind its head stands a table with the place and the length of each. */
async function placesInTable(resources, count) {
  const table = viewOf(await bytesAt(resources, 0, 4)).getUint32(0) + 4
  const lines = viewOf(await bytesAt(resources, table + 4, count * 8))
  return Array.from({ length: count }, (_, i) => ({ from: table + lines.getUint32(i * 8, true), length: lines.getUint32(i * 8 + 4, true) }))
}

/** Otherwise there is only a row of places, and each block ends where the next one begins. */
async function placesInRow(resources, count) {
  const row = viewOf(await bytesAt(resources, 0, count * 4 + 4))
  const place = i => row.getUint32(i * 4, true)
  return Array.from({ length: count }, (_, i) => ({ from: place(i), length: place(i + 1) - place(i) }))
}
