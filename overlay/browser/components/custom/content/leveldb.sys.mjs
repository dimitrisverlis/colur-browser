/* Reads LevelDB, the kind of database in which Chrome keeps what somebody's devices tell each other. It is a folder with tables,
 * which never change once they are there, and with a log of what is newer than all of them. It only reads, also while the other
 * browser writes into it. */

/** Everything in here counts from the smallest end. */
const numberAt = (bytes, at, length) => {
  let number = 0
  for (let one = length - 1; one >= 0; one--) number = number * 256 + bytes[at + one]
  return number
}

/** Goes through bytes from the beginning to the end. What would lie behind the end throws. */
class Reader {
  constructor(bytes, at = 0) {
    this.bytes = bytes
    this.at = at
  }

  get isAtEnd() {
    return this.at >= this.bytes.length
  }

  /** A number in as few bytes as it needs, with seven bits in each. */
  number() {
    let number = 0
    for (let weight = 1; ; weight *= 128) {
      if (this.isAtEnd || weight > 2 ** 63) throw new Error('A number without an end')
      const byte = this.bytes[this.at++]
      number += (byte & 127) * weight
      if (byte < 128) return number
    }
  }

  take(length) {
    if (this.at + length > this.bytes.length) throw new Error('Cut off')
    return this.bytes.subarray(this.at, (this.at += length))
  }

  /** Something that says first how long it is. */
  part() {
    return this.take(this.number())
  }
}

export { Reader }

/** One letter for each byte. Names in there can hold any bytes. */
const letters = new TextDecoder('latin1')

/* ---- Snappy, the way in which the tables are packed: letters as they are, and pieces of what came before. */

/** Chrome's blocks are a few thousand bytes long, and only one with a single long value is longer. */
const LARGEST = 64 * 1024 * 1024

export function unpacked(bytes) {
  const from = new Reader(bytes)
  const size = from.number()
  if (size > LARGEST) throw new Error('Too large')
  const all = new Uint8Array(size)
  let to = 0
  while (!from.isAtEnd) {
    const [tag] = from.take(1)
    const kind = tag & 3
    if (kind === 0) {
      const short = tag >> 2
      const length = (short < 60 ? short : numberAt(from.take(short - 59), 0, short - 59)) + 1
      all.set(from.take(length), to)
      to += length
      continue
    }
    const length = kind === 1 ? ((tag >> 2) & 7) + 4 : (tag >> 2) + 1
    const back = kind === 1 ? (tag >> 5) * 256 + from.take(1)[0] : numberAt(from.take(kind === 2 ? 2 : 4), 0, kind === 2 ? 2 : 4)
    if (!back || back > to || to + length > size) throw new Error('A piece of nothing')
    // It can reach into what it is just writing, and then that is said again and again.
    for (let one = 0; one < length; one++, to++) all[to] = all[to - back]
  }
  if (to !== size) throw new Error('Cut off')
  return all
}

/* ---- A log: records in stretches of 32 KB. One that does not fit goes on in the next. */

const STRETCH = 32 * 1024
/** Before each piece: what it has to add up to, how long it is, and which piece of a record. */
const HEAD = 7
const [WHOLE, FIRST, MIDDLE, LAST] = [1, 2, 3, 4]

/** One step of the sum (CRC-32C), for each byte. */
const STEPS = Uint32Array.from({ length: 256 }, (_, byte) => {
  let sum = byte
  for (let bit = 0; bit < 8; bit++) sum = sum & 1 ? (sum >>> 1) ^ 0x82f63b78 : sum >>> 1
  return sum
})

/** Whether a piece is as it was written. The sum begins behind the length, and stands there a little mixed up. */
function isWhole(piece) {
  let sum = ~0
  for (let at = 6; at < piece.length; at++) sum = STEPS[(sum ^ piece[at]) & 255] ^ (sum >>> 8)
  sum = ~sum
  return ((((sum >>> 15) | (sum << 17)) + 0xa282ead8) >>> 0) === numberAt(piece, 0, 4)
}

/** The records in there. Whoever broke down while writing leaves half a piece behind, and some versions of Chrome go on right after it.
 * Then nothing in the rest of that stretch can be believed, and the next one is good again. */
