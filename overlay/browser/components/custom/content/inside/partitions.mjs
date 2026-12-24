/* Where on a disk a file system may begin. The list of a disk image says it, or a map at the beginning of the disk, of which
 * there are three kinds, or the whole disk is nothing but one file system. */

import { bytesAt, letters, must, viewOf, wide } from './limits.mjs'
import { SECTOR } from './udif.mjs'

/** A disk with a program on it has four or five parts, and most of them are only maps. */
const MOST_PARTS = 24

/** All these places once. The maps are only read when nothing was found before. */
export async function* startsOn(disk) {
  const seen = new Set()
  for (const placesOn of [async () => [...disk.starts, 0], newMap, appleMap, oldMap]) {
    // A map that cannot be read says nothing, and the others still can.
    for (const start of await placesOn(disk).catch(() => [])) {
      if (seen.has(start) || seen.size === MOST_PARTS) continue
      seen.add(start)
      yield start
    }
  }
}

/** GPT, as on every Mac since 2006. */
async function newMap(disk) {
  const head = await bytesAt(disk, SECTOR, SECTOR)
  if (letters(head, 0, 8) !== 'EFI PART') return []
  const view = viewOf(head)
  const size = view.getUint32(84, true)
  must(size >= 128 && size <= 4096)
  const count = Math.min(view.getUint32(80, true), MOST_PARTS)
  const lines = viewOf(await bytesAt(disk, wide(view, 72, true) * SECTOR, count * size))
  return placesIn(count, i => wide(lines, i * size + 32, true) * SECTOR)
}

/** Apple's own map, on older ones and still on many disk images. */
async function appleMap(disk) {
  const head = viewOf(await bytesAt(disk, 0, SECTOR))
  if (head.getUint16(0) !== 0x4552) return []
  const size = head.getUint16(2)
  must(size >= SECTOR)
  const lines = viewOf(await bytesAt(disk, size, MOST_PARTS * size))
  return placesIn(MOST_PARTS, i => (lines.getUint16(i * size) === 0x504d ? lines.getUint32(i * size + 8) * size : 0))
}

/** MBR, as on disks for other computers. */
async function oldMap(disk) {
  const head = viewOf(await bytesAt(disk, 0, SECTOR))
  if (head.getUint16(510) !== 0x55aa) return []
  return placesIn(4, i => head.getUint32(454 + i * 16, true) * SECTOR)
}

const placesIn = (count, placeOf) => Array.from({ length: count }, (_, i) => placeOf(i)).filter(Boolean)
