/* The outermost shell of a disk image. A list at its end says which chunk of the file holds which part of the disk, and how
 * the chunk is packed. openDisk() makes a plain disk of it that can be read at any place: only chunks that are really needed
 * are unpacked, and only as far as they are needed. */

import { unpackAdc } from './adc.mjs'
import { unpackBzip2 } from './bzip2.mjs'
import { inflate } from './inflate.mjs'
import { bytesAt, letters, must, viewOf, wide } from './limits.mjs'
import { unpackLzfse } from './lzfse.mjs'
import { unpackXz } from './lzma.mjs'
import { inList, readList } from './plist.mjs'

export const SECTOR = 512

/** Enough for a disk of more than 100 GB. */
const LARGEST_LIST = 8 * 2 ** 20
const LARGEST_CHUNK = 16 * 2 ** 20
/** Packers make parts that are much larger than this, so nobody has to wait for thousands of tiny ones. */
const SMALLEST_PART = 4096

/* The table of a part of the disk, and the lines in it. */
const TABLE_HEAD = 204
const LINE = 40

/** Chunks of this kind are not packed. */
const PLAIN = 1
const UNPACKERS = { 0x80000004: unpackAdc, 0x80000005: inflate, 0x80000006: unpackBzip2, 0x80000007: unpackLzfse, 0x80000008: unpackXz }

/** The disk in this file, and where the parts of it begin that the list knows, the largest one first. */
export async function openDisk(source, allowance) {
  const file = {
    size: source.size,
    read(offset, length) {
      allowance.take('looks')
      allowance.take('read', length)
      return source.read(offset, length)
    },
  }
  if (file.size < SECTOR) return { ...file, starts: [] }
  const tail = await bytesAt(file, file.size - SECTOR, SECTOR)
  // Without this mark the file is not packed: it is the disk itself.
  if (letters(tail, 0, 4) !== 'koly') return { ...file, starts: [] }

  const view = viewOf(tail)
  const listLength = wide(view, 224)
  must(listLength > 0 && listLength <= LARGEST_LIST)
  const list = readList(await bytesAt(file, wide(view, 216), listLength))
  const tables = inList(list, 'resource-fork', 'blkx').map(entry => tableIn(viewOf(inList(entry, 'Data')), wide(view, 24)))
  const chunks = tables.flatMap(table => table.chunks).sort((a, b) => a.start - b.start)
  must(chunks.every((chunk, i) => !i || chunk.start >= chunks[i - 1].end))
  return {
    size: Math.max(...tables.map(table => table.start + table.size)),
    read: (offset, length) => readChunks(file, chunks, offset, length, allowance),
    starts: tables.sort((a, b) => b.size - a.size).map(table => table.start),
  }
}

/** Each table is about one part of the disk. */
function tableIn(view, fileStart) {
  must(view.getUint32(0) === 0x6d697368)
  const start = wide(view, 8) * SECTOR
  const size = wide(view, 16) * SECTOR
  must(Number.isSafeInteger(start + size))
  // On old images the places in each table are counted from a place of its own.
  const base = fileStart + wide(view, 24)
  const chunks = []
  const end = TABLE_HEAD + view.getUint32(200) * LINE
  for (let at = TABLE_HEAD; at < end; at += LINE) {
    const kind = view.getUint32(at)
    const from = start + wide(view, at + 8) * SECTOR
    const to = from + wide(view, at + 16) * SECTOR
    // Whatever no chunk speaks of is empty, so those that hold nothing can be left out.
    if (from === to || (kind !== PLAIN && !UNPACKERS[kind])) continue
    must(to <= start + size)
    chunks.push({ kind, start: from, end: to, at: base + wide(view, at + 24), packed: wide(view, at + 32), filled: 0, parts: 0 })
  }
  return { start, size, chunks }
}

async function readChunks(file, chunks, offset, length, allowance) {
  const out = new Uint8Array(length)
  const end = offset + length
  for (let i = firstBehind(chunks, offset); i < chunks.length && chunks[i].start < end; i++) {
    const chunk = chunks[i]
    const from = Math.max(offset, chunk.start)
    const to = Math.min(end, chunk.end)
    out.set(await partOf(file, chunk, from - chunk.start, to - chunk.start, allowance), from - offset)
  }
  return out
}

/** The first chunk that ends behind this place. There can be many thousands of them. */
function firstBehind(chunks, offset) {
  let low = 0
  let high = chunks.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (chunks[middle].end <= offset) low = middle + 1
    else high = middle
  }
  return low
}

/** What was unpacked once is kept until the end: the parts of a disk that are needed mostly lie side by side. */
async function partOf(file, chunk, from, to, allowance) {
  if (chunk.kind === PLAIN) {
    must(to <= chunk.packed)
    return bytesAt(file, chunk.at + from, to - from)
  }
  if (!chunk.steps) {
    const size = chunk.end - chunk.start
    must(size <= LARGEST_CHUNK && chunk.packed <= LARGEST_CHUNK)
    allowance.take('room', size)
    const packed = await bytesAt(file, chunk.at, chunk.packed)
    chunk.out = new Uint8Array(size)
    chunk.steps = UNPACKERS[chunk.kind](packed, chunk.out)
  }
  while (chunk.filled < to) {
    must(chunk.parts++ < 8 + (chunk.packed + chunk.out.length) / SMALLEST_PART)
    const { value, done } = await chunk.steps.next()
    must(!done)
    allowance.take('unpacked', value - chunk.filled)
    chunk.filled = value
  }
  return chunk.out.subarray(from, to)
}