export function recordsIn(bytes) {
  const records = []
  /** The beginning of one that is not finished. */
  let parts = null
  for (let begin = 0; begin < bytes.length; begin += STRETCH) {
    const stretch = bytes.subarray(begin, begin + STRETCH)
    for (let at = 0; at + HEAD <= stretch.length; ) {
      const kind = stretch[at + 6]
      const end = at + HEAD + numberAt(stretch, at + 4, 2)
      // Room that was only kept free, or the end, which is being written at this moment.
      if ((!kind && end === at + HEAD) || end > stretch.length || !isWhole(stretch.subarray(at, end))) {
        parts = null
        break
      }
      const piece = stretch.subarray(at + HEAD, end)
      at = end
      if (kind === FIRST) parts = [piece]
      else if (kind === MIDDLE) parts?.push(piece)
      else {
        if (kind === WHOLE) records.push(piece)
        else if (kind === LAST && parts) records.push(joined([...parts, piece]))
        parts = null
      }
    }
  }
  return records
}

function joined(parts) {
  if (parts.length === 1) return parts[0]
  const all = new Uint8Array(parts.reduce((sum, { length }) => sum + length, 0))
  let at = 0
  for (const part of parts) {
    all.set(part, at)
    at += part.length
  }
  return all
}

/* ---- Which files count at this moment. Tables that were merged into others can still lie there. */

const COMPARATOR = 1
const LOG = 2
const [NEXT_FILE, LAST_CHANGE, OLD_LOG] = [3, 4, 9]
const MERGED_UP_TO = 5
const TABLE_GONE = 6
const TABLE_NEW = 7

/** { tables, log, older }: the numbers of the tables, the first number of a log that is not in them yet, and one more such log, if there
 * is any. */
export function filesIn(manifest) {
  // One that only goes to another level is taken out there and put in here, in the same record.
  const tables = new Set()
  let [log, older] = [0, 0]
  for (const record of recordsIn(manifest)) {
    const from = new Reader(record)
    while (!from.isAtEnd) {
      const tag = from.number()
      if (tag === COMPARATOR) from.part()
      else if (tag === LOG) log = from.number()
      else if (tag === OLD_LOG) older = from.number()
      else if (tag === NEXT_FILE || tag === LAST_CHANGE) from.number()
      else if (tag === MERGED_UP_TO) {
        from.number()
        from.part()
      } else if (tag === TABLE_GONE) {
        from.number()
        tables.delete(from.number())
      } else if (tag === TABLE_NEW) {
        from.number()
        tables.add(from.number())
        from.number()
        from.part()
        from.part()
      } else throw new Error(`Not known here: ${tag}`)
    }
  }
  return { tables, log, older }
}

/* ---- What was written: a name, the number of the change, and what stands under that name since then. */

const DELETED = 0

/** Behind each name in a table stand its number and whether something was written or deleted: eight bytes. */
const BEHIND = 8

/** Calls `each` with a name, the number of the change, and the value or null when it was deleted. */
function readChanges(record, each) {
  const from = new Reader(record)
  let number = numberAt(from.take(8), 0, 8)
  from.take(4)
  for (; !from.isAtEnd; number++) {
    const [kind] = from.take(1)
    const name = letters.decode(from.part())
    each(name, number, kind === DELETED ? null : from.part())
  }
}

/** Calls `each` with every name in a block of a table and with what stands under it. */
function readBlock(block, each) {
  const end = block.length - 4 - 4 * numberAt(block, block.length - 4, 4)
  const from = new Reader(block.subarray(0, end))
  let before = new Uint8Array()
  while (!from.isAtEnd) {
    // The beginning of a name is not written again when it is that of the one before.
    const [same, length, size] = [from.number(), from.number(), from.number()]
    if (same > before.length) throw new Error('A name without its beginning')
    const name = joined([before.subarray(0, same), from.take(length)])
    each(name, from.take(size))
    before = name
  }
}

const FOOT = 48
const PLACES = 40
/** The last eight bytes of every table. */
const SIGN = [0x57, 0xfb, 0x80, 0x8b, 0x24, 0x75, 0x47, 0xdb]

const placeOf = from => ({ offset: from.number(), size: from.number() })

/** Behind each block one byte says how it is packed, and four more whether it is whole. */
const AFTER = 5
/** So much is read in one go. */
const AT_ONCE = 4 * 1024 * 1024

