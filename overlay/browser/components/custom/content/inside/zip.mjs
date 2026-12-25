/* Reads a zip file without ever holding all of it: the list of what is in it, and each file as a stream. It may come from anywhere,
 * so every place in it is checked before it is read. */

import { bytesAt, must, viewOf, wide } from './limits.mjs'

/** With these numbers begin the end of a zip file, a line in its list, and a file in it. The last two are for very large ones. */
const [END, LINE, FILE, FAR_PLACE, FAR_END] = [0x06054b50, 0x02014b50, 0x04034b50, 0x07064b50, 0x06064b50]
const [END_SIZE, LINE_SIZE, FILE_SIZE, FAR_PLACE_SIZE, FAR_END_SIZE] = [22, 46, 30, 20, 56]
/** Somebody can have written a note behind the end. */
const LONGEST_NOTE = 65_535

/** The list of a whole archive with a hundred thousand photographs, and a small file beside each of them, is about so long. */
const LARGEST_LIST = 64 * 2 ** 20
/** What does not fit into four bytes stands in a part of its own. */
const FULL = 0xffffffff
const FAR_PART = 1

const words = new TextDecoder()

async function endOf(source) {
  const length = Math.min(source.size, END_SIZE + LONGEST_NOTE)
  const from = source.size - length
  const last = viewOf(await bytesAt(source, from, length))
  let at = length - END_SIZE
  while (at >= 0 && last.getUint32(at, true) !== END) at--
  must(at >= 0)
  const [count, size, offset] = [last.getUint16(at + 10, true), last.getUint32(at + 12, true), last.getUint32(at + 16, true)]
  if (count !== 0xffff && offset !== FULL && size !== FULL) return { count, size, offset }
  must(at >= FAR_PLACE_SIZE && last.getUint32(at - FAR_PLACE_SIZE, true) === FAR_PLACE)
  const far = viewOf(await bytesAt(source, wide(last, at - FAR_PLACE_SIZE + 8, true), FAR_END_SIZE))
  must(far.getUint32(0, true) === FAR_END)
  return { count: wide(far, 32, true), size: wide(far, 40, true), offset: wide(far, 48, true) }
}

/** The numbers that did not fit, in the order in which they are written there. */
function farNumbers(view, from, length) {
  for (let at = from; at + 4 <= from + length; at += 4 + view.getUint16(at + 2, true)) {
    if (view.getUint16(at, true) !== FAR_PART) continue
    const end = Math.min(at + 4 + view.getUint16(at + 2, true), from + length)
    return Array.from({ length: Math.floor((end - at - 4) / 8) }, (_, one) => wide(view, at + 4 + one * 8, true))
  }
  return []
}

/** So many bytes are read at once, and so many of them handed over. The engine unpacks these before anybody can stop it, and one byte
 * can become a thousand. */
const GULP = 1024 * 1024
const SIP = 8192

/** A file in there as a stream of bytes. */
async function streamOf(source, { offset, packed, way }) {
  const head = viewOf(await bytesAt(source, offset, FILE_SIZE))
  must(head.getUint32(0, true) === FILE)
  let at = offset + FILE_SIZE + head.getUint16(26, true) + head.getUint16(28, true)
  const end = at + packed
  must(end <= source.size)
  let bytes = new Uint8Array()
  const sips = new ReadableStream({
    async pull(stream) {
      if (!bytes.length) {
        if (at >= end) return stream.close()
        bytes = await bytesAt(source, at, Math.min(GULP, end - at))
        at += bytes.length
      }
      stream.enqueue(bytes.slice(0, SIP))
      bytes = bytes.subarray(SIP)
    },
  })
  return way ? sips.pipeThrough(new DecompressionStream('deflate-raw')) : sips
}

/** Everything in it with a name that somebody wants: { name, size, place, open }. `open` gives the stream, and `place` is where it lies.
 * What is packed in another way than all zip files, or locked, is left out. */
export async function filesInZip(source, isWanted = () => true) {
  const { count, size, offset } = await endOf(source)
  must(size <= LARGEST_LIST)
  const list = await bytesAt(source, offset, size)
  const view = viewOf(list)
  const files = []
  for (let at = 0, left = count; left; left--) {
    must(at + LINE_SIZE <= size && view.getUint32(at, true) === LINE)
    const [flags, way] = [view.getUint16(at + 8, true), view.getUint16(at + 10, true)]
    const [nameLength, moreLength, noteLength] = [28, 30, 32].map(place => view.getUint16(at + place, true))
    const name = words.decode(list.subarray(at + LINE_SIZE, at + LINE_SIZE + nameLength))
    const more = at + LINE_SIZE + nameLength
    must(more + moreLength + noteLength <= size)
    const far = farNumbers(view, more, moreLength)
    const [whole, packed, place] = [24, 20, 42].map(where => {
      const number = view.getUint32(at + where, true)
      return number === FULL ? far.shift() : number
    })
    must([whole, packed, place].every(Number.isSafeInteger))
    if (!(flags & 1) && [0, 8].includes(way) && isWanted(name)) files.push({ name, size: whole, place, open: () => streamOf(source, { offset: place, packed, way }) })
    at = more + moreLength + noteLength
  }
  return files
}