/** The blocks at these places, in the same order. Those that lie one after the other are read together. */
async function* blocksAt(path, places) {
  for (let at = 0; at < places.length; ) {
    const { offset } = places[at]
    let end = offset
    const some = []
    for (; places[at]?.offset === end && (!some.length || end + places[at].size - offset < AT_ONCE); at++) {
      some.push(places[at])
      end += places[at].size + AFTER
    }
    const bytes = await IOUtils.read(path, { offset, maxBytes: end - offset })
    for (const { offset: from, size } of some) {
      const block = bytes.subarray(from - offset, from - offset + size)
      const kind = bytes[from - offset + size]
      if (kind === undefined) throw new Error('Cut off')
      if (kind > 1) throw new Error(`Packed in a way that is not known here: ${kind}`)
      yield kind ? unpacked(block) : block
    }
  }
}

/** Calls `each` as readChanges does, at least for all names that begin with one of these words. The blocks are in order, and each
 * of them says up to which name it goes. */
async function readTable(path, beginnings, each) {
  const { size } = await IOUtils.stat(path)
  const foot = await IOUtils.read(path, { offset: size - FOOT, maxBytes: FOOT })
  if (SIGN.some((byte, at) => foot[PLACES + at] !== byte)) throw new Error('No table')
  const from = new Reader(foot)
  placeOf(from)
  const blocks = []
  const nameIn = whole => letters.decode(whole.subarray(0, -BEHIND))
  for await (const list of blocksAt(path, [placeOf(from)])) readBlock(list, (last, place) => blocks.push({ last: nameIn(last), ...placeOf(new Reader(place)) }))
  const isWanted = ({ last }, at) => beginnings.some(words => last >= words && (!at || blocks[at - 1].last.slice(0, words.length) <= words))
  for await (const block of blocksAt(path, blocks.filter(isWanted))) {
    readBlock(block, (whole, value) => each(nameIn(whole), numberAt(whole, whole.length - BEHIND + 1, BEHIND - 1), whole.at(-BEHIND) === DELETED ? null : value))
  }
}

/* ---- All of it */

const numberOf = path => Number(/(\d+)\.\w+$/.exec(path)?.[1] ?? -1)
const isLog = path => /\.log$/i.test(path)
const isTable = path => /\.(ldb|sst)$/i.test(path)

/** Which files count now. */
async function filesNow(folder) {
  const current = (await IOUtils.readUTF8(PathUtils.join(folder, 'CURRENT'))).trim()
  if (!/^MANIFEST-\d+$/.test(current)) throw new Error('No list of its files')
  return filesIn(await IOUtils.read(PathUtils.join(folder, current)))
}

async function look(folder, beginnings) {
  const { tables, log, older } = await filesNow(folder)
  const files = await IOUtils.getChildren(folder)
  const found = new Map()
  const hear = (name, number, value) => {
    if (!beginnings.some(words => name.startsWith(words)) || found.get(name)?.number > number) return
    found.set(name, { number, value })
  }

  const wanted = files.filter(path => isTable(path) && tables.has(numberOf(path)))
  if (wanted.length !== tables.size) throw new Error('A table is missing')
  for (const path of wanted) await readTable(path, beginnings, hear)
  const isNewer = number => number >= log || (older > 0 && number === older)
  for (const path of files.filter(one => isLog(one) && isNewer(numberOf(one)))) {
    for (const record of recordsIn(await IOUtils.read(path))) readChanges(record, hear)
  }
  // What stood in a log can have become a table meanwhile, and then it was in neither of them.
  const after = await filesNow(folder)
  if (after.log !== log || after.tables.symmetricDifference(tables).size) throw new Error('It has just changed')
  return new Map([...found].filter(([, { value }]) => value).map(([name, { value }]) => [name, value]))
}

const TRIES = 5

/** Everything whose name begins with one of these words: its name, with one letter for each byte → its bytes. The other browser
 * merges its tables whenever it likes and deletes the old ones. Then it all begins anew. */
export async function entriesIn(folder, beginnings, wait) {
  for (let left = TRIES; ; left--) {
    try {
      return await look(folder, beginnings)
    } catch (error) {
      if (left === 1) throw error
      await wait(200)
    }
  }
}
